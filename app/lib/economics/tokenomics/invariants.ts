/**
 * Bazaar Republic — Dynamic Tokenomics Engine
 * Hard Invariants & Safety Clamps (BigInt / Stroop-Safe)
 *
 * Enforces identically across BOTH AUTO and MANUAL modes:
 * 1. 1,000,000,000 mBZR maximum supply cap (10^16 subunits / 10^13 Pi stroops at 1:1,000 peg)
 * 2. CR >= 1.0000 collateral backing invariant (vault Pi * 1,000 >= active mBZR)
 * 3. Parameter [min, max] bounds
 * 4. Per-epoch rate-of-change / step clamps
 * 5. Exact 10,000 bps fee-split conservation
 */

import {
  format7Decimals,
  mbzrSubunitsToPiStroops,
  piStroopsToMbzrSubunits,
} from "../liquidityPoolMath";
import {
  BPS_DENOMINATOR,
  MAX_SUPPLY,
  MAX_SUPPLY_MBZR_SUBUNITS,
  MAX_SUPPLY_PI_STROOPS,
  MIN_COLLATERAL_RATIO_BPS,
  NetworkEpochInput,
  PEG_MBZR_PER_PI,
  PI_STROOPS_PER_MBZR,
  STROOPS_PER_PI,
  SUBUNITS_PER_MBZR,
  TOKENOMICS_PARAMETER_KEYS,
  TOKENOMICS_PARAMETER_SPECS,
  TokenomicsParameterKey,
} from "./schema";

export type ClampReason =
  | "MIN_BOUND"
  | "MAX_BOUND"
  | "EPOCH_STEP_UP_LIMIT"
  | "EPOCH_STEP_DOWN_LIMIT"
  | "SUPPLY_CAP_HEADROOM"
  | "COLLATERAL_RATIO_HALT";

export interface ClampEvent {
  reason: ClampReason;
  before: bigint;
  after: bigint;
  limit: bigint;
  detail: string;
}

export interface SupplyHeadroomReport {
  maxSupplyMbzr: typeof MAX_SUPPLY;
  maxSupplyMbzrSubunits: bigint;
  maxSupplyPiStroops: bigint;
  circulatingMbzrSubunits: bigint;
  remainingSupplyMbzrSubunits: bigint;
  remainingSupplyPiStroops: bigint;
  supplyUtilizationBps: bigint;
  withinMaxSupply: boolean;
  excessAboveCapMbzrSubunits: bigint;
}

export interface CollateralBackingReport {
  vaultCollateralPiStroops: bigint;
  backedMbzrSubunits: bigint;
  activeMbzrSubunits: bigint;
  collateralRatioBps: bigint;
  collateralRatioDecimal: string;
  isCollateralized: boolean; // true iff backedMbzrSubunits >= activeMbzrSubunits (CR >= 1.0)
  surplusMbzrSubunits: bigint;
  deficitMbzrSubunits: bigint;
}

export interface MintCapValidationResult {
  allowed: boolean;
  reason?:
    | "NEGATIVE_CIRCULATING_SUPPLY"
    | "NEGATIVE_MINT_AMOUNT"
    | "CIRCULATING_ALREADY_EXCEEDS_MAX_SUPPLY"
    | "EXCEEDS_1B_MAX_SUPPLY";
  remainingBeforeMintMbzrSubunits: bigint;
  remainingAfterMintMbzrSubunits: bigint;
  exceededByMbzrSubunits: bigint;
}

export interface CollateralOperationValidationResult {
  allowed: boolean;
  reason?:
    | "NEGATIVE_RESULTING_COLLATERAL"
    | "NEGATIVE_RESULTING_SUPPLY"
    | "EXCEEDS_1B_MAX_SUPPLY"
    | "COLLATERAL_RATIO_BELOW_1_0";
  projectedSupply: SupplyHeadroomReport;
  projectedCollateral: CollateralBackingReport;
}

export interface ParameterClampResult {
  key: TokenomicsParameterKey;
  rawValue: bigint;
  clampedValue: bigint;
  wasClamped: boolean;
  clampsApplied: ClampEvent[];
}

