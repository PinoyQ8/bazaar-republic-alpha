import crypto from "crypto";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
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
    const accessToken = typeof body?.accessToken === "string" ? body.accessToken.trim() : "";
    const username = typeof body?.username === "string" ? body.username.trim() : "";
    const requestedUid = typeof body?.uid === "string" ? body.uid.trim() : "";

    if (!accessToken || (!username && !requestedUid)) {
      return NextResponse.json(
        { success: false, error: "Malformed payload signatures." },
        { status: 400 }
      );
    }

    let isTokenVerified = false;
    let verifiedUid = requestedUid;
    let finalUsername = username;

    if (process.env.NODE_ENV === "production") {
      if (!process.env.PI_API_KEY) {
        return NextResponse.json(
          { success: false, error: "Gateway configuration stasis fault." },
          { status: 500 }
        );
      }

      try {
        const piNetworkResponse = await fetch("https://api.minepi.com/v2/me", {
          method: "GET",
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        });

        if (piNetworkResponse.ok) {
          const piUserData = (await piNetworkResponse.json()) as {
            uid?: string;
            username?: string;
          };
          const apiUid = String(piUserData?.uid || "").trim();
          const apiUsername = String(piUserData?.username || "").trim();
          const matchesUsername = !finalUsername || apiUsername === finalUsername;
          const matchesUid = !requestedUid || apiUid === requestedUid;

          if (apiUid && matchesUsername && matchesUid) {
            isTokenVerified = true;
            verifiedUid = apiUid;
            finalUsername = apiUsername || finalUsername || apiUid;
          }
        }
      } catch {
        return NextResponse.json(
          { success: false, error: "External ecosystem sync timeout." },
          { status: 502 }
        );
      }
    } else {
      isTokenVerified = accessToken.length >= 20;
    }

    if (!isTokenVerified) {
      return NextResponse.json(
        { success: false, error: "Cryptographic validation failed or expired." },
        { status: 401 }
      );
    }

    const node = await prisma.pioneerNode.findFirst({
      where: {
        OR: [
          ...(verifiedUid ? [{ uid: verifiedUid }] : []),
          ...(finalUsername ? [{ username: finalUsername }] : []),
        ],
      },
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
        node.quarantineStatus === "QUARANTINED")
    ) {
      return NextResponse.json(
        { success: false, error: "Vault access blocked: account is frozen or quarantined." },
        { status: 403 }
      );
    }

    const canonicalUid = node?.uid || verifiedUid || finalUsername;
    const canonicalUser = node?.username || finalUsername || canonicalUid;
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
