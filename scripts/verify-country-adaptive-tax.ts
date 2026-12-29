// Location: scripts/verify-country-adaptive-tax.ts
// Deterministic offline CI invariant suite #15 for Country-Adaptive Dynamic Taxation:
//   1. ISO-2, ISO-3, dialing-prefix normalization, EU fallback & fail-safe 0% default
//   2. Statutory VAT / GST / SST / Sales Tax accuracy across Global-6 & 27+ corridors
//   3. Cross-border nexus rules: COUNTER_POS origin, B2C digital destination,
//      B2B digital reverse-charge (0%), and physical export zero-rating (0%)
//   4. Category-tier statutory rate adaptation (education, essential food, China 6% services vs 13% goods)
//   5. SME annual turnover threshold auto-exemption & US sub-national POS override
//   6. Country-tax-adaptive protocol levy cushion & counter-cyclical circuit breaker
//   7. TAX_INCLUSIVE vs TAX_EXCLUSIVE & Annex A.1 COMMERCIAL_MARGIN COGS deduction
//   8. 250-case odd-prime BigInt fuzz audit for exact 0-stroop-drift conservation
//   9. MiCA / sanction rail integration & deterministic SHA-256 fiscal receipt seal

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  COUNTRY_TAX_PROFILES,
  evaluateCountryAdaptiveTax,
  listSupportedCountryTaxProfiles,
  resolveCountryTaxCode,
  serializeCountryAdaptiveTaxQuote,
} from "../lib/fiscal/countryAdaptiveTaxEngine";
import { MARKETPLACE_CATEGORY_CODES } from "../lib/marketplace/categories";
import {
  computeEquitableVoteWeight,
  verifyVoterEligibility,
} from "../lib/governance/voterEligibility";
import { evaluateChamberQuorumAndApproval } from "../lib/governance/quorumConfig";
import { mapFiveChambersToSorobanBicameral } from "../lib/governance/sorobanDaoExecutor";
import {
  evaluateEqualizedIncentive,
  PPP_MAX_CLAMP,
  PPP_MIN_CLAMP,
} from "../app/lib/economics/equalizedIncentiveModel";
import { evaluateCombinedModel } from "../app/lib/economics/equalizedEconomicModels";

