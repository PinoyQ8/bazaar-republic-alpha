// Location: app/api/escrow/refund/route.ts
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
import {
  verifyEscrowCaller,
  isBuyerOrSteward,
  recordEscrowAuditLog,
} from "@/lib/escrow/escrowAuth";
import { isTimelockActive, isValidSorobanAddress } from "@/lib/protocol30";
import { executeEscrowA2USettlement } from "@/lib/pi/escrowA2u";
import { notifyEscrowLifecycleEvent } from "@/lib/pi/notifications";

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
    const rawInitiator =
      typeof body?.initiatorAddress === "string"
        ? body.initiatorAddress.trim()
        : typeof body?.consumerAddress === "string"
        ? body.consumerAddress.trim()
        : "";
    const reason =
      typeof body?.reason === "string" && body.reason.trim()
        ? body.reason.trim().slice(0, 240)
        : "48h timelock refund requested";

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
    const existing = db?.escrowLock
      ? await db.escrowLock
          .findFirst({ where: { escrowId: { in: matchIds } } })
          .catch(() => null)
      : null;

    if (existing) {
      const statusUpper = String(existing.status || "").toUpperCase();
      if (statusUpper === "REFUNDED") {
        return NextResponse.json({
          success: true,
          alreadyRefunded: true,
          escrowId,
          asset: "PI",
          txHash: existing.sorobanTxHash || existing.txid || null,
          piTxid: existing.txid || null,
          sorobanTxHash: existing.sorobanTxHash || null,
          status: "REFUNDED",
        });
      }
      if (statusUpper === "RELEASED" || statusUpper === "DISPUTED") {
        return NextResponse.json(
          {
            success: false,
            error: `ESCROW_STATE_BLOCKED: Cannot refund escrow in status '${statusUpper}'.`,
          },
          { status: 409 }
        );
      }
    }

    // 2. Query authoritative on-chain vault state (skip cleanly when vaultContract is unconfigured on Mainnet)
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

    // 3. Enforce buyer/steward ownership
    const authorized = isBuyerOrSteward(caller, {
      dbConsumerUid: existing?.consumerUid ?? null,
      onChainConsumer: liveVault?.consumer ?? null,
    });
    if (!authorized) {
      return NextResponse.json(
        {
          success: false,
          error:
            "UNAUTHORIZED_CALLER: Only the escrow buyer or a Founding Elder may request a refund.",
        },
        { status: 403 }
      );
    }

    // 4. Enforce DB timelock expiry (when present)
    if (
      existing?.timelockExpiresAt &&
      Date.now() < new Date(existing.timelockExpiresAt).getTime()
    ) {
      return NextResponse.json(
        {
          success: false,
          error: `TIMELOCK_ACTIVE: 48h timelock expires at ${new Date(
            existing.timelockExpiresAt
          ).toISOString()}.`,
        },
        { status: 409 }
      );
    }

    let onChainTxHash: string | null = null;
    let settlementMode: "ON_CHAIN" | "A2U" | "LEDGER_ONLY" = "ON_CHAIN";
    const refundRef = `REF_${escrowId}_${Date.now().toString(36).toUpperCase()}`;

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

      const onChainExpiresAt = liveVault.expires_at
        ? BigInt(liveVault.expires_at)
        : 0n;
      const timelock = isTimelockActive(onChainExpiresAt);
      if (timelock.active) {
        return NextResponse.json(
          {
            success: false,
            error: `TIMELOCK_ACTIVE: On-chain timelock expires at ${
              timelock.expiresAtIso || onChainExpiresAt.toString()
            }.`,
          },
          { status: 409 }
        );
      }

      const rawSecret = resolveServerSignerSecret();
      if (!rawSecret || !StrKey.isValidEd25519SecretSeed(rawSecret)) {
        console.error("[REFUND_ERROR] Server signer secret is missing or invalid.");
        return NextResponse.json(
          { success: false, error: "SERVER_SIGNER_NOT_CONFIGURED" },
          { status: 500 }
        );
      }

      const signer = Keypair.fromSecret(rawSecret);
      const onChainConsumer = String(liveVault.consumer || "").trim();
      const initiatorAddress =
        rawInitiator && isValidSorobanAddress(rawInitiator)
          ? rawInitiator
          : caller.walletAddress &&
            isValidSorobanAddress(caller.walletAddress)
          ? caller.walletAddress
          : onChainConsumer && isValidSorobanAddress(onChainConsumer)
          ? onChainConsumer
          : signer.publicKey();

      if (
        onChainConsumer &&
        isValidSorobanAddress(onChainConsumer) &&
        initiatorAddress !== onChainConsumer &&
        initiatorAddress !== signer.publicKey() &&
        !caller.isSteward
      ) {
        return NextResponse.json(
          {
            success: false,
            error:
              "UNAUTHORIZED_CALLER: Initiator address is not authorized to refund this escrow.",
          },
          { status: 403 }
        );
      }

      const effectiveCallerAddr =
        onChainConsumer && isValidSorobanAddress(onChainConsumer)
          ? onChainConsumer
          : initiatorAddress;

      const txResult: any = await bazaarVaultService.refundFunds(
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
    const buyerRecipientCandidate = String(
      existing?.consumerUid || liveVault?.consumer || caller.uid || ""
    ).trim();

    const a2uPayout =
      amountPiForA2U > 0 && buyerRecipientCandidate
        ? await executeEscrowA2USettlement({
            escrowId,
            recipientCandidate: buyerRecipientCandidate,
            amountPi: amountPiForA2U,
            direction: "REFUND_TO_BUYER",
            memo: `Bazaar Escrow Refund ${escrowId}`,
            reqHeaders: req.headers,
          })
        : {
            attempted: false,
            ok: false,
            skippedReason: "MISSING_BUYER_OR_AMOUNT",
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
            status: "REFUNDED",
            ...(onChainTxHash ? { sorobanTxHash: onChainTxHash } : {}),
            ...(!existingPiTxid && onChainTxHash ? { txid: onChainTxHash } : {}),
            contractId: activeVaultContractId || existing?.contractId || null,
            updatedAt: new Date(),
          },
        })
        .catch((dbErr: any) => {
          console.warn("[REFUND_DB_UPDATE_WARN]", dbErr?.message || dbErr);
          return null;
        });
      dbSynced = Boolean(updated && updated.count > 0);
    }

    await recordEscrowAuditLog({
      action: "ESCROW_REFUNDED",
      nodeId: caller.uid,
      payload: {
        escrowId,
        initiatedByUid: caller.uid,
        txHash: onChainTxHash,
        piTxid: existingPiTxid,
        a2uPaymentId: a2uPayout.paymentId || null,
        a2uTxid: a2uPayout.txid || null,
        refundRef,
        settlementMode,
        reason,
        refundedAt: new Date().toISOString(),
      },
    });

    void notifyEscrowLifecycleEvent({
      event: "ESCROW_REFUNDED",
      escrowId,
      amountPi: Number(existing?.amount || 0),
      recipientCandidates: [existing?.consumerUid, liveVault?.consumer],
      excludeUid: caller.uid,
      note: reason,
      subroute: `/orders/${encodeURIComponent(escrowId)}`,
      reqHeaders: req.headers,
    });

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
      refundRef,
      status: "REFUNDED",
      settlementMode,
      dbSynced,
    });
  } catch (err: any) {
    console.error("[REFUND_ERROR]", err);
    return NextResponse.json(
      { success: false, error: err?.message || "Refund failed" },
      { status: 500 }
    );
  }
}
