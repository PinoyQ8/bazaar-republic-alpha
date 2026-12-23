// Canonical Soroban / Pi Network configuration and Symbol serialization helpers.
// Single source of truth for vault/token contract pointers, RPC/passphrase resolution,
// Mainnet vs. Testnet isolation, and strict Soroban Symbol validation (1..32 chars, [a-zA-Z0-9_]+).

export const CANONICAL_PI_TESTNET_RPC_URL = "https://rpc.testnet.minepi.com";
export const CANONICAL_PI_TESTNET_HORIZON_URL = "https://api.testnet.minepi.com";
export const CANONICAL_PI_TESTNET_PASSPHRASE = "Pi Testnet";

export const CANONICAL_PI_MAINNET_RPC_URL = "https://api.mainnet.minepi.com";
export const CANONICAL_PI_MAINNET_HORIZON_URL = "https://api.mainnet.minepi.com";
export const CANONICAL_PI_MAINNET_PASSPHRASE = "Pi Mainnet";

// Active Protocol 30 ("Bell") Bazaar Vault escrow contract on Pi Testnet
export const CANONICAL_VAULT_CONTRACT_ID =
  "CAQMHSA6M2LSDJIHDLPCFJMXC2DQNTNZHV6QMWD3IR6FW3FLR4J7EGEV";

// Active Pi SAC / mBZR collateral token contract on Pi Testnet
export const CANONICAL_PI_TOKEN_CONTRACT_ID =
  "CDG6ZM2SHXIHD5HZ2E62B7D76RY5DUHDNQVPSHRVDNN7W4EW47FXLEXQ";

// Dedicated staking / legacy Mesh Vaults contract (kept isolated from buyer escrow vault)
export const CANONICAL_MESH_VAULTS_CONTRACT_ID =
  "CBM5SVJHLHNAEUR4GA3IV5KZFPCCMGTZGMAJUNURUQIEFPTKZLKXQ3RY";

export const CANONICAL_MESH_TOKEN_CONTRACT_ID =
  "CDBCXI4FCQMCAL5MA7RSYWHCLSTVWGNF53I53K24MJG67M4GVGHHY7IF";

export const CANONICAL_MESH_UNBOUNDING_CONTRACT_ID =
  "CALIB43TY6L3POFFJQWXA47OHR27JLRB5SKHQ6VHNN56X247PARUZ72X";

const KNOWN_TESTNET_CONTRACTS = new Set([
  CANONICAL_VAULT_CONTRACT_ID,
  CANONICAL_PI_TOKEN_CONTRACT_ID,
  CANONICAL_MESH_VAULTS_CONTRACT_ID,
  CANONICAL_MESH_TOKEN_CONTRACT_ID,
  CANONICAL_MESH_UNBOUNDING_CONTRACT_ID,
]);

export const SOROBAN_SYMBOL_MAX_LENGTH = 32;
export const SOROBAN_SYMBOL_REGEX = /^[a-zA-Z0-9_]{1,32}$/;

type EnvRecord = Record<string, string | undefined>;

