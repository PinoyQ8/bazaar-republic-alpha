// Location: lib/retention/pioneerUtilityRetentionEngine.ts
// Deterministic Pi Network Ecosystem Utility & Pioneer Retention Flywheel Engine.
//
// Solves Pi Network's core Open Network challenge — converting post-KYC / post-migration
// Pioneers from passive wallet holders into active, retained buyers, PiFest local merchants,
// SoloHost DePIN node operators, civic jurors, and B2B ecosystem app partners — while
// strictly obeying Pi Platform guidelines & Bazaar Republic solvency invariants:
//   - Zero 24-word passphrase custody (Pi SDK Sign-In + WebAuthn/Knox passkeys + RFC-002 multisig)
//   - Zero unbacked token inflation or passive APR promises (`CR >= 1.0000`, real fee rebates & A2U work payouts only)
//   - Anti-spam Pi Notification Center (`POST /v2/in_app_notifications/notify`) throttling (<= 2 retention pings / 7d)

import { computeClampedTruePppMultiplier } from "@/app/lib/economics/equalizedIncentiveModel";
import {
  ECOSYSTEM_UTILITY_PLANS,
  resolveDePinUptimeWaiverPct,
  type EcosystemPlanId,
} from "@/lib/billing/subscriptionRail";
import {
  evaluateCountryAdaptiveTax,
  resolveCountryTaxCode,
} from "@/lib/fiscal/countryAdaptiveTaxEngine";

export const MAX_WEEKLY_RETENTION_NOTIFICATIONS = 2;
export const CONSTITUTIONAL_MIN_PROTOCOL_FEE_BPS = 50; // 0.50% floor
export const STANDARD_PROTOCOL_FEE_BPS = 150; // 1.50% baseline

export type PiPlatformFeatureId =
  | "authentication"
  | "pi-sign-in"
  | "payments-u2a"
  | "payments-a2u"
  | "subscriptions"
  | "in-app-notifications"
  | "native-share-dialog"
  | "chat-rooms"
  | "custom-tokens-pi-toml"
  | "ads-academy-only";

export type EcosystemUtilityPillarId =
  | "SAFE_COMMERCE_ESCROW"
  | "PIFEST_LOCAL_POS_SUPPLY"
  | "REAL_REVENUE_LOYALTY_A2U"
  | "SOLOHOST_DEPIN_WAIVER"
  | "B2B_ECOSYSTEM_TRUST_API"
  | "PASSKEY_PQC_CONTINUITY";

export interface EcosystemUtilityPillarSpec {
  id: EcosystemUtilityPillarId;
  title: string;
  piEcosystemProblemSolved: string;
  bazaarUtilityProvided: string;
  pioneerRetentionMechanism: string;
  piPlatformFeaturesUsed: readonly PiPlatformFeatureId[];
  primaryRoute: string;
}

