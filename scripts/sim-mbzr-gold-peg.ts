/**
 * Bazaar Republic — TESTNET-ONLY mBZR Digital Gold Peg & Pi-Compute Basket Simulator
 *
 * Run:
 *   npx tsx scripts/sim-mbzr-gold-peg.ts
 *   npx tsx scripts/sim-mbzr-gold-peg.ts --xau-usd=3000 --pi-usd=0.50 --initial-cr-bps=11000
 *   npx tsx scripts/sim-mbzr-gold-peg.ts --json
 *
 * Strictly Testnet-only analysis. Does not touch Mainnet routes, DBs, or constants.
 */

import assert from "node:assert/strict";
import {
  BPS_DENOMINATOR,
  FeasibilitySimConfig,
  MAX_SUPPLY_MBZR_SUBUNITS,
  MG_PER_TROY_OZ_DEN,
  MG_PER_TROY_OZ_NUM,
  MIN_COLLATERAL_RATIO_BPS,
  PI_STROOPS_PER_MBZR,
  STROOPS_PER_PI,
  SUBUNITS_PER_MBZR,
  TESTNET_SIM_SCOPE,
  computeExactBreakConditions,
  computeGoldImpliedPiStroopsPerMbzr,
  computeGoldLiabilityPiStroops,
  computeGoldMbzrSubunitsPerPi,
  computeGoldParityPiUsdE7,
  computeUsdPerMgGoldE7,
  createDefaultComputeBasketConfig,
  createDefaultFeasibilityConfig,
  evaluateComputeBasketIndex,
  format7Decimals,
  formatBpsPct,
  formatRatioBps,
  formatScaled7,
  formatUsdE7,
  parseDecimalTo7Decimals,
  runFullFeasibilitySuite,
} from "../app/lib/economics/sim/goldPegFeasibility";

interface CliOptions {
  xauUsdStr: string;
  piUsdStr: string;
  initialCrBps: bigint;
  circulatingMbzrWhole: bigint;
  jsonMode: boolean;
}

function parseCliArgs(argv: string[]): CliOptions {
  let xauUsdStr = "2650.00";
  let piUsdStr = "0.50";
  let initialCrBps = 11_000n;
  let circulatingMbzrWhole = 100_000_000n;
  let jsonMode = false;

  for (const arg of argv) {
    if (arg === "--json") {
      jsonMode = true;
    } else if (arg.startsWith("--xau-usd=")) {
      xauUsdStr = arg.slice("--xau-usd=".length);
    } else if (arg.startsWith("--pi-usd=")) {
      piUsdStr = arg.slice("--pi-usd=".length);
    } else if (arg.startsWith("--initial-cr-bps=")) {
      initialCrBps = BigInt(arg.slice("--initial-cr-bps=".length));
    } else if (arg.startsWith("--circulating-mbzr=")) {
      circulatingMbzrWhole = BigInt(arg.slice("--circulating-mbzr=".length));
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        [
          "Usage: npx tsx scripts/sim-mbzr-gold-peg.ts [options]",
          "  --xau-usd=<decimal>        XAU/USD spot price (default: 2650.00)",
          "  --pi-usd=<decimal>         Base Pi/USD reference price (default: 0.50)",
          "  --initial-cr-bps=<int>     Initial CR in bps, 10000 = 1.00x (default: 11000)",
          "  --circulating-mbzr=<int>   Initial circulating whole mBZR (default: 100000000)",
          "  --json                     Emit full JSON report (BigInts as decimal strings)",
        ].join("\n")
      );
      process.exit(0);
    }
  }

  return {
    xauUsdStr,
    piUsdStr,
    initialCrBps,
    circulatingMbzrWhole,
    jsonMode,
  };
}

