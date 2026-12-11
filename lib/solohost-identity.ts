// Location: lib/solohost-identity.ts
import crypto from "crypto";

/**
 * Canonical SoloHost User ID format: BZR-USR-<16+ uppercase hex/alphanumeric>
 * Deterministic derivations always emit BZR-USR-<16 uppercase hex chars>.
 */
export const SOLOHOST_USER_ID_PREFIX = "BZR-USR-";
export const SOLOHOST_USER_ID_PATTERN =
  /^BZR-USR-[A-Z0-9]{8,32}(?:-[A-Z0-9]{2,16})?$/;

/**
 * Canonical / fleet SoloHost Node ID patterns:
 * - BZR-SH-<...>
 * - Node-001-X570-Taichi, X570-Taichi-SoloHost, Nitro5-SoloHost, etc.
 */
export const SOLOHOST_SH_ID_PATTERN = /^BZR-SH-[A-Za-z0-9][A-Za-z0-9._-]{2,56}$/;
export const SOLOHOST_NODE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/;

/**
 * Stellar/Pi Ed25519 public key (G...) and secret seed (S...) guards.
 * Secret seeds must NEVER be accepted as identity seeds or payout destinations.
 */
const STELLAR_PUBLIC_KEY_PATTERN = /^G[A-Z2-7]{55}$/;
const STELLAR_SECRET_SEED_PATTERN = /^S[A-Z2-7]{55}$/;

const UNASSIGNED_OR_PLACEHOLDER_PATTERNS = [
  /^UNASSIGNED(?:[-_\s:].*)?$/i,
  /^ANONYMOUS(?:[-_\s:].*)?$/i,
  /^UNKNOWN(?:[-_\s:].*)?$/i,
  /^PLACEHOLDER(?:[-_\s:].*)?$/i,
  /^NONE$/i,
  /^N\/?A$/i,
  /^NULL$/i,
  /^UNDEFINED$/i,
  /^TBD$/i,
  /^CHANGEME$/i,
];

const HOST_PROFILE_RULES: Array<{
  family: "X570" | "NITRO5";
  label: string;
  pattern: RegExp;
}> = [
  { family: "X570", label: "X570", pattern: /(?:^|[^a-z0-9])(x570|taichi)(?:[^a-z0-9]|$)/i },
  { family: "NITRO5", label: "Nitro-5", pattern: /nitro[-_\s]?5/i },
];

export type SoloHostUserSeedSource =
  | "explicit_user_id"
  | "pi_uid"
  | "wallet_pubkey"
  | "operator_seed";

export interface SoloHostUserSeedInput {
  explicitUserId?: string | null;
  piUid?: string | null;
  walletPublicKey?: string | null;
  operatorSeed?: string | null;
}

export interface SoloHostUserIdValidation {
  valid: boolean;
  userId: string | null;
  errors: string[];
  warnings: string[];
}

export interface SoloHostIdentityValidation {
  valid: boolean;
  identityValid: boolean;
  soloHostId: string | null;
  nodeId: string | null;
  nodeLabel: string | null;
  userId: string | null;
  operator: string;
  operatorResolved: boolean;
  crossHostMismatch: boolean;
  errors: string[];
  warnings: string[];
  identityErrors: string[];
  identityWarnings: string[];
}

export interface SeparatedSoloHostIdentity {
  /** Canonical SoloHost User ID (BZR-USR-...) — strictly operator/user identity */
  userId: string | null;
  /** Verified or normalized user UID (never a host nodeId) */
  pioneerUid: string | null;
  /** Human-readable non-secret operator label */
  operatorLabel: string | null;
  /** Canonical SoloHost host runtime identifier (never a BZR-USR-... userId) */
  soloHostId: string | null;
  /** Fleet nodeId alias for the host runtime identity */
  nodeId: string | null;
  /** Display label for the host node */
  nodeLabel: string | null;
  /** Any detected cross-assignment conflicts between user and host fields */
  conflicts: string[];
}

export interface HostNodeEnvIdentity {
  isSoloHost: boolean;
  rawSoloHostId: string | null;
  rawNodeId: string | null;
  rawNodeLabel: string | null;
  expectedNodeId: string | null;
  runtimeLabel: string | null;
  hostName: string | null;
}

export interface BoundOperatorContext {
  uid?: string | null;
  username?: string | null;
  walletAddress?: string | null;
  userId?: string | null;
}

