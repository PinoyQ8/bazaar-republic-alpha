// Location: lib/mainnet/readinessChecks.ts
// Deterministic pre-flight readiness evaluator for Pi Mainnet vs. Testnet.
// Checks env presence and contract isolation by BOOLEAN ONLY — never returns or
// logs raw secret values, API keys, or Ed25519 seeds.

import {
  isPiMainnetEnv,
  resolveServerSignerSecret,
  resolveStakeContractId,
  resolveTokenContractId,
  resolveVaultContractId,
} from "@/lib/soroban-config";

export type GateStatus = "READY" | "WARN" | "BLOCKED";

export interface ReadinessGateCheck {
  id: string;
  label: string;
  status: GateStatus;
  detail: string;
}

export interface MainnetReadinessReport {
  status: GateStatus;
  network: "mainnet" | "testnet";
  isMainnet: boolean;
  summary: {
    passed: number;
    warned: number;
    blocked: number;
  };
  checks: ReadinessGateCheck[];
  externalLaunchGates: string[];
}

type EnvRecord = Record<string, string | undefined>;

const ED25519_SEED_REGEX = /^S[A-Z2-7]{55}$/;

function clean(value: string | undefined): string {
  return String(value ?? "").trim();
}

function isValidSeedFormat(value: string): boolean {
  return ED25519_SEED_REGEX.test(value);
}

export const EXTERNAL_MAINNET_LAUNCH_GATES: string[] = [
  "Pi Core Team Mainnet A2U approval and outgoing wallet funding (PI_MAINNET_OUTGOING_WALLET_SEED).",
  "Deploy audited Soroban contracts to Pi Mainnet and set *_MAINNET_CONTRACT_ID overrides (current defaults in lib/soroban-config.ts are Pi Testnet).",
  "Complete external third-party security audit before lifting the 0.1 Pi Mainnet test cap.",
];

export function evaluateMainnetReadiness(
  env: EnvRecord = process.env
): MainnetReadinessReport {
  const isMainnet = isPiMainnetEnv(env);
  const network: "mainnet" | "testnet" = isMainnet ? "mainnet" : "testnet";
  const checks: ReadinessGateCheck[] = [];

  // 1. Pi Platform API Key
  const piApiKey = isMainnet
    ? clean(env.PI_MAINNET_API_KEY)
    : clean(env.PI_TESTNET_API_KEY) || clean(env.PI_API_KEY);
  checks.push({
    id: "pi_api_key",
    label: isMainnet ? "Pi Mainnet API Key" : "Pi Testnet API Key",
    status: piApiKey ? "READY" : "BLOCKED",
    detail: piApiKey
      ? "Configured"
      : isMainnet
        ? "Missing PI_MAINNET_API_KEY"
        : "Missing PI_TESTNET_API_KEY",
  });

  // 2. A2U Payout Feature Gate & Outgoing Wallet Seed
  const a2uEnabled = clean(env.ENABLE_ESCROW_A2U_PAYOUT).toLowerCase() === "true";
  const outgoingSeed = isMainnet
    ? clean(env.PI_MAINNET_OUTGOING_WALLET_SEED)
    : clean(env.PI_TESTNET_OUTGOING_WALLET_SEED) || clean(env.PI_APP_WALLET_SEED);
  const outgoingSeedValid = Boolean(outgoingSeed) && isValidSeedFormat(outgoingSeed);

  checks.push({
    id: "a2u_payout_gate",
    label: "A2U Escrow Payout Gate",
    status: a2uEnabled && outgoingSeedValid ? "READY" : isMainnet ? "BLOCKED" : "WARN",
    detail: !a2uEnabled
      ? "ENABLE_ESCROW_A2U_PAYOUT is not true (fail-closed)"
      : outgoingSeedValid
        ? "Enabled with valid Ed25519 seed format"
        : isMainnet
          ? "PI_MAINNET_OUTGOING_WALLET_SEED missing or invalid format"
          : "Testnet outgoing wallet seed missing or invalid format",
  });

  // 3. Soroban Contract Isolation (never allows Testnet defaults on Mainnet)
  const vaultContract = resolveVaultContractId(env);
  const tokenContract = resolveTokenContractId(env);
  const stakeContract = resolveStakeContractId(env);
  checks.push({
    id: "soroban_vault_contract",
    label: "Soroban Escrow Vault Contract",
    status: vaultContract ? "READY" : "BLOCKED",
    detail: vaultContract
      ? isMainnet
        ? "Explicit Mainnet contract configured"
        : "Testnet contract active"
      : "Missing BAZAAR_VAULT_MAINNET_CONTRACT_ID (Testnet default blocked on Mainnet)",
  });
  checks.push({
    id: "soroban_token_contract",
    label: "Soroban Token Contract",
    status: tokenContract ? "READY" : isMainnet ? "BLOCKED" : "WARN",
    detail: tokenContract
      ? isMainnet
        ? "Explicit Mainnet token contract configured"
        : "Testnet token contract active"
      : "Missing PI_MAINNET_TOKEN_CONTRACT",
  });
  checks.push({
    id: "soroban_stake_contract",
    label: "Soroban Staking Vault Contract",
    status: stakeContract ? "READY" : isMainnet ? "BLOCKED" : "WARN",
    detail: stakeContract
      ? isMainnet
        ? "Explicit Mainnet stake contract configured"
        : "Testnet stake contract active"
      : "Missing STAKE_MAINNET_CONTRACT_ID",
  });

  // 4. Server Relayer Signer Seed (format check only, never exposes value)
  const signerSecret = resolveServerSignerSecret(env);
  const signerValid = Boolean(signerSecret) && isValidSeedFormat(signerSecret);
  checks.push({
    id: "server_relayer_signer",
    label: "Server Relayer Signer Seed",
    status: signerValid ? "READY" : isMainnet ? "BLOCKED" : "WARN",
    detail: signerValid
      ? "Valid Ed25519 seed format configured"
      : "Missing or invalid server relayer secret seed format",
  });

  // 5. Cron & Admin Auth Secrets
  const hasCronSecret = Boolean(clean(env.CRON_SECRET));
  const hasAdminSecret = Boolean(clean(env.ADMIN_SECRET));
  checks.push({
    id: "cron_secret",
    label: "Scheduled Cron Secret",
    status: hasCronSecret ? "READY" : "BLOCKED",
    detail: hasCronSecret ? "CRON_SECRET configured" : "Missing CRON_SECRET",
  });
  checks.push({
    id: "admin_secret",
    label: "Admin Authorization Secret",
    status: hasAdminSecret ? "READY" : isMainnet ? "BLOCKED" : "WARN",
    detail: hasAdminSecret ? "ADMIN_SECRET configured" : "Missing ADMIN_SECRET",
  });

  // 6. Optional P3 Production Observability & Distributed Rate Limiting
  const hasAlertWebhook = Boolean(clean(env.ALERT_WEBHOOK_URL));
  checks.push({
    id: "alert_webhook",
    label: "Alert Webhook Dispatch",
    status: hasAlertWebhook ? "READY" : "WARN",
    detail: hasAlertWebhook
      ? "ALERT_WEBHOOK_URL configured"
      : "Optional: ALERT_WEBHOOK_URL unset (structured logs only)",
  });

  const hasUpstash =
    Boolean(clean(env.UPSTASH_REDIS_REST_URL)) &&
    Boolean(clean(env.UPSTASH_REDIS_REST_TOKEN));
  checks.push({
    id: "distributed_rate_limit",
    label: "Distributed Rate Limiter",
    status: hasUpstash ? "READY" : "WARN",
    detail: hasUpstash
      ? "Upstash Redis REST configured"
      : "Optional: using bounded in-memory rate limit fallback",
  });

  const passed = checks.filter((c) => c.status === "READY").length;
  const warned = checks.filter((c) => c.status === "WARN").length;
  const blocked = checks.filter((c) => c.status === "BLOCKED").length;
  const status: GateStatus =
    blocked > 0 ? "BLOCKED" : warned > 0 ? "WARN" : "READY";

  return {
    status,
    network,
    isMainnet,
    summary: { passed, warned, blocked },
    checks,
    externalLaunchGates: EXTERNAL_MAINNET_LAUNCH_GATES,
  };
}

