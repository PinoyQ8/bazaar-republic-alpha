import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { validateToken } from "@/lib/auth/token-validation";
import { attachPassportCookie, isFounderUid } from "@/lib/auth/founderPassport";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const wallet = (searchParams.get("wallet") || "").trim();
  const uid = (searchParams.get("uid") || "").trim();

  if (!wallet && !uid) {
    return NextResponse.json(
      { active: false, error: "Missing wallet or uid query parameter." },
      { status: 400 }
    );
  }

  try {
    if (!prisma) {
      throw new Error("Prisma client uninitialized");
    }

    const whereClause =
      wallet && uid
        ? { OR: [{ walletAddress: wallet }, { uid }, { username: uid }] }
        : wallet
        ? { walletAddress: wallet }
        : { OR: [{ uid }, { username: uid }, { walletAddress: uid }] };

    const pioneer = await prisma.pioneerNode.findFirst({
      where: whereClause,
      select: {
        id: true,
        uid: true,
        username: true,
        walletAddress: true,
        tier: true,
        assignedChamber: true,
        status: true,
        isFrozen: true,
        trustScore: true,
        uptimeShield: true,
        stakedPi: true,
        mintedPiTotal: true,
        dormancyPiBalance: true,
        mbzrBalance: true,
        mbzrBalanceSubunits: true,
        mbzrBalanceFormatted: true,
        syncState: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!pioneer) {
      return NextResponse.json(
        {
          active: false,
          registered: false,
          message: "Pioneer node not found in state ledger.",
        },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        active: !pioneer.isFrozen && String(pioneer.status).toUpperCase() === "ACTIVE",
        registered: true,
        pioneer,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error("[PASSPORT_QUERY_ERROR]:", error);
    return NextResponse.json(
      {
        active: false,
        degraded: true,
        error: "STATE_LEDGER_TEMPORARILY_OFFLINE",
        details: error?.message,
      },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const auth = await validateToken({
      authorizationHeader: req.headers.get("authorization"),
      token: typeof body?.accessToken === "string" ? body.accessToken : null,
      kind: "PI_OAUTH_BEARER",
      checkNodeStanding: false,
    });

    if (!auth.ok || !auth.uid || !auth.username) {
      return NextResponse.json(
        { success: false, active: false, error: auth.code || "INVALID_PI_TOKEN" },
        { status: auth.httpStatus || 401 }
      );
    }

    const founder = isFounderUid(auth.uid);
    if (!founder) {
      return NextResponse.json(
        {
          success: false,
          active: false,
          error: "FOUNDER_PASSPORT_ISSUANCE_ONLY",
          message: "Only the verified Founder UID can self-issue the Genesis Founder Passport.",
        },
        { status: 403 }
      );
    }

    const pioneer = await prisma.pioneerNode.upsert({
      where: { uid: auth.uid },
      update: {
        username: auth.username,
        tier: "BAZAAR_FOUNDER",
        assignedChamber: "FOUNDER",
        status: "ACTIVE",
        isFrozen: false,
        freezeReason: null,
      },
      create: {
        uid: auth.uid,
        username: auth.username,
        tier: "BAZAAR_FOUNDER",
        assignedChamber: "FOUNDER",
        status: "ACTIVE",
        isFrozen: false,
        trustScore: 100.0,
      },
    });

    const response = NextResponse.json(
      {
        success: true,
        active: true,
        registered: true,
        isFounder: true,
        pioneer,
      },
      { status: 200 }
    );

    attachPassportCookie(response, {
      uid: auth.uid,
      username: auth.username,
      tier: "BAZAAR_FOUNDER",
      chamber: "FOUNDER",
      active: true,
      isFounder: true,
      issuedAt: Date.now(),
    });

    return response;
  } catch (error: any) {
    console.error("[PASSPORT_ISSUE_ERROR]:", error);
    return NextResponse.json(
      { success: false, active: false, error: error?.message || "PASSPORT_ISSUANCE_FAILED" },
      { status: 500 }
    );
  }
}
