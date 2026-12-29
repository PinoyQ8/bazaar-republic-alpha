// Location: lib/billing/subscriptionRail.ts
// Concrete implementation of RFC-004: Two-Stage Pi Ecosystem Subscription & Utility Pass Rail.
//
// Stage 1 (Live Now): PREPAID_U2A_PASS — Explicit 30d / 90d / 365d prepaid Pi passes via 3-phase
//   U2A `Pi.createPayment` with zero surprise auto-debits, 72h operational grace window,
//   idempotent `paymentId` deduplication, and automatic SoloHost DePIN Uptime Shield waivers
//   (50% off at >= 92% uptime; 100% free waiver at >= 95% uptime).
// Stage 2 (Gated): ONCHAIN_SUBSCRIPTION — Pi native recurring subscription smart contract rail,
//   fail-closed on Mainnet until `ENABLE_MAINNET_ONCHAIN_SUBSCRIPTIONS="true"`, enforcing
//   user-defined per-cycle spending caps and instant 1-tap cancellation (`CANCELLED_PENDING_EXPIRY`).

export const STROOPS_PER_PI = 10_000_000n;
export const MAINNET_PILOT_CAP_PI_STROOPS = 1_000_000n; // 0.1000000 Pi safety ceiling pre-audit
export const SUBSCRIPTION_GRACE_PERIOD_MS = 72 * 60 * 60 * 1000; // 72h maintenance/renewal grace
const DAY_MS = 24 * 60 * 60 * 1000;

export type BillingRailMode = "PREPAID_U2A_PASS" | "ONCHAIN_SUBSCRIPTION";
export type BillingNetwork = "mainnet" | "testnet";
export type BillingCycleDays = 30 | 90 | 365;

export type EcosystemPlanId =
  | "COMMUNITY_FREE"
  | "SOLOHOST_MERCHANT_PRO"
  | "B2B_TRUST_API_PASS"
  | "SOVEREIGN_CONTINUITY_PASS";

export type SubscriptionLifecycleStatus =
  | "ACTIVE"
  | "GRACE_PERIOD"
  | "CANCELLED_PENDING_EXPIRY"
  | "EXPIRED";

export interface EcosystemUtilityPlan {
  id: EcosystemPlanId;
  name: string;
  targetPersona: "ALL_PIONEERS" | "MERCHANTS_POS" | "PI_APP_DEVELOPERS" | "HOUSEHOLDS_CONTINUITY";
  baseMonthlyPiStroops: bigint;
  supportsDePinUptimeWaiver: boolean;
  entitlements: readonly string[];
  summary: string;
}

export const ECOSYSTEM_UTILITY_PLANS: Readonly<
  Record<EcosystemPlanId, EcosystemUtilityPlan>
> = {
  COMMUNITY_FREE: {
    id: "COMMUNITY_FREE",
    name: "Community Pioneer Free",
    targetPersona: "ALL_PIONEERS",
    baseMonthlyPiStroops: 0n,
    supportsDePinUptimeWaiver: false,
    entitlements: [
      "MARKETPLACE_BUY_SELL",
      "ESCROW_48H_PROTECTION",
      "ELDER_5_DISPUTE_ACCESS",
      "ACADEMY_4_STEP_CURRICULUM",
      "GLOBAL_6_RTL_UI",
    ],
    summary:
      "Always-free core P2P marketplace, 48h escrow protection, 5-Elder dispute court, and Bazaar Academy.",
  },
  SOLOHOST_MERCHANT_PRO: {
    id: "SOLOHOST_MERCHANT_PRO",
    name: "SoloHost Merchant Pro",
    targetPersona: "MERCHANTS_POS",
    baseMonthlyPiStroops: 30_000_000n, // 3.0 Pi / 30d reference (capped to 0.1 Pi on Mainnet pilot)
    supportsDePinUptimeWaiver: true,
    entitlements: [
      "COUNTER_POS_MULTI_STAFF",
      "DIRECT_U2U_HORIZON_WATCHER",
      "COUNTRY_ADAPTIVE_FISCAL_RECEIPTS",
      "WHOLESALE_AUTO_RESTOCK",
      "EXTENDED_DISPUTE_EVIDENCE_RETENTION",
    ],
    summary:
      "Brick-and-mortar PiFest Counter POS, Direct U2U QR watcher, multi-staff shifts, and country-adaptive fiscal receipts (50%–100% waived for active SoloHost node operators).",
  },
  B2B_TRUST_API_PASS: {
    id: "B2B_TRUST_API_PASS",
    name: "B2B Trust-as-a-Service API",
    targetPersona: "PI_APP_DEVELOPERS",
    baseMonthlyPiStroops: 50_000_000n, // 5.0 Pi / 30d reference
    supportsDePinUptimeWaiver: false,
    entitlements: [
      "ESCROW_AS_A_SERVICE_API",
      "ELDER_ARBITRATION_AS_A_SERVICE",
      "MESH_CONSTITUTIONAL_GUARDRAIL_API",
      "COUNTRY_TAX_QUOTE_API",
      "WEBHOOK_RECONCILIATION_ALERTS",
    ],
    summary:
      "Drop-in 48h escrow, 5-Elder VRF arbitration, MESH policy firewall, and country-tax APIs for third-party Pi App Studio & Hackathon apps.",
  },
  SOVEREIGN_CONTINUITY_PASS: {
    id: "SOVEREIGN_CONTINUITY_PASS",
    name: "Sovereign Vault & Family Continuity",
    targetPersona: "HOUSEHOLDS_CONTINUITY",
    baseMonthlyPiStroops: 20_000_000n, // 2.0 Pi / 30d reference
    supportsDePinUptimeWaiver: true,
    entitlements: [
      "SOROBAN_TTL_RENT_SPONSORSHIP",
      "BQV_MLKEM768_ENCRYPTED_BACKUP_SHARDS",
      "HEIR_SUCCESSION_90D_WATCHTOWER",
      "SWEEPER_DEFENSE_DRIFT_ALERTS",
    ],
    summary:
      "Soroban state-rent TTL sponsorship, post-quantum encrypted backup shards, and 90d+14d Heir Succession heartbeat monitoring with zero passphrase custody.",
  },
};

