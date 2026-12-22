import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { NextRequest, NextResponse } from "next/server";
import { getMeshServerEnv } from "@/lib/pi/paymentEnv";
import {
  approvePiPayment,
  fetchAndAssertPiPaymentNetwork,
  isPiAlreadyApprovedResponse,
  resolveUpstreamHttpStatus,
  validateInspectedPiPayment,
} from "@/lib/pi/piPlatform";
import { checkPioneerPaymentStanding } from "@/lib/pi/settlementHook";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  try {
    const body = await req.json().catch(() => null);
    const paymentId =
      typeof body?.paymentId === "string" ? body.paymentId.trim() : "";

    if (!paymentId) {
      return NextResponse.json(
        { success: false, error: "paymentId is required." },
        { status: 400 }
      );
    }

    const env = getMeshServerEnv({ requireApiKey: false, req });
    if (!env.piApiKey) {
      return NextResponse.json(
        {
          success: false,
          code: "PI_API_KEY_NOT_CONFIGURED",
          error: `Missing server Pi API key for ${env.network.toUpperCase()} (${
            env.network === "mainnet"
              ? "PI_MAINNET_API_KEY"
              : "PI_TESTNET_API_KEY"
          }).`,
        },
        { status: 503 }
      );
    }

    // 1. Inspect payment details & assert network alignment before approving
    const inspectRes = await fetchAndAssertPiPaymentNetwork(env, paymentId);
    if (!inspectRes.ok || !inspectRes.payment) {
      console.error("[PI-APPROVE INSPECT FAILED]", inspectRes.status, inspectRes.error);
      return NextResponse.json(
        {
          success: false,
          error: inspectRes.error || "Failed to verify payment with Pi Platform.",
        },
        { status: resolveUpstreamHttpStatus(inspectRes.status) }
      );
    }

    const validation = validateInspectedPiPayment(inspectRes.payment);
    if (!validation.ok) {
      return NextResponse.json(
        { success: false, error: validation.error },
        { status: validation.status }
      );
    }

    const piUserUid =
      typeof inspectRes.payment.user_uid === "string" &&
      inspectRes.payment.user_uid.trim()
        ? inspectRes.payment.user_uid.trim()
        : typeof body?.pioneerUid === "string" && body.pioneerUid.trim()
        ? body.pioneerUid.trim()
        : null;
    const standing = await checkPioneerPaymentStanding(piUserUid);
    if (!standing.allowed || standing.nodeFrozen) {
      return NextResponse.json(
        {
          success: false,
          nodeFrozen: true,
          error: "Payment approval blocked: Pioneer node is frozen or sanctioned.",
          reason: standing.reason,
        },
        { status: 403 }
      );
    }

    const amount = validation.amount;

    if (inspectRes.payment.status?.developer_approved) {
      return NextResponse.json({
        success: true,
        idempotentReplay: true,
        asset: "PI",
        amount,
        payment: inspectRes.payment,
      });
    }

    // 2. Approve payment with Pi Platform API
    console.log(
      `[PI-APPROVE] Approving ${amount} PI (${env.network}) for paymentId: ${paymentId}`
    );
    const approveRes = await approvePiPayment(env, paymentId);
    if (!approveRes.ok) {
      if (isPiAlreadyApprovedResponse(approveRes)) {
        return NextResponse.json({
          success: true,
          idempotentReplay: true,
          asset: "PI",
          amount,
          payment: approveRes.data?.payment ?? inspectRes.payment ?? approveRes.data,
        });
      }
      console.error("[PI-APPROVE REJECTED]", approveRes.status);
      return NextResponse.json(
        {
          success: false,
          error:
            (typeof approveRes.data?.message === "string" && approveRes.data.message) ||
            (typeof approveRes.data?.error === "string" && approveRes.data.error) ||
            "Pi Platform rejected payment approval.",
          details: approveRes.data,
        },
        { status: approveRes.status }
      );
    }

    return NextResponse.json({
      success: true,
      asset: "PI",
      amount,
      payment: approveRes.data,
    });
  } catch (err: any) {
    console.error("[PI-APPROVE CRASH]", err?.message || err);
    return NextResponse.json(
      { success: false, error: err?.message || "Internal error approving Pi payment." },
      { status: 500 }
    );
  }
}