// Location: app/api/balance/route.ts
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { authorizeMutatingRoute } from "@/lib/auth/route-guards";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function resolveTargetUid(
  requestedUid: string | null | undefined,
  guard: { callerUid: string; isFounder: boolean; authSource: string }
): { ok: true; uid: string } | { ok: false; response: NextResponse } {
  const cleanRequested = typeof requestedUid === "string" ? requestedUid.trim() : "";
  const privileged = guard.isFounder || guard.authSource === "ADMIN_SECRET";

  if (cleanRequested && !privileged && cleanRequested !== guard.callerUid) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          success: false,
          code: "TOKEN_UID_MISMATCH",
          error: "Requested balance UID does not match verified caller.",
        },
        { status: 403 }
      ),
    };
  }

  if (guard.authSource === "ADMIN_SECRET" && !cleanRequested) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          success: false,
          code: "MISSING_TARGET_UID",
          error: "Admin balance requests must specify a target uid.",
        },
        { status: 400 }
      ),
    };
  }

  return {
    ok: true,
    uid: privileged && cleanRequested ? cleanRequested : guard.callerUid,
  };
}

export async function GET(req: NextRequest) {
  try {
    const guard = await authorizeMutatingRoute(req, "OWNER_OR_ADMIN");
    if (!guard.ok) return guard.response;

    const { searchParams } = new URL(req.url);
    const requestedUid = searchParams.get("uid") || searchParams.get("userId");
    const target = resolveTargetUid(requestedUid, guard);
    if (!target.ok) return target.response;

    const node = await prisma.pioneerNode.findUnique({
      where: { uid: target.uid },
      select: {
        uid: true,
        username: true,
        tier: true,
        status: true,
        mbzrBalance: true,
        mbzrBalanceSubunits: true,
        mbzrBalanceFormatted: true,
        mintedPiTotal: true,
        dormancyPiBalance: true,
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
      { success: true, callerUid: guard.callerUid, balance: node },
      { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (err: unknown) {
    console.error("[GET /api/balance]:", err);
    return NextResponse.json(
      { success: false, error: "BALANCE_READ_FAULT" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const guard = await authorizeMutatingRoute(req, "OWNER_OR_ADMIN");
    if (!guard.ok) return guard.response;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const requestedUid =
      typeof body?.uid === "string"
        ? body.uid
        : typeof body?.userId === "string"
          ? body.userId
          : null;

    const target = resolveTargetUid(requestedUid, guard);
    if (!target.ok) return target.response;

    // Any balance adjustment/sync requires Founder or ADMIN_SECRET clearance
    const privileged = guard.isFounder || guard.authSource === "ADMIN_SECRET";
    if (!privileged) {
      return NextResponse.json(
        { success: false, error: "FOUNDER_CLEARANCE_REQUIRED" },
        { status: 403 }
      );
    }

    const node = await prisma.pioneerNode.findUnique({
      where: { uid: target.uid },
      select: {
        uid: true,
        username: true,
        tier: true,
        status: true,
        mbzrBalance: true,
        mbzrBalanceSubunits: true,
        mbzrBalanceFormatted: true,
        mintedPiTotal: true,
        dormancyPiBalance: true,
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
      { success: true, callerUid: guard.callerUid, balance: node },
      { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (err: unknown) {
    console.error("[POST /api/balance]:", err);
    return NextResponse.json(
      { success: false, error: "BALANCE_MUTATION_FAULT" },
      { status: 500 }
    );
  }
}