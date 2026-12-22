import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { NextRequest, NextResponse } from "next/server";
import { getMeshServerEnv } from "@/lib/pi/paymentEnv";
import {
  completePiPayment,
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

export async function POST(req: NextRequest) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  try {
    const body = await req.json().catch(() => ({}));
    const paymentId =
      typeof body?.paymentId === "string" ? body.paymentId.trim() : "";

    if (!paymentId) {
      return NextResponse.json(
        { success: false, error: "Missing paymentId." },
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

    const inspected = await fetchAndAssertPiPaymentNetwork(env, paymentId);
    if (!inspected.ok || !inspected.payment) {
      return NextResponse.json(
        {
          success: false,
          network: env.network,
          realm: env.realm,
          error: inspected.error || "Unable to inspect incomplete payment.",
        },
        { status: resolveUpstreamHttpStatus(inspected.status) }
      );
    }

    const payment = inspected.payment;
    const validation = validateInspectedPiPayment(payment);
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
    const txid =
      typeof payment.transaction?.txid === "string"
        ? payment.transaction.txid.trim()
        : "";
    const alreadyCompleted = Boolean(payment.status?.developer_completed);

    const paymentMeta =
      payment.metadata && typeof payment.metadata === "object"
        ? (payment.metadata as Record<string, unknown>)
        : null;
    const resolvedUid =
      (typeof payment.user_uid === "string" && payment.user_uid.trim()
        ? payment.user_uid.trim()
        : null) ||
      (typeof paymentMeta?.pioneer_uid === "string" &&
      paymentMeta.pioneer_uid.trim()
        ? paymentMeta.pioneer_uid.trim()
        : null) ||
      (typeof body?.uid === "string" && body.uid.trim()
        ? body.uid.trim()
        : typeof body?.pioneerUid === "string" && body.pioneerUid.trim()
        ? body.pioneerUid.trim()
        : null);
    const resolvedEscrowId =
      (typeof paymentMeta?.escrowId === "string" && paymentMeta.escrowId.trim()
        ? paymentMeta.escrowId.trim()
        : null) ||
      (typeof body?.escrowId === "string" && body.escrowId.trim()
        ? body.escrowId.trim()
        : null);
    const resolvedMerchantUid =
      (typeof paymentMeta?.merchantUid === "string" &&
      paymentMeta.merchantUid.trim()
        ? paymentMeta.merchantUid.trim()
        : null) ||
      (typeof body?.merchantUid === "string" && body.merchantUid.trim()
        ? body.merchantUid.trim()
        : null);
    const resolvedAmount =
      typeof payment.amount === "number" || typeof payment.amount === "string"
        ? payment.amount
        : null;

    if (!txid) {
      return NextResponse.json({
        success: true,
        action: "NO_TXID_YET",
        network: env.network,
        realm: env.realm,
        payment,
      });
    }

    // Verify PioneerNode standing BEFORE completing an uncompleted payment on Pi Servers
    const preCheck = await checkPioneerPaymentStanding(resolvedUid);
    if (!preCheck.allowed || preCheck.nodeFrozen) {
      return NextResponse.json(
        {
          success: false,
          network: env.network,
          realm: env.realm,
          txid,
          nodeFrozen: true,
          error:
            "Incomplete payment recovery blocked: Pioneer node is frozen or sanctioned.",
          reason: preCheck.reason,
        },
        { status: 403 }
      );
    }

    let completedAlready = alreadyCompleted;
    if (!completedAlready) {
      const completed = await completePiPayment(env, paymentId, txid);
      if (!completed.ok) {
        if (isPiAlreadyCompletedResponse(completed)) {
          completedAlready = true;
        } else {
          return NextResponse.json(
            {
              success: false,
              network: env.network,
              realm: env.realm,
              error:
                typeof completed.data?.error === "string"
                  ? completed.data.error
                  : `Incomplete payment completion failed (HTTP ${completed.status}).`,
            },
            {
              status:
                completed.status >= 400 && completed.status < 600
                  ? completed.status
                  : 502,
            }
          );
        }
      }
    }

    const settlement = await settleConfirmedPiPayment({
      paymentId,
      txid,
      network: env.network,
      realm: env.realm,
      escrowId: resolvedEscrowId,
      pioneerUid: resolvedUid,
      merchantUid: resolvedMerchantUid,
      amount: resolvedAmount ?? validation.amount,
      rawPayment: payment as Record<string, unknown>,
      precheckedStanding: preCheck,
    });

    if (settlement.nodeFrozen) {
      return NextResponse.json(
        {
          success: false,
          network: env.network,
          realm: env.realm,
          txid,
          nodeFrozen: true,
          error: "Settlement blocked: Pioneer node is frozen.",
          settlement,
        },
        { status: 403 }
      );
    }

    if (hasHardSettlementPersistenceFailure(settlement)) {
      return NextResponse.json(
        {
          success: false,
          network: env.network,
          realm: env.realm,
          txid,
          partialFailure: true,
          error:
            "Incomplete payment completed with Pi Platform, but settlement persistence encountered partial failure.",
          settlement,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      partialFailure: settlement.partialFailure,
      action: completedAlready
        ? "ALREADY_COMPLETED_SYNCED"
        : "COMPLETED_AND_SETTLED",
      network: env.network,
      realm: env.realm,
      txid,
      settlement,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Incomplete payment recovery error.";
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}