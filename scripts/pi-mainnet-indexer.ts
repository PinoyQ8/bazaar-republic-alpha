#!/usr/bin/env npx tsx
/**
 * Tier A Read-Only Pi Mainnet Horizon Batch / Stream Indexer
 *
 * Strictly read-only against Pi Mainnet Horizon:
 *   - Persists cursor (`paging_token`) + dedup ring under `.cache/pi-mainnet-indexer/`
 *   - Normalizes payments and claimable-balance lockups with idempotent deduplication
 *   - Never writes to PioneerNode, EscrowLock, or live checkout/settlement tables
 *
 * Usage:
 *   npx tsx scripts/pi-mainnet-indexer.ts --once [--limit 50] [--min-amount 0] [--dry-run]
 *   npx tsx scripts/pi-mainnet-indexer.ts --stream [--limit 20] [--min-amount 100] [--dry-run]
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  PiMainnetHorizonClient,
  normalizeHorizonOperation,
  resolveMainnetHorizonUrl,
  type NormalizedIndexedEvent,
} from "../lib/pi/horizonClient";

export const DEFAULT_CACHE_DIR = path.resolve(
  process.cwd(),
  ".cache",
  "pi-mainnet-indexer"
);
export const DEFAULT_CHECKPOINT_PATH = path.join(
  DEFAULT_CACHE_DIR,
  "checkpoint.json"
);
export const DEFAULT_OUTPUT_PATH = path.join(DEFAULT_CACHE_DIR, "events.jsonl");

const MAX_SEEN_ENTRIES = 5_000;

export interface IndexerCliOptions {
  mode: "once" | "stream";
  limit: number;
  minAmount: number;
  dryRun: boolean;
  accountId: string | null;
  checkpointPath: string;
  outputPath: string;
  horizonUrl: string;
  help: boolean;
}

export interface IndexerCheckpoint {
  version: 1;
  horizonUrl: string;
  cursor: string;
  processedCount: number;
  paymentCount: number;
  lockupCount: number;
  seenPagingTokens: string[];
  seenTxHashes: string[];
  updatedAt: string;
}

export interface DedupeResult {
  accepted: boolean;
  reason?: "duplicate_paging_token" | "duplicate_tx_hash" | "below_min_amount";
}

export interface IndexerRunSummary {
  mode: "once" | "stream";
  dryRun: boolean;
  fetchedCount: number;
  acceptedCount: number;
  duplicateCount: number;
  filteredCount: number;
  paymentCount: number;
  lockupCount: number;
  previousCursor: string;
  nextCursor: string;
  events: NormalizedIndexedEvent[];
}

export function parseCliArgs(argv: string[]): IndexerCliOptions {
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) continue;
    const eqIdx = token.indexOf("=");
    if (eqIdx !== -1) {
      flags[token.slice(2, eqIdx)] = token.slice(eqIdx + 1);
      continue;
    }
    const key = token.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) {
      flags[key] = true;
    } else {
      flags[key] = next;
      i += 1;
    }
  }

  const mode: "once" | "stream" = flags.stream ? "stream" : "once";
  const rawLimit =
    flags.limit !== undefined && flags.limit !== true
      ? Number(flags.limit)
      : mode === "once"
      ? 50
      : Infinity;
  const limit =
    mode === "once"
      ? Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.min(200, Math.floor(rawLimit))
        : 50
      : Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.floor(rawLimit)
      : Infinity;

  const rawMin =
    flags["min-amount"] !== undefined && flags["min-amount"] !== true
      ? Number(flags["min-amount"])
      : 0;
  const minAmount =
    Number.isFinite(rawMin) && rawMin > 0 ? rawMin : 0;

  return {
    mode,
    limit,
    minAmount,
    dryRun: Boolean(flags["dry-run"]),
    accountId:
      typeof flags.account === "string" && flags.account.trim()
        ? flags.account.trim()
        : null,
    checkpointPath:
      typeof flags.checkpoint === "string" && flags.checkpoint.trim()
        ? path.resolve(flags.checkpoint.trim())
        : DEFAULT_CHECKPOINT_PATH,
    outputPath:
      typeof flags.output === "string" && flags.output.trim()
        ? path.resolve(flags.output.trim())
        : DEFAULT_OUTPUT_PATH,
    horizonUrl: resolveMainnetHorizonUrl(
      typeof flags.horizon === "string" ? flags.horizon : null
    ),
    help: Boolean(flags.help),
  };
}

export function createEmptyCheckpoint(
  horizonUrl: string = resolveMainnetHorizonUrl(),
  initialCursor = "now"
): IndexerCheckpoint {
  return {
    version: 1,
    horizonUrl,
    cursor: initialCursor,
    processedCount: 0,
    paymentCount: 0,
    lockupCount: 0,
    seenPagingTokens: [],
    seenTxHashes: [],
    updatedAt: new Date().toISOString(),
  };
}

export async function loadCheckpoint(
  checkpointPath: string,
  horizonUrl: string = resolveMainnetHorizonUrl()
): Promise<IndexerCheckpoint> {
  try {
    const raw = await fs.readFile(checkpointPath, "utf8");
    const parsed = JSON.parse(raw) as Partial<IndexerCheckpoint>;
    return {
      version: 1,
      horizonUrl:
        typeof parsed.horizonUrl === "string" && parsed.horizonUrl.trim()
          ? parsed.horizonUrl.trim()
          : horizonUrl,
      cursor:
        typeof parsed.cursor === "string" && parsed.cursor.trim()
          ? parsed.cursor.trim()
          : "now",
      processedCount: Number(parsed.processedCount ?? 0) || 0,
      paymentCount: Number(parsed.paymentCount ?? 0) || 0,
      lockupCount: Number(parsed.lockupCount ?? 0) || 0,
      seenPagingTokens: Array.isArray(parsed.seenPagingTokens)
        ? parsed.seenPagingTokens.map(String).slice(-MAX_SEEN_ENTRIES)
        : [],
      seenTxHashes: Array.isArray(parsed.seenTxHashes)
        ? parsed.seenTxHashes.map(String).slice(-MAX_SEEN_ENTRIES)
        : [],
      updatedAt:
        typeof parsed.updatedAt === "string"
          ? parsed.updatedAt
          : new Date().toISOString(),
    };
  } catch (err: any) {
    if (err?.code === "ENOENT") {
      return createEmptyCheckpoint(horizonUrl, "now");
    }
    throw err;
  }
}

export async function saveCheckpointAtomic(
  checkpointPath: string,
  checkpoint: IndexerCheckpoint
): Promise<void> {
  const dir = path.dirname(checkpointPath);
  await fs.mkdir(dir, { recursive: true });
  const tmpPath = `${checkpointPath}.${process.pid}.${Date.now()}.tmp`;
  const payload = JSON.stringify(
    {
      ...checkpoint,
      seenPagingTokens: checkpoint.seenPagingTokens.slice(-MAX_SEEN_ENTRIES),
      seenTxHashes: checkpoint.seenTxHashes.slice(-MAX_SEEN_ENTRIES),
      updatedAt: new Date().toISOString(),
    },
    null,
    2
  );
  await fs.writeFile(tmpPath, `${payload}\n`, "utf8");
  await fs.rename(tmpPath, checkpointPath);
}

export async function appendEventsJsonl(
  outputPath: string,
  events: NormalizedIndexedEvent[]
): Promise<void> {
  if (events.length === 0) return;
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  const lines = events.map((ev) => JSON.stringify(ev)).join("\n") + "\n";
  await fs.appendFile(outputPath, lines, "utf8");
}

function pushBounded(list: string[], value: string, maxLen = MAX_SEEN_ENTRIES): void {
  list.push(value);
  if (list.length > maxLen) {
    list.splice(0, list.length - maxLen);
  }
}

/**
 * Idempotently evaluates a normalized event against the checkpoint's
 * `paging_token` and transaction-hash dedup sets, advancing the cursor.
 *
 * Note: Multi-op transactions can contain distinct operations sharing one
 * `txHash`, so when a `pagingToken` is present we deduplicate primarily on
 * `pagingToken` (and also track `txHash:id` / `txHash` for events without
 * distinct paging tokens).
 */
