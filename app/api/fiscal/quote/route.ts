// Location: app/api/fiscal/quote/route.ts
// Stateless, rate-limited Country-Adaptive Dynamic Taxation quote & statutory registry endpoint.
// Zero DB mutations, zero secret reads, exact 10^7 BigInt stroop conservation.

import { NextRequest, NextResponse } from "next/server";
import {
  evaluateCountryAdaptiveTax,
  listSupportedCountryTaxProfiles,
  serializeCountryAdaptiveTaxQuote,
  type BuyerAudienceType,
  type FiscalTaxBaseMode,
  type MerchantTaxStatus,
  type ProtocolLevySchedule,
  type SupplyChannel,
  type TaxPricingMode,
} from "@/lib/fiscal/countryAdaptiveTaxEngine";
import { enforceRateLimitResponse, type RateLimitPolicy } from "@/lib/security/rateLimit";

export const dynamic = "force-dynamic";

const FISCAL_QUOTE_POLICY: RateLimitPolicy = {
  scope: "fiscal_quote",
  limit: 60,
  windowMs: 60_000,
};

function parseEnum<T extends string>(
  raw: unknown,
  allowed: readonly T[],
  fallback?: T
): T | undefined {
  if (typeof raw !== "string") return fallback;
  const upper = raw.trim().toUpperCase() as T;
  return allowed.includes(upper) ? upper : fallback;
}

export async function GET(req: NextRequest) {
  const throttled = await enforceRateLimitResponse(req, FISCAL_QUOTE_POLICY);
  if (throttled) return throttled;

  const sp = req.nextUrl.searchParams;
  const includeProfiles = sp.get("listCountries") === "true";

  const quote = evaluateCountryAdaptiveTax({
    subtotalPiStroops: sp.get("subtotalPiStroops") ?? undefined,
    amountPi: sp.get("amountPi") ?? "10",
    subtotalFiatMinor: sp.get("subtotalFiatMinor")
      ? Number(sp.get("subtotalFiatMinor"))
      : undefined,
    discountBps: sp.get("discountBps") ? Number(sp.get("discountBps")) : 0,
    merchantCountry: sp.get("merchantCountry") ?? process.env.STORE_COUNTRY_CODE ?? "UNSPECIFIED",
    buyerCountry: sp.get("buyerCountry") ?? undefined,
    category: sp.get("category") ?? "LOCAL_RETAIL",
    supplyChannel: parseEnum<SupplyChannel>(sp.get("supplyChannel"), [
      "COUNTER_POS",
      "PHYSICAL_ESCROW",
      "DIGITAL_SERVICE",
    ]),
    buyerAudience: parseEnum<BuyerAudienceType>(
      sp.get("buyerAudience"),
      ["BUYER", "MERCHANT"],
      "BUYER"
    ),
    merchantTaxStatus: parseEnum<MerchantTaxStatus>(
      sp.get("merchantTaxStatus"),
      ["REGISTERED", "SME_EXEMPT", "CUSTOM_OVERRIDE"],
      "REGISTERED"
    ),
    merchantAnnualTurnoverMajor: sp.get("merchantAnnualTurnoverMajor")
      ? Number(sp.get("merchantAnnualTurnoverMajor"))
      : undefined,
    customTaxRateBps: sp.get("customTaxRateBps")
      ? Number(sp.get("customTaxRateBps"))
      : undefined,
    pricingMode: parseEnum<TaxPricingMode>(sp.get("pricingMode"), [
      "TAX_INCLUSIVE",
      "TAX_EXCLUSIVE",
    ]),
    taxBaseMode: parseEnum<FiscalTaxBaseMode>(
      sp.get("taxBaseMode"),
      ["GROSS_NET_OF_TAX", "COMMERCIAL_MARGIN"],
      "GROSS_NET_OF_TAX"
    ),
    protocolLevySchedule: parseEnum<ProtocolLevySchedule>(
      sp.get("protocolLevySchedule"),
      ["STANDARD_ESCROW_150", "QUAD_LEDGER_SERVICE_800"],
      "STANDARD_ESCROW_150"
    ),
    trustScore: sp.get("trustScore") ? Number(sp.get("trustScore")) : 80,
  });

  return NextResponse.json(
    {
      success: true,
      quote: serializeCountryAdaptiveTaxQuote(quote),
      ...(includeProfiles ? { profiles: listSupportedCountryTaxProfiles() } : {}),
    },
    { status: 200 }
  );
}

export async function POST(req: NextRequest) {
  const throttled = await enforceRateLimitResponse(req, FISCAL_QUOTE_POLICY);
  if (throttled) return throttled;

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { success: false, error: "INVALID_JSON_PAYLOAD" },
      { status: 400 }
    );
  }

  const quote = evaluateCountryAdaptiveTax({
    subtotalPiStroops: body.subtotalPiStroops,
    amountPi: body.amountPi,
    subtotalFiatMinor: body.subtotalFiatMinor,
    discountBps: body.discountBps,
    cogsPiStroops: body.cogsPiStroops,
    merchantCountry: body.merchantCountry ?? process.env.STORE_COUNTRY_CODE ?? "UNSPECIFIED",
    buyerCountry: body.buyerCountry,
    isBuyerKycAnchored: body.isBuyerKycAnchored,
    category: body.category,
    supplyChannel: parseEnum<SupplyChannel>(body.supplyChannel, [
      "COUNTER_POS",
      "PHYSICAL_ESCROW",
      "DIGITAL_SERVICE",
    ]),
    buyerAudience: parseEnum<BuyerAudienceType>(
      body.buyerAudience,
      ["BUYER", "MERCHANT"],
      "BUYER"
    ),
    merchantTaxStatus: parseEnum<MerchantTaxStatus>(
      body.merchantTaxStatus,
      ["REGISTERED", "SME_EXEMPT", "CUSTOM_OVERRIDE"],
      "REGISTERED"
    ),
    merchantAnnualTurnoverMajor:
      typeof body.merchantAnnualTurnoverMajor === "number"
        ? body.merchantAnnualTurnoverMajor
        : undefined,
    customTaxRateBps:
      typeof body.customTaxRateBps === "number" ? body.customTaxRateBps : undefined,
    pricingMode: parseEnum<TaxPricingMode>(body.pricingMode, [
      "TAX_INCLUSIVE",
      "TAX_EXCLUSIVE",
    ]),
    taxBaseMode: parseEnum<FiscalTaxBaseMode>(
      body.taxBaseMode,
      ["GROSS_NET_OF_TAX", "COMMERCIAL_MARGIN"],
      "GROSS_NET_OF_TAX"
    ),
    protocolLevySchedule: parseEnum<ProtocolLevySchedule>(
      body.protocolLevySchedule,
      ["STANDARD_ESCROW_150", "QUAD_LEDGER_SERVICE_800"],
      "STANDARD_ESCROW_150"
    ),
    trustScore: typeof body.trustScore === "number" ? body.trustScore : 80,
    treasuryHealthRatio:
      typeof body.treasuryHealthRatio === "number" ? body.treasuryHealthRatio : 1.0,
  });

  return NextResponse.json(
    {
      success: true,
      quote: serializeCountryAdaptiveTaxQuote(quote),
    },
    { status: 200 }
  );
}
