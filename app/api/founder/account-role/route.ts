// Location: app/api/founder/account-role/route.ts
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { NextResponse } from "next/server";
import { validateToken } from "@/lib/auth/token-validation";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const VALID_TIERS = new Set([
  "OBSERVER",
  "GENESIS",
  "CITIZEN",
  "PIONEER",
  "NOVICE",
  "ACADEMY_CORE",
  "MESH_GUARDIAN",
  "BAZAAR_FOUNDER",
  "STANDARD",
]);

const VALID_CHAMBERS = new Set([
  "FOUNDER",
  "GENESIS",
  "MERCHANT",
  "SERVICE_PROVIDER",
  "CITIZEN",
]);

function isServerFounderUid(uid: string): boolean {
  const normalized = uid.trim();
  if (!normalized) return false;

  const founderUid = (process.env.FOUNDER_PI_UID || "").trim();
  const circleUids = (process.env.GENESIS_SECURITY_CIRCLE_UIDS || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

  return normalized === founderUid || circleUids.includes(normalized);
}

function defaultChamberForTier(tier: string): string {
  switch (tier) {
    case "BAZAAR_FOUNDER":
      return "FOUNDER";
    case "GENESIS":
      return "GENESIS";
    case "ACADEMY_CORE":
      return "MERCHANT";
    case "MESH_GUARDIAN":
      return "SERVICE_PROVIDER";
    case "NOVICE":
    case "CITIZEN":
    case "OBSERVER":
    default:
      return "CITIZEN";
  }
}

export async function POST(req: Request) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  try {
    const body = await req.json().catch(() => ({}));

    const allowDevOverride =
      process.env.NODE_ENV !== "production" &&
      process.env.ALLOW_DEV_ROLE_OVERRIDE === "true" &&
      body?.devOverride === true;

    const auth = await validateToken({
      authorizationHeader: req.headers.get("authorization"),
      token: typeof body?.accessToken === "string" ? body.accessToken : null,
      kind: "PI_OAUTH_BEARER",
      checkNodeStanding: true,
    });

    let callerUid = "";
    let callerIsFounder = false;

    if (auth.ok && auth.uid) {
      callerUid = auth.uid;
      callerIsFounder = isServerFounderUid(callerUid);
    } else if (!(allowDevOverride && auth.code === "MISSING_TOKEN")) {
      const code = auth.code ?? "INVALID_TOKEN";
      const error =
        code === "MISSING_TOKEN" || code === "MALFORMED_TOKEN"
          ? "MISSING_PI_ACCESS_TOKEN"
          : code === "NODE_SANCTIONED"
          ? "NODE_SANCTIONED"
          : "INVALID_PI_ACCESS_TOKEN";
      return NextResponse.json(
        { success: false, code, error },
        { status: auth.ok ? 401 : auth.httpStatus }
      );
    }

    const targetUid = String(
      body?.targetUid ?? body?.uid ?? body?.pioneerUid ?? callerUid ?? ""
    ).trim();

    if (!targetUid) {
      return NextResponse.json(
        { success: false, error: "MISSING_TARGET_UID" },
        { status: 400 }
      );
    }

    // Only a verified Founder may cross tiers or mutate roles/chambers
    const canCrossTier = callerIsFounder || allowDevOverride;
    if (!canCrossTier) {
      return NextResponse.json(
        {
          success: false,
          error:
            "TIER_CROSSING_FORBIDDEN: Only the Founder may cross tiers or switch roles.",
        },
        { status: 403 }
      );
    }

    const rawRequestedRole = String(
      body?.requestedRole ?? body?.role ?? body?.assignedChamber ?? ""
    )
      .trim()
      .toUpperCase();
    const requestedRole =
      rawRequestedRole === "GENESIS_ELDER" || rawRequestedRole === "GENESIS_100"
        ? "GENESIS"
        : rawRequestedRole === "MESH_VALIDATOR"
        ? "SERVICE_PROVIDER"
        : rawRequestedRole === "PIONEER"
        ? "CITIZEN"
        : rawRequestedRole;

    const rawRequestedTier = String(body?.targetTier ?? body?.tier ?? "")
      .trim()
      .toUpperCase();
    const requestedTier =
      rawRequestedTier === "GENESIS_100" || rawRequestedTier === "GENESIS_ELDER"
        ? "GENESIS"
        : rawRequestedTier;

    const isExplicitGenesis =
      requestedTier === "GENESIS" &&
      requestedRole !== "BAZAAR_FOUNDER" &&
      requestedRole !== "FOUNDER";

    const isFounderTarget =
      !isExplicitGenesis &&
      (requestedRole === "BAZAAR_FOUNDER" ||
        requestedRole === "FOUNDER" ||
        requestedTier === "BAZAAR_FOUNDER");

    const resolvedTier = isFounderTarget
      ? "BAZAAR_FOUNDER"
      : VALID_TIERS.has(requestedTier)
      ? requestedTier
      : "CITIZEN";

    const resolvedChamber = isFounderTarget
      ? "FOUNDER"
      : VALID_CHAMBERS.has(requestedRole)
      ? requestedRole
      : defaultChamberForTier(resolvedTier);

    const existingNode = await prisma.pioneerNode.findUnique({
      where: { uid: targetUid },
      select: { uid: true, username: true },
    });

    const rawUsername =
      typeof body?.verifiedUsername === "string" && body.verifiedUsername.trim()
        ? body.verifiedUsername.trim()
        : typeof body?.username === "string" && body.username.trim()
        ? body.username.trim()
        : existingNode?.username || `pioneer_${targetUid.slice(0, 8)}`;

    const conflictingUser = await prisma.pioneerNode.findFirst({
      where: {
        username: rawUsername,
        NOT: { uid: targetUid },
      },
      select: { uid: true },
    });

    const safeUsername = conflictingUser
      ? `${rawUsername}_${targetUid.slice(0, 6)}`
      : rawUsername;

    const now = new Date();
    const isElderFlag =
      !isFounderTarget &&
      resolvedTier === "GENESIS" &&
      resolvedChamber === "GENESIS";

    const updated = await prisma.pioneerNode.upsert({
      where: { uid: targetUid },
      update: {
        username: safeUsername,
        tier: resolvedTier as any,
        assignedChamber: resolvedChamber as any,
        status: "ACTIVE",
        isElderEligible: isElderFlag,
        lastActivityTimestamp: now,
        lastHeartbeat: now,
      },
      create: {
        uid: targetUid,
        username: safeUsername,
        tier: resolvedTier as any,
        assignedChamber: resolvedChamber as any,
        status: "ACTIVE",
        trustScore: 100,
        isElderEligible: isElderFlag,
        lastActivityTimestamp: now,
        lastHeartbeat: now,
      },
    });

    return NextResponse.json(
      {
        success: true,
        isFounderCaller: callerIsFounder,
        crossedTier: true,
        pioneer: updated,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error("[FOUNDER_ROLE_SWITCH_FAULT]:", error?.message || error);
    return NextResponse.json(
      { success: false, error: "ROLE_UPDATE_FAILED" },
      { status: 500 }
    );
  }
}