export interface SubscriptionQuoteInput {
  planId: EcosystemPlanId;
  cycleDays: BillingCycleDays;
  network: BillingNetwork;
  railMode: BillingRailMode;
  solohostUptimePct?: number;
  env?: Record<string, string | undefined>;
}

export interface SubscriptionQuote {
  allowed: boolean;
  rejectionCode?:
    | "MAINNET_ONCHAIN_SUBSCRIPTIONS_GATED"
    | "INVALID_CYCLE_DAYS";
  plan: EcosystemUtilityPlan;
  cycleDays: BillingCycleDays;
  network: BillingNetwork;
  railMode: BillingRailMode;
  grossCyclePiStroops: bigint;
  cycleBundleDiscountBps: number;
  dePinUptimeWaiverPct: 0 | 50 | 100;
  mainnetPilotCapApplied: boolean;
  netPayablePiStroops: bigint;
}

export interface ActiveSubscriptionRecord {
  subscriptionId: string;
  pioneerUid: string;
  planId: EcosystemPlanId;
  railMode: BillingRailMode;
  network: BillingNetwork;
  cycleDays: BillingCycleDays;
  startedAtMs: number;
  currentPeriodEndMs: number;
  graceEndsAtMs: number;
  cancelledAtMs: number | null;
  autoRenewAuthorized: boolean;
  userCapPerCyclePiStroops: bigint | null;
  lastChargedPiStroops: bigint;
  processedPaymentIds: string[];
}

export interface SubscriptionRenewalResult {
  ok: boolean;
  error?:
    | "MAINNET_ONCHAIN_SUBSCRIPTIONS_GATED"
    | "DUPLICATE_PAYMENT_ID"
    | "MISSING_PAYMENT_ID"
    | "SUBSCRIPTION_CANCELLED_NO_AUTO_RENEW"
    | "EXCEEDS_USER_SPENDING_CAP"
    | "MISSING_USER_SPENDING_CAP";
  chargedPiStroops: bigint;
  record: ActiveSubscriptionRecord;
}

export function resolveDePinUptimeWaiverPct(
  plan: EcosystemUtilityPlan,
  solohostUptimePct?: number
): 0 | 50 | 100 {
  if (!plan.supportsDePinUptimeWaiver) return 0;
  const uptime = Number(solohostUptimePct ?? 0);
  if (!Number.isFinite(uptime)) return 0;
  if (uptime >= 95) return 100;
  if (uptime >= 92) return 50;
  return 0;
}

/**
 * Quotes a Pi-denominated ecosystem pass in exact 10^7 BigInt stroops, applying
 * multi-month bundle discounts, SoloHost DePIN uptime waivers, and fail-closed
 * Mainnet pilot safety caps (`<= 0.1 Pi` until post-audit unlock).
 */
