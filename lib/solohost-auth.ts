// Location: lib/solohost-auth.ts
import crypto from 'crypto';
import type { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isVerifiedFounderUid } from '@/lib/founder-auth';
import {
  MESH_SESSION_SECRET_ENV_KEYS,
  normalizeBase64Url,
  requireEnvSecret,
  resolveOptionalEnvSecret,
} from '@/lib/auth/env-secrets';
import { DEMO_COOKIE_NAME } from '@/lib/mainnetDemo';
import { separateSoloHostIdentities } from '@/lib/solohost-identity';
import {
  isUnreachableHost,
  isPrivateLanHostname,
  isDockerBridgeIpv4,
  parseSoloHostMode,
  parseReachableOrigin,
  resolveLanOrigin,
  resolveLanEndpoint,
  resolvePublicOrigin,
  resolveChallengeOrigin,
  resolveChallengeOriginDetails,
  checkWanReachableCached,
  type SoloHostOperatingMode,
  type ChallengeOriginPurpose,
  type ChallengeOriginResolution,
} from '@/lib/solohost-origin';

export {
  isUnreachableHost,
  isPrivateLanHostname,
  isDockerBridgeIpv4,
  parseSoloHostMode,
  parseReachableOrigin,
  resolveLanOrigin,
  resolveLanEndpoint,
  resolvePublicOrigin,
  resolveChallengeOrigin,
  resolveChallengeOriginDetails,
  checkWanReachableCached,
  type SoloHostOperatingMode,
  type ChallengeOriginPurpose,
  type ChallengeOriginResolution,
};

export interface PiVerifiedIdentity {
  uid: string;
  username: string;
}

export interface AuthoritativePioneerStanding {
  uid: string;
  userId: string | null;
  username: string;
  soloHostId: string | null;
  nodeId: string | null;
  nodeLabel: string | null;
  tier: string;
  assignedChamber: string;
  status: string;
  isFrozen: boolean;
  trustScore: number;
  walletAddress: string | null;
  isFounder: boolean;
}

export type VerifyPiTokenResult =
  | { ok: true; identity: PiVerifiedIdentity }
  | { ok: false; status: 401 | 502 | 503; error: string; details?: string };

export type StandingResolutionResult =
  | {
      ok: true;
      pioneer: any;
      standing: AuthoritativePioneerStanding;
    }
  | {
      ok: false;
      status: 403 | 404 | 500;
      error: string;
      code?: string | null;
      meta?: unknown;
      details?: string;
    };

const MESH_SESSION_COOKIE = 'mesh_session';
const MESH_SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7 days
const MESH_SESSION_MAX_AGE_MS = MESH_SESSION_MAX_AGE * 1000;
const MESH_SESSION_CLOCK_SKEW_MS = 60 * 1000; // 60s skew allowance

export interface VerifiedMeshSessionCookie {
  valid: true;
  uid: string;
  iat: number;
  exp: number;
}

export interface InvalidMeshSessionCookie {
  valid: false;
  reason:
    | 'MISSING_COOKIE'
    | 'SECRET_MISSING'
    | 'MALFORMED_TOKEN'
    | 'INVALID_SIGNATURE'
    | 'INVALID_PAYLOAD'
    | 'EXPIRED';
}

export type MeshSessionCookieVerification =
  | VerifiedMeshSessionCookie
  | InvalidMeshSessionCookie;

function encodeJsonBase64Url(obj: Record<string, unknown>): string {
  return normalizeBase64Url(
    Buffer.from(JSON.stringify(obj), 'utf8').toString('base64')
  );
}

