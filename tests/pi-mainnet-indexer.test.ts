import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  LIVE_MAINNET_BASE_RESERVE_PI,
  PiMainnetHorizonClient,
  calculateAvailableBalance,
  createSseParser,
  isValidPiPublicKey,
  normalizeHorizonOperation,
  parseClaimantPredicate,
} from "../lib/pi/horizonClient";
import {
  createEmptyCheckpoint,
  loadCheckpoint,
  parseCliArgs,
  recordEventIfNew,
  runBatchOnce,
  runStreamIndexer,
  saveCheckpointAtomic,
} from "../scripts/pi-mainnet-indexer";

const SAMPLE_KEY = "GD6WU64OEP5C4LRBH6NK3MHYIA2ADN6K6II6EXPNVUR3ERBXT4AN4ACD";
const SAMPLE_DEST = "GCPWCW22222222222222222222222222222222222222222222B6WSVQ";

// ============================================================================
// 1. Reserve Math (0.49 PI live Mainnet base reserve)
// ============================================================================

test("calculateAvailableBalance applies 0.49 PI live Mainnet base reserve formula", () => {
  // Fresh account: 2 base units * 0.49 = 0.98 PI
  const fresh = calculateAvailableBalance({ nativeBalancePi: 10 });
  assert.equal(fresh.baseReservePi, LIVE_MAINNET_BASE_RESERVE_PI);
  assert.equal(fresh.reserveUnits, 2);
  assert.equal(fresh.minimumReservePi, 0.98);
  assert.equal(fresh.availableBalancePi, 9.02);
  assert.equal(fresh.spendablePi, 9.02);

  // Account with subentries, sponsorship offsets, and selling liabilities
  // Units = 2 + 4 + 1 - 2 = 5 -> 5 * 0.49 = 2.45 PI; spendable = 100 - 2.45 - 12.55 = 85.0
  const complex = calculateAvailableBalance({
    nativeBalancePi: 100,
    subentryCount: 4,
    numSponsoring: 1,
    numSponsored: 2,
    sellingLiabilitiesPi: 12.55,
  });
  assert.equal(complex.reserveUnits, 5);
  assert.equal(complex.minimumReservePi, 2.45);
  assert.equal(complex.availableBalancePi, 85);

  // Balance below minimum reserve clamps available/spendable to 0
  const underwater = calculateAvailableBalance({
    nativeBalancePi: 0.5,
    subentryCount: 2,
  });
  assert.equal(underwater.minimumReservePi, 1.96);
  assert.equal(underwater.availableBalancePi, 0);
});

test("PiMainnetHorizonClient.getAccountSummary tracks rate-limit headers and reserve math", async () => {
  assert.equal(isValidPiPublicKey(SAMPLE_KEY), true);
  assert.equal(isValidPiPublicKey("INVALID"), false);

  const client = new PiMainnetHorizonClient({
    horizonUrl: "https://api.mainnet.minepi.com",
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          account_id: SAMPLE_KEY,
          sequence: "42001",
          subentry_count: 2,
          num_sponsoring: 0,
          num_sponsored: 0,
          last_modified_ledger: 30_337_490,
          flags: {},
          thresholds: { low_threshold: 0, med_threshold: 0, high_threshold: 0 },
          signers: [{ key: SAMPLE_KEY, weight: 1, type: "ed25519_public_key" }],
          balances: [
            {
              asset_type: "native",
              balance: "125.5000000",
              selling_liabilities: "0.5400000",
            },
          ],
          data: {},
        }),
        {
          status: 200,
          headers: {
            "x-ratelimit-limit": "101",
            "x-ratelimit-remaining": "99",
            "x-ratelimit-reset": "45",
          },
        }
      ),
  });

  const summary = await client.getAccountSummary(SAMPLE_KEY);
  assert.equal(summary.minimumReservePi, 1.96); // (2 + 2) * 0.49
  assert.equal(summary.availableBalancePi, 123); // 125.5 - 1.96 - 0.54
  assert.deepEqual(summary.rateLimit, {
    limit: 101,
    remaining: 99,
    resetSeconds: 45,
  });
});

// ============================================================================
// 2. Recursive Claimable-Balance Predicate Decoding
// ============================================================================

