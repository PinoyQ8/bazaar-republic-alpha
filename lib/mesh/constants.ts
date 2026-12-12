// Location: lib/mesh/constants.ts

/**
 * MESH Collateral Peg: 1 Pi = 1,000 mBZR (Synthetic Utility Peg)
 * Subunit precision: 10^7 (Stellar/Soroban stroops)
 */
export const PI_TO_MBZR_RATIO = 1000;
export const STROOP_PRECISION = 10_000_000;

export function stroopsToMbzr(stroops: bigint | number): number {
  return Number(stroops) / STROOP_PRECISION;
}

export function mbzrToStroops(mbzr: number): bigint {
  return BigInt(Math.floor(mbzr * STROOP_PRECISION));
}

import {
  resolveSorobanRpcUrl,
  resolveNetworkPassphrase,
  resolveVaultContractId,
  resolveStakeContractId,
  CANONICAL_MESH_TOKEN_CONTRACT_ID,
} from '../soroban-config';

/**
 * Soroban Network Configuration (Pi Testnet canonical defaults)
 */
export const SOROBAN_RPC_URL = resolveSorobanRpcUrl();

export const STELLAR_NETWORK_PASSPHRASE = resolveNetworkPassphrase();

export const BAZAAR_VAULT_CONTRACT_ID = resolveVaultContractId();

export const MESH_VAULTS_CONTRACT_ID = resolveStakeContractId();

export const MESH_TOKEN_CONTRACT_ID =
  process.env.NEXT_PUBLIC_MESH_TOKEN_CONTRACT_ID || CANONICAL_MESH_TOKEN_CONTRACT_ID;
