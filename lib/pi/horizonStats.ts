// Location: lib/pi/horizonStats.ts
import {
  CANONICAL_PI_MAINNET_HORIZON_URL,
  CANONICAL_PI_TESTNET_HORIZON_URL,
} from "@/lib/soroban-config";
import { normalizeLedgerTimestampMs } from "@/lib/protocol30";

export type PiExplorerNetwork = "mainnet" | "testnet";

const STROOPS_PER_PI = 10_000_000;
const HORIZON_TIMEOUT_MS = 5_500;
const STATS_CACHE_TTL_MS = 15_000;

const TX_HASH_RE = /^[0-9a-fA-F]{64}$/;
const ACCOUNT_ID_RE = /^G[A-Z2-7]{55}$/;
const LEDGER_SEQ_RE = /^\d{1,12}$/;

export interface HorizonLedgerSummary {
  sequence: number;
  hash: string;
  closedAt: string;
  successfulTransactionCount: number;
  failedTransactionCount: number;
  operationCount: number;
  txSetOperationCount: number;
  protocolVersion: number;
  totalCoins: string;
  feePool: string;
  baseFeeInStroops: number;
  baseReserveInStroops: number;
  maxTxSetSize: number;
  explorerUrl: string;
}

export interface HorizonRecentTx {
  hash: string;
  ledger: number;
  createdAt: string;
  sourceAccount: string;
  operationCount: number;
  feeChargedStroops: number;
  feeChargedPi: string;
  successful: boolean;
  memo: string | null;
  memoType: string | null;
  explorerUrl: string;
}

export interface PiHorizonNetworkStats {
  network: PiExplorerNetwork;
  horizonUrl: string;
  explorerBaseUrl: string;
  fetchedAt: string;
  cached: boolean;
  stale: boolean;
  reachable: boolean;
  error?: string;
  protocol: {
    currentProtocolVersion: number | null;
    coreVersion: string | null;
    horizonVersion: string | null;
    networkPassphrase: string | null;
    coreLatestLedger: number | null;
    historyLatestLedger: number | null;
  };
  metrics: {
    latestLedgerSequence: number | null;
    latestLedgerClosedAt: string | null;
    sampleLedgerCount: number;
    avgCloseTimeSec: number | null;
    liveTps: number | null;
    liveOpsPerSec: number | null;
    recentSuccessfulTx: number;
    recentFailedTx: number;
    recentOperations: number;
    capacityUsagePct: number | null;
    baseFeeStroops: number | null;
    baseFeePi: string | null;
    medianFeeStroops: number | null;
    medianFeePi: string | null;
    p90FeeStroops: number | null;
    baseReservePi: string | null;
    maxTxSetSize: number | null;
    totalCoinsPi: string | null;
    feePoolPi: string | null;
  };
  recentLedgers: HorizonLedgerSummary[];
  recentTransactions: HorizonRecentTx[];
}

export type PiHorizonLookupResult =
  | {
      ok: true;
      kind: "transaction";
      network: PiExplorerNetwork;
      explorerUrl: string;
      transaction: {
        hash: string;
        ledger: number;
        createdAt: string;
        sourceAccount: string;
        successful: boolean;
        operationCount: number;
        feeChargedPi: string;
        memo: string | null;
        memoType: string | null;
        operations: Array<{
          id: string;
          type: string;
          from?: string;
          to?: string;
          amountPi?: string;
          assetType?: string;
        }>;
      };
    }
  | {
      ok: true;
      kind: "account";
      network: PiExplorerNetwork;
      explorerUrl: string;
      account: {
        accountId: string;
        nativeBalancePi: string;
        sequence: string;
        subentryCount: number;
        lastModifiedLedger: number | null;
        recentPayments: Array<{
          id: string;
          txHash: string;
          createdAt: string;
          type: string;
          from?: string;
          to?: string;
          amountPi?: string;
          explorerUrl: string;
        }>;
      };
    }
  | {
      ok: true;
      kind: "ledger";
      network: PiExplorerNetwork;
      explorerUrl: string;
      ledger: HorizonLedgerSummary;
    }
  | {
      ok: false;
      status: number;
      code: string;
      error: string;
      network: PiExplorerNetwork;
    };

