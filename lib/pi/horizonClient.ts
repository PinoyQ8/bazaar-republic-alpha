/**
 * Read-only Pi Network Mainnet Horizon API Client.
 *
 * Zero external dependencies beyond Node.js built-ins / global Fetch API.
 * Strictly performs read-only GET queries and SSE streaming against Pi Mainnet
 * Horizon (defaulting to `MAINNET_SOROBAN_RPC_URL || "https://api.mainnet.minepi.com"`).
 */

import { resolveBaseAccountAddress } from "../protocol30";

export const DEFAULT_MAINNET_HORIZON_URL = "https://api.mainnet.minepi.com";
export const LIVE_MAINNET_BASE_RESERVE_PI = 0.49;
export const STROOPS_PER_PI = 10_000_000;

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>;

export type SleepFn = (ms: number) => Promise<void>;

export interface HorizonRateLimitInfo {
  limit: number | null;
  remaining: number | null;
  resetSeconds: number | null;
}

export interface ReserveMathInput {
  nativeBalancePi: number;
  subentryCount?: number;
  numSponsoring?: number;
  numSponsored?: number;
  sellingLiabilitiesPi?: number;
  baseReservePi?: number;
}

export interface ReserveMathResult {
  nativeBalancePi: number;
  baseReservePi: number;
  reserveUnits: number;
  minimumReservePi: number;
  sellingLiabilitiesPi: number;
  availableBalancePi: number;
  spendablePi: number;
}

export interface ClaimableBalancePredicate {
  unconditional?: boolean;
  abs_before?: string;
  abs_before_epoch?: string | number;
  rel_before?: string | number;
  not?: ClaimableBalancePredicate;
  and?: ClaimableBalancePredicate[];
  or?: ClaimableBalancePredicate[];
}

export type LockupStatus = "LOCKED" | "CLAIMABLE_NOW" | "EXPIRED";

export interface ParsedClaimantPredicate {
  status: LockupStatus;
  unlockAt: string | null;
  expiresAt: string | null;
  remainingMs: number;
  remainingDays: number;
}

export interface SseFrame {
  id: string | null;
  event: string;
  data: string;
}

export interface NormalizedPiPayment {
  kind: "payment";
  id: string;
  pagingToken: string;
  txHash: string;
  createdAt: string;
  type: string;
  from: string;
  to: string;
  asset: string;
  amount: number;
  successful: boolean;
}

export interface NormalizedPiLockup {
  kind: "lockup";
  id: string;
  pagingToken: string | null;
  txHash: string | null;
  asset: string;
  amount: number;
  sponsor: string | null;
  claimant: string | null;
  lastModifiedLedger: number | null;
  createdAt: string | null;
  status: LockupStatus;
  unlockAt: string | null;
  expiresAt: string | null;
  remainingDays: number;
  rawPredicate: ClaimableBalancePredicate | null;
}

export type NormalizedIndexedEvent = NormalizedPiPayment | NormalizedPiLockup;

export interface AccountSummary {
  accountId: string;
  sequence: string;
  nativeBalancePi: number;
  minimumReservePi: number;
  availableBalancePi: number;
  spendablePi: number;
  subentryCount: number;
  numSponsoring: number;
  numSponsored: number;
  homeDomain: string | null;
  lastModifiedLedger: number;
  lastModifiedTime: string | null;
  flags: Record<string, boolean>;
  thresholds: Record<string, number>;
  signers: Array<{ key: string; weight: number; type: string }>;
  assets: Array<{ asset: string; balance: number; limit: number | null }>;
  dataKeys: string[];
  rateLimit: HorizonRateLimitInfo | null;
}

export interface LockupsSummary {
  accountId: string;
  count: number;
  totalLockedPi: number;
  totalClaimableNowPi: number;
  nextUnlockAt: string | null;
  lockups: NormalizedPiLockup[];
  rateLimit: HorizonRateLimitInfo | null;
}

export interface HorizonNetworkStatus {
  horizonUrl: string;
  networkPassphrase: string;
  horizonVersion: string;
  coreVersion: string;
  protocolVersion: number;
  historyLatestLedger: number;
  historyElderLedger: number;
  latestLedger: {
    sequence: number;
    hash: string;
    closedAt: string;
    successfulTransactions: number;
    failedTransactions: number;
    operationCount: number;
    totalCoins: string;
    feePool: string;
    baseFeeStroops: number;
    baseReservePi: number;
  } | null;
  feeStats: {
    ledgerCapacityUsage: string;
    minFeeStroops: number;
    modeFeeStroops: number;
    p90FeeStroops: number;
  };
  rateLimit: HorizonRateLimitInfo | null;
}

