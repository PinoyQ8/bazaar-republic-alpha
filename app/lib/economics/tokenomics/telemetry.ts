/**
 * Bazaar Republic — Dynamic Tokenomics Engine
 * Side-by-Side Comparison & Read-Only Preview Telemetry Service
 *
 * Produces JSON-serializable telemetry payloads comparing:
 *   AUTO vs. MANUAL vs. EFFECTIVE
 * plus remaining headroom under 1,000,000,000 mBZR and CR >= 1.0 backing status,
 * without ever altering live ledger balances or persisted state.
 */

import { format7Decimals } from "../liquidityPoolMath";
import {
  TokenomicsEvaluationResult,
  evaluateTokenomicsEngine,
} from "./evaluator";
import {
  ClampEvent,
  ClampReason,
  InvariantViolation,
  ManualValueValidationError,
  formatBpsAsPercent,
  formatParameterValue,
} from "./invariants";
import {
  BatchOverrideUpdateItem,
  SetGlobalModeOptions,
  batchUpdateParameterOverrides,
  setGlobalTokenomicsMode,
} from "./overrides";
import {
  DynamicTokenomicsConfig,
  MAX_SUPPLY,
  NetworkEpochInput,
  TOKENOMICS_PARAMETER_KEYS,
  TOKENOMICS_PARAMETER_SPECS,
  TOKENOMICS_SCHEMA_VERSION,
  TokenomicsMode,
  TokenomicsParameterCategory,
  TokenomicsParameterKey,
  TokenomicsParameterUnit,
} from "./schema";

export interface SerializedClampEvent {
  reason: ClampReason;
  before: string;
  after: string;
  limit: string;
  detail: string;
}

export interface ParameterSideBySideRow {
  key: TokenomicsParameterKey;
  label: string;
  category: TokenomicsParameterCategory;
  unit: TokenomicsParameterUnit;
  configuredMode: TokenomicsMode;
  resolvedMode: TokenomicsMode;
  overrideScope: "GLOBAL" | "PARAMETER" | "NONE";
  autoValue: string;
  autoFormatted: string;
  manualValue: string | null;
  manualFormatted: string | null;
  effectiveValue: string;
  effectiveFormatted: string;
  deltaEffectiveVsAuto: string;
  deltaManualVsAuto: string | null;
  divergedFromAuto: boolean;
  bounds: {
    min: string;
    max: string;
    maxStepPerEpoch: string;
  };
  clampsApplied: SerializedClampEvent[];
  autoClampsApplied: SerializedClampEvent[];
  metadata: {
    updatedBy: string | null;
    updatedAt: string | null;
    reason: string | null;
  };
}

export interface TokenomicsSideBySideTelemetry {
  schemaVersion: typeof TOKENOMICS_SCHEMA_VERSION;
  configRevision: number;
  generatedAt: string;
  readOnlyPreview: true;
  epochNumber: number;
  globalMode: TokenomicsMode;
  globalMetadata: {
    updatedBy: string | null;
    updatedAt: string | null;
    reason: string | null;
  };
  peg: {
    mbzrPerPi: string;
    stroopsPerPi: string;
    subunitsPerMbzr: string;
    piStroopsPerMbzr: string;
  };
  supplyHeadroom: {
    maxSupplyMbzr: typeof MAX_SUPPLY;
    maxSupplyMbzrSubunits: string;
    maxSupplyMbzrFormatted: string;
    maxSupplyPiStroops: string;
    maxSupplyPiFormatted: string;
    circulatingMbzrSubunits: string;
    circulatingMbzrFormatted: string;
    remainingHeadroomMbzrSubunits: string;
    remainingHeadroomMbzrFormatted: string;
    remainingHeadroomPiStroops: string;
    remainingHeadroomPiFormatted: string;
    supplyUtilizationBps: string;
    supplyUtilizationPct: string;
    withinMaxSupply: boolean;
    excessAboveCapMbzrSubunits: string;
  };
  collateral: {
    vaultCollateralPiStroops: string;
    vaultCollateralPiFormatted: string;
    backedMbzrSubunits: string;
    backedMbzrFormatted: string;
    activeMbzrSubunits: string;
    activeMbzrFormatted: string;
    collateralRatioBps: string;
    collateralRatioDecimal: string;
    isCollateralized: boolean;
    surplusMbzrSubunits: string;
    surplusMbzrFormatted: string;
    deficitMbzrSubunits: string;
    deficitMbzrFormatted: string;
  };
  derived: {
    polFeeShareBps: string;
    polFeeSharePct: string;
    netSwapFeeAfterRebateBps: string;
    netSwapFeeAfterRebatePct: string;
    maxMintableThisEpochMbzrSubunits: string;
    maxMintableThisEpochMbzrFormatted: string;
    maxMintableThisEpochPiStroops: string;
    maxMintableThisEpochPiFormatted: string;
    effectiveMintQuotaShareOfHeadroomBps: string;
    effectiveMintQuotaShareOfHeadroomPct: string;
  };
  summary: {
    totalParameters: number;
    autoParameterCount: number;
    manualParameterCount: number;
    divergedFromAutoCount: number;
    clampedParameterCount: number;
    allInvariantsPassed: boolean;
    violationCount: number;
  };
  comparison: ParameterSideBySideRow[];
  invariants: {
    allPassed: boolean;
    violations: InvariantViolation[];
  };
}