export function getPiExplorerUrls(network: PiExplorerNetwork): {
  horizonUrl: string;
  explorerBaseUrl: string;
} {
  if (network === "testnet") {
    return {
      horizonUrl: (
        process.env.PI_TESTNET_HORIZON_URL ||
        process.env.PI_HORIZON_URL ||
        CANONICAL_PI_TESTNET_HORIZON_URL
      ).replace(/\/$/, ""),
      explorerBaseUrl: "https://blockexplorer.minepi.com/testnet",
    };
  }

  return {
    horizonUrl: (
      process.env.PI_MAINNET_HORIZON_URL ||
      CANONICAL_PI_MAINNET_HORIZON_URL
    ).replace(/\/$/, ""),
    explorerBaseUrl: "https://blockexplorer.minepi.com/mainnet",
  };
}

export function buildExplorerUrl(
  network: PiExplorerNetwork,
  kind: "transactions" | "ledgers" | "accounts",
  id: string | number
): string {
  const { explorerBaseUrl } = getPiExplorerUrls(network);
  return `${explorerBaseUrl}/${kind}/${encodeURIComponent(String(id))}`;
}

function formatStroopsToPi(stroops: number | string | null | undefined): string | null {
  const num = Number(stroops);
  if (!Number.isFinite(num) || num < 0) return null;
  return (num / STROOPS_PER_PI).toFixed(7).replace(/\.?0+$/, (m) => (m.startsWith(".") ? ".0" : ""));
}

function sanitizeMemo(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, 80);
}

/**
 * Pure metric aggregator over a descending list of Horizon ledgers (newest first).
 * CAP-88 safe: uses millisecond normalization so sub-second close intervals never regress.
 */
export function computeHorizonLedgerMetrics(
  ledgersDesc: Array<{
    sequence?: number;
    closed_at?: string;
    successful_transaction_count?: number;
    failed_transaction_count?: number;
    operation_count?: number;
    tx_set_operation_count?: number;
    total_coins?: string;
    fee_pool?: string;
    base_fee_in_stroops?: number;
    base_reserve_in_stroops?: number;
    max_tx_set_size?: number;
  }>,
  feeStats?: {
    ledger_capacity_usage?: string | number;
    last_ledger_base_fee?: string | number;
    fee_charged?: {
      p50?: string | number;
      mode?: string | number;
      p90?: string | number;
      min?: string | number;
    };
  } | null
): PiHorizonNetworkStats["metrics"] {
  const latest = ledgersDesc[0] ?? null;
  const oldest = ledgersDesc.length > 1 ? ledgersDesc[ledgersDesc.length - 1] : null;

  let recentSuccessfulTx = 0;
  let recentFailedTx = 0;
  let recentOperations = 0;

  for (const l of ledgersDesc) {
    recentSuccessfulTx += Number(l.successful_transaction_count ?? 0) || 0;
    recentFailedTx += Number(l.failed_transaction_count ?? 0) || 0;
    recentOperations +=
      Number(l.operation_count ?? l.tx_set_operation_count ?? 0) || 0;
  }

  let avgCloseTimeSec: number | null = null;
  let liveTps: number | null = null;
  let liveOpsPerSec: number | null = null;

  if (latest && oldest && ledgersDesc.length > 1) {
    const newestMs = normalizeLedgerTimestampMs(latest.closed_at);
    const oldestMs = normalizeLedgerTimestampMs(oldest.closed_at);
    if (newestMs !== null && oldestMs !== null && newestMs > oldestMs) {
      const spanSec = Number(newestMs - oldestMs) / 1000;
      const intervals = ledgersDesc.length - 1;
      avgCloseTimeSec = Number((spanSec / intervals).toFixed(2));
      // Use the full covered window across sampled ledgers
      const coveredSec = Math.max(spanSec, 0.1);
      liveTps = Number((recentSuccessfulTx / coveredSec).toFixed(2));
      liveOpsPerSec = Number((recentOperations / coveredSec).toFixed(2));
    }
  }

  const rawCapacity = Number(feeStats?.ledger_capacity_usage);
  const capacityUsagePct = Number.isFinite(rawCapacity)
    ? Number(Math.max(0, Math.min(100, rawCapacity * 100)).toFixed(1))
    : null;

  const baseFeeStroops = Number.isFinite(Number(feeStats?.last_ledger_base_fee))
    ? Number(feeStats?.last_ledger_base_fee)
    : Number.isFinite(Number(latest?.base_fee_in_stroops))
      ? Number(latest?.base_fee_in_stroops)
      : null;

  const medianFeeStroops = Number.isFinite(Number(feeStats?.fee_charged?.p50))
    ? Number(feeStats?.fee_charged?.p50)
    : Number.isFinite(Number(feeStats?.fee_charged?.mode))
      ? Number(feeStats?.fee_charged?.mode)
      : baseFeeStroops;

  const p90FeeStroops = Number.isFinite(Number(feeStats?.fee_charged?.p90))
    ? Number(feeStats?.fee_charged?.p90)
    : null;

  return {
    latestLedgerSequence:
      typeof latest?.sequence === "number" ? latest.sequence : null,
    latestLedgerClosedAt:
      typeof latest?.closed_at === "string" ? latest.closed_at : null,
    sampleLedgerCount: ledgersDesc.length,
    avgCloseTimeSec,
    liveTps,
    liveOpsPerSec,
    recentSuccessfulTx,
    recentFailedTx,
    recentOperations,
    capacityUsagePct,
    baseFeeStroops,
    baseFeePi: formatStroopsToPi(baseFeeStroops),
    medianFeeStroops,
    medianFeePi: formatStroopsToPi(medianFeeStroops),
    p90FeeStroops,
    baseReservePi: formatStroopsToPi(latest?.base_reserve_in_stroops),
    maxTxSetSize:
      typeof latest?.max_tx_set_size === "number" ? latest.max_tx_set_size : null,
    totalCoinsPi:
      typeof latest?.total_coins === "string" ? latest.total_coins : null,
    feePoolPi: typeof latest?.fee_pool === "string" ? latest.fee_pool : null,
  };
}

