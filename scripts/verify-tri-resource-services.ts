// Location: scripts/verify-tri-resource-services.ts
// Deterministic offline Web3 Invariant Suite #19:
// Verifies Bazaar Republic's Tri-Resource Service Network (BTRSN v1) Engine (`lib/services/triResourceServiceEngine.ts`):
//   1. Structural & 10,000-bps split parity across all 6 Tri-Resource Pioneer Services
//   2. 120/120 odd-prime BigInt stroop fuzz trials across 6 services x 5 country tax regimes (0-stroop drift)
//   3. >= 92% SoloHost Node Uptime Shield & remote-service venue-fee reallocation to Pioneer Time
//   4. Personal Pioneer Resource Contribution Planner (zero unbacked inflation, DePIN POS waivers)
//   5. Ecosystem Macro Scale Simulator & Protocol v28 ledger capacity headroom

import assert from "node:assert/strict";
import {
  TRI_RESOURCE_SERVICE_CATALOG,
  evaluatePioneerResourceParticipation,
  quoteTriResourceServiceOrder,
  simulateTriResourceEcosystemScale,
} from "../lib/services/triResourceServiceEngine";

function run() {
  // 1. All 6 Tri-Resource Service Blueprints Sum to Exact 10,000 bps
  assert.equal(TRI_RESOURCE_SERVICE_CATALOG.length, 6);
  const ids = new Set<string>();
  for (const svc of TRI_RESOURCE_SERVICE_CATALOG) {
    ids.add(svc.id);
    const totalBps =
      svc.netSplitBps.pioneerTimeBps +
      svc.netSplitBps.nodeOperatorBps +
      svc.netSplitBps.merchantHubBps +
      svc.netSplitBps.protocolShieldBps;
    assert.equal(
      totalBps,
      10_000,
      `Service ${svc.id} netSplitBps must sum to 10,000 bps, got ${totalBps}`
    );
  }
  assert.equal(ids.size, 6);

  // 2. 120/120 Odd-Prime BigInt Stroop Fuzz Trials Across 6 Services x 5 Countries x 4 Amounts
  const countries = ["PH", "GB", "HU", "SG", "AE"];
  const primeStroops = [
    13_333_337n, // 1.3333337 Pi
    47_192_831n, // 4.7192831 Pi
    109_876_543n, // 10.9876543 Pi
    314_159_267n, // 31.4159267 Pi
  ];
  let trials = 0;

  for (const svc of TRI_RESOURCE_SERVICE_CATALOG) {
    for (const cc of countries) {
      for (const stroops of primeStroops) {
        const q = quoteTriResourceServiceOrder({
          serviceId: svc.id,
          subtotalPiStroops: stroops,
          countryCode: cc,
          nodeUptimePct: 96.5,
          usePhysicalMerchantHub: true,
        });
        assert.equal(
          q.stroopConservationExact,
          true,
          `Stroop drift on ${svc.id} in ${cc} for ${stroops}`
        );
        assert.equal(
          q.pioneerTimePayoutStroops +
            q.nodeOperatorPayoutStroops +
            q.merchantHubPayoutStroops +
            q.merchantTaxReserveStroops +
            q.protocolShieldFeeStroops,
          q.buyerTotalPayableStroops
        );
        assert.equal(q.zeroUnbackedInflation, true);
        trials += 1;
      }
    }
  }
  assert.equal(trials, 120);

  // 3. >= 92% SoloHost Node Uptime Shield & Remote-Service Venue Reallocation
  const healthyNodeQuote = quoteTriResourceServiceOrder({
    serviceId: "SOLOHOST_AI_VAULT_CLOUD",
    subtotalPiStroops: 100_000_000n, // 10 Pi
    countryCode: "AE", // 5% VAT
    nodeUptimePct: 97,
  });
  const degradedNodeQuote = quoteTriResourceServiceOrder({
    serviceId: "SOLOHOST_AI_VAULT_CLOUD",
    subtotalPiStroops: 100_000_000n,
    countryCode: "AE",
    nodeUptimePct: 86, // Below 92% shield
  });
  assert.equal(healthyNodeQuote.nodeUptimeShieldQualified, true);
  assert.equal(degradedNodeQuote.nodeUptimeShieldQualified, false);
  assert.ok(
    degradedNodeQuote.nodeOperatorPayoutStroops <
      healthyNodeQuote.nodeOperatorPayoutStroops,
    "Sub-92% uptime node must forfeit 50% compute fee to failover shield"
  );
  assert.equal(degradedNodeQuote.stroopConservationExact, true);

  // Remote Skill Time-Bank without physical cafe hub routes 10% venue fee to Pioneer Time
  const inPersonSkill = quoteTriResourceServiceOrder({
    serviceId: "PIONEER_SKILL_TIMEBANK_ESCROW",
    subtotalPiStroops: 120_000_000n,
    countryCode: "SG",
    usePhysicalMerchantHub: true,
  });
  const remoteSkill = quoteTriResourceServiceOrder({
    serviceId: "PIONEER_SKILL_TIMEBANK_ESCROW",
    subtotalPiStroops: 120_000_000n,
    countryCode: "SG",
    usePhysicalMerchantHub: false,
  });
  assert.equal(remoteSkill.merchantHubPayoutStroops, 0n);
  assert.ok(
    remoteSkill.pioneerTimePayoutStroops > inPersonSkill.pioneerTimePayoutStroops,
    "Remote skill delivery must credit unused physical hub share directly to the Skilled Pioneer"
  );
  assert.equal(remoteSkill.stroopConservationExact, true);

  // 4. Personal Pioneer Resource Contribution Planner Invariants
  const idlePlan = evaluatePioneerResourceParticipation({
    countryCode: "PH",
    weeklyPioneerHours: 0,
    timeSkillMode: "MICROWORK_RLHF_QA",
    runsDesktopNode: false,
    operatesMerchantCounter: false,
  });
  assert.equal(
    idlePlan.monthlyProjectedServiceEarningsPi.totalMonthlyEarnedPi,
    0,
    "Zero contributed resources must yield zero Pi (zero passive/unbacked inflation)"
  );

  const fullTriRolePlan = evaluatePioneerResourceParticipation({
    countryCode: "PH",
    weeklyPioneerHours: 8,
    timeSkillMode: "SKILLED_TIMEBANK",
    runsDesktopNode: true,
    nodeUptimePct: 96.4,
    nodeAllocatedStorageGb: 200,
    operatesMerchantCounter: true,
    dailyDropPointPackages: 12,
  });
  assert.equal(fullTriRolePlan.activeRoles.length, 3);
  assert.equal(
    fullTriRolePlan.monthlyProjectedServiceEarningsPi.merchantProSaasWaiverPct,
    100
  );
  assert.equal(
    fullTriRolePlan.monthlyProjectedServiceEarningsPi.realDemandBackedOnly,
    true
  );
  assert.ok(
    fullTriRolePlan.monthlyProjectedServiceEarningsPi.totalMonthlyEarnedPi > 400
  );

  // 5. Ecosystem Macro Scale Simulator & Protocol v28 Headroom
  const macro = simulateTriResourceEcosystemScale({
    activeSoloHostNodes: 15_000,
    activeMerchantDropPoints: 6_000,
    activeTimeContributors: 120_000,
    avgHoursPerContributorPerWeek: 3.5,
  });
  assert.equal(macro.monthlyEconomicFlowPi.collateralRatioFloorPreserved, true);
  assert.ok(macro.monthlyServiceCapacity.encryptedVaultStorageTb > 1_500);
  assert.ok(macro.monthlyEconomicFlowPi.grossRealServiceGmvPi > 5_000_000);
  assert.ok(
    macro.monthlyEconomicFlowPi.piMainnetLedgerCapacityLoadPct < 5,
    `Expected batched Protocol v28 load < 5%, got ${macro.monthlyEconomicFlowPi.piMainnetLedgerCapacityLoadPct}%`
  );

  const sumFlows =
    macro.monthlyEconomicFlowPi.paidToPioneersTimePi +
    macro.monthlyEconomicFlowPi.paidToMerchantHubsPi +
    macro.monthlyEconomicFlowPi.paidToNodeOperatorsPi +
    macro.monthlyEconomicFlowPi.protocolSovereignReserveInflowPi;
  assert.ok(
    Math.abs(sumFlows - macro.monthlyEconomicFlowPi.grossRealServiceGmvPi) < 0.05,
    "Macro service GMV distribution must conserve 100% of real service revenue"
  );

  console.log(
    `[PASS] Pi Tri-Resource Service Network Suite #19 verified: 6 services, 120/120 0-stroop-drift ` +
      `BigInt trials, >=92% Node Shield, Pioneer Time/Merchant planners & ${macro.monthlyEconomicFlowPi.piMainnetLedgerCapacityLoadPct}% Protocol v28 load.`
  );
}

run();
