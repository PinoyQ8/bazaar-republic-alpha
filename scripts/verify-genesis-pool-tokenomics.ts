/**
 * Verification Suite — GENESIS_LP_1000_PI Pool Adapter & Mode-Aware Swap Quota Enforcement
 * Run with: npx tsx scripts/verify-genesis-pool-tokenomics.ts
 */

import assert from "node:assert/strict";
import {
  buildGenesisPoolConfig,
  buildInitialEpochLedger,
} from "../app/lib/db/liquidityPoolSeed";
import {
  BPS_DENOMINATOR,
  GENESIS_LP_POOL_CAP_PI_STROOPS,
  GENESIS_LP_POOL_ID,
  LIFETIME_MINT_CAP_PI_STROOPS,
  MAX_SUPPLY,
  PEG_MBZR_PER_PI,
  PioneerQuotaProfileInput,
  STROOPS_PER_PI,
  SUBUNITS_PER_MBZR,
  buildGenesisPoolNetworkInput,
  createDefaultTokenomicsConfig,
  evaluateGenesisPoolGuardrails,
  evaluateGenesisSwapQuota,
  evaluateUptimeShieldStatus,
  mbzrWholeToSubunits,
  piWholeToStroops,
  previewGenesisPoolOverrides,
  serializeSwapQuotaTelemetry,
  setParameterManualOverride,
} from "../app/lib/economics/dynamicTokenomicsEngine";

