/**
 * Bazaar Republic — Dynamic Tokenomics Engine
 * Override & Mode Management Service (AUTO | MANUAL)
 *
 * Pure, immutable state transitions with strict validation:
 * - Validates bounds, optional per-epoch step limits, 1B supply headroom, and CR >= 1.0
 * - Records full override metadata (mode, manualValue, autoValue, effectiveValue, updatedBy, updatedAt, reason)
 * - Supports global-level and per-parameter AUTO <-> MANUAL toggling
 * - Never mutates input config or live ledger balances
 */

import { evaluateTokenomicsEngine } from "./evaluator";
import {
  ManualValueValidationError,
  validateManualCandidateValue,
} from "./invariants";
import {
  DynamicTokenomicsConfig,
  MAX_SUPPLY,
  MAX_SUPPLY_MBZR_SUBUNITS,
  MAX_SUPPLY_PI_STROOPS,
  NetworkEpochInput,
  PEG_MBZR_PER_PI,
  PI_STROOPS_PER_MBZR,
  ParameterConfigEntry,
  STROOPS_PER_PI,
  SUBUNITS_PER_MBZR,
  TOKENOMICS_PARAMETER_KEYS,
  TOKENOMICS_PARAMETER_SPECS,
  TOKENOMICS_SCHEMA_VERSION,
  TokenomicsMode,
  TokenomicsParameterKey,
  cloneTokenomicsConfig,
  isTokenomicsMode,
  isTokenomicsParameterKey,
} from "./schema";

export interface OverrideMutationResult {
  ok: boolean;
  config: DynamicTokenomicsConfig;
  errors: ManualValueValidationError[];
  warnings: string[];
}

export interface OperatorAuditContext {
  updatedBy: string;
  reason: string;
  now?: Date;
}

export interface SetGlobalModeOptions extends OperatorAuditContext {
  /** Optional live epoch snapshot to refresh autoValue/effectiveValue and safely snapshot values when entering MANUAL. */
  networkInput?: NetworkEpochInput;
  /**
   * When switching globalMode -> "AUTO":
   * - false (default): resets all parameter modes to "AUTO" for clean global AUTO resumption.
   * - true: preserves individual parameters that were set to "MANUAL" (hybrid mode).
   */
  preserveParameterOverrides?: boolean;
  /**
   * When switching globalMode -> "AUTO" with preserveParameterOverrides=false:
   * - false (default): keeps prior manualValue staged for visibility while mode is "AUTO".
   * - true: clears all manualValue fields to null.
   */
  clearManualValues?: boolean;
}

export interface SetParameterOverrideOptions extends OperatorAuditContext {
  networkInput?: NetworkEpochInput;
  /** Enforce per-epoch step clamp as a hard rejection on write (default: false; evaluator always clamps on evaluation). */
  enforceStepLimitOnSet?: boolean;
}

export interface SetParameterModeOptions extends SetParameterOverrideOptions {
  /** Optional new manualValue when toggling parameter mode to "MANUAL". */
  manualValue?: bigint;
}

export interface ClearParameterOverrideOptions extends OperatorAuditContext {
  networkInput?: NetworkEpochInput;
}

export interface BatchOverrideUpdateItem {
  key: TokenomicsParameterKey;
  mode: TokenomicsMode;
  manualValue?: bigint | null;
}

function validateAuditFields(
  updatedBy: string,
  reason: string
): ManualValueValidationError[] {
  const errors: ManualValueValidationError[] = [];
  if (typeof updatedBy !== "string" || updatedBy.trim().length === 0) {
    errors.push({
      code: "MISSING_OPERATOR",
      message: "Operator identity (updatedBy) is required for tokenomics changes.",
    });
  }
  if (typeof reason !== "string" || reason.trim().length === 0) {
    errors.push({
      code: "MISSING_REASON",
      message: "Audit reason is required for tokenomics changes.",
    });
  }
  return errors;
}

/**
 * Create a fresh v1.0.0 DynamicTokenomicsConfig initialized in global AUTO mode
 * with the immutable 1,000,000,000 mBZR supply cap and 1 Pi = 1,000 mBZR peg.
 */