export interface ResolvedOperatorIdentity {
  operator: string;
  operatorResolved: boolean;
  userId: string | null;
  source:
    | "SOLOHOST_OPERATOR"
    | "PIONEER_USERNAME"
    | "NODE_OPERATOR"
    | "SOLOHOST_USER_LABEL"
    | "BOUND_PIONEER_USERNAME"
    | "SOLOHOST_USER_ID"
    | "FOUNDER_PI_UID"
    | "SOLOHOST_OPERATOR_UID"
    | "BOUND_PIONEER_UID"
    | "SOLOHOST_OPERATOR_WALLET"
    | "UNASSIGNED";
}

function cleanString(raw?: string | null): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function isUnassignedOrPlaceholder(raw?: string | null): boolean {
  const value = cleanString(raw);
  if (!value) return true;
  return UNASSIGNED_OR_PLACEHOLDER_PATTERNS.some((pattern) =>
    pattern.test(value)
  );
}

export function isStellarSecretSeed(raw?: string | null): boolean {
  const value = cleanString(raw);
  if (!value) return false;
  return STELLAR_SECRET_SEED_PATTERN.test(value);
}

export function isValidStellarPublicKey(raw?: string | null): boolean {
  const value = cleanString(raw);
  if (!value) return false;
  return STELLAR_PUBLIC_KEY_PATTERN.test(value);
}

/**
 * Returns true if the value looks like a host/node identifier rather than a user identity.
 */
export function looksLikeHostNodeIdentifier(raw?: string | null): boolean {
  const value = cleanString(raw);
  if (!value) return false;
  if (SOLOHOST_SH_ID_PATTERN.test(value)) return true;
  if (/^Node-/i.test(value)) return true;
  if (/SoloHost$/i.test(value)) return true;
  if (/^genesis-(0[0-9]{2}|100)$/i.test(value)) return true;
  if (/^pioneer_alpha_/i.test(value)) return true;
  if (/^UNASSIGNED-/i.test(value)) return true;
  return false;
}

/**
 * Returns true if the value is a legacy synthetic `Node-<uid>` created by older onboarding flows.
 */
export function isLegacySyntheticUserNodeId(
  nodeId?: string | null,
  uid?: string | null
): boolean {
  const cleanNodeId = cleanString(nodeId);
  const cleanUid = cleanString(uid);
  if (!cleanNodeId || !cleanUid) return false;
  return cleanNodeId.toLowerCase() === `node-${cleanUid.toLowerCase()}`;
}

export function isValidSoloHostUserId(raw?: string | null): boolean {
  const value = cleanString(raw);
  if (!value) return false;
  if (isUnassignedOrPlaceholder(value)) return false;
  return SOLOHOST_USER_ID_PATTERN.test(value.toUpperCase());
}

export function isValidSoloHostNodeId(raw?: string | null): boolean {
  const value = cleanString(raw);
  if (!value) return false;
  if (isUnassignedOrPlaceholder(value)) return false;
  if (value.toUpperCase().startsWith(SOLOHOST_USER_ID_PREFIX)) return false;
  if (isStellarSecretSeed(value)) return false;
  return SOLOHOST_SH_ID_PATTERN.test(value) || SOLOHOST_NODE_ID_PATTERN.test(value);
}

/**
 * Deterministically derives a canonical SoloHost User ID (`BZR-USR-...`) from a single seed.
 * Rejects empty, UNASSIGNED/placeholder, host/node IDs, and secret seeds.
 */
