// Location: lib/escrow/escrowAuth.ts
import crypto from "crypto";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  isFounderSubject,
  normalizeTierLevel,
  type GovernanceTierLevel,
} from "@/app/lib/governance/tierRbac";
import { isVerifiedFounderUid } from "@/lib/founder-auth";
import { verifySyncWorkerSecret } from "@/lib/pos/staff-auth";
import { readMeshSessionCookie } from "@/lib/solohost-auth";
import { verifyMeshHmac } from "@/lib/crypto/hmac";

export interface VerifiedEscrowCaller {
  uid: string;
  username: string | null;
  walletAddress: string | null;
  tierLevel: GovernanceTierLevel;
  isFounder: boolean;
  isSteward: boolean;
}

export type VerifyEscrowCallerResult =
  | { ok: true; caller: VerifiedEscrowCaller }
  | { ok: false; status: number; error: string };

export type WorkerAuthMechanism = "SYNC_WORKER_SECRET" | "ADMIN_SECRET" | "MESH_HMAC";

export type VerifyEscrowCallerOrWorkerResult =
  | { ok: true; kind: "CALLER"; caller: VerifiedEscrowCaller }
  | { ok: true; kind: "WORKER"; mechanism: WorkerAuthMechanism }
  | { ok: false; status: number; error: string };

