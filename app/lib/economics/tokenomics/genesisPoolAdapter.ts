/**
 * Bazaar Republic — GENESIS_LP_1000_PI Pool & Swap Quota Adapter
 *
 * Bridges:
 * - GENESIS_LP_1000_PI pool config (1,000 Pi pool cap, 1 Pi = 1,000 mBZR peg)
 * - Active EpochRewardLedger fee totals
 * - Pioneer profile / quota metrics (tier, trustScore, proposalsVoted, eligibleProposals,
 *   uptimePercentage, epochUsedPiStroops, mintedPiTotal, mbzrBalance)
 * into the modular Dynamic Tokenomics Engine (AUTO / MANUAL) with strict 7-decimal BigInt
 * stroop/subunit arithmetic.
 *
 * Enforces:
 * - 1,000,000,000 mBZR maximum supply ceiling (10^16 subunits)
 * - CR >= 1.0 collateral backing floor
 * - 1,000 Pi GENESIS_LP_1000_PI pool cap (10^10 stroops)
 * - < 90% uptime suspension / >= 92% target shield rules (Whitepaper v2.1 §8.1)
 * - PI_TO_MBZR & MBZR_TO_PI swap quota checks (exactPeg/feeFree, OBSERVER,
 *   UPTIME_SUSPENDED, EPOCH_QUOTA_EXCEEDED, LIFETIME_MINT_CAP_PI)
 * - Read-only previewOverridesTelemetry without mutating balances or ledger records.
 */

import {
  BPS_DENOMINATOR,
  GLOBAL_POOL_CAP_PI_STROOPS,
  MELT_TARIFF_BPS,
  MIN_UPTIME_THRESHOLD_PCT,
  PEG_MBZR_PER_PI,
  STAKER_SHARE_BPS,
  STROOPS_PER_PI,
  SUBUNITS_PER_MBZR,
  SWAP_FEE_BPS,
  SwapAndFeeSplitResult,
  SwapDirection,
  TARGET_UPTIME_SHIELD_PCT,
  computeSwapAndFeeSplit,
  computeUptimeActivityMultiplierBps,
  format7Decimals,
  mbzrSubunitsToPiStroops,
  parseDecimalTo7Decimals,
  piStroopsToMbzrSubunits,
} from "../liquidityPoolMath";
import {
  TokenomicsEvaluationResult,
  evaluateTokenomicsEngine,
} from "./evaluator";
import {
  CollateralBackingReport,
  SupplyHeadroomReport,
  computeSupplyHeadroom,
  evaluateCollateralBacking,
  validateMintAgainstSupplyCap,
} from "./invariants";
import {
  BatchOverrideUpdateItem,
  SetGlobalModeOptions,
  createDefaultTokenomicsConfig,
} from "./overrides";
import {
  DynamicTokenomicsConfig,
  MAX_SUPPLY_MBZR_SUBUNITS,
  NetworkEpochInput,
  TokenomicsMode,
  TokenomicsParameterKey,
} from "./schema";
import {
  OverridePreviewTelemetryResult,
  TokenomicsSideBySideTelemetry,
  buildSideBySideTelemetry,
  formatEvaluationTelemetry,
  previewOverridesTelemetry,
} from "./telemetry";

export const GENESIS_LP_POOL_ID = "GENESIS_LP_1000_PI" as const;

/** Hard 1,000 Pi GENESIS_LP_1000_PI pool cap in stroops (10^10 stroops). */
export const GENESIS_LP_POOL_CAP_PI_STROOPS = GLOBAL_POOL_CAP_PI_STROOPS;

/** Hard 1,000 Pi per-Pioneer lifetime mint cap in stroops (10^10 stroops). */
export const LIFETIME_MINT_CAP_PI_WHOLE = 1_000n;
export const LIFETIME_MINT_CAP_PI_STROOPS =
  LIFETIME_MINT_CAP_PI_WHOLE * STROOPS_PER_PI;

/** Per-Pioneer baseline share of the network epoch swap quota (1,000 bps = 10.00%). */
export const BASE_PIONEER_EPOCH_SHARE_BPS = 1_000n;

export type GenesisPoolStatus = "ACTIVE" | "PAUSED" | "CAP_REACHED";

export interface GenesisPoolMetricsInput {
  poolId?: string;
  status?: GenesisPoolStatus | string;
  totalStakedPiStroops: string | number | bigint;
  totalUnbondingPiStroops?: string | number | bigint;
  globalCapPiStroops: string | number | bigint;
  activeMbzrIssuedSubunits?: string | number | bigint;
  polReservePiStroops?: string | number | bigint;
  polReserveMbzrSubunits?: string | number | bigint;
  pegRatioMbzrPerPi?: number | bigint;
  swapFeeBps?: number | bigint;
  stakerNodeShareBps?: number | bigint;
  polTreasuryShareBps?: number | bigint;
  meltExitTariffBps?: number | bigint;
  unbondingCooldownSeconds?: number | bigint;
  minUptimeShieldPct?: number;
  currentEpochNumber: number;
}

export interface ActiveEpochLedgerInput {
  epochNumber?: number;
  status?: string;
  swapFeesCollectedMbzrSubunits?: string | number | bigint;
  marketplaceFeesCollectedMbzrSubunits?: string | number | bigint;
  meltTariffsCollectedMbzrSubunits?: string | number | bigint;
  slashedPenaltiesMbzrSubunits?: string | number | bigint;
  grossFeePoolMbzrSubunits?: string | number | bigint;
  stakerPool70MbzrSubunits?: string | number | bigint;
  polTreasury30MbzrSubunits?: string | number | bigint;
  totalPoolEffectiveWeight?: string | number | bigint;
  activeStakerCount?: number;
}

export interface PioneerQuotaProfileInput {
  uid?: string;
  tier?: string | null;
  trustScore?: number | null;
  proposalsVoted?: number | null;
  eligibleProposals?: number | null;
  /** Uptime percentage (0..100). Accepts either uptimePercentage or Prisma's uptimeShield. */
  uptimePercentage?: number | null;
  uptimeShield?: number | null;
  /** Pi already swapped by this Pioneer in the current epoch (10^7 stroops). */
  epochUsedPiStroops?: string | number | bigint | null;
  /** Lifetime Pi minted by this Pioneer (whole/decimal Pi). */
  mintedPiTotal?: string | number | bigint | null;
  /** Optional exact lifetime Pi minted in 10^7 stroops (overrides mintedPiTotal if set). */
  mintedPiTotalStroops?: string | number | bigint | null;
  /** Current mBZR balance (decimal mBZR). */
  mbzrBalance?: string | number | null;
  /** Optional exact mBZR balance in 10^7 subunits (overrides mbzrBalance if set). */
  mbzrBalanceSubunits?: string | number | bigint | null;
}

export interface UptimeShieldEvaluation {
  uptimePercentage: number;
  minUptimeThresholdPct: number;
  targetUptimeShieldPct: number;
  status: "SUSPENDED" | "RAMPING" | "SHIELDED";
  isSuspended: boolean;
  isTargetShielded: boolean;
  activityMultiplierBps: bigint;
}

