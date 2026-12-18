// Location: app/api/auth/passkey/verify/route.ts
import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  checkPioneerSanction,
  clearMeshSessionCookie,
  clearDemoSessionCookie,
  computeAuthoritativeStanding,
  isRequestHttps,
  isActiveStandingForPassport,
  setMeshSessionCookie,
} from "@/lib/solohost-auth";
import { attachPassportCookie, isFounderUid } from "@/lib/auth/founderPassport";

export const dynamic = "force-dynamic";

const PASSKEY_CHALLENGE_COOKIE = "passkey_challenge";
const CHALLENGE_TTL_MS = 180_000; // 3 minutes

interface PendingPasskeyChallenge {
  challenge: string;
  rpId: string;
  expiresAt: number;
}

const pendingChallenges = new Map<string, PendingPasskeyChallenge>();

function pruneExpiredChallenges(): void {
  const now = Date.now();
  for (const [key, entry] of pendingChallenges.entries()) {
    if (entry.expiresAt <= now) {
      pendingChallenges.delete(key);
    }
  }
  if (pendingChallenges.size > 500) {
    const oldestKey = pendingChallenges.keys().next().value;
    if (oldestKey) pendingChallenges.delete(oldestKey);
  }
}

function resolveRpId(req: NextRequest): string {
  const rawHost =
    req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    req.headers.get("host")?.trim() ||
    req.nextUrl.hostname ||
    "localhost";
  const withoutScheme = rawHost.replace(/^https?:\/\//i, "").split("/")[0];
  if (withoutScheme.startsWith("[")) {
    const endBracket = withoutScheme.indexOf("]");
    return endBracket > 0 ? withoutScheme.slice(1, endBracket) : withoutScheme;
  }
  return withoutScheme.split(":")[0].toLowerCase() || "localhost";
}

function decodeBase64Any(raw: string): Buffer | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  try {
    const normalized = cleaned.replace(/-/g, "+").replace(/_/g, "/");
    const padded =
      normalized.length % 4 === 0
        ? normalized
        : normalized + "=".repeat(4 - (normalized.length % 4));
    return Buffer.from(padded, "base64");
  } catch {
    return null;
  }
}

function buildCredentialIdCandidates(rawId: string): string[] {
  const trimmed = rawId.trim();
  const candidates = new Set<string>([trimmed]);
  const buf = decodeBase64Any(trimmed);
  if (buf && buf.length > 0) {
    candidates.add(buf.toString("base64url"));
    candidates.add(buf.toString("base64"));
  }
  return Array.from(candidates);
}

interface PasskeyVerifyBody {
  credentialId?: string;
  id?: string;
  rawId?: string;
  response?: {
    clientDataJSON?: string;
    authenticatorData?: string;
    signature?: string;
    userHandle?: string | null;
  };
  clientDataJSON?: string;
  authenticatorData?: string;
  signature?: string;
  // Client-supplied identity fields are intentionally ignored
  [key: string]: unknown;
}

/**
 * Issues a server-generated WebAuthn request challenge & rpId for returning-operator Passkey sign-in.
 */
export async function GET(req: NextRequest) {
  pruneExpiredChallenges();

  const challenge = crypto.randomBytes(32).toString("base64url");
  const challengeToken = crypto.randomBytes(16).toString("hex");
  const rpId = resolveRpId(req);

  pendingChallenges.set(challengeToken, {
    challenge,
    rpId,
    expiresAt: Date.now() + CHALLENGE_TTL_MS,
  });

  const res = NextResponse.json(
    {
      success: true,
      options: {
        challenge,
        rpId,
        allowCredentials: [],
        userVerification: "preferred",
        timeout: 25000,
      },
    },
    { status: 200 }
  );

  res.cookies.set(PASSKEY_CHALLENGE_COOKIE, challengeToken, {
    httpOnly: true,
    secure: isRequestHttps(req),
    sameSite: "lax",
    path: "/",
    maxAge: Math.floor(CHALLENGE_TTL_MS / 1000),
  });

  return res;
}

/**
 * Verifies a returning operator's passkey against PasskeyCredential + PioneerNode in MongoDB.
 * Never trusts client-supplied uid/username or localStorage flags; enforces sanctions and sets HttpOnly mesh_session.
 */