export type InvariantCode =
  | "CIRCULATING_WITHIN_1B_CAP"
  | "MINT_QUOTA_WITHIN_1B_HEADROOM"
  | "SWAP_QUOTA_WITHIN_1B_HEADROOM"
  | "COLLATERAL_RATIO_GTE_1_0"
  | "UNDERCOLLATERALIZED_MINT_HALT"
  | "PARAMETER_BOUNDS_VALID"
  | "FEE_SPLIT_CONSERVED";

export interface InvariantViolation {
  code: InvariantCode;
  severity: "CRITICAL" | "ERROR";
  parameterKey?: TokenomicsParameterKey;
  message: string;
}

export interface HardInvariantReport {
  allPassed: boolean;
  supply: SupplyHeadroomReport;
  collateral: CollateralBackingReport;
  violations: InvariantViolation[];
}

export interface ManualValueValidationError {
  code:
    | "UNKNOWN_PARAMETER"
    | "INVALID_BIGINT"
    | "BELOW_MIN_BOUND"
    | "ABOVE_MAX_BOUND"
    | "EXCEEDS_EPOCH_STEP_LIMIT"
    | "EXCEEDS_1B_SUPPLY_HEADROOM"
    | "COLLATERAL_RATIO_BELOW_1_0"
    | "MISSING_OPERATOR"
    | "MISSING_REASON";
  parameterKey?: TokenomicsParameterKey;
  message: string;
}

/** Convert whole mBZR (BigInt) to 10^7 mBZR subunits. */
export function mbzrWholeToSubunits(wholeMbzr: bigint): bigint {
  return wholeMbzr * SUBUNITS_PER_MBZR;
}

/** Convert whole Pi (BigInt) to 10^7 Pi stroops. */
export function piWholeToStroops(wholePi: bigint): bigint {
  return wholePi * STROOPS_PER_PI;
}

/** Safe non-negative conversion from L1 Pi stroops to L2 mBZR subunits (1 Pi = 1,000 mBZR). */
export function piStroopsToMbzrSubunitsSafe(piStroops: bigint): bigint {
  if (piStroops < 0n) {
    throw new Error(`Pi stroops cannot be negative: ${piStroops.toString()}`);
  }
  return piStroopsToMbzrSubunits(piStroops);
}

/** Safe non-negative conversion from L2 mBZR subunits to L1 Pi stroops (1 mBZR = 10,000 Pi stroops). */
export function mbzrSubunitsToPiStroopsSafe(mbzrSubunits: bigint): bigint {
  if (mbzrSubunits < 0n) {
    throw new Error(`mBZR subunits cannot be negative: ${mbzrSubunits.toString()}`);
  }
  return mbzrSubunitsToPiStroops(mbzrSubunits);
}

/**
 * Convert whole mBZR tokens to exact L1 Pi stroops using integer math.
 * 1 mBZR = 10,000 Pi stroops (0.001 Pi).
 */
export function mbzrWholeToPiStroops(wholeMbzr: bigint): bigint {
  if (wholeMbzr < 0n) {
    throw new Error(`Whole mBZR amount cannot be negative: ${wholeMbzr.toString()}`);
  }
  return wholeMbzr * PI_STROOPS_PER_MBZR;
}

/** Format basis points (BigInt) into a fixed 2-decimal percentage string (e.g. 30n -> "0.30%"). */
export function formatBpsAsPercent(bps: bigint): string {
  const negative = bps < 0n;
  const abs = negative ? -bps : bps;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${frac}%`;
}

/** Format a ratio in basis points (10,000 = 1.0000) into a 4-decimal string using pure BigInt math. */
export function formatRatioBpsAsDecimal(ratioBps: bigint): string {
  const negative = ratioBps < 0n;
  const abs = negative ? -ratioBps : ratioBps;
  const whole = abs / BPS_DENOMINATOR;
  const frac = (abs % BPS_DENOMINATOR).toString().padStart(4, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${frac}`;
}

/** Human-readable formatting for any tokenomics lever without float rounding on assets. */
export function formatParameterValue(
  key: TokenomicsParameterKey,
  value: bigint
): string {
  const spec = TOKENOMICS_PARAMETER_SPECS[key];
  switch (spec.unit) {
    case "MBZR_SUBUNITS":
      return `${format7Decimals(value)} mBZR`;
    case "PI_STROOPS":
      return `${format7Decimals(value)} Pi`;
    case "BPS":
      return `${value.toString()} bps (${formatBpsAsPercent(value)})`;
    case "SECONDS": {
      const wholeDays = value / 86_400n;
      const remHours = (value % 86_400n) / 3_600n;
      return `${value.toString()}s (${wholeDays.toString()}d ${remHours.toString()}h)`;
    }
  }
}