/**
 * Queries native Pi balance for the configured outgoing A2U wallet over Horizon.
 * Derives only the public key in memory — never returns or logs the secret seed.
 */
export async function probeOutgoingWalletBalancePi(
  horizonBaseUrl: string,
  network: "mainnet" | "testnet",
  env: EnvRecord = process.env
): Promise<{
  ok: boolean;
  skipped?: boolean;
  balancePi?: number;
  publicKey?: string;
  error?: string;
}> {
  const seed =
    network === "mainnet"
      ? clean(env.PI_MAINNET_OUTGOING_WALLET_SEED)
      : clean(env.PI_TESTNET_OUTGOING_WALLET_SEED) || clean(env.PI_APP_WALLET_SEED);
  if (!seed || !isValidSeedFormat(seed)) {
    return {
      ok: false,
      skipped: true,
      error: "OUTGOING_WALLET_SEED_NOT_CONFIGURED",
    };
  }

  try {
    const { Keypair } = await import("@stellar/stellar-sdk");
    const publicKey = Keypair.fromSecret(seed).publicKey();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4_000);
    try {
      const res = await fetch(
        `${horizonBaseUrl.replace(/\/+$/, "")}/accounts/${encodeURIComponent(publicKey)}`,
        {
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: controller.signal,
        }
      );
      if (!res.ok) {
        return { ok: false, publicKey, error: `HORIZON_HTTP_${res.status}` };
      }
      const data = (await res.json().catch(() => null)) as {
        balances?: Array<{ asset_type?: string; balance?: string }>;
      } | null;
      const nativeBal = data?.balances?.find((b) => b.asset_type === "native");
      const balancePi = Number(nativeBal?.balance ?? 0);
      if (!Number.isFinite(balancePi)) {
        return { ok: false, publicKey, error: "INVALID_BALANCE_PAYLOAD" };
      }
      return { ok: true, publicKey, balancePi };
    } finally {
      clearTimeout(timer);
    }
  } catch (err: unknown) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "BALANCE_PROBE_FAILED",
    };
  }
}