async function fetchJsonBounded<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(HORIZON_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Horizon HTTP ${res.status} for ${new URL(url).pathname}`);
  }
  return (await res.json()) as T;
}

interface CacheEntry {
  expiresAt: number;
  data: PiHorizonNetworkStats;
}

const statsCache = new Map<PiExplorerNetwork, CacheEntry>();

export async function getPiHorizonNetworkStats(
  network: PiExplorerNetwork,
  options?: { forceRefresh?: boolean }
): Promise<PiHorizonNetworkStats> {
  const now = Date.now();
  const cachedEntry = statsCache.get(network);
  if (!options?.forceRefresh && cachedEntry && cachedEntry.expiresAt > now) {
    return {
      ...cachedEntry.data,
      cached: true,
      stale: false,
    };
  }

  const { horizonUrl, explorerBaseUrl } = getPiExplorerUrls(network);

  try {
    const [rootData, ledgersResp, feeStatsData, txsResp] = await Promise.all([
      fetchJsonBounded<Record<string, any>>(`${horizonUrl}/`),
      fetchJsonBounded<{ _embedded?: { records?: Array<Record<string, any>> } }>(
        `${horizonUrl}/ledgers?order=desc&limit=10`
      ),
      fetchJsonBounded<Record<string, any>>(`${horizonUrl}/fee_stats`).catch(
        () => null
      ),
      fetchJsonBounded<{ _embedded?: { records?: Array<Record<string, any>> } }>(
        `${horizonUrl}/transactions?order=desc&limit=8`
      ).catch(() => ({ _embedded: { records: [] } })),
    ]);

    const rawLedgers = Array.isArray(ledgersResp?._embedded?.records)
      ? ledgersResp._embedded.records
      : [];
    const rawTxs = Array.isArray(txsResp?._embedded?.records)
      ? txsResp._embedded.records
      : [];

    const recentLedgers: HorizonLedgerSummary[] = rawLedgers.map((l) => ({
      sequence: Number(l.sequence ?? 0),
      hash: String(l.hash ?? ""),
      closedAt: String(l.closed_at ?? ""),
      successfulTransactionCount: Number(l.successful_transaction_count ?? 0),
      failedTransactionCount: Number(l.failed_transaction_count ?? 0),
      operationCount: Number(l.operation_count ?? 0),
      txSetOperationCount: Number(l.tx_set_operation_count ?? l.operation_count ?? 0),
      protocolVersion: Number(l.protocol_version ?? 0),
      totalCoins: String(l.total_coins ?? "0"),
      feePool: String(l.fee_pool ?? "0"),
      baseFeeInStroops: Number(l.base_fee_in_stroops ?? 0),
      baseReserveInStroops: Number(l.base_reserve_in_stroops ?? 0),
      maxTxSetSize: Number(l.max_tx_set_size ?? 0),
      explorerUrl: buildExplorerUrl(network, "ledgers", Number(l.sequence ?? 0)),
    }));

    const recentTransactions: HorizonRecentTx[] = rawTxs.map((tx) => {
      const feeStroops = Number(tx.fee_charged ?? 0);
      const hash = String(tx.hash ?? "");
      return {
        hash,
        ledger: Number(tx.ledger ?? 0),
        createdAt: String(tx.created_at ?? ""),
        sourceAccount: String(tx.source_account ?? ""),
        operationCount: Number(tx.operation_count ?? 0),
        feeChargedStroops: feeStroops,
        feeChargedPi: formatStroopsToPi(feeStroops) || "0",
        successful: tx.successful !== false,
        memo: sanitizeMemo(tx.memo),
        memoType: typeof tx.memo_type === "string" ? tx.memo_type : null,
        explorerUrl: buildExplorerUrl(network, "transactions", hash),
      };
    });

    const metrics = computeHorizonLedgerMetrics(rawLedgers, feeStatsData);

    const payload: PiHorizonNetworkStats = {
      network,
      horizonUrl,
      explorerBaseUrl,
      fetchedAt: new Date(now).toISOString(),
      cached: false,
      stale: false,
      reachable: true,
      protocol: {
        currentProtocolVersion:
          typeof rootData?.current_protocol_version === "number"
            ? rootData.current_protocol_version
            : recentLedgers[0]?.protocolVersion ?? null,
        coreVersion:
          typeof rootData?.core_version === "string"
            ? rootData.core_version
            : null,
        horizonVersion:
          typeof rootData?.horizon_version === "string"
            ? rootData.horizon_version
            : null,
        networkPassphrase:
          typeof rootData?.network_passphrase === "string"
            ? rootData.network_passphrase
            : null,
        coreLatestLedger:
          typeof rootData?.core_latest_ledger === "number"
            ? rootData.core_latest_ledger
            : null,
        historyLatestLedger:
          typeof rootData?.history_latest_ledger === "number"
            ? rootData.history_latest_ledger
            : metrics.latestLedgerSequence,
      },
      metrics,
      recentLedgers,
      recentTransactions,
    };

    statsCache.set(network, {
      expiresAt: now + STATS_CACHE_TTL_MS,
      data: payload,
    });

    return payload;
  } catch (err: unknown) {
    const errMsg =
      err instanceof Error ? err.message : "Pi Horizon endpoint unreachable.";

    // Serve last-known-good stale snapshot if available so the UI stays resilient
    if (cachedEntry) {
      return {
        ...cachedEntry.data,
        cached: true,
        stale: true,
        reachable: false,
        error: errMsg,
      };
    }

    return {
      network,
      horizonUrl,
      explorerBaseUrl,
      fetchedAt: new Date(now).toISOString(),
      cached: false,
      stale: false,
      reachable: false,
      error: errMsg,
      protocol: {
        currentProtocolVersion: null,
        coreVersion: null,
        horizonVersion: null,
        networkPassphrase: null,
        coreLatestLedger: null,
        historyLatestLedger: null,
      },
      metrics: computeHorizonLedgerMetrics([], null),
      recentLedgers: [],
      recentTransactions: [],
    };
  }
}

export async function lookupPiHorizonEntity(
  network: PiExplorerNetwork,
  rawQuery: string
): Promise<PiHorizonLookupResult> {
  const query = String(rawQuery || "").trim();
  const { horizonUrl } = getPiExplorerUrls(network);

  if (!query) {
    return {
      ok: false,
      status: 400,
      code: "EMPTY_QUERY",
      error: "Enter a 64-char TXID, Pi G-address, or ledger number.",
      network,
    };
  }

  try {
    if (TX_HASH_RE.test(query)) {
      const tx = await fetchJsonBounded<Record<string, any>>(
        `${horizonUrl}/transactions/${encodeURIComponent(query)}`
      );
      const opsResp = await fetchJsonBounded<{
        _embedded?: { records?: Array<Record<string, any>> };
      }>(`${horizonUrl}/transactions/${encodeURIComponent(query)}/operations?limit=10`).catch(
        () => ({ _embedded: { records: [] } })
      );

      const ops = (opsResp?._embedded?.records || []).map((op) => ({
        id: String(op.id ?? ""),
        type: String(op.type ?? "unknown"),
        ...(typeof op.from === "string" ? { from: op.from } : {}),
        ...(typeof op.to === "string" ? { to: op.to } : {}),
        ...(typeof op.amount === "string" ? { amountPi: op.amount } : {}),
        ...(typeof op.starting_balance === "string"
          ? { amountPi: op.starting_balance }
          : {}),
        ...(typeof op.asset_type === "string" ? { assetType: op.asset_type } : {}),
      }));

      return {
        ok: true,
        kind: "transaction",
        network,
        explorerUrl: buildExplorerUrl(network, "transactions", String(tx.hash ?? query)),
        transaction: {
          hash: String(tx.hash ?? query),
          ledger: Number(tx.ledger ?? 0),
          createdAt: String(tx.created_at ?? ""),
          sourceAccount: String(tx.source_account ?? ""),
          successful: tx.successful !== false,
          operationCount: Number(tx.operation_count ?? ops.length),
          feeChargedPi: formatStroopsToPi(tx.fee_charged) || "0",
          memo: sanitizeMemo(tx.memo),
          memoType: typeof tx.memo_type === "string" ? tx.memo_type : null,
          operations: ops,
        },
      };
    }

    if (ACCOUNT_ID_RE.test(query)) {
      const acc = await fetchJsonBounded<Record<string, any>>(
        `${horizonUrl}/accounts/${encodeURIComponent(query)}`
      );
      const payResp = await fetchJsonBounded<{
        _embedded?: { records?: Array<Record<string, any>> };
      }>(
        `${horizonUrl}/accounts/${encodeURIComponent(query)}/payments?order=desc&limit=5`
      ).catch(() => ({ _embedded: { records: [] } }));

      const balances: Array<Record<string, any>> = Array.isArray(acc.balances)
        ? acc.balances
        : [];
      const nativeBal = balances.find((b) => b.asset_type === "native");

      const recentPayments = (payResp?._embedded?.records || []).map((p) => {
        const txHash = String(p.transaction_hash ?? "");
        return {
          id: String(p.id ?? ""),
          txHash,
          createdAt: String(p.created_at ?? ""),
          type: String(p.type ?? "payment"),
          ...(typeof p.from === "string" ? { from: p.from } : {}),
          ...(typeof p.to === "string" ? { to: p.to } : {}),
          ...(typeof p.amount === "string" ? { amountPi: p.amount } : {}),
          ...(typeof p.starting_balance === "string"
            ? { amountPi: p.starting_balance }
            : {}),
          explorerUrl: buildExplorerUrl(network, "transactions", txHash),
        };
      });

      return {
        ok: true,
        kind: "account",
        network,
        explorerUrl: buildExplorerUrl(network, "accounts", query),
        account: {
          accountId: String(acc.account_id ?? query),
          nativeBalancePi: String(nativeBal?.balance ?? "0"),
          sequence: String(acc.sequence ?? "0"),
          subentryCount: Number(acc.subentry_count ?? 0),
          lastModifiedLedger:
            typeof acc.last_modified_ledger === "number"
              ? acc.last_modified_ledger
              : null,
          recentPayments,
        },
      };
    }

    if (LEDGER_SEQ_RE.test(query)) {
      const l = await fetchJsonBounded<Record<string, any>>(
        `${horizonUrl}/ledgers/${encodeURIComponent(query)}`
      );
      const seq = Number(l.sequence ?? query);
      return {
        ok: true,
        kind: "ledger",
        network,
        explorerUrl: buildExplorerUrl(network, "ledgers", seq),
        ledger: {
          sequence: seq,
          hash: String(l.hash ?? ""),
          closedAt: String(l.closed_at ?? ""),
          successfulTransactionCount: Number(l.successful_transaction_count ?? 0),
          failedTransactionCount: Number(l.failed_transaction_count ?? 0),
          operationCount: Number(l.operation_count ?? 0),
          txSetOperationCount: Number(
            l.tx_set_operation_count ?? l.operation_count ?? 0
          ),
          protocolVersion: Number(l.protocol_version ?? 0),
          totalCoins: String(l.total_coins ?? "0"),
          feePool: String(l.fee_pool ?? "0"),
          baseFeeInStroops: Number(l.base_fee_in_stroops ?? 0),
          baseReserveInStroops: Number(l.base_reserve_in_stroops ?? 0),
          maxTxSetSize: Number(l.max_tx_set_size ?? 0),
          explorerUrl: buildExplorerUrl(network, "ledgers", seq),
        },
      };
    }

    return {
      ok: false,
      status: 400,
      code: "INVALID_LOOKUP_QUERY",
      error:
        "Unsupported query format. Enter a 64-character TXID, a 56-character Pi G-address, or a ledger sequence number.",
      network,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Lookup failed.";
    const isNotFound = msg.includes("HTTP 404");
    return {
      ok: false,
      status: isNotFound ? 404 : 502,
      code: isNotFound ? "NOT_FOUND_ON_HORIZON" : "HORIZON_LOOKUP_FAILED",
      error: isNotFound
        ? `No matching transaction, account, or ledger found on Pi ${network.toUpperCase()} Horizon.`
        : msg,
      network,
    };
  }
}
