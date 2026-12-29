// Location: app/api/ecosystem/utility/route.ts
// Stateless, rate-limited Pi Network Ecosystem Utility, Retention Flywheel & RFC-004 Quote API.
// Zero DB mutations, zero secret reads, exact 10^7 BigInt stroop serialization.

import { NextRequest, NextResponse } from "next/server";
import {
  ECOSYSTEM_UTILITY_PLANS,
  quoteEcosystemSubscription,
  type BillingCycleDays,
  type BillingNetwork,
  type BillingRailMode,
  type EcosystemPlanId,
} from "@/lib/billing/subscriptionRail";
import {
  BAZAAR_PI_UTILITY_PILLARS,
  evaluatePioneerRetentionFlywheel,
  simulateEcosystemRetentionImpact,
} from "@/lib/retention/pioneerUtilityRetentionEngine";
import { enforceRateLimitResponse, type RateLimitPolicy } from "@/lib/security/rateLimit";

export const dynamic = "force-dynamic";

const ECOSYSTEM_UTILITY_POLICY: RateLimitPolicy = {
  scope: "ecosystem_utility",
  limit: 60,
  windowMs: 60_000,
};

function serializePlan(planId: EcosystemPlanId) {
  const p = ECOSYSTEM_UTILITY_PLANS[planId];
  return {
    ...p,
    baseMonthlyPiStroops: p.baseMonthlyPiStroops.toString(),
  };
}

function serializeSubscriptionQuote(
  q: ReturnType<typeof quoteEcosystemSubscription>
) {
  return {
    allowed: q.allowed,
    rejectionCode: q.rejectionCode ?? null,
    planId: q.plan.id,
    planName: q.plan.name,
    cycleDays: q.cycleDays,
    network: q.network,
    railMode: q.railMode,
    grossCyclePiStroops: q.grossCyclePiStroops.toString(),
    cycleBundleDiscountBps: q.cycleBundleDiscountBps,
    dePinUptimeWaiverPct: q.dePinUptimeWaiverPct,
    mainnetPilotCapApplied: q.mainnetPilotCapApplied,
    netPayablePiStroops: q.netPayablePiStroops.toString(),
  };
}

export async function GET(req: NextRequest) {
  const throttled = await enforceRateLimitResponse(req, ECOSYSTEM_UTILITY_POLICY);
  if (throttled) return throttled;

  const sp = req.nextUrl.searchParams;
  const cohortSize = sp.get("cohortSize") ? Number(sp.get("cohortSize")) : 1000;
  const horizonMonths = sp.get("horizonMonths")
    ? Number(sp.get("horizonMonths"))
    : 12;

  const sampleEvaluation = evaluatePioneerRetentionFlywheel({
    uid: "pioneer_sample_001",
    daysSinceLastActive: 4,
    completedAcademyModules: 2,
    completedEscrowTrades: 3,
    verifiedReviewsSubmitted: 2,
    activeMerchantListings: 1,
    posOrdersSettled: 5,
    solohostUptimePct: 93,
    elderDisputesResolved: 0,
    hasPasskeyOrMultisigHardening: true,
    hasHeirContinuityConfigured: false,
    countryCode: sp.get("countryCode") ?? "PH",
    trustScore: 82,
  });

  const sampleQuote = quoteEcosystemSubscription({
    planId: "SOLOHOST_MERCHANT_PRO",
    cycleDays: 30,
    network: "testnet",
    railMode: "PREPAID_U2A_PASS",
    solohostUptimePct: 93,
  });

  return NextResponse.json(
    {
      success: true,
      pillars: BAZAAR_PI_UTILITY_PILLARS,
      plans: (Object.keys(ECOSYSTEM_UTILITY_PLANS) as EcosystemPlanId[]).map(
        serializePlan
      ),
      cohortImpact: simulateEcosystemRetentionImpact(cohortSize, horizonMonths),
      sampleEvaluation,
      sampleSubscriptionQuote: serializeSubscriptionQuote(sampleQuote),
    },
    { status: 200 }
  );
}

export async function POST(req: NextRequest) {
  const throttled = await enforceRateLimitResponse(req, ECOSYSTEM_UTILITY_POLICY);
  if (throttled) return throttled;

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { success: false, error: "INVALID_JSON_PAYLOAD" },
      { status: 400 }
    );
  }

  const evaluation = evaluatePioneerRetentionFlywheel({
    uid: typeof body.uid === "string" && body.uid.trim() ? body.uid.trim() : "pioneer_eval",
    daysSinceLastActive: Number(body.daysSinceLastActive ?? 0),
    completedAcademyModules: Number(body.completedAcademyModules ?? 0),
    completedEscrowTrades: Number(body.completedEscrowTrades ?? 0),
    verifiedReviewsSubmitted: Number(body.verifiedReviewsSubmitted ?? 0),
    activeMerchantListings: Number(body.activeMerchantListings ?? 0),
    posOrdersSettled: Number(body.posOrdersSettled ?? 0),
    solohostUptimePct: Number(body.solohostUptimePct ?? 0),
    elderDisputesResolved: Number(body.elderDisputesResolved ?? 0),
    hasPasskeyOrMultisigHardening: Boolean(body.hasPasskeyOrMultisigHardening),
    hasHeirContinuityConfigured: Boolean(body.hasHeirContinuityConfigured),
    countryCode: typeof body.countryCode === "string" ? body.countryCode : "UNSPECIFIED",
    trustScore: typeof body.trustScore === "number" ? body.trustScore : 60,
    notificationsSentLast7d: Number(body.notificationsSentLast7d ?? 0),
    hasPendingEscrowAction: Boolean(body.hasPendingEscrowAction),
  });

  const rawPlan = String(body.planId || evaluation.recommendedPlanId).toUpperCase();
  const planId: EcosystemPlanId =
    rawPlan in ECOSYSTEM_UTILITY_PLANS
      ? (rawPlan as EcosystemPlanId)
      : evaluation.recommendedPlanId;
  const rawCycle = Number(body.cycleDays ?? 30);
  const cycleDays: BillingCycleDays =
    rawCycle === 90 || rawCycle === 365 ? rawCycle : 30;
  const network: BillingNetwork =
    String(body.network || "testnet").toLowerCase() === "mainnet"
      ? "mainnet"
      : "testnet";
  const railMode: BillingRailMode =
    String(body.railMode || "PREPAID_U2A_PASS").toUpperCase() ===
    "ONCHAIN_SUBSCRIPTION"
      ? "ONCHAIN_SUBSCRIPTION"
      : "PREPAID_U2A_PASS";

  const subscriptionQuote = quoteEcosystemSubscription({
    planId,
    cycleDays,
    network,
    railMode,
    solohostUptimePct: Number(body.solohostUptimePct ?? 0),
  });

  return NextResponse.json(
    {
      success: true,
      evaluation,
      subscriptionQuote: serializeSubscriptionQuote(subscriptionQuote),
    },
    { status: 200 }
  );
}
