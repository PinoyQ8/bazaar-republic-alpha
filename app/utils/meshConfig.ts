// Location: /app/utils/meshConfig.ts

import { isMainnetListingHost } from "@/lib/mainnetListingGuard";
import {
  isPiMainnetEnv,
  resolveNetworkPassphrase,
  resolveSorobanRpcUrl,
  resolveTokenContractId,
  resolveVaultContractId,
} from "@/lib/soroban-config";

export type DeploymentMode = "SOLOHOST" | "VERCEL";
export type NetworkMode = "TESTNET" | "MAINNET";

// 🏛️ CENTRAL PROTOCOL & RELEASE VERSION MATRIX
export const APP_RELEASE_VERSION = "0.2.0";
export const MESH_PROTOCOL_VERSION = "2.8.0";
export const NEO_PROTOCOL_VERSION = "1.2.0";
export const PROTOCOL_HORIZON = "28";

export interface RuntimeSorobanSnapshot {
  network?: string | null;
  piSandbox?: boolean;
  sorobanRpcUrl?: string | null;
  networkPassphrase?: string | null;
  vaultContractId?: string | null;
  stakeContractId?: string | null;
  tokenContractId?: string | null;
}

export interface MasterMeshConfig {
  deployment: DeploymentMode;
  network: NetworkMode;
  appVersion: string;
  protocolVersion: string;
  neoVersion: string;
  protocolHorizon: string;
  apiBaseUrl: string;
  rpcUrl: string;
  networkPassphrase: string;
  sorobanRpcUrl: string;
  stellarPassphrase: string;
  contractId: string;
  vaultContractId: string;
  isSandbox: boolean;
}

function normalizeNetwork(
  raw: string | null | undefined,
  defaultMainnet: boolean
): NetworkMode {
  if (raw && raw.trim()) {
    return raw.trim().toUpperCase().includes("MAINNET") ? "MAINNET" : "TESTNET";
  }
  return defaultMainnet ? "MAINNET" : "TESTNET";
}

function normalizeDeployment(raw?: string | null): DeploymentMode {
  const upper = raw?.trim().toUpperCase();
  return upper === "VERCEL" ? "VERCEL" : "SOLOHOST";
}

function buildCanonicalEnvForNetwork(
  network: NetworkMode
): Record<string, string | undefined> {
  return {
    NEXT_PUBLIC_PI_SANDBOX: network === "MAINNET" ? "false" : "true",
    NEXT_PUBLIC_PI_RPC_URL: process.env.NEXT_PUBLIC_PI_RPC_URL,
    NEXT_PUBLIC_PI_TESTNET_RPC: process.env.NEXT_PUBLIC_PI_TESTNET_RPC,
    NEXT_PUBLIC_PI_MAINNET_RPC_URL: process.env.NEXT_PUBLIC_PI_MAINNET_RPC_URL,
    NEXT_PUBLIC_PI_NETWORK_PASSPHRASE:
      process.env.NEXT_PUBLIC_PI_NETWORK_PASSPHRASE,
    NEXT_PUBLIC_PI_MAINNET_PASSPHRASE:
      process.env.NEXT_PUBLIC_PI_MAINNET_PASSPHRASE,
    NEXT_PUBLIC_BAZAAR_VAULT_CONTRACT_ID:
      process.env.NEXT_PUBLIC_BAZAAR_VAULT_CONTRACT_ID,
    NEXT_PUBLIC_VAULT_CONTRACT_ID: process.env.NEXT_PUBLIC_VAULT_CONTRACT_ID,
    NEXT_PUBLIC_BAZAAR_VAULT_MAINNET_CONTRACT_ID:
      process.env.NEXT_PUBLIC_BAZAAR_VAULT_MAINNET_CONTRACT_ID,
    NEXT_PUBLIC_PI_TOKEN_CONTRACT: process.env.NEXT_PUBLIC_PI_TOKEN_CONTRACT,
    NEXT_PUBLIC_PI_MAINNET_TOKEN_CONTRACT:
      process.env.NEXT_PUBLIC_PI_MAINNET_TOKEN_CONTRACT,
  };
}

/**
 * 🛡️ Retrieves the authoritative Master MESH configuration with SSR safety.
 * Always delegates RPC, passphrase, and vault/token contract resolution to
 * canonical `lib/soroban-config.ts` helpers (or an explicit `/api/runtime-config`
 * snapshot) so Mainnet builds never fall back to raw Testnet `NEXT_PUBLIC_SOROBAN_*`
 * or `NEXT_PUBLIC_STELLAR_*` overrides.
 */