export interface GenesisPoolGuardrailsReport {
  poolId: string;
  status: GenesisPoolStatus;
  currentEpochNumber: number;
  pegRatioMbzrPerPi: bigint;
  pegInvariantOk: boolean;
  configuredPoolCapPiStroops: bigint;
  hardPoolCapPiStroops: bigint;
  effectivePoolCapPiStroops: bigint;
  totalStakedPiStroops: bigint;
  totalUnbondingPiStroops: bigint;
  remainingPoolCapPiStroops: bigint;
  poolUtilizationBps: bigint;
  poolCapOk: boolean;
  polReservePiStroops: bigint;
  polReserveMbzrSubunits: bigint;
  activeMbzrIssuedSubunits: bigint;
  minUptimeShieldPct: number;
  targetUptimeShieldPct: number;
  supply: SupplyHeadroomReport;
  collateral: CollateralBackingReport;
}

export interface BuildGenesisNetworkInputParams {
  pool: GenesisPoolMetricsInput;
  activeEpoch?: ActiveEpochLedgerInput | null;
  pioneer?: PioneerQuotaProfileInput | null;
  /** Optional global circulating mBZR supply override (defaults to pool.activeMbzrIssuedSubunits). */
  globalCirculatingMbzrSubunits?: bigint;
  /** Optional vault L1 Pi collateral override (defaults to totalStakedPiStroops + polReservePiStroops). */
  vaultCollateralPiStroopsOverride?: bigint;
  /** Optional explicit epoch swap volume override in Pi stroops. */
  epochSwapVolumePiStroopsOverride?: bigint;
  /** Optional explicit epoch mint demand override in mBZR subunits. */
  epochMintDemandMbzrSubunitsOverride?: bigint;
  /** Optional explicit previous effective parameter values for epoch step clamping. */
  previousEffectiveValues?: Partial<Record<TokenomicsParameterKey, bigint>>;
  /** When true, anchors step clamps to pool's stored swapFeeBps/stakerNodeShareBps/meltExitTariffBps/unbondingCooldownSeconds. */
  anchorPreviousToPoolConfig?: boolean;
}

export interface GenesisPoolTokenomicsResult {
  config: DynamicTokenomicsConfig;
  networkInput: NetworkEpochInput;
  poolGuardrails: GenesisPoolGuardrailsReport;
  uptimeShield: UptimeShieldEvaluation;
  evaluation: TokenomicsEvaluationResult;
  telemetry: TokenomicsSideBySideTelemetry;
}

export type SwapQuotaRejectionCode =
  | "INVALID_AMOUNT"
  | "POOL_PAUSED"
  | "POOL_CAP_BREACHED"
  | "INVALID_PEG_RATIO"
  | "EXCEEDS_1B_MAX_SUPPLY"
  | "COLLATERAL_RATIO_BELOW_1_0"
  | "OBSERVER"
  | "UPTIME_SUSPENDED"
  | "INSUFFICIENT_MBZR_BALANCE"
  | "LIFETIME_MINT_CAP_PI"
  | "EPOCH_QUOTA_EXCEEDED";

export interface PioneerQuotaFactors {
  tier: string;
  tierFactorBps: bigint;
  trustScore: number;
  trustFactorBps: bigint;
  proposalsVoted: number;
  eligibleProposals: number;
  governanceFactorBps: bigint;
  uptime: UptimeShieldEvaluation;
  autoDemandMultiplierBps: bigint;
  effectiveDemandMultiplierBps: bigint;
  autoVelocityDampingBps: bigint;
  effectiveVelocityDampingBps: bigint;
}

export interface GenesisSwapQuotaDetails {
  globalMode: TokenomicsMode;
  epochSwapQuotaMode: TokenomicsMode;
  swapFeeMode: TokenomicsMode;
  feeRebateMode: TokenomicsMode;
  stakerShareMode: TokenomicsMode;
  poolAutoEpochQuotaPiStroops: bigint;
  poolManualEpochQuotaPiStroops: bigint | null;
  poolEffectiveEpochQuotaPiStroops: bigint;
  pioneerAutoEpochQuotaPiStroops: bigint;
  pioneerEffectiveEpochQuotaPiStroops: bigint;
  epochUsedPiStroops: bigint;
  remainingEpochQuotaBeforePiStroops: bigint;
  remainingEpochQuotaAfterPiStroops: bigint;
  lifetimeMintCapPiStroops: bigint;
  mintedPiTotalStroops: bigint;
  remainingLifetimeMintCapBeforePiStroops: bigint;
  remainingLifetimeMintCapAfterPiStroops: bigint;
  availableMbzrSubunits: bigint | null;
  factors: PioneerQuotaFactors;
}

export interface EvaluateGenesisSwapQuotaParams {
  direction: SwapDirection;
  grossInputUnits: bigint;
  exactPeg?: boolean;
  feeFree?: boolean;
  requestedRebateBps?: bigint;
  pool: GenesisPoolMetricsInput;
  activeEpoch?: ActiveEpochLedgerInput | null;
  pioneer?: PioneerQuotaProfileInput | null;
  config?: DynamicTokenomicsConfig;
  globalCirculatingMbzrSubunits?: bigint;
  vaultCollateralPiStroopsOverride?: bigint;
  epochSwapVolumePiStroopsOverride?: bigint;
  epochMintDemandMbzrSubunitsOverride?: bigint;
  previousEffectiveValues?: Partial<Record<TokenomicsParameterKey, bigint>>;
  anchorPreviousToPoolConfig?: boolean;
  generatedAt?: Date;
}

export interface GenesisSwapQuotaEvaluation {
  allowed: boolean;
  httpStatus: 200 | 400 | 403 | 409 | 422;
  reasonCode: SwapQuotaRejectionCode | null;
  error: string | null;
  direction: SwapDirection;
  exactPeg: boolean;
  feeFree: boolean;
  grossInputUnits: bigint;
  requestedPiStroops: bigint;
  requestedMbzrSubunits: bigint;
  effectiveBaseFeeBps: bigint;
  effectiveRebateBps: bigint;
  effectiveStakerShareBps: bigint;
  effectivePolShareBps: bigint;
  swapCalc: SwapAndFeeSplitResult;
  quota: GenesisSwapQuotaDetails;
  poolGuardrails: GenesisPoolGuardrailsReport;
  evaluation: TokenomicsEvaluationResult;
  telemetry: TokenomicsSideBySideTelemetry;
}

const OBSERVER_TIERS = new Set(["OBSERVER", "GUEST", "NONE"]);

const TIER_QUOTA_MULTIPLIER_BPS: Record<string, bigint> = {
  OBSERVER: 0n,
  GUEST: 0n,
  NONE: 0n,
  NOVICE: 5_000n, // 0.50x
  CITIZEN: 10_000n, // 1.00x
  STANDARD: 10_000n, // 1.00x
  PIONEER: 12_500n, // 1.25x
  GENESIS: 15_000n, // 1.50x
  ACADEMY_CORE: 15_000n, // 1.50x
  MESH_GUARDIAN: 17_500n, // 1.75x
  BAZAAR_FOUNDER: 20_000n, // 2.00x
};