export function deriveSoloHostUserIdFromSeed(
  source: Exclude<SoloHostUserSeedSource, "explicit_user_id">,
  rawSeed?: string | null
): string | null {
  const value = cleanString(rawSeed);
  if (!value) return null;
  if (isUnassignedOrPlaceholder(value)) return null;
  if (isStellarSecretSeed(value)) return null;

  if (source === "wallet_pubkey") {
    if (!isValidStellarPublicKey(value)) {
      return null;
    }
    const digest = crypto
      .createHash("sha256")
      .update(`bazaar:solohost:usr:v1:wallet:${value.toUpperCase()}`)
      .digest("hex")
      .slice(0, 16)
      .toUpperCase();
    return `${SOLOHOST_USER_ID_PREFIX}${digest}`;
  }

  // Reject host/node identifiers from being hashed into user IDs
  if (looksLikeHostNodeIdentifier(value)) {
    return null;
  }

  // If caller already passed a valid canonical BZR-USR-... as seed, return normalized form
  if (isValidSoloHostUserId(value)) {
    return value.toUpperCase();
  }

  if (source === "pi_uid") {
    if (/\s/.test(value) || value.length < 3 || value.length > 128) {
      return null;
    }
    const digest = crypto
      .createHash("sha256")
      .update(`bazaar:solohost:usr:v1:pi_uid:${value}`)
      .digest("hex")
      .slice(0, 16)
      .toUpperCase();
    return `${SOLOHOST_USER_ID_PREFIX}${digest}`;
  }

  // operator_seed
  if (value.length < 2 || value.length > 128) {
    return null;
  }
  const digest = crypto
    .createHash("sha256")
    .update(`bazaar:solohost:usr:v1:operator:${value.toLowerCase()}`)
    .digest("hex")
    .slice(0, 16)
    .toUpperCase();
  return `${SOLOHOST_USER_ID_PREFIX}${digest}`;
}

/**
 * Deterministically derives or normalizes a canonical SoloHost User ID (`BZR-USR-...`).
 * Priority: explicit valid BZR-USR ID -> verified Pi UID -> wallet public key -> operator seed.
 */
export function deriveSoloHostUserId(
  input: SoloHostUserSeedInput
): string | null {
  const explicit = cleanString(input.explicitUserId);
  if (explicit && isValidSoloHostUserId(explicit)) {
    return explicit.toUpperCase();
  }

  const fromPiUid = deriveSoloHostUserIdFromSeed("pi_uid", input.piUid);
  if (fromPiUid) return fromPiUid;

  const fromWallet = deriveSoloHostUserIdFromSeed(
    "wallet_pubkey",
    input.walletPublicKey
  );
  if (fromWallet) return fromWallet;

  const fromOperator = deriveSoloHostUserIdFromSeed(
    "operator_seed",
    input.operatorSeed
  );
  if (fromOperator) return fromOperator;

  return null;
}

export function validateSoloHostUserId(
  rawUserId?: string | null,
  opts?: { required?: boolean }
): SoloHostUserIdValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const trimmed = cleanString(rawUserId);

  if (!trimmed) {
    if (opts?.required) {
      errors.push("SOLOHOST_USER_ID is missing.");
    }
    return { valid: errors.length === 0, userId: null, errors, warnings };
  }

  if (isUnassignedOrPlaceholder(trimmed)) {
    errors.push(`SOLOHOST_USER_ID "${trimmed}" is unassigned or placeholder.`);
    return { valid: false, userId: null, errors, warnings };
  }

  if (isStellarSecretSeed(trimmed)) {
    errors.push("SOLOHOST_USER_ID must never contain a secret seed.");
    return { valid: false, userId: null, errors, warnings };
  }

  if (looksLikeHostNodeIdentifier(trimmed)) {
    errors.push(
      `SOLOHOST_USER_ID "${trimmed}" appears to be a host/node identifier instead of a BZR-USR-* user ID.`
    );
    return { valid: false, userId: null, errors, warnings };
  }

  const normalized = trimmed.toUpperCase();
  if (!SOLOHOST_USER_ID_PATTERN.test(normalized)) {
    errors.push(
      `SOLOHOST_USER_ID "${trimmed}" is malformed; expected canonical format BZR-USR-<ALPHANUMERIC>.`
    );
    return { valid: false, userId: null, errors, warnings };
  }

  return {
    valid: true,
    userId: normalized,
    errors,
    warnings,
  };
}

function detectHostProfile(value?: string | null): "X570" | "NITRO5" | null {
  const cleaned = cleanString(value);
  if (!cleaned) return null;
  for (const rule of HOST_PROFILE_RULES) {
    if (rule.pattern.test(cleaned)) {
      return rule.family;
    }
  }
  return null;
}

function hostFamilyDisplayName(family: "X570" | "NITRO5"): string {
  return family === "X570" ? "X570" : "Nitro-5";
}

/**
 * Reads host/node identity configuration from environment variables (non-secret).
 */
