// Location: scripts/verify-pi-mainnet-analytics.ts
// Deterministic offline Web3 Invariant Suite #17:
// Verifies Pi Network Mainnet On-Chain Data Analytics Engine (`lib/pi/mainnetAnalyticsEngine.ts`):
//   1. Exact 10^7 BigInt stroop round-trip up to 100,000,000,000.0000000 Pi (10^18 stroops)
//   2. Verified 10-account Genesis & Migration Distributor Registry structural & key validity
//   3. Zero-stroop-drift 65B Community Mining Pool reconciliation + 20/65 Core Team proportional unlock
//   4. Horizon operation classifier & claimable-balance lockup horizon decoder
//   5. Macro-liquidity, 0.49 Pi protocol reserve floor & Protocol v28 capacity congestion regimes

import assert from "node:assert/strict";
import { isValidPiPublicKey } from "../lib/pi/horizonClient";
import {
  PI_MAINNET_GENESIS_REGISTRY,
  PI_MAX_SUPPLY_STROOPS,
  WHITEPAPER_COMMUNITY_MINING_CAP_STROOPS,
  analyzeClaimableLockupSample,
  buildVerifiedSnapshotAnalyticsReport,
  classifyHorizonOperationsBatch,
  computePiMainnetSupplyAudit,
  formatStroopsToExactPi,
  parsePiDecimalToStroops,
  simulatePiMainnetMacroScenario,
} from "../lib/pi/mainnetAnalyticsEngine";

