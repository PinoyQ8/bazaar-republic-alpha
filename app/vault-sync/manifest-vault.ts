// app/vault-sync/manifest-vault.ts
import {
  resolveNetworkPassphrase,
  resolveSorobanRpcUrl,
  resolveVaultContractId,
} from "@/lib/soroban-config";

export interface VaultPayload<T = unknown> {
  nodeId: string;
  timestamp: number;
  network: string;
  contractId: string;
  data: T;
  signature: string;
  protocolVersion: number;
}

export interface VaultRuntimeOverrides {
  networkPassphrase?: string | null;
  vaultContractId?: string | null;
  sorobanRpcUrl?: string | null;
}

const SYNC_LIMITS = {
  maxOfflineDurationMs: 86400000, // 24-hour offline grace period
  autoSyncIntervalMs: 300000, // 5-minute background polling
} as const;

const LEDGER_KEYS = {
  masterTimestamp: "VAULT_SYNC_TS",
  pioneerTier: "MESH_TIER",
  activeNode: "MESH_GENESIS_USER",
  lastLedgerSequence: "VAULT_LAST_LEDGER",
} as const;

const SECURITY_PARAMS = {
  encryptionStandard: "MESH-AES-GCM",
  requireBiometricPrompt: true, // Enabled for Pi OS / WebAuthn passkey integration
  approvedNodes: ["S23_MOBILE_NODE", "X570_WORKSTATION"],
} as const;

/**
 * Resolves live vault manifest config through canonical `lib/soroban-config.ts`
 * helpers (or explicit `/api/runtime-config` values) so Mainnet builds never
 * inherit raw Testnet RPC URLs, passphrases, or contract IDs.
 */
export function getMeshVaultConfig(runtimeOverride?: VaultRuntimeOverrides) {
  return {
    sectorIdentity: "BAZAAR_REPUBLIC_VAULT" as const,
    networkState:
      (runtimeOverride?.networkPassphrase || "").trim() ||
      resolveNetworkPassphrase(),
    contractId:
      (runtimeOverride?.vaultContractId || "").trim() ||
      resolveVaultContractId(),
    rpcUrl:
      (runtimeOverride?.sorobanRpcUrl || "").trim() || resolveSorobanRpcUrl(),
    protocolVersion: 28 as const,
    syncLimits: SYNC_LIMITS,
    ledgerKeys: LEDGER_KEYS,
    security: SECURITY_PARAMS,
  };
}

export const MESH_VAULT_CONFIG = getMeshVaultConfig();

/**
 * 🛠️ THE BRIDGE: INTEGRITY VALIDATOR
 * Evaluates local sync state against max offline duration.
 */
export function validateVaultIntegrity(localTimestamp: string | null): boolean {
  if (!localTimestamp) return false;

  const currentTime = Date.now();
  const lastSyncTime = parseInt(localTimestamp, 10);

  if (Number.isNaN(lastSyncTime)) return false;

  const timeElapsed = currentTime - lastSyncTime;
  return timeElapsed >= 0 && timeElapsed <= MESH_VAULT_CONFIG.syncLimits.maxOfflineDurationMs;
}

/**
 * 🛠️ THE BRIDGE: PAYLOAD FORMATTER
 * Structures telemetry and vault states destined for MongoDB Layer-2 persistence.
 */
export function formatVaultPayload<T>(
  pioneerId: string,
  payloadData: T,
  cryptographicSignature?: string,
  runtimeOverride?: VaultRuntimeOverrides
): VaultPayload<T> {
  const cfg = runtimeOverride
    ? getMeshVaultConfig(runtimeOverride)
    : getMeshVaultConfig();
  return {
    nodeId: pioneerId,
    timestamp: Date.now(),
    network: cfg.networkState,
    contractId: cfg.contractId,
    data: payloadData,
    signature: cryptographicSignature || "PENDING_RELAYER_ATTESTATION",
    protocolVersion: cfg.protocolVersion,
  };
}