export function resolveHostNodeIdentityFromEnv(opts?: {
  hostName?: string | null;
  env?: NodeJS.ProcessEnv;
}): HostNodeEnvIdentity {
  const env = opts?.env ?? process.env;
  const isSoloHost =
    env.SOLOHOST === "true" ||
    Boolean(
      cleanString(env.SOLOHOST_RUNTIME) ||
        cleanString(env.SOLOHOST_PUBLIC_URL) ||
        cleanString(env.SOLOHOST_LAN_IP) ||
        cleanString(env.SOLOHOST_ID)
    );

  return {
    isSoloHost,
    rawSoloHostId: cleanString(env.SOLOHOST_ID),
    rawNodeId: cleanString(env.NODE_ID),
    rawNodeLabel: cleanString(env.NODE_LABEL),
    expectedNodeId:
      cleanString(env.EXPECTED_NODE_ID) || cleanString(env.EXPECTED_SOLOHOST_ID),
    runtimeLabel:
      cleanString(env.RUNTIME_LABEL) || cleanString(env.SOLOHOST_RUNTIME),
    hostName: cleanString(opts?.hostName),
  };
}

/**
 * Cleanly resolves non-secret operator label & canonical userId from available
 * operator/user env vars or bound identity fields without falling back to UNASSIGNED
 * when a valid operator/user is configured.
 */
export function resolveOperatorIdentity(opts?: {
  env?: NodeJS.ProcessEnv;
  boundPioneer?: BoundOperatorContext | null;
}): ResolvedOperatorIdentity {
  const env = opts?.env ?? process.env;
  const bound = opts?.boundPioneer ?? null;

  const explicitUserIdRaw =
    cleanString(env.SOLOHOST_USER_ID) || cleanString(bound?.userId);
  const validatedExplicitUserId =
    explicitUserIdRaw && isValidSoloHostUserId(explicitUserIdRaw)
      ? explicitUserIdRaw.toUpperCase()
      : null;

  const founderUid = cleanString(env.FOUNDER_PI_UID);
  const operatorUid = cleanString(env.SOLOHOST_OPERATOR_UID);
  const boundUid = cleanString(bound?.uid);
  const operatorWallet =
    cleanString(env.SOLOHOST_OPERATOR_WALLET) ||
    cleanString(env.OPERATOR_WALLET_ADDRESS) ||
    cleanString(bound?.walletAddress);

  const labelCandidates: Array<{
    source:
      | "SOLOHOST_OPERATOR"
      | "PIONEER_USERNAME"
      | "NODE_OPERATOR"
      | "SOLOHOST_USER_LABEL"
      | "BOUND_PIONEER_USERNAME";
    value: string | null;
  }> = [
    { source: "SOLOHOST_OPERATOR", value: cleanString(env.SOLOHOST_OPERATOR) },
    { source: "PIONEER_USERNAME", value: cleanString(env.PIONEER_USERNAME) },
    { source: "NODE_OPERATOR", value: cleanString(env.NODE_OPERATOR) },
    {
      source: "SOLOHOST_USER_LABEL",
      value: cleanString(env.SOLOHOST_USER_LABEL),
    },
    {
      source: "BOUND_PIONEER_USERNAME",
      value: cleanString(bound?.username),
    },
  ];

  const validLabel = labelCandidates.find(
    (entry) =>
      entry.value !== null &&
      !isUnassignedOrPlaceholder(entry.value) &&
      !isStellarSecretSeed(entry.value) &&
      !looksLikeHostNodeIdentifier(entry.value)
  );

  const canonicalUserId = deriveSoloHostUserId({
    explicitUserId: validatedExplicitUserId,
    piUid: boundUid || operatorUid || founderUid,
    walletPublicKey: operatorWallet,
    operatorSeed: validLabel?.value ?? null,
  });

  if (validLabel?.value) {
    return {
      operator: validLabel.value,
      operatorResolved: true,
      userId: canonicalUserId,
      source: validLabel.source,
    };
  }

  if (validatedExplicitUserId) {
    return {
      operator: validatedExplicitUserId,
      operatorResolved: true,
      userId: validatedExplicitUserId,
      source: "SOLOHOST_USER_ID",
    };
  }

  if (boundUid && canonicalUserId) {
    return {
      operator: canonicalUserId,
      operatorResolved: true,
      userId: canonicalUserId,
      source: "BOUND_PIONEER_UID",
    };
  }

  if (operatorUid && canonicalUserId) {
    return {
      operator: canonicalUserId,
      operatorResolved: true,
      userId: canonicalUserId,
      source: "SOLOHOST_OPERATOR_UID",
    };
  }

  if (founderUid && canonicalUserId) {
    return {
      operator: canonicalUserId,
      operatorResolved: true,
      userId: canonicalUserId,
      source: "FOUNDER_PI_UID",
    };
  }

  if (operatorWallet && isValidStellarPublicKey(operatorWallet) && canonicalUserId) {
    return {
      operator: canonicalUserId,
      operatorResolved: true,
      userId: canonicalUserId,
      source: "SOLOHOST_OPERATOR_WALLET",
    };
  }

  return {
    operator: "UNASSIGNED",
    operatorResolved: false,
    userId: null,
    source: "UNASSIGNED",
  };
}