export function createDefaultTokenomicsConfig(options?: {
  updatedBy?: string;
  reason?: string;
  now?: Date;
}): DynamicTokenomicsConfig {
  const nowIso = (options?.now ?? new Date()).toISOString();
  const updatedBy = options?.updatedBy?.trim() || "SYSTEM_GENESIS";
  const reason = options?.reason?.trim() || "Genesis v1.0.0 AUTO tokenomics baseline";

  const parameters = {} as Record<TokenomicsParameterKey, ParameterConfigEntry>;
  for (const key of TOKENOMICS_PARAMETER_KEYS) {
    const spec = TOKENOMICS_PARAMETER_SPECS[key];
    parameters[key] = {
      mode: "AUTO",
      manualValue: null,
      autoValue: spec.defaultValue,
      effectiveValue: spec.defaultValue,
      updatedBy,
      updatedAt: nowIso,
      reason,
    };
  }

  return {
    schemaVersion: TOKENOMICS_SCHEMA_VERSION,
    configRevision: 1,
    maxSupplyMbzr: MAX_SUPPLY,
    maxSupplyMbzrSubunits: MAX_SUPPLY_MBZR_SUBUNITS,
    maxSupplyPiStroops: MAX_SUPPLY_PI_STROOPS,
    pegMbzrPerPi: PEG_MBZR_PER_PI,
    stroopsPerPi: STROOPS_PER_PI,
    subunitsPerMbzr: SUBUNITS_PER_MBZR,
    piStroopsPerMbzr: PI_STROOPS_PER_MBZR,
    globalMode: "AUTO",
    globalUpdatedBy: updatedBy,
    globalUpdatedAt: nowIso,
    globalReason: reason,
    parameters,
  };
}

/**
 * Switch global tokenomics mode between "AUTO" and "MANUAL".
 * - Entering "MANUAL" pins every parameter without an existing manualValue to its
 *   current safe effective value (evaluated from networkInput if provided) so no lever
 *   silently drifts while frozen.
 * - Returning to "AUTO" switches all parameters back to "AUTO" unless
 *   `preserveParameterOverrides: true` is explicitly passed.
 */
export function setGlobalTokenomicsMode(
  config: DynamicTokenomicsConfig,
  targetMode: TokenomicsMode,
  options: SetGlobalModeOptions
): OverrideMutationResult {
  const auditErrors = validateAuditFields(options.updatedBy, options.reason);
  if (!isTokenomicsMode(targetMode)) {
    auditErrors.push({
      code: "INVALID_BIGINT",
      message: `Invalid globalMode "${String(targetMode)}". Expected "AUTO" or "MANUAL".`,
    });
  }
  if (auditErrors.length > 0) {
    return { ok: false, config, errors: auditErrors, warnings: [] };
  }

  const nowIso = (options.now ?? new Date()).toISOString();
  const actor = options.updatedBy.trim();
  const reason = options.reason.trim();
  const warnings: string[] = [];

  const baseEval = options.networkInput
    ? evaluateTokenomicsEngine(config, options.networkInput)
    : null;

  const next = cloneTokenomicsConfig(config);
  next.globalMode = targetMode;
  next.globalUpdatedBy = actor;
  next.globalUpdatedAt = nowIso;
  next.globalReason = reason;
  next.configRevision += 1;

  if (targetMode === "MANUAL") {
    for (const key of TOKENOMICS_PARAMETER_KEYS) {
      const current = next.parameters[key];
      const evaluated = baseEval?.parameters[key];
      const pinnedValue =
        current.manualValue ??
        evaluated?.effectiveValue ??
        current.effectiveValue ??
        TOKENOMICS_PARAMETER_SPECS[key].defaultValue;

      next.parameters[key] = {
        ...current,
        mode: "MANUAL",
        manualValue: pinnedValue,
        autoValue: evaluated ? evaluated.autoValue : current.autoValue,
        effectiveValue: evaluated ? evaluated.effectiveValue : pinnedValue,
        updatedBy: current.manualValue !== null ? current.updatedBy : actor,
        updatedAt: current.manualValue !== null ? current.updatedAt : nowIso,
        reason:
          current.manualValue !== null
            ? current.reason
            : `Pinned on global MANUAL switch: ${reason}`,
      };
    }
  } else {
    const preserveOverrides = options.preserveParameterOverrides === true;
    const clearManuals = options.clearManualValues === true;

    for (const key of TOKENOMICS_PARAMETER_KEYS) {
      const current = next.parameters[key];
      if (preserveOverrides && current.mode === "MANUAL" && current.manualValue !== null) {
        warnings.push(
          `Parameter "${key}" retained in per-parameter MANUAL override mode.`
        );
        continue;
      }

      next.parameters[key] = {
        ...current,
        mode: "AUTO",
        manualValue: clearManuals ? null : current.manualValue,
        updatedBy: actor,
        updatedAt: nowIso,
        reason: `Global switch to AUTO: ${reason}`,
      };
    }
  }

  if (options.networkInput) {
    const refreshed = evaluateTokenomicsEngine(next, options.networkInput);
    return {
      ok: true,
      config: refreshed.updatedConfigSnapshot,
      errors: [],
      warnings,
    };
  }

  return { ok: true, config: next, errors: [], warnings };
}

/**
 * Set or update a MANUAL override for a single tokenomics parameter after validating
 * parameter bounds, optional per-epoch step limits, 1B supply headroom, and CR >= 1.0.
 * Preserves AUTO calculation visibility in `autoValue`.
 */
