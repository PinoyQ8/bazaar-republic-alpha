// Location: lib/solohost-epoch-payout.ts
import { prisma } from "@/lib/prisma";
import {
  evaluateCentralBindingPaymentEligibility,
  isStellarSecretSeed,
  isUnassignedOrPlaceholder,
  isValidSoloHostUserId,
  looksLikeHostNodeIdentifier,
  type CentralNodeRegistryBinding,
} from "@/lib/solohost-identity";
import { checkCentralOperatorSanction } from "@/lib/solohost-registry";

/**
 * Exact integer peg & stroop invariants:
 * - 1.0000000 Pi    = 10,000,000n stroops (10^7)
 * - 1.0000000 mBZR  = 10,000n Pi stroops (10^4) = 10,000,000n mBZR subunits (10^7)
 * - Fixed Utility Peg: 1 Pi = 1,000 mBZR (1 Pi stroop = 1,000 mBZR subunits)
 */
export const EPOCH_STROOPS_PER_PI = 10_000_000n;
export const EPOCH_PI_STROOPS_PER_MBZR = 10_000n;
export const EPOCH_MBZR_PER_PI = 1_000n;
export const EPOCH_SUBUNITS_PER_MBZR = 10_000_000n;
export const EPOCH_BPS_DENOMINATOR = 10_000n;

const SAFE_ID_PATTERN = /^[A-Za-z0-9._:-]{2,64}$/;

let indexesEnsured = false;

export interface EpochPayoutPoolAmounts {
  poolPiStroops: bigint;
  poolMbzrSubunits: bigint;
  poolPiFormatted: string;
  poolMbzrFormatted: string;
}

export interface EpochPayoutRequest {
  epochId: string;
  batchId?: string;
  dryRun?: boolean;
  isSandbox?: boolean;
  /** Exact integer Pi stroops (10^7 stroops = 1 Pi) */
  poolPiStroops?: string | number | bigint;
  /** Decimal Pi amount (e.g. "1.5" -> 15,000,000 stroops = 1,500 mBZR) */
  poolPi?: string | number;
  /** Decimal mBZR amount (e.g. "100" -> 1,000,000 Pi stroops = 0.1 Pi) */
  poolMbzr?: string | number;
  /** Exact integer mBZR subunits (10^7 subunits = 1 mBZR = 10^4 Pi stroops) */
  poolMbzrSubunits?: string | number | bigint;
  /** Optional allowlist of canonical BZR-USR-* operator userIds to evaluate */
  recipientUserIds?: string[];
  notes?: string;
  initiatedBy?: string | null;
  now?: Date;
  /** Optional Prisma-compatible client override for testing */
  dbClient?: any;
}

export interface SanitizedEpochLedgerEntry {
  idempotencyKey: string;
  epochId: string;
  batchId: string;
  userId: string;
  operatorLabel: string | null;
  primaryNodeId: string | null;
  nodeIds: string[];
  nodeCount: number;
  effectiveWeightBps: string;
  shareBps: number;
  uptimeShieldAvg: number;
  amountPiStroops: string;
  amountMbzrSubunits: string;
  amountPiFormatted: string;
  amountMbzrFormatted: string;
  status: "CREDITED" | "ALREADY_SETTLED" | "PREVIEW";
  isSandbox: boolean;
  creditedAt: string | null;
}

export interface SanitizedIneligibleOperator {
  userId: string | null;
  operatorLabel: string | null;
  isSandbox: boolean | null;
  paymentEligible: false;
  reason: string;
}

export interface SanitizedEpochBatch {
  epochId: string;
  batchId: string;
  isSandbox: boolean;
  status: string;
  poolPiStroops: string;
  poolMbzrSubunits: string;
  poolPiFormatted: string;
  poolMbzrFormatted: string;
  totalDistributedPiStroops: string;
  totalDistributedMbzrSubunits: string;
  totalDistributedPiFormatted: string;
  totalDistributedMbzrFormatted: string;
  remainderPiStroops: string;
  remainderMbzrSubunits: string;
  remainderPiFormatted: string;
  remainderMbzrFormatted: string;
  eligibleCount: number;
  creditedCount: number;
  alreadySettledCount: number;
  ineligibleCount: number;
  notes: string | null;
  initiatedBy: string | null;
  committedAt: string | null;
}

export type EpochPayoutResult =
  | {
      ok: true;
      dryRun: boolean;
      committed: boolean;
      idempotentReplay: boolean;
      alreadySettled: boolean;
      auditLogged: boolean;
      epochId: string;
      batchId: string;
      isSandbox: boolean;
      batch: SanitizedEpochBatch;
      credited: SanitizedEpochLedgerEntry[];
      alreadySettledEntries: SanitizedEpochLedgerEntry[];
      ineligible: SanitizedIneligibleOperator[];
    }
  | {
      ok: false;
      status: 400 | 409 | 500;
      error: string;
      message: string;
    };

export interface ListEpochPayoutsInput {
  epochId?: string | null;
  userId?: string | null;
  batchId?: string | null;
  isSandbox?: boolean | null;
  limit?: number;
  dbClient?: any;
}

export interface ListEpochPayoutsResult {
  ok: true;
  filters: {
    epochId: string | null;
    userId: string | null;
    batchId: string | null;
    isSandbox: boolean | null;
    limit: number;
  };
  totals: {
    totalBatches: number;
    totalEntries: number;
    totalDistributedPiStroops: string;
    totalDistributedMbzrSubunits: string;
    totalDistributedPiFormatted: string;
    totalDistributedMbzrFormatted: string;
  };
  batches: SanitizedEpochBatch[];
  entries: SanitizedEpochLedgerEntry[];
}

interface EligibleOperatorAllocation {
  operatorId: string | null;
  userId: string;
  operatorLabel: string | null;
  primaryNodeId: string | null;
  nodeIds: string[];
  nodeCount: number;
  effectiveWeightBps: bigint;
  uptimeShieldAvg: number;
  shareBps: number;
  amountPiStroops: bigint;
  amountMbzrSubunits: bigint;
  amountPiFormatted: string;
  amountMbzrFormatted: string;
}

