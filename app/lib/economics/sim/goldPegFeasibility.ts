/**
 * Bazaar Republic — TESTNET-ONLY Feasibility Simulator
 * Digital Gold Peg (1 mBZR = 1 mg XAU) vs. Pi-Compute Basket vs. Baseline (1 Pi = 1,000 mBZR)
 *
 * STRICT GUARDRAILS:
 * - TESTNET_ONLY: Isolated simulation library. Not wired into Mainnet UI, /api/mint,
 *   /api/redeem, /api/swap, Prisma schemas, auth/escrow routes, or Mainnet constants.
 * - Pure deterministic 7-decimal BigInt arithmetic (10^7 Pi stroops, 10^7 mBZR subunits,
 *   10^7 USD micro-units, 10,000 bps denominator). Zero floating-point drift on asset accounting.
 * - Read-only reference to canonical baseline constants (1 Pi = 1,000 mBZR, 1B mBZR cap, CR >= 1.0).
 */

import {
  BPS_DENOMINATOR,
  MELT_TARIFF_BPS,
  PEG_MBZR_PER_PI,
  PI_STROOPS_PER_MBZR,
  POL_SHARE_BPS,
  STROOPS_PER_PI,
  SUBUNITS_PER_MBZR,
  SWAP_FEE_BPS,
  format7Decimals,
  parseDecimalTo7Decimals,
} from "../liquidityPoolMath";
import {
  MAX_SUPPLY,
  MAX_SUPPLY_MBZR_SUBUNITS,
  MAX_SUPPLY_MBZR_WHOLE,
  MIN_COLLATERAL_RATIO_BPS,
} from "../tokenomics/schema";

export const TESTNET_SIM_SCOPE = "TESTNET_ONLY_FEASIBILITY_SIM" as const;

/**
 * Exact ISO/SI International Troy Ounce conversion:
 * 1 troy oz = 31.1034768 grams = 31,103.4768 milligrams = 311,034,768 / 10,000 mg.
 */
export const MG_PER_TROY_OZ_NUM = 311_034_768n;
export const MG_PER_TROY_OZ_DEN = 10_000n;

/** 7-decimal scaling unit (10^7). */
export const SCALE_7 = STROOPS_PER_PI;

export type PegModelId =
  | "BASELINE_PI_PEG"
  | "GOLD_1MG_PEG"
  | "PI_COMPUTE_BASKET";

export type SimulationWindowDays = 30 | 60 | 90;

export type ScenarioRegime =
  | "NORMAL"
  | "VOLATILITY_SPIKE"
  | "ORACLE_STALE";

export interface ENetworkTelemetrySnapshot {
  /** Rolling 30-day SoloHost node uptime / SLA in bps (0..10_000n; 9_200n = 92.00% Uptime Shield). */
  nodeUptimeSlaBps: bigint;
  /** RPC relay port (31400-31409) utilization in bps (0..10_000n). */
  relayUtilBps: bigint;
  /** Mesh/ledger storage utilization in bps (0..10_000n). */
  storageUtilBps: bigint;
  /** P2P mesh bandwidth utilization in bps (0..10_000n). */
  bandwidthUtilBps: bigint;
  /** Swap fee velocity normalized to target (10_000n = 1.00x target epoch swap fee flow). */
  swapFeeVelocityBps: bigint;
  /** Escrow settlement fee velocity normalized to target (10_000n = 1.00x target escrow fee flow). */
  escrowFeeVelocityBps: bigint;
}

export interface ComputeBasketConfig {
  /** Pillar weights summing strictly to 10_000n bps. */
  uptimeWeightBps: bigint;
  infraUtilWeightBps: bigint;
  feeVelocityWeightBps: bigint;
  /** Infrastructure sub-weights summing strictly to 10_000n bps. */
  relaySubWeightBps: bigint;
  storageSubWeightBps: bigint;
  bandwidthSubWeightBps: bigint;
  /** Fee velocity sub-weights summing strictly to 10_000n bps. */
  swapFeeSubWeightBps: bigint;
  escrowFeeSubWeightBps: bigint;
  /** Normalization targets & SLA floors. */
  targetUptimeSlaBps: bigint;
  uptimeCircuitBreakerBps: bigint;
  targetInfraUtilBps: bigint;
  /** Elasticity damping around 10_000n (2_500n = 0.25x damping). */
  elasticityBetaBps: bigint;
  /** Hard governance corridor around baseline 0.001 Pi/mBZR (e.g., [8_500n, 11_500n] = +/-15%). */
  minBandBps: bigint;
  maxBandBps: bigint;
  /** Per-day maximum index step clamp in bps (e.g., 50n = +/-0.50%/day). */
  maxDailyStepBps: bigint;
}

export interface FeasibilitySimConfig {
  readonly scope: typeof TESTNET_SIM_SCOPE;
  /** Initial XAU/USD spot price in 7-decimal USD micro-units (e.g. $2,650.00 = 26_500_000_000n). */
  xauUsdE7: bigint;
  /** Base Pi/USD reference price in 7-decimal USD micro-units (e.g. $0.50 = 5_000_000n). */
  piUsdE7: bigint;
  /** Additional Pi/USD reference prices for sensitivity matrix (7-decimal USD micro-units). */
  piReferenceScenariosUsdE7: readonly bigint[];
  /** Additional XAU/USD spot levels for sensitivity matrix (7-decimal USD micro-units). */
  xauSpotScenariosUsdE7: readonly bigint[];
  /** Initial circulating mBZR in 10^7 subunits (default: 100,000,000 mBZR = 10% of 1B cap). */
  initialCirculatingMbzrSubunits: bigint;
  /** Initial collateralization ratio in bps (default: 11_000n = 1.1000x). */
  initialCollateralRatioBps: bigint;
  /** Daily mint quota cap in mBZR subunits (default: 5,000,000 mBZR). */
  dailyMintQuotaMbzrSubunits: bigint;
  /** Daily organic mint baseline in mBZR subunits (default: 600,000 mBZR). */
  baseDailyOrganicMintMbzrSubunits: bigint;
  /** Daily organic redemption baseline in mBZR subunits (default: 400,000 mBZR). */
  baseDailyOrganicRedeemMbzrSubunits: bigint;
  /** Daily swap volume baseline in Pi stroops (default: 2,500 Pi). */
  baseDailySwapVolumePiStroops: bigint;
  /** Daily escrow fee stream baseline in Pi stroops (default: 45 Pi). */
  baseDailyEscrowFeePiStroops: bigint;
  /** Swap fee in bps (read-only mirror of canonical 30 bps). */
  swapFeeBps: bigint;
  /** Melt/exit tariff in bps (read-only mirror of canonical 50 bps). */
  meltTariffBps: bigint;
  /** POL treasury share of fees in bps (read-only mirror of canonical 3,000 bps = 30%). */
  polFeeShareBps: bigint;
  /** Optional oracle staleness circuit-breaker threshold in hours (null = disabled). */
  oracleStaleCircuitBreakerHours: number | null;
  /** Pi-Compute Basket telemetry weighting & corridor configuration. */
  computeBasket: ComputeBasketConfig;
}

export interface ComputeBasketEvaluation {
  uptimeScoreBps: bigint;
  infraUtilScoreBps: bigint;
  feeVelocityScoreBps: bigint;
  rawCompositeIndexBps: bigint;
  dampedTargetIndexBps: bigint;
  clampedIndexBps: bigint;
  piStroopsPerMbzr: bigint;
  mbzrSubunitsPerPi: bigint;
}

export interface DailyEnvironmentFrame {
  day: number;
  trueXauUsdE7: bigint;
  truePiUsdE7: bigint;
  oracleXauUsdE7: bigint;
  oraclePiUsdE7: bigint;
  oracleStaleHours: number;
  trueTelemetry: ENetworkTelemetrySnapshot;
  reportedTelemetry: ENetworkTelemetrySnapshot;
  telemetryStaleHours: number;
  organicMintMbzrSubunits: bigint;
  organicRedeemMbzrSubunits: bigint;
  swapVolumePiStroops: bigint;
  escrowFeePiStroops: bigint;
}

export interface DailySimulationRecord {
  day: number;
  quotedPiStroopsPerMbzr: bigint;
  truePiStroopsPerMbzr: bigint;
  trueMbzrSubunitsPerPi: bigint;
  circulatingMbzrSubunits: bigint;
  vaultCollateralPiStroops: bigint;
  trueLiabilityPiStroops: bigint;
  quotedCrBps: bigint;
  trueCrBps: bigint;
  crBreached: boolean;
  mintHaltedByQuotedCr: boolean;
  oracleCircuitBreakerTriggered: boolean;
  arbToxicFlowPiDrainStroops: bigint;
  remainingSupplyHeadroomMbzrSubunits: bigint;
  implied1BCapPiStroops: bigint;
}