function runMathSelfChecks(config: FeasibilitySimConfig): void {
  // 1. Scope guard
  assert.equal(config.scope, TESTNET_SIM_SCOPE);

  // 2. Exact troy ounce conversion: 31,103.4768 mg/oz
  assert.equal(MG_PER_TROY_OZ_NUM, 311_034_768n);
  assert.equal(MG_PER_TROY_OZ_DEN, 10_000n);

  // 3. Gold parity identity: at P_pi = goldParityPiUsdE7(XAU), 1 mg XAU === ~0.0010000 Pi (10,000 stroops)
  const parityPi = computeGoldParityPiUsdE7(config.xauUsdE7);
  const parityRate = computeGoldImpliedPiStroopsPerMbzr(config.xauUsdE7, parityPi);
  assert.ok(
    parityRate >= PI_STROOPS_PER_MBZR && parityRate <= PI_STROOPS_PER_MBZR + 1n,
    `Expected parity rate ~10,000 stroops, got ${parityRate.toString()}`
  );

  // 4. Liability ceiling check: 1B mBZR at gold spot >= 1B * floor(piStroopsPerMbzr)
  const unitRate = computeGoldImpliedPiStroopsPerMbzr(config.xauUsdE7, config.piUsdE7);
  const capLiability = computeGoldLiabilityPiStroops(
    MAX_SUPPLY_MBZR_SUBUNITS,
    config.xauUsdE7,
    config.piUsdE7
  );
  assert.ok(capLiability >= 1_000_000_000n * unitRate);

  // 5. Compute basket weights sum strictly to 10,000 bps and nominal telemetry maps near 1.0000x
  const basketCfg = createDefaultComputeBasketConfig();
  assert.equal(
    basketCfg.uptimeWeightBps +
      basketCfg.infraUtilWeightBps +
      basketCfg.feeVelocityWeightBps,
    BPS_DENOMINATOR
  );
  const nominalEval = evaluateComputeBasketIndex(
    {
      nodeUptimeSlaBps: 9_200n,
      relayUtilBps: 6_500n,
      storageUtilBps: 6_500n,
      bandwidthUtilBps: 6_500n,
      swapFeeVelocityBps: 10_000n,
      escrowFeeVelocityBps: 10_000n,
    },
    basketCfg
  );
  assert.equal(nominalEval.clampedIndexBps, BPS_DENOMINATOR);
  assert.equal(nominalEval.piStroopsPerMbzr, PI_STROOPS_PER_MBZR);

  // 6. Extreme telemetry stays strictly inside [minBandBps, maxBandBps]
  const peakEval = evaluateComputeBasketIndex(
    {
      nodeUptimeSlaBps: 10_000n,
      relayUtilBps: 10_000n,
      storageUtilBps: 10_000n,
      bandwidthUtilBps: 10_000n,
      swapFeeVelocityBps: 25_000n,
      escrowFeeVelocityBps: 25_000n,
    },
    basketCfg
  );
  assert.ok(peakEval.clampedIndexBps <= basketCfg.maxBandBps);
  const floorEval = evaluateComputeBasketIndex(
    {
      nodeUptimeSlaBps: 5_000n,
      relayUtilBps: 1_000n,
      storageUtilBps: 1_000n,
      bandwidthUtilBps: 1_000n,
      swapFeeVelocityBps: 1_000n,
      escrowFeeVelocityBps: 1_000n,
    },
    basketCfg
  );
  assert.ok(floorEval.clampedIndexBps >= basketCfg.minBandBps);

  // 7. Break condition exactness: at goldPiBreakUsdE7 - 1, CR < 1.0000
  const breaks = computeExactBreakConditions(config);
  for (const tier of breaks.tiers) {
    const liabilityAtStart = computeGoldLiabilityPiStroops(
      config.initialCirculatingMbzrSubunits,
      config.xauUsdE7,
      config.piUsdE7
    );
    const vaultAtTier =
      (liabilityAtStart * tier.initialCrBps) / BPS_DENOMINATOR;
    const liabilityBelowBreak = computeGoldLiabilityPiStroops(
      config.initialCirculatingMbzrSubunits,
      config.xauUsdE7,
      tier.goldPiBreakUsdE7 - 10n
    );
    const crBelowBreak =
      (vaultAtTier * BPS_DENOMINATOR) / liabilityBelowBreak;
    assert.ok(
      crBelowBreak < MIN_COLLATERAL_RATIO_BPS,
      `Expected CR < 1.0 below break Pi price for tier ${tier.initialCrBps.toString()}`
    );
  }
}

function padRight(str: string, width: number): string {
  return str.length >= width ? str : str + " ".repeat(width - str.length);
}

function padLeft(str: string, width: number): string {
  return str.length >= width ? str : " ".repeat(width - str.length) + str;
}

function printDivider(char = "=", width = 118): void {
  console.log(char.repeat(width));
}

