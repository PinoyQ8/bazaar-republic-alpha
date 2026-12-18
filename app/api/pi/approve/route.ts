import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { NextRequest, NextResponse } from "next/server";
import { getMeshServerEnv } from "@/lib/pi/paymentEnv";
import {
  approvePiPayment,
  fetchAndAssertPiPaymentNetwork,
} from "@/lib/pi/piPlatform";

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

    const env = getMeshServerEnv({ requireApiKey: true, req });

    // 1. Inspect payment details & assert network alignment before approving
    const inspectRes = await fetchAndAssertPiPaymentNetwork(env, paymentId);
    if (!inspectRes.ok || !inspectRes.payment) {
      console.error("[PI-APPROVE INSPECT FAILED]", inspectRes.status, inspectRes.error);
      return NextResponse.json(
        {
          success: false,
          error: inspectRes.error || "Failed to verify payment with Pi Platform.",
        },
        { status: inspectRes.status }
      );
    }

    const amount = Number(inspectRes.payment.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json(
        { success: false, error: "Invalid PI payment amount." },
        { status: 400 }
      );
    }

    // 2. Approve payment with Pi Platform API
    console.log(
      `[PI-APPROVE] Approving ${amount} PI (${env.network}) for paymentId: ${paymentId}`
    );
    const approveRes = await approvePiPayment(env, paymentId);
    if (!approveRes.ok) {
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