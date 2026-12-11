/**
 * Bazaar Republic — Dynamic Tokenomics Engine (AUTO / MANUAL)
 * Versioned Configuration & Mode Schema
 *
 * Economy Constants & Precision Invariants:
 * - MAX_SUPPLY:        1,000,000,000 mBZR (1_000_000_000)
 * - Fixed Utility Peg: 1 Pi = 1,000 mBZR
 * - Subunit Precision: 10^7 (1 Pi = 10,000,000 stroops; 1 mBZR = 10,000,000 subunits = 10,000 Pi stroops)
 * - Max Supply Units:  10,000,000,000,000,000 mBZR subunits (10^16) = 1,000,000.0000000 Pi (10^13 Pi stroops)
 */

import {
  BPS_DENOMINATOR,
  MELT_TARIFF_BPS,
  PEG_MBZR_PER_PI,
  PI_STROOPS_PER_MBZR,
  POL_SHARE_BPS,
  STAKER_SHARE_BPS,
  STROOPS_PER_PI,
  SUBUNITS_PER_MBZR,
  SWAP_FEE_BPS,
} from "../liquidityPoolMath";

export const TOKENOMICS_SCHEMA_VERSION = "1.0.0" as const;

/** Hard maximum mBZR supply in whole tokens (1,000,000,000 mBZR). */
export const MAX_SUPPLY = 1_000_000_000 as const;

/** Hard maximum mBZR supply as BigInt whole tokens. */
export const MAX_SUPPLY_MBZR_WHOLE = 1_000_000_000n;

/** Hard maximum mBZR supply in 10^7 mBZR subunits (10^16 subunits). */
export const MAX_SUPPLY_MBZR_SUBUNITS = MAX_SUPPLY_MBZR_WHOLE * SUBUNITS_PER_MBZR;

/** Equivalent maximum L1 Pi backing at the 1 Pi = 1,000 mBZR peg (1,000,000 Pi = 10^13 Pi stroops). */
export const MAX_SUPPLY_PI_STROOPS = MAX_SUPPLY_MBZR_SUBUNITS / PEG_MBZR_PER_PI;

/** Minimum hard collateralization ratio floor in basis points (10,000 bps = 1.0000x = 100%). */
export const MIN_COLLATERAL_RATIO_BPS = BPS_DENOMINATOR;

export {
  BPS_DENOMINATOR,
  MELT_TARIFF_BPS,
  PEG_MBZR_PER_PI,
  PI_STROOPS_PER_MBZR,
  POL_SHARE_BPS,
  STAKER_SHARE_BPS,
  STROOPS_PER_PI,
  SUBUNITS_PER_MBZR,
  SWAP_FEE_BPS,
};

export type TokenomicsMode = "AUTO" | "MANUAL";

export type TokenomicsParameterCategory =
  | "QUOTA"
  | "FEE_SPLIT"
  | "GUARDRAIL"
  | "MULTIPLIER";

export type TokenomicsParameterUnit =
  | "MBZR_SUBUNITS"
  | "PI_STROOPS"
  | "BPS"
  | "SECONDS";

export const TOKENOMICS_PARAMETER_KEYS = [
  "epochMintQuotaMbzrSubunits",
  "epochSwapQuotaPiStroops",
  "swapFeeBps",
  "feeRebateBps",
  "stakerFeeShareBps",
  "meltExitTariffBps",
  "unbondingCooldownSeconds",
  "liquidityBufferFloorBps",
  "demandMultiplierBps",
  "velocityDampingBps",
] as const;

export type TokenomicsParameterKey = (typeof TOKENOMICS_PARAMETER_KEYS)[number];

export interface TokenomicsParameterSpec {
  readonly key: TokenomicsParameterKey;
  readonly label: string;
  readonly description: string;
  readonly category: TokenomicsParameterCategory;
  readonly unit: TokenomicsParameterUnit;
  readonly defaultValue: bigint;
  readonly min: bigint;
  readonly max: bigint;
  readonly maxStepPerEpoch: bigint;
}

const SECONDS_PER_DAY = 86_400n;

/**
 * Immutable parameter bounds, defaults, and per-epoch step clamps.
 * Enforced identically in both AUTO and MANUAL modes.
 */