export function recordEventIfNew(
  checkpoint: IndexerCheckpoint,
  event: NormalizedIndexedEvent,
  options: {
    minAmount?: number;
    seenPagingSet?: Set<string>;
    seenTxSet?: Set<string>;
    dedupeByTxHashOnly?: boolean;
  } = {}
): DedupeResult {
  const seenPagingSet =
    options.seenPagingSet ?? new Set(checkpoint.seenPagingTokens);
  const seenTxSet = options.seenTxSet ?? new Set(checkpoint.seenTxHashes);

  const pagingToken = event.pagingToken?.trim() || "";
  const txHash = event.txHash?.trim() || "";
  const txKey = txHash
    ? options.dedupeByTxHashOnly || !pagingToken
      ? txHash
      : `${txHash}:${event.id || pagingToken}`
    : "";

  if (pagingToken && seenPagingSet.has(pagingToken)) {
    return { accepted: false, reason: "duplicate_paging_token" };
  }

  if (txHash && (seenTxSet.has(txHash) || (txKey && seenTxSet.has(txKey)))) {
    return { accepted: false, reason: "duplicate_tx_hash" };
  }

  // Advance cursor even if filtered below minAmount so we never re-scan old records
  if (pagingToken) {
    checkpoint.cursor = pagingToken;
    seenPagingSet.add(pagingToken);
    pushBounded(checkpoint.seenPagingTokens, pagingToken);
  }

  if (txKey) {
    seenTxSet.add(txKey);
    pushBounded(checkpoint.seenTxHashes, txKey);
  }

  const minAmount = options.minAmount ?? 0;
  if (event.amount < minAmount) {
    return { accepted: false, reason: "below_min_amount" };
  }

  checkpoint.processedCount += 1;
  if (event.kind === "payment") {
    checkpoint.paymentCount += 1;
  } else {
    checkpoint.lockupCount += 1;
  }

  return { accepted: true };
}