test("parseClaimantPredicate decodes unconditional, abs_before, rel_before, not, and, or", () => {
  const nowMs = Date.parse("2026-12-19T00:00:00Z");

  // Unconditional
  const uncond = parseClaimantPredicate({ unconditional: true }, null, nowMs);
  assert.equal(uncond.status, "CLAIMABLE_NOW");
  assert.equal(uncond.unlockAt, null);

  // Future abs_before lockup via `not`
  const futureAbs = parseClaimantPredicate(
    { not: { abs_before: "2027-12-19T00:00:00Z" } },
    "2024-12-19T00:00:00Z",
    nowMs
  );
  assert.equal(futureAbs.status, "LOCKED");
  assert.equal(futureAbs.unlockAt, "2027-12-19T00:00:00.000Z");
  assert.equal(futureAbs.remainingDays, 365);

  // Matured abs_before_epoch lockup -> CLAIMABLE_NOW
  const maturedEpoch = parseClaimantPredicate(
    { not: { abs_before_epoch: String(Date.parse("2026-06-01T00:00:00Z") / 1000) } },
    null,
    nowMs
  );
  assert.equal(maturedEpoch.status, "CLAIMABLE_NOW");
  assert.equal(maturedEpoch.remainingDays, 0);

  // Relative time lock via `not(rel_before)`
  const relLock = parseClaimantPredicate(
    { not: { rel_before: "86400" } }, // +24h from createdAt
    "2026-12-18T12:00:00Z",
    nowMs
  );
  assert.equal(relLock.status, "LOCKED");
  assert.equal(relLock.unlockAt, "2026-12-19T12:00:00.000Z");
  assert.equal(relLock.remainingDays, 0.5);

  // Direct abs_before in the past -> EXPIRED
  const expired = parseClaimantPredicate(
    { abs_before: "2026-12-01T00:00:00Z" },
    null,
    nowMs
  );
  assert.equal(expired.status, "EXPIRED");
  assert.equal(expired.expiresAt, "2026-12-01T00:00:00.000Z");

  // Compound AND: latest unlock + earliest expiry
  const compoundAnd = parseClaimantPredicate(
    {
      and: [
        { not: { abs_before: "2027-01-01T00:00:00Z" } },
        { not: { abs_before: "2027-06-01T00:00:00Z" } },
        { abs_before: "2028-01-01T00:00:00Z" },
      ],
    },
    null,
    nowMs
  );
  assert.equal(compoundAnd.status, "LOCKED");
  assert.equal(compoundAnd.unlockAt, "2027-06-01T00:00:00.000Z");
  assert.equal(compoundAnd.expiresAt, "2028-01-01T00:00:00.000Z");

  // Compound OR: earliest unlock wins
  const compoundOr = parseClaimantPredicate(
    {
      or: [
        { not: { abs_before: "2027-02-01T00:00:00Z" } },
        { not: { abs_before: "2027-09-01T00:00:00Z" } },
      ],
    },
    null,
    nowMs
  );
  assert.equal(compoundOr.status, "LOCKED");
  assert.equal(compoundOr.unlockAt, "2027-02-01T00:00:00.000Z");

  // De Morgan: NOT(OR(abs_before T1, abs_before T2)) = AND(not(abs_before T1), not(abs_before T2)) -> latest T
  const deMorganNotOr = parseClaimantPredicate(
    {
      not: {
        or: [
          { abs_before: "2027-03-01T00:00:00Z" },
          { abs_before: "2027-08-01T00:00:00Z" },
        ],
      },
    },
    null,
    nowMs
  );
  assert.equal(deMorganNotOr.status, "LOCKED");
  assert.equal(deMorganNotOr.unlockAt, "2027-08-01T00:00:00.000Z");
});

// ============================================================================
// 3. HTTP 429 Exponential Backoff & Retry-After
// ============================================================================

test("PiMainnetHorizonClient retries HTTP 429 honoring Retry-After and exponential backoff", async () => {
  const sleepCalls: number[] = [];
  let calls = 0;

  const client = new PiMainnetHorizonClient({
    horizonUrl: "https://api.mainnet.minepi.com",
    baseBackoffMs: 250,
    maxBackoffMs: 5_000,
    maxRetries: 3,
    sleepImpl: async (ms) => {
      sleepCalls.push(ms);
    },
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) {
        return new Response("rate limited", {
          status: 429,
          headers: {
            "retry-after": "2",
            "x-ratelimit-limit": "101",
            "x-ratelimit-remaining": "0",
          },
        });
      }
      if (calls === 2) {
        return new Response("rate limited again", {
          status: 429,
          headers: {
            "x-ratelimit-limit": "101",
            "x-ratelimit-remaining": "0",
          },
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: {
          "x-ratelimit-limit": "101",
          "x-ratelimit-remaining": "100",
        },
      });
    },
  });

  const data = await client.getJson<{ ok: boolean }>("/");
  assert.equal(data.ok, true);
  assert.equal(calls, 3);
  assert.deepEqual(sleepCalls, [2000, 1000]); // 1st: Retry-After 2s; 2nd: 250 * 2^2 = 1000ms
  assert.equal(client.lastRateLimit?.remaining, 100);
});