export const TOKENOMICS_PARAMETER_SPECS: Readonly<
  Record<TokenomicsParameterKey, TokenomicsParameterSpec>
> = Object.freeze({
  epochMintQuotaMbzrSubunits: {
    key: "epochMintQuotaMbzrSubunits",
    label: "Epoch Mint Quota (mBZR)",
    description:
      "Maximum mBZR subunits mintable within a single epoch; additionally hard-capped by remaining 1B supply headroom and CR >= 1.0.",
    category: "QUOTA",
    unit: "MBZR_SUBUNITS",
    defaultValue: 5_000_000n * SUBUNITS_PER_MBZR, // 5,000,000 mBZR (5,000 Pi eq)
    min: 0n,
    max: 50_000_000n * SUBUNITS_PER_MBZR, // 50,000,000 mBZR (5% of max supply)
    maxStepPerEpoch: 2_500_000n * SUBUNITS_PER_MBZR, // +/- 2,500,000 mBZR per epoch
  },
  epochSwapQuotaPiStroops: {
    key: "epochSwapQuotaPiStroops",
    label: "Epoch Swap Quota (Pi)",
    description:
      "Maximum L1 Pi stroops swappable into mBZR within a single epoch; additionally hard-capped by remaining 1B supply Pi equivalent.",
    category: "QUOTA",
    unit: "PI_STROOPS",
    defaultValue: 2_500n * STROOPS_PER_PI, // 2,500 Pi (2,500,000 mBZR eq)
    min: 0n,
    max: 50_000n * STROOPS_PER_PI, // 50,000 Pi (50,000,000 mBZR eq)
    maxStepPerEpoch: 1_500n * STROOPS_PER_PI, // +/- 1,500 Pi per epoch
  },
  swapFeeBps: {
    key: "swapFeeBps",
    label: "Base Swap Fee (bps)",
    description: "Base swap fee charged on Pi <-> mBZR swaps before rebates (10,000 bps = 100%).",
    category: "FEE_SPLIT",
    unit: "BPS",
    defaultValue: SWAP_FEE_BPS, // 30 bps (0.30%)
    min: 5n, // 0.05%
    max: 150n, // 1.50%
    maxStepPerEpoch: 15n, // +/- 0.15% per epoch
  },
  feeRebateBps: {
    key: "feeRebateBps",
    label: "Pioneer Fee Rebate (bps)",
    description:
      "Discount ratio in basis points applied against swapFeeBps for active high-uptime Pioneers.",
    category: "FEE_SPLIT",
    unit: "BPS",
    defaultValue: 1_000n, // 10.00% rebate off base fee
    min: 0n, // 0.00%
    max: 5_000n, // 50.00% max rebate
    maxStepPerEpoch: 500n, // +/- 5.00% per epoch
  },
  stakerFeeShareBps: {
    key: "stakerFeeShareBps",
    label: "Staker/Node Fee Share (bps)",
    description:
      "Percentage of real epoch fees routed to active stakers/nodes; POL treasury receives the exact remainder (10,000 - stakerFeeShareBps).",
    category: "FEE_SPLIT",
    unit: "BPS",
    defaultValue: STAKER_SHARE_BPS, // 7,000 bps (70.00% stakers / 30.00% POL)
    min: 5_000n, // 50.00% min to stakers
    max: 8_500n, // 85.00% max to stakers (POL keeps >= 15.00%)
    maxStepPerEpoch: 500n, // +/- 5.00% per epoch
  },
  meltExitTariffBps: {
    key: "meltExitTariffBps",
    label: "L1 Melt Exit Tariff (bps)",
    description:
      "Tariff in basis points applied when redeeming mBZR back to L1 Pi to protect vault solvency during exit surges.",
    category: "FEE_SPLIT",
    unit: "BPS",
    defaultValue: MELT_TARIFF_BPS, // 50 bps (0.50%)
    min: 25n, // 0.25%
    max: 300n, // 3.00%
    maxStepPerEpoch: 25n, // +/- 0.25% per epoch
  },
  unbondingCooldownSeconds: {
    key: "unbondingCooldownSeconds",
    label: "Unbonding Cooldown (seconds)",
    description:
      "Cooldown period before unbonded vault liquidity can exit; dynamically expands under elevated unbonding queue stress.",
    category: "GUARDRAIL",
    unit: "SECONDS",
    defaultValue: 7n * SECONDS_PER_DAY, // 604,800s (7 days)
    min: 3n * SECONDS_PER_DAY, // 259,200s (3 days)
    max: 30n * SECONDS_PER_DAY, // 2,592,000s (30 days)
    maxStepPerEpoch: 2n * SECONDS_PER_DAY, // +/- 172,800s (2 days) per epoch
  },
  liquidityBufferFloorBps: {
    key: "liquidityBufferFloorBps",
    label: "Liquidity Buffer Floor (bps)",
    description:
      "Minimum liquid reserve / future-fund floor ratio in basis points retained against circulating mBZR.",
    category: "GUARDRAIL",
    unit: "BPS",
    defaultValue: 3_000n, // 30.00%
    min: 1_500n, // 15.00%
    max: 6_000n, // 60.00%
    maxStepPerEpoch: 500n, // +/- 5.00% per epoch
  },
  demandMultiplierBps: {
    key: "demandMultiplierBps",
    label: "Demand Scaling Multiplier (bps)",
    description:
      "Network demand multiplier in basis points (10,000 = 1.00x) modulating epoch issuance capacity.",
    category: "MULTIPLIER",
    unit: "BPS",
    defaultValue: 10_000n, // 1.00x
    min: 5_000n, // 0.50x
    max: 20_000n, // 2.00x
    maxStepPerEpoch: 1_500n, // +/- 0.15x per epoch
  },
  velocityDampingBps: {
    key: "velocityDampingBps",
    label: "Velocity Damping Multiplier (bps)",
    description:
      "Counter-cyclical velocity throttle in basis points (10,000 = 1.00x) that dampens issuance when turnover overheats.",
    category: "MULTIPLIER",
    unit: "BPS",
    defaultValue: 10_000n, // 1.00x
    min: 5_000n, // 0.50x
    max: 15_000n, // 1.50x
    maxStepPerEpoch: 1_000n, // +/- 0.10x per epoch
  },
});

