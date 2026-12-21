// Location: lib/mesh/vault.ts
import { BazaarVault } from './contracts';
import {
  SOROBAN_RPC_URL,
  STELLAR_NETWORK_PASSPHRASE,
  BAZAAR_VAULT_CONTRACT_ID,
  stroopsToMbzr,
  mbzrToStroops,
} from './constants';
import { normalizeEscrowSymbol, resolveVaultContractId } from '../soroban-config';
import {
  areSameBaseSorobanAddress,
  parseSorobanAddress,
  resolveBaseContractAddress,
  resolveUnmuxedSorobanAddress,
} from '../protocol30';

/**
 * Instantiate BazaarVault Soroban client (CAP-84 safe: unwraps W... muxed contracts to base C...)
 */
export function getBazaarVaultClient(
  contractId = resolveVaultContractId() || BAZAAR_VAULT_CONTRACT_ID
): BazaarVault.Client {
  const baseContractId = resolveBaseContractAddress(contractId);
  if (!baseContractId) {
    throw new Error(
      `[MESH:VAULT] Invalid vault contract ID: "${contractId}" (expected C... or CAP-84 W... StrKey).`
    );
  }
  return new BazaarVault.Client({
    contractId: baseContractId,
    networkPassphrase: STELLAR_NETWORK_PASSPHRASE,
    rpcUrl: SOROBAN_RPC_URL,
  });
}

/**
 * Fetch on-chain escrow record
 */
export async function fetchVaultEscrow(escrowId: string) {
  try {
    const normalizedId = normalizeEscrowSymbol(escrowId);
    const client = getBazaarVaultClient();
    const tx = await client.get_vault({ escrow_id: normalizedId });
    return tx.result;
  } catch (err) {
    console.warn(`[MESH:VAULT] On-chain get_vault failed for ${escrowId}, returning null:`, err);
    return null;
  }
}

/**
 * Lock funds into Soroban escrow for a state channel transition.
 * CAP-84: Unwraps W.../M... addresses for base contract/consumer arguments while
 * preserving explicit `lock_funds_muxed` routing when `provider` is a W... or M... address.
 */
export async function prepareLockFundsTx(params: {
  escrowId: string;
  tokenContract: string;
  consumer: string;
  provider: string;
  amountMbzr: number;
  durationSecs: number;
}) {
  const normalizedId = normalizeEscrowSymbol(params.escrowId);
  const baseTokenContract = resolveBaseContractAddress(params.tokenContract);
  if (!baseTokenContract) {
    throw new Error(
      `[MESH:VAULT] Invalid tokenContract address: "${params.tokenContract}" (expected C... or CAP-84 W... StrKey).`
    );
  }
  const baseConsumer = resolveUnmuxedSorobanAddress(params.consumer);
  if (!baseConsumer) {
    throw new Error(
      `[MESH:VAULT] Invalid consumer address: "${params.consumer}" (expected G..., M..., C..., or W... StrKey).`
    );
  }
  const parsedProvider = parseSorobanAddress(params.provider);
  if (!parsedProvider.valid) {
    throw new Error(
      `[MESH:VAULT] Invalid provider address: "${params.provider}" (expected G..., M..., C..., or W... StrKey).`
    );
  }
  if (areSameBaseSorobanAddress(baseConsumer, parsedProvider.baseAddress)) {
    throw new Error(
      '[MESH:VAULT] consumer and provider must resolve to distinct base addresses.'
    );
  }

  const client = getBazaarVaultClient();
  const isMuxedProvider =
    parsedProvider.kind === 'MUXED_CONTRACT' ||
    parsedProvider.kind === 'MUXED_ACCOUNT';

  if (isMuxedProvider) {
    return client.lock_funds_muxed({
      escrow_id: normalizedId,
      token_contract: baseTokenContract,
      consumer: baseConsumer,
      provider_muxed: parsedProvider.address,
      amount: mbzrToStroops(params.amountMbzr),
      duration_secs: BigInt(params.durationSecs),
    });
  }

  return client.lock_funds({
    escrow_id: normalizedId,
    token_contract: baseTokenContract,
    consumer: baseConsumer,
    provider: parsedProvider.baseAddress,
    amount: mbzrToStroops(params.amountMbzr),
    duration_secs: BigInt(params.durationSecs),
  });
}

/**
 * Release funds on state channel resolution (CAP-84 safe: unwraps M.../W... consumer to base G.../C...).
 */
export async function prepareReleaseFundsTx(escrowId: string, consumer: string) {
  const normalizedId = normalizeEscrowSymbol(escrowId);
  const baseConsumer = resolveUnmuxedSorobanAddress(consumer);
  if (!baseConsumer) {
    throw new Error(
      `[MESH:VAULT] Invalid consumer address: "${consumer}" (expected G..., M..., C..., or W... StrKey).`
    );
  }
  const client = getBazaarVaultClient();
  return client.release_funds({
    escrow_id: normalizedId,
    consumer: baseConsumer,
  });
}

/**
 * Dispute an escrow on fraud proof submission (CAP-84 safe: unwraps M.../W... caller to base G.../C...).
 */
export async function prepareDisputeEscrowTx(escrowId: string, caller: string) {
  const normalizedId = normalizeEscrowSymbol(escrowId);
  const baseCaller = resolveUnmuxedSorobanAddress(caller);
  if (!baseCaller) {
    throw new Error(
      `[MESH:VAULT] Invalid caller address: "${caller}" (expected G..., M..., C..., or W... StrKey).`
    );
  }
  const client = getBazaarVaultClient();
  return client.dispute_escrow({
    escrow_id: normalizedId,
    caller: baseCaller,
  });
}

export async function fetchCurrentCirculation(): Promise<number> {
  console.log('[MESH] Fetching current MBZR circulation...');
  return 1000000;
}

export async function fetchTreasuryBalance(): Promise<number> {
  console.log('[MESH] Fetching DAO Treasury balance...');
  return 500000;
}

export async function fetchTotalBurned(): Promise<number> {
  console.log('[MESH] Fetching total burned MBZR...');
  return 25000;
}
