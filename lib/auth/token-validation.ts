// Location: lib/auth/token-validation.ts
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { isVerifiedFounderUid } from '@/lib/founder-auth';
import {
  deriveSoloHostUserId,
  evaluateCentralBindingPaymentEligibility,
  type CentralNodeRegistryBinding,
} from '@/lib/solohost-identity';

// ============================================================================
// Exported Types
// ============================================================================

export type TokenKind = 'PI_OAUTH_BEARER' | 'SESSION_TOKEN';

export type TokenErrorCode =
  | 'MISSING_TOKEN'
  | 'MALFORMED_TOKEN'
  | 'INVALID_TOKEN'
  | 'EXPIRED_TOKEN'
  | 'TOKEN_UID_MISMATCH'
  | 'NODE_SANCTIONED'
  | 'OPERATOR_NOT_ELIGIBLE'
  | 'UPSTREAM_UNAVAILABLE'
  | 'CONFIG_ERROR';

export interface TokenValidationInput {
  token?: string | null;
  authorizationHeader?: string | null;
  kind?: TokenKind;
  expectedUid?: string | null;
  checkNodeStanding?: boolean;
  requireOperatorNodeId?: string | null;
}

export interface TokenValidationResult {
  ok: boolean;
  httpStatus: number;
  code?: TokenErrorCode;
  message: string;
  kind: TokenKind;
  uid?: string;
  username?: string;
  roles?: string[];
  tier?: string;
  role?: string;
  nodeStatus?: string;
  isFrozen?: boolean;
  operatorUserId?: string;
  operatorNodeId?: string;
  paymentEligible?: boolean;
}

export interface ExtractTokenInput {
  token?: string | null;
  authorizationHeader?: string | null;
}

export type ExtractTokenResult =
  | {
      ok: true;
      token: string;
      source: 'AUTHORIZATION_HEADER' | 'EXPLICIT_TOKEN';
    }
  | {
      ok: false;
      httpStatus: 401;
      code: 'MISSING_TOKEN' | 'MALFORMED_TOKEN';
      message: string;
    };

export interface VerifyPiBearerOptions {
  /** Upstream request timeout in milliseconds (default: 8000). */
  timeoutMs?: number;
  /** Optional fetch implementation for testing (defaults to globalThis.fetch). */
  fetchImpl?: typeof fetch;
  /** Optional Pi /v2/me URL override for testing (defaults to https://api.minepi.com/v2/me). */
  endpointUrl?: string;
}

export interface VerifySessionTokenOptions {
  /** Optional signing secret override (defaults to process.env.MESH_SESSION_SECRET || process.env.JWT_SECRET). */
  secret?: string | null;
  /** Optional current epoch timestamp in ms for deterministic testing (defaults to Date.now()). */
  nowMs?: number;
  /** Optional clock skew tolerance in seconds (default: 0). */
  clockSkewSeconds?: number;
}

export interface SessionTokenPayload {
  uid: string;
  exp: number;
  iat?: number;
  nbf?: number;
  username?: string;
  roles?: string[];
  role?: string;
  tier?: string;
  operatorUserId?: string;
  operatorNodeId?: string;
}

export interface CheckStandingAndOperatorParams {
  verifiedUid: string;
  verifiedUsername?: string;
  kind?: TokenKind;
  expectedUid?: string | null;
  checkNodeStanding?: boolean;
  /** When checkNodeStanding is true, missing PioneerNode fails closed by default. */
  requirePioneerRecord?: boolean;
  requireOperatorNodeId?: string | null;
  /** Optional Prisma-compatible client override for testing (defaults to @/lib/prisma). */
  dbClient?: any;
}

// ============================================================================
// Constants & Internal Helpers
// ============================================================================

const PI_ME_ENDPOINT = 'https://api.minepi.com/v2/me';
const PI_VERIFY_TIMEOUT_MS = 8000;

const PLACEHOLDER_TOKENS_LOWER = new Set([
  'null',
  'undefined',
  'cached_session_token',
  'neo_sync_token',
]);

const BASE64URL_SEGMENT_REGEX = /^[A-Za-z0-9_-]+$/;
const CONTROL_OR_WHITESPACE_REGEX = /[\s\u0000-\u001f\u007f]/;

const PIONEER_SANCTIONED_STATUSES = new Set([
  'FROZEN',
  'QUARANTINED',
  'SUSPENDED',
  'REVOKED',
]);

const SOLOHOST_SANCTIONED_STATUSES = new Set([
  'FROZEN',
  'QUARANTINED',
  'SUSPENDED',
  'REVOKED',
]);

const SANCTIONED_QUARANTINE_STATUSES = new Set(['QUARANTINED', 'REVOKED']);