/**
 * Separates user/operator identity (`userId`, `pioneerUid`) from host runtime identity
 * (`soloHostId` / `nodeId`, `nodeLabel`) so neither overwrites the other.
 */
export function separateSoloHostIdentities(input: {
  userId?: string | null;
  piUid?: string | null;
  walletPublicKey?: string | null;
  operatorLabel?: string | null;
  soloHostId?: string | null;
  nodeId?: string | null;
  nodeLabel?: string | null;
  fallbackEnvHost?: boolean;
  env?: NodeJS.ProcessEnv;
}): SeparatedSoloHostIdentity {
  const conflicts: string[] = [];

  let cleanPiUid = cleanString(input.piUid);
  if (cleanPiUid) {
    if (isUnassignedOrPlaceholder(cleanPiUid) || isStellarSecretSeed(cleanPiUid)) {
      conflicts.push(`Rejected invalid/unassigned piUid "${cleanPiUid}".`);
      cleanPiUid = null;
    } else if (looksLikeHostNodeIdentifier(cleanPiUid)) {
      conflicts.push(
        `Rejected host/node identifier "${cleanPiUid}" supplied in piUid field.`
      );
      cleanPiUid = null;
    }
  }

  let explicitUserId = cleanString(input.userId);
  if (explicitUserId) {
    if (looksLikeHostNodeIdentifier(explicitUserId)) {
      conflicts.push(
        `Rejected host/node identifier "${explicitUserId}" supplied in userId field.`
      );
      explicitUserId = null;
    } else if (!isValidSoloHostUserId(explicitUserId)) {
      conflicts.push(
        `Rejected malformed userId "${explicitUserId}" (expected BZR-USR-*).`
      );
      explicitUserId = null;
    } else {
      explicitUserId = explicitUserId.toUpperCase();
    }
  }

  const rawOperatorLabel = cleanString(input.operatorLabel);
  const safeOperatorLabel =
    rawOperatorLabel &&
    !isUnassignedOrPlaceholder(rawOperatorLabel) &&
    !isStellarSecretSeed(rawOperatorLabel) &&
    !looksLikeHostNodeIdentifier(rawOperatorLabel)
      ? rawOperatorLabel
      : null;

  const derivedUserId = deriveSoloHostUserId({
    explicitUserId,
    piUid: cleanPiUid,
    walletPublicKey: input.walletPublicKey,
  });

  if (explicitUserId && cleanPiUid) {
    const expectedFromPiUid = deriveSoloHostUserIdFromSeed("pi_uid", cleanPiUid);
    if (expectedFromPiUid && explicitUserId !== expectedFromPiUid) {
      conflicts.push(
        `Supplied userId "${explicitUserId}" does not match canonical userId "${expectedFromPiUid}" derived from piUid.`
      );
    }
  }

  const rawHostCandidate =
    cleanString(input.soloHostId) || cleanString(input.nodeId);
  let safeHostId: string | null = null;

  if (rawHostCandidate) {
    if (rawHostCandidate.toUpperCase().startsWith(SOLOHOST_USER_ID_PREFIX)) {
      conflicts.push(
        `Rejected userId "${rawHostCandidate}" supplied in soloHostId/nodeId field.`
      );
    } else if (isLegacySyntheticUserNodeId(rawHostCandidate, cleanPiUid)) {
      conflicts.push(
        `Ignored legacy synthetic nodeId "${rawHostCandidate}" derived from user UID.`
      );
    } else if (cleanPiUid && rawHostCandidate === cleanPiUid) {
      conflicts.push(
        `Rejected piUid "${rawHostCandidate}" supplied as soloHostId/nodeId.`
      );
    } else if (isValidSoloHostNodeId(rawHostCandidate)) {
      safeHostId = rawHostCandidate;
    } else {
      conflicts.push(
        `Rejected invalid or unassigned soloHostId/nodeId "${rawHostCandidate}".`
      );
    }
  }

  const envHost = input.fallbackEnvHost
    ? resolveHostNodeIdentityFromEnv({ env: input.env })
    : null;

  if (!safeHostId && envHost) {
    const envCandidate = envHost.rawSoloHostId || envHost.rawNodeId;
    if (envCandidate && isValidSoloHostNodeId(envCandidate)) {
      safeHostId = envCandidate;
    }
  }

  const rawNodeLabel =
    cleanString(input.nodeLabel) ||
    (envHost ? envHost.rawNodeLabel : null) ||
    null;
  const safeNodeLabel =
    rawNodeLabel &&
    !isUnassignedOrPlaceholder(rawNodeLabel) &&
    !rawNodeLabel.toUpperCase().startsWith(SOLOHOST_USER_ID_PREFIX)
      ? rawNodeLabel
      : null;

  return {
    userId: derivedUserId,
    pioneerUid: cleanPiUid,
    operatorLabel: safeOperatorLabel,
    soloHostId: safeHostId,
    nodeId: safeHostId,
    nodeLabel: safeNodeLabel,
    conflicts,
  };
}