function parseBigIntSafe(
  raw: string | number | bigint | null | undefined,
  fallback: bigint = 0n
): bigint {
  if (typeof raw === "bigint") return raw;
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? BigInt(Math.trunc(raw)) : fallback;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (/^-?\d+$/.test(trimmed)) {
      return BigInt(trimmed);
    }
  }
  return fallback;
}

function parseDecimalToUnitsSafe(
  raw: string | number | bigint | null | undefined,
  fallback: bigint = 0n
): bigint {
  if (typeof raw === "bigint") return raw;
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return fallback;
    return parseDecimalTo7Decimals(raw.toFixed(7));
  }
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  try {
    return parseDecimalTo7Decimals(trimmed);
  } catch {
    return fallback;
  }
}

function clampBigInt(value: bigint, min: bigint, max: bigint): bigint {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function normalizePoolStatus(raw?: string): GenesisPoolStatus {
  const upper = String(raw || "ACTIVE").trim().toUpperCase();
  if (upper === "PAUSED" || upper === "CAP_REACHED") return upper;
  return "ACTIVE";
}

function resolvePioneerUptimePct(pioneer?: PioneerQuotaProfileInput | null): number {
  const raw =
    pioneer?.uptimePercentage ??
    pioneer?.uptimeShield ??
    TARGET_UPTIME_SHIELD_PCT;
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return TARGET_UPTIME_SHIELD_PCT;
  }
  return Math.max(0, Math.min(100, raw));
}

/**
 * Evaluate Pioneer / node uptime shield against < 90% operational floor and >= 92% target shield rules.
 */
export function evaluateUptimeShieldStatus(
  uptimePercentage: number,
  minUptimeThresholdPct: number = MIN_UPTIME_THRESHOLD_PCT,
  targetUptimeShieldPct: number = TARGET_UPTIME_SHIELD_PCT
): UptimeShieldEvaluation {
  const safeMin = Math.max(MIN_UPTIME_THRESHOLD_PCT, Math.min(100, minUptimeThresholdPct));
  const safeTarget = Math.max(safeMin, Math.min(100, targetUptimeShieldPct));
  const clampedUptime = Number.isFinite(uptimePercentage)
    ? Math.max(0, Math.min(100, uptimePercentage))
    : 0;

  if (clampedUptime < safeMin) {
    return {
      uptimePercentage: clampedUptime,
      minUptimeThresholdPct: safeMin,
      targetUptimeShieldPct: safeTarget,
      status: "SUSPENDED",
      isSuspended: true,
      isTargetShielded: false,
      activityMultiplierBps: 0n,
    };
  }

  if (clampedUptime >= safeTarget) {
    return {
      uptimePercentage: clampedUptime,
      minUptimeThresholdPct: safeMin,
      targetUptimeShieldPct: safeTarget,
      status: "SHIELDED",
      isSuspended: false,
      isTargetShielded: true,
      activityMultiplierBps: BPS_DENOMINATOR,
    };
  }

  // Linear ramp between safeMin (90%) and safeTarget (92%)
  const activityMultiplierBps =
    safeMin === MIN_UPTIME_THRESHOLD_PCT && safeTarget === TARGET_UPTIME_SHIELD_PCT
      ? computeUptimeActivityMultiplierBps(clampedUptime)
      : BigInt(
          Math.max(
            0,
            Math.min(
              Number(BPS_DENOMINATOR),
              Math.floor((clampedUptime / safeTarget) * Number(BPS_DENOMINATOR))
            )
          )
        );

  return {
    uptimePercentage: clampedUptime,
    minUptimeThresholdPct: safeMin,
    targetUptimeShieldPct: safeTarget,
    status: "RAMPING",
    isSuspended: false,
    isTargetShielded: false,
    activityMultiplierBps,
  };
}

/**
 * Evaluate GENESIS_LP_1000_PI pool guardrails:
 * - 1,000 Pi hard pool cap
 * - 1 Pi = 1,000 mBZR peg invariant
 * - 1,000,000,000 mBZR maximum supply ceiling
 * - CR >= 1.0 collateral backing floor
 */
export function evaluateGenesisPoolGuardrails(
  pool: GenesisPoolMetricsInput,
  options?: {
    globalCirculatingMbzrSubunits?: bigint;
    vaultCollateralPiStroopsOverride?: bigint;
  }
): GenesisPoolGuardrailsReport {
  const poolId = String(pool.poolId || GENESIS_LP_POOL_ID);
  const status = normalizePoolStatus(pool.status);
  const currentEpochNumber =
    Number.isFinite(pool.currentEpochNumber) && pool.currentEpochNumber >= 1
      ? Math.trunc(pool.currentEpochNumber)
      : 1;

  const pegRatioMbzrPerPi = parseBigIntSafe(pool.pegRatioMbzrPerPi, PEG_MBZR_PER_PI);
  const pegInvariantOk = pegRatioMbzrPerPi === PEG_MBZR_PER_PI;

  const configuredPoolCapPiStroops = parseBigIntSafe(
    pool.globalCapPiStroops,
    GENESIS_LP_POOL_CAP_PI_STROOPS
  );
  const effectivePoolCapPiStroops =
    configuredPoolCapPiStroops > GENESIS_LP_POOL_CAP_PI_STROOPS
      ? GENESIS_LP_POOL_CAP_PI_STROOPS
      : configuredPoolCapPiStroops < 0n
        ? 0n
        : configuredPoolCapPiStroops;

  const totalStakedPiStroops = parseBigIntSafe(pool.totalStakedPiStroops, 0n);
  const totalUnbondingPiStroops = parseBigIntSafe(pool.totalUnbondingPiStroops, 0n);
  const polReservePiStroops = parseBigIntSafe(pool.polReservePiStroops, 0n);
  const polReserveMbzrSubunits = parseBigIntSafe(pool.polReserveMbzrSubunits, 0n);
  const activeMbzrIssuedSubunits = parseBigIntSafe(pool.activeMbzrIssuedSubunits, 0n);

  const remainingPoolCapPiStroops =
    effectivePoolCapPiStroops > totalStakedPiStroops
      ? effectivePoolCapPiStroops - totalStakedPiStroops
      : 0n;

  const poolUtilizationBps =
    effectivePoolCapPiStroops > 0n && totalStakedPiStroops > 0n
      ? (totalStakedPiStroops * BPS_DENOMINATOR) / effectivePoolCapPiStroops
      : 0n;

  const poolCapOk =
    totalStakedPiStroops >= 0n &&
    configuredPoolCapPiStroops <= GENESIS_LP_POOL_CAP_PI_STROOPS &&
    totalStakedPiStroops <= effectivePoolCapPiStroops;

  const circulatingMbzrSubunits =
    options?.globalCirculatingMbzrSubunits !== undefined
      ? options.globalCirculatingMbzrSubunits
      : activeMbzrIssuedSubunits;

  const vaultCollateralPiStroops =
    options?.vaultCollateralPiStroopsOverride !== undefined
      ? options.vaultCollateralPiStroopsOverride
      : totalStakedPiStroops + polReservePiStroops;

  const supply = computeSupplyHeadroom(circulatingMbzrSubunits);
  const collateral = evaluateCollateralBacking(
    vaultCollateralPiStroops,
    circulatingMbzrSubunits
  );

  const minUptimeShieldPct = Math.max(
    MIN_UPTIME_THRESHOLD_PCT,
    typeof pool.minUptimeShieldPct === "number" && Number.isFinite(pool.minUptimeShieldPct)
      ? pool.minUptimeShieldPct
      : MIN_UPTIME_THRESHOLD_PCT
  );

  return {
    poolId,
    status,
    currentEpochNumber,
    pegRatioMbzrPerPi,
    pegInvariantOk,
    configuredPoolCapPiStroops,
    hardPoolCapPiStroops: GENESIS_LP_POOL_CAP_PI_STROOPS,
    effectivePoolCapPiStroops,
    totalStakedPiStroops,
    totalUnbondingPiStroops,
    remainingPoolCapPiStroops,
    poolUtilizationBps,
    poolCapOk,
    polReservePiStroops,
    polReserveMbzrSubunits,
    activeMbzrIssuedSubunits,
    minUptimeShieldPct,
    targetUptimeShieldPct: TARGET_UPTIME_SHIELD_PCT,
    supply,
    collateral,
  };
}