/**
 * Per-parameter state and override metadata.
 * Preserves autoValue alongside manualValue and effectiveValue so AUTO
 * calculations remain visible even when a parameter is set to MANUAL.
 */
export interface ParameterConfigEntry {
  mode: TokenomicsMode;
  manualValue: bigint | null;
  autoValue: bigint;
  effectiveValue: bigint;
  updatedBy: string | null;
  updatedAt: string | null;
  reason: string | null;
}

/**
 * Versioned Dynamic Tokenomics Configuration (in-memory BigInt representation).
 */
export interface DynamicTokenomicsConfig {
  schemaVersion: typeof TOKENOMICS_SCHEMA_VERSION;
  configRevision: number;
  maxSupplyMbzr: typeof MAX_SUPPLY;
  maxSupplyMbzrSubunits: bigint;
  maxSupplyPiStroops: bigint;
  pegMbzrPerPi: bigint;
  stroopsPerPi: bigint;
  subunitsPerMbzr: bigint;
  piStroopsPerMbzr: bigint;
  globalMode: TokenomicsMode;
  globalUpdatedBy: string | null;
  globalUpdatedAt: string | null;
  globalReason: string | null;
  parameters: Record<TokenomicsParameterKey, ParameterConfigEntry>;
}

/**
 * Deterministic network & epoch snapshot inputs fed into the AUTO evaluator
 * and hard invariant checks. All asset quantities use exact 10^7 BigInt units.
 */