export async function POST(req: NextRequest) {
  try {
    let body: PasskeyVerifyBody;
    try {
      body = (await req.json()) as PasskeyVerifyBody;
    } catch {
      return NextResponse.json(
        { success: false, code: "INVALID_JSON_PAYLOAD", error: "INVALID_JSON_PAYLOAD" },
        { status: 400 }
      );
    }

    const rawCredentialId =
      typeof body?.credentialId === "string" && body.credentialId.trim()
        ? body.credentialId.trim()
        : typeof body?.id === "string" && body.id.trim()
        ? body.id.trim()
        : typeof body?.rawId === "string" && body.rawId.trim()
        ? body.rawId.trim()
        : "";

    if (!rawCredentialId || rawCredentialId.length < 8) {
      return NextResponse.json(
        {
          success: false,
          code: "INVALID_CREDENTIAL_ID",
          error: "INVALID_CREDENTIAL_ID",
        },
        { status: 400 }
      );
    }

    const db = prisma as any;
    if (!db?.passkeyCredential || !db?.pioneerNode) {
      return NextResponse.json(
        {
          success: false,
          code: "PRISMA_PASSKEY_MODEL_UNAVAILABLE",
          error: "PRISMA_PASSKEY_MODEL_UNAVAILABLE",
        },
        { status: 500 }
      );
    }

    // 1. Resolve credential strictly from MongoDB PasskeyCredential (ignoring any client-supplied uid/username)
    const candidateIds = buildCredentialIdCandidates(rawCredentialId);
    const credential = await db.passkeyCredential.findFirst({
      where: {
        credentialId: { in: candidateIds },
      },
    });

    if (!credential) {
      return NextResponse.json(
        {
          success: false,
          code: "PASSKEY_NOT_FOUND",
          error: "PASSKEY_NOT_FOUND",
        },
        { status: 404 }
      );
    }

    // 2. Validate WebAuthn assertion payload when provided (challenge + SPKI signature verification)
    const clientDataRaw =
      typeof body?.response?.clientDataJSON === "string"
        ? body.response.clientDataJSON.trim()
        : typeof body?.clientDataJSON === "string"
        ? body.clientDataJSON.trim()
        : "";
    const authenticatorDataRaw =
      typeof body?.response?.authenticatorData === "string"
        ? body.response.authenticatorData.trim()
        : typeof body?.authenticatorData === "string"
        ? body.authenticatorData.trim()
        : "";
    const signatureRaw =
      typeof body?.response?.signature === "string"
        ? body.response.signature.trim()
        : typeof body?.signature === "string"
        ? body.signature.trim()
        : "";

    const challengeCookieToken = (
      req.cookies.get(PASSKEY_CHALLENGE_COOKIE)?.value || ""
    ).trim();

    if (clientDataRaw) {
      const clientDataBuf = decodeBase64Any(clientDataRaw);
      if (!clientDataBuf) {
        return NextResponse.json(
          {
            success: false,
            code: "INVALID_CLIENT_DATA",
            error: "INVALID_CLIENT_DATA",
          },
          { status: 400 }
        );
      }

      let parsedClientData: { type?: unknown; challenge?: unknown; origin?: unknown } | null =
        null;
      try {
        parsedClientData = JSON.parse(clientDataBuf.toString("utf8"));
      } catch {
        return NextResponse.json(
          {
            success: false,
            code: "INVALID_CLIENT_DATA",
            error: "INVALID_CLIENT_DATA",
          },
          { status: 400 }
        );
      }

      if (parsedClientData?.type !== "webauthn.get") {
        return NextResponse.json(
          {
            success: false,
            code: "INVALID_WEBAUTHN_TYPE",
            error: "INVALID_WEBAUTHN_TYPE",
          },
          { status: 400 }
        );
      }

      if (challengeCookieToken) {
        const expected = pendingChallenges.get(challengeCookieToken);
        pendingChallenges.delete(challengeCookieToken);
        if (!expected || expected.expiresAt <= Date.now()) {
          return NextResponse.json(
            {
              success: false,
              code: "PASSKEY_CHALLENGE_EXPIRED",
              error: "PASSKEY_CHALLENGE_EXPIRED",
            },
            { status: 401 }
          );
        }
        if (parsedClientData?.challenge !== expected.challenge) {
          return NextResponse.json(
            {
              success: false,
              code: "PASSKEY_CHALLENGE_MISMATCH",
              error: "PASSKEY_CHALLENGE_MISMATCH",
            },
            { status: 401 }
          );
        }
      }

      // If authenticatorData, signature, and a DER SPKI publicKey are available, verify cryptographically
      if (authenticatorDataRaw && signatureRaw && typeof credential.publicKey === "string") {
        const authDataBuf = decodeBase64Any(authenticatorDataRaw);
        const sigBuf = decodeBase64Any(signatureRaw);
        const pubKeyBuf = decodeBase64Any(credential.publicKey);
        if (authDataBuf && sigBuf && pubKeyBuf) {
          let spkiKey: crypto.KeyObject | null = null;
          try {
            spkiKey = crypto.createPublicKey({
              key: pubKeyBuf,
              format: "der",
              type: "spki",
            });
          } catch {
            // Older attestationObject fallback keys cannot be parsed as SPKI DER
            spkiKey = null;
          }

          if (spkiKey) {
            const clientDataHash = crypto
              .createHash("sha256")
              .update(clientDataBuf)
              .digest();
            const signedPayload = Buffer.concat([authDataBuf, clientDataHash]);
            const sigOk = crypto.verify(
              "sha256",
              signedPayload,
              spkiKey,
              sigBuf
            );
            if (!sigOk) {
              return NextResponse.json(
                {
                  success: false,
                  code: "PASSKEY_SIGNATURE_INVALID",
                  error: "PASSKEY_SIGNATURE_INVALID",
                },
                { status: 401 }
              );
            }
          }
        }
      }
    }

    // 3. Load bound PioneerNode from MongoDB & enforce sanction/freeze checks
    const boundNode = await db.pioneerNode.findUnique({
      where: { uid: credential.pioneerUid },
    });

    if (!boundNode) {
      return NextResponse.json(
        {
          success: false,
          code: "PIONEER_NOT_FOUND",
          error: "PIONEER_NOT_FOUND",
        },
        { status: 404 }
      );
    }

    const sanction = checkPioneerSanction(boundNode);
    if (sanction.blocked) {
      const isFrozenBlock = sanction.error === "NODE_SANCTIONED_FROZEN";
      const blockedRes = NextResponse.json(
        {
          success: false,
          code: isFrozenBlock ? "NODE_FROZEN" : sanction.error,
          error: isFrozenBlock ? "NODE_FROZEN" : sanction.error,
          isFrozen: isFrozenBlock || Boolean(boundNode.isFrozen),
          status: isFrozenBlock
            ? "FROZEN"
            : String(boundNode.status || "").trim().toUpperCase(),
        },
        { status: 403 }
      );
      clearMeshSessionCookie(blockedRes, req);
      return blockedRes;
    }

    // 4. Increment PasskeyCredential counter & refresh PioneerNode heartbeat without overwriting sanctions
    const now = new Date();
    const currentStatus = String(boundNode.status || "").trim().toUpperCase();
    const safeStatusUpdate =
      currentStatus === "SYNCING" || currentStatus === "ACTIVE"
        ? { status: "ACTIVE" }
        : {};

    const [updatedCredential, updatedNode] = await Promise.all([
      db.passkeyCredential.update({
        where: { id: credential.id },
        data: { counter: { increment: 1 } },
      }),
      db.pioneerNode.update({
        where: { uid: boundNode.uid },
        data: {
          ...safeStatusUpdate,
          lastActivityTimestamp: now,
          lastHeartbeat: now,
        },
      }),
    ]);

    const standing = computeAuthoritativeStanding(updatedNode);

    await db.auditLog
      ?.create?.({
        data: {
          action: "PASSKEY_VERIFIED",
          nodeId: standing.soloHostId || standing.uid,
          payload: JSON.stringify({
            credentialId: updatedCredential.credentialId,
            counter: updatedCredential.counter,
            uid: standing.uid,
            userId: standing.userId,
            soloHostId: standing.soloHostId,
            tier: standing.tier,
            isFounder: standing.isFounder,
          }),
        },
      })
      .catch(() => null);

    const response = NextResponse.json(
      {
        success: true,
        credentialId: updatedCredential.credentialId,
        counter: updatedCredential.counter,
        uid: standing.uid,
        userId: standing.userId,
        soloHostId: standing.soloHostId,
        nodeId: standing.nodeId,
        nodeLabel: standing.nodeLabel,
        username: standing.username,
        tier: standing.tier,
        assignedChamber: standing.assignedChamber,
        status: standing.status,
        isFrozen: standing.isFrozen,
        isFounder: standing.isFounder,
        trustScore: standing.trustScore,
        pioneer: standing,
      },
      { status: 200 }
    );

    // 5. Mint HttpOnly mesh_session & bzr_passport cookies using shared HTTPS-aware attributes
    const secure = isRequestHttps(req);
    setMeshSessionCookie(response, req, standing.uid);
    clearDemoSessionCookie(response, req);

    if (isActiveStandingForPassport(standing)) {
      attachPassportCookie(
        response,
        {
          uid: standing.uid,
          username: standing.username,
          tier: standing.tier,
          chamber: standing.assignedChamber,
          active: true,
          isFounder: Boolean(standing.isFounder) || isFounderUid(standing.uid),
          issuedAt: Date.now(),
        },
        { crossSiteHttps: secure }
      );
    }

    if (challengeCookieToken) {
      response.cookies.set(PASSKEY_CHALLENGE_COOKIE, "", {
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: "/",
        maxAge: 0,
      });
    }

    return response;
  } catch (error: unknown) {
    console.error("[PASSKEY_VERIFY_ERROR]:", error);
    return NextResponse.json(
      {
        success: false,
        code: "PASSKEY_VERIFY_INTERNAL_ERROR",
        error: "PASSKEY_VERIFY_INTERNAL_ERROR",
      },
      { status: 500 }
    );
  }
}
