// Location: app/api/payments/a2u/route.ts
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getMeshServerEnv } from "@/lib/pi/paymentEnv";
import {
  completePiPayment,
  fetchAndAssertPiPaymentNetwork,
} from "@/lib/pi/piPlatform";
import { checkPioneerPaymentStanding } from "@/lib/pi/settlementHook";
import { verifyEscrowCallerOrWorker } from "@/lib/escrow/escrowAuth";
import { tryNormalizeEscrowSymbol } from "@/lib/soroban-config";
import { bazaarVaultService } from "@/services/bazaarVaultService";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function isValidTxid(txid: unknown): txid is string {
  if (typeof txid !== "string") return false;
  const trimmed = txid.trim();
  return /^[0-9a-fA-F]{64}$/.test(trimmed);
}

function buildPiPaymentsUrl(baseUrl: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  return cleanBase.endsWith("/v2")
    ? `${cleanBase}/payments`
    : `${cleanBase}/v2/payments`;
}

async function persistSettlement({
  paymentId,
  txid,
  uid,
  amount,
  vaultId,
  escrowId,
  network,
  realm,
}: {
  paymentId: string;
  txid: string;
  uid: string;
  amount: number;
  vaultId: string;
  escrowId?: string;
  network: string;
  realm: string;
}): Promise<{
  ledgerRecorded: boolean;
  auditRecorded: boolean;
  escrowUpdated: boolean;
  warnings: string[];
}> {
  const db = prisma as any;
  const numericAmount = Number(amount);
  const formattedAmount = Number.isFinite(numericAmount)
    ? numericAmount.toFixed(7)
    : "0.0000000";

  let ledgerRecorded = false;
  let auditRecorded = false;
  let escrowUpdated = false;
  const warnings: string[] = [];

  if (db?.meshLedger?.create) {
    try {
      const existing = await db.meshLedger
        .findFirst?.({
          where: { OR: [{ txHash: txid }, { txSignature: paymentId }] },
        })
        .catch(() => null);

      if (!existing) {
        await db.meshLedger.create({
          data: {
            txSignature: paymentId,
            txHash: txid,
            txType: "SERVICE_SETTLEMENT",
            fromUid: "APP_TREASURY",
            toUid: uid,
            piAmount: Number(formattedAmount),
            amount: Number(formattedAmount),
            status: "COMPLETED",
            description: `[${realm}/${network}] A2U payout completed (vault=${vaultId || "N/A"}, escrow=${escrowId || "N/A"})`,
          },
        });
      }
      ledgerRecorded = true;
    } catch (err: any) {
      const msg = err?.message || String(err);
      console.error("[A2U_MESH_LEDGER_ERROR]:", msg);
      warnings.push(`MESH_LEDGER_FAILED:${msg}`);
    }
  }

  // Guard EscrowLock -> RELEASED strictly against verified settlement & on-chain state
  if (escrowId && db?.escrowLock) {
    try {
      const normalizedSymbol = tryNormalizeEscrowSymbol(escrowId);
      const matchIds = Array.from(
        new Set([escrowId, ...(normalizedSymbol ? [normalizedSymbol] : [])])
      );

      const existingLock = await db.escrowLock
        .findFirst({ where: { escrowId: { in: matchIds } } })
        .catch(() => null);

      if (!existingLock) {
        warnings.push(`ESCROW_NOT_FOUND:${escrowId}`);
      } else {
        const currentDbStatus = String(existingLock.status || "").toUpperCase();
        if (currentDbStatus === "DISPUTED" || currentDbStatus === "REFUNDED") {
          warnings.push(
            `ESCROW_STATE_BLOCKED:${escrowId}:${currentDbStatus}`
          );
        } else {
          // If an active Soroban vault exists, require verified on-chain Released status before marking DB RELEASED
          const liveVault = normalizedSymbol
            ? await bazaarVaultService
                .getVault(normalizedSymbol)
                .catch(() => null)
            : null;
          const onChainStatus = liveVault
            ? String(liveVault.status || "").toUpperCase()
            : null;

          if (liveVault && onChainStatus !== "RELEASED") {
            warnings.push(
              `ONCHAIN_ESCROW_NOT_RELEASED:${escrowId}:${liveVault.status}`
            );
          } else {
            const updateRes = await db.escrowLock.updateMany({
              where: {
                escrowId: { in: matchIds },
                status: { in: ["LOCKED", "PENDING_ONCHAIN", "RELEASED"] },
              },
              data: {
                status: "RELEASED",
                paymentId,
                txid,
                updatedAt: new Date(),
              },
            });
            escrowUpdated = Boolean(updateRes && updateRes.count > 0);
          }
        }
      }
    } catch (err: any) {
      const msg = err?.message || String(err);
      console.error("[A2U_ESCROW_UPDATE_ERROR]:", msg);
      warnings.push(`ESCROW_UPDATE_FAILED:${msg}`);
    }
  }

  if (db?.auditLog?.create) {
    try {
      await db.auditLog.create({
        data: {
          action: "A2U_PAYOUT_COMPLETED",
          nodeId: uid,
          payload: JSON.stringify({
            entityId: escrowId || vaultId || paymentId,
            uid,
            vaultId: vaultId || null,
            escrowId: escrowId || null,
            paymentId,
            txid,
            amount: formattedAmount,
            asset: "PI",
            network,
            realm,
            escrowUpdated,
            warnings,
          }),
          timestamp: new Date(),
        },
      });
      auditRecorded = true;
    } catch (err: any) {
      const msg = err?.message || String(err);
      console.error("[A2U_AUDIT_LOG_ERROR]:", msg);
      warnings.push(`AUDIT_LOG_FAILED:${msg}`);
    }
  }

  return { ledgerRecorded, auditRecorded, escrowUpdated, warnings };
}