function timingSafeEquals(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function resolveConfiguredHmacSecret(): string {
  return (
    process.env.MESH_HMAC_SECRET ||
    process.env.SYNC_WORKER_SECRET ||
    process.env.ADMIN_SECRET ||
    ""
  ).trim();
}

/**
 * Verifies server-to-server worker authentication using timing-safe comparison:
 *  1. `SYNC_WORKER_SECRET` via `Authorization: Bearer` or `x-sync-worker-secret`
 *  2. Optional `ADMIN_SECRET` via `x-admin-secret` (or `body.adminSecret` when allowed)
 *  3. Explicit HMAC-SHA256 signature via `x-mesh-signature` or `body.signature`
 *     (fail-closed: never uses hardcoded fallback secrets)
 */
export function verifyWorkerOrHmacRequest(
  req: NextRequest | Request,
  body?: Record<string, unknown> | null,
  options?: {
    allowAdminSecret?: boolean;
    hmacPayload?: unknown;
  }
): { ok: true; mechanism: WorkerAuthMechanism } | { ok: false } {
  if (verifySyncWorkerSecret(req)) {
    return { ok: true, mechanism: "SYNC_WORKER_SECRET" };
  }

  if (options?.allowAdminSecret) {
    const expectedAdmin = (process.env.ADMIN_SECRET || "").trim();
    const suppliedAdmin = (
      req.headers.get("x-admin-secret") ||
      (typeof body?.adminSecret === "string" ? body.adminSecret : "")
    ).trim();
    if (expectedAdmin && suppliedAdmin && timingSafeEquals(suppliedAdmin, expectedAdmin)) {
      return { ok: true, mechanism: "ADMIN_SECRET" };
    }
  }

  const configuredHmacSecret = resolveConfiguredHmacSecret();
  if (configuredHmacSecret) {
    const providedSig = (
      req.headers.get("x-mesh-signature") ||
      (typeof body?.signature === "string" ? body.signature : "")
    ).trim();

    if (providedSig) {
      let payloadToVerify: unknown = options?.hmacPayload;
      if (payloadToVerify === undefined && body && typeof body === "object") {
        const { signature: _sig, adminSecret: _admin, ...rest } = body;
        payloadToVerify = rest;
      }
      if (
        payloadToVerify !== undefined &&
        verifyMeshHmac(payloadToVerify, providedSig, configuredHmacSecret)
      ) {
        return { ok: true, mechanism: "MESH_HMAC" };
      }
    }
  }

  return { ok: false };
}

/**
 * Unified authentication gate for escrow, vault, and settlement routes.
 * Accepts either a verified server-to-server worker (`SYNC_WORKER_SECRET` / explicit HMAC)
 * OR a live Pi Browser / Pioneer caller verified by `verifyEscrowCaller()`.
 */
export async function verifyEscrowCallerOrWorker(
  req: NextRequest | Request,
  body?: Record<string, unknown> | null,
  options?: {
    allowAdminSecret?: boolean;
    hmacPayload?: unknown;
  }
): Promise<VerifyEscrowCallerOrWorkerResult> {
  const worker = verifyWorkerOrHmacRequest(req, body, options);
  if (worker.ok) {
    return { ok: true, kind: "WORKER", mechanism: worker.mechanism };
  }

  const callerRes = await verifyEscrowCaller(req, body);
  if (!callerRes.ok) {
    return callerRes;
  }

  return { ok: true, kind: "CALLER", caller: callerRes.caller };
}

const SANCTIONED_STATUSES = new Set([
  "FROZEN",
  "SUSPENDED",
  "QUARANTINED",
  "REVOKED",
]);
const HEX_OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

async function verifyPiBearerToken(token: string): Promise<{
  ok: boolean;
  uid?: string;
  username?: string;
  status?: number;
}> {
  try {
    const res = await fetch("https://api.minepi.com/v2/me", {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return { ok: false, status: 401 };
    }
    const data = (await res.json().catch(() => null)) as {
      uid?: unknown;
      username?: unknown;
    } | null;
    const uid = typeof data?.uid === "string" ? data.uid.trim() : "";
    const username =
      typeof data?.username === "string" ? data.username.trim() : undefined;
    if (!uid) {
      return { ok: false, status: 502 };
    }
    return { ok: true, uid, username };
  } catch {
    return { ok: false, status: 503 };
  }
}

/**
 * Verifies the caller's live Pi session (Bearer token via /v2/me, or HMAC-verified mesh_session),
 * loads their PioneerNode, and blocks frozen/quarantined/suspended accounts.
 */
export async function verifyEscrowCaller(
  req: NextRequest | Request,
  body?: Record<string, unknown> | null
): Promise<VerifyEscrowCallerResult> {
  const authHeader = (req.headers.get("authorization") || "").trim();
  const headerBearer = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const bodyToken =
    typeof body?.accessToken === "string" ? body.accessToken.trim() : "";
  const bearer = headerBearer || bodyToken;

  const requestedUid = String(
    body?.initiatorUid ||
      body?.pioneerUid ||
      body?.consumerUid ||
      body?.uid ||
      req.headers.get("x-pioneer-uid") ||
      ""
  ).trim();

  let verifiedUid = "";
  let verifiedUsername: string | null = null;

  if (bearer) {
    const verified = await verifyPiBearerToken(bearer);
    if (!verified.ok || !verified.uid) {
      return {
        ok: false,
        status: verified.status === 503 ? 503 : 401,
        error:
          verified.status === 503
            ? "PI_PLATFORM_UNREACHABLE: Could not verify Pi session right now."
            : "UNAUTHORIZED: Invalid or expired Pi Browser session. Please sign in again.",
      };
    }
    verifiedUid = verified.uid;
    verifiedUsername = verified.username ?? null;
  } else {
    const isNonProd = process.env.NODE_ENV !== "production";
    const sessionCookieUid = readMeshSessionCookie(req);
    const hasCookieSession =
      Boolean(sessionCookieUid) &&
      (!requestedUid || sessionCookieUid === requestedUid);
    const hasExplicitDevOverride =
      isNonProd &&
      process.env.ALLOW_DEV_ROLE_OVERRIDE === "true" &&
      req.headers.get("x-pioneer-local") === "1" &&
      Boolean(requestedUid);

    if (!hasCookieSession && !hasExplicitDevOverride) {
      return {
        ok: false,
        status: 401,
        error:
          "UNAUTHORIZED: Sign in with Pi Browser (Bearer session required) to execute escrow actions.",
      };
    }
    verifiedUid = sessionCookieUid || requestedUid;
  }

  const node = await prisma.pioneerNode
    .findUnique({
      where: { uid: verifiedUid },
      select: {
        uid: true,
        username: true,
        walletAddress: true,
        tier: true,
        assignedChamber: true,
        status: true,
        isFrozen: true,
        isUnderRemoteRescue: true,
        quarantineStatus: true,
      },
    })
    .catch(() => null);

  if (node) {
    const statusUpper = String(node.status || "").toUpperCase();
    const quarantineUpper = String(node.quarantineStatus || "NONE").toUpperCase();
    if (
      node.isFrozen ||
      node.isUnderRemoteRescue ||
      SANCTIONED_STATUSES.has(statusUpper) ||
      SANCTIONED_STATUSES.has(quarantineUpper)
    ) {
      return {
        ok: false,
        status: 403,
        error:
          "FROZEN_ACCOUNT: Frozen, suspended, or quarantined accounts cannot execute escrow mutations.",
      };
    }
  }

  const tierRaw = String(node?.tier || "CITIZEN").toUpperCase();
  const chamberRaw = String(node?.assignedChamber || "CITIZEN").toUpperCase();
  const tierLevel = normalizeTierLevel(tierRaw);
  const founderEnvConfigured = Boolean(
    process.env.FOUNDER_PI_UID?.trim() ||
      process.env.GENESIS_SECURITY_CIRCLE_UIDS?.trim()
  );
  const isFounder = founderEnvConfigured
    ? isVerifiedFounderUid(verifiedUid)
    : isFounderSubject({ role: chamberRaw, tier: tierRaw }) ||
      tierRaw === "BAZAAR_FOUNDER" ||
      chamberRaw === "FOUNDER";
  const isSteward = isFounder || tierLevel >= 5;

  return {
    ok: true,
    caller: {
      uid: node?.uid || verifiedUid,
      username: node?.username || verifiedUsername,
      walletAddress: node?.walletAddress ? node.walletAddress.trim() : null,
      tierLevel,
      isFounder,
      isSteward,
    },
  };
}

function matchesIdentifier(
  caller: VerifiedEscrowCaller,
  candidate?: string | null
): boolean {
  const clean = String(candidate || "").trim();
  if (!clean) return false;
  if (clean === caller.uid) return true;
  if (caller.username && clean === caller.username) return true;
  if (caller.walletAddress && clean === caller.walletAddress) return true;
  return false;
}

export function isBuyerOrSteward(
  caller: VerifiedEscrowCaller,
  parties: {
    dbConsumerUid?: string | null;
    onChainConsumer?: string | null;
  }
): boolean {
  if (caller.isFounder || caller.isSteward) return true;
  return (
    matchesIdentifier(caller, parties.dbConsumerUid) ||
    matchesIdentifier(caller, parties.onChainConsumer)
  );
}

export async function isSellerOrSteward(
  caller: VerifiedEscrowCaller,
  parties: {
    dbProviderId?: string | null;
    dbProviderUid?: string | null;
    onChainProvider?: string | null;
  }
): Promise<boolean> {
  if (caller.isFounder || caller.isSteward) return true;

  if (
    matchesIdentifier(caller, parties.dbProviderUid) ||
    matchesIdentifier(caller, parties.dbProviderId) ||
    matchesIdentifier(caller, parties.onChainProvider)
  ) {
    return true;
  }

  const rawProviderId = String(parties.dbProviderId || "").trim();
  if (rawProviderId && HEX_OBJECT_ID_REGEX.test(rawProviderId)) {
    const providerDoc = await prisma.serviceProvider
      .findUnique({
        where: { id: rawProviderId },
        select: { providerUid: true },
      })
      .catch(() => null);
    if (providerDoc?.providerUid && matchesIdentifier(caller, providerDoc.providerUid)) {
      return true;
    }
  }

  return false;
}

export async function isPartyOrSteward(
  caller: VerifiedEscrowCaller,
  parties: {
    dbConsumerUid?: string | null;
    dbProviderId?: string | null;
    dbProviderUid?: string | null;
    onChainConsumer?: string | null;
    onChainProvider?: string | null;
  }
): Promise<boolean> {
  if (
    isBuyerOrSteward(caller, {
      dbConsumerUid: parties.dbConsumerUid,
      onChainConsumer: parties.onChainConsumer,
    })
  ) {
    return true;
  }

  if (
    matchesIdentifier(caller, parties.dbProviderUid) ||
    matchesIdentifier(caller, parties.dbProviderId) ||
    matchesIdentifier(caller, parties.onChainProvider)
  ) {
    return true;
  }

  const rawProviderId = String(parties.dbProviderId || "").trim();
  if (rawProviderId && HEX_OBJECT_ID_REGEX.test(rawProviderId)) {
    const providerDoc = await prisma.serviceProvider
      .findUnique({
        where: { id: rawProviderId },
        select: { providerUid: true },
      })
      .catch(() => null);
    if (providerDoc?.providerUid && matchesIdentifier(caller, providerDoc.providerUid)) {
      return true;
    }
  }

  return false;
}

export async function recordEscrowAuditLog(params: {
  action:
    | "ESCROW_REFUNDED"
    | "ESCROW_DISPUTE_OPENED"
    | "ESCROW_RELEASED"
    | "ESCROW_SELLER_DELIVERED"
    | "ESCROW_INSPECTION_CLOSING_ALERT"
    | "ESCROW_SELLER_DISPUTE_RESPONSE"
    | "ESCROW_DISPUTE_RESOLVED"
    | "A2U_ESCROW_PAYOUT_COMPLETED"
    | "A2U_ESCROW_PAYOUT_FAILED"
    | "ESCROW_UNDELIVERED_EXPIRED_ALERT"
    | "ESCROW_AUTORELEASE_DEFERRED"
    | "ESCROW_TIMELOCK_AUTORELEASED"
    | "ESCROW_DISPUTE_SLA_ESCALATED"
    | "ESCROW_DISPUTE_QUORUM_READY"
    | "LEDGER_RECONCILIATION_DRIFT_REPORT"
    | "B2B_ESCROW_CREATED"
    | "B2B_ESCROW_DELIVERED"
    | "B2B_ESCROW_RELEASED"
    | "B2B_ESCROW_DISPUTED"
    | "B2B_ESCROW_REFUNDED";
  nodeId: string;
  payload: Record<string, unknown>;
}): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        action: params.action,
        nodeId: params.nodeId,
        payload: JSON.stringify(params.payload),
      },
    });
  } catch (err) {
    console.warn(`[ESCROW_AUDIT_LOG_WARN:${params.action}]`, err);
  }
}