export const BAZAAR_PI_UTILITY_PILLARS: readonly EcosystemUtilityPillarSpec[] = [
  {
    id: "SAFE_COMMERCE_ESCROW",
    title: "1. Trustless 48h Escrow & 5-Elder Dispute Protection",
    piEcosystemProblemSolved:
      "Post-migration Pioneers hesitate to spend real Pi with unfamiliar sellers due to irreversible P2P transfer risk.",
    bazaarUtilityProvided:
      "Non-custodial 48h post-delivery inspection escrow, order-scoped evidence chat, verified post-release reviews, and 5-Elder VRF arbitration.",
    pioneerRetentionMechanism:
      "Eliminates buyer remorse; repeat protected trades build TrustScore and unlock lower protocol fees.",
    piPlatformFeaturesUsed: [
      "authentication",
      "payments-u2a",
      "payments-a2u",
      "in-app-notifications",
    ],
    primaryRoute: "/dashboard/marketplace",
  },
  {
    id: "PIFEST_LOCAL_POS_SUPPLY",
    title: "2. PiFest Local Counter POS, B2B Wholesale & Country-Adaptive Tax",
    piEcosystemProblemSolved:
      "Brick-and-mortar Map of Pi / PiFest shops lack fast in-store checkout, inventory restock rails, and local VAT/GST compliance.",
    bazaarUtilityProvided:
      "384px mobile Counter POS with Direct U2U Horizon QR verification, B2B wholesale-to-retail SKU unbundling, and 27-country non-custodial statutory tax reserves.",
    pioneerRetentionMechanism:
      "Embeds Pi into daily neighborhood coffee, retail, and local service habits across Global-6 + Arabic RTL communities.",
    piPlatformFeaturesUsed: [
      "authentication",
      "payments-u2a",
      "native-share-dialog",
      "custom-tokens-pi-toml",
    ],
    primaryRoute: "/pos",
  },
  {
    id: "REAL_REVENUE_LOYALTY_A2U",
    title: "3. Real-Revenue Fee Rebates & Contextual A2U Work Payouts",
    piEcosystemProblemSolved:
      "Speculative reward tokens collapse when unbacked; Pioneers need sustainable, policy-compliant rewards for real economic & civic work.",
    bazaarUtilityProvided:
      "Progressive protocol fee rebates (down to 0.50% floor, boosted fairly in emerging markets via clamped [0.50, 2.50] True PPP) plus contextual A2U Pi payouts for VRF jurors and SoloHost operators.",
    pioneerRetentionMechanism:
      "100% real-fee-backed loyalty (`CR >= 1.0`) and rich A2U Pi Wallet transaction memos that deep-link Pioneers back into active app participation.",
    piPlatformFeaturesUsed: ["payments-a2u", "in-app-notifications", "native-share-dialog"],
    primaryRoute: "/academy",
  },
  {
    id: "SOLOHOST_DEPIN_WAIVER",
    title: "4. SoloHost DePIN Node Utility & Merchant SaaS Waiver",
    piEcosystemProblemSolved:
      "Hundreds of thousands of desktop Pi Node operators seek practical app-layer utility and fee offsets for their hardware uptime.",
    bazaarUtilityProvided:
      "Two-file Docker SoloHost runtime (`>= 92%` Uptime Shield earns 70% epoch fee pool share + 50% Merchant Pro waiver; `>= 95%` uptime earns 100% free Merchant Pro waiver).",
    pioneerRetentionMechanism:
      "Aligns desktop node operators and local merchants into long-term self-hosted infrastructure stewards.",
    piPlatformFeaturesUsed: ["pi-sign-in", "payments-a2u", "subscriptions"],
    primaryRoute: "/mesh/node",
  },
  {
    id: "B2B_ECOSYSTEM_TRUST_API",
    title: "5. B2B Trust-as-a-Service for Pi App Studio & Hackathon Apps",
    piEcosystemProblemSolved:
      "New AI-generated Pi App Studio and Hackathon dApps have login and basic payments, but lack escrow, dispute juries, policy guardrails, and tax engines.",
    bazaarUtilityProvided:
      "Modular Escrow-as-a-Service, 5-Elder Arbitration API, MESH Constitutional Guardrail API, and Country-Adaptive Fiscal Quote API (`/api/fiscal/quote`).",
    pioneerRetentionMechanism:
      "Makes Bazaar Republic the shared trust backbone across partner Pi apps, multiplying ecosystem-wide Pioneer retention.",
    piPlatformFeaturesUsed: ["pi-sign-in", "subscriptions", "in-app-notifications"],
    primaryRoute: "/demo/test-lab",
  },
  {
    id: "PASSKEY_PQC_CONTINUITY",
    title: "6. Zero-Passphrase Account Hardening, BQV PQC & Family Continuity",
    piEcosystemProblemSolved:
      "Passphrase phishing, sweeper bots, and long-term wallet loss/inheritance anxiety cause permanent Pioneer attrition.",
    bazaarUtilityProvided:
      "FIDO2/Knox biometric passkeys, RFC-002 L1 `SetOptions` multisig sweeper defense, BQV FIPS 203/204 post-quantum vault commitments, and 90d+14d Heir Succession watchtower.",
    pioneerRetentionMechanism:
      "Protects Pioneer balances across decades without ever touching or asking for a 24-word passphrase.",
    piPlatformFeaturesUsed: ["authentication", "subscriptions", "chat-rooms"],
    primaryRoute: "/academy",
  },
] as const;

