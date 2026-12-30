// Location: app/api/ecosystem/resource-services/route.ts
// Stateless, rate-limited API for Bazaar Republic's Tri-Resource Service Network (BTRSN v1):
//   GET  /api/ecosystem/resource-services[?serviceId=...&amountPi=...&countryCode=...]
//   POST /api/ecosystem/resource-services -> Personal Resource Contribution Planner + Macro Scale Simulator

import { NextRequest, NextResponse } from "next/server";
import {
  enforceRateLimitResponse,
  type RateLimitPolicy,
} from "@/lib/security/rateLimit";
import {
  TRI_RESOURCE_SERVICE_CATALOG,
  evaluatePioneerResourceParticipation,
  quoteTriResourceServiceOrder,
  simulateTriResourceEcosystemScale,
  type TriResourceServiceId,
} from "@/lib/services/triResourceServiceEngine";

export const dynamic = "force-dynamic";

const RESOURCE_SERVICES_POLICY: RateLimitPolicy = {
  scope: "tri_resource_services",
  limit: 60,
  windowMs: 60_000,
};

function serializeOrderQuote(q: ReturnType<typeof quoteTriResourceServiceOrder>) {
  return {
    serviceId: q.service.id,
    serviceTitle: q.service.title,
    countryCode: q.countryCode,
    taxAuthorityLabel: q.taxAuthorityLabel,
    effectiveCountryTaxBps: q.effectiveCountryTaxBps,
    nodeUptimeShieldQualified: q.nodeUptimeShieldQualified,
    usedPhysicalMerchantHub: q.usedPhysicalMerchantHub,
    stroopConservationExact: q.stroopConservationExact,
    zeroUnbackedInflation: q.zeroUnbackedInflation,
    stroops: {
      buyerTotalPayableStroops: q.buyerTotalPayableStroops.toString(),
      merchantTaxReserveStroops: q.merchantTaxReserveStroops.toString(),
      netDistributableServiceStroops: q.netDistributableServiceStroops.toString(),
      pioneerTimePayoutStroops: q.pioneerTimePayoutStroops.toString(),
      nodeOperatorPayoutStroops: q.nodeOperatorPayoutStroops.toString(),
      merchantHubPayoutStroops: q.merchantHubPayoutStroops.toString(),
      protocolShieldFeeStroops: q.protocolShieldFeeStroops.toString(),
    },
    amountsPi: q.amountsPi,
  };
}

export async function GET(req: NextRequest) {
  const throttled = await enforceRateLimitResponse(req, RESOURCE_SERVICES_POLICY);
  if (throttled) return throttled;

  const sp = req.nextUrl.searchParams;
  const serviceId = (sp.get("serviceId") ||
    "BAZAAR_DROPPOINT_LOGISTICS") as TriResourceServiceId;
  const amountPi = sp.get("amountPi") ? Number(sp.get("amountPi")) : undefined;
  const countryCode = sp.get("countryCode") || "PH";
  const nodeUptimePct = sp.get("nodeUptimePct")
    ? Number(sp.get("nodeUptimePct"))
    : 96;

  const sampleQuote = quoteTriResourceServiceOrder({
    serviceId,
    amountPi,
    countryCode,
    nodeUptimePct,
  });

  const macroBaseline = simulateTriResourceEcosystemScale({
    activeSoloHostNodes: 10_000,
    activeMerchantDropPoints: 5_000,
    activeTimeContributors: 100_000,
    avgHoursPerContributorPerWeek: 3,
  });

  return NextResponse.json({
    ok: true,
    catalog: TRI_RESOURCE_SERVICE_CATALOG,
    sampleQuote: serializeOrderQuote(sampleQuote),
    macroBaseline,
  });
}

export async function POST(req: NextRequest) {
  const throttled = await enforceRateLimitResponse(req, RESOURCE_SERVICES_POLICY);
  if (throttled) return throttled;

  const body = (await req.json().catch(() => ({}))) as Record<string, any>;

  const quote = quoteTriResourceServiceOrder({
    serviceId: (body.serviceId ||
      "BAZAAR_DROPPOINT_LOGISTICS") as TriResourceServiceId,
    amountPi: body.amountPi !== undefined ? Number(body.amountPi) : undefined,
    countryCode: typeof body.countryCode === "string" ? body.countryCode : "PH",
    nodeUptimePct:
      body.nodeUptimePct !== undefined ? Number(body.nodeUptimePct) : 96,
    usePhysicalMerchantHub: body.usePhysicalMerchantHub !== false,
    pioneerTrustScore:
      body.pioneerTrustScore !== undefined ? Number(body.pioneerTrustScore) : 75,
  });

  const participationPlan = evaluatePioneerResourceParticipation({
    countryCode: typeof body.countryCode === "string" ? body.countryCode : "PH",
    weeklyPioneerHours: Number(body.weeklyPioneerHours ?? 5),
    timeSkillMode:
      body.timeSkillMode === "SKILLED_TIMEBANK" ||
      body.timeSkillMode === "COURIER_AND_KYB_AUDIT"
        ? body.timeSkillMode
        : "MICROWORK_RLHF_QA",
    runsDesktopNode: Boolean(body.runsDesktopNode ?? true),
    nodeUptimePct: Number(body.nodeUptimePct ?? 96),
    nodeAllocatedStorageGb: Number(body.nodeAllocatedStorageGb ?? 120),
    operatesMerchantCounter: Boolean(body.operatesMerchantCounter ?? false),
    dailyDropPointPackages: Number(body.dailyDropPointPackages ?? 10),
  });

  const macroProjection = simulateTriResourceEcosystemScale({
    activeSoloHostNodes: Number(body.activeSoloHostNodes ?? 10_000),
    activeMerchantDropPoints: Number(body.activeMerchantDropPoints ?? 5_000),
    activeTimeContributors: Number(body.activeTimeContributors ?? 100_000),
    avgHoursPerContributorPerWeek: Number(
      body.avgHoursPerContributorPerWeek ?? 3.0
    ),
  });

  return NextResponse.json({
    ok: true,
    quote: serializeOrderQuote(quote),
    participationPlan,
    macroProjection,
  });
}