export interface OverridePreviewTelemetryResult {
  valid: boolean;
  liveLedgerMutated: false;
  errors: ManualValueValidationError[];
  warnings: string[];
  currentTelemetry: TokenomicsSideBySideTelemetry;
  previewTelemetry: TokenomicsSideBySideTelemetry | null;
}

function serializeClamps(clamps: ClampEvent[]): SerializedClampEvent[] {
  return clamps.map((c) => ({
    reason: c.reason,
    before: c.before.toString(),
    after: c.after.toString(),
    limit: c.limit.toString(),
    detail: c.detail,
  }));
}

/**
 * Format an already-computed TokenomicsEvaluationResult into a JSON-safe
 * side-by-side telemetry payload (auto vs. manual vs. effective + 1B headroom).
 */
export function formatEvaluationTelemetry(
  config: DynamicTokenomicsConfig,
  evaluation: TokenomicsEvaluationResult,
  options?: { generatedAt?: Date }
): TokenomicsSideBySideTelemetry {
  const generatedAt = (options?.generatedAt ?? new Date()).toISOString();

  let autoParameterCount = 0;
  let manualParameterCount = 0;
  let divergedFromAutoCount = 0;
  let clampedParameterCount = 0;

  const comparison: ParameterSideBySideRow[] = TOKENOMICS_PARAMETER_KEYS.map(
    (key) => {
      const spec = TOKENOMICS_PARAMETER_SPECS[key];
      const p = evaluation.parameters[key];

      if (p.resolvedMode === "AUTO") autoParameterCount += 1;
      else manualParameterCount += 1;
      if (p.divergedFromAuto) divergedFromAutoCount += 1;
      if (p.clampsApplied.length > 0) clampedParameterCount += 1;

      return {
        key,
        label: spec.label,
        category: spec.category,
        unit: spec.unit,
        configuredMode: p.configuredMode,
        resolvedMode: p.resolvedMode,
        overrideScope: p.overrideScope,
        autoValue: p.autoValue.toString(),
        autoFormatted: formatParameterValue(key, p.autoValue),
        manualValue: p.manualValue !== null ? p.manualValue.toString() : null,
        manualFormatted:
          p.manualValue !== null
            ? formatParameterValue(key, p.manualValue)
            : null,
        effectiveValue: p.effectiveValue.toString(),
        effectiveFormatted: formatParameterValue(key, p.effectiveValue),
        deltaEffectiveVsAuto: p.deltaEffectiveVsAuto.toString(),
        deltaManualVsAuto:
          p.deltaManualVsAuto !== null ? p.deltaManualVsAuto.toString() : null,
        divergedFromAuto: p.divergedFromAuto,
        bounds: {
          min: spec.min.toString(),
          max: spec.max.toString(),
          maxStepPerEpoch: spec.maxStepPerEpoch.toString(),
        },
        clampsApplied: serializeClamps(p.clampsApplied),
        autoClampsApplied: serializeClamps(p.autoClampsApplied),
        metadata: {
          updatedBy: p.updatedBy,
          updatedAt: p.updatedAt,
          reason: p.reason,
        },
      };
    }
  );

  const { supply, collateral, derived, invariants } = evaluation;

  return {
    schemaVersion: evaluation.schemaVersion,
    configRevision: evaluation.configRevision,
    generatedAt,
    readOnlyPreview: true,
    epochNumber: evaluation.epochNumber,
    globalMode: evaluation.globalMode,
    globalMetadata: {
      updatedBy: config.globalUpdatedBy,
      updatedAt: config.globalUpdatedAt,
      reason: config.globalReason,
    },
    peg: {
      mbzrPerPi: config.pegMbzrPerPi.toString(),
      stroopsPerPi: config.stroopsPerPi.toString(),
      subunitsPerMbzr: config.subunitsPerMbzr.toString(),
      piStroopsPerMbzr: config.piStroopsPerMbzr.toString(),
    },
    supplyHeadroom: {
      maxSupplyMbzr: supply.maxSupplyMbzr,
      maxSupplyMbzrSubunits: supply.maxSupplyMbzrSubunits.toString(),
      maxSupplyMbzrFormatted: format7Decimals(supply.maxSupplyMbzrSubunits),
      maxSupplyPiStroops: supply.maxSupplyPiStroops.toString(),
      maxSupplyPiFormatted: format7Decimals(supply.maxSupplyPiStroops),
      circulatingMbzrSubunits: supply.circulatingMbzrSubunits.toString(),
      circulatingMbzrFormatted: format7Decimals(supply.circulatingMbzrSubunits),
      remainingHeadroomMbzrSubunits:
        supply.remainingSupplyMbzrSubunits.toString(),
      remainingHeadroomMbzrFormatted: format7Decimals(
        supply.remainingSupplyMbzrSubunits
      ),
      remainingHeadroomPiStroops: supply.remainingSupplyPiStroops.toString(),
      remainingHeadroomPiFormatted: format7Decimals(
        supply.remainingSupplyPiStroops
      ),
      supplyUtilizationBps: supply.supplyUtilizationBps.toString(),
      supplyUtilizationPct: formatBpsAsPercent(supply.supplyUtilizationBps),
      withinMaxSupply: supply.withinMaxSupply,
      excessAboveCapMbzrSubunits: supply.excessAboveCapMbzrSubunits.toString(),
    },
    collateral: {
      vaultCollateralPiStroops: collateral.vaultCollateralPiStroops.toString(),
      vaultCollateralPiFormatted: format7Decimals(
        collateral.vaultCollateralPiStroops
      ),
      backedMbzrSubunits: collateral.backedMbzrSubunits.toString(),
      backedMbzrFormatted: format7Decimals(collateral.backedMbzrSubunits),
      activeMbzrSubunits: collateral.activeMbzrSubunits.toString(),
      activeMbzrFormatted: format7Decimals(collateral.activeMbzrSubunits),
      collateralRatioBps: collateral.collateralRatioBps.toString(),
      collateralRatioDecimal: collateral.collateralRatioDecimal,
      isCollateralized: collateral.isCollateralized,
      surplusMbzrSubunits: collateral.surplusMbzrSubunits.toString(),
      surplusMbzrFormatted: format7Decimals(collateral.surplusMbzrSubunits),
      deficitMbzrSubunits: collateral.deficitMbzrSubunits.toString(),
      deficitMbzrFormatted: format7Decimals(collateral.deficitMbzrSubunits),
    },
    derived: {
      polFeeShareBps: derived.polFeeShareBps.toString(),
      polFeeSharePct: formatBpsAsPercent(derived.polFeeShareBps),
      netSwapFeeAfterRebateBps: derived.netSwapFeeAfterRebateBps.toString(),
      netSwapFeeAfterRebatePct: formatBpsAsPercent(
        derived.netSwapFeeAfterRebateBps
      ),
      maxMintableThisEpochMbzrSubunits:
        derived.maxMintableThisEpochMbzrSubunits.toString(),
      maxMintableThisEpochMbzrFormatted: format7Decimals(
        derived.maxMintableThisEpochMbzrSubunits
      ),
      maxMintableThisEpochPiStroops:
        derived.maxMintableThisEpochPiStroops.toString(),
      maxMintableThisEpochPiFormatted: format7Decimals(
        derived.maxMintableThisEpochPiStroops
      ),
      effectiveMintQuotaShareOfHeadroomBps:
        derived.effectiveMintQuotaShareOfHeadroomBps.toString(),
      effectiveMintQuotaShareOfHeadroomPct: formatBpsAsPercent(
        derived.effectiveMintQuotaShareOfHeadroomBps
      ),
    },
    summary: {
      totalParameters: TOKENOMICS_PARAMETER_KEYS.length,
      autoParameterCount,
      manualParameterCount,
      divergedFromAutoCount,
      clampedParameterCount,
      allInvariantsPassed: invariants.allPassed,
      violationCount: invariants.violations.length,
    },
    comparison,
    invariants: {
      allPassed: invariants.allPassed,
      violations: invariants.violations,
    },
  };
}