/**
 * Executes a single Tier A Horizon batch fetch (`--once`) from the persisted
 * cursor (or latest page if no cursor is stored yet).
 */
export async function runBatchOnce(
  client: PiMainnetHorizonClient,
  options: Pick<
    IndexerCliOptions,
    "limit" | "minAmount" | "dryRun" | "accountId" | "checkpointPath" | "outputPath"
  >,
  nowMs: number = Date.now()
): Promise<IndexerRunSummary> {
  const checkpoint = await loadCheckpoint(
    options.checkpointPath,
    client.horizonUrl
  );
  const previousCursor = checkpoint.cursor;
  const hasPersistedCursor = Boolean(previousCursor && previousCursor !== "now");

  // If starting cold without a cursor, fetch the newest page (`desc`) and process
  // chronologically so the cursor anchors cleanly at the latest paging_token.
  const page = await client.getOperationsPage({
    accountId: options.accountId,
    cursor: hasPersistedCursor ? previousCursor : undefined,
    limit: options.limit,
    order: hasPersistedCursor ? "asc" : "desc",
  });

  const rawRecords = hasPersistedCursor
    ? page.records
    : [...page.records].reverse();

  const seenPagingSet = new Set(checkpoint.seenPagingTokens);
  const seenTxSet = new Set(checkpoint.seenTxHashes);

  const acceptedEvents: NormalizedIndexedEvent[] = [];
  let duplicateCount = 0;
  let filteredCount = 0;
  let paymentCount = 0;
  let lockupCount = 0;

  for (const rawOp of rawRecords) {
    const rawToken =
      typeof rawOp?.paging_token === "string" ? rawOp.paging_token.trim() : "";
    const normalized = normalizeHorizonOperation(rawOp, nowMs);

    if (!normalized) {
      if (rawToken) checkpoint.cursor = rawToken;
      continue;
    }

    const res = recordEventIfNew(checkpoint, normalized, {
      minAmount: options.minAmount,
      seenPagingSet,
      seenTxSet,
    });

    if (res.accepted) {
      acceptedEvents.push(normalized);
      if (normalized.kind === "payment") paymentCount += 1;
      else lockupCount += 1;
    } else if (res.reason === "below_min_amount") {
      filteredCount += 1;
    } else {
      duplicateCount += 1;
    }
  }

  // If inspecting a specific account, also include current Claimable Balance lockups
  if (options.accountId) {
    const cbPage = await client.getClaimableBalancesPage({
      claimant: options.accountId,
      limit: Math.min(200, options.limit),
      order: "desc",
      nowMs,
    });
    for (const lockup of cbPage.lockups) {
      const res = recordEventIfNew(checkpoint, lockup, {
        minAmount: options.minAmount,
        seenPagingSet,
        seenTxSet,
      });
      if (res.accepted) {
        acceptedEvents.push(lockup);
        lockupCount += 1;
      } else if (res.reason === "below_min_amount") {
        filteredCount += 1;
      } else {
        duplicateCount += 1;
      }
    }
  }

  if (!options.dryRun) {
    await appendEventsJsonl(options.outputPath, acceptedEvents);
    await saveCheckpointAtomic(options.checkpointPath, checkpoint);
  }

  return {
    mode: "once",
    dryRun: options.dryRun,
    fetchedCount: rawRecords.length,
    acceptedCount: acceptedEvents.length,
    duplicateCount,
    filteredCount,
    paymentCount,
    lockupCount,
    previousCursor,
    nextCursor: checkpoint.cursor,
    events: acceptedEvents,
  };
}