export interface NetworkEpochInput {
  epochNumber: number;
  /** Total live circulating mBZR in 10^7 subunits. */
  circulatingMbzrSubunits: bigint;
  /** Total L1 Pi locked as collateral in vault in 10^7 stroops. */
  vaultCollateralPiStroops: bigint;
  /** Observed swap volume in current/prior epoch in L1 Pi stroops. */
  epochSwapVolumePiStroops: bigint;
  /** Observed mint demand in current/prior epoch in mBZR subunits. */
  epochMintDemandMbzrSubunits: bigint;
  /** Reference target swap volume for 1.00x scaling (defaults to 2,500 Pi). */
  targetEpochSwapVolumePiStroops?: bigint;
  /** Reference target mint demand for 1.00x scaling (defaults to 5,000,000 mBZR). */
  targetEpochMintDemandMbzrSubunits?: bigint;
  /** Pi currently queued for unbonding (10^7 stroops). */
  unbondingQueuePiStroops: bigint;
  /** Total Pi currently staked in the pool/vault (10^7 stroops). */
  totalStakedPiStroops: bigint;
  /** Network average Uptime Shield percentage (0..100). */
  networkUptimeShieldPct: number;
  /** Optional explicit velocity ratio in bps (10,000n = 1.00x target velocity). */
  velocityRatioBps?: bigint;
  /** Effective parameter values from the prior epoch used to enforce per-epoch step clamps. */
  previousEffectiveValues?: Partial<Record<TokenomicsParameterKey, bigint>>;
}

export interface SerializedParameterConfigEntry {
  mode: TokenomicsMode;
  manualValue: string | null;
  autoValue: string;
  effectiveValue: string;
  updatedBy: string | null;
  updatedAt: string | null;
  reason: string | null;
}

export interface SerializedTokenomicsConfig {
  schemaVersion: typeof TOKENOMICS_SCHEMA_VERSION;
  configRevision: number;
  maxSupplyMbzr: typeof MAX_SUPPLY;
  maxSupplyMbzrSubunits: string;
  maxSupplyPiStroops: string;
  pegMbzrPerPi: string;
  stroopsPerPi: string;
  subunitsPerMbzr: string;
  piStroopsPerMbzr: string;
  globalMode: TokenomicsMode;
  globalUpdatedBy: string | null;
  globalUpdatedAt: string | null;
  globalReason: string | null;
  parameters: Record<TokenomicsParameterKey, SerializedParameterConfigEntry>;
}

export function isTokenomicsParameterKey(value: string): value is TokenomicsParameterKey {
  return Object.prototype.hasOwnProperty.call(TOKENOMICS_PARAMETER_SPECS, value);
}

export function isTokenomicsMode(value: unknown): value is TokenomicsMode {
  return value === "AUTO" || value === "MANUAL";
}

/** Deep-clone a DynamicTokenomicsConfig to preserve strict immutability. */
export function cloneTokenomicsConfig(
  config: DynamicTokenomicsConfig
): DynamicTokenomicsConfig {
  const clonedParams = {} as Record<TokenomicsParameterKey, ParameterConfigEntry>;
  for (const key of TOKENOMICS_PARAMETER_KEYS) {
    clonedParams[key] = { ...config.parameters[key] };
  }
  return {
    ...config,
    parameters: clonedParams,
  };
}

/** Serialize BigInt config to JSON-safe decimal string representation. */
export function serializeTokenomicsConfig(
  config: DynamicTokenomicsConfig
): SerializedTokenomicsConfig {
  const serializedParams = {} as Record<
    TokenomicsParameterKey,
    SerializedParameterConfigEntry
  >;
  for (const key of TOKENOMICS_PARAMETER_KEYS) {
    const entry = config.parameters[key];
    serializedParams[key] = {
      mode: entry.mode,
      manualValue: entry.manualValue !== null ? entry.manualValue.toString() : null,
      autoValue: entry.autoValue.toString(),
      effectiveValue: entry.effectiveValue.toString(),
      updatedBy: entry.updatedBy,
      updatedAt: entry.updatedAt,
      reason: entry.reason,
    };
  }

  return {
    schemaVersion: config.schemaVersion,
    configRevision: config.configRevision,
    maxSupplyMbzr: config.maxSupplyMbzr,
    maxSupplyMbzrSubunits: config.maxSupplyMbzrSubunits.toString(),
    maxSupplyPiStroops: config.maxSupplyPiStroops.toString(),
    pegMbzrPerPi: config.pegMbzrPerPi.toString(),
    stroopsPerPi: config.stroopsPerPi.toString(),
    subunitsPerMbzr: config.subunitsPerMbzr.toString(),
    piStroopsPerMbzr: config.piStroopsPerMbzr.toString(),
    globalMode: config.globalMode,
    globalUpdatedBy: config.globalUpdatedBy,
    globalUpdatedAt: config.globalUpdatedAt,
    globalReason: config.globalReason,
    parameters: serializedParams,
  };
}

