import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { validateToken } from "@/lib/auth/token-validation";
import { requireEnvSecret } from "@/lib/auth/env-secrets";
import {
  getAuthoritativePioneerByUid,
  readMeshSessionCookie,
} from "@/lib/solohost-auth";

export { requireEnvSecret };

export const BLOCKED_STANDING = new Set([
  "FROZEN",
  "QUARANTINED",
  "SUSPENDED",
  "REVOKED",
]);

export const ADMIN_BLOCKED_STANDING = new Set([
  "QUARANTINED",
  "SUSPENDED",
  "REVOKED",
]);

export const BLOCKED_QUARANTINE_STATUSES = new Set([
  "QUARANTINED",
  "ACTIVE",
  "REVOKED",
  "FROZEN",
  "SUSPENDED",
]);

export type GuardMode =
  | "ADMIN_MUTATION"   // quarantine, resolve, settle-epoch
  | "SELF_RECLAIM"     // reclaim (allows self-frozen owner to evaluate PIONEER_RECLAIM)
  | "OWNER_OR_ADMIN";  // balance (target uid === callerUid unless verified Founder/admin)

export interface GuardResult {
  ok: true;
  callerUid: string;
  authSource: "ADMIN_SECRET" | "PI_BEARER" | "MESH_SESSION";
  isFounder: boolean;
}

export function safeEqualSecret(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function hasBlockedQuarantineStatus(raw?: string | null): boolean {
  const upper = String(raw || "").trim().toUpperCase();
  return BLOCKED_QUARANTINE_STATUSES.has(upper);
}

export function isNodeBlockedForSelfReclaim(node?: {
  status?: string | null;
  quarantineStatus?: string | null;
  isUnderRemoteRescue?: boolean | null;
} | null): boolean {
  if (!node) return false;
  const statusUpper = String(node.status || "").trim().toUpperCase();
  return (
    Boolean(node.isUnderRemoteRescue) ||
    hasBlockedQuarantineStatus(node.quarantineStatus) ||
    ADMIN_BLOCKED_STANDING.has(statusUpper)
  );
}

export function isNodeBlockedForStandardMutation(node?: {
  status?: string | null;
  quarantineStatus?: string | null;
  isFrozen?: boolean | null;
  isUnderRemoteRescue?: boolean | null;
} | null): boolean {
  if (!node) return false;
  const statusUpper = String(node.status || "").trim().toUpperCase();
  return (
    Boolean(node.isUnderRemoteRescue) ||
    Boolean(node.isFrozen) ||
    hasBlockedQuarantineStatus(node.quarantineStatus) ||
    BLOCKED_STANDING.has(statusUpper)
  );
}

function getFounderUids(): Set<string> {
  const ids = new Set<string>();
  const primary = (process.env.FOUNDER_PI_UID || "").trim();
  if (primary) ids.add(primary);
  for (const raw of (process.env.GENESIS_SECURITY_CIRCLE_UIDS || "").split(",")) {
    const trimmed = raw.trim();
    if (trimmed) ids.add(trimmed);
  }
  return ids;
}

export async function authorizeMutatingRoute(
  req: NextRequest | Request,
  mode: GuardMode
): Promise<{ ok: false; response: NextResponse } | GuardResult> {
  const founderUids = getFounderUids();

  // 1. Optional constant-time admin secret header (never accept secrets in JSON body)
  const expectedAdminSecret = (process.env.ADMIN_SECRET || "").trim();
  const providedAdminSecret = (req.headers.get("x-admin-secret") || "").trim();

  if (providedAdminSecret) {
    if (!expectedAdminSecret || !safeEqualSecret(providedAdminSecret, expectedAdminSecret)) {
      return {
        ok: false,
        response: NextResponse.json(
          { success: false, error: "UNAUTHORIZED_ADMIN_SECRET" },
          { status: 401 }
        ),
      };
    }

    return {
      ok: true,
      callerUid: "ADMIN_SECRET",
      authSource: "ADMIN_SECRET",
      isFounder: true,
    };
  }

  // 2. Primary: Pi OAuth Bearer token via centralized validator
  // Keep checkNodeStanding: false on SELF_RECLAIM so self-frozen owners aren't locked out early.
  const isSelfReclaim = mode === "SELF_RECLAIM";
  const authHeader = req.headers.get("authorization");
  let callerUid = "";
  let authSource: "PI_BEARER" | "MESH_SESSION" = "PI_BEARER";

  if (authHeader) {
    const auth = await validateToken({
      authorizationHeader: authHeader,
      token: null,
      kind: "PI_OAUTH_BEARER",
      checkNodeStanding: !isSelfReclaim,
    });

    if (!auth.ok || !auth.uid) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            success: false,
            code: auth.code ?? "INVALID_TOKEN",
            error: auth.message || "INVALID_TOKEN",
          },
          { status: auth.httpStatus || 401 }
        ),
      };
    }
    callerUid = auth.uid.trim();
  } else {
    // 3. Fallback: HMAC-verified mesh_session cookie (never trust raw body.uid)
    const sessionUid = readMeshSessionCookie(req);
    if (!sessionUid) {
      return {
        ok: false,
        response: NextResponse.json(
          { success: false, code: "MISSING_TOKEN", error: "AUTHENTICATION_REQUIRED" },
          { status: 401 }
        ),
      };
    }
    callerUid = sessionUid.trim();
    authSource = "MESH_SESSION";
  }

  // 4. Authoritative PioneerNode standing check
  const node = await prisma.pioneerNode.findUnique({
    where: { uid: callerUid },
    select: {
      uid: true,
      status: true,
      quarantineStatus: true,
      isFrozen: true,
      isUnderRemoteRescue: true,
    },
  });

  if (!node && authSource === "MESH_SESSION") {
    const standingRes = await getAuthoritativePioneerByUid(callerUid).catch(() => null);
    if (!standingRes || !standingRes.ok) {
      return {
        ok: false,
        response: NextResponse.json(
          { success: false, error: "SESSION_NODE_NOT_FOUND" },
          { status: 401 }
        ),
      };
    }
  }

  if (mode === "SELF_RECLAIM") {
    if (isNodeBlockedForSelfReclaim(node)) {
      return {
        ok: false,
        response: NextResponse.json(
          { success: false, code: "NODE_SANCTIONED", error: "RECLAIM_BLOCKED_BY_SANCTION" },
          { status: 403 }
        ),
      };
    }
  } else if (isNodeBlockedForStandardMutation(node)) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, code: "NODE_SANCTIONED", error: "CALLER_NODE_SANCTIONED" },
        { status: 403 }
      ),
    };
  }

  const isFounder = founderUids.has(callerUid);

  if (mode === "ADMIN_MUTATION" && !isFounder) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: "FOUNDER_CLEARANCE_REQUIRED" },
        { status: 403 }
      ),
    };
  }

  return {
    ok: true,
    callerUid,
    authSource,
    isFounder,
  };
}