export interface StreamStatusEvent {
  type: "connecting" | "connected" | "reconnecting" | "stopped";
  url?: string;
  cursor: string;
  error?: string;
  delayMs?: number;
  matchedCount?: number;
}

export interface PiHorizonClientOptions {
  horizonUrl?: string;
  fetchImpl?: FetchLike;
  sleepImpl?: SleepFn;
  maxRetries?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  timeoutMs?: number;
}

const defaultSleep: SleepFn = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

export function resolveMainnetHorizonUrl(overrideUrl?: string | null): string {
  const raw =
    overrideUrl?.trim() ||
    process.env.MAINNET_SOROBAN_RPC_URL?.trim() ||
    DEFAULT_MAINNET_HORIZON_URL;
  return raw.replace(/\/+$/, "");
}

export function isValidPiPublicKey(address: unknown): address is string {
  return resolveBaseAccountAddress(address) !== null;
}

/**
 * Computes Stellar/Pi Mainnet minimum account reserve and spendable/available PI.
 *
 * Formula: `(2 + subentry_count + num_sponsoring - num_sponsored) * base_reserve`
 * Defaults to Pi Mainnet's live `0.49` PI base reserve.
 */
export function calculateAvailableBalance(
  input: ReserveMathInput
): ReserveMathResult {
  const baseReservePi =
    typeof input.baseReservePi === "number" &&
    Number.isFinite(input.baseReservePi) &&
    input.baseReservePi >= 0
      ? input.baseReservePi
      : LIVE_MAINNET_BASE_RESERVE_PI;

  const nativeBalancePi = Number.isFinite(input.nativeBalancePi)
    ? input.nativeBalancePi
    : 0;
  const sellingLiabilitiesPi =
    typeof input.sellingLiabilitiesPi === "number" &&
    Number.isFinite(input.sellingLiabilitiesPi) &&
    input.sellingLiabilitiesPi > 0
      ? input.sellingLiabilitiesPi
      : 0;

  const reserveUnits = Math.max(
    0,
    2 +
      (input.subentryCount ?? 0) +
      (input.numSponsoring ?? 0) -
      (input.numSponsored ?? 0)
  );
  const minimumReservePi = Number((reserveUnits * baseReservePi).toFixed(7));
  const spendablePi = Number(
    Math.max(0, nativeBalancePi - minimumReservePi - sellingLiabilitiesPi).toFixed(7)
  );

  return {
    nativeBalancePi,
    baseReservePi,
    reserveUnits,
    minimumReservePi,
    sellingLiabilitiesPi,
    availableBalancePi: spendablePi,
    spendablePi,
  };
}

/**
 * Recursively decodes Stellar/Pi Claimable Balance claimant predicates
 * (`unconditional`, `abs_before`, `abs_before_epoch`, `rel_before`, `not`, `and`, `or`)
 * into concrete UTC unlock/expiry timestamps and current lock status.
 */