export function quoteEcosystemSubscription(
  input: SubscriptionQuoteInput
): SubscriptionQuote {
  const env = input.env ?? process.env;
  const plan = ECOSYSTEM_UTILITY_PLANS[input.planId];
  const validCycles: readonly BillingCycleDays[] = [30, 90, 365];

  if (!validCycles.includes(input.cycleDays)) {
    return {
      allowed: false,
      rejectionCode: "INVALID_CYCLE_DAYS",
      plan,
      cycleDays: input.cycleDays,
      network: input.network,
      railMode: input.railMode,
      grossCyclePiStroops: 0n,
      cycleBundleDiscountBps: 0,
      dePinUptimeWaiverPct: 0,
      mainnetPilotCapApplied: false,
      netPayablePiStroops: 0n,
    };
  }

  // Stage 2 On-Chain Subscriptions remain gated on Mainnet until contract audit flag is true
  const onchainMainnetEnabled =
    String(env.ENABLE_MAINNET_ONCHAIN_SUBSCRIPTIONS || "")
      .trim()
      .toLowerCase() === "true";
  if (input.network === "mainnet" && input.railMode === "ONCHAIN_SUBSCRIPTION" && !onchainMainnetEnabled) {
    return {
      allowed: false,
      rejectionCode: "MAINNET_ONCHAIN_SUBSCRIPTIONS_GATED",
      plan,
      cycleDays: input.cycleDays,
      network: input.network,
      railMode: input.railMode,
      grossCyclePiStroops: 0n,
      cycleBundleDiscountBps: 0,
      dePinUptimeWaiverPct: 0,
      mainnetPilotCapApplied: false,
      netPayablePiStroops: 0n,
    };
  }

  const monthsMultiplier =
    input.cycleDays === 365 ? 12n : input.cycleDays === 90 ? 3n : 1n;
  const cycleBundleDiscountBps =
    input.cycleDays === 365 ? 2000 : input.cycleDays === 90 ? 1000 : 0; // 20% annual, 10% quarterly

  const grossCyclePiStroops = plan.baseMonthlyPiStroops * monthsMultiplier;
  const afterBundle =
    (grossCyclePiStroops * BigInt(10_000 - cycleBundleDiscountBps)) / 10_000n;

  const dePinUptimeWaiverPct = resolveDePinUptimeWaiverPct(
    plan,
    input.solohostUptimePct
  );
  let netPayablePiStroops =
    (afterBundle * BigInt(100 - dePinUptimeWaiverPct)) / 100n;

  const postAuditPricingUnlocked =
    String(env.ENABLE_POST_AUDIT_MAINNET_PRICING || "")
      .trim()
      .toLowerCase() === "true";
  let mainnetPilotCapApplied = false;
  if (
    input.network === "mainnet" &&
    !postAuditPricingUnlocked &&
    netPayablePiStroops > MAINNET_PILOT_CAP_PI_STROOPS
  ) {
    netPayablePiStroops = MAINNET_PILOT_CAP_PI_STROOPS;
    mainnetPilotCapApplied = true;
  }

  return {
    allowed: true,
    plan,
    cycleDays: input.cycleDays,
    network: input.network,
    railMode: input.railMode,
    grossCyclePiStroops,
    cycleBundleDiscountBps,
    dePinUptimeWaiverPct,
    mainnetPilotCapApplied,
    netPayablePiStroops,
  };
}

/** Evaluates live entitlement standing across ACTIVE, 72h GRACE_PERIOD, and EXPIRED states. */
export function evaluateSubscriptionStatus(
  record: ActiveSubscriptionRecord,
  nowMs: number
): {
  status: SubscriptionLifecycleStatus;
  entitlementsActive: boolean;
  entitlements: readonly string[];
  remainingMs: number;
} {
  const plan = ECOSYSTEM_UTILITY_PLANS[record.planId];
  if (plan.id === "COMMUNITY_FREE") {
    return {
      status: "ACTIVE",
      entitlementsActive: true,
      entitlements: plan.entitlements,
      remainingMs: Number.MAX_SAFE_INTEGER,
    };
  }

  if (nowMs <= record.currentPeriodEndMs) {
    const status: SubscriptionLifecycleStatus =
      record.cancelledAtMs !== null ? "CANCELLED_PENDING_EXPIRY" : "ACTIVE";
    return {
      status,
      entitlementsActive: true,
      entitlements: plan.entitlements,
      remainingMs: record.currentPeriodEndMs - nowMs,
    };
  }

  if (nowMs <= record.graceEndsAtMs) {
    return {
      status: "GRACE_PERIOD",
      entitlementsActive: true,
      entitlements: plan.entitlements,
      remainingMs: record.graceEndsAtMs - nowMs,
    };
  }

  return {
    status: "EXPIRED",
    entitlementsActive: false,
    entitlements: ECOSYSTEM_UTILITY_PLANS.COMMUNITY_FREE.entitlements,
    remainingMs: 0,
  };
}