/**
 * Translate GENESIS_LP_1000_PI pool metrics, active EpochRewardLedger totals,
 * and Pioneer uptime/profile context into a deterministic BigInt NetworkEpochInput.
 */
export function buildGenesisPoolNetworkInput(
  params: BuildGenesisNetworkInputParams
): {
  networkInput: NetworkEpochInput;
  poolGuardrails: GenesisPoolGuardrailsReport;
  uptimeShield: UptimeShieldEvaluation;
  derivedEpochSwapVolumePiStroops: bigint;
} {
  const poolGuardrails = evaluateGenesisPoolGuardrails(params.pool, {
    globalCirculatingMbzrSubunits: params.globalCirculatingMbzrSubunits,
    vaultCollateralPiStroopsOverride: params.vaultCollateralPiStroopsOverride,
  });

  const poolSwapFeeBps = parseBigIntSafe(params.pool.swapFeeBps, SWAP_FEE_BPS);
  const safeFeeBps = poolSwapFeeBps > 0n ? poolSwapFeeBps : SWAP_FEE_BPS;

  // Derive epoch swap volume in Pi stroops from active EpochRewardLedger swap fees using exact BigInt math
  const swapFeesMbzrSubunits = parseBigIntSafe(
    params.activeEpoch?.swapFeesCollectedMbzrSubunits,
    0n
  );
  const grossFeePoolMbzrSubunits = parseBigIntSafe(
    params.activeEpoch?.grossFeePoolMbzrSubunits,
    0n
  );
  const impliedSwapMbzrSubunits =
    swapFeesMbzrSubunits > 0n
      ? (swapFeesMbzrSubunits * BPS_DENOMINATOR) / safeFeeBps
      : 0n;
  const derivedEpochSwapVolumePiStroops = mbzrSubunitsToPiStroops(
    impliedSwapMbzrSubunits
  );

  const epochSwapVolumePiStroops =
    params.epochSwapVolumePiStroopsOverride !== undefined
      ? params.epochSwapVolumePiStroopsOverride
      : derivedEpochSwapVolumePiStroops > 0n
        ? derivedEpochSwapVolumePiStroops
        : poolGuardrails.totalStakedPiStroops;

  const epochMintDemandMbzrSubunits =
    params.epochMintDemandMbzrSubunitsOverride !== undefined
      ? params.epochMintDemandMbzrSubunitsOverride
      : impliedSwapMbzrSubunits > 0n
        ? impliedSwapMbzrSubunits + grossFeePoolMbzrSubunits
        : piStroopsToMbzrSubunits(poolGuardrails.totalStakedPiStroops);

  const uptimePct = resolvePioneerUptimePct(params.pioneer);
  const uptimeShield = evaluateUptimeShieldStatus(
    uptimePct,
    poolGuardrails.minUptimeShieldPct,
    TARGET_UPTIME_SHIELD_PCT
  );

  let previousEffectiveValues:
    | Partial<Record<TokenomicsParameterKey, bigint>>
    | undefined = params.previousEffectiveValues;

  if (params.anchorPreviousToPoolConfig && !previousEffectiveValues) {
    const anchored: Partial<Record<TokenomicsParameterKey, bigint>> = {};
    if (params.pool.swapFeeBps !== undefined) {
      anchored.swapFeeBps = parseBigIntSafe(params.pool.swapFeeBps, SWAP_FEE_BPS);
    }
    if (params.pool.stakerNodeShareBps !== undefined) {
      anchored.stakerFeeShareBps = parseBigIntSafe(
        params.pool.stakerNodeShareBps,
        STAKER_SHARE_BPS
      );
    }
    if (params.pool.meltExitTariffBps !== undefined) {
      anchored.meltExitTariffBps = parseBigIntSafe(
        params.pool.meltExitTariffBps,
        MELT_TARIFF_BPS
      );
    }
    if (params.pool.unbondingCooldownSeconds !== undefined) {
      anchored.unbondingCooldownSeconds = parseBigIntSafe(
        params.pool.unbondingCooldownSeconds,
        604_800n
      );
    }
    previousEffectiveValues = anchored;
  }

  // During Genesis bootstrap (circulating supply < 40x pool cap), measure velocity against the
  // 1,000 Pi GENESIS_LP_1000_PI pool footprint so normal genesis swap activity isn't misread as
  // 1B-scale overheating; above 40x pool cap, defer to the engine's global circulating velocity.
  const genesisPoolCapMbzr = piStroopsToMbzrSubunits(
    poolGuardrails.effectivePoolCapPiStroops
  );
  const velocityRatioBps =
    poolGuardrails.effectivePoolCapPiStroops > 0n &&
    poolGuardrails.supply.circulatingMbzrSubunits < genesisPoolCapMbzr * 40n
      ? clampBigInt(
          (epochSwapVolumePiStroops * BPS_DENOMINATOR) /
            poolGuardrails.effectivePoolCapPiStroops,
          2_500n,
          30_000n
        )
      : undefined;

  const networkInput: NetworkEpochInput = {
    epochNumber:
      params.activeEpoch?.epochNumber ?? poolGuardrails.currentEpochNumber,
    circulatingMbzrSubunits: poolGuardrails.supply.circulatingMbzrSubunits,
    vaultCollateralPiStroops: poolGuardrails.collateral.vaultCollateralPiStroops,
    epochSwapVolumePiStroops,
    epochMintDemandMbzrSubunits,
    // Scale reference targets to the 1,000 Pi GENESIS_LP_1000_PI pool footprint
    targetEpochSwapVolumePiStroops: poolGuardrails.effectivePoolCapPiStroops,
    targetEpochMintDemandMbzrSubunits: genesisPoolCapMbzr,
    unbondingQueuePiStroops: poolGuardrails.totalUnbondingPiStroops,
    totalStakedPiStroops: poolGuardrails.totalStakedPiStroops,
    networkUptimeShieldPct: uptimeShield.uptimePercentage,
    ...(velocityRatioBps !== undefined ? { velocityRatioBps } : {}),
    ...(previousEffectiveValues ? { previousEffectiveValues } : {}),
  };

  return {
    networkInput,
    poolGuardrails,
    uptimeShield,
    derivedEpochSwapVolumePiStroops,
  };
}