/**
 * Validates SoloHost host/node identity and optional user/operator identity,
 * rejecting empty or UNASSIGNED-* node IDs when SoloHost is active and flagging
 * bidirectional cross-host mismatches (e.g., Nitro-5 identifiers on an X570 host or vice versa).
 */
export function validateSoloHostIdentity(params: {
  rawSoloHostId?: string | null;
  rawNodeId?: string | null;
  rawNodeLabel?: string | null;
  rawUserId?: string | null;
  rawOperator?: string | null;
  isSoloHost?: boolean;
  expectedNodeId?: string | null;
  hostName?: string | null;
  runtimeLabel?: string | null;
}): SoloHostIdentityValidation {
  const errors: string[] = [];
  const warnings: string[] = [];

  const rawSoloHostId = cleanString(params.rawSoloHostId);
  const rawNodeId = cleanString(params.rawNodeId);
  const effectiveNodeId = rawSoloHostId || rawNodeId;
  const nodeLabel = cleanString(params.rawNodeLabel);
  const expected = cleanString(params.expectedNodeId);
  const hostName = cleanString(params.hostName);
  const runtimeLabel = cleanString(params.runtimeLabel);
  const rawUserId = cleanString(params.rawUserId);
  const rawOperator = cleanString(params.rawOperator);

  if (rawSoloHostId && rawNodeId && rawSoloHostId !== rawNodeId) {
    warnings.push(
      `SOLOHOST_ID ("${rawSoloHostId}") differs from NODE_ID ("${rawNodeId}"); using "${effectiveNodeId}" as canonical soloHostId.`
    );
  }

  // 1. Validate SoloHost Node ID
  if (params.isSoloHost && !effectiveNodeId) {
    errors.push("SOLOHOST is active but NODE_ID / SOLOHOST_ID is missing.");
  }

  let validatedNodeId: string | null = null;
  if (effectiveNodeId) {
    if (isUnassignedOrPlaceholder(effectiveNodeId)) {
      errors.push(`NODE_ID "${effectiveNodeId}" is unassigned.`);
    } else if (
      effectiveNodeId.toUpperCase().startsWith(SOLOHOST_USER_ID_PREFIX)
    ) {
      errors.push(
        `NODE_ID "${effectiveNodeId}" is a canonical user ID (BZR-USR-*), not a SoloHost node ID.`
      );
    } else if (isStellarSecretSeed(effectiveNodeId)) {
      errors.push("NODE_ID must never contain a secret seed.");
    } else if (!isValidSoloHostNodeId(effectiveNodeId)) {
      errors.push(
        `NODE_ID "${effectiveNodeId}" contains invalid characters or length.`
      );
    } else {
      validatedNodeId = effectiveNodeId;
    }
  }

  if (params.isSoloHost && nodeLabel && isUnassignedOrPlaceholder(nodeLabel)) {
    errors.push(`NODE_LABEL "${nodeLabel}" is unassigned.`);
  }

  if (expected && effectiveNodeId && effectiveNodeId !== expected) {
    errors.push(
      `NODE_ID mismatch: got "${effectiveNodeId}", expected "${expected}".`
    );
  }

  // 2. Validate optional canonical User ID (BZR-USR-...)
  let validatedUserId: string | null = null;
  if (rawUserId) {
    const userCheck = validateSoloHostUserId(rawUserId, { required: false });
    if (userCheck.valid) {
      validatedUserId = userCheck.userId;
    } else {
      errors.push(...userCheck.errors);
    }
    warnings.push(...userCheck.warnings);
  }

  // 3. Bidirectional cross-host mismatch detection (X570 <-> Nitro-5)
  let crossHostMismatch = false;
  const hostAnchor =
    detectHostProfile(expected) ||
    detectHostProfile(hostName) ||
    detectHostProfile(runtimeLabel) ||
    detectHostProfile(validatedNodeId);

  const inspectedFields: Array<{ name: string; value: string | null }> = [
    { name: "NODE_ID", value: effectiveNodeId },
    { name: "NODE_LABEL", value: nodeLabel },
    { name: "RUNTIME_LABEL", value: runtimeLabel },
    { name: "HOSTNAME", value: hostName },
  ];

  if (hostAnchor) {
    const expectedFamilyName = hostFamilyDisplayName(hostAnchor);
    for (const field of inspectedFields) {
      const detected = detectHostProfile(field.value);
      if (detected && detected !== hostAnchor) {
        crossHostMismatch = true;
        warnings.push(
          `Cross-host mismatch: ${field.name} "${field.value}" references ${hostFamilyDisplayName(
            detected
          )} on a ${expectedFamilyName} host.`
        );
      }
    }
  }

  const operator =
    rawOperator && !isUnassignedOrPlaceholder(rawOperator)
      ? rawOperator
      : validatedUserId || "UNASSIGNED";
  const operatorResolved = operator !== "UNASSIGNED";

  if (params.isSoloHost && !operatorResolved) {
    warnings.push(
      "SOLOHOST is active without a configured operator/user identity (operator resolved to UNASSIGNED)."
    );
  }

  const valid = errors.length === 0;
  return {
    valid,
    identityValid: valid,
    soloHostId: validatedNodeId,
    nodeId: validatedNodeId,
    nodeLabel,
    userId: validatedUserId,
    operator,
    operatorResolved,
    crossHostMismatch,
    errors,
    warnings,
    identityErrors: errors,
    identityWarnings: warnings,
  };
}