// ============================================================================
// 4. Cursor Checkpointing, Idempotent Deduplication, --once, --dry-run & --stream
// ============================================================================

test("checkpoint persistence and recordEventIfNew deduplicate by paging_token and txHash", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "pi-indexer-test-"));
  const cpPath = path.join(tmpDir, "checkpoint.json");

  try {
    const initial = await loadCheckpoint(cpPath, "https://api.mainnet.minepi.com");
    assert.equal(initial.cursor, "now");
    assert.equal(initial.processedCount, 0);

    const paymentEvent = normalizeHorizonOperation({
      id: "9001",
      paging_token: "9001",
      transaction_hash: "txhash_aaa",
      created_at: "2026-12-19T10:00:00Z",
      type: "payment",
      from: SAMPLE_KEY,
      to: SAMPLE_DEST,
      asset_type: "native",
      amount: "250.5",
      transaction_successful: true,
    });
    assert.ok(paymentEvent && paymentEvent.kind === "payment");

    // First insert accepted & advances cursor
    const first = recordEventIfNew(initial, paymentEvent, { minAmount: 100 });
    assert.equal(first.accepted, true);
    assert.equal(initial.cursor, "9001");
    assert.equal(initial.paymentCount, 1);

    // Duplicate paging_token rejected
    const dupToken = recordEventIfNew(initial, paymentEvent, { minAmount: 100 });
    assert.equal(dupToken.accepted, false);
    assert.equal(dupToken.reason, "duplicate_paging_token");

    // Duplicate txHash with different/missing paging_token rejected when deduped
    const sameTxNoToken = { ...paymentEvent, pagingToken: "" };
    const cpTx = createEmptyCheckpoint();
    assert.equal(recordEventIfNew(cpTx, sameTxNoToken).accepted, true);
    const dupTx = recordEventIfNew(cpTx, sameTxNoToken);
    assert.equal(dupTx.accepted, false);
    assert.equal(dupTx.reason, "duplicate_tx_hash");

    // Persist atomically and reload
    await saveCheckpointAtomic(cpPath, initial);
    const reloaded = await loadCheckpoint(cpPath);
    assert.equal(reloaded.cursor, "9001");
    assert.equal(reloaded.processedCount, 1);
    assert.deepEqual(reloaded.seenPagingTokens, ["9001"]);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("runBatchOnce normalizes payments + lockups, respects --dry-run, and deduplicates replays", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "pi-indexer-batch-"));
  const cpPath = path.join(tmpDir, "checkpoint.json");
  const outPath = path.join(tmpDir, "events.jsonl");

  const sampleOps = [
    {
      id: "1003",
      paging_token: "1003",
      transaction_hash: "tx_lockup_1",
      created_at: "2026-12-19T12:00:00Z",
      type: "create_claimable_balance",
      source_account: SAMPLE_KEY,
      asset: "native",
      amount: "500.0000000",
      claimants: [
        {
          destination: SAMPLE_DEST,
          predicate: { not: { abs_before: "2027-12-19T12:00:00Z" } },
        },
      ],
    },
    {
      id: "1002",
      paging_token: "1002",
      transaction_hash: "tx_pay_big",
      created_at: "2026-12-19T11:59:00Z",
      type: "payment",
      from: SAMPLE_KEY,
      to: SAMPLE_DEST,
      asset_type: "native",
      amount: "150.0000000",
      transaction_successful: true,
    },
    {
      id: "1001",
      paging_token: "1001",
      transaction_hash: "tx_pay_small",
      created_at: "2026-12-19T11:58:00Z",
      type: "payment",
      from: SAMPLE_KEY,
      to: SAMPLE_DEST,
      asset_type: "native",
      amount: "5.0000000",
      transaction_successful: true,
    },
  ];

  const client = new PiMainnetHorizonClient({
    horizonUrl: "https://api.mainnet.minepi.com",
    fetchImpl: async (url) => {
      const u = new URL(String(url));
      const order = u.searchParams.get("order");
      const records = order === "desc" ? sampleOps : [...sampleOps].reverse();
      return new Response(
        JSON.stringify({ _embedded: { records } }),
        { status: 200 }
      );
    },
  });

  try {
    // 1. Dry-run must not create checkpoint or output files
    const drySummary = await runBatchOnce(
      client,
      {
        limit: 10,
        minAmount: 50,
        dryRun: true,
        accountId: null,
        checkpointPath: cpPath,
        outputPath: outPath,
      },
      Date.parse("2026-12-19T12:05:00Z")
    );
    assert.equal(drySummary.acceptedCount, 2);
    assert.equal(drySummary.paymentCount, 1);
    assert.equal(drySummary.lockupCount, 1);
    assert.equal(drySummary.filteredCount, 1);
    assert.equal(drySummary.nextCursor, "1003");
    await assert.rejects(() => fs.access(cpPath));

    // 2. Real run persists checkpoint & JSONL
    const liveSummary = await runBatchOnce(
      client,
      {
        limit: 10,
        minAmount: 50,
        dryRun: false,
        accountId: null,
        checkpointPath: cpPath,
        outputPath: outPath,
      },
      Date.parse("2026-12-19T12:05:00Z")
    );
    assert.equal(liveSummary.acceptedCount, 2);
    assert.equal(liveSummary.nextCursor, "1003");

    const lines = (await fs.readFile(outPath, "utf8")).trim().split("\n");
    assert.equal(lines.length, 2);

    // 3. Re-running against overlapping operations is idempotent (0 duplicates accepted)
    const replaySummary = await runBatchOnce(
      client,
      {
        limit: 10,
        minAmount: 50,
        dryRun: false,
        accountId: null,
        checkpointPath: cpPath,
        outputPath: outPath,
      },
      Date.parse("2026-12-19T12:05:00Z")
    );
    assert.equal(replaySummary.acceptedCount, 0);
    assert.equal(replaySummary.duplicateCount, 3);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("runStreamIndexer resumes from persisted cursor and parses chunked SSE events", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "pi-indexer-stream-"));
  const cpPath = path.join(tmpDir, "checkpoint.json");
  const outPath = path.join(tmpDir, "events.jsonl");

  const parsedArgs = parseCliArgs([
    "--stream",
    "--limit",
    "1",
    "--min-amount",
    "10",
    "--dry-run",
  ]);
  assert.equal(parsedArgs.mode, "stream");
  assert.equal(parsedArgs.limit, 1);
  assert.equal(parsedArgs.minAmount, 10);
  assert.equal(parsedArgs.dryRun, true);

  // Verify SSE parser standalone
  const sseFrames: Array<{ id: string | null; data: string }> = [];
  const push = createSseParser((f) => sseFrames.push(f));
  push(": heartbeat\n\nid: 777\ndata: {\"ok\":");
  push("true}\n\n");
  assert.equal(sseFrames.length, 1);
  assert.equal(sseFrames[0].id, "777");

  const seenUrls: string[] = [];
  const encoder = new TextEncoder();

  const client = new PiMainnetHorizonClient({
    horizonUrl: "https://api.mainnet.minepi.com",
    fetchImpl: async (url) => {
      seenUrls.push(String(url));
      const payload = JSON.stringify({
        id: "2001",
        paging_token: "2001",
        transaction_hash: "tx_sse_1",
        created_at: "2026-12-19T13:00:00Z",
        type: "payment",
        from: SAMPLE_KEY,
        to: SAMPLE_DEST,
        asset_type: "native",
        amount: "75.25",
        transaction_successful: true,
      });

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode(`id: 2001\ndata: ${payload}\n\n`));
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      });
    },
  });

  try {
    // Seed initial cursor = "1999" to confirm resume
    const seed = createEmptyCheckpoint("https://api.mainnet.minepi.com", "1999");
    await saveCheckpointAtomic(cpPath, seed);

    const summary = await runStreamIndexer(client, {
      limit: 1,
      minAmount: 10,
      dryRun: false,
      accountId: null,
      checkpointPath: cpPath,
      outputPath: outPath,
    });

    assert.equal(seenUrls.length, 1);
    assert.ok(seenUrls[0].includes("cursor=1999"));
    assert.equal(summary.acceptedCount, 1);
    assert.equal(summary.nextCursor, "2001");

    const updated = await loadCheckpoint(cpPath);
    assert.equal(updated.cursor, "2001");
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