function main(): void {
  const opts = parseCliArgs(process.argv.slice(2));
  const xauUsdE7 = parseDecimalTo7Decimals(opts.xauUsdStr);
  const piUsdE7 = parseDecimalTo7Decimals(opts.piUsdStr);

  const overrides: Partial<FeasibilitySimConfig> = {
    xauUsdE7,
    piUsdE7,
    initialCollateralRatioBps: opts.initialCrBps,
    initialCirculatingMbzrSubunits: opts.circulatingMbzrWhole * SUBUNITS_PER_MBZR,
  };

  const cfg = createDefaultFeasibilityConfig(overrides);
  runMathSelfChecks(cfg);
  const report = runFullFeasibilitySuite(overrides);

  if (opts.jsonMode) {
    const jsonText = JSON.stringify(
      report,
      (_key, value) => (typeof value === "bigint" ? value.toString() : value),
      2
    );
    console.log(jsonText);
    return;
  }

  const usdPerMg = computeUsdPerMgGoldE7(cfg.xauUsdE7);
  const parityPiUsd = computeGoldParityPiUsdE7(cfg.xauUsdE7);

  printDivider("=");
  console.log("BAZAAR REPUBLIC — TESTNET-ONLY GOLD PEG & PI-COMPUTE BASKET FEASIBILITY SIMULATOR");
  console.log(`Scope: ${report.scope} | Mainnet Constants & Routes: UNTOUCHED`);
  printDivider("=");
  console.log(
    `Inputs: XAU/USD = ${formatUsdE7(cfg.xauUsdE7, 2)}/oz (${formatUsdE7(usdPerMg, 7)}/mg) | ` +
      `Base Pi/USD = ${formatUsdE7(cfg.piUsdE7, 4)} | ` +
      `Gold-Parity Pi/USD (1 mg = 0.001 Pi) = ${formatUsdE7(parityPiUsd, 4)}`
  );
  console.log(
    `Initial State: Circulating = ${formatScaled7(cfg.initialCirculatingMbzrSubunits, 0)} mBZR (10.00% of 1B cap) | ` +
      `Initial CR = ${formatRatioBps(cfg.initialCollateralRatioBps)} | ` +
      `Swap Fee = ${cfg.swapFeeBps.toString()} bps | Melt Tariff = ${cfg.meltTariffBps.toString()} bps | POL Share = ${formatBpsPct(cfg.polFeeShareBps)}`
  );
  console.log(
    `Pi-Compute Basket Weights: Uptime/SLA ${formatBpsPct(cfg.computeBasket.uptimeWeightBps)}, ` +
      `Relay/Storage/BW ${formatBpsPct(cfg.computeBasket.infraUtilWeightBps)}, ` +
      `Swap/Escrow Fee Vel ${formatBpsPct(cfg.computeBasket.feeVelocityWeightBps)} | ` +
      `Corridor [${formatRatioBps(cfg.computeBasket.minBandBps)}, ${formatRatioBps(cfg.computeBasket.maxBandBps)}], Step +/-${cfg.computeBasket.maxDailyStepBps.toString()} bps/d`
  );

  // -------------------------------------------------------------------------
  // SECTION 1: Pi Reference Price Sensitivity (1 mBZR = 1 mg XAU)
  // -------------------------------------------------------------------------
  console.log("\n[1] PI REFERENCE PRICE SENSITIVITY (mBZR = 1 mg XAU @ " + formatUsdE7(cfg.xauUsdE7, 2) + "/oz)");
  printDivider("-");
  const vaultColHeader = `Vault Pi (${formatRatioBps(cfg.initialCollateralRatioBps)})`;
  console.log(
    [
      padRight("Pi/USD", 12),
      padLeft("Pi / mBZR", 15),
      padLeft("mBZR / Pi", 15),
      padLeft("vs 1:1000", 11),
      padLeft(vaultColHeader, 22),
      padLeft("1B Cap Pi Required", 22),
      padLeft("110k Pi Vault CR", 17),
    ].join(" | ")
  );
  printDivider("-");

  for (const row of report.sensitivityMatrix) {
    console.log(
      [
        padRight(formatUsdE7(row.piUsdE7, 4), 12),
        padLeft(format7Decimals(row.goldPiStroopsPerMbzr), 15),
        padLeft(formatScaled7(row.goldMbzrSubunitsPerPi, 4), 15),
        padLeft(formatRatioBps(row.rateMultipleVsBaselineBps), 11),
        padLeft(formatScaled7(row.requiredVaultPiFor100MAtCr110Stroops, 2), 22),
        padLeft(formatScaled7(row.implied1BCapPiStroops, 2), 22),
        padLeft(formatRatioBps(row.brownfield110kPiVaultCrBps), 17),
      ].join(" | ")
    );
  }

  // Also show XAU/USD Spot Sweep at Base Pi/USD
  console.log("\n[1b] XAU/USD SPOT SENSITIVITY (@ Base Pi/USD = " + formatUsdE7(cfg.piUsdE7, 4) + ")");
  printDivider("-");
  console.log(
    [
      padRight("XAU/USD", 12),
      padLeft("USD / mg XAU", 15),
      padLeft("Pi / mBZR", 15),
      padLeft("mBZR / Pi", 14),
      padLeft("Parity Pi/USD", 15),
      padLeft("1B Cap Pi Required", 22),
      padLeft("1B Cap USD Value", 18),
    ].join(" | ")
  );
  printDivider("-");
  for (const spotXau of cfg.xauSpotScenariosUsdE7) {
    const mgUsd = computeUsdPerMgGoldE7(spotXau);
    const rate = computeGoldImpliedPiStroopsPerMbzr(spotXau, cfg.piUsdE7);
    const inv = computeGoldMbzrSubunitsPerPi(spotXau, cfg.piUsdE7);
    const par = computeGoldParityPiUsdE7(spotXau);
    const capPi = computeGoldLiabilityPiStroops(
      MAX_SUPPLY_MBZR_SUBUNITS,
      spotXau,
      cfg.piUsdE7
    );
    const capUsd = (capPi * cfg.piUsdE7) / STROOPS_PER_PI;
    console.log(
      [
        padRight(formatUsdE7(spotXau, 2), 12),
        padLeft(formatUsdE7(mgUsd, 7), 15),
        padLeft(format7Decimals(rate), 15),
        padLeft(formatScaled7(inv, 4), 14),
        padLeft(formatUsdE7(par, 4), 15),
        padLeft(formatScaled7(capPi, 2), 22),
        padLeft(formatUsdE7(capUsd, 0), 18),
      ].join(" | ")
    );
  }

  // -------------------------------------------------------------------------
  // SECTION 2: 30 / 60 / 90-Day Comparative Matrix (All 3 Models x 3 Regimes)
  // -------------------------------------------------------------------------
  console.log("\n[2] 30 / 60 / 90-DAY SCENARIO COMPARISON (NORMAL, VOLATILITY_SPIKE, ORACLE_STALE — NO CB)");
  printDivider("-");
  console.log(
    [
      padRight("Win", 4),
      padRight("Regime", 16),
      padRight("Model", 17),
      padLeft("End Pi/mBZR", 12),
      padLeft("Min CR", 8),
      padLeft("End CR", 8),
      padLeft("CR<1 d", 6),
      padLeft("Peak Deficit Pi", 17),
      padLeft("Arb Drain Pi", 14),
      padLeft("Peak 1B Cap Pi", 16),
    ].join(" | ")
  );
  printDivider("-");

  const shortModel = (m: string): string => {
    if (m === "BASELINE_PI_PEG") return "Baseline 1:1000";
    if (m === "GOLD_1MG_PEG") return "Gold 1mg XAU";
    return "Pi-Compute Bskt";
  };

  for (const r of report.runs) {
    console.log(
      [
        padRight(`${r.windowDays}d`, 4),
        padRight(r.regime, 16),
        padRight(shortModel(r.model), 17),
        padLeft(format7Decimals(r.endPiStroopsPerMbzr), 12),
        padLeft(formatRatioBps(r.minTrueCrBps), 8),
        padLeft(formatRatioBps(r.endTrueCrBps), 8),
        padLeft(r.daysBelowCr1.toString(), 6),
        padLeft(formatScaled7(r.peakCollateralDeficitPiStroops, 2), 17),
        padLeft(formatScaled7(r.cumulativeToxicArbDrainPiStroops, 2), 14),
        padLeft(formatScaled7(r.peakImplied1BCapPiStroops, 0), 16),
      ].join(" | ")
    );
  }

  // -------------------------------------------------------------------------
  // SECTION 2b: ORACLE_STALE With 24h Circuit Breaker Comparison
  // -------------------------------------------------------------------------
  console.log("\n[2b] ORACLE_STALE WITH 24h STALENESS CIRCUIT BREAKER ENABLED");
  printDivider("-");
  console.log(
    [
      padRight("Win", 4),
      padRight("Model", 17),
      padLeft("CB Halt d", 9),
      padLeft("Min True CR", 11),
      padLeft("End True CR", 11),
      padLeft("CR<1 d", 7),
      padLeft("Peak Deficit Pi", 18),
      padLeft("Arb Drain Pi", 15),
    ].join(" | ")
  );
  printDivider("-");
  for (const r of report.oracleCircuitBreakerComparison) {
    console.log(
      [
        padRight(`${r.windowDays}d`, 4),
        padRight(shortModel(r.model), 17),
        padLeft(r.oracleCircuitBreakerDays.toString(), 9),
        padLeft(formatRatioBps(r.minTrueCrBps), 11),
        padLeft(formatRatioBps(r.endTrueCrBps), 11),
        padLeft(r.daysBelowCr1.toString(), 7),
        padLeft(formatScaled7(r.peakCollateralDeficitPiStroops, 2), 18),
        padLeft(formatScaled7(r.cumulativeToxicArbDrainPiStroops, 2), 15),
      ].join(" | ")
    );
  }

  // -------------------------------------------------------------------------
  // SECTION 3: Exact Break Conditions (CR < 1.0)
  // -------------------------------------------------------------------------
  const brk = report.breakConditions;
  console.log("\n[3] EXACT BREAK CONDITIONS (CR < 1.0000 SOLVENCY BREACH THRESHOLDS)");
  printDivider("-");
  console.log(
    `Brownfield Existing 110,000 Pi Vault (100M mBZR) switched to 1 mg XAU: ` +
      `Immediate CR = ${formatRatioBps(brk.brownfieldExisting110kPiVaultCrUnderGoldBps)} ` +
      `(Deficit = ${formatScaled7(brk.brownfieldDeficitPiStroopsUnderGold, 2)} Pi)`
  );
  console.log(
    `Oracle Staleness Arbitrage Triggers: Mint Arb > ${brk.oracleStaleMintArbTriggerBps.toString()} bps lag | ` +
      `Melt Arb > ${brk.oracleStaleMeltArbTriggerBps.toString()} bps lag`
  );
  printDivider("-");
  console.log(
    [
      padRight("Init CR", 9),
      padLeft("Gold Max Pi Drop", 17),
      padLeft("Pi Break $", 11),
      padLeft("Gold Max XAU+", 14),
      padLeft("XAU Break $", 13),
      padLeft("Pi Drop @ XAU+15%", 18),
      padLeft("Basket Breaks?", 15),
      padLeft("Baseline?", 10),
    ].join(" | ")
  );
  printDivider("-");
  for (const t of brk.tiers) {
    const basketNote = t.computeBasketCanBreakCorridor
      ? `YES (${t.computeBasketMinDaysToBreakAtStepLimit}d+)`
      : "NO (Capped)";
    const jointDropStr =
      t.goldJointBreakPiDropGivenXauPlus15PctBps === 0n
        ? "ALREADY BROKEN"
        : `-${formatBpsPct(t.goldJointBreakPiDropGivenXauPlus15PctBps)}`;
    console.log(
      [
        padRight(formatRatioBps(t.initialCrBps), 9),
        padLeft(`-${formatBpsPct(t.goldMaxPiDropBps)}`, 17),
        padLeft(formatUsdE7(t.goldPiBreakUsdE7, 4), 11),
        padLeft(`+${formatBpsPct(t.goldMaxXauRiseBps)}`, 14),
        padLeft(formatUsdE7(t.goldXauBreakUsdE7, 2), 13),
        padLeft(jointDropStr, 18),
        padLeft(basketNote, 15),
        padLeft(t.baselineCanBreakFromMarketShock ? "YES" : "NO", 10),
      ].join(" | ")
    );
  }

  // -------------------------------------------------------------------------
  // SECTION 4: Concise Oracle & Compliance Recommendation Table
  // -------------------------------------------------------------------------
  console.log("\n[4] ORACLE & COMPLIANCE TRADE-OFF RECOMMENDATION SUMMARY");
  printDivider("-");
  for (const row of report.recommendationTable) {
    console.log(`* ${row.dimension}:`);
    console.log(`    - Baseline (1:1,000) : ${row.baselinePiPeg}`);
    console.log(`    - Gold (1 mg XAU)    : ${row.gold1MgPeg}`);
    console.log(`    - Pi-Compute Basket  : ${row.piComputeBasket}`);
  }

  printDivider("=");
  console.log("ALL SELF-CHECKS PASSED & TESTNET FEASIBILITY SIMULATION COMPLETE.");
}

main();
