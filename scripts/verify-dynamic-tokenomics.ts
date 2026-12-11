/**
 * Verification Suite — Bazaar Republic Dynamic Tokenomics Engine (AUTO / MANUAL)
 * Run with: npx tsx scripts/verify-dynamic-tokenomics.ts
 */

import assert from "node:assert/strict";
import {
  BPS_DENOMINATOR,
  DynamicTokenomicsService,
  InMemoryTokenomicsConfigStore,
  MAX_SUPPLY,
  MAX_SUPPLY_MBZR_SUBUNITS,
  MAX_SUPPLY_PI_STROOPS,
  NetworkEpochInput,
  PEG_MBZR_PER_PI,
  PI_STROOPS_PER_MBZR,
  STROOPS_PER_PI,
  SUBUNITS_PER_MBZR,
  TOKENOMICS_PARAMETER_KEYS,
  TOKENOMICS_PARAMETER_SPECS,
  TOKENOMICS_SCHEMA_VERSION,
  batchUpdateParameterOverrides,
  buildSideBySideTelemetry,
  clearParameterManualOverride,
  computeSupplyHeadroom,
  createDefaultTokenomicsConfig,
  deserializeTokenomicsConfig,
  evaluateCollateralBacking,
  evaluateTokenomicsEngine,
  mbzrSubunitsToPiStroopsSafe,
  mbzrWholeToPiStroops,
  mbzrWholeToSubunits,
  piStroopsToMbzrSubunitsSafe,
  piWholeToStroops,
  previewOverridesTelemetry,
  serializeTokenomicsConfig,
  setGlobalTokenomicsMode,
  setParameterManualOverride,
  setParameterMode,
  validateCollateralAndSupplyOperation,
  validateMintAgainstSupplyCap,
} from "../app/lib/economics/dynamicTokenomicsEngine";