export type PioneerLifecycleStage =
  | "AT_RISK_DORMANT"
  | "NEW_EXPLORER"
  | "PROTECTED_BUYER"
  | "PIFEST_MERCHANT"
  | "SOLOHOST_DEPIN_OPERATOR"
  | "SOVEREIGN_STEWARD";

export type ChurnRiskBand = "LOW" | "MODERATE" | "HIGH" | "DORMANT_AT_RISK";

export type LoyaltyTier =
  | "STARTER"
  | "BRONZE_PIONEER"
  | "SILVER_BUILDER"
  | "GOLD_MERCHANT"
  | "GENESIS_GUARDIAN";

export interface PioneerEngagementInput {
  uid: string;
  daysSinceLastActive: number;
  completedAcademyModules: number; // 0..4
  completedEscrowTrades: number;
  verifiedReviewsSubmitted: number;
  activeMerchantListings: number;
  posOrdersSettled: number;
  solohostUptimePct: number; // 0..100
  elderDisputesResolved: number;
  hasPasskeyOrMultisigHardening: boolean;
  hasHeirContinuityConfigured: boolean;
  countryCode?: string;
  trustScore?: number; // 0..100
  notificationsSentLast7d?: number;
  hasPendingEscrowAction?: boolean;
}

export interface RetentionNextAction {
  actionId: string;
  pillarId: EcosystemUtilityPillarId;
  title: string;
  benefitSummary: string;
  subroute: string;
  piFeature: PiPlatformFeatureId;
  priority: 1 | 2 | 3;
}

export interface PiNotificationDispatchPlan {
  shouldDispatch: boolean;
  suppressedReason?:
    | "WEEKLY_FREQUENCY_CAP_REACHED"
    | "RECENTLY_ACTIVE_NO_URGENT_EVENT";
  endpoint: "POST https://api.minepi.com/v2/in_app_notifications/notify";
  payload: {
    user_uid: string;
    title: string;
    body: string;
    subroute: string;
  } | null;
}

export interface PioneerRetentionEvaluation {
  uid: string;
  countryCode: string;
  retentionScore: number; // 0..100
  churnRiskBand: ChurnRiskBand;
  lifecycleStage: PioneerLifecycleStage;
  loyaltyTier: LoyaltyTier;
  recommendedPlanId: EcosystemPlanId;
  earnedBenefits: {
    zeroUnbackedInflation: true;
    pppFeeReliefMultiplier: number;
    loyaltyActivityRebateBps: number;
    countryTaxCushionBps: number;
    effectiveCommerceFeeBps: number;
    solohostMerchantProWaiverPct: 0 | 50 | 100;
    eligibleForA2uWorkPayouts: boolean;
  };
  nextActions: RetentionNextAction[];
  notificationPlan: PiNotificationDispatchPlan;
}

/**
 * Evaluates a Pioneer's current ecosystem utility engagement, churn risk, earned
 * real-revenue loyalty benefits, recommended next actions, and anti-spam Pi Notification
 * Center re-engagement payload.
 */
