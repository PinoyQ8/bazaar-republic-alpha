// Location: app/api/network/mint-test/route.ts
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { validateToken } from "@/lib/auth/token-validation";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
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
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json(
      {
        success: false,
        error: "TEST_MINT_DISABLED_IN_PRODUCTION",
        message: "This endpoint is permanently disabled in production.",
      },
      { status: 403 }
    );
  }

  const auth = await validateToken({
    authorizationHeader: req.headers.get("authorization"),
    token: null,
    kind: "PI_OAUTH_BEARER",
    checkNodeStanding: true,
  });

  if (!auth.ok || !auth.uid) {
    return NextResponse.json(
      { success: false, code: auth.code ?? "INVALID_TOKEN", error: auth.message },
      { status: auth.httpStatus || 401 }
    );
  }

  const founderUid = (process.env.FOUNDER_PI_UID || "").trim();
  if (!founderUid || auth.uid !== founderUid) {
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
    where: { uid: auth.uid },
    data: { mbzrBalance: { increment: amount } },
    select: { uid: true, mbzrBalance: true },
  });

  return NextResponse.json({ success: true, node: updated }, { status: 200 });
}