/**
 * Evaluate the Dynamic Tokenomics Engine (AUTO vs. MANUAL) against live GENESIS_LP_1000_PI
 * pool metrics, active EpochRewardLedger totals, and Pioneer profile context.
 */
export function evaluateGenesisPoolTokenomics(
  params: BuildGenesisNetworkInputParams & {
    config?: DynamicTokenomicsConfig;
    generatedAt?: Date;
  }
): GenesisPoolTokenomicsResult {
  const config = params.config ?? createDefaultTokenomicsConfig();
  const { networkInput, poolGuardrails, uptimeShield } =
    buildGenesisPoolNetworkInput(params);

  const evaluation = evaluateTokenomicsEngine(config, networkInput);
  const telemetry = formatEvaluationTelemetry(config, evaluation, {
    generatedAt: params.generatedAt,
  });

  return {
    config,
    networkInput,
    poolGuardrails,
    uptimeShield,
    evaluation,
    telemetry,
  };
}

/**
 * Read-only side-by-side preview for GENESIS_LP_1000_PI overrides.
 * Delegates to previewOverridesTelemetry and never mutates balances or ledger records.
 */
export function previewGenesisPoolOverrides(
  params: BuildGenesisNetworkInputParams & {
    config?: DynamicTokenomicsConfig;
    updatedBy: string;
    reason: string;
    targetGlobalMode?: TokenomicsMode;
    globalModeOptions?: Pick<
      SetGlobalModeOptions,
      "preserveParameterOverrides" | "clearManualValues"
    >;
    parameterUpdates?: BatchOverrideUpdateItem[];
    enforceStepLimitOnSet?: boolean;
    now?: Date;
  }
): OverridePreviewTelemetryResult {
  const config = params.config ?? createDefaultTokenomicsConfig();
  const { networkInput } = buildGenesisPoolNetworkInput(params);

  return previewOverridesTelemetry({
    config,
    networkInput,
    updatedBy: params.updatedBy,
    reason: params.reason,
    targetGlobalMode: params.targetGlobalMode,
    globalModeOptions: params.globalModeOptions,
    parameterUpdates: params.parameterUpdates,
    enforceStepLimitOnSet: params.enforceStepLimitOnSet,
    now: params.now,
  });
}

function computePioneerQuotaFactors(
  pioneer: PioneerQuotaProfileInput | null | undefined,
  uptime: UptimeShieldEvaluation,
  evaluation: TokenomicsEvaluationResult
): PioneerQuotaFactors {
  const tier = String(pioneer?.tier || "CITIZEN").trim().toUpperCase();
  const tierFactorBps =
    TIER_QUOTA_MULTIPLIER_BPS[tier] ??
    (OBSERVER_TIERS.has(tier) ? 0n : 10_000n);

  const rawTrust =
    typeof pioneer?.trustScore === "number" && Number.isFinite(pioneer.trustScore)
      ? Math.max(0, Math.min(100, pioneer.trustScore))
      : 100;
  // Trust factor scaled across the live [0, 100] TrustScore domain:
  // TS <= 20 => 0.25x floor (2,500 bps), TS = 80 => 1.00x baseline (10,000 bps), TS = 100 => 1.25x max (12,500 bps)
  const trustFactorBps = clampBigInt(
    BigInt(Math.round(rawTrust * 125)),
    2_500n,
    12_500n
  );

  const eligibleProposals =
    typeof pioneer?.eligibleProposals === "number" &&
    Number.isFinite(pioneer.eligibleProposals) &&
    pioneer.eligibleProposals > 0
      ? Math.trunc(pioneer.eligibleProposals)
      : 0;
  const proposalsVoted =
    typeof pioneer?.proposalsVoted === "number" &&
    Number.isFinite(pioneer.proposalsVoted) &&
    pioneer.proposalsVoted > 0
      ? Math.min(Math.trunc(pioneer.proposalsVoted), eligibleProposals || Math.trunc(pioneer.proposalsVoted))
      : 0;

  let governanceFactorBps = BPS_DENOMINATOR;
  if (eligibleProposals > 0) {
    const participationBps = clampBigInt(
      (BigInt(proposalsVoted) * BPS_DENOMINATOR) / BigInt(eligibleProposals),
      0n,
      BPS_DENOMINATOR
    );
    // 0% voting -> 0.85x (8,500 bps); 100% voting -> 1.15x (11,500 bps)
    governanceFactorBps = 8_500n + (participationBps * 3_000n) / BPS_DENOMINATOR;
  }

  return {
    tier,
    tierFactorBps,
    trustScore: rawTrust,
    trustFactorBps,
    proposalsVoted,
    eligibleProposals,
    governanceFactorBps,
    uptime,
    autoDemandMultiplierBps: evaluation.autoValues.demandMultiplierBps,
    effectiveDemandMultiplierBps: evaluation.effectiveValues.demandMultiplierBps,
    autoVelocityDampingBps: evaluation.autoValues.velocityDampingBps,
    effectiveVelocityDampingBps: evaluation.effectiveValues.velocityDampingBps,
  };
}

function computePioneerEpochQuotaPiStroops(params: {
  poolEpochSwapQuotaPiStroops: bigint;
  demandMultiplierBps: bigint;
  velocityDampingBps: bigint;
  factors: PioneerQuotaFactors;
  remainingSupplyPiStroops: bigint;
  hardPoolCapPiStroops: bigint;
  direction: SwapDirection;
  isCollateralized: boolean;
}): bigint {
  if (params.poolEpochSwapQuotaPiStroops <= 0n) return 0n;
  if (OBSERVER_TIERS.has(params.factors.tier)) return 0n;
  if (params.direction === "PI_TO_MBZR") {
    if (!params.isCollateralized) return 0n;
    if (params.factors.uptime.isSuspended) return 0n;
  }

  // Base per-Pioneer allocation = 10% of the mode-governed epochSwapQuotaPiStroops
  const baseShare =
    (params.poolEpochSwapQuotaPiStroops * BASE_PIONEER_EPOCH_SHARE_BPS) /
    BPS_DENOMINATOR;

  // Apply tier, trust, governance, uptime shield, demand, and velocity multipliers in exact BigInt math
  const uptimeFactor =
    params.direction === "PI_TO_MBZR"
      ? params.factors.uptime.activityMultiplierBps
      : BPS_DENOMINATOR;

  const num =
    baseShare *
    params.factors.tierFactorBps *
    params.factors.trustFactorBps *
    params.factors.governanceFactorBps *
    uptimeFactor *
    params.demandMultiplierBps *
    params.velocityDampingBps;

  const denom =
    BPS_DENOMINATOR *
    BPS_DENOMINATOR *
    BPS_DENOMINATOR *
    BPS_DENOMINATOR *
    BPS_DENOMINATOR *
    BPS_DENOMINATOR;

  let computed = num / denom;

  // Never exceed the active epoch swap quota, the 1,000 Pi pool cap, or 1B supply headroom
  if (computed > params.poolEpochSwapQuotaPiStroops) {
    computed = params.poolEpochSwapQuotaPiStroops;
  }
  if (computed > params.hardPoolCapPiStroops) {
    computed = params.hardPoolCapPiStroops;
  }
  if (
    params.direction === "PI_TO_MBZR" &&
    computed > params.remainingSupplyPiStroops
  ) {
    computed = params.remainingSupplyPiStroops;
  }

  return computed < 0n ? 0n : computed;
}

