// Location: app/api/network/balance/route.ts
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { authorizeMutatingRoute } from "@/lib/auth/route-guards";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: NextRequest) {
  try {
    const guard = await authorizeMutatingRoute(req, "OWNER_OR_ADMIN");
    if (!guard.ok) return guard.response;

    const { searchParams } = new URL(req.url);
    const requestedUid = (
      searchParams.get("uid") ||
      searchParams.get("userId") ||
      ""
    ).trim();
    const privileged = guard.isFounder || guard.authSource === "ADMIN_SECRET";

    if (requestedUid && !privileged && requestedUid !== guard.callerUid) {
      return NextResponse.json(
        {
          success: false,
          code: "TOKEN_UID_MISMATCH",
          error: "Requested balance UID does not match verified caller.",
        },
        { status: 403 }
      );
    }

    if (guard.authSource === "ADMIN_SECRET" && !requestedUid) {
      return NextResponse.json(
        {
          success: false,
          code: "MISSING_TARGET_UID",
          error: "Admin balance requests must specify a target uid.",
        },
        { status: 400 }
      );
    }

    const targetUid = privileged && requestedUid ? requestedUid : guard.callerUid;

    const node = await prisma.pioneerNode.findUnique({
      where: { uid: targetUid },
      select: {
        uid: true,
        username: true,
        tier: true,
        status: true,
        mbzrBalance: true,
        mbzrBalanceSubunits: true,
        mbzrBalanceFormatted: true,
        stakedPi: true,
      },
    });

    if (!node) {
      return NextResponse.json(
        { success: false, error: "PIONEER_NODE_NOT_FOUND" },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        uid: node.uid,
        balance: node.mbzrBalance,
        mbzrBalanceSubunits: node.mbzrBalanceSubunits,
        mbzrBalanceFormatted: node.mbzrBalanceFormatted,
        stakedPi: node.stakedPi,
        status: node.status,
      },
      { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (err: unknown) {
    console.error("[GET /api/network/balance]:", err);
    return NextResponse.json(
      { success: false, error: "NETWORK_BALANCE_READ_FAULT" },
      { status: 500 }
    );
  }
}