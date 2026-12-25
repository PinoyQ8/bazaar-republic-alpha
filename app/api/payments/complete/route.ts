import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { NextRequest, NextResponse } from "next/server";
import { getMeshServerEnv } from "@/lib/pi/paymentEnv";
import {
  completePiPayment,
  extractCompletedPiPayment,
  fetchAndAssertPiPaymentNetwork,
  isPiAlreadyCompletedResponse,
  resolveUpstreamHttpStatus,
  validateInspectedPiPayment,
} from "@/lib/pi/piPlatform";
import {
  checkPioneerPaymentStanding,
  hasHardSettlementPersistenceFailure,
  settleConfirmedPiPayment,
} from "@/lib/pi/settlementHook";
import {
  enforceRateLimitResponse,
  RATE_LIMIT_POLICIES,
} from "@/lib/security/rateLimit";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  const rateLimited = await enforceRateLimitResponse(
    req,
    RATE_LIMIT_POLICIES.paymentComplete
  );
  if (rateLimited) return rateLimited;

  try {
    const body = await req.json().catch(() => ({}));
    const paymentId =
      typeof body?.paymentId === "string" ? body.paymentId.trim() : "";
    const txid = typeof body?.txid === "string" ? body.txid.trim() : "";
    const escrowId =
      typeof body?.escrowId === "string" && body.escrowId.trim()
        ? body.escrowId.trim()
        : null;
    const rawUid =
      typeof body?.pioneerUid === "string" && body.pioneerUid.trim()
        ? body.pioneerUid.trim()
        : typeof body?.uid === "string" && body.uid.trim()
        ? body.uid.trim()
        : null;
    const merchantUid =
      typeof body?.merchantUid === "string" && body.merchantUid.trim()
        ? body.merchantUid.trim()
        : null;

    if (!paymentId || !txid) {
      return NextResponse.json(
        { success: false, error: "Both paymentId and txid are required." },
        { status: 400 }
      );
    }

    const hostOrOrigin =
      req.headers.get("origin") ||
      req.headers.get("x-forwarded-host") ||
      req.headers.get("host");

    const env = getMeshServerEnv({
      hostOrOrigin,
      explicitNetwork: typeof body?.network === "string" ? body.network : null,
      requireApiKey: false,
    });

    if (!env.piApiKey) {
      return NextResponse.json(
        {
          success: false,
          code: "PI_API_KEY_NOT_CONFIGURED",
          network: env.network,
          realm: env.realm,
          error: `Missing server Pi API key for ${env.network.toUpperCase()} (${
            env.network === "mainnet"
              ? "PI_MAINNET_API_KEY"
              : "PI_TESTNET_API_KEY"
          }).`,
        },
        { status: 503 }
      );
    }

    const check = await fetchAndAssertPiPaymentNetwork(env, paymentId);
    if (!check.ok || !check.payment) {
      return NextResponse.json(
        {
          success: false,
          network: env.network,
          realm: env.realm,
          error: check.error || "Unable to inspect Pi payment.",
        },
        { status: resolveUpstreamHttpStatus(check.status) }
      );
    }

    const validation = validateInspectedPiPayment(check.payment);
    if (!validation.ok) {
      return NextResponse.json(
        {
          success: false,
          network: env.network,
          realm: env.realm,
          error: validation.error,
        },
        { status: validation.status }
      );
    }

    const inspectedTxid =
      typeof check.payment.transaction?.txid === "string"
        ? check.payment.transaction.txid.trim()
        : "";
    if (inspectedTxid && inspectedTxid !== txid) {
      return NextResponse.json(
        {
          success: false,
          network: env.network,
          realm: env.realm,
          error: "Provided txid does not match Pi Platform payment transaction.",
        },
        { status: 409 }
      );
    }

    const piReportedUid =
      typeof check.payment?.user_uid === "string" && check.payment.user_uid.trim()
        ? check.payment.user_uid.trim()
        : null;
    const authoritativeUid = piReportedUid || rawUid;

    // Verify PioneerNode standing BEFORE capturing/completing payment on Pi Servers
    const preCheck = await checkPioneerPaymentStanding(authoritativeUid);
    if (!preCheck.allowed || preCheck.nodeFrozen) {
      console.warn(
        "[API_PAYMENTS_COMPLETE] Pre-completion blocked for frozen/sanctioned node:",
        {
          paymentId,
          txid,
          pioneerUid: authoritativeUid,
          reason: preCheck.reason,
        }
      );
      return NextResponse.json(
        {
          success: false,
          network: env.network,
          realm: env.realm,
          networkLabel: env.networkLabel,
          txid,
          nodeFrozen: true,
          error:
            "Payment completion blocked: Pioneer node is frozen or sanctioned.",
          reason: preCheck.reason,
        },
        { status: 403 }
      );
    }

    let idempotentReplay = Boolean(check.payment?.status?.developer_completed);
    let completedData: Record<string, unknown> =
      (check.payment as Record<string, unknown>) || {};

    if (!idempotentReplay) {
      const completed = await completePiPayment(env, paymentId, txid);
      if (!completed.ok) {
        if (isPiAlreadyCompletedResponse(completed)) {
          idempotentReplay = true;
          completedData = extractCompletedPiPayment(
            completed.data,
            check.payment
          );
        } else {
          return NextResponse.json(
            {
              success: false,
              network: env.network,
              realm: env.realm,
              error:
                typeof completed.data?.error === "string"
                  ? completed.data.error
                  : `Pi payment completion failed (HTTP ${completed.status}).`,
            },
            {
              status: resolveUpstreamHttpStatus(completed.status),
            }
          );
        }
      } else {
        completedData = extractCompletedPiPayment(
          completed.data,
          check.payment
        );
      }
    }

    const paymentObj = extractCompletedPiPayment(completedData, check.payment);

    const rawAmount =
      typeof paymentObj?.amount === "number" ||
      typeof paymentObj?.amount === "string"
        ? paymentObj.amount
        : validation.amount;

    const metaObj =
      paymentObj?.metadata && typeof paymentObj.metadata === "object"
        ? (paymentObj.metadata as Record<string, unknown>)
        : check.payment?.metadata && typeof check.payment.metadata === "object"
        ? (check.payment.metadata as Record<string, unknown>)
        : null;
    const resolvedEscrowId =
      escrowId ||
      (typeof metaObj?.escrowId === "string" && metaObj.escrowId.trim()
        ? metaObj.escrowId.trim()
        : null);
    const resolvedUid =
      (typeof paymentObj?.user_uid === "string" && paymentObj.user_uid.trim()
        ? paymentObj.user_uid.trim()
        : null) || authoritativeUid;

    const settlement = await settleConfirmedPiPayment({
      paymentId,
      txid,
      network: env.network,
      realm: env.realm,
      escrowId: resolvedEscrowId,
      pioneerUid: resolvedUid,
      merchantUid,
      amount: rawAmount,
      rawPayment: paymentObj,
      precheckedStanding: preCheck,
    });

    if (settlement.nodeFrozen) {
      console.warn("[API_PAYMENTS_COMPLETE] Settlement blocked for frozen node:", {
        paymentId,
        txid,
        pioneerUid: rawUid,
        warnings: settlement.warnings,
      });
      return NextResponse.json(
        {
          success: false,
          network: env.network,
          realm: env.realm,
          networkLabel: env.networkLabel,
          txid,
          error: "Settlement blocked: Pioneer node is frozen.",
          settlement,
          payment: completedData,
        },
        { status: 403 }
      );
    }

    if (hasHardSettlementPersistenceFailure(settlement)) {
      console.warn("[API_PAYMENTS_COMPLETE] Partial settlement failure:", {
        paymentId,
        txid,
        escrowId,
        warnings: settlement.warnings,
      });
      return NextResponse.json(
        {
          success: false,
          partialFailure: true,
          network: env.network,
          realm: env.realm,
          networkLabel: env.networkLabel,
          txid,
          error:
            "Payment completed with Pi Platform, but settlement persistence encountered partial failure.",
          settlement,
          payment: completedData,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      idempotentReplay,
      partialFailure: settlement.partialFailure,
      network: env.network,
      realm: env.realm,
      networkLabel: env.networkLabel,
      txid,
      settlement,
      payment: completedData,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Payment completion error.";
    console.error("[API_PAYMENTS_COMPLETE_ERROR]:", message);
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}