export function setParameterManualOverride(
  config: DynamicTokenomicsConfig,
  key: TokenomicsParameterKey,
  manualValue: bigint,
  options: SetParameterOverrideOptions
): OverrideMutationResult {
  const errors = validateAuditFields(options.updatedBy, options.reason);

  if (!isTokenomicsParameterKey(key)) {
    errors.push({
      code: "UNKNOWN_PARAMETER",
      message: `Unknown tokenomics parameter key: "${String(key)}".`,
    });
    return { ok: false, config, errors, warnings: [] };
  }

  const prevEffective =
    options.networkInput?.previousEffectiveValues?.[key] ??
    config.parameters[key].effectiveValue;

  const valueErrors = validateManualCandidateValue({
    key,
    candidateValue: manualValue,
    previousEffectiveValue: prevEffective,
    networkInput: options.networkInput,
    enforceStepLimit: options.enforceStepLimitOnSet === true,
  });

  if (errors.length > 0 || valueErrors.length > 0) {
    return {
      ok: false,
      config,
      errors: [...errors, ...valueErrors],
      warnings: [],
    };
  }

  const nowIso = (options.now ?? new Date()).toISOString();
  const next = cloneTokenomicsConfig(config);
  next.configRevision += 1;
  next.parameters[key] = {
    ...next.parameters[key],
    mode: "MANUAL",
    manualValue,
    effectiveValue: manualValue,
    updatedBy: options.updatedBy.trim(),
    updatedAt: nowIso,
    reason: options.reason.trim(),
  };

  const warnings: string[] = [];
  if (options.networkInput) {
    const evaluated = evaluateTokenomicsEngine(next, options.networkInput);
    const paramEval = evaluated.parameters[key];
    if (paramEval.clampsApplied.length > 0) {
      warnings.push(
        `Manual override for "${key}" was safety-clamped during evaluation: ${paramEval.clampsApplied
          .map((c) => c.reason)
          .join(", ")}.`
      );
    }
    return {
      ok: true,
      config: evaluated.updatedConfigSnapshot,
      errors: [],
      warnings,
    };
  }

  return { ok: true, config: next, errors: [], warnings };
}

/**
 * Switch a single parameter between "AUTO" and "MANUAL".
 * - To "MANUAL": validates and applies `options.manualValue` (or re-activates existing `manualValue` / current `effectiveValue`).
 * - To "AUTO": returns the parameter to AUTO mode (preserving staged `manualValue` for visibility; use clearParameterManualOverride to erase it).
 */
export function setParameterMode(
  config: DynamicTokenomicsConfig,
  key: TokenomicsParameterKey,
  mode: TokenomicsMode,
  options: SetParameterModeOptions
): OverrideMutationResult {
  if (!isTokenomicsParameterKey(key)) {
    return {
      ok: false,
      config,
      errors: [
        {
          code: "UNKNOWN_PARAMETER",
          message: `Unknown tokenomics parameter key: "${String(key)}".`,
        },
      ],
      warnings: [],
    };
  }

  if (!isTokenomicsMode(mode)) {
    return {
      ok: false,
      config,
      errors: [
        {
          code: "INVALID_BIGINT",
          parameterKey: key,
          message: `Invalid parameter mode "${String(mode)}". Expected "AUTO" or "MANUAL".`,
        },
      ],
      warnings: [],
    };
  }

  if (mode === "MANUAL") {
    const existing = config.parameters[key];
    const targetValue =
      options.manualValue ?? existing.manualValue ?? existing.effectiveValue;
    return setParameterManualOverride(config, key, targetValue, options);
  }

  const auditErrors = validateAuditFields(options.updatedBy, options.reason);
  if (auditErrors.length > 0) {
    return { ok: false, config, errors: auditErrors, warnings: [] };
  }

  const nowIso = (options.now ?? new Date()).toISOString();
  const next = cloneTokenomicsConfig(config);
  next.configRevision += 1;
  next.parameters[key] = {
    ...next.parameters[key],
    mode: "AUTO",
    updatedBy: options.updatedBy.trim(),
    updatedAt: nowIso,
    reason: options.reason.trim(),
  };

  const warnings: string[] = [];
  if (next.globalMode === "MANUAL") {
    warnings.push(
      `Global mode is currently "MANUAL"; parameter "${key}" will remain pinned until globalMode is switched back to "AUTO".`
    );
  }

  if (options.networkInput) {
    const evaluated = evaluateTokenomicsEngine(next, options.networkInput);
    return {
      ok: true,
      config: evaluated.updatedConfigSnapshot,
      errors: [],
      warnings,
    };
  }

  return { ok: true, config: next, errors: [], warnings };
}

/**
 * Clear a parameter's MANUAL override (`manualValue = null`) and return it to "AUTO".
 */
