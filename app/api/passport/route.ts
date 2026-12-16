import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { validateToken } from "@/lib/auth/token-validation";
import {
  attachPassportCookie,
  isFounderUid,
  PASSPORT_COOKIE_NAME,
  PassportCookiePayload,
  verifyPassportToken,
} from "@/lib/auth/founderPassport";
import {
  clearDemoSessionCookie,
  isActiveStandingForPassport,
  isRequestHttps,
  setMeshSessionCookie,
  syncAndEnforcePioneerStanding,
} from "@/lib/solohost-auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const PIONEER_SELECT = {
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
} as const;

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const queryWallet = (searchParams.get("wallet") || "").trim();
  const queryUid = (searchParams.get("uid") || "").trim();

  let wallet = queryWallet;
  let uid = queryUid;
  let cookiePayload: PassportCookiePayload | null = null;

  if (!wallet && !uid) {
    try {
      const cookieStore = await cookies();
      const rawCookie = cookieStore.get(PASSPORT_COOKIE_NAME)?.value;
      cookiePayload = verifyPassportToken(rawCookie);
      if (cookiePayload?.uid) {
        uid = cookiePayload.uid.trim();
      }
    } catch {
      cookiePayload = null;
    }
  }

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
      select: PIONEER_SELECT,
    });

    if (!pioneer) {
      if (cookiePayload?.active && uid && isFounderUid(uid)) {
        const now = new Date().toISOString();
        return NextResponse.json(
          {
            active: true,
            registered: true,
            source: "passport_cookie_fallback",
            pioneer: {
              id: `founder-${uid}`,
              uid,
              username: cookiePayload.username || "PinoyQ8",
              walletAddress: null,
              tier: "BAZAAR_FOUNDER",
              assignedChamber: "FOUNDER",
              status: "ACTIVE",
              isFrozen: false,
              trustScore: 100,
              uptimeShield: 100,
              stakedPi: 0,
              mintedPiTotal: 0,
              dormancyPiBalance: 0,
              mbzrBalance: 0,
              mbzrBalanceSubunits: "0",
              mbzrBalanceFormatted: "0",
              syncState: "COOKIE_VERIFIED",
              createdAt: now,
              updatedAt: now,
            },
          },
          { status: 200 }
        );
      }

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
    const secure = isRequestHttps(req);

    if (founder) {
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

      setMeshSessionCookie(response, req, auth.uid);
      clearDemoSessionCookie(response, req);
      attachPassportCookie(
        response,
        {
          uid: auth.uid,
          username: auth.username,
          tier: "BAZAAR_FOUNDER",
          chamber: "FOUNDER",
          active: true,
          isFounder: true,
          issuedAt: Date.now(),
        },
        { crossSiteHttps: secure }
      );

      return response;
    }

    const standingRes = await syncAndEnforcePioneerStanding({
      verifiedUid: auth.uid,
      verifiedUsername: auth.username,
    });

    if (!standingRes.ok) {
      return NextResponse.json(
        {
          success: false,
          active: false,
          error: standingRes.error,
        },
        { status: standingRes.status }
      );
    }

    const isActive = isActiveStandingForPassport(standingRes.standing);
    const response = NextResponse.json(
      {
        success: true,
        active: isActive,
        registered: true,
        isFounder: false,
        pioneer: standingRes.pioneer,
        standing: standingRes.standing,
      },
      { status: 200 }
    );

    setMeshSessionCookie(response, req, standingRes.standing.uid);
    clearDemoSessionCookie(response, req);

    if (isActive) {
      attachPassportCookie(
        response,
        {
          uid: standingRes.standing.uid,
          username: standingRes.standing.username,
          tier: standingRes.standing.tier,
          chamber: standingRes.standing.assignedChamber,
          active: true,
          isFounder: false,
          issuedAt: Date.now(),
        },
        { crossSiteHttps: secure }
      );
    }

    return response;
  } catch (error: any) {
    console.error("[PASSPORT_ISSUE_ERROR]:", error);
    return NextResponse.json(
      { success: false, active: false, error: error?.message || "PASSPORT_ISSUANCE_FAILED" },
      { status: 500 }
    );
  }
}