/**
 * Convenience helper for server routes (/api/health, /api/runtime-config, auth routes):
 * resolves host node identity + operator identity from env and optional bound Pioneer
 * and returns a non-secret validation summary.
 */
export function resolveAndValidateSoloHostRuntimeIdentity(opts?: {
  hostName?: string | null;
  env?: NodeJS.ProcessEnv;
  boundPioneer?: BoundOperatorContext | null;
}): SoloHostIdentityValidation & {
  isSoloHost: boolean;
  operatorSource: ResolvedOperatorIdentity["source"];
} {
  const env = opts?.env ?? process.env;
  const hostEnv = resolveHostNodeIdentityFromEnv({
    hostName: opts?.hostName,
    env,
  });
  const opIdentity = resolveOperatorIdentity({
    env,
    boundPioneer: opts?.boundPioneer,
  });

  // Also flag explicit malformed SOLOHOST_USER_ID in env if set
  const rawExplicitUserId = cleanString(env.SOLOHOST_USER_ID);
  const validation = validateSoloHostIdentity({
    rawSoloHostId: hostEnv.rawSoloHostId,
    rawNodeId: hostEnv.rawNodeId,
    rawNodeLabel: hostEnv.rawNodeLabel,
    rawUserId: rawExplicitUserId || opIdentity.userId,
    rawOperator: opIdentity.operatorResolved ? opIdentity.operator : null,
    isSoloHost: hostEnv.isSoloHost,
    expectedNodeId: hostEnv.expectedNodeId,
    hostName: hostEnv.hostName,
    runtimeLabel: hostEnv.runtimeLabel,
  });

  return {
    ...validation,
    isSoloHost: hostEnv.isSoloHost,
    operatorSource: opIdentity.source,
  };
}
