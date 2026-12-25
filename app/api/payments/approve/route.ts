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
    RATE_LIMIT_POLICIES.paymentApprove
  );
  if (rateLimited) return rateLimited;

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

    const piUserUid =
      typeof check.payment?.user_uid === "string" && check.payment.user_uid.trim()
        ? check.payment.user_uid.trim()
        : typeof body?.pioneerUid === "string" && body.pioneerUid.trim()
        ? body.pioneerUid.trim()
        : null;
    const standing = await checkPioneerPaymentStanding(piUserUid);
    if (!standing.allowed || standing.nodeFrozen) {
      return NextResponse.json(
        {
          success: false,
          network: env.network,
          realm: env.realm,
          nodeFrozen: true,
          error: "Payment approval blocked: Pioneer node is frozen or sanctioned.",
          reason: standing.reason,
        },
        { status: 403 }
      );
    }

    // Idempotent replay: if Pi Platform already marked this payment developer_approved, return 200 immediately
    if (check.payment?.status?.developer_approved) {
      return NextResponse.json({
        success: true,
        idempotentReplay: true,
        network: env.network,
        realm: env.realm,
        networkLabel: env.networkLabel,
        payment: check.payment,
      });
    }

    const approved = await approvePiPayment(env, paymentId);
    if (!approved.ok) {
      if (isPiAlreadyApprovedResponse(approved)) {
        return NextResponse.json({
          success: true,
          idempotentReplay: true,
          network: env.network,
          realm: env.realm,
          networkLabel: env.networkLabel,
          payment: approved.data?.payment ?? check.payment ?? approved.data,
        });
      }
      return NextResponse.json(
        {
          success: false,
          network: env.network,
          realm: env.realm,
          error:
            typeof approved.data?.error === "string"
              ? approved.data.error
              : `Pi payment approval rejected (HTTP ${approved.status}).`,
        },
        {
          status:
            approved.status >= 400 && approved.status < 600
              ? approved.status
              : 502,
        }
      );
    }

    return NextResponse.json({
      success: true,
      network: env.network,
      realm: env.realm,
      networkLabel: env.networkLabel,
      payment: approved.data,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Payment approval error.";
    console.error("[API_PAYMENTS_APPROVE_ERROR]:", message);
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}