/** Creates or renews a subscription pass with strict paymentId idempotency and spending-cap enforcement. */
export function activateOrRenewSubscriptionPass(params: {
  existing?: ActiveSubscriptionRecord | null;
  pioneerUid: string;
  planId: EcosystemPlanId;
  cycleDays: BillingCycleDays;
  railMode: BillingRailMode;
  network: BillingNetwork;
  paymentId: string;
  nowMs: number;
  solohostUptimePct?: number;
  userCapPerCyclePiStroops?: bigint | null;
  isAutoRenewalAttempt?: boolean;
  env?: Record<string, string | undefined>;
}): SubscriptionRenewalResult {
  const cleanPaymentId = String(params.paymentId || "").trim();
  const baseRecord: ActiveSubscriptionRecord = params.existing
    ? {
        ...params.existing,
        processedPaymentIds: [...params.existing.processedPaymentIds],
      }
    : {
        subscriptionId: `SUB_${params.pioneerUid}_${params.planId}`,
        pioneerUid: params.pioneerUid,
        planId: params.planId,
        railMode: params.railMode,
        network: params.network,
        cycleDays: params.cycleDays,
        startedAtMs: params.nowMs,
        currentPeriodEndMs: params.nowMs,
        graceEndsAtMs: params.nowMs,
        cancelledAtMs: null,
        autoRenewAuthorized: params.railMode === "ONCHAIN_SUBSCRIPTION",
        userCapPerCyclePiStroops: params.userCapPerCyclePiStroops ?? null,
        lastChargedPiStroops: 0n,
        processedPaymentIds: [],
      };

  if (!cleanPaymentId) {
    return {
      ok: false,
      error: "MISSING_PAYMENT_ID",
      chargedPiStroops: 0n,
      record: baseRecord,
    };
  }

  if (baseRecord.processedPaymentIds.includes(cleanPaymentId)) {
    return {
      ok: false,
      error: "DUPLICATE_PAYMENT_ID",
      chargedPiStroops: 0n,
      record: baseRecord,
    };
  }

  if (
    params.isAutoRenewalAttempt &&
    (baseRecord.cancelledAtMs !== null || !baseRecord.autoRenewAuthorized)
  ) {
    return {
      ok: false,
      error: "SUBSCRIPTION_CANCELLED_NO_AUTO_RENEW",
      chargedPiStroops: 0n,
      record: baseRecord,
    };
  }

  const quote = quoteEcosystemSubscription({
    planId: params.planId,
    cycleDays: params.cycleDays,
    network: params.network,
    railMode: params.railMode,
    solohostUptimePct: params.solohostUptimePct,
    env: params.env,
  });

  if (!quote.allowed) {
    return {
      ok: false,
      error: "MAINNET_ONCHAIN_SUBSCRIPTIONS_GATED",
      chargedPiStroops: 0n,
      record: baseRecord,
    };
  }

  const effectiveUserCap =
    params.userCapPerCyclePiStroops ?? baseRecord.userCapPerCyclePiStroops;
  if (params.railMode === "ONCHAIN_SUBSCRIPTION") {
    if (effectiveUserCap === null || effectiveUserCap === undefined) {
      return {
        ok: false,
        error: "MISSING_USER_SPENDING_CAP",
        chargedPiStroops: 0n,
        record: baseRecord,
      };
    }
    if (quote.netPayablePiStroops > effectiveUserCap) {
      return {
        ok: false,
        error: "EXCEEDS_USER_SPENDING_CAP",
        chargedPiStroops: 0n,
        record: baseRecord,
      };
    }
  }

  // Extend from remaining active end timestamp on early renewals so zero paid time is lost
  const anchorStartMs = Math.max(params.nowMs, baseRecord.currentPeriodEndMs);
  const nextPeriodEndMs = anchorStartMs + params.cycleDays * DAY_MS;

  const updated: ActiveSubscriptionRecord = {
    ...baseRecord,
    planId: params.planId,
    railMode: params.railMode,
    network: params.network,
    cycleDays: params.cycleDays,
    currentPeriodEndMs: nextPeriodEndMs,
    graceEndsAtMs: nextPeriodEndMs + SUBSCRIPTION_GRACE_PERIOD_MS,
    cancelledAtMs: params.isAutoRenewalAttempt ? baseRecord.cancelledAtMs : null,
    autoRenewAuthorized: params.railMode === "ONCHAIN_SUBSCRIPTION",
    userCapPerCyclePiStroops: effectiveUserCap ?? null,
    lastChargedPiStroops: quote.netPayablePiStroops,
    processedPaymentIds: [...baseRecord.processedPaymentIds, cleanPaymentId].slice(-100),
  };

  return {
    ok: true,
    chargedPiStroops: quote.netPayablePiStroops,
    record: updated,
  };
}

/** One-tap Pioneer cancellation: stops all future auto-renewals while preserving remaining paid access. */
export function cancelSubscriptionPass(
  record: ActiveSubscriptionRecord,
  nowMs: number
): ActiveSubscriptionRecord {
  return {
    ...record,
    cancelledAtMs: nowMs,
    autoRenewAuthorized: false,
  };
}