/** Compute remaining supply headroom under the immutable 1,000,000,000 mBZR cap. */
export function computeSupplyHeadroom(
  circulatingMbzrSubunits: bigint
): SupplyHeadroomReport {
  const validNonNegative = circulatingMbzrSubunits >= 0n;
  const withinMaxSupply =
    validNonNegative && circulatingMbzrSubunits <= MAX_SUPPLY_MBZR_SUBUNITS;

  const remainingSupplyMbzrSubunits = !validNonNegative
    ? MAX_SUPPLY_MBZR_SUBUNITS
    : circulatingMbzrSubunits >= MAX_SUPPLY_MBZR_SUBUNITS
      ? 0n
      : MAX_SUPPLY_MBZR_SUBUNITS - circulatingMbzrSubunits;

  const excessAboveCapMbzrSubunits =
    circulatingMbzrSubunits > MAX_SUPPLY_MBZR_SUBUNITS
      ? circulatingMbzrSubunits - MAX_SUPPLY_MBZR_SUBUNITS
      : 0n;

  const clampedCirculating = circulatingMbzrSubunits < 0n ? 0n : circulatingMbzrSubunits;
  const supplyUtilizationBps =
    (clampedCirculating * BPS_DENOMINATOR) / MAX_SUPPLY_MBZR_SUBUNITS;

  return {
    maxSupplyMbzr: MAX_SUPPLY,
    maxSupplyMbzrSubunits: MAX_SUPPLY_MBZR_SUBUNITS,
    maxSupplyPiStroops: MAX_SUPPLY_PI_STROOPS,
    circulatingMbzrSubunits,
    remainingSupplyMbzrSubunits,
    remainingSupplyPiStroops: mbzrSubunitsToPiStroops(remainingSupplyMbzrSubunits),
    supplyUtilizationBps,
    withinMaxSupply,
    excessAboveCapMbzrSubunits,
  };
}

/**
 * Evaluate L1 Pi collateral backing against circulating L2 mBZR at the 1 Pi = 1,000 mBZR peg.
 * Strictly checks `vaultCollateralPiStroops * 1_000n >= activeMbzrSubunits` (CR >= 1.0).
 */
export function evaluateCollateralBacking(
  vaultCollateralPiStroops: bigint,
  activeMbzrSubunits: bigint
): CollateralBackingReport {
  if (vaultCollateralPiStroops < 0n || activeMbzrSubunits < 0n) {
    return {
      vaultCollateralPiStroops,
      backedMbzrSubunits:
        vaultCollateralPiStroops > 0n ? piStroopsToMbzrSubunits(vaultCollateralPiStroops) : 0n,
      activeMbzrSubunits,
      collateralRatioBps: 0n,
      collateralRatioDecimal: "0.0000",
      isCollateralized: false,
      surplusMbzrSubunits: 0n,
      deficitMbzrSubunits: activeMbzrSubunits > 0n ? activeMbzrSubunits : 0n,
    };
  }

  const backedMbzrSubunits = piStroopsToMbzrSubunits(vaultCollateralPiStroops);
  const isCollateralized = backedMbzrSubunits >= activeMbzrSubunits;

  const collateralRatioBps =
    activeMbzrSubunits === 0n
      ? MIN_COLLATERAL_RATIO_BPS
      : (backedMbzrSubunits * BPS_DENOMINATOR) / activeMbzrSubunits;

  const surplusMbzrSubunits = isCollateralized
    ? backedMbzrSubunits - activeMbzrSubunits
    : 0n;
  const deficitMbzrSubunits = isCollateralized
    ? 0n
    : activeMbzrSubunits - backedMbzrSubunits;

  return {
    vaultCollateralPiStroops,
    backedMbzrSubunits,
    activeMbzrSubunits,
    collateralRatioBps,
    collateralRatioDecimal: formatRatioBpsAsDecimal(collateralRatioBps),
    isCollateralized,
    surplusMbzrSubunits,
    deficitMbzrSubunits,
  };
}