export function parseClaimantPredicate(
  predicate: ClaimableBalancePredicate | null | undefined,
  createdAtIso: string | null = null,
  nowMs: number = Date.now()
): ParsedClaimantPredicate {
  const createdMs = createdAtIso ? Date.parse(createdAtIso) : null;

  function evaluate(
    node: ClaimableBalancePredicate | null | undefined,
    negated = false
  ): { unlockAtMs: number | null; expiresAtMs: number | null } {
    if (!node || node.unconditional === true) {
      return negated
        ? { unlockAtMs: Infinity, expiresAtMs: -Infinity }
        : { unlockAtMs: null, expiresAtMs: null };
    }

    if (node.not) {
      return evaluate(node.not, !negated);
    }

    if (node.abs_before !== undefined || node.abs_before_epoch !== undefined) {
      const tsMs =
        node.abs_before_epoch !== undefined
          ? Number(node.abs_before_epoch) * 1000
          : Date.parse(String(node.abs_before));
      if (Number.isNaN(tsMs)) {
        return { unlockAtMs: null, expiresAtMs: null };
      }
      // `not(abs_before T)` => valid at/after T (time lock)
      // `abs_before T`      => valid before T (expiration)
      return negated
        ? { unlockAtMs: tsMs, expiresAtMs: null }
        : { unlockAtMs: null, expiresAtMs: tsMs };
    }

    if (node.rel_before !== undefined) {
      const relSeconds = Number(node.rel_before);
      if (
        Number.isNaN(relSeconds) ||
        createdMs === null ||
        Number.isNaN(createdMs)
      ) {
        return { unlockAtMs: null, expiresAtMs: null };
      }
      const tsMs = createdMs + relSeconds * 1000;
      return negated
        ? { unlockAtMs: tsMs, expiresAtMs: null }
        : { unlockAtMs: null, expiresAtMs: tsMs };
    }

    if (Array.isArray(node.and) && node.and.length > 0) {
      const parts = node.and.map((child) => evaluate(child, negated));
      const unlocks = parts
        .map((p) => p.unlockAtMs)
        .filter((v): v is number => v !== null);
      const expiries = parts
        .map((p) => p.expiresAtMs)
        .filter((v): v is number => v !== null);

      if (!negated) {
        // AND: must satisfy latest unlock and earliest expiry
        return {
          unlockAtMs: unlocks.length ? Math.max(...unlocks) : null,
          expiresAtMs: expiries.length ? Math.min(...expiries) : null,
        };
      }
      // De Morgan: NOT(A AND B) = (NOT A) OR (NOT B)
      const hasImmediate = parts.some((p) => p.unlockAtMs === null);
      return {
        unlockAtMs: hasImmediate
          ? null
          : unlocks.length
          ? Math.min(...unlocks)
          : null,
        expiresAtMs: expiries.length ? Math.max(...expiries) : null,
      };
    }

    if (Array.isArray(node.or) && node.or.length > 0) {
      const parts = node.or.map((child) => evaluate(child, negated));
      const unlocks = parts
        .map((p) => p.unlockAtMs)
        .filter((v): v is number => v !== null);
      const expiries = parts
        .map((p) => p.expiresAtMs)
        .filter((v): v is number => v !== null);

      if (!negated) {
        // OR: claimable as soon as earliest branch unlocks
        const hasImmediate = parts.some((p) => p.unlockAtMs === null);
        return {
          unlockAtMs: hasImmediate
            ? null
            : unlocks.length
            ? Math.min(...unlocks)
            : null,
          expiresAtMs: expiries.length ? Math.max(...expiries) : null,
        };
      }
      // De Morgan: NOT(A OR B) = (NOT A) AND (NOT B)
      return {
        unlockAtMs: unlocks.length ? Math.max(...unlocks) : null,
        expiresAtMs: expiries.length ? Math.min(...expiries) : null,
      };
    }

    return { unlockAtMs: null, expiresAtMs: null };
  }

  const { unlockAtMs, expiresAtMs } = evaluate(predicate, false);
  let status: LockupStatus = "CLAIMABLE_NOW";
  if (expiresAtMs !== null && nowMs >= expiresAtMs) {
    status = "EXPIRED";
  } else if (unlockAtMs !== null && nowMs < unlockAtMs) {
    status = "LOCKED";
  }

  const remainingMs =
    status === "LOCKED" && unlockAtMs !== null && Number.isFinite(unlockAtMs)
      ? Math.max(0, unlockAtMs - nowMs)
      : 0;

  return {
    status,
    unlockAt:
      unlockAtMs !== null && Number.isFinite(unlockAtMs)
        ? new Date(unlockAtMs).toISOString()
        : null,
    expiresAt:
      expiresAtMs !== null && Number.isFinite(expiresAtMs)
        ? new Date(expiresAtMs).toISOString()
        : null,
    remainingMs,
    remainingDays: Number((remainingMs / (1000 * 60 * 60 * 24)).toFixed(2)),
  };
}

export function formatHorizonAsset(
  balanceOrRecord:
    | string
    | {
        asset?: string;
        asset_type?: string;
        asset_code?: string;
        asset_issuer?: string;
      }
): string {
  if (typeof balanceOrRecord === "string") {
    return balanceOrRecord === "native" ? "PI" : balanceOrRecord;
  }
  if (
    balanceOrRecord.asset_type === "native" ||
    balanceOrRecord.asset === "native"
  ) {
    return "PI";
  }
  if (balanceOrRecord.asset_code) {
    const issuerShort = balanceOrRecord.asset_issuer
      ? `${balanceOrRecord.asset_issuer.slice(0, 6)}...`
      : "unknown";
    return `${balanceOrRecord.asset_code} (${issuerShort})`;
  }
  return balanceOrRecord.asset_type || "UNKNOWN";
}

/**
 * Incremental Server-Sent Events (SSE) frame parser for Horizon push streams.
 */
