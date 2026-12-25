// Location: lib/governance/sorobanDaoExecutor.ts
// Fail-closed Soroban DAO on-chain execution envelope builder & gate.
// Keeps Mainnet and Testnet strictly isolated via lib/soroban-config.ts and
// falls back cleanly to DB_SEAL_ONLY until ENABLE_SOROBAN_DAO_EXECUTION="true"
// and a network-matched DAO/Vault contract ID is configured.

import crypto from "crypto";
import {
  isPiMainnetEnv,
  resolveNetworkPassphrase,
  resolveServerSignerSecret,
  resolveVaultContractId,
} from "@/lib/soroban-config";

export interface SorobanDaoExecutionInput {
  proposalId: string;
  targetParameter: string;
  configKey: string;
  proposedValue: number;
  executionSealHash: string;
  executedAtIso: string;
  network: "mainnet" | "testnet";
}

export interface SorobanDaoExecutionEnvelope {
  version: "bzr-dao-exec-v1";
  network: "mainnet" | "testnet";
  networkPassphrase: string;
  contractId: string | null;
  method: "apply_governance_param";
  proposalId: string;
  targetParameter: string;
  configKey: string;
  proposedValue: number;
  executionSealHash: string;
  executedAtIso: string;
  proposalDigestHex: string;
}

export interface SorobanDaoDispatchResult {
  dispatched: boolean;
  mode: "DB_SEAL_ONLY" | "SOROBAN_ENVELOPE_READY";
  skippedReason?: string;
  signerPublicKeyPrefix?: string;
  envelope: SorobanDaoExecutionEnvelope;
}

const ED25519_SEED_REGEX = /^S[A-Z2-7]{55}$/;

export function buildSorobanDaoExecutionEnvelope(
  input: SorobanDaoExecutionInput,
  env: Record<string, string | undefined> = process.env
): SorobanDaoExecutionEnvelope {
  const effectiveEnv: Record<string, string | undefined> = {
    ...env,
    NEXT_PUBLIC_PI_SANDBOX: input.network === "mainnet" ? "false" : "true",
  };
  const contractId = resolveVaultContractId(effectiveEnv) || null;
  const networkPassphrase = resolveNetworkPassphrase(effectiveEnv);

  const canonicalPayload = {
    version: "bzr-dao-exec-v1" as const,
    network: input.network,
    networkPassphrase,
    contractId,
    method: "apply_governance_param" as const,
    proposalId: input.proposalId,
    targetParameter: input.targetParameter,
    configKey: input.configKey,
    proposedValue: input.proposedValue,
    executionSealHash: input.executionSealHash,
    executedAtIso: input.executedAtIso,
  };

  const proposalDigestHex = crypto
    .createHash("sha256")
    .update(JSON.stringify(canonicalPayload))
    .digest("hex");

  return {
    ...canonicalPayload,
    proposalDigestHex,
  };
}

/**
 * Evaluates whether autonomous governance execution may emit a Soroban DAO
 * execution envelope. Strictly fail-closed: never uses Testnet contract IDs
 * on Mainnet and never exposes signer secrets.
 */
export function prepareSorobanDaoExecution(
  input: SorobanDaoExecutionInput,
  env: Record<string, string | undefined> = process.env
): SorobanDaoDispatchResult {
  const effectiveEnv: Record<string, string | undefined> = {
    ...env,
    NEXT_PUBLIC_PI_SANDBOX: input.network === "mainnet" ? "false" : "true",
  };
  const envelope = buildSorobanDaoExecutionEnvelope(input, effectiveEnv);

  const enabled =
    String(env.ENABLE_SOROBAN_DAO_EXECUTION || "")
      .trim()
      .toLowerCase() === "true";
  if (!enabled) {
    return {
      dispatched: false,
      mode: "DB_SEAL_ONLY",
      skippedReason: "ENABLE_SOROBAN_DAO_EXECUTION_NOT_TRUE",
      envelope,
    };
  }

  if (!envelope.contractId) {
    return {
      dispatched: false,
      mode: "DB_SEAL_ONLY",
      skippedReason: isPiMainnetEnv(effectiveEnv)
        ? "MISSING_MAINNET_CONTRACT_OVERRIDE"
        : "MISSING_TESTNET_CONTRACT_ID",
      envelope,
    };
  }

  const signerSeed = resolveServerSignerSecret(effectiveEnv);
  if (!signerSeed || !ED25519_SEED_REGEX.test(signerSeed)) {
    return {
      dispatched: false,
      mode: "DB_SEAL_ONLY",
      skippedReason: "SIGNER_SEED_MISSING_OR_INVALID",
      envelope,
    };
  }

  // Never expose or log the secret seed; return only a non-sensitive digest tag.
  const signerTag = crypto
    .createHash("sha256")
    .update(signerSeed)
    .digest("hex")
    .slice(0, 12);

  return {
    dispatched: true,
    mode: "SOROBAN_ENVELOPE_READY",
    signerPublicKeyPrefix: `SIGNER_${signerTag}`,
    envelope,
  };
}