export function clearParameterManualOverride(
  config: DynamicTokenomicsConfig,
  key: TokenomicsParameterKey,
  options: ClearParameterOverrideOptions
): OverrideMutationResult {
  const errors = validateAuditFields(options.updatedBy, options.reason);
  if (!isTokenomicsParameterKey(key)) {
    errors.push({
      code: "UNKNOWN_PARAMETER",
      message: `Unknown tokenomics parameter key: "${String(key)}".`,
    });
  }
  if (errors.length > 0) {
    return { ok: false, config, errors, warnings: [] };
  }

  const nowIso = (options.now ?? new Date()).toISOString();
  const next = cloneTokenomicsConfig(config);
  next.configRevision += 1;
  next.parameters[key] = {
    ...next.parameters[key],
    mode: "AUTO",
    manualValue: null,
    updatedBy: options.updatedBy.trim(),
    updatedAt: nowIso,
    reason: options.reason.trim(),
  };

  const warnings: string[] = [];
  if (next.globalMode === "MANUAL") {
    warnings.push(
      `Global mode is currently "MANUAL"; "${key}" manualValue was cleared and will fall back to pinned/previous effective value until globalMode returns to "AUTO".`
    );
  }

  if (options.networkInput) {
    const evaluated = evaluateTokenomicsEngine(next, options.networkInput);
    return {
      ok: true,
      config: evaluated.updatedConfigSnapshot,
      errors: [],
      warnings,
    };
  }

  return { ok: true, config: next, errors: [], warnings };
}

/**
 * Atomically validate and apply a batch of per-parameter override/mode updates.
 * If ANY update fails validation, zero changes are applied and the original config is returned.
 */
export function batchUpdateParameterOverrides(
  config: DynamicTokenomicsConfig,
  updates: BatchOverrideUpdateItem[],
  options: SetParameterOverrideOptions
): OverrideMutationResult {
  const errors = validateAuditFields(options.updatedBy, options.reason);
  const warnings: string[] = [];

  for (const item of updates) {
    if (!isTokenomicsParameterKey(item.key)) {
      errors.push({
        code: "UNKNOWN_PARAMETER",
        message: `Unknown tokenomics parameter key: "${String(item.key)}".`,
      });
      continue;
    }
    if (!isTokenomicsMode(item.mode)) {
      errors.push({
        code: "INVALID_BIGINT",
        parameterKey: item.key,
        message: `Invalid mode "${String(item.mode)}" for "${item.key}".`,
      });
      continue;
    }

    if (item.mode === "MANUAL") {
      const candidate =
        item.manualValue !== undefined && item.manualValue !== null
          ? item.manualValue
          : config.parameters[item.key].manualValue ??
            config.parameters[item.key].effectiveValue;

      const prevEffective =
        options.networkInput?.previousEffectiveValues?.[item.key] ??
        config.parameters[item.key].effectiveValue;

      errors.push(
        ...validateManualCandidateValue({
          key: item.key,
          candidateValue: candidate,
          previousEffectiveValue: prevEffective,
          networkInput: options.networkInput,
          enforceStepLimit: options.enforceStepLimitOnSet === true,
        })
      );
    }
  }

  if (errors.length > 0) {
    return { ok: false, config, errors, warnings: [] };
  }

  const nowIso = (options.now ?? new Date()).toISOString();
  const actor = options.updatedBy.trim();
  const reason = options.reason.trim();
  const next = cloneTokenomicsConfig(config);
  next.configRevision += 1;

  for (const item of updates) {
    const existing = next.parameters[item.key];
    if (item.mode === "MANUAL") {
      const targetVal =
        item.manualValue !== undefined && item.manualValue !== null
          ? item.manualValue
          : existing.manualValue ?? existing.effectiveValue;
      next.parameters[item.key] = {
        ...existing,
        mode: "MANUAL",
        manualValue: targetVal,
        effectiveValue: targetVal,
        updatedBy: actor,
        updatedAt: nowIso,
        reason,
      };
    } else {
      next.parameters[item.key] = {
        ...existing,
        mode: "AUTO",
        manualValue: item.manualValue === null ? null : existing.manualValue,
        updatedBy: actor,
        updatedAt: nowIso,
        reason,
      };
    }
  }

  if (options.networkInput) {
    const evaluated = evaluateTokenomicsEngine(next, options.networkInput);
    for (const item of updates) {
      const paramEval = evaluated.parameters[item.key];
      if (paramEval.clampsApplied.length > 0) {
        warnings.push(
          `"${item.key}" was safety-clamped during evaluation: ${paramEval.clampsApplied
            .map((c) => c.reason)
            .join(", ")}.`
        );
      }
    }
    return {
      ok: true,
      config: evaluated.updatedConfigSnapshot,
      errors: [],
      warnings,
    };
  }

  return { ok: true, config: next, errors: [], warnings };
}