/**
 * Executes cursor-resumed SSE streaming (`--stream`) against Pi Mainnet Horizon.
 */
export async function runStreamIndexer(
  client: PiMainnetHorizonClient,
  options: Pick<
    IndexerCliOptions,
    "limit" | "minAmount" | "dryRun" | "accountId" | "checkpointPath" | "outputPath"
  >,
  signal?: AbortSignal
): Promise<IndexerRunSummary> {
  const checkpoint = await loadCheckpoint(
    options.checkpointPath,
    client.horizonUrl
  );
  const previousCursor = checkpoint.cursor;
  const seenPagingSet = new Set(checkpoint.seenPagingTokens);
  const seenTxSet = new Set(checkpoint.seenTxHashes);

  const acceptedEvents: NormalizedIndexedEvent[] = [];
  let fetchedCount = 0;
  let duplicateCount = 0;
  let filteredCount = 0;
  let paymentCount = 0;
  let lockupCount = 0;

  const streamAbort = new AbortController();
  const mergedSignal = signal
    ? AbortSignal.any([signal, streamAbort.signal])
    : streamAbort.signal;

  await client.streamOperations({
    accountId: options.accountId,
    cursor: checkpoint.cursor || "now",
    signal: mergedSignal,
    onStatus: (st) => {
      if (st.type === "reconnecting") {
        console.warn(
          `[PI-INDEXER] Reconnecting in ${st.delayMs}ms from cursor=${st.cursor} (${st.error})`
        );
      }
    },
    onOperation: async (rawOp, cursor) => {
      fetchedCount += 1;
      const normalized = normalizeHorizonOperation(rawOp);

      if (!normalized) {
        if (cursor) {
          checkpoint.cursor = cursor;
          if (!options.dryRun) {
            await saveCheckpointAtomic(options.checkpointPath, checkpoint);
          }
        }
        return;
      }

      const res = recordEventIfNew(checkpoint, normalized, {
        minAmount: options.minAmount,
        seenPagingSet,
        seenTxSet,
      });

      if (res.accepted) {
        acceptedEvents.push(normalized);
        if (normalized.kind === "payment") paymentCount += 1;
        else lockupCount += 1;

        if (!options.dryRun) {
          await appendEventsJsonl(options.outputPath, [normalized]);
          await saveCheckpointAtomic(options.checkpointPath, checkpoint);
        }

        const label =
          normalized.kind === "payment"
            ? `${normalized.amount} ${normalized.asset} ${normalized.from.slice(0, 6)}.. -> ${normalized.to.slice(0, 6)}..`
            : `LOCKUP ${normalized.amount} ${normalized.asset} unlock=${normalized.unlockAt ?? "immediate"}`;
        console.log(
          `[PI-INDEXER${options.dryRun ? " DRY-RUN" : ""}] ${label} (cursor=${checkpoint.cursor})`
        );

        if (acceptedEvents.length >= options.limit) {
          streamAbort.abort();
        }
      } else if (res.reason === "below_min_amount") {
        filteredCount += 1;
        if (!options.dryRun) {
          await saveCheckpointAtomic(options.checkpointPath, checkpoint);
        }
      } else {
        duplicateCount += 1;
      }
    },
  });

  return {
    mode: "stream",
    dryRun: options.dryRun,
    fetchedCount,
    acceptedCount: acceptedEvents.length,
    duplicateCount,
    filteredCount,
    paymentCount,
    lockupCount,
    previousCursor,
    nextCursor: checkpoint.cursor,
    events: acceptedEvents,
  };
}

