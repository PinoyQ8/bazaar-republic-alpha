/**
 * Bazaar Republic — Dynamic Tokenomics Engine
 * Stateful Service Facade with Pluggable Config Store
 *
 * Wraps the pure evaluator, override manager, and side-by-side telemetry helpers
 * with an optional pluggable persistence adapter (defaults to isolated in-memory storage).
 * Never mutates live ledger balances, escrow state, auth state, or vault contracts.
 */

import {
  TokenomicsEvaluationResult,
  evaluateTokenomicsEngine,
} from "./evaluator";
import {
  BatchOverrideUpdateItem,
  ClearParameterOverrideOptions,
  OverrideMutationResult,
  SetGlobalModeOptions,
  SetParameterModeOptions,
  SetParameterOverrideOptions,
  batchUpdateParameterOverrides,
  clearParameterManualOverride,
  createDefaultTokenomicsConfig,
  setGlobalTokenomicsMode,
  setParameterManualOverride,
  setParameterMode,
} from "./overrides";
import {
  DynamicTokenomicsConfig,
  NetworkEpochInput,
  SerializedTokenomicsConfig,
  TokenomicsMode,
  TokenomicsParameterKey,
  cloneTokenomicsConfig,
  deserializeTokenomicsConfig,
  serializeTokenomicsConfig,
} from "./schema";
import {
  OverridePreviewTelemetryResult,
  TokenomicsSideBySideTelemetry,
  buildSideBySideTelemetry,
  previewOverridesTelemetry,
} from "./telemetry";

export interface TokenomicsConfigStore {
  load(): Promise<DynamicTokenomicsConfig>;
  save(config: DynamicTokenomicsConfig): Promise<void>;
}

/**
 * Isolated in-memory store with serialization round-trip safety.
 * Suitable for unit tests, dry-run simulations, and default service initialization.
 */
export class InMemoryTokenomicsConfigStore implements TokenomicsConfigStore {
  private snapshot: SerializedTokenomicsConfig;

  constructor(initialConfig?: DynamicTokenomicsConfig) {
    this.snapshot = serializeTokenomicsConfig(
      initialConfig ?? createDefaultTokenomicsConfig()
    );
  }

  async load(): Promise<DynamicTokenomicsConfig> {
    return deserializeTokenomicsConfig(this.snapshot);
  }

  async save(config: DynamicTokenomicsConfig): Promise<void> {
    this.snapshot = serializeTokenomicsConfig(cloneTokenomicsConfig(config));
  }
}

export class DynamicTokenomicsService {
  private readonly store: TokenomicsConfigStore;

  constructor(store?: TokenomicsConfigStore) {
    this.store = store ?? new InMemoryTokenomicsConfigStore();
  }

  async getConfig(): Promise<DynamicTokenomicsConfig> {
    return this.store.load();
  }

  async evaluate(
    networkInput: NetworkEpochInput
  ): Promise<TokenomicsEvaluationResult> {
    const config = await this.store.load();
    return evaluateTokenomicsEngine(config, networkInput);
  }

  async getSideBySideTelemetry(
    networkInput: NetworkEpochInput,
    options?: { generatedAt?: Date }
  ): Promise<TokenomicsSideBySideTelemetry> {
    const config = await this.store.load();
    return buildSideBySideTelemetry(config, networkInput, options);
  }

  async previewOverrides(params: {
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
  }): Promise<OverridePreviewTelemetryResult> {
    const config = await this.store.load();
    return previewOverridesTelemetry({
      ...params,
      config,
    });
  }

  async setGlobalMode(
    targetMode: TokenomicsMode,
    options: SetGlobalModeOptions
  ): Promise<OverrideMutationResult> {
    const current = await this.store.load();
    const res = setGlobalTokenomicsMode(current, targetMode, options);
    if (res.ok) {
      await this.store.save(res.config);
    }
    return res;
  }

  async setManualOverride(
    key: TokenomicsParameterKey,
    manualValue: bigint,
    options: SetParameterOverrideOptions
  ): Promise<OverrideMutationResult> {
    const current = await this.store.load();
    const res = setParameterManualOverride(current, key, manualValue, options);
    if (res.ok) {
      await this.store.save(res.config);
    }
    return res;
  }

  async setParameterMode(
    key: TokenomicsParameterKey,
    mode: TokenomicsMode,
    options: SetParameterModeOptions
  ): Promise<OverrideMutationResult> {
    const current = await this.store.load();
    const res = setParameterMode(current, key, mode, options);
    if (res.ok) {
      await this.store.save(res.config);
    }
    return res;
  }

  async clearManualOverride(
    key: TokenomicsParameterKey,
    options: ClearParameterOverrideOptions
  ): Promise<OverrideMutationResult> {
    const current = await this.store.load();
    const res = clearParameterManualOverride(current, key, options);
    if (res.ok) {
      await this.store.save(res.config);
    }
    return res;
  }

  async batchUpdateOverrides(
    updates: BatchOverrideUpdateItem[],
    options: SetParameterOverrideOptions
  ): Promise<OverrideMutationResult> {
    const current = await this.store.load();
    const res = batchUpdateParameterOverrides(current, updates, options);
    if (res.ok) {
      await this.store.save(res.config);
    }
    return res;
  }
}