/**
 * Evaluate a PI_TO_MBZR or MBZR_TO_PI swap against:
 * - Dynamic Tokenomics Engine (AUTO / MANUAL) effective quotas, fees, rebates, and staker/POL splits
 * - GENESIS_LP_1000_PI 1,000 Pi pool cap & 1:1,000 peg
 * - 1,000,000,000 mBZR maximum supply ceiling & CR >= 1.0 backing floor
 * - Pioneer tier (OBSERVER block), < 90% uptime suspension / >= 92% shield,
 *   EPOCH_QUOTA_EXCEEDED, and LIFETIME_MINT_CAP_PI (1,000 Pi)
 * - exactPeg / feeFree 100% rebate handling
 *
 * Pure & side-effect-free: never mutates balances or ledger records.
 */
export function evaluateGenesisSwapQuota(
  params: EvaluateGenesisSwapQuotaParams
): GenesisSwapQuotaEvaluation {
  const exactPeg = params.exactPeg === true;
  const feeFree = params.feeFree === true;
  const config = params.config ?? createDefaultTokenomicsConfig();

  const poolResult = evaluateGenesisPoolTokenomics({
    pool: params.pool,
    activeEpoch: params.activeEpoch,
    pioneer: params.pioneer,
    config,
    globalCirculatingMbzrSubunits: params.globalCirculatingMbzrSubunits,
    vaultCollateralPiStroopsOverride: params.vaultCollateralPiStroopsOverride,
    epochSwapVolumePiStroopsOverride: params.epochSwapVolumePiStroopsOverride,
    epochMintDemandMbzrSubunitsOverride:
      params.epochMintDemandMbzrSubunitsOverride,
    previousEffectiveValues: params.previousEffectiveValues,
    anchorPreviousToPoolConfig: params.anchorPreviousToPoolConfig,
    generatedAt: params.generatedAt,
  });

  const { evaluation, poolGuardrails, uptimeShield, telemetry } = poolResult;

  // Mode-governed fee, rebate, and split parameters
  const effectiveBaseFeeBps = evaluation.effectiveValues.swapFeeBps;
  const effectiveStakerShareBps = evaluation.effectiveValues.stakerFeeShareBps;
  const effectivePolShareBps = evaluation.derived.polFeeShareBps;

  // Rebate resolution:
  // - exactPeg / feeFree -> 10,000 bps (100% rebate, 0 fee, exact 1 Pi = 1,000 mBZR)
  // - otherwise -> engine's effective feeRebateBps scaled by uptime shield (or explicit request capped by BPS_DENOMINATOR)
  let effectiveRebateBps: bigint;
  if (exactPeg || feeFree) {
    effectiveRebateBps = BPS_DENOMINATOR;
  } else if (params.requestedRebateBps !== undefined) {
    effectiveRebateBps = clampBigInt(
      params.requestedRebateBps,
      0n,
      BPS_DENOMINATOR
    );
  } else {
    effectiveRebateBps =
      (evaluation.effectiveValues.feeRebateBps *
        uptimeShield.activityMultiplierBps) /
      BPS_DENOMINATOR;
  }

  const safeGrossUnits = params.grossInputUnits > 0n ? params.grossInputUnits : 0n;
  const swapCalc = computeSwapAndFeeSplit(
    safeGrossUnits,
    params.direction,
    effectiveRebateBps,
    effectiveBaseFeeBps,
    effectiveStakerShareBps
  );

  const requestedPiStroops =
    params.direction === "PI_TO_MBZR"
      ? safeGrossUnits
      : mbzrSubunitsToPiStroops(safeGrossUnits);
  const requestedMbzrSubunits =
    params.direction === "PI_TO_MBZR"
      ? piStroopsToMbzrSubunits(safeGrossUnits)
      : safeGrossUnits;

  const factors = computePioneerQuotaFactors(
    params.pioneer,
    uptimeShield,
    evaluation
  );

  const poolAutoEpochQuotaPiStroops =
    evaluation.autoValues.epochSwapQuotaPiStroops;
  const poolManualEpochQuotaPiStroops =
    evaluation.parameters.epochSwapQuotaPiStroops.manualValue;
  const poolEffectiveEpochQuotaPiStroops =
    evaluation.effectiveValues.epochSwapQuotaPiStroops;

  const pioneerAutoEpochQuotaPiStroops = computePioneerEpochQuotaPiStroops({
    poolEpochSwapQuotaPiStroops: poolAutoEpochQuotaPiStroops,
    demandMultiplierBps: factors.autoDemandMultiplierBps,
    velocityDampingBps: factors.autoVelocityDampingBps,
    factors,
    remainingSupplyPiStroops: evaluation.supply.remainingSupplyPiStroops,
    hardPoolCapPiStroops: poolGuardrails.effectivePoolCapPiStroops,
    direction: params.direction,
    isCollateralized: evaluation.collateral.isCollateralized,
  });

  const pioneerEffectiveEpochQuotaPiStroops = computePioneerEpochQuotaPiStroops({
    poolEpochSwapQuotaPiStroops: poolEffectiveEpochQuotaPiStroops,
    demandMultiplierBps: factors.effectiveDemandMultiplierBps,
    velocityDampingBps: factors.effectiveVelocityDampingBps,
    factors,
    remainingSupplyPiStroops: evaluation.supply.remainingSupplyPiStroops,
    hardPoolCapPiStroops: poolGuardrails.effectivePoolCapPiStroops,
    direction: params.direction,
    isCollateralized: evaluation.collateral.isCollateralized,
  });

  const epochUsedPiStroops = parseBigIntSafe(
    params.pioneer?.epochUsedPiStroops,
    0n
  );
  const remainingEpochQuotaBeforePiStroops =
    pioneerEffectiveEpochQuotaPiStroops > epochUsedPiStroops
      ? pioneerEffectiveEpochQuotaPiStroops - epochUsedPiStroops
      : 0n;

  const mintedPiTotalStroops =
    params.pioneer?.mintedPiTotalStroops !== undefined &&
    params.pioneer?.mintedPiTotalStroops !== null
      ? parseBigIntSafe(params.pioneer.mintedPiTotalStroops, 0n)
      : parseDecimalToUnitsSafe(params.pioneer?.mintedPiTotal, 0n);

  const remainingLifetimeMintCapBeforePiStroops =
    LIFETIME_MINT_CAP_PI_STROOPS > mintedPiTotalStroops
      ? LIFETIME_MINT_CAP_PI_STROOPS - mintedPiTotalStroops
      : 0n;

  const availableMbzrSubunits =
    params.pioneer?.mbzrBalanceSubunits !== undefined &&
    params.pioneer?.mbzrBalanceSubunits !== null
      ? parseBigIntSafe(params.pioneer.mbzrBalanceSubunits, 0n)
      : params.pioneer?.mbzrBalance !== undefined &&
          params.pioneer?.mbzrBalance !== null
        ? parseDecimalToUnitsSafe(params.pioneer.mbzrBalance, 0n)
        : null;

  let reasonCode: SwapQuotaRejectionCode | null = null;
  let error: string | null = null;
  let httpStatus: 200 | 400 | 403 | 409 | 422 = 200;

  if (params.grossInputUnits <= 0n) {
    reasonCode = "INVALID_AMOUNT";
    httpStatus = 400;
    error = "Swap amount must be greater than 0.";
  } else if (poolGuardrails.status === "PAUSED") {
    reasonCode = "POOL_PAUSED";
    httpStatus = 409;
    error = `${poolGuardrails.poolId} is currently PAUSED.`;
  } else if (!poolGuardrails.poolCapOk) {
    reasonCode = "POOL_CAP_BREACHED";
    httpStatus = 409;
    error = `${poolGuardrails.poolId} exceeds its 1,000 Pi hard pool cap (${format7Decimals(poolGuardrails.totalStakedPiStroops)} / ${format7Decimals(poolGuardrails.hardPoolCapPiStroops)} Pi).`;
  } else if (!poolGuardrails.pegInvariantOk) {
    reasonCode = "INVALID_PEG_RATIO";
    httpStatus = 409;
    error = `Invalid peg ratio ${poolGuardrails.pegRatioMbzrPerPi.toString()}; expected 1 Pi = 1,000 mBZR.`;
  } else if (
    params.direction === "PI_TO_MBZR" &&
    !evaluation.collateral.isCollateralized
  ) {
    reasonCode = "COLLATERAL_RATIO_BELOW_1_0";
    httpStatus = 409;
    error = `Collateralization ratio ${evaluation.collateral.collateralRatioDecimal} is below 1.0000; PI_TO_MBZR mint swaps are halted.`;
  } else if (params.direction === "PI_TO_MBZR") {
    const supplyCheck = validateMintAgainstSupplyCap(
      evaluation.supply.circulatingMbzrSubunits,
      swapCalc.netOutputUnits
    );
    if (!supplyCheck.allowed) {
      reasonCode = "EXCEEDS_1B_MAX_SUPPLY";
      httpStatus = 422;
      error = `Swap mint output (${format7Decimals(swapCalc.netOutputUnits)} mBZR) exceeds remaining 1,000,000,000 mBZR supply headroom (${format7Decimals(supplyCheck.remainingBeforeMintMbzrSubunits)} mBZR).`;
    }
  }

  // Pioneer-scoped checks (OBSERVER, uptime < 90%, balance, lifetime cap, epoch quota)
  if (!reasonCode && params.pioneer) {
    if (OBSERVER_TIERS.has(factors.tier)) {
      reasonCode = "OBSERVER";
      httpStatus = 403;
      error =
        "OBSERVER tier accounts are not eligible for Pi <-> mBZR swaps. Complete verification to unlock swap quotas.";
    } else if (
      params.direction === "PI_TO_MBZR" &&
      uptimeShield.isSuspended
    ) {
      reasonCode = "UPTIME_SUSPENDED";
      httpStatus = 403;
      error = `Node uptime (${uptimeShield.uptimePercentage.toFixed(1)}%) is below the ${uptimeShield.minUptimeThresholdPct}% shield minimum; PI_TO_MBZR swap quota is suspended until uptime recovers.`;
    } else if (
      params.direction === "MBZR_TO_PI" &&
      availableMbzrSubunits !== null &&
      availableMbzrSubunits < safeGrossUnits
    ) {
      reasonCode = "INSUFFICIENT_MBZR_BALANCE";
      httpStatus = 400;
      error = `Insufficient mBZR balance. Available: ${format7Decimals(availableMbzrSubunits)} mBZR, Requested: ${format7Decimals(safeGrossUnits)} mBZR.`;
    } else if (
      params.direction === "PI_TO_MBZR" &&
      mintedPiTotalStroops + requestedPiStroops > LIFETIME_MINT_CAP_PI_STROOPS
    ) {
      reasonCode = "LIFETIME_MINT_CAP_PI";
      httpStatus = 422;
      error = `Exceeds 1,000 Pi lifetime conversion cap. Remaining quota: ${format7Decimals(remainingLifetimeMintCapBeforePiStroops)} Pi.`;
    } else if (
      params.direction === "PI_TO_MBZR" &&
      epochUsedPiStroops + requestedPiStroops >
        pioneerEffectiveEpochQuotaPiStroops
    ) {
      reasonCode = "EPOCH_QUOTA_EXCEEDED";
      httpStatus = 422;
      error = `EPOCH_QUOTA_EXCEEDED: Requested ${format7Decimals(requestedPiStroops)} Pi exceeds remaining epoch swap quota (${format7Decimals(remainingEpochQuotaBeforePiStroops)} Pi of ${format7Decimals(pioneerEffectiveEpochQuotaPiStroops)} Pi in ${evaluation.parameters.epochSwapQuotaPiStroops.resolvedMode} mode).`;
    } else if (
      params.direction === "MBZR_TO_PI" &&
      requestedPiStroops > poolEffectiveEpochQuotaPiStroops
    ) {
      reasonCode = "EPOCH_QUOTA_EXCEEDED";
      httpStatus = 422;
      error = `EPOCH_QUOTA_EXCEEDED: Requested redemption (${format7Decimals(requestedPiStroops)} Pi) exceeds pool epoch swap quota (${format7Decimals(poolEffectiveEpochQuotaPiStroops)} Pi).`;
    }
  } else if (!reasonCode && !params.pioneer) {
    // Even for unauthenticated/anonymous pool-level swap quotes, enforce the pool epoch swap quota
    if (requestedPiStroops > poolEffectiveEpochQuotaPiStroops) {
      reasonCode = "EPOCH_QUOTA_EXCEEDED";
      httpStatus = 422;
      error = `EPOCH_QUOTA_EXCEEDED: Requested ${format7Decimals(requestedPiStroops)} Pi exceeds pool epoch swap quota (${format7Decimals(poolEffectiveEpochQuotaPiStroops)} Pi).`;
    }
  }

  const allowed = reasonCode === null;
  const remainingEpochQuotaAfterPiStroops =
    allowed && params.direction === "PI_TO_MBZR"
      ? remainingEpochQuotaBeforePiStroops > requestedPiStroops
        ? remainingEpochQuotaBeforePiStroops - requestedPiStroops
        : 0n
      : remainingEpochQuotaBeforePiStroops;

  const remainingLifetimeMintCapAfterPiStroops =
    allowed && params.direction === "PI_TO_MBZR"
      ? remainingLifetimeMintCapBeforePiStroops > requestedPiStroops
        ? remainingLifetimeMintCapBeforePiStroops - requestedPiStroops
        : 0n
      : remainingLifetimeMintCapBeforePiStroops;

  return {
    allowed,
    httpStatus,
    reasonCode,
    error,
    direction: params.direction,
    exactPeg,
    feeFree,
    grossInputUnits: safeGrossUnits,
    requestedPiStroops,
    requestedMbzrSubunits,
    effectiveBaseFeeBps,
    effectiveRebateBps,
    effectiveStakerShareBps,
    effectivePolShareBps,
    swapCalc,
    quota: {
      globalMode: evaluation.globalMode,
      epochSwapQuotaMode:
        evaluation.parameters.epochSwapQuotaPiStroops.resolvedMode,
      swapFeeMode: evaluation.parameters.swapFeeBps.resolvedMode,
      feeRebateMode: evaluation.parameters.feeRebateBps.resolvedMode,
      stakerShareMode: evaluation.parameters.stakerFeeShareBps.resolvedMode,
      poolAutoEpochQuotaPiStroops,
      poolManualEpochQuotaPiStroops,
      poolEffectiveEpochQuotaPiStroops,
      pioneerAutoEpochQuotaPiStroops,
      pioneerEffectiveEpochQuotaPiStroops,
      epochUsedPiStroops,
      remainingEpochQuotaBeforePiStroops,
      remainingEpochQuotaAfterPiStroops,
      lifetimeMintCapPiStroops: LIFETIME_MINT_CAP_PI_STROOPS,
      mintedPiTotalStroops,
      remainingLifetimeMintCapBeforePiStroops,
      remainingLifetimeMintCapAfterPiStroops,
      availableMbzrSubunits,
      factors,
    },
    poolGuardrails,
    evaluation,
    telemetry,
  };
}