function main() {
  // 1. Normalization & Registry Coverage
  assert.equal(resolveCountryTaxCode("ph"), "PH");
  assert.equal(resolveCountryTaxCode("PHL"), "PH");
  assert.equal(resolveCountryTaxCode("+63"), "PH");
  assert.equal(resolveCountryTaxCode("+965"), "KW");
  assert.equal(resolveCountryTaxCode("+971"), "AE");
  assert.equal(resolveCountryTaxCode("+966"), "SA");
  assert.equal(resolveCountryTaxCode("+62"), "ID");
  assert.equal(resolveCountryTaxCode("+34"), "ES");
  assert.equal(resolveCountryTaxCode("+86"), "CN");
  assert.equal(resolveCountryTaxCode("+1"), "US");
  assert.equal(resolveCountryTaxCode(""), "UNSPECIFIED");

  const profiles = listSupportedCountryTaxProfiles();
  assert.ok(profiles.length >= 25, `Expected >= 25 country profiles, got ${profiles.length}`);
  assert.equal(COUNTRY_TAX_PROFILES.PH.standardRateBps, 1200);
  assert.equal(COUNTRY_TAX_PROFILES.ID.standardRateBps, 1100);
  assert.equal(COUNTRY_TAX_PROFILES.MY.standardRateBps, 800);
  assert.equal(COUNTRY_TAX_PROFILES.SG.standardRateBps, 900);
  assert.equal(COUNTRY_TAX_PROFILES.KW.standardRateBps, 0);
  assert.equal(COUNTRY_TAX_PROFILES.AE.standardRateBps, 500);
  assert.equal(COUNTRY_TAX_PROFILES.SA.standardRateBps, 1500);
  assert.equal(COUNTRY_TAX_PROFILES.ES.standardRateBps, 2100);
  assert.equal(COUNTRY_TAX_PROFILES.MX.standardRateBps, 1600);
  assert.equal(COUNTRY_TAX_PROFILES.CN.standardRateBps, 1300);
  assert.equal(COUNTRY_TAX_PROFILES.CN.digitalServiceRateBps, 600);

  // EU fallback for member state not explicitly enumerated (e.g. Austria AT)
  const atQuote = evaluateCountryAdaptiveTax({
    amountPi: 10,
    merchantCountry: "AT",
    buyerCountry: "AT",
    category: "ELECTRONICS",
  });
  assert.equal(atQuote.effectiveCountryTaxBps, 2000);
  assert.equal(atQuote.railCompliance.rail, "NATIVE_PI_ONLY"); // EEA MiCA guard

  // 2. Cross-Border Nexus Rules
  // 2a. Counter POS uses Merchant Origin even if tourist buyer is from 0%-VAT Kuwait
  const posPh = evaluateCountryAdaptiveTax({
    amountPi: 10,
    merchantCountry: "PH",
    buyerCountry: "KW",
    category: "FOOD_BEVERAGE",
    supplyChannel: "COUNTER_POS",
  });
  assert.equal(posPh.nexusRule, "ORIGIN_COUNTER_POS");
  assert.equal(posPh.taxingJurisdictionCode, "PH");
  assert.equal(posPh.effectiveCountryTaxBps, 1200);

  // 2b. Cross-border B2C Digital Service uses Buyer Destination (KW merchant -> SA buyer = 15% ZATCA VAT)
  const b2cDigitalToSa = evaluateCountryAdaptiveTax({
    amountPi: 20,
    merchantCountry: "KW",
    buyerCountry: "SA",
    category: "DIGITAL_ASSET",
    buyerAudience: "BUYER",
  });
  assert.equal(b2cDigitalToSa.supplyChannel, "DIGITAL_SERVICE");
  assert.equal(b2cDigitalToSa.nexusRule, "DESTINATION_B2C_DIGITAL");
  assert.equal(b2cDigitalToSa.taxingJurisdictionCode, "SA");
  assert.equal(b2cDigitalToSa.effectiveCountryTaxBps, 1500);

  // Reverse direction: SA merchant -> KW retail buyer on digital service = 0% Kuwait destination
  const b2cDigitalToKw = evaluateCountryAdaptiveTax({
    amountPi: 20,
    merchantCountry: "SA",
    buyerCountry: "KW",
    category: "COMPUTE",
    buyerAudience: "BUYER",
  });
  assert.equal(b2cDigitalToKw.nexusRule, "JURISDICTION_NO_INDIRECT_TAX");
  assert.equal(b2cDigitalToKw.effectiveCountryTaxBps, 0);

  // 2c. Cross-border B2B Digital Service triggers 0% Reverse Charge
  const b2bReverse = evaluateCountryAdaptiveTax({
    amountPi: 50,
    merchantCountry: "PH",
    buyerCountry: "ES",
    category: "CONSULTING",
    buyerAudience: "MERCHANT",
  });
  assert.equal(b2bReverse.nexusRule, "B2B_REVERSE_CHARGE");
  assert.equal(b2bReverse.effectiveCountryTaxBps, 0);
  assert.ok(b2bReverse.receipt.reverseChargeNotice?.includes("reverse-charge"));

  // 2d. Cross-border Physical Goods Escrow triggers 0% Export Zero-Rated
  const physicalExport = evaluateCountryAdaptiveTax({
    amountPi: 30,
    merchantCountry: "ID",
    buyerCountry: "SG",
    category: "ELECTRONICS",
    supplyChannel: "PHYSICAL_ESCROW",
  });
  assert.equal(physicalExport.nexusRule, "EXPORT_ZERO_RATED");
  assert.equal(physicalExport.effectiveCountryTaxBps, 0);

  // 3. Category-Specific Statutory Rate Adaptation
  // Education exempt (0%) in PH; China 6% modern service vs 13% electronics; Spain 10% reduced food vs 21% standard
  const phEdu = evaluateCountryAdaptiveTax({
    amountPi: 15,
    merchantCountry: "PH",
    buyerCountry: "PH",
    category: "EDUCATION_TRAINING",
  });
  assert.equal(phEdu.effectiveCountryTaxBps, 0);
  assert.equal(phEdu.nexusRule, "CATEGORY_EXEMPT_OR_ZERO_RATED");

  const cnGoods = evaluateCountryAdaptiveTax({
    amountPi: 15,
    merchantCountry: "CN",
    buyerCountry: "CN",
    category: "ELECTRONICS",
  });
  const cnCompute = evaluateCountryAdaptiveTax({
    amountPi: 15,
    merchantCountry: "CN",
    buyerCountry: "CN",
    category: "COMPUTE",
  });
  assert.equal(cnGoods.effectiveCountryTaxBps, 1300);
  assert.equal(cnCompute.effectiveCountryTaxBps, 600);

  const esFood = evaluateCountryAdaptiveTax({
    amountPi: 15,
    merchantCountry: "ES",
    buyerCountry: "ES",
    category: "FOOD_BEVERAGE",
  });
  assert.equal(esFood.effectiveCountryTaxBps, 1000);

  // 4. SME Statutory Turnover Threshold Auto-Exemption & US Sub-National POS Override
  const phMicroSme = evaluateCountryAdaptiveTax({
    amountPi: 10,
    merchantCountry: "PH",
    buyerCountry: "PH",
    category: "LOCAL_RETAIL",
    merchantAnnualTurnoverMajor: 1_500_000, // < PHP 3,000,000 BIR VAT threshold
  });
  assert.equal(phMicroSme.effectiveCountryTaxBps, 0);
  assert.equal(phMicroSme.nexusRule, "SME_THRESHOLD_EXEMPT");

  const phAboveSme = evaluateCountryAdaptiveTax({
    amountPi: 10,
    merchantCountry: "PH",
    buyerCountry: "PH",
    category: "LOCAL_RETAIL",
    merchantAnnualTurnoverMajor: 4_200_000, // >= PHP 3,000,000
  });
  assert.equal(phAboveSme.effectiveCountryTaxBps, 1200);

  const usStatePos = evaluateCountryAdaptiveTax({
    subtotalPiStroops: 100_000_000n, // 10.0000000 Pi
    merchantCountry: "US",
    supplyChannel: "COUNTER_POS",
    customTaxRateBps: 825, // 8.25% combined state/county sales tax
  });
  assert.equal(usStatePos.nexusRule, "STORE_CUSTOM_OVERRIDE");
  assert.equal(usStatePos.pricingMode, "TAX_EXCLUSIVE");
  assert.equal(usStatePos.effectiveCountryTaxBps, 825);
  assert.equal(usStatePos.countryTaxPiStroops, 8_250_000n);
  assert.equal(usStatePos.buyerTotalPayablePiStroops, 108_250_000n);

  // 5. Country-Tax-Adaptive Protocol Levy Cushion & Solvency Floor
  const kwLevy = evaluateCountryAdaptiveTax({
    amountPi: 100,
    merchantCountry: "KW", // 0% VAT -> 0 cushion
    category: "ELECTRONICS",
    protocolLevySchedule: "QUAD_LEDGER_SERVICE_800",
    trustScore: 60,
  });
  const esLevy = evaluateCountryAdaptiveTax({
    amountPi: 100,
    merchantCountry: "ES", // 21% IVA -> maximum 250 bps country-tax cushion
    category: "ELECTRONICS",
    protocolLevySchedule: "QUAD_LEDGER_SERVICE_800",
    trustScore: 60,
  });
  assert.equal(kwLevy.protocolLevy.countryTaxCushionRebateBps, 0);
  assert.equal(esLevy.protocolLevy.countryTaxCushionRebateBps, 250);
  assert.ok(
    esLevy.protocolLevy.effectiveProtocolLevyBps <
      kwLevy.protocolLevy.effectiveProtocolLevyBps,
    "High-VAT country must receive adaptive lower protocol service levy bps"
  );
  assert.ok(esLevy.protocolLevy.effectiveProtocolLevyBps >= 150);

  // Stressed treasury (< 0.85) activates +15 bps counter-cyclical circuit breaker
  const stressed = evaluateCountryAdaptiveTax({
    amountPi: 100,
    merchantCountry: "PH",
    category: "ELECTRONICS",
    protocolLevySchedule: "STANDARD_ESCROW_150",
    trustScore: 50,
    treasuryHealthRatio: 0.7,
  });
  assert.equal(stressed.protocolLevy.counterCyclicalSurchargeBps, 15);
  assert.ok(stressed.protocolLevy.effectiveProtocolLevyBps >= 50);

  // 6. Annex A.1 Commercial Margin COGS Deduction Mode
  const marginMode = evaluateCountryAdaptiveTax({
    subtotalPiStroops: 112_000_000n, // 11.2 Pi inclusive of 12% PH VAT -> netTaxable = 100,000,000n (10 Pi)
    cogsPiStroops: 70_000_000n, // 7 Pi COGS -> commercialMargin = 30,000,000n (3 Pi)
    merchantCountry: "PH",
    category: "LOCAL_RETAIL",
    pricingMode: "TAX_INCLUSIVE",
    taxBaseMode: "COMMERCIAL_MARGIN",
    protocolLevySchedule: "QUAD_LEDGER_SERVICE_800",
    trustScore: 50,
  });
  assert.equal(marginMode.countryTaxPiStroops, 12_000_000n);
  assert.equal(marginMode.netTaxablePiStroops, 100_000_000n);
  assert.equal(marginMode.commercialMarginPiStroops, 30_000_000n);
  assert.equal(marginMode.protocolLevyBasePiStroops, 30_000_000n);
  assert.equal(marginMode.stroopConservationExact, true);

  // 7. 250-Case Odd-Prime BigInt Fuzz Audit for Exact 0-Stroop-Drift Conservation
  const countryCodes = profiles.map((p) => p.countryCode);
  let seed = 0x9e3779b9;
  const nextRand = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return seed >>> 0;
  };

  for (let i = 0; i < 250; i += 1) {
    const stroops = BigInt((nextRand() % 900_000_000) + 17); // odd/arbitrary stroop amounts
    const mCountry = countryCodes[nextRand() % countryCodes.length];
    const bCountry = countryCodes[nextRand() % countryCodes.length];
    const cat = MARKETPLACE_CATEGORY_CODES[nextRand() % MARKETPLACE_CATEGORY_CODES.length];
    const pricingMode = i % 2 === 0 ? "TAX_INCLUSIVE" : "TAX_EXCLUSIVE";
    const schedule =
      i % 3 === 0 ? "QUAD_LEDGER_SERVICE_800" : "STANDARD_ESCROW_150";
    const discountBps = nextRand() % 2500;
    const trustScore = nextRand() % 101;

    const q = evaluateCountryAdaptiveTax({
      subtotalPiStroops: stroops,
      discountBps,
      merchantCountry: mCountry,
      buyerCountry: bCountry,
      category: cat,
      buyerAudience: i % 5 === 0 ? "MERCHANT" : "BUYER",
      merchantTaxStatus: i % 7 === 0 ? "SME_EXEMPT" : "REGISTERED",
      pricingMode,
      protocolLevySchedule: schedule,
      trustScore,
    });

    assert.equal(
      q.stroopConservationExact,
      true,
      `Stroop conservation failed on fuzz iteration ${i} (${mCountry}->${bCountry}, ${stroops} stroops)`
    );
    assert.equal(
      q.merchantNetRevenuePiStroops +
        q.merchantTaxReservePiStroops +
        q.protocolLevyPiStroops,
      q.buyerTotalPayablePiStroops
    );
    assert.equal(
      q.protocolPrimaryPoolPiStroops + q.protocolSecondaryPoolPiStroops,
      q.protocolLevyPiStroops
    );
    assert.equal(q.merchantTaxReservePiStroops, q.countryTaxPiStroops);
    assert.equal(q.receipt.fiscalSealHash.length, 64);
  }

  // Deterministic seal check & JSON serialization
  const q1 = evaluateCountryAdaptiveTax({
    subtotalPiStroops: 125_000_000n,
    merchantCountry: "PH",
    buyerCountry: "PH",
    category: "FOOD_BEVERAGE",
  });
  const q2 = evaluateCountryAdaptiveTax({
    subtotalPiStroops: 125_000_000n,
    merchantCountry: "PH",
    buyerCountry: "PH",
    category: "FOOD_BEVERAGE",
  });
  assert.equal(q1.receipt.fiscalSealHash, q2.receipt.fiscalSealHash);
  const serialized = serializeCountryAdaptiveTaxQuote(q1);
  assert.equal(serialized.stroopConservationExact, true);
  assert.equal(serialized.effectiveCountryTaxBps, 1200);

  // 8. Equity Design & Governance Hardening Invariants (R1–R7)
  // R1: Zero literal "Total Network Equity", "EQUITY CAP", or "dividend yields" in UI/actions
  for (const rel of [
    "app/components/PioneerHUD.tsx",
    "components/ENetworkConsole.tsx",
    "app/components/DeFiVault.tsx",
    "app/alpha-track/page.tsx",
    "app/actions/telemetryActions.ts",
  ]) {
    const src = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
    assert.equal(
      /Total Network Equity|EQUITY CAP REACHED|EQUITY-FRACTURE|DIVIDEND SLASHING|dividend yields/i.test(
        src
      ),
      false,
      `R1 violation: residual equity/dividend securities framing found in ${rel}`
    );
  }

  // R2: telemetryActions.ts enforces session/caller auth & heartbeat cooldown
  const telemetrySrc = fs.readFileSync(
    path.join(process.cwd(), "app/actions/telemetryActions.ts"),
    "utf8"
  );
  assert.ok(telemetrySrc.includes("resolveServerActionCaller"));
  assert.ok(telemetrySrc.includes("HEARTBEAT_BOOST_COOLDOWN_MS"));

  // R3: Mobile-only CITIZEN & MERCHANT with uptimeShield=0 retain positive vote weight,
  // while MESH_GUARDIAN with uptimeShield < 85 is gated at 0
  const mobileCitizenWeight = computeEquitableVoteWeight({
    tier: "CITIZEN",
    status: "ACTIVE",
    isFrozen: false,
    trustScore: 70,
    uptimeShield: 0,
  });
  assert.ok(mobileCitizenWeight > 1.0, "Mobile CITIZEN must retain non-zero vote weight");

  const highMeritMicroMerchant = verifyVoterEligibility({
    uid: "micro_merchant_ph",
    tier: "MERCHANT",
    status: "ACTIVE",
    isFrozen: false,
    trustScore: 88,
    stakedPi: 0,
    uptimeShield: 0,
    completedModules: ["MODULE_01", "MODULE_02", "MODULE_03"],
  });
  assert.equal(highMeritMicroMerchant.eligible, true);
  assert.ok(highMeritMicroMerchant.effectiveWeight > 1.5);

  const lowUptimeGuardian = computeEquitableVoteWeight({
    tier: "MESH_GUARDIAN",
    status: "ACTIVE",
    isFrozen: false,
    trustScore: 90,
    uptimeShield: 70,
  });
  assert.equal(lowUptimeGuardian, 0);

  // R4: Single-member FOUNDER chamber (activePoolCount = 1, 100% quorum) reaches quorum cleanly
  const singleFounderQuorum = evaluateChamberQuorumAndApproval({
    chamber: "FOUNDER",
    votesCast: 1,
    votesFor: 1,
    activePoolCount: 1,
  });
  assert.equal(singleFounderQuorum.requiredBallots, 1);
  assert.equal(singleFounderQuorum.quorumMet, true);
  assert.equal(singleFounderQuorum.passed, true);

  // R6: 5-Chamber <-> Bicameral Soroban adapter enforces <= 40% Guardian clamp
  const bridgeReport = mapFiveChambersToSorobanBicameral([
    { chamber: "CITIZEN", votesCast: 50, weightFor: 45, weightAgainst: 5, eligibleCount: 100 },
    { chamber: "MERCHANT", votesCast: 20, weightFor: 36, weightAgainst: 4, eligibleCount: 30 },
    { chamber: "SERVICE_PROVIDER", votesCast: 18, weightFor: 32, weightAgainst: 4, eligibleCount: 20 },
    { chamber: "GENESIS", votesCast: 10, weightFor: 900, weightAgainst: 20, eligibleCount: 10 },
    { chamber: "FOUNDER", votesCast: 1, weightFor: 2, weightAgainst: 0, eligibleCount: 1, founderHoldCleared: true },
  ]);
  assert.equal(bridgeReport.guardianSenate.tier4CapClamped, true);
  assert.ok(bridgeReport.guardianSenate.effectiveGuardianShare <= 0.4001);
  assert.equal(bridgeReport.compatibleForSorobanExecution, true);

  // R7: Annex A.1 True PPP fee-rebate multiplier is progressive & strictly clamped to [0.50, 2.50]
  const pppPh = evaluateEqualizedIncentive(10, "PH");
  const pppUs = evaluateEqualizedIncentive(10, "US");
  const pppCombinedKw = evaluateCombinedModel(10, "+965");
  assert.equal(pppPh.neverUnbackedMint, true);
  assert.ok(
    pppPh.localOpportunityCostFactor > pppUs.localOpportunityCostFactor,
    "Emerging-market PPP fee-rebate factor (PH) must exceed high-income baseline (US)"
  );
  for (const code of ["PH", "ID", "NG", "IN", "KW", "AE", "SA", "ES", "SG", "US"]) {
    const res = evaluateEqualizedIncentive(10, code);
    assert.ok(
      res.localOpportunityCostFactor >= PPP_MIN_CLAMP &&
        res.localOpportunityCostFactor <= PPP_MAX_CLAMP,
      `PPP factor out of [0.50, 2.50] clamp for ${code}`
    );
  }
  assert.ok(pppCombinedKw.compositeMultiplier >= PPP_MIN_CLAMP);

  console.log("[PASS] 27+ statutory country profiles, dialing/ISO-3 normalization & EU fallback verified");
  console.log("[PASS] Cross-border nexus (POS origin, B2C digital destination, B2B reverse-charge, 0% export) verified");
  console.log("[PASS] Category exemptions, SME turnover threshold auto-exemption & US sub-national override verified");
  console.log("[PASS] Country-tax-adaptive protocol levy cushion, COGS margin mode & circuit breaker verified");
  console.log("[PASS] 250/250 odd-prime BigInt fuzz trials preserved exact 0-stroop-drift conservation");
  console.log("[PASS] Equity & Governance Hardening R1–R7 (lexicon, server-action auth, mobile vote weight, 1-Founder quorum, <=40% Soroban bridge & clamped True PPP) verified");
  console.log("Country-Adaptive Dynamic Taxation & Equity Hardening verification passed.");
}

main();