export function createSseParser(onEvent: (frame: SseFrame) => void) {
  let buffer = "";
  let currentEvent: { id: string | null; event: string; dataLines: string[] } = {
    id: null,
    event: "message",
    dataLines: [],
  };

  function flushEvent() {
    if (currentEvent.dataLines.length === 0) {
      currentEvent = { id: null, event: "message", dataLines: [] };
      return;
    }
    const frame: SseFrame = {
      id: currentEvent.id,
      event: currentEvent.event,
      data: currentEvent.dataLines.join("\n"),
    };
    currentEvent = { id: null, event: "message", dataLines: [] };
    onEvent(frame);
  }

  return function pushChunk(chunkText: string) {
    buffer += chunkText.replace(/\r\n/g, "\n");
    let newlineIdx: number;
    while ((newlineIdx = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, newlineIdx);
      buffer = buffer.slice(newlineIdx + 1);

      if (line === "") {
        flushEvent();
        continue;
      }
      if (line.startsWith(":")) {
        continue;
      }
      const colonIdx = line.indexOf(":");
      const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
      let value = colonIdx === -1 ? "" : line.slice(colonIdx + 1);
      if (value.startsWith(" ")) value = value.slice(1);

      if (field === "id") currentEvent.id = value;
      else if (field === "event") currentEvent.event = value;
      else if (field === "data") currentEvent.dataLines.push(value);
    }
  };
}

const PAYMENT_OP_TYPES = new Set([
  "create_account",
  "payment",
  "path_payment_strict_receive",
  "path_payment_strict_send",
  "account_merge",
]);

export function normalizePaymentRecord(
  op: Record<string, any>
): NormalizedPiPayment {
  const isCreateAccount = op.type === "create_account";
  return {
    kind: "payment",
    id: String(op.id ?? ""),
    pagingToken: String(op.paging_token ?? op.id ?? ""),
    txHash: String(op.transaction_hash ?? ""),
    createdAt: String(op.created_at ?? ""),
    type: String(op.type ?? "payment"),
    from: String(
      isCreateAccount
        ? op.funder ?? op.source_account ?? ""
        : op.from ?? op.source_account ?? ""
    ),
    to: String(
      isCreateAccount ? op.account ?? "" : op.to ?? op.into ?? ""
    ),
    asset: isCreateAccount ? "PI" : formatHorizonAsset(op),
    amount: Number(isCreateAccount ? op.starting_balance ?? 0 : op.amount ?? 0),
    successful: op.transaction_successful !== false,
  };
}

export function normalizeClaimableBalanceRecord(
  record: Record<string, any>,
  targetClaimant?: string | null,
  nowMs: number = Date.now()
): NormalizedPiLockup {
  const claimants: Array<{
    destination?: string;
    predicate?: ClaimableBalancePredicate;
  }> = Array.isArray(record.claimants) ? record.claimants : [];

  const chosen =
    (targetClaimant
      ? claimants.find((c) => c.destination === targetClaimant)
      : null) ||
    claimants[0] ||
    null;

  const createdAt =
    typeof record.last_modified_time === "string"
      ? record.last_modified_time
      : typeof record.created_at === "string"
      ? record.created_at
      : null;

  const parsed = parseClaimantPredicate(chosen?.predicate, createdAt, nowMs);

  return {
    kind: "lockup",
    id: String(record.id ?? record.balance_id ?? ""),
    pagingToken:
      typeof record.paging_token === "string" ? record.paging_token : null,
    txHash:
      typeof record.transaction_hash === "string"
        ? record.transaction_hash
        : null,
    asset: formatHorizonAsset(record.asset ?? record),
    amount: Number(record.amount ?? 0),
    sponsor:
      typeof record.sponsor === "string"
        ? record.sponsor
        : typeof record.source_account === "string"
        ? record.source_account
        : null,
    claimant:
      typeof chosen?.destination === "string" ? chosen.destination : null,
    lastModifiedLedger:
      typeof record.last_modified_ledger === "number"
        ? record.last_modified_ledger
        : null,
    createdAt,
    status: parsed.status,
    unlockAt: parsed.unlockAt,
    expiresAt: parsed.expiresAt,
    remainingDays: parsed.remainingDays,
    rawPredicate: chosen?.predicate ?? null,
  };
}

/**
 * Normalizes a Horizon `/operations` record into either a payment or a
 * claimable-balance lockup event; returns `null` for unrelated operation types.
 */
export function normalizeHorizonOperation(
  op: Record<string, any>,
  nowMs: number = Date.now()
): NormalizedIndexedEvent | null {
  if (!op || typeof op !== "object" || typeof op.type !== "string") {
    return null;
  }
  if (PAYMENT_OP_TYPES.has(op.type)) {
    return normalizePaymentRecord(op);
  }
  if (op.type === "create_claimable_balance") {
    return normalizeClaimableBalanceRecord(op, null, nowMs);
  }
  return null;
}