/** Validate a proposed mint amount against the 1,000,000,000 mBZR hard supply cap. */
export function validateMintAgainstSupplyCap(
  circulatingMbzrSubunits: bigint,
  proposedMintMbzrSubunits: bigint
): MintCapValidationResult {
  if (circulatingMbzrSubunits < 0n) {
    return {
      allowed: false,
      reason: "NEGATIVE_CIRCULATING_SUPPLY",
      remainingBeforeMintMbzrSubunits: 0n,
      remainingAfterMintMbzrSubunits: 0n,
      exceededByMbzrSubunits: 0n,
    };
  }

  const headroom = computeSupplyHeadroom(circulatingMbzrSubunits);

  if (proposedMintMbzrSubunits < 0n) {
    return {
      allowed: false,
      reason: "NEGATIVE_MINT_AMOUNT",
      remainingBeforeMintMbzrSubunits: headroom.remainingSupplyMbzrSubunits,
      remainingAfterMintMbzrSubunits: headroom.remainingSupplyMbzrSubunits,
      exceededByMbzrSubunits: 0n,
    };
  }

  if (!headroom.withinMaxSupply) {
    return {
      allowed: false,
      reason: "CIRCULATING_ALREADY_EXCEEDS_MAX_SUPPLY",
      remainingBeforeMintMbzrSubunits: 0n,
      remainingAfterMintMbzrSubunits: 0n,
      exceededByMbzrSubunits:
        headroom.excessAboveCapMbzrSubunits + proposedMintMbzrSubunits,
    };
  }

  const projectedSupply = circulatingMbzrSubunits + proposedMintMbzrSubunits;
  if (projectedSupply > MAX_SUPPLY_MBZR_SUBUNITS) {
    return {
      allowed: false,
      reason: "EXCEEDS_1B_MAX_SUPPLY",
      remainingBeforeMintMbzrSubunits: headroom.remainingSupplyMbzrSubunits,
      remainingAfterMintMbzrSubunits: 0n,
      exceededByMbzrSubunits: projectedSupply - MAX_SUPPLY_MBZR_SUBUNITS,
    };
  }

  return {
    allowed: true,
    remainingBeforeMintMbzrSubunits: headroom.remainingSupplyMbzrSubunits,
    remainingAfterMintMbzrSubunits: MAX_SUPPLY_MBZR_SUBUNITS - projectedSupply,
    exceededByMbzrSubunits: 0n,
  };
}

/**
 * Validate any mint/burn/collateral-change transition against BOTH:
 * - MAX_SUPPLY (1,000,000,000 mBZR)
 * - CR >= 1.0000 collateral backing
 */
export function validateCollateralAndSupplyOperation(params: {
  vaultCollateralPiStroops: bigint;
  circulatingMbzrSubunits: bigint;
  deltaCollateralPiStroops: bigint;
  deltaMbzrSubunits: bigint;
}): CollateralOperationValidationResult {
  const nextCollateralPi =
    params.vaultCollateralPiStroops + params.deltaCollateralPiStroops;
  const nextCirculatingMbzr =
    params.circulatingMbzrSubunits + params.deltaMbzrSubunits;

  const projectedSupply = computeSupplyHeadroom(nextCirculatingMbzr);
  const projectedCollateral = evaluateCollateralBacking(
    nextCollateralPi,
    nextCirculatingMbzr
  );

  if (nextCollateralPi < 0n) {
    return {
      allowed: false,
      reason: "NEGATIVE_RESULTING_COLLATERAL",
      projectedSupply,
      projectedCollateral,
    };
  }

  if (nextCirculatingMbzr < 0n) {
    return {
      allowed: false,
      reason: "NEGATIVE_RESULTING_SUPPLY",
      projectedSupply,
      projectedCollateral,
    };
  }

  if (!projectedSupply.withinMaxSupply) {
    return {
      allowed: false,
      reason: "EXCEEDS_1B_MAX_SUPPLY",
      projectedSupply,
      projectedCollateral,
    };
  }

  if (!projectedCollateral.isCollateralized) {
    return {
      allowed: false,
      reason: "COLLATERAL_RATIO_BELOW_1_0",
      projectedSupply,
      projectedCollateral,
    };
  }

  return {
    allowed: true,
    projectedSupply,
    projectedCollateral,
  };
}

