// Location: scripts/verify-pi-ecosystem-retention.ts
// Deterministic offline Web3 Invariant Suite #16:
// Verifies Bazaar Republic's Pi Network Ecosystem Utility Pillars, Pioneer Retention Flywheel,
// Anti-Spam Pi Notification Center throttling, and RFC-004 Two-Stage Pi Subscription & DePIN Waiver Rail.

import assert from "node:assert/strict";
import {
  ECOSYSTEM_UTILITY_PLANS,
  MAINNET_PILOT_CAP_PI_STROOPS,
  STROOPS_PER_PI,
  SUBSCRIPTION_GRACE_PERIOD_MS,
  activateOrRenewSubscriptionPass,
  cancelSubscriptionPass,
  evaluateSubscriptionStatus,
  quoteEcosystemSubscription,
} from "../lib/billing/subscriptionRail";
import {
  BAZAAR_PI_UTILITY_PILLARS,
  CONSTITUTIONAL_MIN_PROTOCOL_FEE_BPS,
  MAX_WEEKLY_RETENTION_NOTIFICATIONS,
  STANDARD_PROTOCOL_FEE_BPS,
  evaluatePioneerRetentionFlywheel,
  simulateEcosystemRetentionImpact,
} from "../lib/retention/pioneerUtilityRetentionEngine";