export function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;

  const numericSeconds = Number(trimmed);
  if (Number.isFinite(numericSeconds) && numericSeconds > 0) {
    return Math.round(numericSeconds * 1000);
  }

  const parsedDateMs = Date.parse(trimmed);
  if (!Number.isNaN(parsedDateMs)) {
    const delta = parsedDateMs - Date.now();
    return delta > 0 ? delta : null;
  }

  return null;
}

export class PiMainnetHorizonClient {
  public readonly horizonUrl: string;
  public lastRateLimit: HorizonRateLimitInfo | null = null;

  private readonly fetchImpl: FetchLike;
  private readonly sleepImpl: SleepFn;
  private readonly maxRetries: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly timeoutMs: number;

  constructor(options: PiHorizonClientOptions = {}) {
    this.horizonUrl = resolveMainnetHorizonUrl(options.horizonUrl);
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.sleepImpl = options.sleepImpl ?? defaultSleep;
    this.maxRetries = options.maxRetries ?? 4;
    this.baseBackoffMs = options.baseBackoffMs ?? 500;
    this.maxBackoffMs = options.maxBackoffMs ?? 16_000;
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  private captureRateLimit(headers: Headers): void {
    const limit = headers.get("x-ratelimit-limit");
    const remaining = headers.get("x-ratelimit-remaining");
    const reset = headers.get("x-ratelimit-reset");
    if (limit !== null || remaining !== null || reset !== null) {
      this.lastRateLimit = {
        limit: limit !== null && !Number.isNaN(Number(limit)) ? Number(limit) : null,
        remaining:
          remaining !== null && !Number.isNaN(Number(remaining))
            ? Number(remaining)
            : null,
        resetSeconds:
          reset !== null && !Number.isNaN(Number(reset)) ? Number(reset) : null,
      };
    }
  }

  private computeBackoffMs(attempt: number, retryAfterHeader: string | null): number {
    const retryAfterMs = parseRetryAfterMs(retryAfterHeader);
    if (retryAfterMs !== null) {
      return Math.min(this.maxBackoffMs, retryAfterMs);
    }
    return Math.min(this.maxBackoffMs, this.baseBackoffMs * 2 ** attempt);
  }

  /**
   * Executes a read-only GET request against Pi Mainnet Horizon with
   * `X-Ratelimit-*` header capture and HTTP 429 exponential backoff.
   */
  async getJson<T = any>(
    path: string,
    options: {
      searchParams?: Record<string, string | number | boolean | null | undefined>;
      signal?: AbortSignal | null;
    } = {}
  ): Promise<T> {
    const url = new URL(
      `${this.horizonUrl}${path.startsWith("/") ? path : `/${path}`}`
    );
    if (options.searchParams) {
      for (const [key, val] of Object.entries(options.searchParams)) {
        if (val !== undefined && val !== null && val !== "") {
          url.searchParams.set(key, String(val));
        }
      }
    }

    let attempt = 0;
    while (true) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      const mergedSignal = options.signal
        ? AbortSignal.any([options.signal, controller.signal])
        : controller.signal;

      try {
        const res = await this.fetchImpl(url, {
          method: "GET",
          headers: { Accept: "application/json" },
          signal: mergedSignal,
        });

        this.captureRateLimit(res.headers);

        if (res.status === 429 && attempt < this.maxRetries) {
          attempt += 1;
          const delayMs = this.computeBackoffMs(
            attempt,
            res.headers.get("retry-after")
          );
          await this.sleepImpl(delayMs);
          continue;
        }

        if (!res.ok) {
          const bodyText = await res.text().catch(() => "");
          let detail = bodyText;
          try {
            const parsed = JSON.parse(bodyText);
            detail = parsed.detail || parsed.title || bodyText;
          } catch {
            // keep raw bodyText
          }
          const err = new Error(
            `Horizon HTTP ${res.status} on ${path}: ${detail}`
          ) as Error & { status?: number };
          err.status = res.status;
          throw err;
        }

        return (await res.json()) as T;
      } finally {
        clearTimeout(timer);
      }
    }
  }

