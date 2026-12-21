// Location: /app/utils/meshConfig.ts

export type DeploymentMode = "SOLOHOST" | "VERCEL";
export type NetworkMode = "TESTNET" | "MAINNET";

// 🏛️ CENTRAL PROTOCOL & RELEASE VERSION MATRIX
export const APP_RELEASE_VERSION = "0.2.0";
export const MESH_PROTOCOL_VERSION = "2.8.0";
export const NEO_PROTOCOL_VERSION = "1.2.0";
export const PROTOCOL_HORIZON = "28";

import {
  CANONICAL_PI_MAINNET_PASSPHRASE,
  CANONICAL_PI_MAINNET_RPC_URL,
  CANONICAL_PI_TESTNET_RPC_URL,
  CANONICAL_PI_TESTNET_PASSPHRASE,
  CANONICAL_PI_TOKEN_CONTRACT_ID,
  CANONICAL_VAULT_CONTRACT_ID,
  resolveSorobanRpcUrl,
  resolveNetworkPassphrase,
  resolveVaultContractId,
} from "@/lib/soroban-config";

const DEFAULT_TESTNET_RPC_URL = CANONICAL_PI_TESTNET_RPC_URL;
const DEFAULT_TESTNET_SOROBAN_RPC_URL = CANONICAL_PI_TESTNET_RPC_URL;
const DEFAULT_TESTNET_PASSPHRASE = CANONICAL_PI_TESTNET_PASSPHRASE;
const DEFAULT_TESTNET_STELLAR_PASSPHRASE = CANONICAL_PI_TESTNET_PASSPHRASE;
const DEFAULT_TESTNET_CONTRACT_ID = CANONICAL_PI_TOKEN_CONTRACT_ID;
const DEFAULT_TESTNET_VAULT_CONTRACT_ID = CANONICAL_VAULT_CONTRACT_ID;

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

function normalizeNetwork(raw?: string | null): NetworkMode {
  return raw && raw.trim().toUpperCase().includes("MAINNET")
    ? "MAINNET"
    : "TESTNET";
}

function normalizeDeployment(raw?: string | null): DeploymentMode {
  const upper = raw?.trim().toUpperCase();
  return upper === "VERCEL" ? "VERCEL" : "SOLOHOST";
}

/**
 * 🛡️ Retrieves the authoritative Master MESH configuration with SSR safety
 */
export function getMasterMeshConfig(): MasterMeshConfig {
  const envSandbox = process.env.NEXT_PUBLIC_PI_SANDBOX === "true";

  // Server-side default baseline (SSR safe)
  if (typeof window === "undefined") {
    return {
      deployment: "VERCEL",
      network: "TESTNET",
      appVersion: APP_RELEASE_VERSION,
      protocolVersion: MESH_PROTOCOL_VERSION,
      neoVersion: NEO_PROTOCOL_VERSION,
      protocolHorizon: PROTOCOL_HORIZON,
      apiBaseUrl: "",
      rpcUrl: resolveSorobanRpcUrl(),
      networkPassphrase: resolveNetworkPassphrase(),
      sorobanRpcUrl: resolveSorobanRpcUrl(),
      stellarPassphrase: resolveNetworkPassphrase(),
      contractId:
        process.env.NEXT_PUBLIC_MESH_CONTRACT_ID ||
        DEFAULT_TESTNET_CONTRACT_ID,
      vaultContractId: resolveVaultContractId(),
      isSandbox: envSandbox,
    };
  }

  // Client-side local storage preference detection
  const deployment = normalizeDeployment(
    window.localStorage.getItem("mesh_deployment_mode")
  );
  const storedNetwork =
    window.localStorage.getItem("mesh_network_mode") ||
    window.localStorage.getItem("mesh_ledger_protocol");
  const network = normalizeNetwork(storedNetwork);

  // Dynamic API routing based on active deployment host
  const apiBaseUrl =
    deployment === "SOLOHOST"
      ? (process.env.NEXT_PUBLIC_SOLOHOST_URL || "http://localhost:3000").trim()
      : "";

  // Dynamic blockchain parameters based on active network tier
  // Never fall back to public Stellar Mainnet RPC/passphrase or Testnet overrides on Pi Mainnet.
  const rpcUrl =
    network === "MAINNET"
      ? (
          process.env.NEXT_PUBLIC_PI_MAINNET_RPC_URL ||
          CANONICAL_PI_MAINNET_RPC_URL
        ).trim()
      : (
          process.env.NEXT_PUBLIC_PI_RPC_URL || DEFAULT_TESTNET_RPC_URL
        ).trim();

  const networkPassphrase =
    network === "MAINNET"
      ? (
          process.env.NEXT_PUBLIC_PI_MAINNET_PASSPHRASE ||
          CANONICAL_PI_MAINNET_PASSPHRASE
        ).trim()
      : (
          process.env.NEXT_PUBLIC_PI_NETWORK_PASSPHRASE ||
          DEFAULT_TESTNET_PASSPHRASE
        ).trim();

  const sorobanRpcUrl =
    network === "MAINNET"
      ? (
          process.env.NEXT_PUBLIC_PI_MAINNET_RPC_URL ||
          CANONICAL_PI_MAINNET_RPC_URL
        ).trim()
      : resolveSorobanRpcUrl();

  const stellarPassphrase =
    network === "MAINNET"
      ? (
          process.env.NEXT_PUBLIC_PI_MAINNET_PASSPHRASE ||
          CANONICAL_PI_MAINNET_PASSPHRASE
        ).trim()
      : resolveNetworkPassphrase();

  const contractId =
    network === "MAINNET"
      ? (process.env.NEXT_PUBLIC_MESH_MAINNET_CONTRACT_ID || "").trim()
      : (
          process.env.NEXT_PUBLIC_MESH_CONTRACT_ID ||
          DEFAULT_TESTNET_CONTRACT_ID
        ).trim();

  const vaultContractId =
    network === "MAINNET"
      ? (process.env.NEXT_PUBLIC_BAZAAR_VAULT_MAINNET_CONTRACT_ID || "").trim()
      : (
          process.env.NEXT_PUBLIC_BAZAAR_VAULT_CONTRACT_ID ||
          process.env.NEXT_PUBLIC_VAULT_CONTRACT_ID ||
          DEFAULT_TESTNET_VAULT_CONTRACT_ID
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
    sorobanRpcUrl,
    stellarPassphrase,
    contractId,
    vaultContractId,
    isSandbox: envSandbox,
  };
}