function run() {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const NOW_MS = Date.UTC(2026, 11, 29, 12, 0, 0);

  // 1. Six Ecosystem Utility Pillars & Four RFC-004 Plans Structural Parity
  assert.equal(
    BAZAAR_PI_UTILITY_PILLARS.length,
    6,
    "Expected all 6 Pi Ecosystem Utility Pillars to be registered"
  );
  const pillarIds = new Set(BAZAAR_PI_UTILITY_PILLARS.map((p) => p.id));
  assert.equal(pillarIds.size, 6, "Pillar IDs must be strictly unique");
  for (const pillar of BAZAAR_PI_UTILITY_PILLARS) {
    assert.ok(pillar.title.length > 5);
    assert.ok(pillar.piPlatformFeaturesUsed.length >= 2);
    assert.ok(pillar.primaryRoute.startsWith("/"));
  }

  assert.equal(
    ECOSYSTEM_UTILITY_PLANS.COMMUNITY_FREE.baseMonthlyPiStroops,
    0n,
    "Community Pioneer Free tier must always cost 0 stroops"
  );
  assert.equal(
    ECOSYSTEM_UTILITY_PLANS.SOLOHOST_MERCHANT_PRO.supportsDePinUptimeWaiver,
    true,
    "SoloHost Merchant Pro must support DePIN uptime waivers"
  );
  assert.equal(
    ECOSYSTEM_UTILITY_PLANS.B2B_TRUST_API_PASS.supportsDePinUptimeWaiver,
    false,
    "B2B Trust API Pass does not apply residential DePIN uptime waivers"
  );

  // 2. RFC-004 Subscription Quoting: Bundle Discounts, DePIN Waivers, Mainnet Pilot Cap & Stage 2 Gate
  const freeQuote = quoteEcosystemSubscription({
    planId: "COMMUNITY_FREE",
    cycleDays: 30,
    network: "mainnet",
    railMode: "PREPAID_U2A_PASS",
    env: {},
  });
  assert.equal(freeQuote.allowed, true);
  assert.equal(freeQuote.netPayablePiStroops, 0n);

  // Testnet 90d (-10%) & 365d (-20%) bundle discounts on Merchant Pro (3.0 Pi/mo base)
  const q90NoNode = quoteEcosystemSubscription({
    planId: "SOLOHOST_MERCHANT_PRO",
    cycleDays: 90,
    network: "testnet",
    railMode: "PREPAID_U2A_PASS",
    solohostUptimePct: 80,
    env: {},
  });
  assert.equal(q90NoNode.allowed, true);
  assert.equal(q90NoNode.grossCyclePiStroops, 9n * STROOPS_PER_PI);
  assert.equal(q90NoNode.cycleBundleDiscountBps, 1000);
  assert.equal(q90NoNode.dePinUptimeWaiverPct, 0);
  assert.equal(q90NoNode.netPayablePiStroops, 81_000_000n); // 8.1 Pi

  // >= 92% SoloHost DePIN uptime grants 50% waiver
  const q90Shield92 = quoteEcosystemSubscription({
    planId: "SOLOHOST_MERCHANT_PRO",
    cycleDays: 90,
    network: "testnet",
    railMode: "PREPAID_U2A_PASS",
    solohostUptimePct: 93.4,
    env: {},
  });
  assert.equal(q90Shield92.dePinUptimeWaiverPct, 50);
  assert.equal(q90Shield92.netPayablePiStroops, 40_500_000n); // 4.05 Pi

  // >= 95% SoloHost DePIN uptime grants 100% free Merchant Pro waiver (0 stroops)
  const q365Shield95 = quoteEcosystemSubscription({
    planId: "SOLOHOST_MERCHANT_PRO",
    cycleDays: 365,
    network: "mainnet",
    railMode: "PREPAID_U2A_PASS",
    solohostUptimePct: 96.2,
    env: {},
  });
  assert.equal(q365Shield95.cycleBundleDiscountBps, 2000);
  assert.equal(q365Shield95.dePinUptimeWaiverPct, 100);
  assert.equal(q365Shield95.netPayablePiStroops, 0n);
  assert.equal(q365Shield95.mainnetPilotCapApplied, false);

  // Mainnet Stage 1 enforces 0.1 Pi (1,000,000 stroops) pilot safety cap pre-audit
  const mainnetPilotCapped = quoteEcosystemSubscription({
    planId: "B2B_TRUST_API_PASS",
    cycleDays: 30,
    network: "mainnet",
    railMode: "PREPAID_U2A_PASS",
    env: {},
  });
  assert.equal(mainnetPilotCapped.allowed, true);
  assert.equal(mainnetPilotCapped.mainnetPilotCapApplied, true);
  assert.equal(mainnetPilotCapped.netPayablePiStroops, MAINNET_PILOT_CAP_PI_STROOPS);

  // Mainnet Stage 2 ONCHAIN_SUBSCRIPTION fails closed unless ENABLE_MAINNET_ONCHAIN_SUBSCRIPTIONS="true"
  const mainnetOnchainBlocked = quoteEcosystemSubscription({
    planId: "SOLOHOST_MERCHANT_PRO",
    cycleDays: 30,
    network: "mainnet",
    railMode: "ONCHAIN_SUBSCRIPTION",
    env: { ENABLE_MAINNET_ONCHAIN_SUBSCRIPTIONS: "false" },
  });
  assert.equal(mainnetOnchainBlocked.allowed, false);
  assert.equal(
    mainnetOnchainBlocked.rejectionCode,
    "MAINNET_ONCHAIN_SUBSCRIPTIONS_GATED"
  );

  // 3. Subscription Lifecycle: Idempotency, Early-Renewal Preservation, 72h Grace, Cap Enforcement & 1-Tap Cancel
  const act1 = activateOrRenewSubscriptionPass({
    pioneerUid: "pio_merchant_01",
    planId: "SOLOHOST_MERCHANT_PRO",
    cycleDays: 30,
    railMode: "PREPAID_U2A_PASS",
    network: "mainnet",
    paymentId: "pay_u2a_001",
    nowMs: NOW_MS,
    solohostUptimePct: 0,
    env: {},
  });
  assert.equal(act1.ok, true);
  assert.equal(act1.chargedPiStroops, MAINNET_PILOT_CAP_PI_STROOPS);
  assert.equal(act1.record.currentPeriodEndMs, NOW_MS + 30 * DAY_MS);

  // Duplicate paymentId must be rejected idempotently
  const dupAttempt = activateOrRenewSubscriptionPass({
    existing: act1.record,
    pioneerUid: "pio_merchant_01",
    planId: "SOLOHOST_MERCHANT_PRO",
    cycleDays: 30,
    railMode: "PREPAID_U2A_PASS",
    network: "mainnet",
    paymentId: "pay_u2a_001",
    nowMs: NOW_MS + 1000,
    env: {},
  });
  assert.equal(dupAttempt.ok, false);
  assert.equal(dupAttempt.error, "DUPLICATE_PAYMENT_ID");

  // Early renewal 5 days before expiry extends from currentPeriodEndMs (zero paid days lost)
  const earlyRenew = activateOrRenewSubscriptionPass({
    existing: act1.record,
    pioneerUid: "pio_merchant_01",
    planId: "SOLOHOST_MERCHANT_PRO",
    cycleDays: 30,
    railMode: "PREPAID_U2A_PASS",
    network: "mainnet",
    paymentId: "pay_u2a_002",
    nowMs: NOW_MS + 25 * DAY_MS,
    env: {},
  });
  assert.equal(earlyRenew.ok, true);
  assert.equal(earlyRenew.record.currentPeriodEndMs, NOW_MS + 60 * DAY_MS);

  // Status transitions: ACTIVE -> GRACE_PERIOD (within 72h) -> EXPIRED (after 72h)
  const activeState = evaluateSubscriptionStatus(
    earlyRenew.record,
    NOW_MS + 59 * DAY_MS
  );
  assert.equal(activeState.status, "ACTIVE");
  assert.equal(activeState.entitlementsActive, true);

  const graceState = evaluateSubscriptionStatus(
    earlyRenew.record,
    earlyRenew.record.currentPeriodEndMs + 24 * 60 * 60 * 1000
  );
  assert.equal(graceState.status, "GRACE_PERIOD");
  assert.equal(graceState.entitlementsActive, true);

  const expiredState = evaluateSubscriptionStatus(
    earlyRenew.record,
    earlyRenew.record.currentPeriodEndMs + SUBSCRIPTION_GRACE_PERIOD_MS + 1
  );
  assert.equal(expiredState.status, "EXPIRED");
  assert.equal(expiredState.entitlementsActive, false);
  assert.deepEqual(
    expiredState.entitlements,
    ECOSYSTEM_UTILITY_PLANS.COMMUNITY_FREE.entitlements,
    "Expired passes fall back cleanly to Community Pioneer Free entitlements"
  );

  // Stage 2 Testnet user spending cap enforcement & 1-tap cancellation
  const overCapOnchain = activateOrRenewSubscriptionPass({
    pioneerUid: "pio_dev_02",
    planId: "B2B_TRUST_API_PASS", // 5.0 Pi on Testnet
    cycleDays: 30,
    railMode: "ONCHAIN_SUBSCRIPTION",
    network: "testnet",
    paymentId: "pay_sub_overcap",
    nowMs: NOW_MS,
    userCapPerCyclePiStroops: 2n * STROOPS_PER_PI, // 2.0 Pi cap < 5.0 Pi quote
    env: {},
  });
  assert.equal(overCapOnchain.ok, false);
  assert.equal(overCapOnchain.error, "EXCEEDS_USER_SPENDING_CAP");

  const validOnchain = activateOrRenewSubscriptionPass({
    pioneerUid: "pio_dev_02",
    planId: "B2B_TRUST_API_PASS",
    cycleDays: 30,
    railMode: "ONCHAIN_SUBSCRIPTION",
    network: "testnet",
    paymentId: "pay_sub_ok_1",
    nowMs: NOW_MS,
    userCapPerCyclePiStroops: 6n * STROOPS_PER_PI,
    env: {},
  });
  assert.equal(validOnchain.ok, true);

  const cancelled = cancelSubscriptionPass(validOnchain.record, NOW_MS + DAY_MS);
  const cancelledMidCycle = evaluateSubscriptionStatus(cancelled, NOW_MS + 10 * DAY_MS);
  assert.equal(cancelledMidCycle.status, "CANCELLED_PENDING_EXPIRY");
  assert.equal(
    cancelledMidCycle.entitlementsActive,
    true,
    "1-tap cancellation must preserve paid access through the end of the current cycle"
  );

  const blockedAutoRenew = activateOrRenewSubscriptionPass({
    existing: cancelled,
    pioneerUid: "pio_dev_02",
    planId: "B2B_TRUST_API_PASS",
    cycleDays: 30,
    railMode: "ONCHAIN_SUBSCRIPTION",
    network: "testnet",
    paymentId: "pay_sub_autorenew_blocked",
    nowMs: NOW_MS + 30 * DAY_MS,
    isAutoRenewalAttempt: true,
    env: {},
  });
  assert.equal(blockedAutoRenew.ok, false);
  assert.equal(blockedAutoRenew.error, "SUBSCRIPTION_CANCELLED_NO_AUTO_RENEW");

  // 4. Pioneer Retention Flywheel, Solvency-Safe Fee Rebates & Anti-Spam Pi Notification Center
  const dormantPioneer = evaluatePioneerRetentionFlywheel({
    uid: "pio_dormant_ph",
    daysSinceLastActive: 35,
    completedAcademyModules: 0,
    completedEscrowTrades: 0,
    verifiedReviewsSubmitted: 0,
    activeMerchantListings: 0,
    posOrdersSettled: 0,
    solohostUptimePct: 0,
    elderDisputesResolved: 0,
    hasPasskeyOrMultisigHardening: false,
    hasHeirContinuityConfigured: false,
    countryCode: "PH",
    trustScore: 50,
    notificationsSentLast7d: 0,
  });
  assert.equal(dormantPioneer.lifecycleStage, "AT_RISK_DORMANT");
  assert.equal(dormantPioneer.churnRiskBand, "DORMANT_AT_RISK");
  assert.equal(dormantPioneer.notificationPlan.shouldDispatch, true);
  assert.ok(dormantPioneer.notificationPlan.payload !== null);

  // Weekly anti-spam cap (<= 2 retention notifications / 7d) suppresses non-urgent pings
  const cappedNotification = evaluatePioneerRetentionFlywheel({
    uid: "pio_dormant_ph",
    daysSinceLastActive: 35,
    completedAcademyModules: 0,
    completedEscrowTrades: 0,
    verifiedReviewsSubmitted: 0,
    activeMerchantListings: 0,
    posOrdersSettled: 0,
    solohostUptimePct: 0,
    elderDisputesResolved: 0,
    hasPasskeyOrMultisigHardening: false,
    hasHeirContinuityConfigured: false,
    countryCode: "PH",
    notificationsSentLast7d: MAX_WEEKLY_RETENTION_NOTIFICATIONS,
    hasPendingEscrowAction: false,
  });
  assert.equal(cappedNotification.notificationPlan.shouldDispatch, false);
  assert.equal(
    cappedNotification.notificationPlan.suppressedReason,
    "WEEKLY_FREQUENCY_CAP_REACHED"
  );

  // Urgent pending 48h escrow inspection bypasses weekly retention cap so buyers never miss release window
  const urgentEscrowPing = evaluatePioneerRetentionFlywheel({
    uid: "pio_buyer_urgent",
    daysSinceLastActive: 1,
    completedAcademyModules: 2,
    completedEscrowTrades: 3,
    verifiedReviewsSubmitted: 2,
    activeMerchantListings: 0,
    posOrdersSettled: 0,
    solohostUptimePct: 0,
    elderDisputesResolved: 0,
    hasPasskeyOrMultisigHardening: true,
    hasHeirContinuityConfigured: false,
    countryCode: "ID",
    notificationsSentLast7d: MAX_WEEKLY_RETENTION_NOTIFICATIONS,
    hasPendingEscrowAction: true,
  });
  assert.equal(urgentEscrowPing.notificationPlan.shouldDispatch, true);
  assert.equal(urgentEscrowPing.notificationPlan.payload?.subroute, "/mesh/escrow");

  // Sovereign Steward / SoloHost operator earns fee rebates bounded strictly by 50 bps floor & 100% DePIN waiver
  const sovereignSteward = evaluatePioneerRetentionFlywheel({
    uid: "pio_steward_ng",
    daysSinceLastActive: 0,
    completedAcademyModules: 4,
    completedEscrowTrades: 40,
    verifiedReviewsSubmitted: 25,
    activeMerchantListings: 6,
    posOrdersSettled: 120,
    solohostUptimePct: 97.5,
    elderDisputesResolved: 8,
    hasPasskeyOrMultisigHardening: true,
    hasHeirContinuityConfigured: true,
    countryCode: "HU", // High 27% VAT triggers maximum country-tax cushion + loyalty rebate floor test
    trustScore: 96,
    notificationsSentLast7d: 0,
  });
  assert.equal(sovereignSteward.lifecycleStage, "SOVEREIGN_STEWARD");
  assert.equal(sovereignSteward.churnRiskBand, "LOW");
  assert.equal(sovereignSteward.loyaltyTier, "GENESIS_GUARDIAN");
  assert.equal(sovereignSteward.earnedBenefits.zeroUnbackedInflation, true);
  assert.equal(sovereignSteward.earnedBenefits.solohostMerchantProWaiverPct, 100);
  assert.equal(sovereignSteward.earnedBenefits.eligibleForA2uWorkPayouts, true);
  assert.ok(
    sovereignSteward.earnedBenefits.effectiveCommerceFeeBps >=
      CONSTITUTIONAL_MIN_PROTOCOL_FEE_BPS &&
      sovereignSteward.earnedBenefits.effectiveCommerceFeeBps <
        STANDARD_PROTOCOL_FEE_BPS,
    "Effective commerce fee must reflect earned rebate while never dropping below 50 bps constitutional solvency floor"
  );
  assert.equal(
    sovereignSteward.notificationPlan.shouldDispatch,
    false,
    "Active daily steward with no urgent escrow action must not receive spam pings"
  );

  // 5. 12-Month Ecosystem Cohort Retention Simulation Invariants
  const sim = simulateEcosystemRetentionImpact(1000, 12);
  assert.equal(sim.cohortSize, 1000);
  assert.equal(sim.horizonMonths, 12);
  assert.equal(sim.bazaarSixPillarFlywheel.collateralRatioFloorPreserved, true);
  assert.ok(
    sim.netRetentionLiftPctPoints.day90LiftPts > 25,
    `Expected >25 percentage-point Day-90 retention lift, got ${sim.netRetentionLiftPctPoints.day90LiftPts}`
  );
  assert.ok(
    sim.netRetentionLiftPctPoints.month12LiftPts > 30,
    `Expected >30 percentage-point Month-12 retention lift, got ${sim.netRetentionLiftPctPoints.month12LiftPts}`
  );
  assert.ok(
    sim.bazaarSixPillarFlywheel.merchantSurvivalPct >
      sim.paymentOnlyBaseline.merchantSurvivalPct + 35,
    "PiFest Merchant 12-month survival must substantially outperform payment-only baseline"
  );
  assert.ok(
    sim.netRetentionLiftPctPoints.velocityMultiplier > 2.5,
    `Expected >2.5x monthly Pi commerce velocity multiplier, got ${sim.netRetentionLiftPctPoints.velocityMultiplier}`
  );

  console.log(
    `[PASS] Pi Ecosystem Utility & Retention Suite #16 verified: 6 utility pillars, 4 RFC-004 plans, ` +
      `+${sim.netRetentionLiftPctPoints.day90LiftPts}pp Day-90 & +${sim.netRetentionLiftPctPoints.month12LiftPts}pp Month-12 retention lift ` +
      `(${sim.netRetentionLiftPctPoints.velocityMultiplier}x commerce velocity, CR >= 1.0000 preserved).`
  );
}

run();