function printHelp(): void {
  console.log(`
Tier A Read-Only Pi Mainnet Horizon Indexer

Usage:
  npx tsx scripts/pi-mainnet-indexer.ts --once [options]
  npx tsx scripts/pi-mainnet-indexer.ts --stream [options]

Options:
  --once               Fetch a single batch page from persisted cursor and exit (default)
  --stream             Stream live Horizon SSE operations resuming from persisted cursor
  --limit <N>          Page size in --once mode (1..200) or max matched events in --stream mode
  --min-amount <PI>    Filter out events below this PI amount (default: 0)
  --dry-run            Normalize & deduplicate without writing checkpoints or output files
  --account <G...>     Optional Pi Mainnet public key to scope indexing
  --checkpoint <path>  Override checkpoint JSON path (default: .cache/pi-mainnet-indexer/checkpoint.json)
  --output <path>      Override JSONL output path (default: .cache/pi-mainnet-indexer/events.jsonl)
  --horizon <url>      Override Horizon base URL (default: MAINNET_SOROBAN_RPC_URL || https://api.mainnet.minepi.com)
`);
}

async function main(): Promise<void> {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  const client = new PiMainnetHorizonClient({ horizonUrl: opts.horizonUrl });
  const controller = new AbortController();
  const handleStop = () => {
    console.warn("\n[PI-INDEXER] Shutdown signal received, stopping cleanly...");
    controller.abort();
  };
  process.on("SIGINT", handleStop);
  process.on("SIGTERM", handleStop);

  const summary =
    opts.mode === "stream"
      ? await runStreamIndexer(client, opts, controller.signal)
      : await runBatchOnce(client, opts);

  console.log(
    JSON.stringify(
      {
        mode: summary.mode,
        dryRun: summary.dryRun,
        horizonUrl: client.horizonUrl,
        fetchedCount: summary.fetchedCount,
        acceptedCount: summary.acceptedCount,
        paymentCount: summary.paymentCount,
        lockupCount: summary.lockupCount,
        duplicateCount: summary.duplicateCount,
        filteredCount: summary.filteredCount,
        previousCursor: summary.previousCursor,
        nextCursor: summary.nextCursor,
        rateLimit: client.lastRateLimit,
      },
      null,
      2
    )
  );
}

const isEntryPoint =
  typeof process.argv[1] === "string" &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntryPoint) {
  main().catch((err) => {
    console.error("[PI-INDEXER ERROR]", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