function normalizeUpper(value: unknown): string {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

function cleanOptionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function sanitizeRoles(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = raw
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (cleaned.length === 0) return undefined;
  return Array.from(new Set(cleaned));
}

function mergeRoles(
  ...roleGroups: Array<string[] | undefined>
): string[] | undefined {
  const merged = new Set<string>();
  for (const group of roleGroups) {
    if (!group) continue;
    for (const role of group) {
      const cleaned = role.trim();
      if (cleaned) merged.add(cleaned);
    }
  }
  return merged.size > 0 ? Array.from(merged) : undefined;
}

function isPlaceholderToken(candidate: string): boolean {
  return PLACEHOLDER_TOKENS_LOWER.has(candidate.toLowerCase());
}

function resolveSessionSigningSecret(override?: string | null): string {
  if (override !== undefined) {
    return typeof override === 'string' ? override.trim() : '';
  }
  const primary =
    typeof process.env.MESH_SESSION_SECRET === 'string'
      ? process.env.MESH_SESSION_SECRET.trim()
      : '';
  if (primary) return primary;

  const fallback =
    typeof process.env.JWT_SECRET === 'string'
      ? process.env.JWT_SECRET.trim()
      : '';
  return fallback;
}

function normalizeEpochToMs(rawTimestamp: number): number {
  // Timestamps >= 1e12 are treated as milliseconds; smaller values as Unix seconds.
  return rawTimestamp >= 1e12 ? rawTimestamp : rawTimestamp * 1000;
}

function buildCentralBindingForEligibility(
  node: any,
  operator: any
): CentralNodeRegistryBinding {
  return {
    nodeId: String(node.nodeId || '').trim(),
    soloHostId: node.soloHostId ?? node.nodeId ?? null,
    nodeLabel: node.nodeLabel ?? null,
    nodeTier: node.nodeTier ?? 'SOLOHOST',
    nodeStatus: node.status ?? null,
    bindingStatus: node.bindingStatus ?? 'UNBOUND',
    bindingVerified: Boolean(node.bindingVerified),
    nodeFrozen: Boolean(node.isFrozen),
    nodeUnderRemoteRescue: Boolean(node.isUnderRemoteRescue),
    nodeQuarantineStatus: node.quarantineStatus ?? 'NONE',
    runtime: node.runtime ?? null,
    lastHeartbeat: node.lastHeartbeat ?? null,
    lastActivityTimestamp: node.lastActivityTimestamp ?? null,
    uptimeShield:
      typeof node.uptimeShield === 'number' ? node.uptimeShield : null,
    trustScore: typeof node.trustScore === 'number' ? node.trustScore : null,
    activePeers: typeof node.activePeers === 'number' ? node.activePeers : null,
    operator: operator
      ? {
          userId: operator.userId ?? node.operatorUserId ?? null,
          piUid: operator.piUid ?? null,
          username: operator.username ?? null,
          walletAddress: operator.walletAddress ?? null,
          standing: operator.standing ?? null,
          isVerified: Boolean(operator.isVerified),
          isFrozen: Boolean(operator.isFrozen),
          isUnderRemoteRescue: Boolean(operator.isUnderRemoteRescue),
          quarantineStatus: operator.quarantineStatus ?? 'NONE',
          payoutEligible: Boolean(operator.payoutEligible),
          payoutEligibilityReason: operator.payoutEligibilityReason ?? null,
        }
      : null,
  };
}

// ============================================================================
// 1. Token Extraction (No Raw Token Logging)
// ============================================================================

/**
 * Extracts a bearer token from `Authorization: Bearer <token>` or explicit `token`.
 * Rejects empty, whitespace-only, malformed, or placeholder token strings fail-closed.
 */
export function extractToken(
  input?: ExtractTokenInput | null
): ExtractTokenResult {
  if (!input) {
    return {
      ok: false,
      httpStatus: 401,
      code: 'MISSING_TOKEN',
      message: 'Authentication token is required.',
    };
  }

  let candidate = '';
  let source: 'AUTHORIZATION_HEADER' | 'EXPLICIT_TOKEN' = 'EXPLICIT_TOKEN';

  const rawAuthHeader =
    typeof input.authorizationHeader === 'string'
      ? input.authorizationHeader.trim()
      : '';

  if (rawAuthHeader.length > 0) {
    if (!/^Bearer(?:\s+|$)/i.test(rawAuthHeader)) {
      return {
        ok: false,
        httpStatus: 401,
        code: 'MALFORMED_TOKEN',
        message: 'Authorization header must use the Bearer scheme.',
      };
    }

    const headerToken = rawAuthHeader.replace(/^Bearer/i, '').trim();
    if (!headerToken) {
      return {
        ok: false,
        httpStatus: 401,
        code: 'MISSING_TOKEN',
        message: 'Bearer token is missing from Authorization header.',
      };
    }

    candidate = headerToken;
    source = 'AUTHORIZATION_HEADER';
  } else {
    const rawExplicit =
      typeof input.token === 'string' ? input.token.trim() : '';
    if (!rawExplicit) {
      return {
        ok: false,
        httpStatus: 401,
        code: 'MISSING_TOKEN',
        message: 'Authentication token is missing.',
      };
    }
    candidate = rawExplicit;
    source = 'EXPLICIT_TOKEN';
  }

  if (isPlaceholderToken(candidate)) {
    return {
      ok: false,
      httpStatus: 401,
      code: 'MALFORMED_TOKEN',
      message: 'Placeholder token strings are not valid credentials.',
    };
  }

  if (CONTROL_OR_WHITESPACE_REGEX.test(candidate)) {
    return {
      ok: false,
      httpStatus: 401,
      code: 'MALFORMED_TOKEN',
      message: 'Authentication token contains invalid whitespace or control characters.',
    };
  }

  return {
    ok: true,
    token: candidate,
    source,
  };
}

// ============================================================================
// 2. Pi OAuth Bearer Token Verification
// ============================================================================

/**
 * Verifies a Pi Network OAuth bearer token directly against `GET https://api.minepi.com/v2/me`.
 * Treats `/v2/me` (`uid` and `username`) as the sole source of truth with zero dev bypasses.
 */
export async function verifyPiBearerToken(
  token: string,
  opts?: VerifyPiBearerOptions
): Promise<TokenValidationResult> {
  const kind: TokenKind = 'PI_OAUTH_BEARER';
  const extracted = extractToken({ token });
  if (!extracted.ok) {
    return {
      ok: false,
      httpStatus: extracted.httpStatus,
      code: extracted.code,
      message: extracted.message,
      kind,
    };
  }

  const fetchFn = opts?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    return {
      ok: false,
      httpStatus: 500,
      code: 'CONFIG_ERROR',
      message: 'Fetch runtime is unavailable for Pi token verification.',
      kind,
    };
  }

  const endpoint = opts?.endpointUrl || PI_ME_ENDPOINT;
  const timeoutMs =
    typeof opts?.timeoutMs === 'number' &&
    Number.isFinite(opts.timeoutMs) &&
    opts.timeoutMs > 0
      ? opts.timeoutMs
      : PI_VERIFY_TIMEOUT_MS;

  let res: Response;
  try {
    res = await fetchFn(endpoint, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${extracted.token}`,
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return {
      ok: false,
      httpStatus: 503,
      code: 'UPSTREAM_UNAVAILABLE',
      message: 'Pi Platform identity endpoint is unavailable or timed out.',
      kind,
    };
  }

  if (!res.ok) {
    await res.body?.cancel?.().catch(() => {});
    return {
      ok: false,
      httpStatus: 401,
      code: 'INVALID_TOKEN',
      message: 'Pi OAuth bearer token was rejected by Pi Platform.',
      kind,
    };
  }

  const payload = (await res.json().catch(() => null)) as {
    uid?: unknown;
    username?: unknown;
    roles?: unknown;
  } | null;

  const uid = cleanOptionalString(payload?.uid);
  const username = cleanOptionalString(payload?.username);

  if (!uid || !username) {
    return {
      ok: false,
      httpStatus: 502,
      code: 'INVALID_TOKEN',
      message: 'Pi Platform returned an incomplete identity payload.',
      kind,
    };
  }

  const roles = sanitizeRoles(payload?.roles);

  return {
    ok: true,
    httpStatus: 200,
    message: 'Pi OAuth bearer token verified.',
    kind,
    uid,
    username,
    ...(roles ? { roles } : {}),
  };
}

// ============================================================================
// 3. HMAC-SHA256 Session Token Verification
// ============================================================================

/**
 * Verifies an HMAC-SHA256 signed session token (`<base64urlPayload>.<base64urlSignature>`)
 * using `crypto.timingSafeEqual` against `MESH_SESSION_SECRET || JWT_SECRET`.
 * Fails closed on missing secret, malformed structure, signature mismatch, missing `uid`, or expiration.
 */
export async function verifySessionToken(
  token: string,
  opts?: VerifySessionTokenOptions
): Promise<TokenValidationResult> {
  const kind: TokenKind = 'SESSION_TOKEN';
  const signingSecret = resolveSessionSigningSecret(opts?.secret);
  if (!signingSecret) {
    return {
      ok: false,
      httpStatus: 500,
      code: 'CONFIG_ERROR',
      message: 'Session signing secret is not configured.',
      kind,
    };
  }

  const extracted = extractToken({ token });
  if (!extracted.ok) {
    return {
      ok: false,
      httpStatus: extracted.httpStatus,
      code: extracted.code,
      message: extracted.message,
      kind,
    };
  }

  const parts = extracted.token.split('.');
  if (parts.length !== 2) {
    return {
      ok: false,
      httpStatus: 401,
      code: 'INVALID_TOKEN',
      message: 'Session token format is invalid.',
      kind,
    };
  }

  const [encodedPayload, encodedSignature] = parts;
  if (
    !encodedPayload ||
    !encodedSignature ||
    !BASE64URL_SEGMENT_REGEX.test(encodedPayload) ||
    !BASE64URL_SEGMENT_REGEX.test(encodedSignature)
  ) {
    return {
      ok: false,
      httpStatus: 401,
      code: 'INVALID_TOKEN',
      message: 'Session token encoding is invalid.',
      kind,
    };
  }

  let expectedDigest: Buffer;
  let providedDigest: Buffer;
  try {
    expectedDigest = crypto
      .createHmac('sha256', signingSecret)
      .update(encodedPayload, 'utf8')
      .digest();
    providedDigest = Buffer.from(encodedSignature, 'base64url');
  } catch {
    return {
      ok: false,
      httpStatus: 401,
      code: 'INVALID_TOKEN',
      message: 'Session token signature could not be decoded.',
      kind,
    };
  }

  if (
    providedDigest.length !== expectedDigest.length ||
    providedDigest.toString('base64url') !== encodedSignature ||
    !crypto.timingSafeEqual(expectedDigest, providedDigest)
  ) {
    return {
      ok: false,
      httpStatus: 401,
      code: 'INVALID_TOKEN',
      message: 'Session token signature verification failed.',
      kind,
    };
  }

  let parsed: Record<string, unknown>;
  try {
    const decodedJson = Buffer.from(encodedPayload, 'base64url').toString('utf8');
    const rawParsed = JSON.parse(decodedJson);
    if (!rawParsed || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
      return {
        ok: false,
        httpStatus: 401,
        code: 'INVALID_TOKEN',
        message: 'Session token payload must be a JSON object.',
        kind,
      };
    }
    parsed = rawParsed as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      httpStatus: 401,
      code: 'INVALID_TOKEN',
      message: 'Session token payload could not be parsed.',
      kind,
    };
  }

  const uid = cleanOptionalString(parsed.uid);
  if (!uid) {
    return {
      ok: false,
      httpStatus: 401,
      code: 'INVALID_TOKEN',
      message: 'Session token payload is missing a valid uid.',
      kind,
    };
  }

  const rawExp = parsed.exp;
  if (typeof rawExp !== 'number' || !Number.isFinite(rawExp) || rawExp <= 0) {
    return {
      ok: false,
      httpStatus: 401,
      code: 'INVALID_TOKEN',
      message: 'Session token payload is missing a valid expiration timestamp.',
      kind,
    };
  }

  const nowMs =
    typeof opts?.nowMs === 'number' && Number.isFinite(opts.nowMs)
      ? opts.nowMs
      : Date.now();
  const skewMs =
    typeof opts?.clockSkewSeconds === 'number' &&
    Number.isFinite(opts.clockSkewSeconds) &&
    opts.clockSkewSeconds > 0
      ? opts.clockSkewSeconds * 1000
      : 0;

  if (
    typeof parsed.nbf === 'number' &&
    Number.isFinite(parsed.nbf) &&
    parsed.nbf > 0
  ) {
    const nbfMs = normalizeEpochToMs(parsed.nbf);
    if (nowMs + skewMs < nbfMs) {
      return {
        ok: false,
        httpStatus: 401,
        code: 'INVALID_TOKEN',
        message: 'Session token is not yet valid.',
        kind,
      };
    }
  }

  const expMs = normalizeEpochToMs(rawExp);
  if (nowMs >= expMs + skewMs) {
    return {
      ok: false,
      httpStatus: 401,
      code: 'EXPIRED_TOKEN',
      message: 'Session token has expired.',
      kind,
    };
  }

  const username = cleanOptionalString(parsed.username);
  const roles = sanitizeRoles(parsed.roles);
  const role = cleanOptionalString(parsed.role);
  const tier = cleanOptionalString(parsed.tier);
  const operatorUserId = cleanOptionalString(parsed.operatorUserId);
  const operatorNodeId = cleanOptionalString(parsed.operatorNodeId);

  return {
    ok: true,
    httpStatus: 200,
    message: 'Session token verified.',
    kind,
    uid,
    ...(username ? { username } : {}),
    ...(roles ? { roles } : {}),
    ...(role ? { role } : {}),
    ...(tier ? { tier } : {}),
    ...(operatorUserId ? { operatorUserId } : {}),
    ...(operatorNodeId ? { operatorNodeId } : {}),
  };
}

// ============================================================================
// 4. Pioneer Standing & SoloHost Operator Gate
// ============================================================================

/**
 * Enforces `expectedUid` strict equality, `PioneerNode` standing checks,
 * and `SoloHostNode` / `SoloHostOperator` binding & sanction gates in `bzr-db`.
 */
export async function checkStandingAndOperator(
  params: CheckStandingAndOperatorParams
): Promise<TokenValidationResult> {
  const kind: TokenKind = params.kind ?? 'PI_OAUTH_BEARER';
  const verifiedUid = cleanOptionalString(params.verifiedUid);
  const verifiedUsername = cleanOptionalString(params.verifiedUsername);

  if (!verifiedUid) {
    return {
      ok: false,
      httpStatus: 401,
      code: 'INVALID_TOKEN',
      message: 'Verified UID is required for standing verification.',
      kind,
    };
  }

  // 1. Strict expectedUid match
  const expectedUid = cleanOptionalString(params.expectedUid);
  if (expectedUid && verifiedUid !== expectedUid) {
    return {
      ok: false,
      httpStatus: 403,
      code: 'TOKEN_UID_MISMATCH',
      message: 'Verified token UID does not match the expected UID.',
      kind,
      uid: verifiedUid,
      ...(verifiedUsername ? { username: verifiedUsername } : {}),
    };
  }

  const db = params.dbClient ?? (prisma as any);

  let resolvedUsername = verifiedUsername;
  let resolvedTier: string | undefined;
  let resolvedRole: string | undefined;
  let resolvedNodeStatus: string | undefined;
  let resolvedIsFrozen: boolean | undefined;
  let resolvedOperatorUserId: string | undefined;
  let resolvedOperatorNodeId: string | undefined;
  let resolvedPaymentEligible: boolean | undefined;
  const resolvedRoles: string[] = [];

  // 2. PioneerNode standing gate
  if (params.checkNodeStanding) {
    if (!db?.pioneerNode?.findUnique) {
      return {
        ok: false,
        httpStatus: 500,
        code: 'CONFIG_ERROR',
        message: 'PioneerNode database model is unavailable.',
        kind,
        uid: verifiedUid,
        ...(resolvedUsername ? { username: resolvedUsername } : {}),
      };
    }

    let pioneerRecord: any;
    try {
      pioneerRecord = await db.pioneerNode.findUnique({
        where: { uid: verifiedUid },
      });
    } catch {
      return {
        ok: false,
        httpStatus: 503,
        code: 'UPSTREAM_UNAVAILABLE',
        message: 'Unable to verify PioneerNode standing against database.',
        kind,
        uid: verifiedUid,
        ...(resolvedUsername ? { username: resolvedUsername } : {}),
      };
    }

    const requirePioneerRecord = params.requirePioneerRecord !== false;
    if (!pioneerRecord) {
      if (requirePioneerRecord) {
        return {
          ok: false,
          httpStatus: 403,
          code: 'NODE_SANCTIONED',
          message: 'Pioneer node record is missing or not in active standing.',
          kind,
          uid: verifiedUid,
          ...(resolvedUsername ? { username: resolvedUsername } : {}),
        };
      }
    } else {
      const dbUsername = cleanOptionalString(pioneerRecord.username);
      if (!resolvedUsername && dbUsername) {
        resolvedUsername = dbUsername;
      }

      const rawStatus = normalizeUpper(pioneerRecord.status) || 'ACTIVE';
      const rawQuarantine = normalizeUpper(pioneerRecord.quarantineStatus) || 'NONE';
      const isFrozen = Boolean(pioneerRecord.isFrozen);
      const isUnderRemoteRescue = Boolean(pioneerRecord.isUnderRemoteRescue);

      const founderEnvConfigured = Boolean(
        process.env.FOUNDER_PI_UID?.trim() ||
          process.env.GENESIS_SECURITY_CIRCLE_UIDS?.trim()
      );
      const envFounderMatch = isVerifiedFounderUid(verifiedUid);

      const rawTier = normalizeUpper(pioneerRecord.tier) || 'CITIZEN';
      const rawChamber = normalizeUpper(pioneerRecord.assignedChamber) || 'CITIZEN';

      resolvedTier =
        !founderEnvConfigured || envFounderMatch
          ? rawTier
          : rawTier === 'BAZAAR_FOUNDER'
          ? 'CITIZEN'
          : rawTier;
      resolvedRole =
        !founderEnvConfigured || envFounderMatch
          ? rawChamber
          : rawChamber === 'FOUNDER'
          ? 'CITIZEN'
          : rawChamber;
      resolvedNodeStatus = isFrozen ? 'FROZEN' : rawStatus;
      resolvedIsFrozen = isFrozen;

      if (
        isFrozen ||
        isUnderRemoteRescue ||
        PIONEER_SANCTIONED_STATUSES.has(rawStatus) ||
        SANCTIONED_QUARANTINE_STATUSES.has(rawQuarantine)
      ) {
        return {
          ok: false,
          httpStatus: 403,
          code: 'NODE_SANCTIONED',
          message: 'Pioneer node is frozen, quarantined, or suspended.',
          kind,
          uid: verifiedUid,
          ...(resolvedUsername ? { username: resolvedUsername } : {}),
          tier: resolvedTier,
          role: resolvedRole,
          nodeStatus: resolvedNodeStatus,
          isFrozen,
        };
      }

      resolvedRoles.push(resolvedTier);
      if (resolvedRole && resolvedRole !== resolvedTier) {
        resolvedRoles.push(resolvedRole);
      }
      if (envFounderMatch) {
        resolvedRoles.push('FOUNDER');
      }
    }
  }

  // 3. SoloHostNode & SoloHostOperator gate
  const hasOperatorNodeRequirement =
    params.requireOperatorNodeId !== undefined &&
    params.requireOperatorNodeId !== null;

  if (hasOperatorNodeRequirement) {
    const targetNodeId = cleanOptionalString(params.requireOperatorNodeId);
    if (!targetNodeId) {
      return {
        ok: false,
        httpStatus: 403,
        code: 'OPERATOR_NOT_ELIGIBLE',
        message: 'A valid SoloHost node ID is required for operator authorization.',
        kind,
        uid: verifiedUid,
        ...(resolvedUsername ? { username: resolvedUsername } : {}),
      };
    }

    if (!db?.soloHostNode?.findFirst) {
      return {
        ok: false,
        httpStatus: 500,
        code: 'CONFIG_ERROR',
        message: 'SoloHostNode database model is unavailable.',
        kind,
        uid: verifiedUid,
        ...(resolvedUsername ? { username: resolvedUsername } : {}),
      };
    }

    let soloNode: any;
    try {
      soloNode = await db.soloHostNode.findFirst({
        where: {
          OR: [{ nodeId: targetNodeId }, { soloHostId: targetNodeId }],
        },
        include: { operator: true },
      });
    } catch {
      return {
        ok: false,
        httpStatus: 503,
        code: 'UPSTREAM_UNAVAILABLE',
        message: 'Unable to verify SoloHost node binding against database.',
        kind,
        uid: verifiedUid,
        ...(resolvedUsername ? { username: resolvedUsername } : {}),
      };
    }

    if (!soloNode) {
      return {
        ok: false,
        httpStatus: 403,
        code: 'OPERATOR_NOT_ELIGIBLE',
        message: 'SoloHost node is not registered in the central registry.',
        kind,
        uid: verifiedUid,
        ...(resolvedUsername ? { username: resolvedUsername } : {}),
        paymentEligible: false,
      };
    }

    const soloNodeId = cleanOptionalString(soloNode.nodeId) || targetNodeId;
    const soloNodeStatus = normalizeUpper(soloNode.status) || 'SYNCING';
    const soloBindingStatus = normalizeUpper(soloNode.bindingStatus) || 'UNBOUND';
    const soloQuarantine = normalizeUpper(soloNode.quarantineStatus) || 'NONE';
    const soloNodeFrozen = Boolean(soloNode.isFrozen);
    const soloNodeRescue = Boolean(soloNode.isUnderRemoteRescue);

    resolvedOperatorNodeId = soloNodeId;
    resolvedNodeStatus = soloNodeFrozen ? 'FROZEN' : soloNodeStatus;
    resolvedIsFrozen = Boolean(resolvedIsFrozen || soloNodeFrozen);

    if (
      soloNodeFrozen ||
      soloNodeRescue ||
      SOLOHOST_SANCTIONED_STATUSES.has(soloNodeStatus) ||
      SOLOHOST_SANCTIONED_STATUSES.has(soloBindingStatus) ||
      SANCTIONED_QUARANTINE_STATUSES.has(soloQuarantine)
    ) {
      return {
        ok: false,
        httpStatus: 403,
        code: 'NODE_SANCTIONED',
        message: 'SoloHost node is frozen, quarantined, suspended, or revoked.',
        kind,
        uid: verifiedUid,
        ...(resolvedUsername ? { username: resolvedUsername } : {}),
        ...(resolvedTier ? { tier: resolvedTier } : {}),
        ...(resolvedRole ? { role: resolvedRole } : {}),
        nodeStatus: resolvedNodeStatus,
        isFrozen: resolvedIsFrozen,
        operatorNodeId: soloNodeId,
        paymentEligible: false,
      };
    }

    let operator = soloNode.operator ?? null;
    if (
      !operator &&
      cleanOptionalString(soloNode.operatorUserId) &&
      db?.soloHostOperator?.findUnique
    ) {
      try {
        operator = await db.soloHostOperator.findUnique({
          where: { userId: String(soloNode.operatorUserId).trim() },
        });
      } catch {
        return {
          ok: false,
          httpStatus: 503,
          code: 'UPSTREAM_UNAVAILABLE',
          message: 'Unable to verify SoloHost operator standing against database.',
          kind,
          uid: verifiedUid,
          ...(resolvedUsername ? { username: resolvedUsername } : {}),
        };
      }
    }

    if (
      !soloNode.bindingVerified ||
      soloBindingStatus !== 'BOUND_ACTIVE' ||
      !operator
    ) {
      return {
        ok: false,
        httpStatus: 403,
        code: 'OPERATOR_NOT_ELIGIBLE',
        message: 'SoloHost node does not have an active verified operator binding.',
        kind,
        uid: verifiedUid,
        ...(resolvedUsername ? { username: resolvedUsername } : {}),
        ...(resolvedTier ? { tier: resolvedTier } : {}),
        ...(resolvedRole ? { role: resolvedRole } : {}),
        nodeStatus: resolvedNodeStatus,
        isFrozen: resolvedIsFrozen,
        operatorNodeId: soloNodeId,
        paymentEligible: false,
      };
    }

    const operatorPiUid = cleanOptionalString(operator.piUid);
    const operatorUserId =
      cleanOptionalString(operator.userId) ||
      cleanOptionalString(soloNode.operatorUserId) ||
      deriveSoloHostUserId({ piUid: operatorPiUid }) ||
      undefined;
    const nodeOperatorUserId = cleanOptionalString(soloNode.operatorUserId);

    if (
      !operatorPiUid ||
      operatorPiUid !== verifiedUid ||
      (nodeOperatorUserId && operatorUserId && nodeOperatorUserId !== operatorUserId)
    ) {
      return {
        ok: false,
        httpStatus: 403,
        code: 'OPERATOR_NOT_ELIGIBLE',
        message: 'SoloHost node is not bound to the verified operator.',
        kind,
        uid: verifiedUid,
        ...(resolvedUsername ? { username: resolvedUsername } : {}),
        ...(resolvedTier ? { tier: resolvedTier } : {}),
        ...(resolvedRole ? { role: resolvedRole } : {}),
        nodeStatus: resolvedNodeStatus,
        isFrozen: resolvedIsFrozen,
        operatorNodeId: soloNodeId,
        paymentEligible: false,
      };
    }

    const opStanding = normalizeUpper(operator.standing) || 'ACTIVE';
    const opQuarantine = normalizeUpper(operator.quarantineStatus) || 'NONE';
    const opFrozen = Boolean(operator.isFrozen);
    const opRescue = Boolean(operator.isUnderRemoteRescue);

    resolvedOperatorUserId = operatorUserId;
    resolvedIsFrozen = Boolean(resolvedIsFrozen || opFrozen);

    if (
      opFrozen ||
      opRescue ||
      SOLOHOST_SANCTIONED_STATUSES.has(opStanding) ||
      SANCTIONED_QUARANTINE_STATUSES.has(opQuarantine)
    ) {
      return {
        ok: false,
        httpStatus: 403,
        code: 'NODE_SANCTIONED',
        message: 'SoloHost operator is frozen, quarantined, suspended, or revoked.',
        kind,
        uid: verifiedUid,
        ...(resolvedUsername ? { username: resolvedUsername } : {}),
        ...(resolvedTier ? { tier: resolvedTier } : {}),
        ...(resolvedRole ? { role: resolvedRole } : {}),
        nodeStatus: opFrozen ? 'FROZEN' : resolvedNodeStatus,
        isFrozen: resolvedIsFrozen,
        ...(resolvedOperatorUserId ? { operatorUserId: resolvedOperatorUserId } : {}),
        operatorNodeId: soloNodeId,
        paymentEligible: false,
      };
    }

    if (!operator.isVerified || opStanding !== 'ACTIVE') {
      return {
        ok: false,
        httpStatus: 403,
        code: 'OPERATOR_NOT_ELIGIBLE',
        message: 'SoloHost operator is not verified or active.',
        kind,
        uid: verifiedUid,
        ...(resolvedUsername ? { username: resolvedUsername } : {}),
        ...(resolvedTier ? { tier: resolvedTier } : {}),
        ...(resolvedRole ? { role: resolvedRole } : {}),
        nodeStatus: resolvedNodeStatus,
        isFrozen: resolvedIsFrozen,
        ...(resolvedOperatorUserId ? { operatorUserId: resolvedOperatorUserId } : {}),
        operatorNodeId: soloNodeId,
        paymentEligible: false,
      };
    }

    const centralBinding = buildCentralBindingForEligibility(soloNode, operator);
    const eligibility = evaluateCentralBindingPaymentEligibility(centralBinding, {
      uid: verifiedUid,
      username: resolvedUsername ?? operator.username ?? null,
      userId: resolvedOperatorUserId ?? null,
      verified: true,
      sourceKind: 'VERIFIED_SESSION',
      isFrozen: resolvedIsFrozen,
      isUnderRemoteRescue: false,
    });

    resolvedPaymentEligible = eligibility.paymentEligible;
    resolvedRoles.push('SOLOHOST_OPERATOR');
  }

  const dedupedRoles = mergeRoles(resolvedRoles);

  return {
    ok: true,
    httpStatus: 200,
    message: 'Identity standing and operator eligibility verified.',
    kind,
    uid: verifiedUid,
    ...(resolvedUsername ? { username: resolvedUsername } : {}),
    ...(dedupedRoles ? { roles: dedupedRoles } : {}),
    ...(resolvedTier ? { tier: resolvedTier } : {}),
    ...(resolvedRole ? { role: resolvedRole } : {}),
    ...(resolvedNodeStatus ? { nodeStatus: resolvedNodeStatus } : {}),
    ...(resolvedIsFrozen !== undefined ? { isFrozen: resolvedIsFrozen } : {}),
    ...(resolvedOperatorUserId ? { operatorUserId: resolvedOperatorUserId } : {}),
    ...(resolvedOperatorNodeId ? { operatorNodeId: resolvedOperatorNodeId } : {}),
    ...(resolvedPaymentEligible !== undefined
      ? { paymentEligible: resolvedPaymentEligible }
      : {}),
  };
}

// ============================================================================
// 5. Unified Fail-Closed Token Validation Entrypoint
// ============================================================================

/**
 * Unified Token Validation Engine entrypoint:
 * 1. Extract and sanitize token from Authorization header or explicit token field
 * 2. Verify credential (Pi OAuth bearer via /v2/me or HMAC-SHA256 session token)
 * 3. Enforce expectedUid strict equality (when provided)
 * 4. Enforce PioneerNode standing and SoloHostNode/SoloHostOperator gates (when requested)
 *
 * Fail-closed at every stage; never logs raw tokens, Authorization headers, or secrets.
 */
export async function validateToken(
  input: TokenValidationInput
): Promise<TokenValidationResult> {
  const kind: TokenKind = input?.kind ?? 'PI_OAUTH_BEARER';

  if (kind !== 'PI_OAUTH_BEARER' && kind !== 'SESSION_TOKEN') {
    return {
      ok: false,
      httpStatus: 401,
      code: 'MALFORMED_TOKEN',
      message: 'Unsupported token kind.',
      kind: 'PI_OAUTH_BEARER',
    };
  }

  // Stage 1: Extract token
  const extracted = extractToken(input);
  if (!extracted.ok) {
    return {
      ok: false,
      httpStatus: extracted.httpStatus,
      code: extracted.code,
      message: extracted.message,
      kind,
    };
  }

  // Stage 2: Verify cryptographic/upstream credential
  const verified =
    kind === 'SESSION_TOKEN'
      ? await verifySessionToken(extracted.token)
      : await verifyPiBearerToken(extracted.token);

  if (!verified.ok) {
    return verified;
  }

  const verifiedUid = cleanOptionalString(verified.uid);
  if (!verifiedUid) {
    return {
      ok: false,
      httpStatus: 401,
      code: 'INVALID_TOKEN',
      message: 'Verified credential did not yield a valid UID.',
      kind,
    };
  }

  // Stage 3 & 4: Expected UID + Pioneer standing + SoloHost operator gate
  const standing = await checkStandingAndOperator({
    verifiedUid,
    verifiedUsername: verified.username,
    kind,
    expectedUid: input.expectedUid,
    checkNodeStanding: input.checkNodeStanding,
    requireOperatorNodeId: input.requireOperatorNodeId,
  });

  if (!standing.ok) {
    return standing;
  }

  // Stage 5: Normalize result (authoritative DB standing overrides token metadata)
  const roles = mergeRoles(verified.roles, standing.roles);
  const username = verified.username ?? standing.username;
  const tier = standing.tier ?? verified.tier;
  const role = standing.role ?? verified.role;
  const operatorUserId = standing.operatorUserId ?? verified.operatorUserId;
  const operatorNodeId = standing.operatorNodeId ?? verified.operatorNodeId;

  return {
    ok: true,
    httpStatus: 200,
    message: 'Token validated successfully.',
    kind,
    uid: verifiedUid,
    ...(username ? { username } : {}),
    ...(roles ? { roles } : {}),
    ...(tier ? { tier } : {}),
    ...(role ? { role } : {}),
    ...(standing.nodeStatus !== undefined
      ? { nodeStatus: standing.nodeStatus }
      : {}),
    ...(standing.isFrozen !== undefined ? { isFrozen: standing.isFrozen } : {}),
    ...(operatorUserId ? { operatorUserId } : {}),
    ...(operatorNodeId ? { operatorNodeId } : {}),
    ...(standing.paymentEligible !== undefined
      ? { paymentEligible: standing.paymentEligible }
      : {}),
  };
}