export interface ModelScenarioRunResult {
  model: PegModelId;
  modelLabel: string;
  windowDays: SimulationWindowDays;
  regime: ScenarioRegime;
  initialVaultPiStroops: bigint;
  initialCirculatingMbzrSubunits: bigint;
  initialCrBps: bigint;
  initialPiStroopsPerMbzr: bigint;
  minPiStroopsPerMbzr: bigint;
  maxPiStroopsPerMbzr: bigint;
  endPiStroopsPerMbzr: bigint;
  endMbzrSubunitsPerPi: bigint;
  minTrueCrBps: bigint;
  minTrueCrDay: number;
  endTrueCrBps: bigint;
  minQuotedCrBps: bigint;
  daysBelowCr1: number;
  firstCrBreachDay: number | null;
  peakCollateralDeficitPiStroops: bigint;
  endCollateralDeficitPiStroops: bigint;
  mintHaltDays: number;
  oracleCircuitBreakerDays: number;
  cumulativeToxicArbDrainPiStroops: bigint;
  cumulativePolFeesAddedPiStroops: bigint;
  endCirculatingMbzrSubunits: bigint;
  endRemainingHeadroomMbzrSubunits: bigint;
  startImplied1BCapPiStroops: bigint;
  peakImplied1BCapPiStroops: bigint;
  endImplied1BCapPiStroops: bigint;
  endImplied1BCapUsdE7: bigint;
  dailySeries: DailySimulationRecord[];
}

export interface PiPriceSensitivityRow {
  xauUsdE7: bigint;
  piUsdE7: bigint;
  usdPerMgGoldE7: bigint;
  goldPiStroopsPerMbzr: bigint;
  goldMbzrSubunitsPerPi: bigint;
  rateMultipleVsBaselineBps: bigint;
  requiredVaultPiFor100MAtCr110Stroops: bigint;
  implied1BCapPiStroops: bigint;
  implied1BCapUsdE7: bigint;
  brownfield110kPiVaultCrBps: bigint;
}

export interface CollateralTierBreakCondition {
  initialCrBps: bigint;
  goldMaxPiDropBps: bigint;
  goldPiBreakUsdE7: bigint;
  goldMaxXauRiseBps: bigint;
  goldXauBreakUsdE7: bigint;
  goldJointBreakPiDropGivenXauPlus15PctBps: bigint;
  goldMaxStaleMintMbzrAt25PctLagSubunits: bigint;
  computeBasketCanBreakCorridor: boolean;
  computeBasketRequiredIndexBpsToBreak: bigint;
  computeBasketMinDaysToBreakAtStepLimit: number | null;
  baselineCanBreakFromMarketShock: boolean;
}

export interface ExactBreakConditionReport {
  xauUsdE7: bigint;
  piUsdE7: bigint;
  usdPerMgGoldE7: bigint;
  goldParityPiUsdE7: bigint;
  oracleStaleMintArbTriggerBps: bigint;
  oracleStaleMeltArbTriggerBps: bigint;
  brownfieldExisting110kPiVaultCrUnderGoldBps: bigint;
  brownfieldDeficitPiStroopsUnderGold: bigint;
  tiers: CollateralTierBreakCondition[];
}

export interface RecommendationMatrixRow {
  dimension: string;
  baselinePiPeg: string;
  gold1MgPeg: string;
  piComputeBasket: string;
}

export interface FullFeasibilityReport {
  scope: typeof TESTNET_SIM_SCOPE;
  config: FeasibilitySimConfig;
  sensitivityMatrix: PiPriceSensitivityRow[];
  runs: ModelScenarioRunResult[];
  oracleCircuitBreakerComparison: ModelScenarioRunResult[];
  breakConditions: ExactBreakConditionReport;
  recommendationTable: RecommendationMatrixRow[];
}

// ============================================================================
// Pure BigInt Helpers & Formatting
// ============================================================================

export function ceilDiv(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw new Error(`ceilDiv denominator must be positive, got ${denominator.toString()}`);
  }
  if (numerator <= 0n) return 0n;
  return (numerator + denominator - 1n) / denominator;
}