function run() {
  // 1. Exact 10^7 BigInt Stroop Precision up to 100B Pi (10^18 stroops)
  const maxStroops = parsePiDecimalToStroops("100000000000.0000000");
  assert.equal(maxStroops, PI_MAX_SUPPLY_STROOPS);
  assert.equal(formatStroopsToExactPi(maxStroops), "100000000000.0000000");

  const oddStroops = parsePiDecimalToStroops("48648899926.9570099");
  assert.equal(formatStroopsToExactPi(oddStroops), "48648899926.9570099");

  // 2. Canonical 10-Account Pi Mainnet Genesis & Migration Distributor Registry
  assert.equal(PI_MAINNET_GENESIS_REGISTRY.length, 10);
  const uniqueAddrs = new Set<string>();
  for (const spec of PI_MAINNET_GENESIS_REGISTRY) {
    assert.equal(
      isValidPiPublicKey(spec.address),
      true,
      `Invalid Stellar/Pi G-address in Genesis Registry: ${spec.address}`
    );
    uniqueAddrs.add(spec.address);
    assert.ok(parsePiDecimalToStroops(spec.verifiedSnapshotBalancePi) > 0n);
  }
  assert.equal(uniqueAddrs.size, 10, "Genesis & Distributor addresses must be unique");

  // 3. Forensic 65B Supply Audit & 0-Stroop-Drift Conservation
  const snapshotReport = buildVerifiedSnapshotAnalyticsReport(54);
  const audit = snapshotReport.supplyAudit;
  assert.equal(audit.communityMiningPool.exact65BConservationVerified, true);

  const coldStroops = parsePiDecimalToStroops(
    audit.communityMiningPool.coldUnallocatedExact
  );
  const stagingStroops = parsePiDecimalToStroops(
    audit.communityMiningPool.stagingDistributorsBufferExact
  );
  const migratedStroops = parsePiDecimalToStroops(
    audit.communityMiningPool.netPioneerMigratedExact
  );

  assert.equal(
    coldStroops + stagingStroops + migratedStroops,
    WHITEPAPER_COMMUNITY_MINING_CAP_STROOPS,
    "Cold 65B Vault + 4 Migration Buffers + Net Pioneer Migrated must equal exactly 65,000,000,000.0000000 Pi"
  );
  assert.ok(
    audit.communityMiningPool.netPioneerMigratedPi > 11_500_000_000 &&
      audit.communityMiningPool.netPioneerMigratedPi < 12_000_000_000,
    `Expected ~11.565B net Pioneer migrated Pi, got ${audit.communityMiningPool.netPioneerMigratedPi}`
  );
  assert.ok(
    audit.communityMiningPool.stagingDistributorsBufferPi > 4_700_000_000,
    "Expected ~4.786B Pi in the 4 official migration staging buffers"
  );

  // Whitepaper proportional Core Team unlock rule: CoreTeamUnlocked / 20B === Migrated / 65B
  assert.equal(
    audit.coreTeamAllocation.proportionalUnlockedPct,
    audit.communityMiningPool.migratedPctOf65B
  );
  assert.ok(
    Math.abs(
      audit.coreTeamAllocation.proportionalUnlockedByMigrationPi +
        audit.coreTeamAllocation.stillVestedByMigrationRulePi -
        20_000_000_000
    ) < 1,
    "Core Team unlocked + vested must sum to 20B Pi"
  );
  assert.ok(
    audit.feePool.impliedHistoricalBaseFeeOps > 1_500_000_000,
    "15.25M+ Pi fee pool implies >1.52B historical 0.01 Pi base-fee operations"
  );

  // 4. Operation Batch Classifier & Claimable Lockup Horizon Decoder
  const opsSummary = classifyHorizonOperationsBatch([
    { type: "create_claimable_balance", amount: "500.0000000" },
    { type: "payment", asset_type: "native", amount: "10.0000000" },
    { type: "payment", asset_type: "native", amount: "30.0000000" },
    { type: "create_account", starting_balance: "0.9800000" },
    { type: "claim_claimable_balance" },
    { type: "set_options" },
    { type: "change_trust" },
    { type: "invoke_host_function" },
  ]);
  assert.equal(opsSummary.sampleSize, 8);
  assert.equal(opsSummary.totalNativePaymentVolumePi, 40);
  assert.equal(opsSummary.totalLockupCreatedVolumePi, 500);
  assert.equal(opsSummary.medianPaymentPi, 20);
  assert.equal(opsSummary.categories.length, 7);

  const nowMs = Date.UTC(2026, 11, 29, 21, 0, 0);
  const DAY_SEC = 86_400;
  const nowSec = Math.floor(nowMs / 1000);
  const lockups = analyzeClaimableLockupSample(
    [
      {
        amount: "100.0",
        claimants: [{ predicate: { unconditional: true } }],
      },
      {
        amount: "250.0",
        claimants: [
          {
            predicate: {
              not: { abs_before_epoch: String(nowSec + 30 * DAY_SEC) },
            },
          },
        ],
      },
      {
        amount: "600.0",
        claimants: [
          {
            predicate: {
              not: { abs_before_epoch: String(nowSec + 180 * DAY_SEC) },
            },
          },
        ],
      },
      {
        amount: "1200.0",
        claimants: [
          {
            predicate: {
              not: { abs_before_epoch: String(nowSec + 800 * DAY_SEC) },
            },
          },
        ],
      },
    ],
    nowMs
  );
  assert.equal(lockups.sampleSize, 4);
  assert.equal(lockups.claimableNowCount, 1);
  assert.equal(lockups.lockedCount, 3);
  assert.equal(lockups.horizonBuckets.claimableNowPi, 100);
  assert.equal(lockups.horizonBuckets.within90DaysPi, 250);
  assert.equal(lockups.horizonBuckets.days90To365Pi, 600);
  assert.equal(lockups.horizonBuckets.years1To3Pi, 1200);

  // 5. Macro-Liquidity, 0.49 Pi Reserve Floor & Congestion Regimes
  const baselineMacro = simulatePiMainnetMacroScenario({
    migratedPioneersMillions: 15.8,
    avgMigratedBalancePerPioneerPi: 731.94,
    voluntaryLockupRatioPct: 54,
    avgSubentriesPerWallet: 0.4,
    dailyActiveCommerceSharePct: 3.5,
    opsPerActiveWalletPerDay: 1.8,
    ledgerCloseSec: 5.0,
    maxTxSetSize: 1_000,
  });
  // 15.8M * (2 + 0.4) * 0.49 = 18,580,800 Pi bound in non-spendable account reserves
  assert.equal(baselineMacro.protocolReserveBoundPi, 18_580_800);
  assert.equal(baselineMacro.congestionRegime, "FLAT_0_01_PI_BASE");
  assert.ok(baselineMacro.freelySpendableLiquidFloatPi > 5_000_000_000);

  const highScaleMacro = simulatePiMainnetMacroScenario({
    migratedPioneersMillions: 55,
    avgMigratedBalancePerPioneerPi: 1500, // Clamps cleanly at 65B community mining cap
    voluntaryLockupRatioPct: 40,
    avgSubentriesPerWallet: 2,
    dailyActiveCommerceSharePct: 30,
    opsPerActiveWalletPerDay: 2,
    ledgerCloseSec: 5.0,
    maxTxSetSize: 1_000,
  });
  assert.equal(highScaleMacro.projectedCommunityMigratedPi, 65_000_000_000);
  assert.equal(highScaleMacro.remaining65BMiningPoolPi, 0);
  assert.equal(highScaleMacro.congestionRegime, "SURGE_PRICING_RISK");

  // Re-verify custom lockup ratio preserves 65B conservation
  const customAudit = computePiMainnetSupplyAudit({
    communityMiningColdBalancePi: "48648899926.9570099",
    distributorBalancesPi: { d1: "4786494033.7874789" },
    foundationColdBalancePi: "9500000004.7229728",
    liquidityColdBalancePi: "4000000252.3741618",
    feePoolPi: "15253877.1609544",
    estimatedLockedShareOfMigratedPct: 70,
  });
  assert.equal(customAudit.communityMiningPool.exact65BConservationVerified, true);

  console.log(
    `[PASS] Pi Mainnet Data Analytics Suite #17 verified: 10 Genesis/Distributor vaults, ` +
      `0-stroop-drift 65B reconciliation (${(
        audit.communityMiningPool.netPioneerMigratedPi / 1e9
      ).toFixed(3)}B migrated, ${(
        audit.communityMiningPool.stagingDistributorsBufferPi / 1e9
      ).toFixed(3)}B staged), 0.49 Pi reserve math & Protocol v28 simulator.`
  );
}

run();