function decodeJsonBase64Url(encoded: string): Record<string, unknown> | null {
  try {
    const normalized = normalizeBase64Url(encoded);
    const base64 = normalized.replace(/-/g, '+').replace(/_/g, '/');
    const padded =
      base64.length % 4 === 0
        ? base64
        : base64 + '='.repeat(4 - (base64.length % 4));
    const parsed = JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function computeMeshSessionHmac(encodedPayload: string, secret: string): string {
  return normalizeBase64Url(
    crypto
      .createHmac('sha256', secret)
      .update(encodedPayload)
      .digest('base64')
  );
}

/**
 * Signs a verified Pioneer UID into an HMAC-SHA256 `mesh_session` cookie payload (`base64url(json).base64url(sig)`).
 * Fails closed when no session signing secret is configured.
 */
export function signMeshSessionCookieValue(
  verifiedUid: string,
  nowMs: number = Date.now()
): string {
  const cleanUid = String(verifiedUid || '').trim();
  if (!cleanUid) {
    throw new Error('MESH_SESSION_UID_REQUIRED');
  }
  const secret = requireEnvSecret(
    MESH_SESSION_SECRET_ENV_KEYS,
    'mesh_session cookie signing'
  );
  const encoded = encodeJsonBase64Url({
    uid: cleanUid,
    iat: nowMs,
    exp: nowMs + MESH_SESSION_MAX_AGE_MS,
  });
  const sig = computeMeshSessionHmac(encoded, secret);
  return `${encoded}.${sig}`;
}

/**
 * Verifies an HMAC-SHA256 signed `mesh_session` cookie value using `crypto.timingSafeEqual`
 * and strict TTL bounds. Unsigned raw UID cookies are unconditionally rejected.
 */
export function verifyMeshSessionCookieValue(
  rawCookie?: string | null,
  nowMs: number = Date.now()
): MeshSessionCookieVerification {
  const trimmed = typeof rawCookie === 'string' ? rawCookie.trim() : '';
  if (!trimmed) {
    return { valid: false, reason: 'MISSING_COOKIE' };
  }

  const secret = resolveOptionalEnvSecret(MESH_SESSION_SECRET_ENV_KEYS);
  if (!secret) {
    return { valid: false, reason: 'SECRET_MISSING' };
  }

  const dotIndex = trimmed.indexOf('.');
  if (dotIndex <= 0) {
    return { valid: false, reason: 'MALFORMED_TOKEN' };
  }

  const encoded = normalizeBase64Url(trimmed.slice(0, dotIndex));
  const providedSig = normalizeBase64Url(trimmed.slice(dotIndex + 1));
  if (!encoded || !providedSig || providedSig.includes('.')) {
    return { valid: false, reason: 'MALFORMED_TOKEN' };
  }

  const expectedSig = computeMeshSessionHmac(encoded, secret);
  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return { valid: false, reason: 'INVALID_SIGNATURE' };
  }

  const parsed = decodeJsonBase64Url(encoded);
  const uid = typeof parsed?.uid === 'string' ? parsed.uid.trim() : '';
  const iat = typeof parsed?.iat === 'number' ? parsed.iat : NaN;
  const exp = typeof parsed?.exp === 'number' ? parsed.exp : NaN;

  if (!uid || !Number.isFinite(iat) || !Number.isFinite(exp) || exp <= iat) {
    return { valid: false, reason: 'INVALID_PAYLOAD' };
  }

  if (
    nowMs > exp ||
    iat > nowMs + MESH_SESSION_CLOCK_SKEW_MS ||
    nowMs - iat > MESH_SESSION_MAX_AGE_MS
  ) {
    return { valid: false, reason: 'EXPIRED' };
  }

  return { valid: true, uid, iat, exp };
}

const HTTPS_PUBLIC_SUFFIXES = [
  '.pinet.com',
  '.solohost.net',
  '.vercel.app',
  '.trycloudflare.com',
];

export function isRequestHttps(req: NextRequest | Request): boolean {
  const forwardedProto = req.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim()
    .toLowerCase();
  if (forwardedProto === 'https') return true;
  if (forwardedProto === 'http') return false;

  const forwardedHost = (
    req.headers.get('x-forwarded-host')?.split(',')[0] ||
    req.headers.get('host') ||
    ''
  )
    .trim()
    .toLowerCase()
    .split(':')[0];
  if (HTTPS_PUBLIC_SUFFIXES.some((suffix) => forwardedHost.endsWith(suffix))) {
    return true;
  }

  try {
    const url = 'nextUrl' in req ? req.nextUrl : new URL(req.url);
    return url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function setMeshSessionCookie(
  res: NextResponse,
  req: NextRequest | Request,
  verifiedUid: string
): void {
  const secure = isRequestHttps(req);
  const signedToken = signMeshSessionCookieValue(verifiedUid);
  res.cookies.set(MESH_SESSION_COOKIE, signedToken, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: '/',
    maxAge: MESH_SESSION_MAX_AGE,
  });
}

export function clearMeshSessionCookie(
  res: NextResponse,
  req: NextRequest | Request
): void {
  const secure = isRequestHttps(req);
  res.cookies.set(MESH_SESSION_COOKIE, '', {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: '/',
    maxAge: 0,
  });
}

export function clearDemoSessionCookie(
  res: NextResponse,
  req: NextRequest | Request
): void {
  const secure = isRequestHttps(req);
  res.cookies.set(DEMO_COOKIE_NAME, '', {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: '/',
    maxAge: 0,
  });
}

const INACTIVE_PASSPORT_STATUSES = new Set([
  'FROZEN',
  'QUARANTINED',
  'SUSPENDED',
  'REVOKED',
]);

export function isActiveStandingForPassport(standing: {
  isFrozen?: boolean | null;
  status?: string | null;
}): boolean {
  if (standing.isFrozen) return false;
  const statusUpper = String(standing.status || '').trim().toUpperCase();
  if (!statusUpper) return true;
  return !INACTIVE_PASSPORT_STATUSES.has(statusUpper);
}

function extractRawMeshSessionCookie(req: NextRequest | Request): string {
  const maybeNext = req as NextRequest;
  if (maybeNext?.cookies && typeof maybeNext.cookies.get === 'function') {
    return (maybeNext.cookies.get(MESH_SESSION_COOKIE)?.value || '').trim();
  }
  const cookieHeader = req.headers.get('cookie') || '';
  for (const part of cookieHeader.split(';')) {
    const [rawKey, ...rest] = part.trim().split('=');
    if (rawKey === MESH_SESSION_COOKIE) {
      try {
        return decodeURIComponent(rest.join('=')).trim();
      } catch {
        return rest.join('=').trim();
      }
    }
  }
  return '';
}

export function readMeshSessionCookie(req: NextRequest | Request): string {
  const raw = extractRawMeshSessionCookie(req);
  if (!raw) return '';
  const verified = verifyMeshSessionCookieValue(raw);
  return verified.valid ? verified.uid : '';
}

export function extractBearerAccessToken(
  req: NextRequest | Request,
  body?: Record<string, unknown> | null
): string {
  const authHeader = (req.headers.get('authorization') || '').trim();
  const headerBearer = /^Bearer\s+/i.test(authHeader)
    ? authHeader.replace(/^Bearer\s+/i, '').trim()
    : '';
  const bodyToken =
    typeof body?.accessToken === 'string' ? body.accessToken.trim() : '';
  return headerBearer || bodyToken;
}

/**
 * Always verifies bearer accessToken directly against https://api.minepi.com/v2/me.
 * Never trusts client-supplied uid or username fields.
 */
export async function verifyPiBearerIdentity(
  accessToken: string
): Promise<VerifyPiTokenResult> {
  const token = accessToken.trim();
  if (!token) {
    return { ok: false, status: 401, error: 'MISSING_PI_ACCESS_TOKEN' };
  }

  let piRes: Response;
  try {
    piRes = await fetch('https://api.minepi.com/v2/me', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
  } catch (err: unknown) {
    const details = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      status: 503,
      error: 'PI_PLATFORM_UNREACHABLE',
      details,
    };
  }

  if (!piRes.ok) {
    const details = await piRes.text().catch(() => '');
    return {
      ok: false,
      status: 401,
      error: 'PI_TOKEN_VERIFICATION_FAILED',
      details,
    };
  }

  const payload = (await piRes.json().catch(() => null)) as {
    uid?: unknown;
    username?: unknown;
  } | null;

  const uid = typeof payload?.uid === 'string' ? payload.uid.trim() : '';
  const username =
    typeof payload?.username === 'string' ? payload.username.trim() : '';

  if (!uid) {
    return {
      ok: false,
      status: 502,
      error: 'PI_USER_UID_MISSING',
    };
  }

  return {
    ok: true,
    identity: {
      uid,
      username: username || uid,
    },
  };
}

export function checkPioneerSanction(node: {
  isFrozen?: boolean | null;
  status?: string | null;
  quarantineStatus?: string | null;
  isUnderRemoteRescue?: boolean | null;
}): { blocked: false } | { blocked: true; error: string } {
  const statusUpper = String(node.status || '').trim().toUpperCase();
  const quarantineUpper = String(node.quarantineStatus || 'NONE')
    .trim()
    .toUpperCase();

  if (node.isFrozen || statusUpper === 'FROZEN') {
    return { blocked: true, error: 'NODE_SANCTIONED_FROZEN' };
  }
  if (
    statusUpper === 'QUARANTINED' ||
    quarantineUpper === 'QUARANTINED' ||
    Boolean(node.isUnderRemoteRescue)
  ) {
    return { blocked: true, error: 'NODE_QUARANTINED' };
  }
  if (statusUpper === 'SUSPENDED') {
    return { blocked: true, error: 'NODE_SUSPENDED' };
  }
  if (quarantineUpper === 'REVOKED') {
    return { blocked: true, error: 'NODE_REVOKED' };
  }
  return { blocked: false };
}

export function computeAuthoritativeStanding(
  node: {
    uid: string;
    username?: string | null;
    nodeId?: string | null;
    nodeLabel?: string | null;
    tier?: string | null;
    assignedChamber?: string | null;
    status?: string | null;
    isFrozen?: boolean | null;
    trustScore?: number | null;
    walletAddress?: string | null;
  },
  fallbackUsername?: string
): AuthoritativePioneerStanding {
  const uid = String(node.uid || '').trim();
  const separated = separateSoloHostIdentities({
    piUid: uid,
    walletPublicKey: node.walletAddress,
    operatorLabel: node.username || fallbackUsername,
    nodeId: node.nodeId,
    nodeLabel: node.nodeLabel,
    fallbackEnvHost: true,
  });
  const founderEnvConfigured = Boolean(
    process.env.FOUNDER_PI_UID?.trim() ||
      process.env.GENESIS_SECURITY_CIRCLE_UIDS?.trim()
  );
  const envFounderMatch = isVerifiedFounderUid(uid);

  const rawTier = String(node.tier || 'CITIZEN').trim().toUpperCase();
  const rawChamber = String(node.assignedChamber || 'CITIZEN')
    .trim()
    .toUpperCase();

  // When FOUNDER_PI_UID is explicitly pinned in SoloHost env, only verified Founder UIDs
  // receive Founder authority even if a DB document has stale founder labels.
  const isFounder = founderEnvConfigured
    ? envFounderMatch
    : rawTier === 'BAZAAR_FOUNDER' || rawChamber === 'FOUNDER';

  const effectiveTier =
    !founderEnvConfigured || envFounderMatch
      ? rawTier
      : rawTier === 'BAZAAR_FOUNDER'
      ? 'CITIZEN'
      : rawTier;

  const effectiveChamber =
    !founderEnvConfigured || envFounderMatch
      ? rawChamber
      : rawChamber === 'FOUNDER'
      ? 'CITIZEN'
      : rawChamber;

  return {
    uid,
    userId: separated.userId,
    username: String(node.username || fallbackUsername || uid).trim(),
    soloHostId: separated.soloHostId,
    nodeId: separated.nodeId,
    nodeLabel: separated.nodeLabel,
    tier: effectiveTier,
    assignedChamber: effectiveChamber,
    status: node.isFrozen
      ? 'FROZEN'
      : String(node.status || 'ACTIVE').trim().toUpperCase(),
    isFrozen: Boolean(node.isFrozen),
    trustScore: typeof node.trustScore === 'number' ? node.trustScore : 100,
    walletAddress:
      typeof node.walletAddress === 'string' && node.walletAddress.trim()
        ? node.walletAddress.trim()
        : null,
    isFounder,
  };
}

/**
 * Enforces PioneerNode standing (isFrozen, quarantine/suspension, tier, FOUNDER_PI_UID)
 * in MongoDB and synchronizes heartbeat/identity without overwriting sanctioned statuses.
 */
export async function syncAndEnforcePioneerStanding(params: {
  verifiedUid: string;
  verifiedUsername: string;
  walletAddress?: string;
}): Promise<StandingResolutionResult> {
  const { verifiedUid, verifiedUsername } = params;
  const resolvedUsername = verifiedUsername.trim() || verifiedUid;
  const normalizedWallet =
    typeof params.walletAddress === 'string' && params.walletAddress.trim()
      ? params.walletAddress.trim()
      : undefined;

  const db = prisma as any;
  if (!db?.pioneerNode) {
    return {
      ok: false,
      status: 500,
      error: 'PRISMA_PIONEER_MODEL_UNAVAILABLE',
    };
  }

  try {
    const existingByUid = await db.pioneerNode.findUnique({
      where: { uid: verifiedUid },
    });

    if (existingByUid) {
      const sanction = checkPioneerSanction(existingByUid);
      if (sanction.blocked) {
        return { ok: false, status: 403, error: sanction.error };
      }
    }

    const existingByUsername = await db.pioneerNode.findUnique({
      where: { username: resolvedUsername },
    });

    if (existingByUsername && existingByUsername.uid !== verifiedUid) {
      const sanction = checkPioneerSanction(existingByUsername);
      if (sanction.blocked) {
        return { ok: false, status: 403, error: sanction.error };
      }
    }

    const existingByWallet = normalizedWallet
      ? await db.pioneerNode.findFirst({
          where: { walletAddress: normalizedWallet },
        })
      : null;

    if (
      existingByWallet &&
      existingByWallet.uid !== verifiedUid &&
      (!existingByUsername || existingByWallet.id !== existingByUsername.id)
    ) {
      const sanction = checkPioneerSanction(existingByWallet);
      if (sanction.blocked) {
        return { ok: false, status: 403, error: sanction.error };
      }
    }

    const now = new Date();
    const isEnvFounder = isVerifiedFounderUid(verifiedUid);

    const canClaimUsername =
      !existingByUsername || existingByUsername.uid === verifiedUid;

    const walletOwnerIsSelfOrReanchored =
      !existingByWallet ||
      existingByWallet.uid === verifiedUid ||
      (!existingByUid &&
        existingByUsername &&
        existingByUsername.uid !== verifiedUid &&
        existingByWallet.id === existingByUsername.id);

    const safeWalletField =
      normalizedWallet && walletOwnerIsSelfOrReanchored
        ? { walletAddress: normalizedWallet }
        : {};

    let pioneerRecord: any;

    if (existingByUid) {
      const currentStatus = String(existingByUid.status || '').toUpperCase();
      const safeStatusUpdate =
        currentStatus === 'SYNCING' || currentStatus === 'ACTIVE'
          ? { status: 'ACTIVE' }
          : {};

      pioneerRecord = await db.pioneerNode.update({
        where: { uid: verifiedUid },
        data: {
          ...(canClaimUsername ? { username: resolvedUsername } : {}),
          ...safeWalletField,
          ...safeStatusUpdate,
          lastActivityTimestamp: now,
          lastHeartbeat: now,
        },
      });
    } else if (existingByUsername && existingByUsername.uid !== verifiedUid) {
      const currentStatus = String(existingByUsername.status || '').toUpperCase();
      const safeStatusUpdate =
        currentStatus === 'SYNCING' || currentStatus === 'ACTIVE'
          ? { status: 'ACTIVE' }
          : {};

      pioneerRecord = await db.pioneerNode.update({
        where: { id: existingByUsername.id },
        data: {
          uid: verifiedUid,
          username: resolvedUsername,
          ...safeWalletField,
          ...safeStatusUpdate,
          ...(isEnvFounder &&
          String(existingByUsername.tier || '').toUpperCase() === 'CITIZEN'
            ? { tier: 'BAZAAR_FOUNDER', assignedChamber: 'FOUNDER' }
            : {}),
          lastActivityTimestamp: now,
          lastHeartbeat: now,
        },
      });
    } else {
      pioneerRecord = await db.pioneerNode.create({
        data: {
          uid: verifiedUid,
          username: resolvedUsername,
          ...safeWalletField,
          tier: isEnvFounder ? 'BAZAAR_FOUNDER' : 'CITIZEN',
          assignedChamber: isEnvFounder ? 'FOUNDER' : 'CITIZEN',
          status: 'ACTIVE',
          uptimeShield: 92.0,
          lastActivityTimestamp: now,
          lastHeartbeat: now,
        },
      });
    }

    const postWriteSanction = checkPioneerSanction(pioneerRecord);
    if (postWriteSanction.blocked) {
      return { ok: false, status: 403, error: postWriteSanction.error };
    }

    const standing = computeAuthoritativeStanding(pioneerRecord, resolvedUsername);
    return {
      ok: true,
      pioneer: pioneerRecord,
      standing,
    };
  } catch (dbError: any) {
    return {
      ok: false,
      status: 500,
      error: 'DATABASE_WRITE_FAULT',
      code: dbError?.code || null,
      meta: dbError?.meta || null,
      details: dbError?.message || String(dbError),
    };
  }
}

/**
 * Loads and enforces authoritative PioneerNode standing directly from MongoDB
 * for an already-verified UID (e.g., on challenge consumption or session restore).
 */
export async function getAuthoritativePioneerByUid(
  uid: string,
  fallbackUsername?: string
): Promise<StandingResolutionResult> {
  const cleanUid = uid.trim();
  if (!cleanUid) {
    return { ok: false, status: 404, error: 'PIONEER_NOT_FOUND' };
  }

  const db = prisma as any;
  if (!db?.pioneerNode) {
    return { ok: false, status: 500, error: 'PRISMA_PIONEER_MODEL_UNAVAILABLE' };
  }

  try {
    const node = await db.pioneerNode.findUnique({
      where: { uid: cleanUid },
    });

    if (!node) {
      return { ok: false, status: 404, error: 'PIONEER_NOT_FOUND' };
    }

    const sanction = checkPioneerSanction(node);
    if (sanction.blocked) {
      return { ok: false, status: 403, error: sanction.error };
    }

    return {
      ok: true,
      pioneer: node,
      standing: computeAuthoritativeStanding(node, fallbackUsername),
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 500,
      error: 'DATABASE_READ_FAULT',
      details: err?.message || String(err),
    };
  }
}
