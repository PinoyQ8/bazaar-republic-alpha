import crypto from "crypto";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { validateToken } from "@/lib/auth/token-validation";
import { prisma } from "@/lib/prisma";
import { normalizeTierLevel } from "@/app/lib/governance/tierRbac";

function signSessionToken(payload: { uid: string; user: string; tier: string }): string {
  const secret =
    process.env.SESSION_SECRET ||
    process.env.PI_API_KEY ||
    "bazaar-dev-ephemeral-session-secret";
  const encoded = Buffer.from(
    JSON.stringify({ ...payload, iat: Date.now() }),
    "utf8"
  ).toString("base64url");
  const sig = crypto
    .createHmac("sha256", secret)
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const identifier = (
      searchParams.get("uid") ||
      searchParams.get("username") ||
      ""
    ).trim();

    if (!identifier) {
      return NextResponse.json(
        { success: false, error: "Missing uid or username parameter." },
        { status: 400 }
      );
    }

    const node = await prisma.pioneerNode.findFirst({
      where: {
        OR: [
          { uid: identifier },
          { username: identifier },
          { walletAddress: identifier },
        ],
      },
      select: {
        uid: true,
        username: true,
        walletAddress: true,
        tier: true,
        assignedChamber: true,
        status: true,
        isFrozen: true,
        trustScore: true,
        uptimeShield: true,
        lastHeartbeat: true,
        lastActivityTimestamp: true,
        protocol: true,
        passkeys: {
          select: {
            credentialId: true,
            transports: true,
            createdAt: true,
          },
        },
        shieldAccount: {
          select: {
            status: true,
            targetAddress: true,
            recoveryVault: true,
            masterWeight: true,
            updatedAt: true,
          },
        },
      },
    });

    if (!node) {
      return NextResponse.json(
        { success: false, error: "Pioneer vault record not found." },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        vault: {
          uid: node.uid,
          username: node.username || node.uid,
          walletAddress: node.walletAddress || null,
          tier: node.tier,
          tierLevel: normalizeTierLevel(node.tier),
          assignedChamber: node.assignedChamber,
          status: node.status,
          isFrozen: node.isFrozen,
          trustScore: node.trustScore,
          uptimeShield: node.uptimeShield,
          protocol: node.protocol,
          lastSyncAt: (
            node.lastHeartbeat ||
            node.lastActivityTimestamp ||
            new Date()
          ).toISOString(),
          passkeyCount: node.passkeys.length,
          passkeys: node.passkeys.map((pk) => ({
            credentialId: pk.credentialId,
            transports: pk.transports,
            createdAt: pk.createdAt.toISOString(),
          })),
          shieldStatus: node.shieldAccount?.status || "UNARMED",
          shieldMasterWeight: node.shieldAccount?.masterWeight ?? 1,
          hasRecoveryVault: Boolean(node.shieldAccount?.recoveryVault),
        },
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[MESH-VAULT GET ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "Failed to load Pioneer vault state." },
      { status: 500 }
    );
  }
}

/**
 * MESH PROTOCOL: SECURE VAULT IDENTITY ADJUDICATOR
 * Verifies Pi Browser access tokens and derives clearance strictly from bzr-db.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));

    const auth = await validateToken({
      authorizationHeader: request.headers.get("authorization"),
      token: typeof body?.accessToken === "string" ? body.accessToken : null,
      kind: "PI_OAUTH_BEARER",
      checkNodeStanding: true,
    });

    if (!auth.ok || !auth.uid) {
      return NextResponse.json(
        {
          success: false,
          code: auth.code ?? "INVALID_TOKEN",
          error: auth.message,
        },
        { status: auth.ok ? 401 : auth.httpStatus }
      );
    }

    const verifiedUid = auth.uid;
    const verifiedUsername = auth.username || auth.uid;

    const node = await prisma.pioneerNode.findUnique({
      where: { uid: verifiedUid },
      select: {
        uid: true,
        username: true,
        tier: true,
        assignedChamber: true,
        status: true,
        isFrozen: true,
        quarantineStatus: true,
      },
    });

    if (
      node &&
      (node.isFrozen ||
        node.status === "FROZEN" ||
        node.status === "SUSPENDED" ||
        node.status === "QUARANTINED" ||
        node.quarantineStatus === "QUARANTINED")
    ) {
      return NextResponse.json(
        {
          success: false,
          code: "NODE_SANCTIONED",
          error: "Vault access blocked: account is frozen or quarantined.",
        },
        { status: 403 }
      );
    }

    const canonicalUid = verifiedUid;
    const canonicalUser = node?.username || verifiedUsername || canonicalUid;
    const configuredFounderUid = (process.env.FOUNDER_PI_UID || "").trim();
    const isFounder =
      Boolean(configuredFounderUid && canonicalUid === configuredFounderUid) ||
      node?.tier === "BAZAAR_FOUNDER" ||
      node?.assignedChamber === "FOUNDER";
    const clearanceTier = isFounder
      ? "BAZAAR_FOUNDER"
      : String(node?.tier || "CITIZEN");

    const signedToken = signSessionToken({
      uid: canonicalUid,
      user: canonicalUser,
      tier: clearanceTier,
    });

    const response = NextResponse.json({
      success: true,
      message: "Vault session verified against bzr-db.",
      uid: canonicalUid,
      clearanceTier,
      tierLevel: normalizeTierLevel(clearanceTier),
      user: canonicalUser,
    });

    response.cookies.set({
      name: "mesh_session_token",
      value: signedToken,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 3,
    });

    response.cookies.set({
      name: "mesh_user_state",
      value: JSON.stringify({
        uid: canonicalUid,
        user: canonicalUser,
        tier: clearanceTier,
      }),
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 3,
    });

    return response;
  } catch (error) {
    console.error("[MESH-VAULT MATRIX PANIC]:", error);
    return NextResponse.json(
      { success: false, error: "Vault Isolation Matrix Failure." },
      { status: 500 }
    );
  }
}