/**
 * Produce a read-only side-by-side comparison payload (AUTO vs. MANUAL vs. EFFECTIVE
 * + remaining headroom under 1,000,000,000 mBZR) without altering config or live ledger balances.
 */
export function buildSideBySideTelemetry(
  config: DynamicTokenomicsConfig,
  networkInput: NetworkEpochInput,
  options?: { generatedAt?: Date }
): TokenomicsSideBySideTelemetry {
  const evaluation = evaluateTokenomicsEngine(config, networkInput);
  return formatEvaluationTelemetry(config, evaluation, options);
}

/**
 * Dry-run preview of proposed global mode and/or per-parameter MANUAL overrides.
 * Returns both current and preview side-by-side telemetry without mutating config or ledger state.
 */
export function previewOverridesTelemetry(params: {
  config: DynamicTokenomicsConfig;
  networkInput: NetworkEpochInput;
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
}): OverridePreviewTelemetryResult {
  const now = params.now ?? new Date();
  const currentTelemetry = buildSideBySideTelemetry(
    params.config,
    params.networkInput,
    { generatedAt: now }
  );

  let workingConfig = params.config;
  const warnings: string[] = [];

  if (params.targetGlobalMode !== undefined) {
    const modeRes = setGlobalTokenomicsMode(
      workingConfig,
      params.targetGlobalMode,
      {
        updatedBy: params.updatedBy,
        reason: params.reason,
        now,
        networkInput: params.networkInput,
        preserveParameterOverrides:
          params.globalModeOptions?.preserveParameterOverrides,
        clearManualValues: params.globalModeOptions?.clearManualValues,
      }
    );
    if (!modeRes.ok) {
      return {
        valid: false,
        liveLedgerMutated: false,
        errors: modeRes.errors,
        warnings: modeRes.warnings,
        currentTelemetry,
        previewTelemetry: null,
      };
    }
    workingConfig = modeRes.config;
    warnings.push(...modeRes.warnings);
  }

  if (params.parameterUpdates && params.parameterUpdates.length > 0) {
    const batchRes = batchUpdateParameterOverrides(
      workingConfig,
      params.parameterUpdates,
      {
        updatedBy: params.updatedBy,
        reason: params.reason,
        now,
        networkInput: params.networkInput,
        enforceStepLimitOnSet: params.enforceStepLimitOnSet,
      }
    );
    if (!batchRes.ok) {
      return {
        valid: false,
        liveLedgerMutated: false,
        errors: batchRes.errors,
        warnings: [...warnings, ...batchRes.warnings],
        currentTelemetry,
        previewTelemetry: null,
      };
    }
    workingConfig = batchRes.config;
    warnings.push(...batchRes.warnings);
  }

  const previewTelemetry = buildSideBySideTelemetry(
    workingConfig,
    params.networkInput,
    { generatedAt: now }
  );

  return {
    valid: true,
    liveLedgerMutated: false,
    errors: [],
    warnings,
    currentTelemetry,
    previewTelemetry,
  };
}