function normalizeUpper(raw?: string | null): string {
  return typeof raw === "string" ? raw.trim().toUpperCase() : "";
}

function sanitizePublicString(raw?: string | null): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (isStellarSecretSeed(trimmed)) return null;
  return trimmed;
}

function isDuplicateKeyError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const rec = err as { code?: unknown; cause?: { code?: unknown } };
  return (
    rec.code === "P2002" ||
    rec.code === 11000 ||
    rec.cause?.code === "P2002" ||
    rec.cause?.code === 11000
  );
}

/**
 * Parses a decimal string/number into exact 7-decimal BigInt units without IEEE-754 float math.
 */
export function parseDecimalToExact7Units(value: string | number | bigint): bigint {
  if (typeof value === "bigint") return value;
  const raw =
    typeof value === "number"
      ? Number.isFinite(value)
        ? value.toFixed(7)
        : ""
      : String(value).trim();
  if (!raw || !/^\d+(\.\d+)?$/.test(raw)) {
    throw new Error(`Invalid non-negative decimal amount: "${value}"`);
  }
  const [whole, frac = ""] = raw.split(".");
  const paddedFrac = (frac + "0000000").slice(0, 7);
  return BigInt(`${whole}${paddedFrac}`);
}

/**
 * Formats exact 7-decimal BigInt units (Pi stroops or mBZR subunits) into fixed 7-decimal text.
 */