let passed = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  [PASS] ${name}`);
}

function buildActiveGenesisPool(overrides: Record<string, unknown> = {}) {
  const base = buildGenesisPoolConfig(new Date("2026-12-11T12:00:00.000Z"));
  return {
    ...base,
    totalStakedPiStroops: piWholeToStroops(500n).toString(), // 500 Pi staked (50% of 1,000 Pi cap)
    activeMbzrIssuedSubunits: mbzrWholeToSubunits(500_000n).toString(), // 500,000 mBZR (1:1,000 peg)
    polReservePiStroops: piWholeToStroops(25n).toString(), // 25 Pi POL surplus -> CR = 1.0500
    polReserveMbzrSubunits: mbzrWholeToSubunits(25_000n).toString(),
    ...overrides,
  };
}

function buildActiveEpoch(overrides: Record<string, unknown> = {}) {
  const base = buildInitialEpochLedger(4, new Date("2026-12-11T00:00:00.000Z"));
  return {
    ...base,
    // 1,500 mBZR swap fees at 30 bps => implies 500,000 mBZR = 500 Pi swap volume
    swapFeesCollectedMbzrSubunits: mbzrWholeToSubunits(1_500n).toString(),
    grossFeePoolMbzrSubunits: mbzrWholeToSubunits(2_000n).toString(),
    stakerPool70MbzrSubunits: mbzrWholeToSubunits(1_400n).toString(),
    polTreasury30MbzrSubunits: mbzrWholeToSubunits(600n).toString(),
    activeStakerCount: 18,
    ...overrides,
  };
}

function buildPioneer(
  overrides: Partial<PioneerQuotaProfileInput> = {}
): PioneerQuotaProfileInput {
  return {
    uid: "pioneer_testnet_001",
    tier: "CITIZEN",
    trustScore: 100,
    proposalsVoted: 4,
    eligibleProposals: 4,
    uptimePercentage: 96,
    epochUsedPiStroops: 0n,
    mintedPiTotal: 100,
    mbzrBalance: 25_000,
    ...overrides,
  };
}

async function main() {
  console.log("=== GENESIS_LP_1000_PI ADAPTER & SWAP QUOTA VERIFICATION ===\n");

  await runTest("1. GENESIS_LP_1000_PI pool cap (1,000 Pi), 1:1,000 peg, and EpochRewardLedger mapping", () => {
    const pool = buildActiveGenesisPool();
    const epoch = buildActiveEpoch();
    const pioneer = buildPioneer();

    const mapped = buildGenesisPoolNetworkInput({
      pool,
      activeEpoch: epoch,
      pioneer,
      anchorPreviousToPoolConfig: true,
    });

    assert.equal(mapped.poolGuardrails.poolId, GENESIS_LP_POOL_ID);
    assert.equal(mapped.poolGuardrails.pegRatioMbzrPerPi, PEG_MBZR_PER_PI);
    assert.equal(mapped.poolGuardrails.pegInvariantOk, true);
    assert.equal(mapped.poolGuardrails.hardPoolCapPiStroops, GENESIS_LP_POOL_CAP_PI_STROOPS);
    assert.equal(mapped.poolGuardrails.poolCapOk, true);
    assert.equal(mapped.poolGuardrails.remainingPoolCapPiStroops, piWholeToStroops(500n));
    assert.equal(mapped.poolGuardrails.collateral.isCollateralized, true);
    assert.equal(mapped.poolGuardrails.collateral.collateralRatioBps, 10_500n); // 1.0500x CR
    assert.equal(mapped.derivedEpochSwapVolumePiStroops, piWholeToStroops(500n));
    assert.equal(mapped.networkInput.epochNumber, 4);
    assert.equal(mapped.networkInput.circulatingMbzrSubunits, mbzrWholeToSubunits(500_000n));

    // Pool exceeding 1,000 Pi hard cap fails poolCapOk & blocks swaps
    const overCapPool = buildActiveGenesisPool({
      totalStakedPiStroops: (GENESIS_LP_POOL_CAP_PI_STROOPS + 1n).toString(),
    });
    const overCapGuardrails = evaluateGenesisPoolGuardrails(overCapPool);
    assert.equal(overCapGuardrails.poolCapOk, false);

    const blockedOverCap = evaluateGenesisSwapQuota({
      direction: "PI_TO_MBZR",
      grossInputUnits: piWholeToStroops(1n),
      pool: overCapPool,
      activeEpoch: epoch,
      pioneer,
    });
    assert.equal(blockedOverCap.allowed, false);
    assert.equal(blockedOverCap.reasonCode, "POOL_CAP_BREACHED");
  });

  await runTest("2. Uptime shield rules: < 90% suspension, 90..91.9% grace ramp, >= 92% target shield", () => {
    const suspended = evaluateUptimeShieldStatus(89.9);
    assert.equal(suspended.status, "SUSPENDED");
    assert.equal(suspended.isSuspended, true);
    assert.equal(suspended.activityMultiplierBps, 0n);

    const ramping = evaluateUptimeShieldStatus(90.5);
    assert.equal(ramping.status, "RAMPING");
    assert.equal(ramping.isSuspended, false);
    assert.equal(ramping.isTargetShielded, false);
    assert.ok(ramping.activityMultiplierBps > 0n && ramping.activityMultiplierBps < BPS_DENOMINATOR);

    const shielded = evaluateUptimeShieldStatus(92);
    assert.equal(shielded.status, "SHIELDED");
    assert.equal(shielded.isTargetShielded, true);
    assert.equal(shielded.activityMultiplierBps, BPS_DENOMINATOR);

    const pool = buildActiveGenesisPool();
    const epoch = buildActiveEpoch();

    // < 90% uptime suspends PI_TO_MBZR mint swaps
    const suspendedSwap = evaluateGenesisSwapQuota({
      direction: "PI_TO_MBZR",
      grossInputUnits: piWholeToStroops(1n),
      pool,
      activeEpoch: epoch,
      pioneer: buildPioneer({ uptimePercentage: 82 }),
    });
    assert.equal(suspendedSwap.allowed, false);
    assert.equal(suspendedSwap.reasonCode, "UPTIME_SUSPENDED");
    assert.equal(suspendedSwap.httpStatus, 403);
    assert.equal(suspendedSwap.quota.pioneerEffectiveEpochQuotaPiStroops, 0n);

    // 90.5% grace-buffer ramping pioneer gets strictly lower epoch quota than 96% shielded pioneer
    const rampingSwap = evaluateGenesisSwapQuota({
      direction: "PI_TO_MBZR",
      grossInputUnits: piWholeToStroops(1n),
      pool,
      activeEpoch: epoch,
      pioneer: buildPioneer({ uptimePercentage: 90.5 }),
    });
    const shieldedSwap = evaluateGenesisSwapQuota({
      direction: "PI_TO_MBZR",
      grossInputUnits: piWholeToStroops(1n),
      pool,
      activeEpoch: epoch,
      pioneer: buildPioneer({ uptimePercentage: 96 }),
    });
    assert.equal(rampingSwap.allowed, true);
    assert.equal(shieldedSwap.allowed, true);
    assert.ok(
      rampingSwap.quota.pioneerEffectiveEpochQuotaPiStroops <
        shieldedSwap.quota.pioneerEffectiveEpochQuotaPiStroops
    );
  });

  await runTest("3. PI_TO_MBZR & MBZR_TO_PI exactPeg / feeFree handling and 1:1,000 BigInt arithmetic", () => {
    const pool = buildActiveGenesisPool();
    const epoch = buildActiveEpoch();
    const pioneer = buildPioneer({ mbzrBalance: 10_000 });

    // exactPeg PI_TO_MBZR: 1.0000000 Pi -> exact 1,000.0000000 mBZR with 0 fee
    const exactPiToMbzr = evaluateGenesisSwapQuota({
      direction: "PI_TO_MBZR",
      grossInputUnits: STROOPS_PER_PI,
      exactPeg: true,
      pool,
      activeEpoch: epoch,
      pioneer,
    });
    assert.equal(exactPiToMbzr.allowed, true);
    assert.equal(exactPiToMbzr.swapCalc.effectiveFeeBps, 0n);
    assert.equal(exactPiToMbzr.swapCalc.feeMbzrSubunits, 0n);
    assert.equal(exactPiToMbzr.swapCalc.netOutputUnits, 1_000n * SUBUNITS_PER_MBZR);

    // feeFree MBZR_TO_PI: 1,000.0000000 mBZR -> exact 1.0000000 Pi with 0 fee
    const feeFreeMbzrToPi = evaluateGenesisSwapQuota({
      direction: "MBZR_TO_PI",
      grossInputUnits: 1_000n * SUBUNITS_PER_MBZR,
      feeFree: true,
      pool,
      activeEpoch: epoch,
      pioneer,
    });
    assert.equal(feeFreeMbzrToPi.allowed, true);
    assert.equal(feeFreeMbzrToPi.swapCalc.effectiveFeeBps, 0n);
    assert.equal(feeFreeMbzrToPi.swapCalc.netOutputUnits, STROOPS_PER_PI);

    // MBZR_TO_PI overdraw rejected cleanly
    const overdraw = evaluateGenesisSwapQuota({
      direction: "MBZR_TO_PI",
      grossInputUnits: mbzrWholeToSubunits(50_000n),
      pool,
      activeEpoch: epoch,
      pioneer: buildPioneer({ mbzrBalance: 10_000 }),
    });
    assert.equal(overdraw.allowed, false);
    assert.equal(overdraw.reasonCode, "INSUFFICIENT_MBZR_BALANCE");
    assert.equal(overdraw.httpStatus, 400);
  });

  await runTest("4. OBSERVER block, LIFETIME_MINT_CAP_PI (1,000 Pi), 1B supply ceiling, and CR >= 1.0", () => {
    const pool = buildActiveGenesisPool();
    const epoch = buildActiveEpoch();

    // OBSERVER tier rejected on swaps
    const observerBlocked = evaluateGenesisSwapQuota({
      direction: "PI_TO_MBZR",
      grossInputUnits: piWholeToStroops(1n),
      pool,
      activeEpoch: epoch,
      pioneer: buildPioneer({ tier: "OBSERVER" }),
    });
    assert.equal(observerBlocked.allowed, false);
    assert.equal(observerBlocked.reasonCode, "OBSERVER");
    assert.equal(observerBlocked.httpStatus, 403);

    // LIFETIME_MINT_CAP_PI (1,000 Pi) enforced on PI_TO_MBZR
    const lifetimeExceeded = evaluateGenesisSwapQuota({
      direction: "PI_TO_MBZR",
      grossInputUnits: piWholeToStroops(15n),
      pool,
      activeEpoch: epoch,
      pioneer: buildPioneer({ mintedPiTotal: 990 }), // only 10 Pi remaining
    });
    assert.equal(lifetimeExceeded.allowed, false);
    assert.equal(lifetimeExceeded.reasonCode, "LIFETIME_MINT_CAP_PI");
    assert.equal(lifetimeExceeded.httpStatus, 422);
    assert.equal(lifetimeExceeded.quota.lifetimeMintCapPiStroops, LIFETIME_MINT_CAP_PI_STROOPS);

    // 1,000,000,000 mBZR supply ceiling enforced
    const near1BCap = evaluateGenesisSwapQuota({
      direction: "PI_TO_MBZR",
      grossInputUnits: piWholeToStroops(2n), // 2,000 mBZR requested
      exactPeg: true,
      pool,
      activeEpoch: epoch,
      pioneer: buildPioneer(),
      globalCirculatingMbzrSubunits: mbzrWholeToSubunits(999_999_000n), // only 1,000 mBZR headroom
      vaultCollateralPiStroopsOverride: piWholeToStroops(1_050_000n),
    });
    assert.equal(near1BCap.allowed, false);
    assert.equal(near1BCap.reasonCode, "EXCEEDS_1B_MAX_SUPPLY");
    assert.equal(near1BCap.httpStatus, 422);

    // CR < 1.0 halts PI_TO_MBZR mint swaps
    const underCollateralized = evaluateGenesisSwapQuota({
      direction: "PI_TO_MBZR",
      grossInputUnits: piWholeToStroops(1n),
      pool,
      activeEpoch: epoch,
      pioneer: buildPioneer(),
      vaultCollateralPiStroopsOverride: piWholeToStroops(450n), // CR = 0.9000 against 500k mBZR
    });
    assert.equal(underCollateralized.allowed, false);
    assert.equal(underCollateralized.reasonCode, "COLLATERAL_RATIO_BELOW_1_0");
    assert.equal(underCollateralized.httpStatus, 409);
  });

  await runTest("5. AUTO vs. MANUAL override governance on quotas, fees, splits & telemetry visibility", () => {
    const pool = buildActiveGenesisPool();
    const epoch = buildActiveEpoch();
    const pioneer = buildPioneer({
      tier: "CITIZEN",
      trustScore: 100,
      proposalsVoted: 4,
      eligibleProposals: 4,
      uptimePercentage: 96,
      epochUsedPiStroops: 0n,
    });

    const autoConfig = createDefaultTokenomicsConfig();
    const autoSwap20Pi = evaluateGenesisSwapQuota({
      direction: "PI_TO_MBZR",
      grossInputUnits: piWholeToStroops(20n),
      pool,
      activeEpoch: epoch,
      pioneer,
      config: autoConfig,
    });
    assert.equal(autoSwap20Pi.allowed, true);
    assert.equal(autoSwap20Pi.quota.epochSwapQuotaMode, "AUTO");

    // Apply MANUAL overrides: tighten epochSwapQuotaPiStroops to 100 Pi, raise swapFeeBps to 60, set staker share to 65%
    let manualConfig = setParameterManualOverride(
      autoConfig,
      "epochSwapQuotaPiStroops",
      piWholeToStroops(100n),
      { updatedBy: "COUNCIL_TREASURER", reason: "Tighten epoch swap quota for Testnet canary" }
    ).config;
    manualConfig = setParameterManualOverride(manualConfig, "swapFeeBps", 60n, {
      updatedBy: "COUNCIL_TREASURER",
      reason: "Test MANUAL swap fee 0.60%",
    }).config;
    manualConfig = setParameterManualOverride(
      manualConfig,
      "stakerFeeShareBps",
      6_500n,
      { updatedBy: "COUNCIL_TREASURER", reason: "Route 35% of fees to POL reserve" }
    ).config;

    // 20 Pi swap now exceeds the MANUAL-governed per-Pioneer epoch quota (~11.5 Pi) -> EPOCH_QUOTA_EXCEEDED
    const manualSwap20Pi = evaluateGenesisSwapQuota({
      direction: "PI_TO_MBZR",
      grossInputUnits: piWholeToStroops(20n),
      pool,
      activeEpoch: epoch,
      pioneer,
      config: manualConfig,
    });
    assert.equal(manualSwap20Pi.allowed, false);
    assert.equal(manualSwap20Pi.reasonCode, "EPOCH_QUOTA_EXCEEDED");
    assert.equal(manualSwap20Pi.httpStatus, 422);
    assert.equal(manualSwap20Pi.quota.epochSwapQuotaMode, "MANUAL");
    assert.equal(manualSwap20Pi.quota.poolManualEpochQuotaPiStroops, piWholeToStroops(100n));
    assert.equal(manualSwap20Pi.quota.poolEffectiveEpochQuotaPiStroops, piWholeToStroops(100n));
    // AUTO calculation remains visible even when MANUAL override is active!
    assert.ok(
      manualSwap20Pi.quota.poolAutoEpochQuotaPiStroops >
        manualSwap20Pi.quota.poolEffectiveEpochQuotaPiStroops
    );
    assert.ok(
      manualSwap20Pi.quota.pioneerAutoEpochQuotaPiStroops >
        manualSwap20Pi.quota.pioneerEffectiveEpochQuotaPiStroops
    );

    // 5 Pi swap succeeds under MANUAL and applies overridden 60 bps base fee & 65/35 staker/POL split
    const manualSwap5Pi = evaluateGenesisSwapQuota({
      direction: "PI_TO_MBZR",
      grossInputUnits: piWholeToStroops(5n),
      pool,
      activeEpoch: epoch,
      pioneer,
      config: manualConfig,
    });
    assert.equal(manualSwap5Pi.allowed, true);
    assert.equal(manualSwap5Pi.effectiveBaseFeeBps, 60n);
    assert.equal(manualSwap5Pi.effectiveStakerShareBps, 6_500n);
    assert.equal(manualSwap5Pi.effectivePolShareBps, 3_500n);
    assert.equal(
      manualSwap5Pi.swapCalc.stakerShareMbzrSubunits +
        manualSwap5Pi.swapCalc.polShareMbzrSubunits,
      manualSwap5Pi.swapCalc.feeMbzrSubunits
    );

    // Serialized telemetry payload is strictly JSON-safe and carries AUTO vs MANUAL vs EFFECTIVE + 1B headroom
    const serialized = JSON.parse(
      JSON.stringify(serializeSwapQuotaTelemetry(manualSwap5Pi))
    );
    assert.equal(serialized.telemetry.supplyHeadroom.maxSupplyMbzr, MAX_SUPPLY);
    const feeRow = serialized.telemetry.comparison.find(
      (r: { key: string }) => r.key === "swapFeeBps"
    );
    assert.equal(feeRow.resolvedMode, "MANUAL");
    assert.equal(feeRow.manualValue, "60");
    assert.equal(feeRow.effectiveValue, "60");
    assert.notEqual(feeRow.autoValue, "60");
  });

  await runTest("6. Read-only previewGenesisPoolOverrides simulates changes with zero mutations", () => {
    const pool = buildActiveGenesisPool();
    const epoch = buildActiveEpoch();
    const pioneer = buildPioneer();
    const baseConfig = createDefaultTokenomicsConfig();
    const snapshotBefore = JSON.stringify({
      pool,
      epoch,
      pioneer: { ...pioneer, epochUsedPiStroops: String(pioneer.epochUsedPiStroops) },
      revision: baseConfig.configRevision,
    });

    const preview = previewGenesisPoolOverrides({
      pool,
      activeEpoch: epoch,
      pioneer,
      config: baseConfig,
      updatedBy: "COUNCIL_AUDITOR",
      reason: "Simulate global MANUAL mode and 45 bps swap fee",
      targetGlobalMode: "MANUAL",
      parameterUpdates: [
        { key: "swapFeeBps", mode: "MANUAL", manualValue: 45n },
        { key: "epochSwapQuotaPiStroops", mode: "MANUAL", manualValue: piWholeToStroops(200n) },
      ],
    });

    assert.equal(preview.valid, true);
    assert.equal(preview.liveLedgerMutated, false);
    assert.ok(preview.previewTelemetry !== null);
    assert.equal(preview.currentTelemetry.globalMode, "AUTO");
    assert.equal(preview.previewTelemetry!.globalMode, "MANUAL");

    const swapQuotaRow = preview.previewTelemetry!.comparison.find(
      (r) => r.key === "epochSwapQuotaPiStroops"
    );
    assert.equal(swapQuotaRow?.manualValue, piWholeToStroops(200n).toString());
    assert.equal(swapQuotaRow?.effectiveValue, piWholeToStroops(200n).toString());
    assert.ok(BigInt(swapQuotaRow?.autoValue || "0") > 0n);

    // Zero mutations to inputs
    const snapshotAfter = JSON.stringify({
      pool,
      epoch,
      pioneer: { ...pioneer, epochUsedPiStroops: String(pioneer.epochUsedPiStroops) },
      revision: baseConfig.configRevision,
    });
    assert.equal(snapshotAfter, snapshotBefore);
  });

  await runTest("7. TrustScore [0..100] -> [0.25x..1.25x] scaling & non-trapped MBZR_TO_PI redemption", () => {
    const pool = buildActiveGenesisPool();
    const epoch = buildActiveEpoch();

    // TS = 100 reaches 1.25x (12,500 bps); TS = 80 is baseline 1.00x (10,000 bps); TS <= 20 floors at 0.25x (2,500 bps)
    const highTrust = evaluateGenesisSwapQuota({
      direction: "PI_TO_MBZR",
      grossInputUnits: piWholeToStroops(1n),
      pool,
      activeEpoch: epoch,
      pioneer: buildPioneer({ trustScore: 100 }),
    });
    const baseTrust = evaluateGenesisSwapQuota({
      direction: "PI_TO_MBZR",
      grossInputUnits: piWholeToStroops(1n),
      pool,
      activeEpoch: epoch,
      pioneer: buildPioneer({ trustScore: 80 }),
    });
    const lowTrust = evaluateGenesisSwapQuota({
      direction: "PI_TO_MBZR",
      grossInputUnits: piWholeToStroops(1n),
      pool,
      activeEpoch: epoch,
      pioneer: buildPioneer({ trustScore: 15 }),
    });
    assert.equal(highTrust.quota.factors.trustFactorBps, 12_500n);
    assert.equal(baseTrust.quota.factors.trustFactorBps, 10_000n);
    assert.equal(lowTrust.quota.factors.trustFactorBps, 2_500n);
    assert.ok(
      highTrust.quota.pioneerEffectiveEpochQuotaPiStroops >
        baseTrust.quota.pioneerEffectiveEpochQuotaPiStroops
    );

    // Exhausting per-Pioneer mint epoch quota blocks further PI_TO_MBZR minting,
    // but does NOT trap MBZR_TO_PI redemptions (which strengthen collateral ratio).
    const exhaustedEpochUsed = highTrust.quota.pioneerEffectiveEpochQuotaPiStroops;
    const blockedMint = evaluateGenesisSwapQuota({
      direction: "PI_TO_MBZR",
      grossInputUnits: piWholeToStroops(1n),
      pool,
      activeEpoch: epoch,
      pioneer: buildPioneer({ epochUsedPiStroops: exhaustedEpochUsed }),
    });
    assert.equal(blockedMint.allowed, false);
    assert.equal(blockedMint.reasonCode, "EPOCH_QUOTA_EXCEEDED");

    const allowedRedeem = evaluateGenesisSwapQuota({
      direction: "MBZR_TO_PI",
      grossInputUnits: mbzrWholeToSubunits(5_000n), // 5 Pi redemption
      pool,
      activeEpoch: epoch,
      pioneer: buildPioneer({
        epochUsedPiStroops: exhaustedEpochUsed,
        mbzrBalance: 10_000,
      }),
    });
    assert.equal(allowedRedeem.allowed, true);
    assert.equal(
      allowedRedeem.quota.remainingEpochQuotaAfterPiStroops,
      allowedRedeem.quota.remainingEpochQuotaBeforePiStroops
    );
  });

  console.log(`\nALL ${passed} GENESIS_LP_1000_PI ADAPTER & SWAP QUOTA TESTS PASSED.`);
}

main().catch((err) => {
  console.error("\nVERIFICATION FAILED:", err);
  process.exit(1);
});