function cleanEnvValue(value: string | undefined): string {
  return String(value ?? "")
    .replace(/["'\r\n]/g, "")
    .trim();
}

function isNonPiStellarRpc(url: string): boolean {
  return (
    /soroban-testnet\.stellar\.org/i.test(url) ||
    /horizon-testnet\.stellar\.org/i.test(url) ||
    /horizon\.stellar\.org/i.test(url) ||
    /mainnet\.sorobanrpc\.com/i.test(url)
  );
}

function isPiTestnetRpc(url: string): boolean {
  return /(?:rpc|api)\.testnet\.minepi\.com/i.test(url);
}

function isNonPiStellarPassphrase(passphrase: string): boolean {
  return (
    /^Test SDF Network ; September 2015$/i.test(passphrase) ||
    /^Public Global Stellar Network ; July 2015$/i.test(passphrase) ||
    /^Standalone Network ; February 2017$/i.test(passphrase)
  );
}

function isPiTestnetPassphrase(passphrase: string): boolean {
  return /^Pi Testnet$/i.test(passphrase);
}

/**
 * Returns true when the environment explicitly targets Pi Mainnet (`NEXT_PUBLIC_PI_SANDBOX="false"`).
 * Matches `lib/pi/paymentEnv.ts` so Mainnet builds never silently fall back to Testnet RPCs or contracts.
 */
export function isPiMainnetEnv(env: EnvRecord = process.env): boolean {
  return cleanEnvValue(env.NEXT_PUBLIC_PI_SANDBOX).toLowerCase() === "false";
}

/**
 * Resolves the active Soroban / Pi RPC URL.
 * - On Pi Mainnet (`NEXT_PUBLIC_PI_SANDBOX="false"`), ignores Testnet/generic `NEXT_PUBLIC_SOROBAN_RPC_URL`
 *   overrides and resolves strictly from Mainnet variables or `CANONICAL_PI_MAINNET_RPC_URL`.
 * - On Pi Testnet, prioritizes explicit Pi Testnet variables and blocks Stellar SDF bleed-through.
 */
export function resolveSorobanRpcUrl(env: EnvRecord = process.env): string {
  if (isPiMainnetEnv(env)) {
    const mainnetCandidates = [
      cleanEnvValue(env.MAINNET_SOROBAN_RPC_URL),
      cleanEnvValue(env.PI_MAINNET_RPC_URL),
      cleanEnvValue(env.NEXT_PUBLIC_PI_MAINNET_RPC_URL),
    ].filter(Boolean);

    const safeMainnet = mainnetCandidates.find(
      (c) => !isNonPiStellarRpc(c) && !isPiTestnetRpc(c)
    );
    return safeMainnet || CANONICAL_PI_MAINNET_RPC_URL;
  }

  const candidates = [
    cleanEnvValue(env.PI_RPC_URL),
    cleanEnvValue(env.NEXT_PUBLIC_PI_RPC_URL),
    cleanEnvValue(env.NEXT_PUBLIC_PI_TESTNET_RPC),
    cleanEnvValue(env.TESTNET_SOROBAN_RPC_URL),
    cleanEnvValue(env.SOROBAN_RPC_URL),
    cleanEnvValue(env.NEXT_PUBLIC_SOROBAN_RPC_URL),
  ].filter(Boolean);

  const nonSdf = candidates.find((c) => !isNonPiStellarRpc(c));
  return nonSdf || CANONICAL_PI_TESTNET_RPC_URL;
}

/**
 * Resolves the active Pi Horizon URL (Mainnet-isolated when `NEXT_PUBLIC_PI_SANDBOX="false"`).
 */
export function resolvePiHorizonUrl(env: EnvRecord = process.env): string {
  if (isPiMainnetEnv(env)) {
    const mainnetHorizon = [
      cleanEnvValue(env.MAINNET_SOROBAN_RPC_URL),
      cleanEnvValue(env.PI_MAINNET_HORIZON_URL),
      cleanEnvValue(env.NEXT_PUBLIC_PI_MAINNET_HORIZON_URL),
    ].find((c) => Boolean(c) && !isNonPiStellarRpc(c) && !isPiTestnetRpc(c));
    return mainnetHorizon || CANONICAL_PI_MAINNET_HORIZON_URL;
  }

  return (
    cleanEnvValue(env.PI_HORIZON_URL) ||
    cleanEnvValue(env.NEXT_PUBLIC_PI_HORIZON_URL) ||
    CANONICAL_PI_TESTNET_HORIZON_URL
  );
}

/**
 * Resolves the active Soroban network passphrase.
 * - On Pi Mainnet (`NEXT_PUBLIC_PI_SANDBOX="false"`), ignores generic `NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE`
 *   and `"Pi Testnet"` bleed-through, defaulting strictly to `"Pi Mainnet"`.
 * - On Pi Testnet, blocks Stellar SDF / Standalone passphrases and defaults to `"Pi Testnet"`.
 */
export function resolveNetworkPassphrase(env: EnvRecord = process.env): string {
  if (isPiMainnetEnv(env)) {
    const mainnetCandidates = [
      cleanEnvValue(env.MAINNET_NETWORK_PASSPHRASE),
      cleanEnvValue(env.PI_MAINNET_PASSPHRASE),
      cleanEnvValue(env.NEXT_PUBLIC_PI_MAINNET_PASSPHRASE),
    ].filter(Boolean);

    const safeMainnet = mainnetCandidates.find(
      (c) => !isNonPiStellarPassphrase(c) && !isPiTestnetPassphrase(c)
    );
    return safeMainnet || CANONICAL_PI_MAINNET_PASSPHRASE;
  }

  const candidates = [
    cleanEnvValue(env.PI_NETWORK_PASSPHRASE),
    cleanEnvValue(env.NEXT_PUBLIC_PI_NETWORK_PASSPHRASE),
    cleanEnvValue(env.TESTNET_NETWORK_PASSPHRASE),
    cleanEnvValue(env.STELLAR_NETWORK_PASSPHRASE),
    cleanEnvValue(env.NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE),
  ].filter(Boolean);

  const nonSdf = candidates.find((c) => !isNonPiStellarPassphrase(c));
  return nonSdf || CANONICAL_PI_TESTNET_PASSPHRASE;
}

/**
 * Resolves the active Bazaar Vault (buyer escrow) contract ID.
 * On Pi Mainnet (`NEXT_PUBLIC_PI_SANDBOX="false"`), requires an explicit Mainnet contract ID and
 * never silently falls back to the Testnet vault (`CAQMHSA6...`).
 */
export function resolveVaultContractId(env: EnvRecord = process.env): string {
  if (isPiMainnetEnv(env)) {
    const candidate =
      cleanEnvValue(env.BAZAAR_VAULT_MAINNET_CONTRACT_ID) ||
      cleanEnvValue(env.NEXT_PUBLIC_BAZAAR_VAULT_MAINNET_CONTRACT_ID) ||
      "";
    if (candidate && !KNOWN_TESTNET_CONTRACTS.has(candidate)) {
      return candidate;
    }
    return "";
  }

  return (
    cleanEnvValue(env.BAZAAR_VAULT_CONTRACT_ID) ||
    cleanEnvValue(env.NEXT_PUBLIC_BAZAAR_VAULT_CONTRACT_ID) ||
    cleanEnvValue(env.NEXT_PUBLIC_VAULT_CONTRACT_ID) ||
    cleanEnvValue(env.NEXT_PUBLIC_ESCROW_CONTRACT_ID) ||
    CANONICAL_VAULT_CONTRACT_ID
  );
}

/**
 * Resolves the active Pi SAC token contract ID used for escrow collateral.
 */
export function resolveTokenContractId(env: EnvRecord = process.env): string {
  if (isPiMainnetEnv(env)) {
    const candidate =
      cleanEnvValue(env.PI_MAINNET_TOKEN_CONTRACT) ||
      cleanEnvValue(env.NEXT_PUBLIC_PI_MAINNET_TOKEN_CONTRACT) ||
      "";
    return candidate && !KNOWN_TESTNET_CONTRACTS.has(candidate)
      ? candidate
      : "";
  }

  return (
    cleanEnvValue(env.PI_TOKEN_CONTRACT) ||
    cleanEnvValue(env.NEXT_PUBLIC_PI_TOKEN_CONTRACT) ||
    cleanEnvValue(env.NEXT_PUBLIC_MBZR_TOKEN_CONTRACT) ||
    CANONICAL_PI_TOKEN_CONTRACT_ID
  );
}

/**
 * Resolves the dedicated staking vault contract ID.
 * Intentionally does NOT fall back to the buyer escrow vault contract ID
 * so staking deposits stay isolated from buyer escrow collateral.
 */
export function resolveStakeContractId(env: EnvRecord = process.env): string {
  if (isPiMainnetEnv(env)) {
    const candidate =
      cleanEnvValue(env.STAKE_MAINNET_CONTRACT_ID) ||
      cleanEnvValue(env.NEXT_PUBLIC_STAKE_MAINNET_CONTRACT_ID) ||
      "";
    return candidate && !KNOWN_TESTNET_CONTRACTS.has(candidate)
      ? candidate
      : "";
  }

  return (
    cleanEnvValue(env.NEXT_PUBLIC_STAKE_CONTRACT_ID) ||
    cleanEnvValue(env.NEXT_PUBLIC_MESH_VAULTS_CONTRACT_ID) ||
    CANONICAL_MESH_VAULTS_CONTRACT_ID
  );
}

/**
 * Resolves the Heir Succession Soroban WASM contract ID (`contracts/heir_succession`).
 * Strictly isolated by network: Mainnet requires an explicit Mainnet contract ID and
 * never falls back to Testnet contract IDs.
 */
export function resolveHeirSuccessionContractId(
  env: EnvRecord = process.env
): string {
  if (isPiMainnetEnv(env)) {
    const candidate =
      cleanEnvValue(env.HEIR_SUCCESSION_MAINNET_CONTRACT_ID) ||
      cleanEnvValue(env.NEXT_PUBLIC_HEIR_SUCCESSION_MAINNET_CONTRACT_ID) ||
      "";
    return candidate && !KNOWN_TESTNET_CONTRACTS.has(candidate)
      ? candidate
      : "";
  }

  return (
    cleanEnvValue(env.HEIR_SUCCESSION_CONTRACT_ID) ||
    cleanEnvValue(env.NEXT_PUBLIC_HEIR_SUCCESSION_CONTRACT_ID) ||
    ""
  );
}

/**
 * Resolves the WebAuthn/Knox Passkey Smart Account Soroban contract ID (`contracts/passkey_account`).
 */
export function resolvePasskeyAccountContractId(
  env: EnvRecord = process.env
): string {
  if (isPiMainnetEnv(env)) {
    const candidate =
      cleanEnvValue(env.PASSKEY_ACCOUNT_MAINNET_CONTRACT_ID) ||
      cleanEnvValue(env.NEXT_PUBLIC_PASSKEY_ACCOUNT_MAINNET_CONTRACT_ID) ||
      "";
    return candidate && !KNOWN_TESTNET_CONTRACTS.has(candidate)
      ? candidate
      : "";
  }

  return (
    cleanEnvValue(env.PASSKEY_ACCOUNT_CONTRACT_ID) ||
    cleanEnvValue(env.NEXT_PUBLIC_PASSKEY_ACCOUNT_CONTRACT_ID) ||
    ""
  );
}

/**
 * Normalizes (`-` -> `_`) and strictly validates a Soroban Symbol identifier.
 * Enforces Soroban's Symbol ABI constraints: 1..32 ASCII characters in `[a-zA-Z0-9_]+`.
 */
export function normalizeEscrowSymbol(rawId: string, label = "escrowId"): string {
  const normalized = String(rawId ?? "")
    .trim()
    .replace(/-/g, "_");

  if (!normalized) {
    throw new Error(`[VAULT-GUARD] ${label} is required.`);
  }

  if (normalized.length > SOROBAN_SYMBOL_MAX_LENGTH) {
    throw new Error(
      `[VAULT-GUARD] ${label} "${normalized}" exceeds Soroban Symbol max length (${SOROBAN_SYMBOL_MAX_LENGTH} chars, got ${normalized.length}).`
    );
  }

  if (!SOROBAN_SYMBOL_REGEX.test(normalized)) {
    throw new Error(
      `[VAULT-GUARD] ${label} "${normalized}" contains invalid Soroban Symbol characters (allowed: [a-zA-Z0-9_]+).`
    );
  }

  return normalized;
}

/**
 * Non-throwing variant of `normalizeEscrowSymbol` for HTTP validation layers.
 */
export function tryNormalizeEscrowSymbol(rawId: unknown): string | null {
  if (typeof rawId !== "string") return null;
  try {
    return normalizeEscrowSymbol(rawId);
  } catch {
    return null;
  }
}

export function isValidEscrowSymbol(rawId: unknown): boolean {
  return tryNormalizeEscrowSymbol(rawId) !== null;
}

/**
 * Resolves the server-side Ed25519 relayer/admin secret seed from environment variables.
 */
export function resolveServerSignerSecret(env: EnvRecord = process.env): string {
  return (
    cleanEnvValue(env.STELLAR_DEPLOYER_SECRET) ||
    cleanEnvValue(env.OPERATOR_STELLAR_SECRET) ||
    cleanEnvValue(env.STELLAR_VAULT_SEED) ||
    cleanEnvValue(env.KEEPER_SIGNER_SECRET) ||
    ""
  );
}