/**
 * Apply hard safety clamps to a candidate parameter value in strict safety order:
 * 1. Parameter [min, max] bounds
 * 2. Per-epoch rate-of-change / step clamp against previousEffectiveValue
 * 3. Non-negotiable 1,000,000,000 supply cap headroom & CR >= 1.0 mint halt LAST
 *    (so step-clamping can never override solvency or the 1B supply ceiling).
 */
export function clampParameterValue(params: {
  key: TokenomicsParameterKey;
  candidateValue: bigint;
  previousEffectiveValue?: bigint;
  supply: SupplyHeadroomReport;
  collateral: CollateralBackingReport;
}): ParameterClampResult {
  const spec = TOKENOMICS_PARAMETER_SPECS[params.key];
  const clampsApplied: ClampEvent[] = [];
  let value = params.candidateValue;

  // 1. Parameter [min, max] bounds
  if (value < spec.min) {
    clampsApplied.push({
      reason: "MIN_BOUND",
      before: value,
      after: spec.min,
      limit: spec.min,
      detail: `${spec.key} raised to minimum bound ${spec.min.toString()}.`,
    });
    value = spec.min;
  } else if (value > spec.max) {
    clampsApplied.push({
      reason: "MAX_BOUND",
      before: value,
      after: spec.max,
      limit: spec.max,
      detail: `${spec.key} capped at maximum bound ${spec.max.toString()}.`,
    });
    value = spec.max;
  }

  // 2. Per-epoch step / rate-of-change clamp
  if (params.previousEffectiveValue !== undefined) {
    const upperStep = params.previousEffectiveValue + spec.maxStepPerEpoch;
    const lowerStep =
      params.previousEffectiveValue > spec.maxStepPerEpoch
        ? params.previousEffectiveValue - spec.maxStepPerEpoch
        : 0n;

    const effectiveUpper = upperStep < spec.max ? upperStep : spec.max;
    const effectiveLower = lowerStep > spec.min ? lowerStep : spec.min;

    if (value > effectiveUpper) {
      clampsApplied.push({
        reason: "EPOCH_STEP_UP_LIMIT",
        before: value,
        after: effectiveUpper,
        limit: spec.maxStepPerEpoch,
        detail: `${spec.key} upward change limited to +${spec.maxStepPerEpoch.toString()} from previous epoch value ${params.previousEffectiveValue.toString()}.`,
      });
      value = effectiveUpper;
    } else if (value < effectiveLower) {
      clampsApplied.push({
        reason: "EPOCH_STEP_DOWN_LIMIT",
        before: value,
        after: effectiveLower,
        limit: spec.maxStepPerEpoch,
        detail: `${spec.key} downward change limited to -${spec.maxStepPerEpoch.toString()} from previous epoch value ${params.previousEffectiveValue.toString()}.`,
      });
      value = effectiveLower;
    }
  }

  // 3. Hard non-negotiable solvency (CR >= 1.0) and 1B supply headroom ceilings
  if (params.key === "epochMintQuotaMbzrSubunits") {
    if (!params.collateral.isCollateralized && value > 0n) {
      clampsApplied.push({
        reason: "COLLATERAL_RATIO_HALT",
        before: value,
        after: 0n,
        limit: MIN_COLLATERAL_RATIO_BPS,
        detail: `Collateralization ratio ${params.collateral.collateralRatioDecimal} < 1.0000; epoch mint quota halted to 0.`,
      });
      value = 0n;
    } else if (value > params.supply.remainingSupplyMbzrSubunits) {
      clampsApplied.push({
        reason: "SUPPLY_CAP_HEADROOM",
        before: value,
        after: params.supply.remainingSupplyMbzrSubunits,
        limit: params.supply.remainingSupplyMbzrSubunits,
        detail: `Epoch mint quota capped at remaining 1B supply headroom (${params.supply.remainingSupplyMbzrSubunits.toString()} subunits).`,
      });
      value = params.supply.remainingSupplyMbzrSubunits;
    }
  }

  if (params.key === "epochSwapQuotaPiStroops") {
    const maxSwapPiForHeadroom = params.supply.remainingSupplyPiStroops;
    if (value > maxSwapPiForHeadroom) {
      clampsApplied.push({
        reason: "SUPPLY_CAP_HEADROOM",
        before: value,
        after: maxSwapPiForHeadroom,
        limit: maxSwapPiForHeadroom,
        detail: `Epoch swap quota capped at remaining 1B supply Pi equivalent (${maxSwapPiForHeadroom.toString()} stroops).`,
      });
      value = maxSwapPiForHeadroom;
    }
  }

  return {
    key: params.key,
    rawValue: params.candidateValue,
    clampedValue: value,
    wasClamped: clampsApplied.length > 0,
    clampsApplied,
  };
}