export function evaluatePioneerRetentionFlywheel(
  input: PioneerEngagementInput
): PioneerRetentionEvaluation {
  const daysInactive = Math.max(0, Math.trunc(input.daysSinceLastActive));
  const modules = Math.max(0, Math.min(4, Math.trunc(input.completedAcademyModules)));
  const trades = Math.max(0, Math.trunc(input.completedEscrowTrades));
  const reviews = Math.max(0, Math.trunc(input.verifiedReviewsSubmitted));
  const listings = Math.max(0, Math.trunc(input.activeMerchantListings));
  const posOrders = Math.max(0, Math.trunc(input.posOrdersSettled));
  const uptime = Math.max(0, Math.min(100, Number(input.solohostUptimePct || 0)));
  const disputes = Math.max(0, Math.trunc(input.elderDisputesResolved));
  const trustScore = Math.max(0, Math.min(100, Number(input.trustScore ?? 50)));
  const countryCode = resolveCountryTaxCode(input.countryCode);
  const sent7d = Math.max(0, Math.trunc(input.notificationsSentLast7d ?? 0));

  // 1. Multi-Pillar Retention Score (0..100)
  const academyPts = modules * 5; // up to 20 pts
  const commercePts = Math.min(22, trades * 4 + reviews * 2); // up to 22 pts
  const merchantPts = Math.min(18, listings * 4 + Math.min(10, posOrders)); // up to 18 pts
  const nodePts = uptime >= 95 ? 16 : uptime >= 92 ? 13 : uptime >= 85 ? 7 : 0; // up to 16 pts
  const securityPts =
    (input.hasPasskeyOrMultisigHardening ? 9 : 0) +
    (input.hasHeirContinuityConfigured ? 5 : 0); // up to 14 pts
  const civicPts = Math.min(10, Math.round((trustScore / 100) * 6) + Math.min(4, disputes * 2)); // up to 10 pts

  // Inactivity decay (-1.5 pts per inactive day beyond 7 days, capped at -55)
  const inactivityPenalty =
    daysInactive > 7 ? Math.min(55, Math.round((daysInactive - 7) * 1.5)) : 0;

  const rawScore =
    academyPts +
    commercePts +
    merchantPts +
    nodePts +
    securityPts +
    civicPts -
    inactivityPenalty;
  const retentionScore = Math.max(0, Math.min(100, rawScore));

  // 2. Lifecycle Stage & Churn Risk Band
  let lifecycleStage: PioneerLifecycleStage = "NEW_EXPLORER";
  if (daysInactive >= 21 && retentionScore < 40) {
    lifecycleStage = "AT_RISK_DORMANT";
  } else if (modules >= 4 && uptime >= 92 && trustScore >= 85 && disputes >= 1) {
    lifecycleStage = "SOVEREIGN_STEWARD";
  } else if (uptime >= 92) {
    lifecycleStage = "SOLOHOST_DEPIN_OPERATOR";
  } else if (listings >= 1 || posOrders >= 1) {
    lifecycleStage = "PIFEST_MERCHANT";
  } else if (trades >= 1 || modules >= 1) {
    lifecycleStage = "PROTECTED_BUYER";
  }

  const churnRiskBand: ChurnRiskBand =
    lifecycleStage === "AT_RISK_DORMANT" || retentionScore < 25
      ? "DORMANT_AT_RISK"
      : retentionScore < 45 || daysInactive >= 14
      ? "HIGH"
      : retentionScore < 70
      ? "MODERATE"
      : "LOW";

  // 3. Real-Revenue Loyalty Tier & Fee Rebate Math (Zero Unbacked Inflation)
  const loyaltyTier: LoyaltyTier =
    retentionScore >= 85
      ? "GENESIS_GUARDIAN"
      : retentionScore >= 68
      ? "GOLD_MERCHANT"
      : retentionScore >= 48
      ? "SILVER_BUILDER"
      : retentionScore >= 25
      ? "BRONZE_PIONEER"
      : "STARTER";

  const ppp = computeClampedTruePppMultiplier(countryCode);
  const taxSample = evaluateCountryAdaptiveTax({
    amountPi: 10,
    merchantCountry: countryCode,
    category: "LOCAL_RETAIL",
    protocolLevySchedule: "STANDARD_ESCROW_150",
    trustScore,
  });

  // Activity rebate scales up to 35 bps, lightly weighted by clamped PPP [0.50..2.50] for emerging-market affordability
  const baseActivityBps = Math.min(25, trades * 2 + modules * 3 + reviews);
  const loyaltyActivityRebateBps = Math.min(
    45,
    Math.round(baseActivityBps * Math.min(1.4, ppp.clampedMultiplier))
  );
  const countryTaxCushionBps =
    taxSample.protocolLevy.countryTaxCushionRebateBps;

  const effectiveCommerceFeeBps = Math.max(
    CONSTITUTIONAL_MIN_PROTOCOL_FEE_BPS,
    STANDARD_PROTOCOL_FEE_BPS - loyaltyActivityRebateBps - countryTaxCushionBps
  );

  const solohostMerchantProWaiverPct = resolveDePinUptimeWaiverPct(
    ECOSYSTEM_UTILITY_PLANS.SOLOHOST_MERCHANT_PRO,
    uptime
  );

  const eligibleForA2uWorkPayouts = uptime >= 92 || (modules >= 4 && trustScore >= 85);

  const recommendedPlanId: EcosystemPlanId =
    listings >= 1 || posOrders >= 1 || uptime >= 92
      ? "SOLOHOST_MERCHANT_PRO"
      : input.hasPasskeyOrMultisigHardening && !input.hasHeirContinuityConfigured && trades >= 3
      ? "SOVEREIGN_CONTINUITY_PASS"
      : "COMMUNITY_FREE";

  // 4. Personalized Next-Best Retention Actions (Top 3)
  const candidates: RetentionNextAction[] = [];

  if (input.hasPendingEscrowAction) {
    candidates.push({
      actionId: "COMPLETE_ESCROW_INSPECTION",
      pillarId: "SAFE_COMMERCE_ESCROW",
      title: "Confirm Delivery or Inspect Active 48h Escrow",
      benefitSummary:
        "Release settled Pi cleanly and unlock your +2 TrustScore verified post-escrow review.",
      subroute: "/mesh/escrow",
      piFeature: "in-app-notifications",
      priority: 1,
    });
  }

  if (modules === 0) {
    candidates.push({
      actionId: "CLEAR_ACADEMY_STEP_1",
      pillarId: "SAFE_COMMERCE_ESCROW",
      title: "Complete Academy Step 1 & Practice with 100 Test-Pi",
      benefitSummary:
        "Risk-free Buyer & Merchant B2B escrow training that unlocks Level 2 Member selling & fee rebates.",
      subroute: "/academy/marketplace",
      piFeature: "authentication",
      priority: 1,
    });
  }

  if (!input.hasPasskeyOrMultisigHardening) {
    candidates.push({
      actionId: "ENABLE_PASSKEY_HARDENING",
      pillarId: "PASSKEY_PQC_CONTINUITY",
      title: "Activate Biometric Passkey & Sweeper Defense",
      benefitSummary:
        "Protect your account with hardware WebAuthn/Knox auth — zero 24-word passphrase exposure.",
      subroute: "/academy",
      piFeature: "authentication",
      priority: 1,
    });
  }

  if (trades === 0) {
    candidates.push({
      actionId: "FIRST_PROTECTED_PI_PURCHASE",
      pillarId: "SAFE_COMMERCE_ESCROW",
      title: "Make Your First 48h Escrow-Protected Purchase",
      benefitSummary:
        "Experience reversible buyer protection and earn progressive protocol fee rebates down toward 0.50%.",
      subroute: "/dashboard/marketplace",
      piFeature: "payments-u2a",
      priority: 2,
    });
  }

  if (listings === 0 && modules >= 1) {
    candidates.push({
      actionId: "LAUNCH_PIFEST_STOREFRONT",
      pillarId: "PIFEST_LOCAL_POS_SUPPLY",
      title: "Open a Local PiFest Storefront or Direct U2U Counter POS",
      benefitSummary:
        "Accept instant U2U QR or 48h escrow Pi payments with automatic country-adaptive tax reserves & native Pi Browser sharing.",
      subroute: "/pos",
      piFeature: "native-share-dialog",
      priority: 2,
    });
  }

  if (uptime > 0 && uptime < 92) {
    candidates.push({
      actionId: "RESTORE_92_UPTIME_SHIELD",
      pillarId: "SOLOHOST_DEPIN_WAIVER",
      title: "Raise SoloHost Node Uptime Above 92% Shield",
      benefitSummary:
        "Re-qualify for the 70% epoch fee pool share and 50%–100% SoloHost Merchant Pro SaaS waiver.",
      subroute: "/mesh/node",
      piFeature: "payments-a2u",
      priority: 1,
    });
  } else if (uptime === 0 && (listings >= 1 || modules >= 3)) {
    candidates.push({
      actionId: "DEPLOY_SOLOHOST_CONTAINER",
      pillarId: "SOLOHOST_DEPIN_WAIVER",
      title: "Pair Your Desktop Pi Node with SoloHost Docker",
      benefitSummary:
        "Self-host your POS & earn 50% off Merchant Pro at >=92% uptime (100% free at >=95% uptime).",
      subroute: "/mesh/node",
      piFeature: "pi-sign-in",
      priority: 3,
    });
  }

  if (modules < 4 && modules >= 1) {
    candidates.push({
      actionId: "GRADUATE_ACADEMY_STEPS",
      pillarId: "REAL_REVENUE_LOYALTY_A2U",
      title: `Advance Academy Step ${modules + 1} of 4`,
      benefitSummary:
        "Unlock higher governance chamber voice, lower commerce fees, and 5-Elder VRF juror A2U eligibility.",
      subroute: "/academy",
      piFeature: "payments-a2u",
      priority: 2,
    });
  }

  if (!input.hasHeirContinuityConfigured && retentionScore >= 50) {
    candidates.push({
      actionId: "CONFIGURE_FAMILY_CONTINUITY",
      pillarId: "PASSKEY_PQC_CONTINUITY",
      title: "Set Up 90d + 14d Sovereign Continuity Heartbeat",
      benefitSummary:
        "Ensure long-term family continuity & Soroban TTL state protection without sharing your seed phrase.",
      subroute: "/demo/test-lab",
      piFeature: "subscriptions",
      priority: 3,
    });
  }

  const nextActions = candidates
    .sort((a, b) => a.priority - b.priority)
    .slice(0, 3);

  // 5. Anti-Spam Pi Notification Center Plan (`POST /v2/in_app_notifications/notify`)
  let notificationPlan: PiNotificationDispatchPlan;
  const topAction = nextActions[0];

  if (sent7d >= MAX_WEEKLY_RETENTION_NOTIFICATIONS && !input.hasPendingEscrowAction) {
    notificationPlan = {
      shouldDispatch: false,
      suppressedReason: "WEEKLY_FREQUENCY_CAP_REACHED",
      endpoint: "POST https://api.minepi.com/v2/in_app_notifications/notify",
      payload: null,
    };
  } else if (daysInactive < 3 && !input.hasPendingEscrowAction) {
    notificationPlan = {
      shouldDispatch: false,
      suppressedReason: "RECENTLY_ACTIVE_NO_URGENT_EVENT",
      endpoint: "POST https://api.minepi.com/v2/in_app_notifications/notify",
      payload: null,
    };
  } else {
    const title = input.hasPendingEscrowAction
      ? "Action Needed: 48h Protected Pi Escrow Update"
      : lifecycleStage === "AT_RISK_DORMANT"
      ? "Your Bazaar Republic Fee Rebate & 100 Test-Pi Lab Await"
      : topAction
      ? `Next Milestone: ${topAction.title.slice(0, 72)}`
      : "Explore New Protected Pi Storefronts on Bazaar Republic";
    const body = topAction
      ? `${topAction.benefitSummary} Current effective commerce fee: ${(
          effectiveCommerceFeeBps / 100
        ).toFixed(2)}%.`
      : "Trade safely in native Pi with 48h escrow protection and local Counter POS.";

    notificationPlan = {
      shouldDispatch: true,
      endpoint: "POST https://api.minepi.com/v2/in_app_notifications/notify",
      payload: {
        user_uid: input.uid,
        title: title.slice(0, 120),
        body: body.slice(0, 320),
        subroute: topAction?.subroute ?? "/academy",
      },
    };
  }

  return {
    uid: input.uid,
    countryCode,
    retentionScore,
    churnRiskBand,
    lifecycleStage,
    loyaltyTier,
    recommendedPlanId,
    earnedBenefits: {
      zeroUnbackedInflation: true,
      pppFeeReliefMultiplier: ppp.clampedMultiplier,
      loyaltyActivityRebateBps,
      countryTaxCushionBps,
      effectiveCommerceFeeBps,
      solohostMerchantProWaiverPct,
      eligibleForA2uWorkPayouts,
    },
    nextActions,
    notificationPlan,
  };
}