  async getNetworkStatus(): Promise<HorizonNetworkStatus> {
    const [root, ledgersRes, feeStats] = await Promise.all([
      this.getJson<Record<string, any>>("/"),
      this.getJson<Record<string, any>>("/ledgers", {
        searchParams: { order: "desc", limit: 1 },
      }),
      this.getJson<Record<string, any>>("/fee_stats"),
    ]);

    const latestLedger = ledgersRes?._embedded?.records?.[0] ?? null;
    return {
      horizonUrl: this.horizonUrl,
      networkPassphrase: String(root.network_passphrase ?? ""),
      horizonVersion: String(root.horizon_version ?? ""),
      coreVersion: String(root.core_version ?? ""),
      protocolVersion: Number(root.current_protocol_version ?? 0),
      historyLatestLedger: Number(root.history_latest_ledger ?? 0),
      historyElderLedger: Number(root.history_elder_ledger ?? 0),
      latestLedger: latestLedger
        ? {
            sequence: Number(latestLedger.sequence),
            hash: String(latestLedger.hash),
            closedAt: String(latestLedger.closed_at),
            successfulTransactions: Number(
              latestLedger.successful_transaction_count ?? 0
            ),
            failedTransactions: Number(
              latestLedger.failed_transaction_count ?? 0
            ),
            operationCount: Number(latestLedger.operation_count ?? 0),
            totalCoins: String(latestLedger.total_coins ?? "0"),
            feePool: String(latestLedger.fee_pool ?? "0"),
            baseFeeStroops: Number(latestLedger.base_fee_in_stroops ?? 0),
            baseReservePi:
              Number(latestLedger.base_reserve_in_stroops ?? 4_900_000) /
              STROOPS_PER_PI,
          }
        : null,
      feeStats: {
        ledgerCapacityUsage: String(feeStats.ledger_capacity_usage ?? "0"),
        minFeeStroops: Number(feeStats.fee_charged?.min ?? 0),
        modeFeeStroops: Number(feeStats.fee_charged?.mode ?? 0),
        p90FeeStroops: Number(feeStats.fee_charged?.p90 ?? 0),
      },
      rateLimit: this.lastRateLimit,
    };
  }

  async getAccountSummary(
    accountId: string,
    options: { baseReservePi?: number } = {}
  ): Promise<AccountSummary> {
    const baseAccount = resolveBaseAccountAddress(accountId);
    if (!baseAccount) {
      throw new Error(
        `Invalid Pi Mainnet public key: "${accountId}" (expected valid G... or M... StrKey)`
      );
    }

    const account = await this.getJson<Record<string, any>>(
      `/accounts/${baseAccount}`
    );
    const balances: Array<Record<string, any>> = Array.isArray(account.balances)
      ? account.balances
      : [];
    const nativeEntry = balances.find((b) => b.asset_type === "native");
    const reserve = calculateAvailableBalance({
      nativeBalancePi: nativeEntry ? Number(nativeEntry.balance) : 0,
      subentryCount: Number(account.subentry_count ?? 0),
      numSponsoring: Number(account.num_sponsoring ?? 0),
      numSponsored: Number(account.num_sponsored ?? 0),
      sellingLiabilitiesPi: nativeEntry
        ? Number(nativeEntry.selling_liabilities ?? 0)
        : 0,
      baseReservePi: options.baseReservePi ?? LIVE_MAINNET_BASE_RESERVE_PI,
    });

    return {
      accountId: String(account.account_id),
      sequence: String(account.sequence),
      nativeBalancePi: reserve.nativeBalancePi,
      minimumReservePi: reserve.minimumReservePi,
      availableBalancePi: reserve.availableBalancePi,
      spendablePi: reserve.spendablePi,
      subentryCount: Number(account.subentry_count ?? 0),
      numSponsoring: Number(account.num_sponsoring ?? 0),
      numSponsored: Number(account.num_sponsored ?? 0),
      homeDomain: account.home_domain || null,
      lastModifiedLedger: Number(account.last_modified_ledger ?? 0),
      lastModifiedTime: account.last_modified_time || null,
      flags: account.flags || {},
      thresholds: account.thresholds || {},
      signers: (account.signers || []).map((s: Record<string, any>) => ({
        key: String(s.key),
        weight: Number(s.weight ?? 0),
        type: String(s.type ?? ""),
      })),
      assets: balances.map((b) => ({
        asset: formatHorizonAsset(b),
        balance: Number(b.balance ?? 0),
        limit: b.limit ? Number(b.limit) : null,
      })),
      dataKeys: Object.keys(account.data || {}),
      rateLimit: this.lastRateLimit,
    };
  }

