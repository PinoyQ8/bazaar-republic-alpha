// Location: app/api/mesh-transactions/resolve/route.ts
import { NextRequest, NextResponse } from "next/server";
import { authorizeMutatingRoute } from "@/lib/auth/route-guards";
import { getMeshServerEnv } from "@/lib/pi/paymentEnv";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(request: NextRequest) {
  const guard = await authorizeMutatingRoute(request, "ADMIN_MUTATION");
  if (!guard.ok) return guard.response;

  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const paymentId =
      typeof body?.paymentId === "string" ? body.paymentId.trim() : "";
    const txid = typeof body?.txid === "string" ? body.txid.trim() : "";

    if (!paymentId || !txid) {
      return NextResponse.json(
        { success: false, error: "MISSING_PAYMENT_IDENTIFIER_OR_TXID" },
        { status: 400 }
      );
    }

    const env = getMeshServerEnv({
      req: request,
      explicitNetwork: typeof body?.network === "string" ? body.network : null,
      requireApiKey: false,
    });

    if (!env.piApiKey) {
      return NextResponse.json(
        {
          success: false,
          error: "PI_API_KEY_NOT_CONFIGURED",
          network: env.network,
        },
        { status: 503 }
      );
    }

    const piResponse = await fetch(
      `${env.piApiBaseUrl}/payments/${encodeURIComponent(paymentId)}/complete`,
      {
        method: "POST",
        headers: {
          Authorization: `Key ${env.piApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ txid }),
        signal: AbortSignal.timeout(10_000),
      }
    );

    if (!piResponse.ok) {
      console.error(
        `[POST /api/mesh-transactions/resolve] Pi Platform rejected completion (HTTP ${piResponse.status}).`
      );
      return NextResponse.json(
        { success: false, error: "PI_SERVER_REJECTED_COMPLETION" },
        { status: piResponse.status >= 400 && piResponse.status < 600 ? piResponse.status : 502 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        resolvedBy: guard.callerUid,
        network: env.network,
        message: "Ghost transaction resolved.",
      },
      { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    console.error("[POST /api/mesh-transactions/resolve] Resolution API failed:", error instanceof Error ? error.message : "UNKNOWN_ERROR");
    return NextResponse.json(
      { success: false, error: "INTERNAL_SERVER_ERROR" },
      { status: 500 }
    );
  }
}