/**
 * Validate a proposed MANUAL operator value before persisting to config.
 * Enforces bounds, optional per-epoch step limit, and (when live network input is
 * provided) remaining 1B supply headroom & CR >= 1.0 checks.
 */
export function validateManualCandidateValue(params: {
  key: TokenomicsParameterKey;
  candidateValue: bigint;
  previousEffectiveValue?: bigint;
  networkInput?: NetworkEpochInput;
  enforceStepLimit?: boolean;
}): ManualValueValidationError[] {
  const errors: ManualValueValidationError[] = [];
  const spec = TOKENOMICS_PARAMETER_SPECS[params.key];

  if (!spec) {
    errors.push({
      code: "UNKNOWN_PARAMETER",
      message: `Unknown tokenomics parameter key: "${String(params.key)}".`,
    });
    return errors;
  }

  if (typeof params.candidateValue !== "bigint") {
    errors.push({
      code: "INVALID_BIGINT",
      parameterKey: params.key,
      message: `Manual override for ${params.key} must be an exact BigInt value.`,
    });
    return errors;
  }

  if (params.candidateValue < spec.min) {
    errors.push({
      code: "BELOW_MIN_BOUND",
      parameterKey: params.key,
      message: `${params.key} value ${params.candidateValue.toString()} is below minimum bound ${spec.min.toString()}.`,
    });
  }

  if (params.candidateValue > spec.max) {
    errors.push({
      code: "ABOVE_MAX_BOUND",
      parameterKey: params.key,
      message: `${params.key} value ${params.candidateValue.toString()} exceeds maximum bound ${spec.max.toString()}.`,
    });
  }

  if (params.enforceStepLimit && params.previousEffectiveValue !== undefined) {
    const delta =
      params.candidateValue >= params.previousEffectiveValue
        ? params.candidateValue - params.previousEffectiveValue
        : params.previousEffectiveValue - params.candidateValue;
    if (delta > spec.maxStepPerEpoch) {
      errors.push({
        code: "EXCEEDS_EPOCH_STEP_LIMIT",
        parameterKey: params.key,
        message: `${params.key} delta ${delta.toString()} exceeds per-epoch step limit ${spec.maxStepPerEpoch.toString()} (previous: ${params.previousEffectiveValue.toString()}).`,
      });
    }
  }

  if (params.networkInput) {
    const supply = computeSupplyHeadroom(params.networkInput.circulatingMbzrSubunits);
    const collateral = evaluateCollateralBacking(
      params.networkInput.vaultCollateralPiStroops,
      params.networkInput.circulatingMbzrSubunits
    );

    if (params.key === "epochMintQuotaMbzrSubunits") {
      if (!collateral.isCollateralized && params.candidateValue > 0n) {
        errors.push({
          code: "COLLATERAL_RATIO_BELOW_1_0",
          parameterKey: params.key,
          message: `Cannot set positive epochMintQuotaMbzrSubunits while CR is ${collateral.collateralRatioDecimal} (< 1.0000).`,
        });
      }
      if (params.candidateValue > supply.remainingSupplyMbzrSubunits) {
        errors.push({
          code: "EXCEEDS_1B_SUPPLY_HEADROOM",
          parameterKey: params.key,
          message: `epochMintQuotaMbzrSubunits (${params.candidateValue.toString()}) exceeds remaining 1B supply headroom (${supply.remainingSupplyMbzrSubunits.toString()}).`,
        });
      }
    }

    if (params.key === "epochSwapQuotaPiStroops") {
      const impliedMbzr =
        params.candidateValue >= 0n
          ? params.candidateValue * PEG_MBZR_PER_PI
          : 0n;
      if (impliedMbzr > supply.remainingSupplyMbzrSubunits) {
        errors.push({
          code: "EXCEEDS_1B_SUPPLY_HEADROOM",
          parameterKey: params.key,
          message: `epochSwapQuotaPiStroops (${params.candidateValue.toString()} stroops => ${impliedMbzr.toString()} mBZR subunits) exceeds remaining 1B supply headroom (${supply.remainingSupplyMbzrSubunits.toString()}).`,
        });
      }
    }
  }

  return errors;
}

