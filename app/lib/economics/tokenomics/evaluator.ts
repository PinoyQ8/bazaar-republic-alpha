/**
 * Bazaar Republic — Dynamic Tokenomics Engine
 * Deterministic BigInt AUTO Evaluator & Full Engine Resolver
 *
 * Pure, side-effect-free evaluation:
 * - Always computes AUTO values for every lever (even when globalMode or parameter mode is MANUAL).
 * - Resolves effective values from AUTO or MANUAL according to global/parameter precedence.
 * - Applies identical hard invariants & safety clamps (bounds, per-epoch step, 1B supply cap, CR >= 1.0)
 *   to BOTH AUTO and MANUAL outputs.
 * - Never mutates input config or live ledger balances.
 */

import {
  mbzrSubunitsToPiStroops,
  piStroopsToMbzrSubunits,
} from "../liquidityPoolMath";
import {
  ClampEvent,
  CollateralBackingReport,
  HardInvariantReport,
  SupplyHeadroomReport,
  clampParameterValue,
  computeSupplyHeadroom,
  evaluateCollateralBacking,
  evaluateHardInvariants,
} from "./invariants";
import {
  BPS_DENOMINATOR,
  DynamicTokenomicsConfig,
  MAX_SUPPLY_MBZR_SUBUNITS,
  NetworkEpochInput,
  STROOPS_PER_PI,
  SUBUNITS_PER_MBZR,
  TOKENOMICS_PARAMETER_KEYS,
  TOKENOMICS_PARAMETER_SPECS,
  TOKENOMICS_SCHEMA_VERSION,
  TokenomicsMode,
  TokenomicsParameterKey,
  cloneTokenomicsConfig,
} from "./schema";

const DEFAULT_TARGET_EPOCH_SWAP_PI_STROOPS = 2_500n * STROOPS_PER_PI;
const DEFAULT_TARGET_EPOCH_MINT_MBZR_SUBUNITS = 5_000_000n * SUBUNITS_PER_MBZR;
const VELOCITY_BASELINE_CIRCULATING_FLOOR = 1_000_000n * SUBUNITS_PER_MBZR;
const SECONDS_PER_DAY = 86_400n;

export interface AutoParameterEvaluation {
  key: TokenomicsParameterKey;
  rawAutoValue: bigint;
  clampedAutoValue: bigint;
  autoClampsApplied: ClampEvent[];
}

export interface EvaluatedParameterState {
  key: TokenomicsParameterKey;
  configuredMode: TokenomicsMode;
  resolvedMode: TokenomicsMode;
  overrideScope: "GLOBAL" | "PARAMETER" | "NONE";
  autoRawValue: bigint;
  autoValue: bigint;
  autoClampsApplied: ClampEvent[];
  manualValue: bigint | null;
  effectiveRawCandidate: bigint;
  effectiveValue: bigint;
  clampsApplied: ClampEvent[];
  divergedFromAuto: boolean;
  deltaEffectiveVsAuto: bigint;
  deltaManualVsAuto: bigint | null;
  updatedBy: string | null;
  updatedAt: string | null;
  reason: string | null;
}

export interface DerivedTokenomicsMetrics {
  polFeeShareBps: bigint;
  netSwapFeeAfterRebateBps: bigint;
  maxMintableThisEpochMbzrSubunits: bigint;
  maxMintableThisEpochPiStroops: bigint;
  effectiveMintQuotaShareOfHeadroomBps: bigint;
}

export interface TokenomicsSignals {
  remainingSupplyRatioBps: bigint;
  demandRatioBps: bigint;
  volumeRatioBps: bigint;
  velocityRatioBps: bigint;
  unbondingStressBps: bigint;
  uptimeShieldBps: bigint;
}

export interface TokenomicsEvaluationResult {
  schemaVersion: typeof TOKENOMICS_SCHEMA_VERSION;
  configRevision: number;
  epochNumber: number;
  globalMode: TokenomicsMode;
  signals: TokenomicsSignals;
  supply: SupplyHeadroomReport;
  collateral: CollateralBackingReport;
  parameters: Record<TokenomicsParameterKey, EvaluatedParameterState>;
  effectiveValues: Record<TokenomicsParameterKey, bigint>;
  autoValues: Record<TokenomicsParameterKey, bigint>;
  derived: DerivedTokenomicsMetrics;
  invariants: HardInvariantReport;
  /** Immutable config snapshot with refreshed autoValue/effectiveValue metadata. */
  updatedConfigSnapshot: DynamicTokenomicsConfig;
}

