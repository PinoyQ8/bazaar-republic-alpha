/**
 * Offline verification for Pi Mainnet/Testnet Horizon statistical metrics & lookup guards.
 * Run with: npx tsx scripts/verify-pi-horizon-stats.ts
 */
import assert from "node:assert/strict";
import {
  buildExplorerUrl,
  computeHorizonLedgerMetrics,
  lookupPiHorizonEntity,
} from "../lib/pi/horizonStats";

async function main() {
  console.log("=== PI HORIZON EXPLORER STATS VERIFICATION ===");

  // 1. Metric aggregation across 3 ledgers spaced 5s apart (10s window, 25 ok tx, 50 ops)
  const metrics = computeHorizonLedgerMetrics(
    [
      {
        sequence: 20_000_003,
        closed_at: "2026-12-23T21:00:10.000Z",
        successful_transaction_count: 10,
        failed_transaction_count: 1,
        operation_count: 20,
        total_coins: "100000000000.0000000",
        fee_pool: "123456.7890000",
        base_fee_in_stroops: 100_000,
        base_reserve_in_stroops: 5_000_000,
        max_tx_set_size: 1000,
      },
      {
        sequence: 20_000_002,
        closed_at: "2026-12-23T21:00:05.000Z",
        successful_transaction_count: 8,
        failed_transaction_count: 0,
        operation_count: 16,
      },
      {
        sequence: 20_000_001,
        closed_at: "2026-12-23T21:00:00.000Z",
        successful_transaction_count: 7,
        failed_transaction_count: 0,
        operation_count: 14,
      },
    ],
    {
      ledger_capacity_usage: "0.425",
      last_ledger_base_fee: "100000",
      fee_charged: { p50: "150000", p90: "250000" },
    }
  );

  assert.equal(metrics.latestLedgerSequence, 20_000_003);
  assert.equal(metrics.avgCloseTimeSec, 5);
  assert.equal(metrics.recentSuccessfulTx, 25);
  assert.equal(metrics.recentFailedTx, 1);
  assert.equal(metrics.recentOperations, 50);
  assert.equal(metrics.liveTps, 2.5);
  assert.equal(metrics.liveOpsPerSec, 5);
  assert.equal(metrics.capacityUsagePct, 42.5);
  assert.equal(metrics.baseFeePi, "0.01");
  assert.equal(metrics.medianFeePi, "0.015");
  assert.equal(metrics.baseReservePi, "0.5");
  console.log("  [PASS] 1. Ledger close time, TPS, ops/sec, capacity & fee metrics");

  // 2. Explorer deep-link builders
  assert.equal(
    buildExplorerUrl("mainnet", "transactions", "abc123"),
    "https://blockexplorer.minepi.com/mainnet/transactions/abc123"
  );
  assert.equal(
    buildExplorerUrl("testnet", "ledgers", 42),
    "https://blockexplorer.minepi.com/testnet/ledgers/42"
  );
  console.log("  [PASS] 2. Mainnet & Testnet blockexplorer.minepi.com URLs");

  // 3. Input validation before network call
  const emptyRes = await lookupPiHorizonEntity("mainnet", "   ");
  assert.equal(emptyRes.ok, false);
  if (!emptyRes.ok) {
    assert.equal(emptyRes.status, 400);
    assert.equal(emptyRes.code, "EMPTY_QUERY");
  }

  const badRes = await lookupPiHorizonEntity("mainnet", "not-a-valid-hash!");
  assert.equal(badRes.ok, false);
  if (!badRes.ok) {
    assert.equal(badRes.status, 400);
    assert.equal(badRes.code, "INVALID_LOOKUP_QUERY");
  }
  console.log("  [PASS] 3. Strict lookup format validation (400 on bad input)");

  console.log("\nALL 3 PI HORIZON EXPLORER STATS TESTS PASSED.");
}

main().catch((err) => {
  console.error("VERIFICATION FAILED:", err);
  process.exit(1);
});