export interface CohortRetentionSimulationSummary {
  cohortSize: number;
  horizonMonths: number;
  paymentOnlyBaseline: {
    day90RetentionPct: number;
    month12RetentionPct: number;
    monthlyRepeatTxPerActivePioneer: number;
    merchantSurvivalPct: number;
  };
  bazaarSixPillarFlywheel: {
    day90RetentionPct: number;
    month12RetentionPct: number;
    monthlyRepeatTxPerActivePioneer: number;
    merchantSurvivalPct: number;
    dePinNodesRetainedPct: number;
    collateralRatioFloorPreserved: true;
  };
  netRetentionLiftPctPoints: {
    day90LiftPts: number;
    month12LiftPts: number;
    velocityMultiplier: number;
  };
}

/**
 * Deterministic cohort retention model comparing a single-feature "Payment-Only Pi App"
 * against Bazaar Republic's 6-Pillar Ecosystem Utility Flywheel across `cohortSize` Pioneers
 * (72% Consumers, 18% PiFest Micro-Merchants, 7% SoloHost Node Operators, 3% App Studio Builders).
 */
export function simulateEcosystemRetentionImpact(
  cohortSize = 1000,
  horizonMonths = 12
): CohortRetentionSimulationSummary {
  const safeCohort = Math.max(100, Math.trunc(cohortSize));
  const safeMonths = Math.max(3, Math.min(36, Math.trunc(horizonMonths)));

  // Monthly retention survival rates per segment:
  // Baseline payment-only dApp lacks 48h dispute recourse, POS restock, DePIN waivers & Notification Center triggers.
  const segments = [
    { share: 0.72, baseMonthlySurv: 0.76, bazaarMonthlySurv: 0.915, baseTx: 0.8, bazaarTx: 2.6 }, // Buyers
    { share: 0.18, baseMonthlySurv: 0.79, bazaarMonthlySurv: 0.945, baseTx: 2.1, bazaarTx: 7.4 }, // PiFest Merchants
    { share: 0.07, baseMonthlySurv: 0.82, bazaarMonthlySurv: 0.968, baseTx: 1.2, bazaarTx: 4.5 }, // SoloHost Node Ops
    { share: 0.03, baseMonthlySurv: 0.80, bazaarMonthlySurv: 0.955, baseTx: 1.5, bazaarTx: 5.8 }, // B2B App Builders
  ] as const;

  let baseM3 = 0;
  let baseEnd = 0;
  let bazM3 = 0;
  let bazEnd = 0;
  let baseWeightedTx = 0;
  let bazWeightedTx = 0;

  for (const s of segments) {
    baseM3 += s.share * Math.pow(s.baseMonthlySurv, 3);
    baseEnd += s.share * Math.pow(s.baseMonthlySurv, safeMonths);
    bazM3 += s.share * Math.pow(s.bazaarMonthlySurv, 3);
    bazEnd += s.share * Math.pow(s.bazaarMonthlySurv, safeMonths);
    baseWeightedTx += s.share * s.baseTx;
    bazWeightedTx += s.share * s.bazaarTx;
  }

  const baseD90Pct = Number((baseM3 * 100).toFixed(1));
  const baseM12Pct = Number((baseEnd * 100).toFixed(1));
  const bazD90Pct = Number((bazM3 * 100).toFixed(1));
  const bazM12Pct = Number((bazEnd * 100).toFixed(1));

  const merchantBaseSurv = Number((Math.pow(segments[1].baseMonthlySurv, safeMonths) * 100).toFixed(1));
  const merchantBazSurv = Number((Math.pow(segments[1].bazaarMonthlySurv, safeMonths) * 100).toFixed(1));
  const dePinSurv = Number((Math.pow(segments[2].bazaarMonthlySurv, safeMonths) * 100).toFixed(1));

  return {
    cohortSize: safeCohort,
    horizonMonths: safeMonths,
    paymentOnlyBaseline: {
      day90RetentionPct: baseD90Pct,
      month12RetentionPct: baseM12Pct,
      monthlyRepeatTxPerActivePioneer: Number(baseWeightedTx.toFixed(2)),
      merchantSurvivalPct: merchantBaseSurv,
    },
    bazaarSixPillarFlywheel: {
      day90RetentionPct: bazD90Pct,
      month12RetentionPct: bazM12Pct,
      monthlyRepeatTxPerActivePioneer: Number(bazWeightedTx.toFixed(2)),
      merchantSurvivalPct: merchantBazSurv,
      dePinNodesRetainedPct: dePinSurv,
      collateralRatioFloorPreserved: true,
    },
    netRetentionLiftPctPoints: {
      day90LiftPts: Number((bazD90Pct - baseD90Pct).toFixed(1)),
      month12LiftPts: Number((bazM12Pct - baseM12Pct).toFixed(1)),
      velocityMultiplier: Number((bazWeightedTx / baseWeightedTx).toFixed(2)),
    },
  };
}