  async getLockups(
    accountId: string,
    options: { limit?: number; nowMs?: number } = {}
  ): Promise<LockupsSummary> {
    const baseAccount = resolveBaseAccountAddress(accountId);
    if (!baseAccount) {
      throw new Error(`Invalid Pi Mainnet public key: "${accountId}"`);
    }

    const res = await this.getJson<Record<string, any>>("/claimable_balances", {
      searchParams: {
        claimant: baseAccount,
        limit: options.limit ?? 100,
        order: "desc",
      },
    });

    const nowMs = options.nowMs ?? Date.now();
    const records: Array<Record<string, any>> = res?._embedded?.records ?? [];
    const items = records.map((cb) =>
      normalizeClaimableBalanceRecord(cb, baseAccount, nowMs)
    );

    items.sort((a, b) => {
      if (a.unlockAt && b.unlockAt) {
        return Date.parse(a.unlockAt) - Date.parse(b.unlockAt);
      }
      if (a.unlockAt) return -1;
      if (b.unlockAt) return 1;
      return 0;
    });

    const totalLockedPi = items
      .filter((i) => i.asset === "PI" && i.status === "LOCKED")
      .reduce((sum, i) => sum + i.amount, 0);
    const totalClaimableNowPi = items
      .filter((i) => i.asset === "PI" && i.status === "CLAIMABLE_NOW")
      .reduce((sum, i) => sum + i.amount, 0);

    return {
      accountId,
      count: items.length,
      totalLockedPi: Number(totalLockedPi.toFixed(7)),
      totalClaimableNowPi: Number(totalClaimableNowPi.toFixed(7)),
      nextUnlockAt: items.find((i) => i.status === "LOCKED")?.unlockAt ?? null,
      lockups: items,
      rateLimit: this.lastRateLimit,
    };
  }

  async getOperationsPage(options: {
    accountId?: string | null;
    cursor?: string | null;
    limit?: number;
    order?: "asc" | "desc";
    includeFailed?: boolean;
  } = {}): Promise<{
    records: Record<string, any>[];
    lastCursor: string | null;
    rateLimit: HorizonRateLimitInfo | null;
  }> {
    const baseAccount = options.accountId
      ? resolveBaseAccountAddress(options.accountId)
      : null;
    if (options.accountId && !baseAccount) {
      throw new Error(`Invalid Pi Mainnet public key: "${options.accountId}"`);
    }

    const path = baseAccount
      ? `/accounts/${baseAccount}/operations`
      : "/operations";
    const clampedLimit = Math.max(1, Math.min(200, options.limit ?? 50));

    const res = await this.getJson<Record<string, any>>(path, {
      searchParams: {
        cursor: options.cursor && options.cursor !== "now" ? options.cursor : undefined,
        limit: clampedLimit,
        order: options.order ?? "asc",
        include_failed: options.includeFailed ? "true" : "false",
      },
    });

    const records: Record<string, any>[] = res?._embedded?.records ?? [];
    const lastCursor =
      records.length > 0
        ? String(records[records.length - 1]?.paging_token ?? "") || null
        : null;

    return {
      records,
      lastCursor,
      rateLimit: this.lastRateLimit,
    };
  }

  async getClaimableBalancesPage(options: {
    claimant?: string | null;
    sponsor?: string | null;
    cursor?: string | null;
    limit?: number;
    order?: "asc" | "desc";
    nowMs?: number;
  } = {}): Promise<{
    lockups: NormalizedPiLockup[];
    lastCursor: string | null;
    rateLimit: HorizonRateLimitInfo | null;
  }> {
    const baseClaimant = options.claimant
      ? resolveBaseAccountAddress(options.claimant)
      : null;
    if (options.claimant && !baseClaimant) {
      throw new Error(`Invalid Pi Mainnet claimant key: "${options.claimant}"`);
    }
    const baseSponsor = options.sponsor
      ? resolveBaseAccountAddress(options.sponsor)
      : null;
    if (options.sponsor && !baseSponsor) {
      throw new Error(`Invalid Pi Mainnet sponsor key: "${options.sponsor}"`);
    }

    const clampedLimit = Math.max(1, Math.min(200, options.limit ?? 50));
    const res = await this.getJson<Record<string, any>>("/claimable_balances", {
      searchParams: {
        claimant: baseClaimant ?? undefined,
        sponsor: baseSponsor ?? undefined,
        cursor: options.cursor && options.cursor !== "now" ? options.cursor : undefined,
        limit: clampedLimit,
        order: options.order ?? "asc",
      },
    });

    const nowMs = options.nowMs ?? Date.now();
    const records: Record<string, any>[] = res?._embedded?.records ?? [];
    const lockups = records.map((cb) =>
      normalizeClaimableBalanceRecord(cb, baseClaimant, nowMs)
    );
    const lastCursor =
      records.length > 0
        ? String(records[records.length - 1]?.paging_token ?? "") || null
        : null;

    return {
      lockups,
      lastCursor,
      rateLimit: this.lastRateLimit,
    };
  }