/** Verify all system-wide hard invariants after parameter resolution. */
export function evaluateHardInvariants(
  networkInput: NetworkEpochInput,
  effectiveValues: Record<TokenomicsParameterKey, bigint>
): HardInvariantReport {
  const supply = computeSupplyHeadroom(networkInput.circulatingMbzrSubunits);
  const collateral = evaluateCollateralBacking(
    networkInput.vaultCollateralPiStroops,
    networkInput.circulatingMbzrSubunits
  );
  const violations: InvariantViolation[] = [];

  if (!supply.withinMaxSupply) {
    violations.push({
      code: "CIRCULATING_WITHIN_1B_CAP",
      severity: "CRITICAL",
      message: `Circulating mBZR (${networkInput.circulatingMbzrSubunits.toString()} subunits) violates 1,000,000,000 mBZR cap (${MAX_SUPPLY_MBZR_SUBUNITS.toString()}).`,
    });
  }

  if (
    effectiveValues.epochMintQuotaMbzrSubunits > supply.remainingSupplyMbzrSubunits
  ) {
    violations.push({
      code: "MINT_QUOTA_WITHIN_1B_HEADROOM",
      severity: "CRITICAL",
      parameterKey: "epochMintQuotaMbzrSubunits",
      message: `Effective epochMintQuotaMbzrSubunits (${effectiveValues.epochMintQuotaMbzrSubunits.toString()}) exceeds remaining 1B headroom (${supply.remainingSupplyMbzrSubunits.toString()}).`,
    });
  }

  const swapQuotaMbzr =
    effectiveValues.epochSwapQuotaPiStroops >= 0n
      ? piStroopsToMbzrSubunits(effectiveValues.epochSwapQuotaPiStroops)
      : 0n;
  if (swapQuotaMbzr > supply.remainingSupplyMbzrSubunits) {
    violations.push({
      code: "SWAP_QUOTA_WITHIN_1B_HEADROOM",
      severity: "CRITICAL",
      parameterKey: "epochSwapQuotaPiStroops",
      message: `Effective epochSwapQuotaPiStroops (${effectiveValues.epochSwapQuotaPiStroops.toString()}) implies ${swapQuotaMbzr.toString()} mBZR subunits > remaining 1B headroom (${supply.remainingSupplyMbzrSubunits.toString()}).`,
    });
  }

  if (!collateral.isCollateralized) {
    violations.push({
      code: "COLLATERAL_RATIO_GTE_1_0",
      severity: "CRITICAL",
      message: `Vault collateral ratio ${collateral.collateralRatioDecimal} is below hard floor 1.0000 (deficit: ${collateral.deficitMbzrSubunits.toString()} mBZR subunits).`,
    });

    if (effectiveValues.epochMintQuotaMbzrSubunits > 0n) {
      violations.push({
        code: "UNDERCOLLATERALIZED_MINT_HALT",
        severity: "CRITICAL",
        parameterKey: "epochMintQuotaMbzrSubunits",
        message: `Mint quota must be 0 when CR < 1.0000, got ${effectiveValues.epochMintQuotaMbzrSubunits.toString()}.`,
      });
    }
  }

  for (const key of TOKENOMICS_PARAMETER_KEYS) {
    const spec = TOKENOMICS_PARAMETER_SPECS[key];
    const v = effectiveValues[key];
    if (v < spec.min || v > spec.max) {
      violations.push({
        code: "PARAMETER_BOUNDS_VALID",
        severity: "ERROR",
        parameterKey: key,
        message: `Effective ${key} (${v.toString()}) is outside [${spec.min.toString()}, ${spec.max.toString()}].`,
      });
    }
  }

  const polShare = BPS_DENOMINATOR - effectiveValues.stakerFeeShareBps;
  if (
    effectiveValues.stakerFeeShareBps + polShare !== BPS_DENOMINATOR ||
    polShare < 0n
  ) {
    violations.push({
      code: "FEE_SPLIT_CONSERVED",
      severity: "ERROR",
      parameterKey: "stakerFeeShareBps",
      message: `Fee split must sum to ${BPS_DENOMINATOR.toString()} bps.`,
    });
  }

  return {
    allPassed: violations.length === 0,
    supply,
    collateral,
    violations,
  };
}