export function clampBigInt(value: bigint, min: bigint, max: bigint): bigint {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function formatRatioBps(bps: bigint): string {
  const neg = bps < 0n;
  const abs = neg ? -bps : bps;
  const whole = abs / BPS_DENOMINATOR;
  const frac = (abs % BPS_DENOMINATOR).toString().padStart(4, "0");
  return `${neg ? "-" : ""}${whole.toString()}.${frac}x`;
}

export function formatBpsPct(bps: bigint): string {
  const neg = bps < 0n;
  const abs = neg ? -bps : bps;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${neg ? "-" : ""}${whole.toString()}.${frac}%`;
}

export function addThousandsSeparators(intStr: string): string {
  const neg = intStr.startsWith("-");
  const digits = neg ? intStr.slice(1) : intStr;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return neg ? `-${grouped}` : grouped;
}

export function formatScaled7(units: bigint, decimals = 7): string {
  const full = format7Decimals(units);
  const [whole, frac] = full.split(".");
  const groupedWhole = addThousandsSeparators(whole);
  if (decimals <= 0) return groupedWhole;
  return `${groupedWhole}.${frac.slice(0, Math.min(7, decimals))}`;
}

export function formatUsdE7(usdE7: bigint, decimals = 2): string {
  const neg = usdE7 < 0n;
  const abs = neg ? -usdE7 : usdE7;
  return `${neg ? "-" : ""}$${formatScaled7(abs, decimals)}`;
}

// ============================================================================
// Default Configuration Builders
// ============================================================================

export function createDefaultComputeBasketConfig(): ComputeBasketConfig {
  return {
    uptimeWeightBps: 3_500n, // 35.00%
    infraUtilWeightBps: 3_500n, // 35.00%
    feeVelocityWeightBps: 3_000n, // 30.00%
    relaySubWeightBps: 4_000n, // 40.00% of infra
    storageSubWeightBps: 3_000n, // 30.00% of infra
    bandwidthSubWeightBps: 3_000n, // 30.00% of infra
    swapFeeSubWeightBps: 5_000n, // 50.00% of fee velocity
    escrowFeeSubWeightBps: 5_000n, // 50.00% of fee velocity
    targetUptimeSlaBps: 9_200n, // 92.00% Uptime Shield
    uptimeCircuitBreakerBps: 8_500n, // 85.00% circuit breaker floor
    targetInfraUtilBps: 6_500n, // 65.00% balanced target load
    elasticityBetaBps: 2_500n, // 0.25x damping
    minBandBps: 8_500n, // 0.8500x (-15%)
    maxBandBps: 11_500n, // 1.1500x (+15%)
    maxDailyStepBps: 50n, // +/-0.50%/day step limit
  };
}

export function createDefaultFeasibilityConfig(
  overrides: Partial<FeasibilitySimConfig> = {}
): FeasibilitySimConfig {
  const xauUsdE7 = overrides.xauUsdE7 ?? parseDecimalTo7Decimals("2650.00");
  const piUsdE7 = overrides.piUsdE7 ?? parseDecimalTo7Decimals("0.50");
  const parityPiUsdE7 = computeGoldParityPiUsdE7(xauUsdE7);

  return {
    scope: TESTNET_SIM_SCOPE,
    xauUsdE7,
    piUsdE7,
    piReferenceScenariosUsdE7: overrides.piReferenceScenariosUsdE7 ?? [
      parseDecimalTo7Decimals("0.10"),
      parseDecimalTo7Decimals("0.25"),
      parseDecimalTo7Decimals("0.50"),
      parseDecimalTo7Decimals("1.00"),
      parseDecimalTo7Decimals("2.50"),
      parseDecimalTo7Decimals("10.00"),
      parityPiUsdE7,
    ],
    xauSpotScenariosUsdE7: overrides.xauSpotScenariosUsdE7 ?? [
      parseDecimalTo7Decimals("2200.00"),
      parseDecimalTo7Decimals("2650.00"),
      parseDecimalTo7Decimals("3000.00"),
      parseDecimalTo7Decimals("3500.00"),
      parseDecimalTo7Decimals("4000.00"),
    ],
    initialCirculatingMbzrSubunits:
      overrides.initialCirculatingMbzrSubunits ?? 100_000_000n * SUBUNITS_PER_MBZR,
    initialCollateralRatioBps: overrides.initialCollateralRatioBps ?? 11_000n, // 1.1000x
    dailyMintQuotaMbzrSubunits:
      overrides.dailyMintQuotaMbzrSubunits ?? 5_000_000n * SUBUNITS_PER_MBZR,
    baseDailyOrganicMintMbzrSubunits:
      overrides.baseDailyOrganicMintMbzrSubunits ?? 600_000n * SUBUNITS_PER_MBZR,
    baseDailyOrganicRedeemMbzrSubunits:
      overrides.baseDailyOrganicRedeemMbzrSubunits ?? 400_000n * SUBUNITS_PER_MBZR,
    baseDailySwapVolumePiStroops:
      overrides.baseDailySwapVolumePiStroops ?? 2_500n * STROOPS_PER_PI,
    baseDailyEscrowFeePiStroops:
      overrides.baseDailyEscrowFeePiStroops ?? 45n * STROOPS_PER_PI,
    swapFeeBps: overrides.swapFeeBps ?? SWAP_FEE_BPS, // 30 bps
    meltTariffBps: overrides.meltTariffBps ?? MELT_TARIFF_BPS, // 50 bps
    polFeeShareBps: overrides.polFeeShareBps ?? POL_SHARE_BPS, // 3,000 bps (30%)
    oracleStaleCircuitBreakerHours:
      overrides.oracleStaleCircuitBreakerHours !== undefined
        ? overrides.oracleStaleCircuitBreakerHours
        : null,
    computeBasket: overrides.computeBasket ?? createDefaultComputeBasketConfig(),
  };
}

export function validateComputeBasketConfig(cfg: ComputeBasketConfig): void {
  const pillarSum =
    cfg.uptimeWeightBps + cfg.infraUtilWeightBps + cfg.feeVelocityWeightBps;
  if (pillarSum !== BPS_DENOMINATOR) {
    throw new Error(
      `Compute basket pillar weights must sum to ${BPS_DENOMINATOR.toString()} bps, got ${pillarSum.toString()}.`
    );
  }
  const infraSum =
    cfg.relaySubWeightBps + cfg.storageSubWeightBps + cfg.bandwidthSubWeightBps;
  if (infraSum !== BPS_DENOMINATOR) {
    throw new Error(
      `Compute basket infra sub-weights must sum to ${BPS_DENOMINATOR.toString()} bps, got ${infraSum.toString()}.`
    );
  }
  const feeSum = cfg.swapFeeSubWeightBps + cfg.escrowFeeSubWeightBps;
  if (feeSum !== BPS_DENOMINATOR) {
    throw new Error(
      `Compute basket fee velocity sub-weights must sum to ${BPS_DENOMINATOR.toString()} bps, got ${feeSum.toString()}.`
    );
  }
  if (cfg.minBandBps <= 0n || cfg.minBandBps > cfg.maxBandBps) {
    throw new Error("Compute basket corridor bounds [minBandBps, maxBandBps] are invalid.");
  }
}

// ============================================================================
// 1. Digital Gold (1 mBZR = 1 mg XAU) Exact 7-Decimal BigInt Math
// ============================================================================

/** Exact USD value of 1 mg of gold in 7-decimal USD micro-units. */
export function computeUsdPerMgGoldE7(xauUsdE7: bigint): bigint {
  if (xauUsdE7 <= 0n) {
    throw new Error(`XAU/USD spot must be positive, got ${xauUsdE7.toString()}`);
  }
  return (xauUsdE7 * MG_PER_TROY_OZ_DEN) / MG_PER_TROY_OZ_NUM;
}

/** Exact Pi/USD price (7-decimal USD) at which 1 mg XAU equals baseline 0.001 Pi (1 Pi = 1,000 mBZR = 1g XAU). */
export function computeGoldParityPiUsdE7(xauUsdE7: bigint): bigint {
  if (xauUsdE7 <= 0n) {
    throw new Error(`XAU/USD spot must be positive, got ${xauUsdE7.toString()}`);
  }
  return (xauUsdE7 * PEG_MBZR_PER_PI * MG_PER_TROY_OZ_DEN) / MG_PER_TROY_OZ_NUM;
}

/** Implied Pi stroops per 1.0000000 mBZR under 1 mBZR = 1 mg XAU. */
export function computeGoldImpliedPiStroopsPerMbzr(
  xauUsdE7: bigint,
  piUsdE7: bigint
): bigint {
  if (xauUsdE7 <= 0n || piUsdE7 <= 0n) {
    throw new Error("XAU/USD and Pi/USD prices must be strictly positive.");
  }
  return (
    (xauUsdE7 * MG_PER_TROY_OZ_DEN * STROOPS_PER_PI) /
    (MG_PER_TROY_OZ_NUM * piUsdE7)
  );
}

/** Implied mBZR subunits per 1.0000000 Pi under 1 mBZR = 1 mg XAU. */
export function computeGoldMbzrSubunitsPerPi(
  xauUsdE7: bigint,
  piUsdE7: bigint
): bigint {
  if (xauUsdE7 <= 0n || piUsdE7 <= 0n) {
    throw new Error("XAU/USD and Pi/USD prices must be strictly positive.");
  }
  return (
    (piUsdE7 * MG_PER_TROY_OZ_NUM * SUBUNITS_PER_MBZR) /
    (xauUsdE7 * MG_PER_TROY_OZ_DEN)
  );
}

/**
 * Exact conservative (ceiling-rounded) L1 Pi liability in stroops for circulating mBZR
 * under 1 mBZR = 1 mg XAU, avoiding intermediate stroop truncation.
 */
export function computeGoldLiabilityPiStroops(
  circulatingMbzrSubunits: bigint,
  xauUsdE7: bigint,
  piUsdE7: bigint
): bigint {
  if (circulatingMbzrSubunits <= 0n) return 0n;
  if (xauUsdE7 <= 0n || piUsdE7 <= 0n) {
    throw new Error("XAU/USD and Pi/USD prices must be strictly positive.");
  }
  return ceilDiv(
    circulatingMbzrSubunits * xauUsdE7 * MG_PER_TROY_OZ_DEN,
    MG_PER_TROY_OZ_NUM * piUsdE7
  );
}

/** Convert mBZR subunits to Pi stroops at exact gold spot (floor-rounded for payouts/deposits). */
export function convertMbzrToPiStroopsAtGoldSpot(
  mbzrSubunits: bigint,
  xauUsdE7: bigint,
  piUsdE7: bigint
): bigint {
  if (mbzrSubunits <= 0n) return 0n;
  return (
    (mbzrSubunits * xauUsdE7 * MG_PER_TROY_OZ_DEN) /
    (MG_PER_TROY_OZ_NUM * piUsdE7)
  );
}

// ============================================================================
// 2. Pi-Compute Basket (Normalized E-Network Telemetry) Exact BigInt Math
// ============================================================================

/**
 * Evaluate the Pi-Compute Basket composite index from normalized E-Network telemetry:
 * 1. Node Uptime / SLA (piecewise around 85% circuit breaker and 92% Uptime Shield)
 * 2. Relay / Storage / Bandwidth utilization (normalized to 65% balanced target)
 * 3. Swap / Escrow fee velocity (normalized to 1.00x target velocity)
 * Applies elasticity damping, governance corridor [minBandBps, maxBandBps], and daily step clamp.
 */
export function evaluateComputeBasketIndex(
  telemetry: ENetworkTelemetrySnapshot,
  cfg: ComputeBasketConfig,
  previousIndexBps?: bigint
): ComputeBasketEvaluation {
  validateComputeBasketConfig(cfg);

  const uptime = clampBigInt(telemetry.nodeUptimeSlaBps, 0n, BPS_DENOMINATOR);
  let uptimeScoreBps: bigint;
  if (uptime < cfg.uptimeCircuitBreakerBps) {
    // Steep penalty below 85% SLA circuit breaker (0..7_500 bps)
    uptimeScoreBps = (uptime * 7_500n) / cfg.uptimeCircuitBreakerBps;
  } else if (uptime <= cfg.targetUptimeSlaBps) {
    // Linear ramp 85% -> 92% maps 7,500 -> 10,000 bps
    const span = cfg.targetUptimeSlaBps - cfg.uptimeCircuitBreakerBps;
    uptimeScoreBps =
      span > 0n
        ? 7_500n + ((uptime - cfg.uptimeCircuitBreakerBps) * 2_500n) / span
        : BPS_DENOMINATOR;
  } else {
    // Modest shield premium above 92% up to 100% -> 11,000 bps
    const upperSpan = BPS_DENOMINATOR - cfg.targetUptimeSlaBps;
    uptimeScoreBps =
      upperSpan > 0n
        ? BPS_DENOMINATOR + ((uptime - cfg.targetUptimeSlaBps) * 1_000n) / upperSpan
        : BPS_DENOMINATOR;
  }

  const relay = clampBigInt(telemetry.relayUtilBps, 0n, BPS_DENOMINATOR);
  const storage = clampBigInt(telemetry.storageUtilBps, 0n, BPS_DENOMINATOR);
  const bandwidth = clampBigInt(telemetry.bandwidthUtilBps, 0n, BPS_DENOMINATOR);
  const weightedInfraUtilBps =
    (relay * cfg.relaySubWeightBps +
      storage * cfg.storageSubWeightBps +
      bandwidth * cfg.bandwidthSubWeightBps) /
    BPS_DENOMINATOR;

  const infraUtilScoreBps = clampBigInt(
    (weightedInfraUtilBps * BPS_DENOMINATOR) / cfg.targetInfraUtilBps,
    5_000n,
    15_000n
  );

  const swapVel = clampBigInt(telemetry.swapFeeVelocityBps, 0n, 30_000n);
  const escrowVel = clampBigInt(telemetry.escrowFeeVelocityBps, 0n, 30_000n);
  const feeVelocityScoreBps = clampBigInt(
    (swapVel * cfg.swapFeeSubWeightBps + escrowVel * cfg.escrowFeeSubWeightBps) /
      BPS_DENOMINATOR,
    5_000n,
    15_000n
  );

  const rawCompositeIndexBps =
    (uptimeScoreBps * cfg.uptimeWeightBps +
      infraUtilScoreBps * cfg.infraUtilWeightBps +
      feeVelocityScoreBps * cfg.feeVelocityWeightBps) /
    BPS_DENOMINATOR;

  // Apply elasticity damping around 10,000 bps baseline
  const deltaFromPar = rawCompositeIndexBps - BPS_DENOMINATOR;
  const dampedTargetIndexBps =
    BPS_DENOMINATOR + (deltaFromPar * cfg.elasticityBetaBps) / BPS_DENOMINATOR;

  // Hard corridor clamp
  let clampedIndexBps = clampBigInt(
    dampedTargetIndexBps,
    cfg.minBandBps,
    cfg.maxBandBps
  );

  // Per-day rate-of-change clamp
  if (previousIndexBps !== undefined) {
    const upper = previousIndexBps + cfg.maxDailyStepBps;
    const lower =
      previousIndexBps > cfg.maxDailyStepBps
        ? previousIndexBps - cfg.maxDailyStepBps
        : cfg.minBandBps;
    clampedIndexBps = clampBigInt(
      clampedIndexBps,
      lower > cfg.minBandBps ? lower : cfg.minBandBps,
      upper < cfg.maxBandBps ? upper : cfg.maxBandBps
    );
  }

  const piStroopsPerMbzr =
    (PI_STROOPS_PER_MBZR * clampedIndexBps) / BPS_DENOMINATOR;
  const mbzrSubunitsPerPi =
    (PEG_MBZR_PER_PI * SUBUNITS_PER_MBZR * BPS_DENOMINATOR) / clampedIndexBps;

  return {
    uptimeScoreBps,
    infraUtilScoreBps,
    feeVelocityScoreBps,
    rawCompositeIndexBps,
    dampedTargetIndexBps,
    clampedIndexBps,
    piStroopsPerMbzr,
    mbzrSubunitsPerPi,
  };
}

export function computeBasketLiabilityPiStroops(
  circulatingMbzrSubunits: bigint,
  indexBps: bigint
): bigint {
  if (circulatingMbzrSubunits <= 0n) return 0n;
  return ceilDiv(
    circulatingMbzrSubunits * indexBps,
    PEG_MBZR_PER_PI * BPS_DENOMINATOR
  );
}

// ============================================================================
// 3. Deterministic 30 / 60 / 90-Day Market & Telemetry Trajectory Generator
// ============================================================================

/** Deterministic integer wave in [-amplitudeBps, +amplitudeBps] using exact integer triangle wave. */
function triangleWaveBps(day: number, periodDays: number, amplitudeBps: bigint): bigint {
  const phase = ((day % periodDays) + periodDays) % periodDays;
  const half = periodDays / 2;
  const quarter = periodDays / 4;
  let scaled: number;
  if (phase < quarter) {
    scaled = phase / quarter;
  } else if (phase < half + quarter) {
    scaled = 1 - (2 * (phase - quarter)) / half;
  } else {
    scaled = -1 + (phase - (half + quarter)) / quarter;
  }
  return BigInt(Math.round(scaled * Number(amplitudeBps)));
}

function applyMultiplierBps(base: bigint, multBps: bigint): bigint {
  const safeMult = multBps > 500n ? multBps : 500n;
  return (base * safeMult) / BPS_DENOMINATOR;
}

export function generateDeterministicScenarioFrames(
  config: FeasibilitySimConfig,
  windowDays: SimulationWindowDays,
  regime: ScenarioRegime
): DailyEnvironmentFrame[] {
  const frames: DailyEnvironmentFrame[] = [];

  let lastFreshXau = config.xauUsdE7;
  let lastFreshPi = config.piUsdE7;
  let lastFreshTelemetry: ENetworkTelemetrySnapshot = {
    nodeUptimeSlaBps: 9_400n,
    relayUtilBps: 6_500n,
    storageUtilBps: 6_500n,
    bandwidthUtilBps: 6_500n,
    swapFeeVelocityBps: 10_000n,
    escrowFeeVelocityBps: 10_000n,
  };

  for (let day = 1; day <= windowDays; day += 1) {
    let xauMultBps = BPS_DENOMINATOR;
    let piMultBps = BPS_DENOMINATOR;
    let oracleStaleHours = 0;
    let telemetryStaleHours = 0;

    let nodeUptimeSlaBps = 9_450n;
    let relayUtilBps = 6_600n;
    let storageUtilBps = 6_500n;
    let bandwidthUtilBps = 6_550n;
    let swapFeeVelocityBps = 10_200n;
    let escrowFeeVelocityBps = 10_100n;

    let organicMintMultBps = 10_000n;
    let organicRedeemMultBps = 10_000n;
    let swapVolMultBps = 10_000n;
    let escrowFeeMultBps = 10_000n;

    if (regime === "NORMAL") {
      // Mild gold macro drift (+3.6% annualized -> +1 bps/day) + gentle oscillation (+/-1.8%)
      const xauWave = triangleWaveBps(day, 28, 180n);
      xauMultBps = BPS_DENOMINATOR + BigInt(day) + xauWave;

      // Mild Pi/USD range-bound oscillation (+/-6.0%)
      const piWave = triangleWaveBps(day + 4, 24, 600n);
      piMultBps = BPS_DENOMINATOR + piWave;

      // Healthy E-Network telemetry around target SLA & utilization
      const telWave = triangleWaveBps(day, 20, 400n);
      nodeUptimeSlaBps = clampBigInt(9_450n + telWave / 2n, 9_200n, 9_850n);
      relayUtilBps = clampBigInt(6_600n + telWave, 5_500n, 7_600n);
      storageUtilBps = clampBigInt(6_450n + telWave / 2n, 5_800n, 7_200n);
      bandwidthUtilBps = clampBigInt(6_550n + telWave, 5_600n, 7_500n);
      swapFeeVelocityBps = clampBigInt(10_200n + telWave * 2n, 8_500n, 12_000n);
      escrowFeeVelocityBps = clampBigInt(10_100n + telWave, 9_000n, 11_500n);
    } else if (regime === "VOLATILITY_SPIKE") {
      // Crypto risk-off (-45% Pi drawdown) paired with safe-haven gold rally (+18% XAU)
      // Primary shock window: days 8..22; secondary aftershock in 60d/90d (days 44..56, 74..84)
      let stressIntensityBps = 0n; // 0..10_000n
      if (day >= 8 && day <= 15) {
        stressIntensityBps = BigInt(day - 7) * 1_250n; // ramps to 10_000n at day 15
      } else if (day > 15 && day <= 22) {
        stressIntensityBps = 10_000n - BigInt(day - 15) * 900n;
      } else if (day > 22 && day <= 30) {
        stressIntensityBps = 3_700n - BigInt(day - 22) * 250n;
      } else if (day >= 44 && day <= 50) {
        stressIntensityBps = 2_000n + BigInt(day - 43) * 1_100n; // secondary shock up to 9,700
      } else if (day > 50 && day <= 60) {
        stressIntensityBps = 9_700n - BigInt(day - 50) * 650n;
      } else if (day >= 74 && day <= 80) {
        stressIntensityBps = 3_000n + BigInt(day - 73) * 1_000n; // tertiary shock up to 10,000
      } else if (day > 80) {
        stressIntensityBps = 10_000n - BigInt(day - 80) * 500n;
      } else {
        stressIntensityBps = 1_500n;
      }
      stressIntensityBps = clampBigInt(stressIntensityBps, 0n, BPS_DENOMINATOR);

      const xauJitter = triangleWaveBps(day, 12, 220n);
      const piJitter = triangleWaveBps(day + 2, 10, 450n);

      // XAU rallies up to +18% at peak stress; Pi drops up to -45% at peak stress
      xauMultBps =
        BPS_DENOMINATOR + (1_800n * stressIntensityBps) / BPS_DENOMINATOR + xauJitter;
      piMultBps =
        BPS_DENOMINATOR - (4_500n * stressIntensityBps) / BPS_DENOMINATOR + piJitter;

      // E-Network stress: congestion spikes relay/bandwidth & fee velocity; brief uptime dip to ~88.5%
      nodeUptimeSlaBps = clampBigInt(
        9_500n - (650n * stressIntensityBps) / BPS_DENOMINATOR,
        8_650n,
        9_800n
      );
      relayUtilBps = clampBigInt(
        6_500n + (2_800n * stressIntensityBps) / BPS_DENOMINATOR,
        5_500n,
        9_500n
      );
      storageUtilBps = clampBigInt(
        6_500n + (1_600n * stressIntensityBps) / BPS_DENOMINATOR,
        5_500n,
        8_800n
      );
      bandwidthUtilBps = clampBigInt(
        6_500n + (2_700n * stressIntensityBps) / BPS_DENOMINATOR,
        5_500n,
        9_500n
      );
      swapFeeVelocityBps = clampBigInt(
        10_000n + (9_500n * stressIntensityBps) / BPS_DENOMINATOR,
        8_000n,
        22_000n
      );
      escrowFeeVelocityBps = clampBigInt(
        10_000n + (5_000n * stressIntensityBps) / BPS_DENOMINATOR,
        8_000n,
        18_000n
      );

      // Elevated redemption pressure & swap churn during panic
      organicMintMultBps = 7_000n;
      organicRedeemMultBps =
        10_000n + (18_000n * stressIntensityBps) / BPS_DENOMINATOR;
      swapVolMultBps = 10_000n + (14_000n * stressIntensityBps) / BPS_DENOMINATOR;
      escrowFeeMultBps = 10_000n + (4_000n * stressIntensityBps) / BPS_DENOMINATOR;
    } else {
      // ORACLE_STALE regime:
      // Outage #1 (days 10-12, 72h freeze): Pi drops -25%, XAU rises +8% -> stale oracle underprices mBZR -> toxic mint arb
      // Outage #2 (days 41-43, 72h freeze): Pi snaps +22%, XAU drops -5% -> stale oracle overprices mBZR -> toxic melt arb
      // Outage #3 (days 71-73, 72h freeze): Pi drops -30%, XAU rises +10% -> severe toxic mint arb + mark-to-market crash
      const isOutage1 = day >= 10 && day <= 12;
      const isOutage2 = day >= 41 && day <= 43;
      const isOutage3 = day >= 71 && day <= 73;

      if (isOutage1) {
        const step = BigInt(day - 9); // 1, 2, 3
        oracleStaleHours = Number(step) * 24;
        telemetryStaleHours = Number(step) * 24;
        piMultBps = BPS_DENOMINATOR - step * 833n; // down to -25%
        xauMultBps = BPS_DENOMINATOR + step * 267n; // up to +8%
        nodeUptimeSlaBps = 9_450n - step * 250n; // dips to 87% during outage
        relayUtilBps = 6_500n - step * 600n;
        storageUtilBps = 6_500n - step * 300n;
        bandwidthUtilBps = 6_500n - step * 600n;
        swapFeeVelocityBps = 10_000n - step * 1_200n;
        escrowFeeVelocityBps = 10_000n - step * 1_000n;
      } else if (day > 12 && day < 41) {
        // Post-outage partial recovery then drift
        const recovery = BigInt(Math.min(day - 12, 10));
        piMultBps = 7_500n + recovery * 180n + triangleWaveBps(day, 16, 300n);
        xauMultBps = 10_800n - recovery * 40n + triangleWaveBps(day, 20, 150n);
        nodeUptimeSlaBps = 9_300n;
        relayUtilBps = 6_700n;
        storageUtilBps = 6_600n;
        bandwidthUtilBps = 6_700n;
        swapFeeVelocityBps = 10_500n;
        escrowFeeVelocityBps = 10_300n;
      } else if (isOutage2) {
        const step = BigInt(day - 40); // 1, 2, 3
        oracleStaleHours = Number(step) * 24;
        telemetryStaleHours = Number(step) * 24;
        // Sharp Pi rally +22% from pre-outage level while oracle is frozen
        piMultBps = 9_300n + step * 733n;
        xauMultBps = 10_400n - step * 167n;
        nodeUptimeSlaBps = 9_500n + step * 100n;
        relayUtilBps = 6_700n + step * 700n;
        storageUtilBps = 6_600n + step * 400n;
        bandwidthUtilBps = 6_700n + step * 700n;
        swapFeeVelocityBps = 10_500n + step * 1_800n;
        escrowFeeVelocityBps = 10_300n + step * 1_200n;
      } else if (day > 43 && day < 71) {
        const settle = BigInt(Math.min(day - 43, 12));
        piMultBps = 11_500n - settle * 125n + triangleWaveBps(day, 16, 350n);
        xauMultBps = 9_900n + settle * 40n + triangleWaveBps(day, 20, 150n);
        nodeUptimeSlaBps = 9_400n;
        relayUtilBps = 6_800n;
        storageUtilBps = 6_600n;
        bandwidthUtilBps = 6_800n;
        swapFeeVelocityBps = 10_600n;
        escrowFeeVelocityBps = 10_400n;
      } else if (isOutage3) {
        const step = BigInt(day - 70); // 1, 2, 3
        oracleStaleHours = Number(step) * 24;
        telemetryStaleHours = Number(step) * 24;
        piMultBps = 10_000n - step * 1_000n; // -30% drop during freeze
        xauMultBps = 10_400n + step * 333n; // +10% gold jump during freeze
        nodeUptimeSlaBps = 9_400n - step * 300n;
        relayUtilBps = 6_800n - step * 700n;
        storageUtilBps = 6_600n - step * 350n;
        bandwidthUtilBps = 6_800n - step * 700n;
        swapFeeVelocityBps = 10_600n - step * 1_500n;
        escrowFeeVelocityBps = 10_400n - step * 1_100n;
      } else {
        const wave = triangleWaveBps(day, 20, 250n);
        piMultBps = (day >= 74 ? 7_200n : BPS_DENOMINATOR) + wave;
        xauMultBps = (day >= 74 ? 11_400n : BPS_DENOMINATOR) + wave / 2n;
      }
    }

    const trueXauUsdE7 = applyMultiplierBps(config.xauUsdE7, xauMultBps);
    const truePiUsdE7 = applyMultiplierBps(config.piUsdE7, piMultBps);
    const trueTelemetry: ENetworkTelemetrySnapshot = {
      nodeUptimeSlaBps: clampBigInt(nodeUptimeSlaBps, 0n, BPS_DENOMINATOR),
      relayUtilBps: clampBigInt(relayUtilBps, 0n, BPS_DENOMINATOR),
      storageUtilBps: clampBigInt(storageUtilBps, 0n, BPS_DENOMINATOR),
      bandwidthUtilBps: clampBigInt(bandwidthUtilBps, 0n, BPS_DENOMINATOR),
      swapFeeVelocityBps: clampBigInt(swapFeeVelocityBps, 0n, 30_000n),
      escrowFeeVelocityBps: clampBigInt(escrowFeeVelocityBps, 0n, 30_000n),
    };

    const oracleXauUsdE7 = oracleStaleHours > 0 ? lastFreshXau : trueXauUsdE7;
    const oraclePiUsdE7 = oracleStaleHours > 0 ? lastFreshPi : truePiUsdE7;
    const reportedTelemetry =
      telemetryStaleHours > 0 ? lastFreshTelemetry : trueTelemetry;

    if (oracleStaleHours === 0) {
      lastFreshXau = trueXauUsdE7;
      lastFreshPi = truePiUsdE7;
    }
    if (telemetryStaleHours === 0) {
      lastFreshTelemetry = trueTelemetry;
    }

    frames.push({
      day,
      trueXauUsdE7,
      truePiUsdE7,
      oracleXauUsdE7,
      oraclePiUsdE7,
      oracleStaleHours,
      trueTelemetry,
      reportedTelemetry,
      telemetryStaleHours,
      organicMintMbzrSubunits:
        (config.baseDailyOrganicMintMbzrSubunits * organicMintMultBps) /
        BPS_DENOMINATOR,
      organicRedeemMbzrSubunits:
        (config.baseDailyOrganicRedeemMbzrSubunits * organicRedeemMultBps) /
        BPS_DENOMINATOR,
      swapVolumePiStroops:
        (config.baseDailySwapVolumePiStroops * swapVolMultBps) / BPS_DENOMINATOR,
      escrowFeePiStroops:
        (config.baseDailyEscrowFeePiStroops * escrowFeeMultBps) / BPS_DENOMINATOR,
    });
  }

  return frames;
}

// ============================================================================
// 4. Core Model Simulator (Baseline vs. Gold 1mg vs. Pi-Compute Basket)
// ============================================================================

export function getModelLabel(model: PegModelId): string {
  switch (model) {
    case "BASELINE_PI_PEG":
      return "Baseline (1 Pi = 1,000 mBZR)";
    case "GOLD_1MG_PEG":
      return "Digital Gold (1 mBZR = 1 mg XAU)";
    case "PI_COMPUTE_BASKET":
      return "Pi-Compute Basket (E-Network Telemetry)";
  }
}

export function simulateModelScenario(
  config: FeasibilitySimConfig,
  model: PegModelId,
  windowDays: SimulationWindowDays,
  regime: ScenarioRegime,
  precomputedFrames?: DailyEnvironmentFrame[]
): ModelScenarioRunResult {
  const frames =
    precomputedFrames ??
    generateDeterministicScenarioFrames(config, windowDays, regime);

  let circulating = config.initialCirculatingMbzrSubunits;

  // Initial liability & starting vault Pi collateral at identical initialCollateralRatioBps
  let initialPiStroopsPerMbzr: bigint;
  let initialLiabilityPiStroops: bigint;
  let prevQuotedBasketIndexBps = BPS_DENOMINATOR;
  let prevTrueBasketIndexBps = BPS_DENOMINATOR;

  if (model === "BASELINE_PI_PEG") {
    initialPiStroopsPerMbzr = PI_STROOPS_PER_MBZR;
    initialLiabilityPiStroops = ceilDiv(circulating, PEG_MBZR_PER_PI);
  } else if (model === "GOLD_1MG_PEG") {
    initialPiStroopsPerMbzr = computeGoldImpliedPiStroopsPerMbzr(
      config.xauUsdE7,
      config.piUsdE7
    );
    initialLiabilityPiStroops = computeGoldLiabilityPiStroops(
      circulating,
      config.xauUsdE7,
      config.piUsdE7
    );
  } else {
    initialPiStroopsPerMbzr = PI_STROOPS_PER_MBZR;
    initialLiabilityPiStroops = computeBasketLiabilityPiStroops(
      circulating,
      BPS_DENOMINATOR
    );
  }

  let vaultPi = ceilDiv(
    initialLiabilityPiStroops * config.initialCollateralRatioBps,
    BPS_DENOMINATOR
  );
  const initialVaultPiStroops = vaultPi;
  const startImplied1BCapPiStroops =
    model === "GOLD_1MG_PEG"
      ? computeGoldLiabilityPiStroops(
          MAX_SUPPLY_MBZR_SUBUNITS,
          config.xauUsdE7,
          config.piUsdE7
        )
      : model === "PI_COMPUTE_BASKET"
        ? computeBasketLiabilityPiStroops(MAX_SUPPLY_MBZR_SUBUNITS, BPS_DENOMINATOR)
        : MAX_SUPPLY_MBZR_SUBUNITS / PEG_MBZR_PER_PI;

  let minPiStroopsPerMbzr = initialPiStroopsPerMbzr;
  let maxPiStroopsPerMbzr = initialPiStroopsPerMbzr;
  let endPiStroopsPerMbzr = initialPiStroopsPerMbzr;
  let endMbzrSubunitsPerPi =
    model === "GOLD_1MG_PEG"
      ? computeGoldMbzrSubunitsPerPi(config.xauUsdE7, config.piUsdE7)
      : PEG_MBZR_PER_PI * SUBUNITS_PER_MBZR;

  let minTrueCrBps = config.initialCollateralRatioBps;
  let minTrueCrDay = 0;
  let endTrueCrBps = config.initialCollateralRatioBps;
  let minQuotedCrBps = config.initialCollateralRatioBps;
  let daysBelowCr1 = 0;
  let firstCrBreachDay: number | null = null;
  let peakCollateralDeficitPiStroops = 0n;
  let endCollateralDeficitPiStroops = 0n;
  let mintHaltDays = 0;
  let oracleCircuitBreakerDays = 0;
  let cumulativeToxicArbDrainPiStroops = 0n;
  let cumulativePolFeesAddedPiStroops = 0n;
  let peakImplied1BCapPiStroops = startImplied1BCapPiStroops;
  let endImplied1BCapPiStroops = startImplied1BCapPiStroops;

  const dailySeries: DailySimulationRecord[] = [];

  for (const frame of frames) {
    let quotedRate: bigint;
    let trueRate: bigint;
    let trueMbzrPerPi: bigint;
    let currentTrueBasketIndexBps = BPS_DENOMINATOR;
    let currentQuotedBasketIndexBps = BPS_DENOMINATOR;

    if (model === "BASELINE_PI_PEG") {
      quotedRate = PI_STROOPS_PER_MBZR;
      trueRate = PI_STROOPS_PER_MBZR;
      trueMbzrPerPi = PEG_MBZR_PER_PI * SUBUNITS_PER_MBZR;
    } else if (model === "GOLD_1MG_PEG") {
      quotedRate = computeGoldImpliedPiStroopsPerMbzr(
        frame.oracleXauUsdE7,
        frame.oraclePiUsdE7
      );
      trueRate = computeGoldImpliedPiStroopsPerMbzr(
        frame.trueXauUsdE7,
        frame.truePiUsdE7
      );
      trueMbzrPerPi = computeGoldMbzrSubunitsPerPi(
        frame.trueXauUsdE7,
        frame.truePiUsdE7
      );
    } else {
      const trueEval = evaluateComputeBasketIndex(
        frame.trueTelemetry,
        config.computeBasket,
        prevTrueBasketIndexBps
      );
      const quotedEval = evaluateComputeBasketIndex(
        frame.reportedTelemetry,
        config.computeBasket,
        prevQuotedBasketIndexBps
      );
      prevTrueBasketIndexBps = trueEval.clampedIndexBps;
      prevQuotedBasketIndexBps = quotedEval.clampedIndexBps;
      currentTrueBasketIndexBps = trueEval.clampedIndexBps;
      currentQuotedBasketIndexBps = quotedEval.clampedIndexBps;
      trueRate = trueEval.piStroopsPerMbzr;
      quotedRate = quotedEval.piStroopsPerMbzr;
      trueMbzrPerPi = trueEval.mbzrSubunitsPerPi;
    }

    const computeLiability = (supplySubunits: bigint, useQuoted: boolean): bigint => {
      if (model === "BASELINE_PI_PEG") {
        return ceilDiv(supplySubunits, PEG_MBZR_PER_PI);
      }
      if (model === "GOLD_1MG_PEG") {
        return computeGoldLiabilityPiStroops(
          supplySubunits,
          useQuoted ? frame.oracleXauUsdE7 : frame.trueXauUsdE7,
          useQuoted ? frame.oraclePiUsdE7 : frame.truePiUsdE7
        );
      }
      return computeBasketLiabilityPiStroops(
        supplySubunits,
        useQuoted ? currentQuotedBasketIndexBps : currentTrueBasketIndexBps
      );
    };

    const convertAtQuoted = (mbzrSubunits: bigint): bigint => {
      if (mbzrSubunits <= 0n) return 0n;
      if (model === "BASELINE_PI_PEG") {
        return mbzrSubunits / PEG_MBZR_PER_PI;
      }
      if (model === "GOLD_1MG_PEG") {
        return convertMbzrToPiStroopsAtGoldSpot(
          mbzrSubunits,
          frame.oracleXauUsdE7,
          frame.oraclePiUsdE7
        );
      }
      return (
        (mbzrSubunits * currentQuotedBasketIndexBps) /
        (PEG_MBZR_PER_PI * BPS_DENOMINATOR)
      );
    };

    // Check quoted CR before processing day's mints (protocol only sees its oracle/telemetry!)
    const preQuotedLiability = computeLiability(circulating, true);
    const preQuotedCrBps =
      preQuotedLiability > 0n
        ? (vaultPi * BPS_DENOMINATOR) / preQuotedLiability
        : MIN_COLLATERAL_RATIO_BPS;

    const mintHaltedByQuotedCr = preQuotedCrBps < MIN_COLLATERAL_RATIO_BPS;
    if (mintHaltedByQuotedCr) {
      mintHaltDays += 1;
    }

    // Check optional staleness circuit breaker
    const relevantStaleHours =
      model === "GOLD_1MG_PEG"
        ? frame.oracleStaleHours
        : model === "PI_COMPUTE_BASKET"
          ? frame.telemetryStaleHours
          : 0;
    const oracleCircuitBreakerTriggered =
      config.oracleStaleCircuitBreakerHours !== null &&
      relevantStaleHours >= config.oracleStaleCircuitBreakerHours;
    if (oracleCircuitBreakerTriggered) {
      oracleCircuitBreakerDays += 1;
    }

    // 1. Organic Minting (blocked if quoted CR < 1.0 or circuit breaker active; capped by 1B headroom & daily quota)
    if (!mintHaltedByQuotedCr && !oracleCircuitBreakerTriggered) {
      const remainingHeadroom =
        circulating < MAX_SUPPLY_MBZR_SUBUNITS
          ? MAX_SUPPLY_MBZR_SUBUNITS - circulating
          : 0n;
      const organicMint = clampBigInt(
        frame.organicMintMbzrSubunits,
        0n,
        remainingHeadroom < config.dailyMintQuotaMbzrSubunits
          ? remainingHeadroom
          : config.dailyMintQuotaMbzrSubunits
      );
      if (organicMint > 0n) {
        const piDeposited = convertAtQuoted(organicMint);
        circulating += organicMint;
        vaultPi += piDeposited;
      }
    }

    // 2. Organic Redemptions (burn mBZR, release Pi minus 50 bps melt tariff retained by vault)
    if (!oracleCircuitBreakerTriggered && circulating > 0n) {
      const organicRedeem =
        frame.organicRedeemMbzrSubunits < circulating
          ? frame.organicRedeemMbzrSubunits
          : circulating;
      const grossPiOut = convertAtQuoted(organicRedeem);
      const netPiOut =
        (grossPiOut * (BPS_DENOMINATOR - config.meltTariffBps)) / BPS_DENOMINATOR;
      const actualPiOut = netPiOut <= vaultPi ? netPiOut : vaultPi;
      circulating -= organicRedeem;
      vaultPi -= actualPiOut;
    }

    // 3. Oracle / Telemetry Stale Arbitrage Toxic Flow (when circuit breaker is NOT halting)
    let arbToxicFlowPiDrainStroops = 0n;
    if (!oracleCircuitBreakerTriggered && model !== "BASELINE_PI_PEG") {
      if (trueRate > quotedRate && !mintHaltedByQuotedCr) {
        // Stale oracle underprices mBZR in Pi -> arb mints cheap mBZR, adding true liability > Pi deposited
        const edgeBps = ((trueRate - quotedRate) * BPS_DENOMINATOR) / quotedRate;
        if (edgeBps > config.swapFeeBps) {
          const remainingHeadroom =
            circulating < MAX_SUPPLY_MBZR_SUBUNITS
              ? MAX_SUPPLY_MBZR_SUBUNITS - circulating
              : 0n;
          // Arb utilizes up to 100% of daily mint quota proportional to edge (full quota at >= 500 bps edge)
          const utilizationBps = clampBigInt(
            (edgeBps * BPS_DENOMINATOR) / 500n,
            1_000n,
            BPS_DENOMINATOR
          );
          const targetArbMint =
            (config.dailyMintQuotaMbzrSubunits * utilizationBps) / BPS_DENOMINATOR;
          const arbMint =
            targetArbMint < remainingHeadroom ? targetArbMint : remainingHeadroom;
          if (arbMint > 0n) {
            const cheapPiIn = convertAtQuoted(arbMint);
            const trueAddedLiability = computeLiability(arbMint, false);
            circulating += arbMint;
            vaultPi += cheapPiIn;
            if (trueAddedLiability > cheapPiIn) {
              arbToxicFlowPiDrainStroops = trueAddedLiability - cheapPiIn;
              cumulativeToxicArbDrainPiStroops += arbToxicFlowPiDrainStroops;
            }
          }
        }
      } else if (quotedRate > trueRate && circulating > 0n) {
        // Stale oracle overprices mBZR in Pi -> arb melts mBZR at inflated rate if edge > melt tariff
        const edgeBps = ((quotedRate - trueRate) * BPS_DENOMINATOR) / trueRate;
        if (edgeBps > config.meltTariffBps) {
          const utilizationBps = clampBigInt(
            (edgeBps * BPS_DENOMINATOR) / 500n,
            1_000n,
            BPS_DENOMINATOR
          );
          const targetArbRedeem =
            (config.dailyMintQuotaMbzrSubunits * utilizationBps) / BPS_DENOMINATOR;
          const arbRedeem =
            targetArbRedeem < circulating ? targetArbRedeem : circulating;
          if (arbRedeem > 0n) {
            const grossInflatedPi = convertAtQuoted(arbRedeem);
            const netPaidPi =
              (grossInflatedPi * (BPS_DENOMINATOR - config.meltTariffBps)) /
              BPS_DENOMINATOR;
            const trueBurnedLiability = computeLiability(arbRedeem, false);
            const actualPiOut = netPaidPi <= vaultPi ? netPaidPi : vaultPi;
            circulating -= arbRedeem;
            vaultPi -= actualPiOut;
            if (actualPiOut > trueBurnedLiability) {
              arbToxicFlowPiDrainStroops = actualPiOut - trueBurnedLiability;
              cumulativeToxicArbDrainPiStroops += arbToxicFlowPiDrainStroops;
            }
          }
        }
      }
    }

    // 4. Protocol-Owned Liquidity (POL) 30% real-fee accretion into vault Pi reserves
    const swapFeesPi =
      (frame.swapVolumePiStroops * config.swapFeeBps) / BPS_DENOMINATOR;
    const polFeeAccretionPi =
      ((swapFeesPi + frame.escrowFeePiStroops) * config.polFeeShareBps) /
      BPS_DENOMINATOR;
    vaultPi += polFeeAccretionPi;
    cumulativePolFeesAddedPiStroops += polFeeAccretionPi;

    // 5. End-of-day mark-to-market solvency & 1B supply headroom telemetry
    const trueLiability = computeLiability(circulating, false);
    const quotedLiability = computeLiability(circulating, true);
    const trueCrBps =
      trueLiability > 0n
        ? (vaultPi * BPS_DENOMINATOR) / trueLiability
        : MIN_COLLATERAL_RATIO_BPS;
    const quotedCrBps =
      quotedLiability > 0n
        ? (vaultPi * BPS_DENOMINATOR) / quotedLiability
        : MIN_COLLATERAL_RATIO_BPS;

    const crBreached = vaultPi < trueLiability;
    const deficitPi = crBreached ? trueLiability - vaultPi : 0n;

    if (crBreached) {
      daysBelowCr1 += 1;
      if (firstCrBreachDay === null) firstCrBreachDay = frame.day;
      if (deficitPi > peakCollateralDeficitPiStroops) {
        peakCollateralDeficitPiStroops = deficitPi;
      }
    }
    if (trueCrBps < minTrueCrBps) {
      minTrueCrBps = trueCrBps;
      minTrueCrDay = frame.day;
    }
    if (quotedCrBps < minQuotedCrBps) {
      minQuotedCrBps = quotedCrBps;
    }
    if (trueRate < minPiStroopsPerMbzr) minPiStroopsPerMbzr = trueRate;
    if (trueRate > maxPiStroopsPerMbzr) maxPiStroopsPerMbzr = trueRate;

    const implied1BCapPiStroops = computeLiability(MAX_SUPPLY_MBZR_SUBUNITS, false);
    if (implied1BCapPiStroops > peakImplied1BCapPiStroops) {
      peakImplied1BCapPiStroops = implied1BCapPiStroops;
    }

    const remainingSupplyHeadroomMbzrSubunits =
      circulating < MAX_SUPPLY_MBZR_SUBUNITS
        ? MAX_SUPPLY_MBZR_SUBUNITS - circulating
        : 0n;

    endPiStroopsPerMbzr = trueRate;
    endMbzrSubunitsPerPi = trueMbzrPerPi;
    endTrueCrBps = trueCrBps;
    endCollateralDeficitPiStroops = deficitPi;
    endImplied1BCapPiStroops = implied1BCapPiStroops;

    dailySeries.push({
      day: frame.day,
      quotedPiStroopsPerMbzr: quotedRate,
      truePiStroopsPerMbzr: trueRate,
      trueMbzrSubunitsPerPi: trueMbzrPerPi,
      circulatingMbzrSubunits: circulating,
      vaultCollateralPiStroops: vaultPi,
      trueLiabilityPiStroops: trueLiability,
      quotedCrBps,
      trueCrBps,
      crBreached,
      mintHaltedByQuotedCr,
      oracleCircuitBreakerTriggered,
      arbToxicFlowPiDrainStroops,
      remainingSupplyHeadroomMbzrSubunits,
      implied1BCapPiStroops,
    });
  }

  const lastFrame = frames[frames.length - 1];
  const endImplied1BCapUsdE7 =
    (endImplied1BCapPiStroops * lastFrame.truePiUsdE7) / STROOPS_PER_PI;

  return {
    model,
    modelLabel: getModelLabel(model),
    windowDays,
    regime,
    initialVaultPiStroops,
    initialCirculatingMbzrSubunits: config.initialCirculatingMbzrSubunits,
    initialCrBps: config.initialCollateralRatioBps,
    initialPiStroopsPerMbzr,
    minPiStroopsPerMbzr,
    maxPiStroopsPerMbzr,
    endPiStroopsPerMbzr,
    endMbzrSubunitsPerPi,
    minTrueCrBps,
    minTrueCrDay,
    endTrueCrBps,
    minQuotedCrBps,
    daysBelowCr1,
    firstCrBreachDay,
    peakCollateralDeficitPiStroops,
    endCollateralDeficitPiStroops,
    mintHaltDays,
    oracleCircuitBreakerDays,
    cumulativeToxicArbDrainPiStroops,
    cumulativePolFeesAddedPiStroops,
    endCirculatingMbzrSubunits: circulating,
    endRemainingHeadroomMbzrSubunits:
      circulating < MAX_SUPPLY_MBZR_SUBUNITS
        ? MAX_SUPPLY_MBZR_SUBUNITS - circulating
        : 0n,
    startImplied1BCapPiStroops,
    peakImplied1BCapPiStroops,
    endImplied1BCapPiStroops,
    endImplied1BCapUsdE7,
    dailySeries,
  };
}

// ============================================================================
// 5. Sensitivity Matrix & Exact Break Conditions Solver
// ============================================================================

export function buildPiReferenceSensitivityMatrix(
  config: FeasibilitySimConfig
): PiPriceSensitivityRow[] {
  const xau = config.xauUsdE7;
  const usdPerMg = computeUsdPerMgGoldE7(xau);
  const brownfieldVaultPi = 110_000n * STROOPS_PER_PI; // Canonical 100M mBZR @ 1.10x CR

  return config.piReferenceScenariosUsdE7.map((piUsdE7) => {
    const goldPiStroopsPerMbzr = computeGoldImpliedPiStroopsPerMbzr(xau, piUsdE7);
    const goldMbzrSubunitsPerPi = computeGoldMbzrSubunitsPerPi(xau, piUsdE7);
    const rateMultipleVsBaselineBps =
      (goldPiStroopsPerMbzr * BPS_DENOMINATOR) / PI_STROOPS_PER_MBZR;

    const liability100M = computeGoldLiabilityPiStroops(
      config.initialCirculatingMbzrSubunits,
      xau,
      piUsdE7
    );
    const requiredVaultPiFor100MAtCr110Stroops = ceilDiv(
      liability100M * config.initialCollateralRatioBps,
      BPS_DENOMINATOR
    );
    const implied1BCapPiStroops = computeGoldLiabilityPiStroops(
      MAX_SUPPLY_MBZR_SUBUNITS,
      xau,
      piUsdE7
    );
    const implied1BCapUsdE7 =
      (implied1BCapPiStroops * piUsdE7) / STROOPS_PER_PI;
    const brownfield110kPiVaultCrBps =
      liability100M > 0n
        ? (brownfieldVaultPi * BPS_DENOMINATOR) / liability100M
        : MIN_COLLATERAL_RATIO_BPS;

    return {
      xauUsdE7: xau,
      piUsdE7,
      usdPerMgGoldE7: usdPerMg,
      goldPiStroopsPerMbzr,
      goldMbzrSubunitsPerPi,
      rateMultipleVsBaselineBps,
      requiredVaultPiFor100MAtCr110Stroops,
      implied1BCapPiStroops,
      implied1BCapUsdE7,
      brownfield110kPiVaultCrBps,
    };
  });
}

export function computeExactBreakConditions(
  config: FeasibilitySimConfig,
  crTiersBps: readonly bigint[] = [10_500n, 11_000n, 12_500n, 15_000n, 20_000n]
): ExactBreakConditionReport {
  const xau = config.xauUsdE7;
  const pi = config.piUsdE7;
  const usdPerMgGoldE7 = computeUsdPerMgGoldE7(xau);
  const goldParityPiUsdE7 = computeGoldParityPiUsdE7(xau);

  // Brownfield migration shock: existing 110,000 Pi vault backing 100M mBZR switched to 1 mg XAU
  const brownfieldVaultPi = 110_000n * STROOPS_PER_PI;
  const goldLiability100M = computeGoldLiabilityPiStroops(
    config.initialCirculatingMbzrSubunits,
    xau,
    pi
  );
  const brownfieldExisting110kPiVaultCrUnderGoldBps =
    (brownfieldVaultPi * BPS_DENOMINATOR) / goldLiability100M;
  const brownfieldDeficitPiStroopsUnderGold =
    goldLiability100M > brownfieldVaultPi
      ? goldLiability100M - brownfieldVaultPi
      : 0n;

  const tiers: CollateralTierBreakCondition[] = crTiersBps.map((crBps) => {
    // 1. Gold peg pure Pi/USD drop break: CR < 1.0 iff P_pi < P_pi,0 / CR_0
    const goldPiBreakUsdE7 = (pi * BPS_DENOMINATOR) / crBps;
    const goldMaxPiDropBps =
      ((pi - goldPiBreakUsdE7) * BPS_DENOMINATOR) / pi;

    // 2. Gold peg pure XAU/USD rally break: CR < 1.0 iff P_xau > P_xau,0 * CR_0
    const goldXauBreakUsdE7 = (xau * crBps) / BPS_DENOMINATOR;
    const goldMaxXauRiseBps = crBps - BPS_DENOMINATOR;

    // 3. Joint shock: given XAU +15% (11,500 bps), Pi breaks when (11,500 / piMult) > crBps
    //    => piMult < (11,500 * 10,000) / crBps
    const piMultJointBreakBps = (11_500n * BPS_DENOMINATOR) / crBps;
    const goldJointBreakPiDropGivenXauPlus15PctBps =
      piMultJointBreakBps < BPS_DENOMINATOR
        ? BPS_DENOMINATOR - piMultJointBreakBps
        : 0n; // 0 means XAU +15% ALONE already broke CR before Pi even drops!

    // 4. Stale-oracle toxic mint volume (at 25% underpricing lag: r_true = 1.25 * r_stale)
    //    Surplus = (CR_0 - 1) * S * r_stale; each stale minted mBZR drains (r_true - r_stale) = 0.25 * r_stale
    //    Breach occurs when minted_mBZR > ((CR_0 - 1) / 0.25) * S = 4 * (CR_0 - 1) * S
    const surplusBps = crBps > BPS_DENOMINATOR ? crBps - BPS_DENOMINATOR : 0n;
    const goldMaxStaleMintMbzrAt25PctLagSubunits =
      (config.initialCirculatingMbzrSubunits * surplusBps * 4n) / BPS_DENOMINATOR;

    // 5. Pi-Compute Basket exact break: can only break if maxBandBps > crBps
    const computeBasketCanBreakCorridor =
      config.computeBasket.maxBandBps > crBps;
    const computeBasketRequiredIndexBpsToBreak = crBps + 1n;
    const deltaAboveParBps =
      crBps >= BPS_DENOMINATOR ? crBps - BPS_DENOMINATOR + 1n : 1n;
    const computeBasketMinDaysToBreakAtStepLimit = computeBasketCanBreakCorridor
      ? Number(ceilDiv(deltaAboveParBps, config.computeBasket.maxDailyStepBps))
      : null;

    return {
      initialCrBps: crBps,
      goldMaxPiDropBps,
      goldPiBreakUsdE7,
      goldMaxXauRiseBps,
      goldXauBreakUsdE7,
      goldJointBreakPiDropGivenXauPlus15PctBps,
      goldMaxStaleMintMbzrAt25PctLagSubunits,
      computeBasketCanBreakCorridor,
      computeBasketRequiredIndexBpsToBreak,
      computeBasketMinDaysToBreakAtStepLimit,
      baselineCanBreakFromMarketShock: false,
    };
  });

  return {
    xauUsdE7: xau,
    piUsdE7: pi,
    usdPerMgGoldE7,
    goldParityPiUsdE7,
    oracleStaleMintArbTriggerBps: config.swapFeeBps,
    oracleStaleMeltArbTriggerBps: config.meltTariffBps,
    brownfieldExisting110kPiVaultCrUnderGoldBps,
    brownfieldDeficitPiStroopsUnderGold,
    tiers,
  };
}

// ============================================================================
// 6. Concise Oracle & Compliance Trade-off Recommendation Matrix
// ============================================================================

export function buildRecommendationMatrix(): RecommendationMatrixRow[] {
  return [
    {
      dimension: "Oracle Dependency",
      baselinePiPeg: "None (pure on-chain 1:1,000 integer constant)",
      gold1MgPeg:
        "Dual exogenous feeds required (XAU/USD + Pi/USD); high CEX/oracle liveness & spoofing risk",
      piComputeBasket:
        "Endogenous only (signed SoloHost uptime, relay/storage/bandwidth, swap/escrow fee telemetry)",
    },
    {
      dimension: "Staleness / Arbitrage Surface",
      baselinePiPeg: "Zero price-lag arbitrage surface",
      gold1MgPeg:
        "Severe: >30 bps lag triggers toxic mint drain; >50 bps triggers melt drain; requires hard TTL halt",
      piComputeBasket:
        "Bounded: <=50 bps/day step clamp + 50 bps melt tariff neutralizes single-day lag arbitrage",
    },
    {
      dimension: "CR >= 1.0 Solvency Resilience",
      baselinePiPeg:
        "Structurally invariant to external markets (CR >= 1.0 preserved across all price shocks)",
      gold1MgPeg:
        "Fragile: Pi -9.09% or XAU +10% breaks 1.10x CR; -45% Pi / +18% XAU crashes CR to 0.45x (30d) and 0.31x (90d) via redemption spiral",
      piComputeBasket:
        "Provably unbreakable if CR_0 >= 1.15x (upper corridor cap) or if index caps at live vault CR",
    },
    {
      dimension: "1B Supply Cap & Vault Predictability",
      baselinePiPeg:
        "Deterministic 1,000,000 Pi max vault absorption at 1B mBZR cap",
      gold1MgPeg:
        "Unbounded Pi absorption: 170.4M Pi at $0.50/Pi (852M Pi at $0.10/Pi); breaks 1M Pi vault design",
      piComputeBasket:
        "Tightly bounded: 850,000 Pi to 1,150,000 Pi max vault absorption at 1B mBZR cap",
    },
    {
      dimension: "Compliance & Regulatory Risk",
      baselinePiPeg:
        "Lowest: closed-loop Pi utility voucher; aligns with PiOS & Whitepaper V2.1 Platform Alignment",
      gold1MgPeg:
        "High: triggers commodity-backed/ART classification (MiCA ART, CFTC/SEC custody & gold-audit mandates)",
      piComputeBasket:
        "Low-Medium: internal compute-credit index; avoid profit-expectation framing & keep non-monetary Testnet",
    },
    {
      dimension: "Verdict & Path Forward",
      baselinePiPeg:
        "KEEP ON MAINNET: Retains Article III invariants, zero oracle risk, and deterministic 1:1,000 UX",
      gold1MgPeg:
        "NO-GO FOR MAINNET: Requires fiat/gold reserve custody (not Pi-only vault) + separate regulated legal wrapper",
      piComputeBasket:
        "TESTNET R&D ONLY: Viable as bounded fee/compute index on Testnet if CR_0 >= 1.15x & telemetry is VRF-audited",
    },
  ];
}

// ============================================================================
// 7. Full Simulation Suite Orchestrator
// ============================================================================

export function runFullFeasibilitySuite(
  overrides: Partial<FeasibilitySimConfig> = {}
): FullFeasibilityReport {
  const config = createDefaultFeasibilityConfig(overrides);
  validateComputeBasketConfig(config.computeBasket);

  const windows: SimulationWindowDays[] = [30, 60, 90];
  const regimes: ScenarioRegime[] = ["NORMAL", "VOLATILITY_SPIKE", "ORACLE_STALE"];
  const models: PegModelId[] = [
    "BASELINE_PI_PEG",
    "GOLD_1MG_PEG",
    "PI_COMPUTE_BASKET",
  ];

  const runs: ModelScenarioRunResult[] = [];
  for (const windowDays of windows) {
    for (const regime of regimes) {
      const frames = generateDeterministicScenarioFrames(config, windowDays, regime);
      for (const model of models) {
        runs.push(simulateModelScenario(config, model, windowDays, regime, frames));
      }
    }
  }

  // Also compare ORACLE_STALE with a 24h staleness circuit breaker enabled
  const cbConfig: FeasibilitySimConfig = {
    ...config,
    oracleStaleCircuitBreakerHours: 24,
  };
  const oracleCircuitBreakerComparison: ModelScenarioRunResult[] = [];
  for (const windowDays of windows) {
    const frames = generateDeterministicScenarioFrames(
      cbConfig,
      windowDays,
      "ORACLE_STALE"
    );
    for (const model of ["GOLD_1MG_PEG", "PI_COMPUTE_BASKET"] as PegModelId[]) {
      oracleCircuitBreakerComparison.push(
        simulateModelScenario(cbConfig, model, windowDays, "ORACLE_STALE", frames)
      );
    }
  }

  return {
    scope: TESTNET_SIM_SCOPE,
    config,
    sensitivityMatrix: buildPiReferenceSensitivityMatrix(config),
    runs,
    oracleCircuitBreakerComparison,
    breakConditions: computeExactBreakConditions(config),
    recommendationTable: buildRecommendationMatrix(),
  };
}

export {
  BPS_DENOMINATOR,
  MAX_SUPPLY,
  MAX_SUPPLY_MBZR_SUBUNITS,
  MAX_SUPPLY_MBZR_WHOLE,
  MELT_TARIFF_BPS,
  MIN_COLLATERAL_RATIO_BPS,
  PEG_MBZR_PER_PI,
  PI_STROOPS_PER_MBZR,
  POL_SHARE_BPS,
  STROOPS_PER_PI,
  SUBUNITS_PER_MBZR,
  SWAP_FEE_BPS,
  format7Decimals,
  parseDecimalTo7Decimals,
};
