// Location: app/api/network/mint-test/route.ts
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { authorizeMutatingRoute } from "@/lib/auth/route-guards";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function isProductionRuntime(): boolean {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL_ENV === "production"
  );
}

function productionBlockedResponse(): NextResponse {
  return NextResponse.json(
    {
      success: false,
      error: "TEST_MINT_DISABLED_IN_PRODUCTION",
      message: "This endpoint is permanently disabled in production.",
    },
    { status: 403 }
  );
}

export async function GET() {
  if (isProductionRuntime()) {
    return productionBlockedResponse();
  }

  return NextResponse.json(
    {
      success: false,
      error: "METHOD_NOT_ALLOWED",
      message: "Test minting is disabled on GET.",
    },
    { status: 405, headers: { Allow: "POST" } }
  );
}

export async function POST(req: NextRequest) {
  if (isProductionRuntime()) {
    return productionBlockedResponse();
  }

  const guard = await authorizeMutatingRoute(req, "ADMIN_MUTATION");
  if (!guard.ok) return guard.response;

  // Non-prod test minting requires an authenticated Founder identity (not anonymous or generic admin secret)
  if (!guard.isFounder || guard.authSource === "ADMIN_SECRET") {
    return NextResponse.json(
      { success: false, error: "FOUNDER_CLEARANCE_REQUIRED" },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const amount = Number(body?.amount ?? 5000);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000) {
    return NextResponse.json(
      { success: false, error: "INVALID_MINT_AMOUNT" },
      { status: 400 }
    );
  }

  const updated = await prisma.pioneerNode.update({
    where: { uid: guard.callerUid },
    data: { mbzrBalance: { increment: amount } },
    select: { uid: true, mbzrBalance: true },
  });

  return NextResponse.json(
    { success: true, node: updated },
    { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}