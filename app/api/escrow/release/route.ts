// Location: app/api/escrow/release/route.ts
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { NextRequest, NextResponse } from "next/server";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { prisma } from "@/lib/prisma";
import {
  bazaarVaultService,
  hasConfiguredVaultContract,
} from "@/services/bazaarVaultService";
import {
  tryNormalizeEscrowSymbol,
  resolveServerSignerSecret,
  resolveVaultContractId,
} from "@/lib/soroban-config";
import { isValidSorobanAddress } from "@/lib/protocol30";
import {
  verifyEscrowCaller,
  isBuyerOrSteward,
  recordEscrowAuditLog,
} from "@/lib/escrow/escrowAuth";
import {
  creditWholesaleRestockDeliveryTx,
  type WholesaleCreditResult,
} from "@/lib/pos/wholesale-restock";
import { executeEscrowA2USettlement } from "@/lib/pi/escrowA2u";
import { notifyEscrowLifecycleEvent } from "@/lib/pi/notifications";
import { resolveMeshNetwork } from "@/lib/pi/paymentEnv";
import {
  applyEscrowTrustScoreDelta,
  ESCROW_TRUST_DELTAS,
} from "@/lib/mesh/trustScoreUpdater";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  try {
    const body = await req.json().catch(() => null);
    if (
      body?.secretKey !== undefined &&
      body?.secretKey !== null &&
      String(body.secretKey).trim() !== ""
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Supplying raw secretKey in the HTTP request body is forbidden. Configure server signer env variables instead.",
        },
        { status: 400 }
      );
    }

    const rawEscrowId =
      typeof body?.escrowId === "string" ? body.escrowId.trim() : "";
    const rawCaller =
      typeof body?.callerAddress === "string"
        ? body.callerAddress.trim()
        : typeof body?.consumerAddress === "string"
        ? body.consumerAddress.trim()
        : "";
    const reason =
      typeof body?.reason === "string" && body.reason.trim()
        ? body.reason.trim().slice(0, 240)
        : "Buyer approved delivery and released escrow";

    if (!rawEscrowId) {
      return NextResponse.json(
        { success: false, error: "MISSING_ESCROW_ID: escrowId is required." },
        { status: 400 }
      );
    }

    const escrowId = tryNormalizeEscrowSymbol(rawEscrowId);
    if (!escrowId) {
      return NextResponse.json(
        {
          success: false,
          error:
            "INVALID_ESCROW_ID: escrowId must be a valid Soroban Symbol (1-32 chars matching [a-zA-Z0-9_]+).",
        },
        { status: 400 }
      );
    }

    // 1. Verify authenticated, non-frozen/non-quarantined caller
    const authRes = await verifyEscrowCaller(req, body);
    if (!authRes.ok) {
      return NextResponse.json(
        { success: false, error: authRes.error },
        { status: authRes.status }
      );
    }
    const { caller } = authRes;

    const db = prisma as any;
    const matchIds = Array.from(new Set([escrowId, rawEscrowId]));
    let existing: any = null;
    if (db?.escrowLock) {
      let dbTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        existing = await Promise.race([
          db.escrowLock.findFirst({ where: { escrowId: { in: matchIds } } }),
          new Promise((_, reject) => {
            dbTimer = setTimeout(() => reject(new Error("DB_TIMEOUT")), 2500);
          }),
        ]);

        if (existing) {
          const existingStatus = String(existing.status || "").toUpperCase();
          if (existingStatus === "RELEASED") {
            return NextResponse.json({
              success: true,
              alreadyReleased: true,
              escrowId,
              asset: "PI",
              txHash: existing.sorobanTxHash || existing.txid || null,
              piTxid: existing.txid || null,
              sorobanTxHash: existing.sorobanTxHash || null,
              status: "RELEASED",
            });
          }
          if (existingStatus === "DISPUTED" || existingStatus === "REFUNDED") {
            return NextResponse.json(
              {
                success: false,
                error: `ESCROW_STATE_BLOCKED: Cannot release escrow in status '${existingStatus}'.`,
              },
              { status: 409 }
            );
          }
        }
      } catch (dbCheckErr: any) {
        console.warn(
          "[RELEASE_DB_PRECHECK_WARN]",
          dbCheckErr?.message || dbCheckErr
        );
      } finally {
        if (dbTimer) clearTimeout(dbTimer);
      }
    }

    const activeVaultContractId = resolveVaultContractId();
    const liveVault = hasConfiguredVaultContract()
      ? await bazaarVaultService.getVault(escrowId).catch(() => null)
      : null;

    if (!liveVault && !existing) {
      return NextResponse.json(
        {
          success: false,
          error: `Escrow '${escrowId}' not found on-chain or in bzr-db.`,
        },
        { status: 404 }
      );
    }

    // 2. Enforce buyer/steward ownership
    const authorized = isBuyerOrSteward(caller, {
      dbConsumerUid: existing?.consumerUid ?? null,
      onChainConsumer: liveVault?.consumer ?? null,
    });
    if (!authorized) {
      return NextResponse.json(
        {
          success: false,
          error:
            "UNAUTHORIZED_CALLER: Only the escrow buyer or a Founding Elder may release funds.",
        },
        { status: 403 }
      );
    }

    let onChainTxHash: string | null = null;
    let settlementMode: "ON_CHAIN" | "A2U" | "LEDGER_ONLY" = "ON_CHAIN";
    const releaseRef = `REL_${escrowId}_${Date.now().toString(36).toUpperCase()}`;

    if (liveVault) {
      const onChainStatus = String(liveVault.status || "").toUpperCase();
      if (onChainStatus !== "LOCKED") {
        return NextResponse.json(
          {
            success: false,
            error: `ESCROW_STATE_BLOCKED: On-chain escrow status is '${liveVault.status}' (expected Locked).`,
          },
          { status: 409 }
        );
      }

      const rawSecret = resolveServerSignerSecret();
      if (!rawSecret || !StrKey.isValidEd25519SecretSeed(rawSecret)) {
        console.error(
          "[RELEASE_ERROR] Server signer secret is missing or invalid."
        );
        return NextResponse.json(
          { success: false, error: "SERVER_SIGNER_NOT_CONFIGURED" },
          { status: 500 }
        );
      }

      const signer = Keypair.fromSecret(rawSecret);
      const onChainConsumer = String(liveVault.consumer || "").trim();
      const callerAddress =
        rawCaller && isValidSorobanAddress(rawCaller)
          ? rawCaller
          : caller.walletAddress &&
            isValidSorobanAddress(caller.walletAddress)
          ? caller.walletAddress
          : onChainConsumer && isValidSorobanAddress(onChainConsumer)
          ? onChainConsumer
          : signer.publicKey();

      if (
        onChainConsumer &&
        isValidSorobanAddress(onChainConsumer) &&
        callerAddress !== onChainConsumer &&
        callerAddress !== signer.publicKey() &&
        !caller.isSteward
      ) {
        return NextResponse.json(
          {
            success: false,
            error:
              "UNAUTHORIZED_CALLER: Caller address does not match on-chain escrow consumer.",
          },
          { status: 403 }
        );
      }

      const effectiveCallerAddr =
        onChainConsumer && isValidSorobanAddress(onChainConsumer)
          ? onChainConsumer
          : callerAddress;

      const txResult: any = await bazaarVaultService.releaseFunds(
        escrowId,
        effectiveCallerAddr,
        signer
      );
      const realHash = String(txResult?.hash || txResult?.txHash || "").trim();
      onChainTxHash = realHash || null;
    } else {
      settlementMode = "LEDGER_ONLY";
    }

    const amountPiForA2U = Number(
      existing?.amount ??
        (liveVault?.amount ? Number(liveVault.amount) / 10_000_000 : 0)
    );
    const sellerRecipientCandidate = String(
      existing?.providerId || liveVault?.provider || ""
    ).trim();

    const a2uPayout =
      amountPiForA2U > 0 && sellerRecipientCandidate
        ? await executeEscrowA2USettlement({
            escrowId,
            recipientCandidate: sellerRecipientCandidate,
            amountPi: amountPiForA2U,
            direction: "RELEASE_TO_SELLER",
            memo: `Bazaar Escrow Release ${escrowId}`,
            reqHeaders: req.headers,
          })
        : {
            attempted: false,
            ok: false,
            skippedReason: "MISSING_SELLER_OR_AMOUNT",
          };

    if (a2uPayout.attempted && a2uPayout.ok && a2uPayout.txid) {
      settlementMode = "A2U";
    }

    const existingPiTxid =
      typeof existing?.txid === "string" && existing.txid.trim()
        ? existing.txid.trim()
        : null;
    const responseTxHash = a2uPayout.txid || onChainTxHash || existingPiTxid;

    let dbSynced = false;
    if (db?.escrowLock) {
      const updated = await db.escrowLock
        .updateMany({
          where: { escrowId: { in: matchIds } },
          data: {
            status: "RELEASED",
            ...(onChainTxHash ? { sorobanTxHash: onChainTxHash } : {}),
            ...(!existingPiTxid && onChainTxHash ? { txid: onChainTxHash } : {}),
            contractId: activeVaultContractId || existing?.contractId || null,
            updatedAt: new Date(),
          },
        })
        .catch((e: any) => {
          console.warn("[RELEASE_DB_UPDATE_WARN]", e?.message);
          return null;
        });
      dbSynced = Boolean(updated && updated.count > 0);
    }

    // If this released escrow is a B2B wholesale restock order, atomically credit Product.stockQty + StockMovement(WHOLESALE_DELIVERY)
    let wholesaleRestock: WholesaleCreditResult | null = null;
    if (db?.$transaction && existing?.restockSku && Number(existing?.restockQty || 0) > 0) {
      try {
        wholesaleRestock = await db.$transaction(async (tx: any) =>
          creditWholesaleRestockDeliveryTx(tx, {
            escrowId,
            note: `Wholesale delivery released (${onChainTxHash || releaseRef})`,
          })
        );
      } catch (restockErr: any) {
        console.warn("[RELEASE_WHOLESALE_CREDIT_WARN]", restockErr?.message);
      }
    }

    await recordEscrowAuditLog({
      action: "ESCROW_RELEASED",
      nodeId: caller.uid,
      payload: {
        escrowId,
        initiatedByUid: caller.uid,
        txHash: onChainTxHash,
        piTxid: existingPiTxid,
        a2uPaymentId: a2uPayout.paymentId || null,
        a2uTxid: a2uPayout.txid || null,
        releaseRef,
        settlementMode,
        reason,
        ...(wholesaleRestock ? { wholesaleRestock } : {}),
        releasedAt: new Date().toISOString(),
      },
    });

    void notifyEscrowLifecycleEvent({
      event: "ESCROW_RELEASED",
      escrowId,
      amountPi: Number(existing?.amount || 0),
      recipientCandidates: [existing?.providerId, liveVault?.provider],
      excludeUid: caller.uid,
      note: reason,
      subroute: "/mesh/node",
      reqHeaders: req.headers,
    });

    // Academy (Testnet) only: update live TrustScore for seller and buyer on clean escrow completion (fail-safe)
    const releaseNetwork = resolveMeshNetwork({ req });
    if (releaseNetwork === "testnet") {
      const releaseTrustTargets = Array.from(
        new Set(
          [existing?.providerId, existing?.consumerUid]
            .map((id) => String(id || "").trim())
            .filter((id) => id.length > 0)
        )
      );
      await Promise.all(
        releaseTrustTargets.map((identifier) =>
          applyEscrowTrustScoreDelta({
            identifier,
            baseDelta: ESCROW_TRUST_DELTAS.RELEASE_REWARD,
            event: "ESCROW_RELEASED",
            refId: escrowId,
            network: "testnet",
          })
        )
      );
    }

    return NextResponse.json({
      success: true,
      escrowId,
      asset: "PI",
      txHash: responseTxHash,
      piTxid: existingPiTxid,
      sorobanTxHash: onChainTxHash || existing?.sorobanTxHash || null,
      a2uPaymentId: a2uPayout.paymentId || null,
      a2uTxid: a2uPayout.txid || null,
      a2uPayout: a2uPayout.attempted
        ? {
            ok: a2uPayout.ok,
            alreadyCompleted: Boolean(a2uPayout.alreadyCompleted),
            paymentId: a2uPayout.paymentId || null,
            txid: a2uPayout.txid || null,
            error: a2uPayout.error || null,
          }
        : undefined,
      releaseRef,
      status: "RELEASED",
      settlementMode,
      dbSynced,
      ...(wholesaleRestock ? { wholesaleRestock } : {}),
    });
  } catch (err: any) {
    console.error("[RELEASE_ERROR]", err);
    return NextResponse.json(
      { success: false, error: err?.message || "Release failed" },
      { status: 500 }
    );
  }
}