function clampBigInt(value: bigint, min: bigint, max: bigint): bigint {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function deriveNetworkSignals(
  input: NetworkEpochInput,
  supply: SupplyHeadroomReport
): TokenomicsSignals {
  const remainingSupplyRatioBps =
    (supply.remainingSupplyMbzrSubunits * BPS_DENOMINATOR) /
    MAX_SUPPLY_MBZR_SUBUNITS;

  const targetMintDemand =
    input.targetEpochMintDemandMbzrSubunits &&
    input.targetEpochMintDemandMbzrSubunits > 0n
      ? input.targetEpochMintDemandMbzrSubunits
      : DEFAULT_TARGET_EPOCH_MINT_MBZR_SUBUNITS;

  const nonNegMintDemand =
    input.epochMintDemandMbzrSubunits > 0n
      ? input.epochMintDemandMbzrSubunits
      : 0n;
  const demandRatioBps = clampBigInt(
    (nonNegMintDemand * BPS_DENOMINATOR) / targetMintDemand,
    2_500n,
    30_000n
  );

  const targetSwapVolume =
    input.targetEpochSwapVolumePiStroops &&
    input.targetEpochSwapVolumePiStroops > 0n
      ? input.targetEpochSwapVolumePiStroops
      : DEFAULT_TARGET_EPOCH_SWAP_PI_STROOPS;

  const nonNegSwapVol =
    input.epochSwapVolumePiStroops > 0n ? input.epochSwapVolumePiStroops : 0n;
  const volumeRatioBps = clampBigInt(
    (nonNegSwapVol * BPS_DENOMINATOR) / targetSwapVolume,
    2_500n,
    30_000n
  );

  // Velocity ratio (10,000 bps = 1.00x target turnover of 2.5% of circulating supply per epoch)
  let velocityRatioBps: bigint;
  if (input.velocityRatioBps !== undefined) {
    velocityRatioBps = clampBigInt(input.velocityRatioBps, 2_500n, 30_000n);
  } else {
    const swapVolumeMbzr = piStroopsToMbzrSubunits(nonNegSwapVol);
    const circulatingBase =
      input.circulatingMbzrSubunits > VELOCITY_BASELINE_CIRCULATING_FLOOR
        ? input.circulatingMbzrSubunits
        : VELOCITY_BASELINE_CIRCULATING_FLOOR;
    // Target turnover = 2.5% (250 bps) per epoch -> 40x multiplier maps 2.5% to 10,000 bps
    const rawTurnoverScaled =
      (swapVolumeMbzr * 40n * BPS_DENOMINATOR) / circulatingBase;
    velocityRatioBps = clampBigInt(rawTurnoverScaled, 2_500n, 30_000n);
  }

  const unbondingStressBps =
    input.totalStakedPiStroops > 0n && input.unbondingQueuePiStroops > 0n
      ? clampBigInt(
          (input.unbondingQueuePiStroops * BPS_DENOMINATOR) /
            input.totalStakedPiStroops,
          0n,
          BPS_DENOMINATOR
        )
      : 0n;

  const safeUptime = Number.isFinite(input.networkUptimeShieldPct)
    ? Math.max(0, Math.min(100, input.networkUptimeShieldPct))
    : 0;
  const uptimeShieldBps = BigInt(Math.round(safeUptime * 100));

  return {
    remainingSupplyRatioBps,
    demandRatioBps,
    volumeRatioBps,
    velocityRatioBps,
    unbondingStressBps,
    uptimeShieldBps,
  };
}

/**
 * Deterministically compute raw & clamped AUTO values for all tokenomics levers
 * from network/epoch inputs using pure BigInt math.
 */
export function evaluateAutoParameters(
  input: NetworkEpochInput,
  previousEffectiveValues?: Partial<Record<TokenomicsParameterKey, bigint>>
): {
  signals: TokenomicsSignals;
  supply: SupplyHeadroomReport;
  collateral: CollateralBackingReport;
  autoByKey: Record<TokenomicsParameterKey, AutoParameterEvaluation>;
} {
  const supply = computeSupplyHeadroom(input.circulatingMbzrSubunits);
  const collateral = evaluateCollateralBacking(
    input.vaultCollateralPiStroops,
    input.circulatingMbzrSubunits
  );
  const signals = deriveNetworkSignals(input, supply);
  const prevMap = previousEffectiveValues ?? input.previousEffectiveValues ?? {};

  // 1. Demand Multiplier (bps, 10_000 = 1.00x)
  let rawDemandMultiplierBps = 5_000n + signals.demandRatioBps / 2n;
  if (signals.remainingSupplyRatioBps < 2_500n) {
    // Smoothly dampen expansion when < 25% of 1B cap remains
    rawDemandMultiplierBps =
      (rawDemandMultiplierBps * (5_000n + signals.remainingSupplyRatioBps * 2n)) /
      BPS_DENOMINATOR;
  }
  if (!collateral.isCollateralized) {
    rawDemandMultiplierBps = TOKENOMICS_PARAMETER_SPECS.demandMultiplierBps.min;
  }

  const clampedDemand = clampParameterValue({
    key: "demandMultiplierBps",
    candidateValue: rawDemandMultiplierBps,
    previousEffectiveValue: prevMap.demandMultiplierBps,
    supply,
    collateral,
  });

  // 2. Velocity Damping Multiplier (bps, counter-cyclical around 10_000 = 1.00x)
  const rawVelocityDampingBps =
    BPS_DENOMINATOR + (BPS_DENOMINATOR - signals.velocityRatioBps) / 4n;

  const clampedVelocity = clampParameterValue({
    key: "velocityDampingBps",
    candidateValue: rawVelocityDampingBps,
    previousEffectiveValue: prevMap.velocityDampingBps,
    supply,
    collateral,
  });

  // 3. Epoch Mint Quota (mBZR subunits)
  // Smoothly scales with demand & velocity damping, and tapers with remaining 1B supply ratio.
  const baseMintQuota =
    TOKENOMICS_PARAMETER_SPECS.epochMintQuotaMbzrSubunits.defaultValue;
  // Scarcity taper keeps full baseline capacity above 50% remaining supply, then linearly tapers toward 0.
  const scarcityFactorBps =
    signals.remainingSupplyRatioBps >= 5_000n
      ? BPS_DENOMINATOR
      : signals.remainingSupplyRatioBps * 2n;
  const rawEpochMintQuota =
    (baseMintQuota *
      clampedDemand.clampedValue *
      clampedVelocity.clampedValue *
      scarcityFactorBps) /
    (BPS_DENOMINATOR * BPS_DENOMINATOR * BPS_DENOMINATOR);

  const clampedMintQuota = clampParameterValue({
    key: "epochMintQuotaMbzrSubunits",
    candidateValue: rawEpochMintQuota,
    previousEffectiveValue: prevMap.epochMintQuotaMbzrSubunits,
    supply,
    collateral,
  });

  // 4. Epoch Swap Quota (Pi stroops)
  const baseSwapQuota =
    TOKENOMICS_PARAMETER_SPECS.epochSwapQuotaPiStroops.defaultValue;
  const swapScaleBps = 5_000n + signals.volumeRatioBps / 2n;
  const rawEpochSwapQuota =
    (baseSwapQuota * swapScaleBps * scarcityFactorBps) /
    (BPS_DENOMINATOR * BPS_DENOMINATOR);

  const clampedSwapQuota = clampParameterValue({
    key: "epochSwapQuotaPiStroops",
    candidateValue: rawEpochSwapQuota,
    previousEffectiveValue: prevMap.epochSwapQuotaPiStroops,
    supply,
    collateral,
  });

  // 5. Base Swap Fee (bps)
  let rawSwapFeeBps = TOKENOMICS_PARAMETER_SPECS.swapFeeBps.defaultValue; // 30 bps
  if (signals.volumeRatioBps > 12_500n) {
    // Congestion fee surcharge: +1 bps per 500 bps excess volume
    rawSwapFeeBps += (signals.volumeRatioBps - 12_500n) / 500n;
  } else if (
    signals.volumeRatioBps < 7_500n &&
    collateral.collateralRatioBps >= 10_500n &&
    signals.unbondingStressBps < 1_000n
  ) {
    // Mild easing under calm, well-collateralized conditions
    rawSwapFeeBps -= 5n;
  }
  if (signals.unbondingStressBps > 1_500n) {
    rawSwapFeeBps += (signals.unbondingStressBps - 1_500n) / 250n;
  }
  if (collateral.collateralRatioBps < 10_500n) {
    rawSwapFeeBps += 15n;
  }
  if (!collateral.isCollateralized) {
    rawSwapFeeBps += 30n;
  }

  const clampedSwapFee = clampParameterValue({
    key: "swapFeeBps",
    candidateValue: rawSwapFeeBps,
    previousEffectiveValue: prevMap.swapFeeBps,
    supply,
    collateral,
  });

  // 6. Pioneer Fee Rebate (bps of base swap fee)
  let rawFeeRebateBps = 0n;
  if (
    collateral.isCollateralized &&
    collateral.collateralRatioBps >= 10_200n &&
    signals.unbondingStressBps <= 3_000n
  ) {
    if (signals.uptimeShieldBps >= 9_200n) {
      rawFeeRebateBps = 1_500n + (signals.uptimeShieldBps - 9_200n);
    } else if (signals.uptimeShieldBps >= 8_500n) {
      rawFeeRebateBps = 500n + (signals.uptimeShieldBps - 8_500n);
    }
    if (signals.unbondingStressBps > 1_500n) {
      rawFeeRebateBps = rawFeeRebateBps / 2n;
    }
  }

  const clampedFeeRebate = clampParameterValue({
    key: "feeRebateBps",
    candidateValue: rawFeeRebateBps,
    previousEffectiveValue: prevMap.feeRebateBps,
    supply,
    collateral,
  });

  // 7. Staker/Node Fee Share (bps); POL Treasury gets exact remainder (10,000 - stakerFeeShareBps)
  let rawStakerFeeShareBps =
    TOKENOMICS_PARAMETER_SPECS.stakerFeeShareBps.defaultValue; // 7,000 bps (70%)
  if (!collateral.isCollateralized) {
    // Route maximum safe share to POL reserve recovery
    rawStakerFeeShareBps = 5_000n;
  } else if (
    collateral.collateralRatioBps < 10_500n ||
    signals.unbondingStressBps > 2_500n
  ) {
    rawStakerFeeShareBps = 6_000n; // 60% stakers / 40% POL
  } else if (
    collateral.collateralRatioBps >= 11_000n &&
    signals.unbondingStressBps < 1_000n
  ) {
    rawStakerFeeShareBps = 7_500n; // 75% stakers / 25% POL
  }

  const clampedStakerShare = clampParameterValue({
    key: "stakerFeeShareBps",
    candidateValue: rawStakerFeeShareBps,
    previousEffectiveValue: prevMap.stakerFeeShareBps,
    supply,
    collateral,
  });

  // 8. L1 Melt Exit Tariff (bps)
  let rawMeltExitTariffBps =
    TOKENOMICS_PARAMETER_SPECS.meltExitTariffBps.defaultValue; // 50 bps
  if (signals.unbondingStressBps > 1_000n) {
    rawMeltExitTariffBps += (signals.unbondingStressBps - 1_000n) / 50n;
  }
  if (collateral.collateralRatioBps < 10_500n) {
    rawMeltExitTariffBps += 50n;
  }
  if (!collateral.isCollateralized) {
    rawMeltExitTariffBps += 100n;
  }

  const clampedMeltTariff = clampParameterValue({
    key: "meltExitTariffBps",
    candidateValue: rawMeltExitTariffBps,
    previousEffectiveValue: prevMap.meltExitTariffBps,
    supply,
    collateral,
  });

  // 9. Unbonding Cooldown (seconds)
  let rawUnbondingCooldownSeconds =
    TOKENOMICS_PARAMETER_SPECS.unbondingCooldownSeconds.defaultValue; // 7 days
  if (signals.unbondingStressBps > 1_500n) {
    const extraDays = (signals.unbondingStressBps - 1_500n) / 500n;
    rawUnbondingCooldownSeconds += extraDays * SECONDS_PER_DAY;
  }
  if (!collateral.isCollateralized) {
    rawUnbondingCooldownSeconds += 7n * SECONDS_PER_DAY;
  } else if (collateral.collateralRatioBps < 10_500n) {
    rawUnbondingCooldownSeconds += 3n * SECONDS_PER_DAY;
  }

  const clampedUnbonding = clampParameterValue({
    key: "unbondingCooldownSeconds",
    candidateValue: rawUnbondingCooldownSeconds,
    previousEffectiveValue: prevMap.unbondingCooldownSeconds,
    supply,
    collateral,
  });

  // 10. Liquidity Buffer Floor (bps)
  let rawLiquidityBufferFloorBps =
    TOKENOMICS_PARAMETER_SPECS.liquidityBufferFloorBps.defaultValue; // 3,000 bps (30%)
  if (signals.unbondingStressBps > 1_000n) {
    rawLiquidityBufferFloorBps += (signals.unbondingStressBps - 1_000n) / 2n;
  }
  if (signals.velocityRatioBps > 15_000n) {
    rawLiquidityBufferFloorBps += (signals.velocityRatioBps - 15_000n) / 10n;
  }
  if (!collateral.isCollateralized) {
    rawLiquidityBufferFloorBps += 1_500n;
  }

  const clampedBufferFloor = clampParameterValue({
    key: "liquidityBufferFloorBps",
    candidateValue: rawLiquidityBufferFloorBps,
    previousEffectiveValue: prevMap.liquidityBufferFloorBps,
    supply,
    collateral,
  });

  const autoByKey: Record<TokenomicsParameterKey, AutoParameterEvaluation> = {
    epochMintQuotaMbzrSubunits: {
      key: "epochMintQuotaMbzrSubunits",
      rawAutoValue: rawEpochMintQuota,
      clampedAutoValue: clampedMintQuota.clampedValue,
      autoClampsApplied: clampedMintQuota.clampsApplied,
    },
    epochSwapQuotaPiStroops: {
      key: "epochSwapQuotaPiStroops",
      rawAutoValue: rawEpochSwapQuota,
      clampedAutoValue: clampedSwapQuota.clampedValue,
      autoClampsApplied: clampedSwapQuota.clampsApplied,
    },
    swapFeeBps: {
      key: "swapFeeBps",
      rawAutoValue: rawSwapFeeBps,
      clampedAutoValue: clampedSwapFee.clampedValue,
      autoClampsApplied: clampedSwapFee.clampsApplied,
    },
    feeRebateBps: {
      key: "feeRebateBps",
      rawAutoValue: rawFeeRebateBps,
      clampedAutoValue: clampedFeeRebate.clampedValue,
      autoClampsApplied: clampedFeeRebate.clampsApplied,
    },
    stakerFeeShareBps: {
      key: "stakerFeeShareBps",
      rawAutoValue: rawStakerFeeShareBps,
      clampedAutoValue: clampedStakerShare.clampedValue,
      autoClampsApplied: clampedStakerShare.clampsApplied,
    },
    meltExitTariffBps: {
      key: "meltExitTariffBps",
      rawAutoValue: rawMeltExitTariffBps,
      clampedAutoValue: clampedMeltTariff.clampedValue,
      autoClampsApplied: clampedMeltTariff.clampsApplied,
    },
    unbondingCooldownSeconds: {
      key: "unbondingCooldownSeconds",
      rawAutoValue: rawUnbondingCooldownSeconds,
      clampedAutoValue: clampedUnbonding.clampedValue,
      autoClampsApplied: clampedUnbonding.clampsApplied,
    },
    liquidityBufferFloorBps: {
      key: "liquidityBufferFloorBps",
      rawAutoValue: rawLiquidityBufferFloorBps,
      clampedAutoValue: clampedBufferFloor.clampedValue,
      autoClampsApplied: clampedBufferFloor.clampsApplied,
    },
    demandMultiplierBps: {
      key: "demandMultiplierBps",
      rawAutoValue: rawDemandMultiplierBps,
      clampedAutoValue: clampedDemand.clampedValue,
      autoClampsApplied: clampedDemand.clampsApplied,
    },
    velocityDampingBps: {
      key: "velocityDampingBps",
      rawAutoValue: rawVelocityDampingBps,
      clampedAutoValue: clampedVelocity.clampedValue,
      autoClampsApplied: clampedVelocity.clampsApplied,
    },
  };

  return { signals, supply, collateral, autoByKey };
}

/**
 * Evaluate the complete Dynamic Tokenomics Engine for the given config and network snapshot.
 * - Always computes AUTO values so operators retain visibility when overrides are active.
 * - Enforces hard invariants (1B supply cap, CR >= 1.0, bounds, per-epoch step clamps)
 *   across BOTH AUTO and MANUAL modes.
 */
export function evaluateTokenomicsEngine(
  config: DynamicTokenomicsConfig,
  networkInput: NetworkEpochInput
): TokenomicsEvaluationResult {
  const prevValues: Partial<Record<TokenomicsParameterKey, bigint>> = {
    ...(networkInput.previousEffectiveValues ?? {}),
  };

  const { signals, supply, collateral, autoByKey } = evaluateAutoParameters(
    networkInput,
    prevValues
  );

  const parameters = {} as Record<
    TokenomicsParameterKey,
    EvaluatedParameterState
  >;
  const effectiveValues = {} as Record<TokenomicsParameterKey, bigint>;
  const autoValues = {} as Record<TokenomicsParameterKey, bigint>;
  const updatedConfigSnapshot = cloneTokenomicsConfig(config);

  for (const key of TOKENOMICS_PARAMETER_KEYS) {
    const entry = config.parameters[key];
    const autoEval = autoByKey[key];
    const spec = TOKENOMICS_PARAMETER_SPECS[key];

    let resolvedMode: TokenomicsMode;
    let overrideScope: "GLOBAL" | "PARAMETER" | "NONE";
    let effectiveRawCandidate: bigint;

    if (config.globalMode === "MANUAL") {
      resolvedMode = "MANUAL";
      overrideScope = "GLOBAL";
      // In global MANUAL mode, pin to explicit manualValue or previous/current effective value (never float silently)
      effectiveRawCandidate =
        entry.manualValue ??
        prevValues[key] ??
        entry.effectiveValue ??
        spec.defaultValue;
    } else if (entry.mode === "MANUAL" && entry.manualValue !== null) {
      resolvedMode = "MANUAL";
      overrideScope = "PARAMETER";
      effectiveRawCandidate = entry.manualValue;
    } else {
      resolvedMode = "AUTO";
      overrideScope = "NONE";
      effectiveRawCandidate = autoEval.rawAutoValue;
    }

    const effectiveClamp = clampParameterValue({
      key,
      candidateValue: effectiveRawCandidate,
      previousEffectiveValue: prevValues[key],
      supply,
      collateral,
    });

    const autoValue = autoEval.clampedAutoValue;
    const effectiveValue = effectiveClamp.clampedValue;
    const deltaEffectiveVsAuto = effectiveValue - autoValue;
    const deltaManualVsAuto =
      entry.manualValue !== null ? entry.manualValue - autoValue : null;

    parameters[key] = {
      key,
      configuredMode: entry.mode,
      resolvedMode,
      overrideScope,
      autoRawValue: autoEval.rawAutoValue,
      autoValue,
      autoClampsApplied: autoEval.autoClampsApplied,
      manualValue: entry.manualValue,
      effectiveRawCandidate,
      effectiveValue,
      clampsApplied: effectiveClamp.clampsApplied,
      divergedFromAuto: effectiveValue !== autoValue,
      deltaEffectiveVsAuto,
      deltaManualVsAuto,
      updatedBy: entry.updatedBy,
      updatedAt: entry.updatedAt,
      reason: entry.reason,
    };

    effectiveValues[key] = effectiveValue;
    autoValues[key] = autoValue;

    updatedConfigSnapshot.parameters[key] = {
      ...entry,
      autoValue,
      effectiveValue,
    };
  }

  const invariants = evaluateHardInvariants(networkInput, effectiveValues);

  const polFeeShareBps = BPS_DENOMINATOR - effectiveValues.stakerFeeShareBps;
  const netSwapFeeAfterRebateBps =
    (effectiveValues.swapFeeBps *
      (BPS_DENOMINATOR - effectiveValues.feeRebateBps)) /
    BPS_DENOMINATOR;
  const maxMintableThisEpochMbzrSubunits =
    effectiveValues.epochMintQuotaMbzrSubunits;
  const maxMintableThisEpochPiStroops = mbzrSubunitsToPiStroops(
    maxMintableThisEpochMbzrSubunits
  );
  const effectiveMintQuotaShareOfHeadroomBps =
    supply.remainingSupplyMbzrSubunits > 0n
      ? (maxMintableThisEpochMbzrSubunits * BPS_DENOMINATOR) /
        supply.remainingSupplyMbzrSubunits
      : 0n;

  return {
    schemaVersion: config.schemaVersion,
    configRevision: config.configRevision,
    epochNumber: networkInput.epochNumber,
    globalMode: config.globalMode,
    signals,
    supply,
    collateral,
    parameters,
    effectiveValues,
    autoValues,
    derived: {
      polFeeShareBps,
      netSwapFeeAfterRebateBps,
      maxMintableThisEpochMbzrSubunits,
      maxMintableThisEpochPiStroops,
      effectiveMintQuotaShareOfHeadroomBps,
    },
    invariants,
    updatedConfigSnapshot,
  };
}