  /**
   * Cursor-resumed SSE stream over Horizon `/operations` (captures both
   * payments and `create_claimable_balance` lockups) with 429 exponential backoff.
   */
  async streamOperations(options: {
    accountId?: string | null;
    cursor?: string;
    maxEvents?: number;
    onOperation: (rawOp: Record<string, any>, cursor: string) => void | Promise<void>;
    onStatus?: (event: StreamStatusEvent) => void;
    signal?: AbortSignal | null;
  }): Promise<{ matchedCount: number; cursor: string }> {
    const baseAccount = options.accountId
      ? resolveBaseAccountAddress(options.accountId)
      : null;
    if (options.accountId && !baseAccount) {
      throw new Error(`Invalid Pi Mainnet public key: "${options.accountId}"`);
    }

    const basePath = baseAccount
      ? `/accounts/${baseAccount}/operations`
      : "/operations";
    let currentCursor = options.cursor || "now";
    const maxEvents = options.maxEvents ?? Infinity;
    let matchedCount = 0;
    let reconnectAttempt = 0;
    const onStatus = options.onStatus ?? (() => {});

    while (!options.signal?.aborted && matchedCount < maxEvents) {
      const url = new URL(`${this.horizonUrl}${basePath}`);
      url.searchParams.set("cursor", currentCursor);
      url.searchParams.set("order", "asc");

      try {
        onStatus({
          type: "connecting",
          url: url.toString(),
          cursor: currentCursor,
        });

        const res = await this.fetchImpl(url, {
          method: "GET",
          headers: { Accept: "text/event-stream" },
          signal: options.signal ?? undefined,
        });

        this.captureRateLimit(res.headers);

        if (res.status === 429) {
          reconnectAttempt += 1;
          const delayMs = this.computeBackoffMs(
            reconnectAttempt,
            res.headers.get("retry-after")
          );
          onStatus({
            type: "reconnecting",
            error: "SSE HTTP 429 Too Many Requests",
            delayMs,
            cursor: currentCursor,
          });
          await this.sleepImpl(delayMs);
          continue;
        }

        if (!res.ok || !res.body) {
          throw new Error(`SSE stream HTTP ${res.status}`);
        }

        reconnectAttempt = 0;
        onStatus({ type: "connected", cursor: currentCursor });

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        const pendingCallbacks: Array<Promise<void>> = [];

        const parseChunk = createSseParser((sseEvent) => {
          if (sseEvent.id) {
            currentCursor = sseEvent.id;
          }
          if (
            !sseEvent.data ||
            sseEvent.data === '"hello"' ||
            sseEvent.data === '"byebye"'
          ) {
            return;
          }
          try {
            const raw = JSON.parse(sseEvent.data);
            if (!raw || typeof raw !== "object" || !raw.type) return;
            if (typeof raw.paging_token === "string" && raw.paging_token) {
              currentCursor = raw.paging_token;
            }
            if (matchedCount < maxEvents) {
              matchedCount += 1;
              const maybePromise = options.onOperation(raw, currentCursor);
              if (maybePromise) {
                pendingCallbacks.push(Promise.resolve(maybePromise));
              }
            }
          } catch {
            // ignore non-JSON keepalive frames
          }
        });

        while (!options.signal?.aborted && matchedCount < maxEvents) {
          const { done, value } = await reader.read();
          if (done) break;
          parseChunk(decoder.decode(value, { stream: true }));
          if (pendingCallbacks.length > 0) {
            await Promise.all(pendingCallbacks.splice(0));
          }
        }

        if (pendingCallbacks.length > 0) {
          await Promise.all(pendingCallbacks.splice(0));
        }

        if (matchedCount >= maxEvents) {
          await reader.cancel().catch(() => {});
          break;
        }
      } catch (err: any) {
        if (options.signal?.aborted || err?.name === "AbortError") {
          break;
        }
        reconnectAttempt += 1;
        const delayMs = this.computeBackoffMs(reconnectAttempt, null);
        onStatus({
          type: "reconnecting",
          error: err?.message || "SSE stream interrupted",
          delayMs,
          cursor: currentCursor,
        });
        await this.sleepImpl(delayMs);
      }
    }

    onStatus({ type: "stopped", matchedCount, cursor: currentCursor });
    return { matchedCount, cursor: currentCursor };
  }
}