export function getMasterMeshConfig(
  runtimeOverride?: RuntimeSorobanSnapshot | null
): MasterMeshConfig {
  const envMainnet = isPiMainnetEnv();
  const hostMainnet =
    typeof window !== "undefined" &&
    isMainnetListingHost(window.location.hostname);
  const runtimeMainnet =
    typeof runtimeOverride?.piSandbox === "boolean"
      ? !runtimeOverride.piSandbox
      : runtimeOverride?.network
        ? runtimeOverride.network.trim().toUpperCase().includes("MAINNET")
        : null;

  // Server-side default baseline (SSR safe)
  if (typeof window === "undefined") {
    const network: NetworkMode =
      runtimeMainnet !== null
        ? runtimeMainnet
          ? "MAINNET"
          : "TESTNET"
        : envMainnet
          ? "MAINNET"
          : "TESTNET";
    const resolvedEnv = buildCanonicalEnvForNetwork(network);
    const rpcUrl =
      (runtimeOverride?.sorobanRpcUrl || "").trim() ||
      resolveSorobanRpcUrl(resolvedEnv);
    const networkPassphrase =
      (runtimeOverride?.networkPassphrase || "").trim() ||
      resolveNetworkPassphrase(resolvedEnv);
    const vaultContractId =
      (runtimeOverride?.vaultContractId || "").trim() ||
      resolveVaultContractId(resolvedEnv);
    const contractId =
      network === "MAINNET"
        ? (
            (runtimeOverride?.tokenContractId || "").trim() ||
            process.env.NEXT_PUBLIC_MESH_MAINNET_CONTRACT_ID ||
            resolveTokenContractId(resolvedEnv)
          ).trim()
        : (
            (runtimeOverride?.tokenContractId || "").trim() ||
            process.env.NEXT_PUBLIC_MESH_CONTRACT_ID ||
            resolveTokenContractId(resolvedEnv)
          ).trim();

    return {
      deployment: "VERCEL",
      network,
      appVersion: APP_RELEASE_VERSION,
      protocolVersion: MESH_PROTOCOL_VERSION,
      neoVersion: NEO_PROTOCOL_VERSION,
      protocolHorizon: PROTOCOL_HORIZON,
      apiBaseUrl: "",
      rpcUrl,
      networkPassphrase,
      sorobanRpcUrl: rpcUrl,
      stellarPassphrase: networkPassphrase,
      contractId,
      vaultContractId,
      isSandbox: network !== "MAINNET",
    };
  }

  // Client-side non-authoritative UI preference detection (Mainnet builds/hosts stay Mainnet)
  const deployment = normalizeDeployment(
    window.localStorage.getItem("mesh_deployment_mode")
  );
  const storedNetwork =
    window.localStorage.getItem("mesh_network_mode") ||
    window.localStorage.getItem("mesh_ledger_protocol");
  const defaultMainnet =
    runtimeMainnet !== null ? runtimeMainnet : envMainnet || hostMainnet;
  const network: NetworkMode =
    runtimeMainnet === true || envMainnet || hostMainnet
      ? "MAINNET"
      : normalizeNetwork(storedNetwork, defaultMainnet);

  // Dynamic API routing based on active deployment host
  const apiBaseUrl =
    deployment === "SOLOHOST"
      ? (process.env.NEXT_PUBLIC_SOLOHOST_URL || "").trim()
      : "";

  const resolvedEnv = buildCanonicalEnvForNetwork(network);
  const rpcUrl =
    (runtimeOverride?.sorobanRpcUrl || "").trim() ||
    resolveSorobanRpcUrl(resolvedEnv);
  const networkPassphrase =
    (runtimeOverride?.networkPassphrase || "").trim() ||
    resolveNetworkPassphrase(resolvedEnv);
  const vaultContractId =
    (runtimeOverride?.vaultContractId || "").trim() ||
    resolveVaultContractId(resolvedEnv);
  const contractId =
    network === "MAINNET"
      ? (
          (runtimeOverride?.tokenContractId || "").trim() ||
          process.env.NEXT_PUBLIC_MESH_MAINNET_CONTRACT_ID ||
          resolveTokenContractId(resolvedEnv)
        ).trim()
      : (
          (runtimeOverride?.tokenContractId || "").trim() ||
          process.env.NEXT_PUBLIC_MESH_CONTRACT_ID ||
          resolveTokenContractId(resolvedEnv)
        ).trim();

  return {
    deployment,
    network,
    appVersion: APP_RELEASE_VERSION,
    protocolVersion: MESH_PROTOCOL_VERSION,
    neoVersion: NEO_PROTOCOL_VERSION,
    protocolHorizon: PROTOCOL_HORIZON,
    apiBaseUrl,
    rpcUrl,
    networkPassphrase,
    sorobanRpcUrl: rpcUrl,
    stellarPassphrase: networkPassphrase,
    contractId,
    vaultContractId,
    isSandbox: network !== "MAINNET",
  };
}

/**
 * Fetches live runtime Soroban / Pi network config from `/api/runtime-config`
 * so client flows reflect live container `.env` settings without relying on
 * build-time `NEXT_PUBLIC_SOROBAN_*` / `NEXT_PUBLIC_STELLAR_*` fallbacks.
 */
export async function fetchRuntimeSorobanSnapshot(
  fetchImpl: typeof fetch = fetch
): Promise<RuntimeSorobanSnapshot | null> {
  try {
    const res = await fetchImpl("/api/runtime-config", {
      cache: "no-store",
      credentials: "include",
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== "object") return null;
    return {
      network: typeof data.network === "string" ? data.network : null,
      piSandbox: typeof data.piSandbox === "boolean" ? data.piSandbox : undefined,
      sorobanRpcUrl:
        typeof data.sorobanRpcUrl === "string" ? data.sorobanRpcUrl : null,
      networkPassphrase:
        typeof data.networkPassphrase === "string"
          ? data.networkPassphrase
          : null,
      vaultContractId:
        typeof data.vaultContractId === "string" ? data.vaultContractId : null,
      stakeContractId:
        typeof data.stakeContractId === "string" ? data.stakeContractId : null,
      tokenContractId:
        typeof data.tokenContractId === "string" ? data.tokenContractId : null,
    };
  } catch {
    return null;
  }
}

export async function getRuntimeMasterMeshConfig(
  fetchImpl: typeof fetch = fetch
): Promise<MasterMeshConfig> {
  const snapshot = await fetchRuntimeSorobanSnapshot(fetchImpl);
  return getMasterMeshConfig(snapshot);
}