/**
 * Convenience helper to serialize a GenesisSwapQuotaEvaluation's mode-aware quota &
 * telemetry summary into a JSON-safe HTTP payload (preserving auto vs. manual vs. effective).
 */
export function serializeSwapQuotaTelemetry(result: GenesisSwapQuotaEvaluation) {
  return {
    allowed: result.allowed,
    reasonCode: result.reasonCode,
    globalMode: result.quota.globalMode,
    modes: {
      epochSwapQuota: result.quota.epochSwapQuotaMode,
      swapFee: result.quota.swapFeeMode,
      feeRebate: result.quota.feeRebateMode,
      stakerFeeShare: result.quota.stakerShareMode,
    },
    exactPeg: result.exactPeg,
    feeFree: result.feeFree,
    effectiveFeeBps: result.swapCalc.effectiveFeeBps.toString(),
    effectiveBaseFeeBps: result.effectiveBaseFeeBps.toString(),
    effectiveRebateBps: result.effectiveRebateBps.toString(),
    effectiveStakerShareBps: result.effectiveStakerShareBps.toString(),
    effectivePolShareBps: result.effectivePolShareBps.toString(),
    quota: {
      poolAutoEpochQuotaPiStroops:
        result.quota.poolAutoEpochQuotaPiStroops.toString(),
      poolAutoEpochQuotaPiFormatted: format7Decimals(
        result.quota.poolAutoEpochQuotaPiStroops
      ),
      poolManualEpochQuotaPiStroops:
        result.quota.poolManualEpochQuotaPiStroops !== null
          ? result.quota.poolManualEpochQuotaPiStroops.toString()
          : null,
      poolManualEpochQuotaPiFormatted:
        result.quota.poolManualEpochQuotaPiStroops !== null
          ? format7Decimals(result.quota.poolManualEpochQuotaPiStroops)
          : null,
      poolEffectiveEpochQuotaPiStroops:
        result.quota.poolEffectiveEpochQuotaPiStroops.toString(),
      poolEffectiveEpochQuotaPiFormatted: format7Decimals(
        result.quota.poolEffectiveEpochQuotaPiStroops
      ),
      pioneerAutoEpochQuotaPiStroops:
        result.quota.pioneerAutoEpochQuotaPiStroops.toString(),
      pioneerAutoEpochQuotaPiFormatted: format7Decimals(
        result.quota.pioneerAutoEpochQuotaPiStroops
      ),
      pioneerEffectiveEpochQuotaPiStroops:
        result.quota.pioneerEffectiveEpochQuotaPiStroops.toString(),
      pioneerEffectiveEpochQuotaPiFormatted: format7Decimals(
        result.quota.pioneerEffectiveEpochQuotaPiStroops
      ),
      epochUsedPiStroops: result.quota.epochUsedPiStroops.toString(),
      epochUsedPiFormatted: format7Decimals(result.quota.epochUsedPiStroops),
      remainingEpochQuotaBeforePiStroops:
        result.quota.remainingEpochQuotaBeforePiStroops.toString(),
      remainingEpochQuotaAfterPiStroops:
        result.quota.remainingEpochQuotaAfterPiStroops.toString(),
      remainingEpochQuotaAfterPiFormatted: format7Decimals(
        result.quota.remainingEpochQuotaAfterPiStroops
      ),
      lifetimeMintCapPiStroops:
        result.quota.lifetimeMintCapPiStroops.toString(),
      mintedPiTotalStroops: result.quota.mintedPiTotalStroops.toString(),
      remainingLifetimeMintCapAfterPiStroops:
        result.quota.remainingLifetimeMintCapAfterPiStroops.toString(),
      remainingLifetimeMintCapAfterPiFormatted: format7Decimals(
        result.quota.remainingLifetimeMintCapAfterPiStroops
      ),
      uptimeShield: {
        uptimePercentage: result.quota.factors.uptime.uptimePercentage,
        status: result.quota.factors.uptime.status,
        minUptimeThresholdPct:
          result.quota.factors.uptime.minUptimeThresholdPct,
        targetUptimeShieldPct:
          result.quota.factors.uptime.targetUptimeShieldPct,
        activityMultiplierBps:
          result.quota.factors.uptime.activityMultiplierBps.toString(),
      },
      factors: {
        tier: result.quota.factors.tier,
        tierFactorBps: result.quota.factors.tierFactorBps.toString(),
        trustScore: result.quota.factors.trustScore,
        trustFactorBps: result.quota.factors.trustFactorBps.toString(),
        proposalsVoted: result.quota.factors.proposalsVoted,
        eligibleProposals: result.quota.factors.eligibleProposals,
        governanceFactorBps:
          result.quota.factors.governanceFactorBps.toString(),
      },
    },
    poolGuardrails: {
      poolId: result.poolGuardrails.poolId,
      status: result.poolGuardrails.status,
      pegRatioMbzrPerPi: result.poolGuardrails.pegRatioMbzrPerPi.toString(),
      poolCapOk: result.poolGuardrails.poolCapOk,
      effectivePoolCapPiStroops:
        result.poolGuardrails.effectivePoolCapPiStroops.toString(),
      effectivePoolCapPiFormatted: format7Decimals(
        result.poolGuardrails.effectivePoolCapPiStroops
      ),
      totalStakedPiStroops:
        result.poolGuardrails.totalStakedPiStroops.toString(),
      remainingPoolCapPiStroops:
        result.poolGuardrails.remainingPoolCapPiStroops.toString(),
      remainingPoolCapPiFormatted: format7Decimals(
        result.poolGuardrails.remainingPoolCapPiStroops
      ),
    },
    telemetry: result.telemetry,
  };
}

// Re-export read-only telemetry helpers for callers importing from genesisPoolAdapter directly
export {
  MAX_SUPPLY_MBZR_SUBUNITS,
  STROOPS_PER_PI,
  SUBUNITS_PER_MBZR,
  buildSideBySideTelemetry,
  previewOverridesTelemetry,
};