let passed = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  [PASS] ${name}`);
}

function buildHealthyNetworkInput(
  overrides: Partial<NetworkEpochInput> = {}
): NetworkEpochInput {
  // 100,000,000 mBZR circulating (10% of 1B cap), backed by 110,000 Pi (CR = 1.1000)
  return {
    epochNumber: 12,
    circulatingMbzrSubunits: mbzrWholeToSubunits(100_000_000n),
    vaultCollateralPiStroops: piWholeToStroops(110_000n),
    epochSwapVolumePiStroops: piWholeToStroops(2_500n),
    epochMintDemandMbzrSubunits: mbzrWholeToSubunits(5_000_000n),
    unbondingQueuePiStroops: piWholeToStroops(500n),
    totalStakedPiStroops: piWholeToStroops(10_000n),
    networkUptimeShieldPct: 95,
    ...overrides,
  };
}

async function main() {
  console.log("=== BAZAAR REPUBLIC DYNAMIC TOKENOMICS ENGINE VERIFICATION ===\n");

  await runTest("1. Constants, 1B max supply, 1:1,000 peg, and 10^7 stroop/subunit precision", () => {
    assert.equal(TOKENOMICS_SCHEMA_VERSION, "1.0.0");
    assert.equal(MAX_SUPPLY, 1_000_000_000);
    assert.equal(STROOPS_PER_PI, 10_000_000n);
    assert.equal(SUBUNITS_PER_MBZR, 10_000_000n);
    assert.equal(PEG_MBZR_PER_PI, 1_000n);
    assert.equal(PI_STROOPS_PER_MBZR, 10_000n);
    assert.equal(MAX_SUPPLY_MBZR_SUBUNITS, 10_000_000_000_000_000n);
    assert.equal(MAX_SUPPLY_PI_STROOPS, 10_000_000_000_000n);

    // Exact BigInt peg round-trip: 1 Pi <-> 1,000 mBZR; 1 mBZR = 10,000 Pi stroops
    assert.equal(piStroopsToMbzrSubunitsSafe(STROOPS_PER_PI), mbzrWholeToSubunits(1_000n));
    assert.equal(mbzrSubunitsToPiStroopsSafe(SUBUNITS_PER_MBZR), 10_000n);
    assert.equal(mbzrWholeToPiStroops(1n), 10_000n);
    assert.equal(mbzrWholeToPiStroops(1_000_000_000n), MAX_SUPPLY_PI_STROOPS);
  });

  await runTest("2. Versioned config serialization round-trip and tamper rejection", () => {
    const cfg = createDefaultTokenomicsConfig({
      updatedBy: "FOUNDER_NODE",
      reason: "Genesis init",
      now: new Date("2026-12-11T00:00:00.000Z"),
    });
    assert.equal(cfg.globalMode, "AUTO");
    assert.equal(cfg.maxSupplyMbzr, 1_000_000_000);
    assert.equal(Object.keys(cfg.parameters).length, TOKENOMICS_PARAMETER_KEYS.length);

    const serialized = serializeTokenomicsConfig(cfg);
    const jsonRoundTrip = JSON.parse(JSON.stringify(serialized));
    const deserialized = deserializeTokenomicsConfig(jsonRoundTrip);
    assert.deepEqual(deserialized, cfg);

    assert.throws(
      () =>
        deserializeTokenomicsConfig({
          ...serialized,
          maxSupplyMbzr: 2_000_000_000 as unknown as typeof MAX_SUPPLY,
        }),
      /Hard cap is immutable/
    );
  });

  await runTest("3. Deterministic AUTO evaluation across calm vs. stressed regimes", () => {
    const cfg = createDefaultTokenomicsConfig();
    const calmInput = buildHealthyNetworkInput();

    const evalA = evaluateTokenomicsEngine(cfg, calmInput);
    const evalB = evaluateTokenomicsEngine(cfg, calmInput);
    assert.deepEqual(evalA.effectiveValues, evalB.effectiveValues);
    assert.deepEqual(evalA.autoValues, evalB.autoValues);
    assert.equal(evalA.invariants.allPassed, true);
    assert.equal(
      evalA.effectiveValues.stakerFeeShareBps + evalA.derived.polFeeShareBps,
      BPS_DENOMINATOR
    );

    // High unbonding stress + thin collateral cushion (CR = 1.02)
    const stressedInput = buildHealthyNetworkInput({
      vaultCollateralPiStroops: piWholeToStroops(102_000n), // 1.02x CR
      unbondingQueuePiStroops: piWholeToStroops(4_000n), // 40% unbonding stress
      epochSwapVolumePiStroops: piWholeToStroops(6_000n), // high volume congestion
      networkUptimeShieldPct: 86,
    });
    const stressedEval = evaluateTokenomicsEngine(cfg, stressedInput);
    assert.equal(stressedEval.invariants.allPassed, true);
    assert.ok(
      stressedEval.effectiveValues.swapFeeBps > evalA.effectiveValues.swapFeeBps,
      "Expected higher swapFeeBps under stress"
    );
    assert.ok(
      stressedEval.effectiveValues.meltExitTariffBps >
        evalA.effectiveValues.meltExitTariffBps,
      "Expected higher meltExitTariffBps under unbonding stress"
    );
    assert.ok(
      stressedEval.effectiveValues.unbondingCooldownSeconds >
        evalA.effectiveValues.unbondingCooldownSeconds,
      "Expected longer unbondingCooldownSeconds under stress"
    );
    assert.ok(
      stressedEval.effectiveValues.stakerFeeShareBps <
        evalA.effectiveValues.stakerFeeShareBps,
      "Expected higher POL share (lower staker share) when collateral cushion is thin"
    );
  });

  await runTest("4. Hard 1,000,000,000 supply cap enforcement (AUTO & MANUAL + exact 1-subunit boundary)", () => {
    const nearCapCirculating = mbzrWholeToSubunits(999_500_000n); // 500,000 mBZR = 500 Pi remaining
    const headroom = computeSupplyHeadroom(nearCapCirculating);
    assert.equal(headroom.remainingSupplyMbzrSubunits, mbzrWholeToSubunits(500_000n));
    assert.equal(headroom.remainingSupplyPiStroops, piWholeToStroops(500n));
    assert.equal(headroom.withinMaxSupply, true);

    // Exact 1-subunit mint boundary check
    const exactFit = validateMintAgainstSupplyCap(
      nearCapCirculating,
      mbzrWholeToSubunits(500_000n)
    );
    assert.equal(exactFit.allowed, true);
    assert.equal(exactFit.remainingAfterMintMbzrSubunits, 0n);

    const overByOneSubunit = validateMintAgainstSupplyCap(
      nearCapCirculating,
      mbzrWholeToSubunits(500_000n) + 1n
    );
    assert.equal(overByOneSubunit.allowed, false);
    assert.equal(overByOneSubunit.reason, "EXCEEDS_1B_MAX_SUPPLY");
    assert.equal(overByOneSubunit.exceededByMbzrSubunits, 1n);

    // AUTO evaluation clamps mint quota & swap quota to remaining 500,000 mBZR / 500 Pi
    const cfg = createDefaultTokenomicsConfig();
    const nearCapInput = buildHealthyNetworkInput({
      circulatingMbzrSubunits: nearCapCirculating,
      vaultCollateralPiStroops: piWholeToStroops(1_050_000n), // CR > 1.05
      epochMintDemandMbzrSubunits: mbzrWholeToSubunits(20_000_000n),
      epochSwapVolumePiStroops: piWholeToStroops(10_000n),
    });
    const autoNearCap = evaluateTokenomicsEngine(cfg, nearCapInput);
    assert.ok(
      autoNearCap.effectiveValues.epochMintQuotaMbzrSubunits <=
        mbzrWholeToSubunits(500_000n)
    );
    assert.ok(
      autoNearCap.effectiveValues.epochSwapQuotaPiStroops <= piWholeToStroops(500n)
    );
    assert.equal(autoNearCap.invariants.allPassed, true);

    // MANUAL override attempting to exceed remaining 500,000 mBZR headroom is rejected at write time
    const rejectedMint = setParameterManualOverride(
      cfg,
      "epochMintQuotaMbzrSubunits",
      mbzrWholeToSubunits(600_000n),
      {
        updatedBy: "COUNCIL_OP_1",
        reason: "Attempt mint quota over 1B headroom",
        networkInput: nearCapInput,
      }
    );
    assert.equal(rejectedMint.ok, false);
    assert.ok(
      rejectedMint.errors.some((e) => e.code === "EXCEEDS_1B_SUPPLY_HEADROOM")
    );

    // Defense-in-depth: even if a manual override was set earlier (when headroom was large),
    // evaluating near 1B cap hard-clamps it down to remaining headroom!
    const earlierOverride = setParameterManualOverride(
      cfg,
      "epochMintQuotaMbzrSubunits",
      mbzrWholeToSubunits(10_000_000n),
      {
        updatedBy: "COUNCIL_OP_1",
        reason: "Set when headroom was ample",
      }
    );
    assert.equal(earlierOverride.ok, true);
    const evalManualNearCap = evaluateTokenomicsEngine(
      earlierOverride.config,
      nearCapInput
    );
    assert.equal(
      evalManualNearCap.effectiveValues.epochMintQuotaMbzrSubunits,
      mbzrWholeToSubunits(500_000n)
    );
    assert.ok(
      evalManualNearCap.parameters.epochMintQuotaMbzrSubunits.clampsApplied.some(
        (c) => c.reason === "SUPPLY_CAP_HEADROOM"
      )
    );
  });

  await runTest("5. Hard CR >= 1.0 collateral invariant (exact subunit check & mint halt in AUTO & MANUAL)", () => {
    const exact1x = evaluateCollateralBacking(
      piWholeToStroops(100_000n),
      mbzrWholeToSubunits(100_000_000n)
    );
    assert.equal(exact1x.isCollateralized, true);
    assert.equal(exact1x.collateralRatioBps, 10_000n);
    assert.equal(exact1x.collateralRatioDecimal, "1.0000");

    // 1 single subunit under-collateralized MUST fail CR >= 1.0
    const underByOneSubunit = evaluateCollateralBacking(
      piWholeToStroops(100_000n),
      mbzrWholeToSubunits(100_000_000n) + 1n
    );
    assert.equal(underByOneSubunit.isCollateralized, false);
    assert.equal(underByOneSubunit.deficitMbzrSubunits, 1n);

    // Combined supply + collateral operation check
    const piBackedMint = validateCollateralAndSupplyOperation({
      vaultCollateralPiStroops: piWholeToStroops(100_000n),
      circulatingMbzrSubunits: mbzrWholeToSubunits(100_000_000n),
      deltaCollateralPiStroops: piWholeToStroops(500n),
      deltaMbzrSubunits: mbzrWholeToSubunits(500_000n),
    });
    assert.equal(piBackedMint.allowed, true);

    const unbackedMint = validateCollateralAndSupplyOperation({
      vaultCollateralPiStroops: piWholeToStroops(100_000n),
      circulatingMbzrSubunits: mbzrWholeToSubunits(100_000_000n),
      deltaCollateralPiStroops: 0n,
      deltaMbzrSubunits: 1n,
    });
    assert.equal(unbackedMint.allowed, false);
    assert.equal(unbackedMint.reason, "COLLATERAL_RATIO_BELOW_1_0");

    // Under-collateralized state halts minting to 0 in BOTH AUTO and MANUAL, even overriding step floor!
    const underCrInput = buildHealthyNetworkInput({
      circulatingMbzrSubunits: mbzrWholeToSubunits(100_000_000n),
      vaultCollateralPiStroops: piWholeToStroops(95_000n), // CR = 0.9500
      previousEffectiveValues: {
        epochMintQuotaMbzrSubunits: mbzrWholeToSubunits(10_000_000n),
      },
    });

    const baseCfg = createDefaultTokenomicsConfig();
    const autoUnderCr = evaluateTokenomicsEngine(baseCfg, underCrInput);
    assert.equal(autoUnderCr.effectiveValues.epochMintQuotaMbzrSubunits, 0n);
    assert.equal(autoUnderCr.invariants.allPassed, false);
    assert.ok(
      autoUnderCr.invariants.violations.some(
        (v) => v.code === "COLLATERAL_RATIO_GTE_1_0"
      )
    );

    const manualCfg = setParameterManualOverride(
      baseCfg,
      "epochMintQuotaMbzrSubunits",
      mbzrWholeToSubunits(8_000_000n),
      { updatedBy: "COUNCIL_OP_1", reason: "Pre-existing manual mint quota" }
    ).config;

    const manualUnderCr = evaluateTokenomicsEngine(manualCfg, underCrInput);
    assert.equal(manualUnderCr.effectiveValues.epochMintQuotaMbzrSubunits, 0n);
    assert.ok(
      manualUnderCr.parameters.epochMintQuotaMbzrSubunits.clampsApplied.some(
        (c) => c.reason === "COLLATERAL_RATIO_HALT"
      )
    );

    // Operator cannot set a new positive manual mint quota while CR < 1.0
    const blockedOverride = setParameterManualOverride(
      baseCfg,
      "epochMintQuotaMbzrSubunits",
      mbzrWholeToSubunits(1_000_000n),
      {
        updatedBy: "COUNCIL_OP_1",
        reason: "Attempt mint during under-collateralization",
        networkInput: underCrInput,
      }
    );
    assert.equal(blockedOverride.ok, false);
    assert.ok(
      blockedOverride.errors.some((e) => e.code === "COLLATERAL_RATIO_BELOW_1_0")
    );
  });

  await runTest("6. Parameter min/max bounds and per-epoch step clamps (AUTO & MANUAL)", () => {
    const cfg = createDefaultTokenomicsConfig();
    const spec = TOKENOMICS_PARAMETER_SPECS.swapFeeBps; // min 5, max 150, maxStepPerEpoch 15

    const belowMin = setParameterManualOverride(cfg, "swapFeeBps", spec.min - 1n, {
      updatedBy: "OP_1",
      reason: "Test below min",
    });
    assert.equal(belowMin.ok, false);
    assert.equal(belowMin.errors[0].code, "BELOW_MIN_BOUND");

    const aboveMax = setParameterManualOverride(cfg, "swapFeeBps", spec.max + 1n, {
      updatedBy: "OP_1",
      reason: "Test above max",
    });
    assert.equal(aboveMax.ok, false);
    assert.equal(aboveMax.errors[0].code, "ABOVE_MAX_BOUND");

    // Step clamp: previous swapFeeBps = 30, manual target = 100 -> clamped to 30 + 15 = 45
    const manual100 = setParameterManualOverride(cfg, "swapFeeBps", 100n, {
      updatedBy: "OP_1",
      reason: "Raise swap fee target to 100 bps",
    });
    assert.equal(manual100.ok, true);

    const stepInput = buildHealthyNetworkInput({
      previousEffectiveValues: { swapFeeBps: 30n },
    });
    const evalStepped = evaluateTokenomicsEngine(manual100.config, stepInput);
    assert.equal(evalStepped.effectiveValues.swapFeeBps, 45n);
    assert.ok(
      evalStepped.parameters.swapFeeBps.clampsApplied.some(
        (c) => c.reason === "EPOCH_STEP_UP_LIMIT"
      )
    );

    // Optional strict step rejection on write
    const strictStepReject = setParameterManualOverride(cfg, "swapFeeBps", 100n, {
      updatedBy: "OP_1",
      reason: "Test strict step rejection",
      networkInput: stepInput,
      enforceStepLimitOnSet: true,
    });
    assert.equal(strictStepReject.ok, false);
    assert.equal(strictStepReject.errors[0].code, "EXCEEDS_EPOCH_STEP_LIMIT");
  });

  await runTest("7. Hybrid per-parameter MANUAL override keeps AUTO visible & toggles cleanly", () => {
    const input = buildHealthyNetworkInput();
    const baseCfg = createDefaultTokenomicsConfig();

    const setRes = setParameterManualOverride(baseCfg, "swapFeeBps", 42n, {
      updatedBy: "TREASURY_GUARDIAN",
      reason: "Temporary liquidity stabilization fee",
      networkInput: input,
      now: new Date("2026-12-11T10:00:00.000Z"),
    });
    assert.equal(setRes.ok, true);
    assert.equal(setRes.config.globalMode, "AUTO");
    assert.equal(setRes.config.parameters.swapFeeBps.mode, "MANUAL");
    assert.equal(setRes.config.parameters.swapFeeBps.manualValue, 42n);
    assert.equal(setRes.config.parameters.swapFeeBps.updatedBy, "TREASURY_GUARDIAN");
    assert.equal(
      setRes.config.parameters.swapFeeBps.reason,
      "Temporary liquidity stabilization fee"
    );

    const hybridEval = evaluateTokenomicsEngine(setRes.config, input);
    assert.equal(hybridEval.parameters.swapFeeBps.resolvedMode, "MANUAL");
    assert.equal(hybridEval.parameters.swapFeeBps.overrideScope, "PARAMETER");
    assert.equal(hybridEval.parameters.swapFeeBps.effectiveValue, 42n);
    // AUTO calculation remains visible even though parameter is MANUAL!
    assert.equal(hybridEval.parameters.swapFeeBps.autoValue, 30n);
    assert.equal(hybridEval.parameters.swapFeeBps.deltaEffectiveVsAuto, 12n);
    assert.equal(hybridEval.parameters.swapFeeBps.divergedFromAuto, true);
    // Other levers remain AUTO
    assert.equal(hybridEval.parameters.stakerFeeShareBps.resolvedMode, "AUTO");

    // Global switch to MANUAL freezes every lever cleanly
    const globalManual = setGlobalTokenomicsMode(setRes.config, "MANUAL", {
      updatedBy: "FOUNDER_COUNCIL",
      reason: "Governance freeze for epoch migration",
      networkInput: input,
    });
    assert.equal(globalManual.ok, true);
    assert.equal(globalManual.config.globalMode, "MANUAL");
    const evalFrozen = evaluateTokenomicsEngine(globalManual.config, input);
    for (const key of TOKENOMICS_PARAMETER_KEYS) {
      assert.equal(evalFrozen.parameters[key].resolvedMode, "MANUAL");
      assert.notEqual(evalFrozen.parameters[key].manualValue, null);
      // AUTO value is still populated
      assert.equal(typeof evalFrozen.parameters[key].autoValue, "bigint");
    }

    // Global switch back to AUTO resumes AUTO across all levers
    const globalAuto = setGlobalTokenomicsMode(globalManual.config, "AUTO", {
      updatedBy: "FOUNDER_COUNCIL",
      reason: "Resume autonomous dynamic tokenomics",
      networkInput: input,
      clearManualValues: true,
    });
    assert.equal(globalAuto.ok, true);
    assert.equal(globalAuto.config.globalMode, "AUTO");
    const evalResumed = evaluateTokenomicsEngine(globalAuto.config, input);
    for (const key of TOKENOMICS_PARAMETER_KEYS) {
      assert.equal(evalResumed.parameters[key].resolvedMode, "AUTO");
      assert.equal(evalResumed.parameters[key].manualValue, null);
      assert.equal(
        evalResumed.parameters[key].effectiveValue,
        evalResumed.parameters[key].autoValue
      );
    }

    // Parameter-level toggle & clear
    const toggled = setParameterMode(globalAuto.config, "meltExitTariffBps", "MANUAL", {
      updatedBy: "OP_2",
      reason: "Lock melt tariff at 75 bps",
      manualValue: 75n,
      networkInput: input,
    });
    assert.equal(toggled.ok, true);
    assert.equal(toggled.config.parameters.meltExitTariffBps.manualValue, 75n);

    const cleared = clearParameterManualOverride(toggled.config, "meltExitTariffBps", {
      updatedBy: "OP_2",
      reason: "Clear melt tariff override",
      networkInput: input,
    });
    assert.equal(cleared.ok, true);
    assert.equal(cleared.config.parameters.meltExitTariffBps.mode, "AUTO");
    assert.equal(cleared.config.parameters.meltExitTariffBps.manualValue, null);
  });

  await runTest("8. Atomic batch override rollback & audit field enforcement", () => {
    const cfg = createDefaultTokenomicsConfig();
    const input = buildHealthyNetworkInput();

    // Missing operator / reason rejected
    const missingAudit = setParameterManualOverride(cfg, "swapFeeBps", 40n, {
      updatedBy: "",
      reason: "   ",
    });
    assert.equal(missingAudit.ok, false);
    assert.equal(missingAudit.errors.length, 2);

    // Batch with 1 valid + 1 invalid -> atomic rollback, revision unchanged
    const failedBatch = batchUpdateParameterOverrides(
      cfg,
      [
        { key: "swapFeeBps", mode: "MANUAL", manualValue: 40n },
        { key: "stakerFeeShareBps", mode: "MANUAL", manualValue: 9_999n }, // exceeds max 8_500n
      ],
      {
        updatedBy: "COUNCIL_OP",
        reason: "Batch test rollback",
        networkInput: input,
      }
    );
    assert.equal(failedBatch.ok, false);
    assert.equal(failedBatch.config.configRevision, cfg.configRevision);
    assert.equal(failedBatch.config.parameters.swapFeeBps.mode, "AUTO");
  });

  await runTest("9. Side-by-side telemetry, dry-run preview, and stateful service lifecycle", async () => {
    const store = new InMemoryTokenomicsConfigStore();
    const service = new DynamicTokenomicsService(store);
    const input = buildHealthyNetworkInput();

    const beforeCfg = await service.getConfig();
    const preview = await service.previewOverrides({
      networkInput: input,
      updatedBy: "COUNCIL_AUDITOR",
      reason: "Preview raising swap fee to 45 bps and staker share to 65%",
      parameterUpdates: [
        { key: "swapFeeBps", mode: "MANUAL", manualValue: 45n },
        { key: "stakerFeeShareBps", mode: "MANUAL", manualValue: 6_500n },
      ],
    });

    assert.equal(preview.valid, true);
    assert.equal(preview.liveLedgerMutated, false);
    assert.ok(preview.previewTelemetry !== null);

    // Original persisted config must remain completely untouched by preview!
    const afterPreviewCfg = await service.getConfig();
    assert.deepEqual(afterPreviewCfg, beforeCfg);

    // Telemetry must be cleanly JSON-serializable (zero raw BigInts)
    const jsonPayload = JSON.stringify(preview.previewTelemetry);
    const parsed = JSON.parse(jsonPayload);
    assert.equal(parsed.readOnlyPreview, true);
    assert.equal(parsed.supplyHeadroom.maxSupplyMbzr, 1_000_000_000);
    assert.equal(
      parsed.supplyHeadroom.remainingHeadroomMbzrSubunits,
      mbzrWholeToSubunits(900_000_000n).toString()
    );
    assert.equal(
      parsed.supplyHeadroom.remainingHeadroomPiStroops,
      piWholeToStroops(900_000n).toString()
    );
    assert.equal(parsed.collateral.isCollateralized, true);
    assert.equal(parsed.derived.polFeeShareBps, "3500");
    assert.equal(parsed.summary.manualParameterCount, 2);
    assert.equal(parsed.summary.autoParameterCount, 8);

    const swapRow = parsed.comparison.find(
      (r: { key: string }) => r.key === "swapFeeBps"
    );
    assert.equal(swapRow.resolvedMode, "MANUAL");
    assert.equal(swapRow.autoValue, "30");
    assert.equal(swapRow.manualValue, "45");
    assert.equal(swapRow.effectiveValue, "45");
    assert.equal(swapRow.deltaEffectiveVsAuto, "15");

    // Commit via service and inspect live telemetry
    const commitRes = await service.setManualOverride("swapFeeBps", 45n, {
      updatedBy: "COUNCIL_AUDITOR",
      reason: "Commit previewed swap fee",
      networkInput: input,
    });
    assert.equal(commitRes.ok, true);

    const liveTelemetry = await service.getSideBySideTelemetry(input);
    const directTelemetry = buildSideBySideTelemetry(commitRes.config, input, {
      generatedAt: new Date(liveTelemetry.generatedAt),
    });
    assert.deepEqual(liveTelemetry, directTelemetry);
  });

  console.log(`\nALL ${passed} DYNAMIC TOKENOMICS VERIFICATION TESTS PASSED.`);
}

main().catch((err) => {
  console.error("\nVERIFICATION FAILED:", err);
  process.exit(1);
});