export function formatExact7Units(units: bigint): string {
  const negative = units < 0n;
  const abs = negative ? -units : units;
  const whole = abs / EPOCH_STROOPS_PER_PI;
  const frac = (abs % EPOCH_STROOPS_PER_PI).toString().padStart(7, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${frac}`;
}

function parseStrictIntegerBigInt(raw: string | number | bigint, label: string): bigint {
  if (typeof raw === "bigint") {
    if (raw <= 0n) throw new Error(`${label} must be > 0.`);
    return raw;
  }
  if (typeof raw === "number") {
    if (!Number.isSafeInteger(raw) || raw <= 0) {
      throw new Error(`${label} must be a positive safe integer.`);
    }
    return BigInt(raw);
  }
  const trimmed = String(raw).trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`${label} must be an unsigned integer string.`);
  }
  const parsed = BigInt(trimmed);
  if (parsed <= 0n) throw new Error(`${label} must be > 0.`);
  return parsed;
}

/**
 * Converts caller-provided pool amount into canonical integer Pi stroops and mBZR subunits
 * preserving exact 1 Pi = 1,000 mBZR (10^7 stroops/Pi, 10^4 stroops/mBZR) parity.
 */
export function resolveEpochPoolAmounts(input: {
  poolPiStroops?: string | number | bigint;
  poolPi?: string | number;
  poolMbzr?: string | number;
  poolMbzrSubunits?: string | number | bigint;
}): EpochPayoutPoolAmounts {
  let poolPiStroops: bigint | null = null;

  if (
    input.poolPiStroops !== undefined &&
    input.poolPiStroops !== null &&
    String(input.poolPiStroops).trim() !== ""
  ) {
    poolPiStroops = parseStrictIntegerBigInt(input.poolPiStroops, "poolPiStroops");
  } else if (
    input.poolPi !== undefined &&
    input.poolPi !== null &&
    String(input.poolPi).trim() !== ""
  ) {
    poolPiStroops = parseDecimalToExact7Units(input.poolPi);
  } else if (
    input.poolMbzr !== undefined &&
    input.poolMbzr !== null &&
    String(input.poolMbzr).trim() !== ""
  ) {
    const rawSubunits = parseDecimalToExact7Units(input.poolMbzr);
    // 1 mBZR = 10^7 subunits = 10^4 Pi stroops -> Pi stroops = subunits / 1,000
    poolPiStroops = rawSubunits / EPOCH_MBZR_PER_PI;
  } else if (
    input.poolMbzrSubunits !== undefined &&
    input.poolMbzrSubunits !== null &&
    String(input.poolMbzrSubunits).trim() !== ""
  ) {
    const rawSubunits = parseStrictIntegerBigInt(
      input.poolMbzrSubunits,
      "poolMbzrSubunits"
    );
    poolPiStroops = rawSubunits / EPOCH_MBZR_PER_PI;
  }

  if (poolPiStroops === null || poolPiStroops <= 0n) {
    throw new Error(
      "A positive epoch pool amount is required (poolPiStroops, poolPi, poolMbzr, or poolMbzrSubunits)."
    );
  }

  const poolMbzrSubunits = poolPiStroops * EPOCH_MBZR_PER_PI;
  return {
    poolPiStroops,
    poolMbzrSubunits,
    poolPiFormatted: formatExact7Units(poolPiStroops),
    poolMbzrFormatted: formatExact7Units(poolMbzrSubunits),
  };
}

function buildCentralBindingForNode(
  node: any,
  operator: any
): CentralNodeRegistryBinding | null {
  if (!node || typeof node.nodeId !== "string" || !node.nodeId.trim()) {
    return null;
  }
  return {
    nodeId: node.nodeId,
    soloHostId: node.soloHostId ?? node.nodeId,
    nodeLabel: node.nodeLabel ?? null,
    nodeTier: node.nodeTier ?? "SOLOHOST",
    nodeStatus: node.status ?? null,
    bindingStatus: node.bindingStatus ?? "UNBOUND",
    bindingVerified: Boolean(node.bindingVerified),
    nodeFrozen: Boolean(node.isFrozen),
    nodeUnderRemoteRescue: Boolean(node.isUnderRemoteRescue),
    nodeQuarantineStatus: node.quarantineStatus ?? "NONE",
    runtime: node.runtime ?? null,
    lastHeartbeat: node.lastHeartbeat ?? null,
    lastActivityTimestamp: node.lastActivityTimestamp ?? null,
    uptimeShield:
      typeof node.uptimeShield === "number" ? node.uptimeShield : null,
    trustScore: typeof node.trustScore === "number" ? node.trustScore : null,
    activePeers: typeof node.activePeers === "number" ? node.activePeers : null,
    operator: {
      userId: operator.userId ?? null,
      piUid: operator.piUid ?? null,
      username: operator.username ?? null,
      walletAddress: operator.walletAddress ?? null,
      standing: operator.standing ?? null,
      isVerified: Boolean(operator.isVerified),
      isFrozen: Boolean(operator.isFrozen),
      isUnderRemoteRescue: Boolean(operator.isUnderRemoteRescue),
      quarantineStatus: operator.quarantineStatus ?? "NONE",
      payoutEligible: Boolean(operator.payoutEligible),
      payoutEligibilityReason: operator.payoutEligibilityReason ?? null,
    },
  };
}

function sanitizeLedgerEntryRecord(
  entry: any,
  overrideStatus?: "CREDITED" | "ALREADY_SETTLED" | "PREVIEW"
): SanitizedEpochLedgerEntry {
  const piStroops = BigInt(String(entry.amountPiStroops ?? "0"));
  const mbzrSubunits = BigInt(
    String(entry.amountMbzrSubunits ?? (piStroops * EPOCH_MBZR_PER_PI).toString())
  );
  const creditedDate = entry.creditedAt ? new Date(entry.creditedAt) : null;

  return {
    idempotencyKey: String(
      entry.idempotencyKey ?? `${entry.epochId}::${entry.userId}`
    ),
    epochId: String(entry.epochId),
    batchId: String(entry.batchId),
    userId: String(entry.userId),
    operatorLabel: sanitizePublicString(entry.operatorLabel),
    primaryNodeId: sanitizePublicString(entry.primaryNodeId),
    nodeIds: Array.isArray(entry.nodeIds)
      ? entry.nodeIds
          .map((id: unknown) => sanitizePublicString(String(id ?? "")))
          .filter((id: string | null): id is string => Boolean(id))
      : [],
    nodeCount: typeof entry.nodeCount === "number" ? entry.nodeCount : 0,
    effectiveWeightBps: String(entry.effectiveWeightBps ?? "0"),
    shareBps: typeof entry.shareBps === "number" ? entry.shareBps : 0,
    uptimeShieldAvg:
      typeof entry.uptimeShieldAvg === "number" &&
      Number.isFinite(entry.uptimeShieldAvg)
        ? entry.uptimeShieldAvg
        : 100.0,
    amountPiStroops: piStroops.toString(),
    amountMbzrSubunits: mbzrSubunits.toString(),
    amountPiFormatted:
      sanitizePublicString(entry.amountPiFormatted) ||
      formatExact7Units(piStroops),
    amountMbzrFormatted:
      sanitizePublicString(entry.amountMbzrFormatted) ||
      formatExact7Units(mbzrSubunits),
    status:
      overrideStatus ??
      (entry.status === "ALREADY_SETTLED" ? "ALREADY_SETTLED" : "CREDITED"),
    isSandbox: Boolean(entry.isSandbox),
    creditedAt:
      creditedDate && !Number.isNaN(creditedDate.getTime())
        ? creditedDate.toISOString()
        : null,
  };
}

function sanitizeBatchRecord(batch: any): SanitizedEpochBatch {
  const poolPi = BigInt(String(batch.poolPiStroops ?? "0"));
  const poolMbzr = BigInt(
    String(batch.poolMbzrSubunits ?? (poolPi * EPOCH_MBZR_PER_PI).toString())
  );
  const distPi = BigInt(String(batch.totalDistributedPiStroops ?? "0"));
  const distMbzr = BigInt(
    String(
      batch.totalDistributedMbzrSubunits ??
        (distPi * EPOCH_MBZR_PER_PI).toString()
    )
  );
  const remPi = BigInt(String(batch.remainderPiStroops ?? "0"));
  const remMbzr = BigInt(
    String(batch.remainderMbzrSubunits ?? (remPi * EPOCH_MBZR_PER_PI).toString())
  );
  const committedDate = batch.committedAt ? new Date(batch.committedAt) : null;

  return {
    epochId: String(batch.epochId),
    batchId: String(batch.batchId),
    isSandbox: Boolean(batch.isSandbox),
    status: String(batch.status || "COMMITTED"),
    poolPiStroops: poolPi.toString(),
    poolMbzrSubunits: poolMbzr.toString(),
    poolPiFormatted: formatExact7Units(poolPi),
    poolMbzrFormatted: formatExact7Units(poolMbzr),
    totalDistributedPiStroops: distPi.toString(),
    totalDistributedMbzrSubunits: distMbzr.toString(),
    totalDistributedPiFormatted: formatExact7Units(distPi),
    totalDistributedMbzrFormatted: formatExact7Units(distMbzr),
    remainderPiStroops: remPi.toString(),
    remainderMbzrSubunits: remMbzr.toString(),
    remainderPiFormatted: formatExact7Units(remPi),
    remainderMbzrFormatted: formatExact7Units(remMbzr),
    eligibleCount: Number(batch.eligibleCount ?? 0),
    creditedCount: Number(batch.creditedCount ?? 0),
    alreadySettledCount: Number(batch.alreadySettledCount ?? 0),
    ineligibleCount: Number(batch.ineligibleCount ?? 0),
    notes: sanitizePublicString(batch.notes),
    initiatedBy: sanitizePublicString(batch.initiatedBy),
    committedAt:
      committedDate && !Number.isNaN(committedDate.getTime())
        ? committedDate.toISOString()
        : null,
  };
}

/**
 * Idempotently ensures MongoDB unique indexes on the two epoch payout collections
 * without touching any other collections in bzr-db.
 */
async function ensureEpochPayoutIndexes(db: any): Promise<void> {
  if (indexesEnsured || typeof db?.$runCommandRaw !== "function") return;
  try {
    await db.$runCommandRaw({
      createIndexes: "solo_host_epoch_payout_batches",
      indexes: [
        {
          key: { batchId: 1 },
          name: "uniq_solohost_epoch_batchId",
          unique: true,
        },
        {
          key: { epochId: 1, isSandbox: 1 },
          name: "idx_solohost_epoch_batch_realm",
        },
      ],
    });
    await db.$runCommandRaw({
      createIndexes: "solo_host_epoch_payout_ledger",
      indexes: [
        {
          key: { idempotencyKey: 1 },
          name: "uniq_solohost_epoch_ledger_idempotencyKey",
          unique: true,
        },
        {
          key: { epochId: 1, userId: 1 },
          name: "uniq_solohost_epoch_ledger_epoch_user",
          unique: true,
        },
        {
          key: { userId: 1, createdAt: -1 },
          name: "idx_solohost_epoch_ledger_user_created",
        },
      ],
    });
    indexesEnsured = true;
  } catch (err: unknown) {
    console.warn(
      "[EPOCH_PAYOUT_INDEX_WARNING]:",
      err instanceof Error ? err.message : String(err)
    );
  }
}

/**
 * Evaluates a single SoloHostOperator (with linked SoloHostNode[]) against all Sprint B payout gates:
 * - canonical BZR-USR-* userId (never UNASSIGNED or host ID)
 * - exact isSandbox isolation match
 * - isVerified === true
 * - standing === "ACTIVE", non-frozen, non-quarantined, non-remote-rescue
 * - payoutEligible === true
 * - at least one bound verified active SoloHostNode matching isSandbox passing evaluateCentralBindingPaymentEligibility
 */
export function evaluateOperatorForEpochPayout(
  operator: any,
  targetIsSandbox: boolean
):
  | {
      eligible: true;
      operatorId: string | null;
      userId: string;
      operatorLabel: string | null;
      primaryNodeId: string | null;
      nodeIds: string[];
      nodeCount: number;
      effectiveWeightBps: bigint;
      uptimeShieldAvg: number;
    }
  | {
      eligible: false;
      ineligible: SanitizedIneligibleOperator;
    } {
  const rawUserId = sanitizePublicString(operator?.userId);
  const safeLabel =
    sanitizePublicString(operator?.username) ||
    (rawUserId && isValidSoloHostUserId(rawUserId) ? rawUserId : null);
  const opSandbox =
    typeof operator?.isSandbox === "boolean" ? operator.isSandbox : null;

  const fail = (reason: string) => ({
    eligible: false as const,
    ineligible: {
      userId:
        rawUserId && isValidSoloHostUserId(rawUserId)
          ? rawUserId.toUpperCase()
          : null,
      operatorLabel: safeLabel,
      isSandbox: opSandbox,
      paymentEligible: false as const,
      reason,
    },
  });

  // 1. Canonical BZR-USR-* gate (never pay UNASSIGNED or non-BZR-USR-*)
  if (
    !rawUserId ||
    isUnassignedOrPlaceholder(rawUserId) ||
    looksLikeHostNodeIdentifier(rawUserId) ||
    !isValidSoloHostUserId(rawUserId)
  ) {
    return fail("INVALID_OR_UNASSIGNED_USER_ID");
  }
  const canonicalUserId = rawUserId.toUpperCase();

  // 2. Sandbox vs Live realm isolation gate
  if (Boolean(operator?.isSandbox) !== targetIsSandbox) {
    return fail("SANDBOX_ISOLATION_MISMATCH");
  }

  // 3. Operator verification gate
  if (operator?.isVerified !== true) {
    return fail("OPERATOR_NOT_VERIFIED");
  }

  // 4. Operator sanction / standing gates
  const sanction = checkCentralOperatorSanction(operator);
  if (sanction.blocked) {
    return fail(sanction.error);
  }
  if (normalizeUpper(operator?.standing) !== "ACTIVE") {
    return fail("OPERATOR_NOT_ACTIVE");
  }

  // 5. Explicit payoutEligible flag gate
  if (operator?.payoutEligible !== true) {
    return fail(
      sanitizePublicString(operator?.payoutEligibilityReason) ||
        "OPERATOR_PAYOUT_FLAG_DISABLED"
    );
  }

  // 6. Bound verified active SoloHostNode(s) in matching sandbox realm
  const rawNodes: any[] = Array.isArray(operator?.nodes) ? operator.nodes : [];
  const realmNodes = rawNodes.filter(
    (node) => Boolean(node?.isSandbox) === targetIsSandbox
  );

  if (realmNodes.length === 0) {
    return fail(
      rawNodes.length > 0
        ? "NO_NODES_IN_TARGET_SANDBOX_REALM"
        : "NO_BOUND_SOLOHOST_NODES"
    );
  }

  const eligibleNodes: Array<{
    nodeId: string;
    isPrimary: boolean;
    uptimeShield: number;
    weightBps: bigint;
  }> = [];
  let firstNodeRejectReason: string | null = null;

  for (const node of realmNodes) {
    const binding = buildCentralBindingForNode(node, operator);
    const check = evaluateCentralBindingPaymentEligibility(binding);
    if (!check.paymentEligible || !binding) {
      if (!firstNodeRejectReason && check.reason) {
        firstNodeRejectReason = check.reason;
      }
      continue;
    }

    const rawUptime =
      typeof node.uptimeShield === "number" && Number.isFinite(node.uptimeShield)
        ? node.uptimeShield
        : 100.0;
    const clampedUptime = Math.max(1.0, Math.min(100.0, rawUptime));
    const weightBps = BigInt(Math.round(clampedUptime * 100));

    eligibleNodes.push({
      nodeId: binding.nodeId,
      isPrimary: Boolean(node.isPrimaryNode),
      uptimeShield: clampedUptime,
      weightBps,
    });
  }

  if (eligibleNodes.length === 0) {
    return fail(firstNodeRejectReason || "NO_ELIGIBLE_VERIFIED_NODE");
  }

  eligibleNodes.sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    return a.nodeId.localeCompare(b.nodeId);
  });

  const effectiveWeightBps = eligibleNodes.reduce(
    (acc, n) => acc + n.weightBps,
    0n
  );
  const uptimeShieldAvg =
    Math.round(
      (eligibleNodes.reduce((acc, n) => acc + n.uptimeShield, 0) /
        eligibleNodes.length) *
        100
    ) / 100;

  return {
    eligible: true,
    operatorId: typeof operator.id === "string" ? operator.id : null,
    userId: canonicalUserId,
    operatorLabel: safeLabel,
    primaryNodeId: eligibleNodes[0]?.nodeId ?? null,
    nodeIds: eligibleNodes.map((n) => n.nodeId),
    nodeCount: eligibleNodes.length,
    effectiveWeightBps,
    uptimeShieldAvg,
  };
}

/**
 * Centralized BZR-USR-* Epoch Payout & Batch Ledger Engine.
 * Supports dryRun preview, strict eligibility & sandbox isolation gating,
 * exact integer stroop/mBZR math, (epochId, userId) & batchId idempotency,
 * atomic batch/ledger commitment, and sanitized AuditLog recording.
 */
export async function runCentralSoloHostEpochPayout(
  input: EpochPayoutRequest
): Promise<EpochPayoutResult> {
  const epochId = sanitizePublicString(input.epochId);
  if (!epochId || !SAFE_ID_PATTERN.test(epochId)) {
    return {
      ok: false,
      status: 400,
      error: "INVALID_EPOCH_ID",
      message:
        "epochId is required and must match /^[A-Za-z0-9._:-]{2,64}$/ (e.g. EPOCH-2026-W50).",
    };
  }

  const targetIsSandbox =
    typeof input.isSandbox === "boolean"
      ? input.isSandbox
      : process.env.PI_SANDBOX !== "false";

  const rawBatchId = sanitizePublicString(input.batchId);
  const batchId =
    rawBatchId || `BATCH-${epochId}-${targetIsSandbox ? "SANDBOX" : "LIVE"}`;
  if (!SAFE_ID_PATTERN.test(batchId)) {
    return {
      ok: false,
      status: 400,
      error: "INVALID_BATCH_ID",
      message: "batchId must match /^[A-Za-z0-9._:-]{2,64}$/.",
    };
  }

  let pool: EpochPayoutPoolAmounts;
  try {
    pool = resolveEpochPoolAmounts(input);
  } catch (err: unknown) {
    return {
      ok: false,
      status: 400,
      error: "INVALID_POOL_AMOUNT",
      message:
        err instanceof Error ? err.message : "Invalid epoch payout pool amount.",
    };
  }

  const dryRun = Boolean(input.dryRun);
  const now = input.now ?? new Date();
  const safeNotes = sanitizePublicString(input.notes);
  const safeInitiatedBy = sanitizePublicString(input.initiatedBy);
  const db = input.dbClient ?? (prisma as any);

  if (
    !db?.soloHostOperator?.findMany ||
    !db?.soloHostEpochPayoutBatch ||
    !db?.soloHostEpochPayoutLedger
  ) {
    return {
      ok: false,
      status: 500,
      error: "EPOCH_PAYOUT_MODELS_UNAVAILABLE",
      message:
        "SoloHostOperator / SoloHostEpochPayoutBatch / SoloHostEpochPayoutLedger models unavailable.",
    };
  }

  try {
    // 1. Check batchId idempotency before evaluating writes
    const existingBatch = await db.soloHostEpochPayoutBatch.findUnique({
      where: { batchId },
      include: { entries: true },
    });

    if (existingBatch) {
      if (
        existingBatch.epochId !== epochId ||
        Boolean(existingBatch.isSandbox) !== targetIsSandbox
      ) {
        return {
          ok: false,
          status: 409,
          error: "BATCH_ID_CONFLICT",
          message: `batchId "${batchId}" is already bound to epochId="${existingBatch.epochId}" (isSandbox=${Boolean(existingBatch.isSandbox)}).`,
        };
      }
      if (!dryRun) {
        const settledEntries: SanitizedEpochLedgerEntry[] = (
          Array.isArray(existingBatch.entries) ? existingBatch.entries : []
        ).map((e: any) => sanitizeLedgerEntryRecord(e, "ALREADY_SETTLED"));

        return {
          ok: true,
          dryRun: false,
          committed: false,
          idempotentReplay: true,
          alreadySettled: true,
          auditLogged: false,
          epochId,
          batchId,
          isSandbox: targetIsSandbox,
          batch: sanitizeBatchRecord(existingBatch),
          credited: [],
          alreadySettledEntries: settledEntries,
          ineligible: [],
        };
      }
    }

    // 2. Load operators with linked SoloHostNode records
    const operators: any[] = await db.soloHostOperator.findMany({
      include: { nodes: true },
      orderBy: { userId: "asc" },
    });

    const ineligible: SanitizedIneligibleOperator[] = [];
    let candidateOperators = operators;

    // Optional caller-supplied allowlist of recipientUserIds
    if (Array.isArray(input.recipientUserIds) && input.recipientUserIds.length > 0) {
      const requestedValidIds = new Set<string>();
      for (const rawId of input.recipientUserIds) {
        const cleaned = sanitizePublicString(rawId);
        if (
          !cleaned ||
          isUnassignedOrPlaceholder(cleaned) ||
          looksLikeHostNodeIdentifier(cleaned) ||
          !isValidSoloHostUserId(cleaned)
        ) {
          ineligible.push({
            userId: null,
            operatorLabel: cleaned,
            isSandbox: null,
            paymentEligible: false,
            reason: "INVALID_OR_UNASSIGNED_USER_ID",
          });
          continue;
        }
        requestedValidIds.add(cleaned.toUpperCase());
      }

      const byUserId = new Map<string, any>();
      for (const op of operators) {
        if (typeof op?.userId === "string" && op.userId.trim()) {
          byUserId.set(op.userId.trim().toUpperCase(), op);
        }
      }

      candidateOperators = [];
      for (const reqUid of Array.from(requestedValidIds).sort()) {
        const found = byUserId.get(reqUid);
        if (!found) {
          ineligible.push({
            userId: reqUid,
            operatorLabel: null,
            isSandbox: null,
            paymentEligible: false,
            reason: "OPERATOR_NOT_FOUND",
          });
        } else {
          candidateOperators.push(found);
        }
      }
    }

    // 3. Strictly gate every candidate operator
    const eligibleBases: Array<
      Extract<ReturnType<typeof evaluateOperatorForEpochPayout>, { eligible: true }>
    > = [];

    for (const op of candidateOperators) {
      const evaluation = evaluateOperatorForEpochPayout(op, targetIsSandbox);
      if (evaluation.eligible) {
        eligibleBases.push(evaluation);
      } else {
        ineligible.push(evaluation.ineligible);
      }
    }

    // Deterministic canonical ordering by BZR-USR-* userId
    eligibleBases.sort((a, b) => a.userId.localeCompare(b.userId));

    // 4. Compute exact integer stroop/mBZR allocations across eligible operators
    const totalWeightBps = eligibleBases.reduce(
      (sum, op) => sum + op.effectiveWeightBps,
      0n
    );

    const allocations: EligibleOperatorAllocation[] = eligibleBases.map((op) => {
      const amountPiStroops =
        totalWeightBps > 0n
          ? (pool.poolPiStroops * op.effectiveWeightBps) / totalWeightBps
          : 0n;
      const amountMbzrSubunits = amountPiStroops * EPOCH_MBZR_PER_PI;
      const shareBps =
        totalWeightBps > 0n
          ? Number(
              (op.effectiveWeightBps * EPOCH_BPS_DENOMINATOR) / totalWeightBps
            )
          : 0;

      return {
        ...op,
        shareBps,
        amountPiStroops,
        amountMbzrSubunits,
        amountPiFormatted: formatExact7Units(amountPiStroops),
        amountMbzrFormatted: formatExact7Units(amountMbzrSubunits),
      };
    });

    // 5. Check (epochId, userId) idempotency in existing ledger
    const existingEpochEntries: any[] =
      await db.soloHostEpochPayoutLedger.findMany({
        where: { epochId },
      });
    const existingByUserId = new Map<string, any>();
    for (const row of existingEpochEntries) {
      if (typeof row?.userId === "string") {
        existingByUserId.set(row.userId.toUpperCase(), row);
      }
    }

    const toCredit: EligibleOperatorAllocation[] = [];
    const alreadySettledEntries: SanitizedEpochLedgerEntry[] = [];

    for (const alloc of allocations) {
      const prior = existingByUserId.get(alloc.userId);
      if (prior) {
        alreadySettledEntries.push(
          sanitizeLedgerEntryRecord(prior, "ALREADY_SETTLED")
        );
      } else if (alloc.amountPiStroops > 0n) {
        toCredit.push(alloc);
      }
    }

    const plannedDistributedPiStroops = toCredit.reduce(
      (sum, a) => sum + a.amountPiStroops,
      0n
    );
    const plannedDistributedMbzrSubunits =
      plannedDistributedPiStroops * EPOCH_MBZR_PER_PI;
    const totalEligibleAllocatedPiStroops = allocations.reduce(
      (sum, a) => sum + a.amountPiStroops,
      0n
    );
    const remainderPiStroops =
      allocations.length > 0
        ? pool.poolPiStroops - totalEligibleAllocatedPiStroops
        : pool.poolPiStroops;
    const remainderMbzrSubunits = remainderPiStroops * EPOCH_MBZR_PER_PI;

    // 6. Dry-run preview returns exact stroop breakdown without any DB mutations
    if (dryRun) {
      const previewEntries: SanitizedEpochLedgerEntry[] = toCredit.map((a) => ({
        idempotencyKey: `${epochId}::${a.userId}`,
        epochId,
        batchId,
        userId: a.userId,
        operatorLabel: a.operatorLabel,
        primaryNodeId: a.primaryNodeId,
        nodeIds: a.nodeIds,
        nodeCount: a.nodeCount,
        effectiveWeightBps: a.effectiveWeightBps.toString(),
        shareBps: a.shareBps,
        uptimeShieldAvg: a.uptimeShieldAvg,
        amountPiStroops: a.amountPiStroops.toString(),
        amountMbzrSubunits: a.amountMbzrSubunits.toString(),
        amountPiFormatted: a.amountPiFormatted,
        amountMbzrFormatted: a.amountMbzrFormatted,
        status: "PREVIEW",
        isSandbox: targetIsSandbox,
        creditedAt: null,
      }));

      const previewBatch: SanitizedEpochBatch = {
        epochId,
        batchId,
        isSandbox: targetIsSandbox,
        status: "PREVIEW",
        poolPiStroops: pool.poolPiStroops.toString(),
        poolMbzrSubunits: pool.poolMbzrSubunits.toString(),
        poolPiFormatted: pool.poolPiFormatted,
        poolMbzrFormatted: pool.poolMbzrFormatted,
        totalDistributedPiStroops: plannedDistributedPiStroops.toString(),
        totalDistributedMbzrSubunits: plannedDistributedMbzrSubunits.toString(),
        totalDistributedPiFormatted: formatExact7Units(
          plannedDistributedPiStroops
        ),
        totalDistributedMbzrFormatted: formatExact7Units(
          plannedDistributedMbzrSubunits
        ),
        remainderPiStroops: remainderPiStroops.toString(),
        remainderMbzrSubunits: remainderMbzrSubunits.toString(),
        remainderPiFormatted: formatExact7Units(remainderPiStroops),
        remainderMbzrFormatted: formatExact7Units(remainderMbzrSubunits),
        eligibleCount: allocations.length,
        creditedCount: previewEntries.length,
        alreadySettledCount: alreadySettledEntries.length,
        ineligibleCount: ineligible.length,
        notes: safeNotes,
        initiatedBy: safeInitiatedBy,
        committedAt: null,
      };

      return {
        ok: true,
        dryRun: true,
        committed: false,
        idempotentReplay: false,
        alreadySettled:
          previewEntries.length === 0 && alreadySettledEntries.length > 0,
        auditLogged: false,
        epochId,
        batchId,
        isSandbox: targetIsSandbox,
        batch: previewBatch,
        credited: previewEntries,
        alreadySettledEntries,
        ineligible,
      };
    }

    // 7. Commit mode: if nothing new to credit (all already settled or zero eligible), return idempotently without duplicate writes
    if (toCredit.length === 0) {
      const isReplay = alreadySettledEntries.length > 0;
      const settledPiSum = alreadySettledEntries.reduce(
        (sum, e) => sum + BigInt(e.amountPiStroops),
        0n
      );
      const settledMbzrSum = settledPiSum * EPOCH_MBZR_PER_PI;
      const batchSummary: SanitizedEpochBatch = {
        epochId,
        batchId,
        isSandbox: targetIsSandbox,
        status: isReplay ? "SETTLED" : "SKIPPED",
        poolPiStroops: pool.poolPiStroops.toString(),
        poolMbzrSubunits: pool.poolMbzrSubunits.toString(),
        poolPiFormatted: pool.poolPiFormatted,
        poolMbzrFormatted: pool.poolMbzrFormatted,
        totalDistributedPiStroops: isReplay ? settledPiSum.toString() : "0",
        totalDistributedMbzrSubunits: isReplay ? settledMbzrSum.toString() : "0",
        totalDistributedPiFormatted: formatExact7Units(
          isReplay ? settledPiSum : 0n
        ),
        totalDistributedMbzrFormatted: formatExact7Units(
          isReplay ? settledMbzrSum : 0n
        ),
        remainderPiStroops: remainderPiStroops.toString(),
        remainderMbzrSubunits: remainderMbzrSubunits.toString(),
        remainderPiFormatted: formatExact7Units(remainderPiStroops),
        remainderMbzrFormatted: formatExact7Units(remainderMbzrSubunits),
        eligibleCount: allocations.length,
        creditedCount: 0,
        alreadySettledCount: alreadySettledEntries.length,
        ineligibleCount: ineligible.length,
        notes: safeNotes,
        initiatedBy: safeInitiatedBy,
        committedAt: alreadySettledEntries[0]?.creditedAt ?? null,
      };

      return {
        ok: true,
        dryRun: false,
        committed: false,
        idempotentReplay: isReplay,
        alreadySettled: isReplay,
        auditLogged: false,
        epochId,
        batchId,
        isSandbox: targetIsSandbox,
        batch: batchSummary,
        credited: [],
        alreadySettledEntries,
        ineligible,
      };
    }

    // 8. Ensure unique indexes & commit batch + ledger entries + AuditLog atomically
    await ensureEpochPayoutIndexes(db);

    const commitWork = async (tx: any) => {
      const batchStatus =
        alreadySettledEntries.length > 0 ? "PARTIAL" : "COMMITTED";

      const createdBatch = await tx.soloHostEpochPayoutBatch.create({
        data: {
          epochId,
          batchId,
          isSandbox: targetIsSandbox,
          status: batchStatus,
          poolPiStroops: pool.poolPiStroops.toString(),
          poolMbzrSubunits: pool.poolMbzrSubunits.toString(),
          totalDistributedPiStroops: plannedDistributedPiStroops.toString(),
          totalDistributedMbzrSubunits:
            plannedDistributedMbzrSubunits.toString(),
          remainderPiStroops: remainderPiStroops.toString(),
          remainderMbzrSubunits: remainderMbzrSubunits.toString(),
          eligibleCount: allocations.length,
          creditedCount: toCredit.length,
          alreadySettledCount: alreadySettledEntries.length,
          ineligibleCount: ineligible.length,
          notes: safeNotes,
          initiatedBy: safeInitiatedBy,
          committedAt: now,
        },
      });

      const createdEntries: any[] = [];
      for (const alloc of toCredit) {
        const entry = await tx.soloHostEpochPayoutLedger.create({
          data: {
            idempotencyKey: `${epochId}::${alloc.userId}`,
            epochId,
            batchId,
            batchRefId: createdBatch.id,
            userId: alloc.userId,
            operatorId: alloc.operatorId,
            operatorLabel: alloc.operatorLabel,
            primaryNodeId: alloc.primaryNodeId,
            nodeIds: alloc.nodeIds,
            nodeCount: alloc.nodeCount,
            effectiveWeightBps: alloc.effectiveWeightBps.toString(),
            shareBps: alloc.shareBps,
            uptimeShieldAvg: alloc.uptimeShieldAvg,
            amountPiStroops: alloc.amountPiStroops.toString(),
            amountMbzrSubunits: alloc.amountMbzrSubunits.toString(),
            amountPiFormatted: alloc.amountPiFormatted,
            amountMbzrFormatted: alloc.amountMbzrFormatted,
            status: "CREDITED",
            isSandbox: targetIsSandbox,
            creditedAt: now,
          },
        });
        createdEntries.push(entry);
      }

      let auditLogged = false;
      if (tx?.auditLog?.create) {
        await tx.auditLog.create({
          data: {
            action: "SOLOHOST_EPOCH_PAYOUT_BATCH_COMMITTED",
            nodeId: toCredit[0]?.primaryNodeId || epochId,
            payload: JSON.stringify({
              epochId,
              batchId,
              isSandbox: targetIsSandbox,
              poolPiStroops: pool.poolPiStroops.toString(),
              poolMbzrSubunits: pool.poolMbzrSubunits.toString(),
              totalDistributedPiStroops: plannedDistributedPiStroops.toString(),
              totalDistributedMbzrSubunits:
                plannedDistributedMbzrSubunits.toString(),
              remainderPiStroops: remainderPiStroops.toString(),
              creditedCount: createdEntries.length,
              alreadySettledCount: alreadySettledEntries.length,
              ineligibleCount: ineligible.length,
              creditedUserIds: createdEntries.map((e) => e.userId),
              initiatedBy: safeInitiatedBy,
            }),
            timestamp: now,
          },
        });
        auditLogged = true;
      }

      return { createdBatch, createdEntries, auditLogged };
    };

    try {
      const committed =
        typeof db.$transaction === "function"
          ? await db.$transaction(async (tx: any) => commitWork(tx))
          : await commitWork(db);

      return {
        ok: true,
        dryRun: false,
        committed: true,
        idempotentReplay: false,
        alreadySettled: false,
        auditLogged: committed.auditLogged,
        epochId,
        batchId,
        isSandbox: targetIsSandbox,
        batch: sanitizeBatchRecord(committed.createdBatch),
        credited: committed.createdEntries.map((e: any) =>
          sanitizeLedgerEntryRecord(e, "CREDITED")
        ),
        alreadySettledEntries,
        ineligible,
      };
    } catch (txErr: unknown) {
      // Handle concurrent duplicate race gracefully via unique constraints
      if (isDuplicateKeyError(txErr)) {
        const settledNow: any[] = await db.soloHostEpochPayoutLedger.findMany({
          where: { epochId },
        });
        const racedBatch = await db.soloHostEpochPayoutBatch.findUnique({
          where: { batchId },
        });
        const mappedSettled = settledNow.map((e: any) =>
          sanitizeLedgerEntryRecord(e, "ALREADY_SETTLED")
        );
        return {
          ok: true,
          dryRun: false,
          committed: false,
          idempotentReplay: true,
          alreadySettled: true,
          auditLogged: false,
          epochId,
          batchId,
          isSandbox: targetIsSandbox,
          batch: racedBatch
            ? sanitizeBatchRecord(racedBatch)
            : sanitizeBatchRecord({
                epochId,
                batchId,
                isSandbox: targetIsSandbox,
                status: "SETTLED",
                poolPiStroops: pool.poolPiStroops.toString(),
                poolMbzrSubunits: pool.poolMbzrSubunits.toString(),
                totalDistributedPiStroops: mappedSettled
                  .reduce((s, e) => s + BigInt(e.amountPiStroops), 0n)
                  .toString(),
                eligibleCount: allocations.length,
                creditedCount: 0,
                alreadySettledCount: mappedSettled.length,
                ineligibleCount: ineligible.length,
              }),
          credited: [],
          alreadySettledEntries: mappedSettled,
          ineligible,
        };
      }
      throw txErr;
    }
  } catch (err: unknown) {
    const message =
      err instanceof Error
        ? err.message
        : "Internal fault executing central SoloHost epoch payout.";
    console.error("[SOLOHOST_EPOCH_PAYOUT_ERROR]:", message);
    return {
      ok: false,
      status: 500,
      error: "EPOCH_PAYOUT_ENGINE_FAULT",
      message,
    };
  }
}

/**
 * Lists recent epoch payout batches and ledger entries filtered by optional
 * epochId, userId (BZR-USR-*), batchId, and isSandbox, returning strictly sanitized non-secret fields.
 */
export async function listCentralSoloHostEpochPayouts(
  input: ListEpochPayoutsInput = {}
): Promise<ListEpochPayoutsResult> {
  const epochId = sanitizePublicString(input.epochId);
  const rawUserId = sanitizePublicString(input.userId);
  const userId =
    rawUserId && isValidSoloHostUserId(rawUserId)
      ? rawUserId.toUpperCase()
      : null;
  const batchId = sanitizePublicString(input.batchId);
  const isSandbox =
    typeof input.isSandbox === "boolean" ? input.isSandbox : null;
  const limit =
    typeof input.limit === "number" && Number.isFinite(input.limit)
      ? Math.max(1, Math.min(100, Math.floor(input.limit)))
      : 25;

  const db = input.dbClient ?? (prisma as any);

  const batchWhere: Record<string, unknown> = {};
  const entryWhere: Record<string, unknown> = {};

  if (epochId) {
    batchWhere.epochId = epochId;
    entryWhere.epochId = epochId;
  }
  if (batchId) {
    batchWhere.batchId = batchId;
    entryWhere.batchId = batchId;
  }
  if (isSandbox !== null) {
    batchWhere.isSandbox = isSandbox;
    entryWhere.isSandbox = isSandbox;
  }
  if (userId) {
    entryWhere.userId = userId;
    batchWhere.entries = { some: { userId } };
  }

  const [rawBatches, rawEntries] = await Promise.all([
    db?.soloHostEpochPayoutBatch?.findMany
      ? db.soloHostEpochPayoutBatch.findMany({
          where: batchWhere,
          orderBy: { committedAt: "desc" },
          take: limit,
        })
      : Promise.resolve([]),
    db?.soloHostEpochPayoutLedger?.findMany
      ? db.soloHostEpochPayoutLedger.findMany({
          where: entryWhere,
          orderBy: { creditedAt: "desc" },
          take: limit * 4,
        })
      : Promise.resolve([]),
  ]);

  const batches: SanitizedEpochBatch[] = rawBatches.map(sanitizeBatchRecord);
  const entries: SanitizedEpochLedgerEntry[] = rawEntries.map((e: any) =>
    sanitizeLedgerEntryRecord(e)
  );

  const totalDistributedPiStroops = entries.reduce(
    (sum, e) => sum + BigInt(e.amountPiStroops),
    0n
  );
  const totalDistributedMbzrSubunits =
    totalDistributedPiStroops * EPOCH_MBZR_PER_PI;

  return {
    ok: true,
    filters: {
      epochId,
      userId,
      batchId,
      isSandbox,
      limit,
    },
    totals: {
      totalBatches: batches.length,
      totalEntries: entries.length,
      totalDistributedPiStroops: totalDistributedPiStroops.toString(),
      totalDistributedMbzrSubunits: totalDistributedMbzrSubunits.toString(),
      totalDistributedPiFormatted: formatExact7Units(totalDistributedPiStroops),
      totalDistributedMbzrFormatted: formatExact7Units(
        totalDistributedMbzrSubunits
      ),
    },
    batches,
    entries,
  };
}