export async function POST(req: NextRequest) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  try {
    let body: any = {};
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON payload in request body." },
        { status: 400 }
      );
    }

    if (
      body?.secretKey !== undefined &&
      body?.secretKey !== null &&
      String(body.secretKey).trim() !== ""
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Supplying raw secretKey in the HTTP request body is forbidden.",
        },
        { status: 400 }
      );
    }

    // 1. Enforce server-to-server worker auth (SYNC_WORKER_SECRET / ADMIN_SECRET / HMAC)
    //    or Founding Elder/Steward live Pi Bearer session
    const authRes = await verifyEscrowCallerOrWorker(req, body, {
      allowAdminSecret: true,
    });
    if (!authRes.ok) {
      return NextResponse.json(
        { success: false, error: authRes.error },
        { status: authRes.status }
      );
    }
    if (authRes.kind === "CALLER" && !authRes.caller.isSteward) {
      return NextResponse.json(
        {
          success: false,
          error:
            "UNAUTHORIZED_A2U_CALLER: Only a Founding Elder/Steward or verified server worker may dispatch A2U payouts.",
        },
        { status: 403 }
      );
    }

    const hostOrOrigin =
      req.headers.get("origin") ||
      req.headers.get("x-forwarded-host") ||
      req.headers.get("host");

    let env;
    try {
      env = getMeshServerEnv({
        hostOrOrigin,
        explicitNetwork:
          typeof body?.network === "string" ? body.network : null,
        requireApiKey: true,
      });
    } catch (envErr: unknown) {
      const msg =
        envErr instanceof Error
          ? envErr.message
          : "PI_API_KEY is missing in server environment.";
      console.error("[A2U_API_ERROR]", msg);
      return NextResponse.json(
        { success: false, error: msg },
        { status: 500 }
      );
    }

    const step: "create" | "complete" =
      body?.step === "complete" || body?.txid ? "complete" : "create";
    const targetUid = String(
      body?.targetUid || body?.uid || body?.recipientUid || ""
    ).trim();
    const vaultId = String(body?.vaultId || "ALPHA").trim();
    const escrowId =
      typeof body?.escrowId === "string" && body.escrowId.trim()
        ? body.escrowId.trim()
        : undefined;

    if (!targetUid) {
      return NextResponse.json(
        {
          success: false,
          error:
            "MISSING_TARGET_UID: Explicit recipient targetUid (or uid/recipientUid) is required.",
        },
        { status: 400 }
      );
    }

    const hasExplicitAmount =
      body?.amount !== undefined &&
      body?.amount !== null &&
      String(body.amount).trim() !== "";
    const rawAmount = hasExplicitAmount ? Number(body.amount) : NaN;

    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      return NextResponse.json(
        {
          success: false,
          error: "INVALID_AMOUNT: Explicit positive amount is required.",
        },
        { status: 400 }
      );
    }

    // 2. Verify recipient Pioneer standing before dispatching or settling A2U funds
    const recipientStanding = await checkPioneerPaymentStanding(targetUid);
    if (!recipientStanding.allowed || recipientStanding.nodeFrozen) {
      return NextResponse.json(
        {
          success: false,
          network: env.network,
          realm: env.realm,
          error:
            "RECIPIENT_FROZEN_OR_SANCTIONED: Cannot dispatch A2U payout to a frozen, suspended, or quarantined Pioneer.",
          reason: recipientStanding.reason,
        },
        { status: 403 }
      );
    }

    if (step === "complete") {
      const paymentId = String(body?.paymentId || "").trim();
      const txid = String(body?.txid || "").trim();

      if (!paymentId) {
        return NextResponse.json(
          { success: false, error: "Missing paymentId for A2U completion." },
          { status: 400 }
        );
      }

      if (!isValidTxid(txid)) {
        return NextResponse.json(
          {
            success: false,
            error:
              "A valid 64-character blockchain txid is required before marking COMPLETED.",
          },
          { status: 400 }
        );
      }

      // Assert network alignment on Pi Platform before completing
      const networkCheck = await fetchAndAssertPiPaymentNetwork(env, paymentId);
      if (!networkCheck.ok) {
        return NextResponse.json(
          {
            success: false,
            network: env.network,
            realm: env.realm,
            error: networkCheck.error,
          },
          { status: networkCheck.status === 409 ? 409 : 502 }
        );
      }

      const completed = await completePiPayment(env, paymentId, txid);
      if (!completed.ok) {
        return NextResponse.json(
          {
            success: false,
            network: env.network,
            realm: env.realm,
            error:
              typeof completed.data?.error === "string"
                ? completed.data.error
                : typeof completed.data?.message === "string"
                ? completed.data.message
                : "Pi Platform rejected A2U completion.",
            details: completed.data,
          },
          { status: completed.status === 404 ? 404 : 502 }
        );
      }

      const piPayment = (completed.data?.payment || completed.data) as Record<
        string,
        any
      >;
      const verifiedTxid = String(
        piPayment?.transaction?.txid || txid
      ).trim();

      if (!isValidTxid(verifiedTxid)) {
        return NextResponse.json(
          {
            success: false,
            network: env.network,
            realm: env.realm,
            error:
              "Pi Platform completion response did not include a verified 64-character txid.",
          },
          { status: 502 }
        );
      }

      const persistence = await persistSettlement({
        paymentId,
        txid: verifiedTxid,
        uid: targetUid,
        amount: rawAmount,
        vaultId,
        escrowId,
        network: env.network,
        realm: env.realm,
      });

      return NextResponse.json(
        {
          success: true,
          status: "COMPLETED",
          network: env.network,
          realm: env.realm,
          paymentId,
          txid: verifiedTxid,
          escrowUpdated: persistence.escrowUpdated,
          warnings: persistence.warnings,
          payment: piPayment,
        },
        { status: 200 }
      );
    }

    const piPaymentsUrl = buildPiPaymentsUrl(env.piApiBaseUrl);
    const piResponse = await fetch(piPaymentsUrl, {
      method: "POST",
      headers: {
        Authorization: `Key ${env.piApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        payment: {
          amount: rawAmount,
          memo: body?.memo || `Bazaar Vault ${vaultId} Settlement`,
          metadata: {
            vaultId,
            escrowId: escrowId || null,
            type: "A2U_ESCROW_RELEASE",
          },
          uid: targetUid,
        },
      }),
      signal: AbortSignal.timeout(10000),
    });

    const paymentData = await piResponse.json().catch(() => ({}));
    if (!piResponse.ok) {
      return NextResponse.json(
        {
          success: false,
          network: env.network,
          realm: env.realm,
          error:
            paymentData?.error ||
            paymentData?.message ||
            "Pi Platform API rejected payment creation.",
          details: paymentData,
        },
        { status: piResponse.status }
      );
    }

    const payment = paymentData?.payment || paymentData;
    return NextResponse.json(
      {
        success: true,
        status: "CREATED",
        network: env.network,
        realm: env.realm,
        paymentId: payment?.identifier,
        payment,
      },
      { status: 200 }
    );
  } catch (err: any) {
    console.error("[A2U_FATAL_ERROR]:", err?.message || err);
    return NextResponse.json(
      {
        success: false,
        error: err?.message || "Server Exception during A2U processing.",
      },
      { status: 500 }
    );
  }
}
