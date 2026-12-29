// Location: app/lib/economics/equalizedIncentiveModel.ts
// Reconciled with Whitepaper v2.1 §9 Annex A.1 True PPP Proposal:
//   M_raw = (W_ref / W_local)^0.6 * (C_ref / C_local)^0.4, clamped to [0.50, 2.50].
//
// IMPORTANT EQUITY & SOLVENCY GUARDRAIL:
//   This PPP multiplier applies STRICTLY to protocol fee rebates and Citizen Mutual-Aid
//   eligibility scoring (`neverUnbackedMint: true`) so `1 Pi = 1,000 mBZR` and `CR >= 1.0`
//   reserve parity can never be diluted by regional multipliers.

import { resolveCountryTaxCode } from "@/lib/fiscal/countryAdaptiveTaxEngine";

export interface IncentiveOutput {
  modelName: string;
  baseReward: number;
  countryCode: string;
  normalizedIso2: string;
  localOpportunityCostFactor: number;
  equalizedReward: number;
  applicationScope: "FEE_REBATE_AND_MUTUAL_AID_ONLY";
  neverUnbackedMint: true;
}

interface CountryPppAnchors {
  dailyWageUsd: number;
  costOfLivingIndex: number; // Global median reference = 50.0
}

const W_REF_USD = 35.0;
const C_REF_INDEX = 50.0;
export const PPP_MIN_CLAMP = 0.50;
export const PPP_MAX_CLAMP = 2.50;

const COUNTRY_PPP_ANCHORS: Readonly<Record<string, CountryPppAnchors>> = {
  PH: { dailyWageUsd: 15.0, costOfLivingIndex: 34.0 },
  ID: { dailyWageUsd: 14.0, costOfLivingIndex: 31.0 },
  VN: { dailyWageUsd: 14.5, costOfLivingIndex: 32.0 },
  NG: { dailyWageUsd: 10.0, costOfLivingIndex: 28.0 },
  IN: { dailyWageUsd: 12.0, costOfLivingIndex: 26.0 },
  MY: { dailyWageUsd: 28.0, costOfLivingIndex: 38.0 },
  CN: { dailyWageUsd: 36.0, costOfLivingIndex: 42.0 },
  MX: { dailyWageUsd: 24.0, costOfLivingIndex: 41.0 },
  BR: { dailyWageUsd: 25.0, costOfLivingIndex: 40.0 },
  ES: { dailyWageUsd: 78.0, costOfLivingIndex: 62.0 },
  KW: { dailyWageUsd: 85.0, costOfLivingIndex: 64.0 },
  AE: { dailyWageUsd: 90.0, costOfLivingIndex: 68.0 },
  SA: { dailyWageUsd: 72.0, costOfLivingIndex: 58.0 },
  SG: { dailyWageUsd: 115.0, costOfLivingIndex: 86.0 },
  US: { dailyWageUsd: 110.0, costOfLivingIndex: 82.0 },
};

export function computeClampedTruePppMultiplier(rawCountryCode: string): {
  normalizedIso2: string;
  rawMultiplier: number;
  clampedMultiplier: number;
  dailyWageUsd: number;
  costOfLivingIndex: number;
} {
  const iso2 = resolveCountryTaxCode(rawCountryCode);
  const anchor = COUNTRY_PPP_ANCHORS[iso2] ?? {
    dailyWageUsd: W_REF_USD,
    costOfLivingIndex: C_REF_INDEX,
  };

  const rawMultiplier =
    Math.pow(W_REF_USD / anchor.dailyWageUsd, 0.6) *
    Math.pow(C_REF_INDEX / anchor.costOfLivingIndex, 0.4);

  const clampedMultiplier = Math.max(
    PPP_MIN_CLAMP,
    Math.min(PPP_MAX_CLAMP, Number(rawMultiplier.toFixed(4)))
  );

  return {
    normalizedIso2: iso2,
    rawMultiplier: Number(rawMultiplier.toFixed(4)),
    clampedMultiplier,
    dailyWageUsd: anchor.dailyWageUsd,
    costOfLivingIndex: anchor.costOfLivingIndex,
  };
}

export function evaluateEqualizedIncentive(
  baseReward: number,
  countryCode: string
): IncentiveOutput {
  const ppp = computeClampedTruePppMultiplier(countryCode);
  const equalizedReward = Math.round(baseReward * ppp.clampedMultiplier * 10000) / 10000;

  return {
    modelName: "TRUE_PPP_ANNEX_A1_CLAMPED_V2",
    baseReward,
    countryCode,
    normalizedIso2: ppp.normalizedIso2,
    localOpportunityCostFactor: ppp.clampedMultiplier,
    equalizedReward,
    applicationScope: "FEE_REBATE_AND_MUTUAL_AID_ONLY",
    neverUnbackedMint: true,
  };
}