function parseStrictBigIntString(raw: string, fieldName: string): bigint {
  if (typeof raw !== "string" || !/^-?\d+$/.test(raw.trim())) {
    throw new Error(`Invalid integer string for "${fieldName}": "${raw}"`);
  }
  return BigInt(raw.trim());
}

/** Deserialize and validate a JSON-persisted config back into exact BigInt form. */
export function deserializeTokenomicsConfig(
  raw: SerializedTokenomicsConfig
): DynamicTokenomicsConfig {
  if (raw.schemaVersion !== TOKENOMICS_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported tokenomics schemaVersion "${String(raw.schemaVersion)}". Expected "${TOKENOMICS_SCHEMA_VERSION}".`
    );
  }
  if (!isTokenomicsMode(raw.globalMode)) {
    throw new Error(`Invalid globalMode "${String(raw.globalMode)}".`);
  }
  if (raw.maxSupplyMbzr !== MAX_SUPPLY) {
    throw new Error(
      `Invalid maxSupplyMbzr ${String(raw.maxSupplyMbzr)}. Hard cap is immutable at ${MAX_SUPPLY}.`
    );
  }

  const maxSupplyMbzrSubunits = parseStrictBigIntString(
    raw.maxSupplyMbzrSubunits,
    "maxSupplyMbzrSubunits"
  );
  if (maxSupplyMbzrSubunits !== MAX_SUPPLY_MBZR_SUBUNITS) {
    throw new Error(
      `maxSupplyMbzrSubunits mismatch: got ${maxSupplyMbzrSubunits.toString()}, expected ${MAX_SUPPLY_MBZR_SUBUNITS.toString()}.`
    );
  }

  const parameters = {} as Record<TokenomicsParameterKey, ParameterConfigEntry>;
  for (const key of TOKENOMICS_PARAMETER_KEYS) {
    const entry = raw.parameters?.[key];
    if (!entry) {
      throw new Error(`Missing parameter entry "${key}" in serialized tokenomics config.`);
    }
    if (!isTokenomicsMode(entry.mode)) {
      throw new Error(`Invalid mode "${String(entry.mode)}" for parameter "${key}".`);
    }
    parameters[key] = {
      mode: entry.mode,
      manualValue:
        entry.manualValue !== null
          ? parseStrictBigIntString(entry.manualValue, `parameters.${key}.manualValue`)
          : null,
      autoValue: parseStrictBigIntString(entry.autoValue, `parameters.${key}.autoValue`),
      effectiveValue: parseStrictBigIntString(
        entry.effectiveValue,
        `parameters.${key}.effectiveValue`
      ),
      updatedBy: entry.updatedBy ?? null,
      updatedAt: entry.updatedAt ?? null,
      reason: entry.reason ?? null,
    };
  }

  return {
    schemaVersion: TOKENOMICS_SCHEMA_VERSION,
    configRevision: Number.isInteger(raw.configRevision) && raw.configRevision >= 0
      ? raw.configRevision
      : 0,
    maxSupplyMbzr: MAX_SUPPLY,
    maxSupplyMbzrSubunits: MAX_SUPPLY_MBZR_SUBUNITS,
    maxSupplyPiStroops: MAX_SUPPLY_PI_STROOPS,
    pegMbzrPerPi: PEG_MBZR_PER_PI,
    stroopsPerPi: STROOPS_PER_PI,
    subunitsPerMbzr: SUBUNITS_PER_MBZR,
    piStroopsPerMbzr: PI_STROOPS_PER_MBZR,
    globalMode: raw.globalMode,
    globalUpdatedBy: raw.globalUpdatedBy ?? null,
    globalUpdatedAt: raw.globalUpdatedAt ?? null,
    globalReason: raw.globalReason ?? null,
    parameters,
  };
}
