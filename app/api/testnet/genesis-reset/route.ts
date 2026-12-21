// Location: app/api/testnet/genesis-reset/route.ts
import { NextRequest, NextResponse } from "next/server";
import { validateToken } from "@/lib/auth/token-validation";
import { readMeshSessionCookie } from "@/lib/solohost-auth";
import { prisma } from "@/lib/prisma";
import { resolveMeshNetwork } from "@/lib/pi/paymentEnv";
import { isVerifiedFounderUid } from "@/lib/founder-auth";

export const dynamic = "force-dynamic";

const REQUIRED_CONFIRMATION_PHRASE = "RESET TESTNET";
const RATE_LIMIT_WINDOW_MS = 60_000;

type ResetScope = "ACADEMY_ONLY" | "TESTER_PROFILE";

function isAllowlistedGenesisTesterUid(uid: string): boolean {
  const normalized = uid.trim();
  if (!normalized) return false;
  if (isVerifiedFounderUid(normalized)) return true;

  const extraTesters = (process.env.GENESIS_TESTER_UIDS || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

  return extraTesters.includes(normalized);
}

export async function POST(request: NextRequest) {
  try {
    // LAYER 1: Strict Fail-Closed Testnet / Non-Production Gate
    const hostHeader =
      request.headers.get("x-forwarded-host") ||
      request.headers.get("host") ||
      request.headers.get("origin") ||
      request.url;
    const resolvedNetwork = resolveMeshNetwork({ hostOrOrigin: hostHeader });
    const sandboxDisabled = process.env.NEXT_PUBLIC_PI_SANDBOX === "false";
    const explicitServerOptIn =
      process.env.ALLOW_GENESIS_TESTER_RESET === "true";

    if (
      resolvedNetwork !== "testnet" ||
      sandboxDisabled ||
      !explicitServerOptIn
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "NOT_AVAILABLE_IN_THIS_ENVIRONMENT",
          message:
            "Genesis Tester Reset is strictly disabled outside authorized Testnet environments.",
        },
        { status: 404 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const requestedUid = String(
      body?.uid || body?.citizen_uid || request.headers.get("x-pioneer-uid") || ""
    ).trim();
    const confirmationPhrase = String(body?.confirmationPhrase || "").trim();
    const acknowledgeScope = body?.acknowledgeScope === true;
    const rawScope = String(body?.resetScope || "ACADEMY_ONLY")
      .trim()
      .toUpperCase();
    const resetScope: ResetScope | null =
      rawScope === "ACADEMY_ONLY" || rawScope === "TESTER_PROFILE"
        ? rawScope
        : null;

    if (!resetScope) {
      return NextResponse.json(
        {
          success: false,
          error: "INVALID_RESET_SCOPE",
          message: "resetScope must be ACADEMY_ONLY or TESTER_PROFILE.",
        },
        { status: 400 }
      );
    }

    if (
      confirmationPhrase !== REQUIRED_CONFIRMATION_PHRASE ||
      !acknowledgeScope
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "CONFIRMATION_REQUIRED",
          message: `Type "${REQUIRED_CONFIRMATION_PHRASE}" and confirm the scope checklist to proceed.`,
        },
        { status: 400 }
      );
    }

    // LAYER 2: Authenticated Session & Strict Ownership Check
    const authHeader = request.headers.get("authorization");
    const bodyToken =
      typeof body?.accessToken === "string" ? body.accessToken : null;
    const hasToken =
      Boolean(authHeader && authHeader.trim().length > 0) ||
      Boolean(bodyToken && bodyToken.trim().length > 0);
    const sessionCookieUid = readMeshSessionCookie(request);

    let verifiedUid = "";

    if (hasToken) {
      const auth = await validateToken({
        authorizationHeader: authHeader,
        token: bodyToken,
        kind: "PI_OAUTH_BEARER",
        checkNodeStanding: true,
      });
      if (!auth.ok || !auth.uid) {
        const code = auth.code ?? "INVALID_TOKEN";
        return NextResponse.json(
          {
            success: false,
            code,
            error:
              code === "UPSTREAM_UNAVAILABLE"
                ? "PI_IDENTITY_UNREACHABLE"
                : code === "NODE_SANCTIONED"
                ? "PANIC_LOCK_OR_SANCTION_ACTIVE"
                : code === "MISSING_TOKEN" || code === "MALFORMED_TOKEN"
                ? "MISSING_PI_ACCESS_TOKEN"
                : "INVALID_PI_ACCESS_TOKEN",
            message:
              code === "UPSTREAM_UNAVAILABLE"
                ? "Pi identity verification service is temporarily unreachable."
                : code === "NODE_SANCTIONED"
                ? "Reset is blocked while an account safety freeze, quarantine, or suspension is active. Complete /recovery first."
                : auth.message,
          },
          { status: auth.ok ? 401 : auth.httpStatus }
        );
      }
      verifiedUid = auth.uid;
    } else {
      const allowLocalDev =
        process.env.NODE_ENV !== "production" &&
        process.env.ALLOW_DEV_ROLE_OVERRIDE === "true" &&
        Boolean(requestedUid) &&
        (sessionCookieUid === requestedUid ||
          request.headers.get("x-pioneer-local") === "1");

      if (!allowLocalDev) {
        return NextResponse.json(
          {
            success: false,
            code: "MISSING_TOKEN",
            error: "MISSING_PI_ACCESS_TOKEN",
            message:
              "Sign in with Pi Browser to authorize a Testnet Genesis reset.",
          },
          { status: 401 }
        );
      }
      verifiedUid = requestedUid;
    }

    if (requestedUid && requestedUid !== verifiedUid) {
      return NextResponse.json(
        {
          success: false,
          error: "OWNERSHIP_MISMATCH",
          message: "Genesis testers may only reset their own Testnet account.",
        },
        { status: 403 }
      );
    }

    const node = await prisma.pioneerNode.findUnique({
      where: { uid: verifiedUid },
    });

    if (!node) {
      return NextResponse.json(
        {
          success: false,
          error: "PIONEER_NOT_FOUND",
          message: "Pioneer account not found in bzr-db.",
        },
        { status: 404 }
      );
    }

    // LAYER 3: Never Bypass Panic-Lock, Quarantine, or Suspension
    const nodeStatus = String(node.status || "").toUpperCase();
    const quarantineStatus = String(node.quarantineStatus || "NONE").toUpperCase();
    if (
      node.isFrozen ||
      nodeStatus !== "ACTIVE" ||
      quarantineStatus !== "NONE" ||
      node.isUnderRemoteRescue
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "PANIC_LOCK_OR_SANCTION_ACTIVE",
          message:
            "Reset is blocked while an account safety freeze, quarantine, or suspension is active. Complete /recovery first.",
        },
        { status: 403 }
      );
    }

    // Verify Genesis Tester Standing (current Genesis/Founder standing, env allowlist, or prior verified Genesis reset)
    const tierUpper = String(node.tier || "").toUpperCase();
    const chamberUpper = String(node.assignedChamber || "").toUpperCase();
    let isEligibleGenesisTester =
      tierUpper === "GENESIS" ||
      tierUpper === "BAZAAR_FOUNDER" ||
      chamberUpper === "GENESIS" ||
      chamberUpper === "FOUNDER" ||
      isAllowlistedGenesisTesterUid(verifiedUid);

    if (!isEligibleGenesisTester) {
      const priorGenesisReset = await prisma.auditLog.findFirst({
        where: {
          nodeId: node.uid,
          action: "GENESIS_TESTER_RESET",
        },
        orderBy: { timestamp: "desc" },
      });
      if (priorGenesisReset) {
        try {
          const prevPayload = JSON.parse(priorGenesisReset.payload || "{}");
          const prevTier = String(prevPayload?.previousTier || "").toUpperCase();
          const prevChamber = String(prevPayload?.previousChamber || "").toUpperCase();
          if (
            prevTier === "GENESIS" ||
            prevTier === "BAZAAR_FOUNDER" ||
            prevChamber === "GENESIS" ||
            prevChamber === "FOUNDER"
          ) {
            isEligibleGenesisTester = true;
          }
        } catch {
          // Ignore malformed audit payloads
        }
      }
    }

    if (!isEligibleGenesisTester) {
      return NextResponse.json(
        {
          success: false,
          error: "GENESIS_TESTER_REQUIRED",
          message:
            "This Testnet reset utility is restricted to verified Genesis testers and Founder accounts.",
        },
        { status: 403 }
      );
    }

    // Rate limit: 1 reset per 60 seconds per UID
    const latestReset = await prisma.auditLog.findFirst({
      where: {
        nodeId: node.uid,
        action: "GENESIS_TESTER_RESET",
      },
      orderBy: { timestamp: "desc" },
      select: { timestamp: true },
    });

    const now = new Date();
    if (
      latestReset?.timestamp &&
      now.getTime() - latestReset.timestamp.getTime() < RATE_LIMIT_WINDOW_MS
    ) {
      const waitSec = Math.ceil(
        (RATE_LIMIT_WINDOW_MS - (now.getTime() - latestReset.timestamp.getTime())) /
          1000
      );
      return NextResponse.json(
        {
          success: false,
          error: "RATE_LIMITED",
          message: `Please wait ${waitSec}s before running another Testnet reset.`,
        },
        { status: 429 }
      );
    }

    // Protect open escrows when resetting profile tier/chamber
    if (resetScope === "TESTER_PROFILE") {
      const openEscrowCount = await prisma.escrowLock.count({
        where: {
          consumerUid: node.uid,
          status: { in: ["LOCKED", "DISPUTED"] },
        },
      });
      if (openEscrowCount > 0) {
        return NextResponse.json(
          {
            success: false,
            error: "OPEN_ESCROWS_EXIST",
            message: `Cannot reset tester profile while ${openEscrowCount} active LOCKED/DISPUTED escrow vault(s) exist. Settle or use Academy Steps Only.`,
          },
          { status: 409 }
        );
      }
    }

    // LAYER 4: Atomic Scoped Reset + Immutable AuditLog (Preserves Financial, Security & Audit Records)
    const existingAcademyCount = await prisma.academyLog.count({
      where: { pioneerUid: node.uid },
    });

    await prisma.$transaction([
      prisma.academyLog.deleteMany({
        where: { pioneerUid: node.uid },
      }),
      prisma.pioneerNode.update({
        where: { id: node.id },
        data:
          resetScope === "TESTER_PROFILE"
            ? {
                tier: "CITIZEN",
                assignedChamber: "CITIZEN",
                completedAlphaSessions: 0,
                lastProposalOutcome: "NONE",
                consecutiveConstitutionalStrikes: 0,
                lastActivityTimestamp: now,
                lastHeartbeat: now,
              }
            : {
                lastActivityTimestamp: now,
                lastHeartbeat: now,
              },
      }),
      prisma.auditLog.create({
        data: {
          action: "GENESIS_TESTER_RESET",
          nodeId: node.uid,
          payload: JSON.stringify({
            uid: node.uid,
            verifiedByUid: verifiedUid,
            resetScope,
            previousTier: node.tier,
            previousChamber: node.assignedChamber,
            deletedAcademyLogs: existingAcademyCount,
            network: resolvedNetwork,
            requestedAt: now.toISOString(),
          }),
        },
      }),
    ]);

    return NextResponse.json(
      {
        success: true,
        message:
          resetScope === "TESTER_PROFILE"
            ? "Testnet Genesis tester profile and Academy steps reset cleanly. Financial, passkey, and audit records were preserved."
            : "Testnet Academy steps and quiz logs cleared cleanly. Your tier, balances, passkeys, and audit logs were preserved.",
        uid: node.uid,
        resetScope,
        deletedAcademyLogs: existingAcademyCount,
        preservedRecords: [
          "AuditLog",
          "PasskeyCredential",
          "ShieldAccount",
          "EscrowLock",
          "Payment",
          "MeshLedger",
          "StakePosition",
        ],
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error("[GENESIS_TESTER_RESET_ERROR]:", error);
    return NextResponse.json(
      {
        success: false,
        error: "GENESIS_RESET_FAILED",
        message:
          error instanceof Error
            ? error.message
            : "Testnet Genesis reset failed.",
      },
      { status: 500 }
    );
  }
}
