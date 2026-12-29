// Location: app/lib/economics/equalizedEconomicModels.ts
// Reconciled with Whitepaper v2.1 §9 Annex A.1 True PPP Proposal:
//   Eliminates double-counted FX boosts and regressive high-GDP multipliers.
//   Uses `M_raw = (W_ref / W_local)^0.6 * (C_ref / C_local)^0.4` clamped to [0.50, 2.50],
//   scoped strictly to fee rebates / mutual-aid scoring (`neverUnbackedMint: true`).

import {
  computeClampedTruePppMultiplier,
  PPP_MAX_CLAMP,
  PPP_MIN_CLAMP,
} from "./equalizedIncentiveModel";

export interface ExchangeRateOutput {
  modelName: string;
  adjustedReward: number;
  fiatCurrency: string;
  exchangeRateToUSD: number;
  scalingMultiplier: number;
}

const REFERENCE_FX_META: Readonly<
  Record<string, { currency: string; rateToUsd: number }>
> = {
  PH: { currency: "PHP", rateToUsd: 58.5 },
  ID: { currency: "IDR", rateToUsd: 15800 },
  MY: { currency: "MYR", rateToUsd: 4.45 },
  SG: { currency: "SGD", rateToUsd: 1.34 },
  CN: { currency: "CNY", rateToUsd: 7.22 },
  KW: { currency: "KWD", rateToUsd: 0.31 },
  AE: { currency: "AED", rateToUsd: 3.67 },
  SA: { currency: "SAR", rateToUsd: 3.75 },
  ES: { currency: "EUR", rateToUsd: 0.92 },
  MX: { currency: "MXN", rateToUsd: 19.8 },
  US: { currency: "USD", rateToUsd: 1.0 },
};

export function evaluateExchangeRateModel(
  baseReward: number,
  countryCode: string
): ExchangeRateOutput {
  const ppp = computeClampedTruePppMultiplier(countryCode);
  const fx = REFERENCE_FX_META[ppp.normalizedIso2] ?? {
    currency: "USD",
    rateToUsd: 1.0,
  };
  const costFactor = Math.max(
    PPP_MIN_CLAMP,
    Math.min(PPP_MAX_CLAMP, Number(Math.pow(50.0 / ppp.costOfLivingIndex, 0.4).toFixed(4)))
  );

  return {
    modelName: "MODEL_A_PPP_COST_INDEX_CLAMPED",
    adjustedReward: Math.round(baseReward * costFactor * 10000) / 10000,
    fiatCurrency: fx.currency,
    exchangeRateToUSD: fx.rateToUsd,
    scalingMultiplier: Number(costFactor.toFixed(2)),
  };
}

export interface WageOutput {
  modelName: string;
  adjustedReward: number;
  localDailyWageUSD: number;
  scalingMultiplier: number;
}

export function evaluateWageModel(
  baseReward: number,
  countryCode: string
): WageOutput {
  const ppp = computeClampedTruePppMultiplier(countryCode);
  const wageFactor = Math.max(
    PPP_MIN_CLAMP,
    Math.min(PPP_MAX_CLAMP, Number(Math.pow(35.0 / ppp.dailyWageUsd, 0.6).toFixed(4)))
  );

  return {
    modelName: "MODEL_B_PPP_WAGE_PARITY_CLAMPED",
    adjustedReward: Math.round(baseReward * wageFactor * 10000) / 10000,
    localDailyWageUSD: ppp.dailyWageUsd,
    scalingMultiplier: Number(wageFactor.toFixed(2)),
  };
}

export interface CombinedOutput {
  modelName: string;
  adjustedReward: number;
  fxMultiplier: number;
  wageMultiplier: number;
  compositeMultiplier: number;
}

export function evaluateCombinedModel(
  baseReward: number,
  countryCode: string
): CombinedOutput {
  const fxResult = evaluateExchangeRateModel(baseReward, countryCode);
  const wageResult = evaluateWageModel(baseReward, countryCode);
  const ppp = computeClampedTruePppMultiplier(countryCode);

  return {
    modelName: "MODEL_C_TRUE_PPP_ANNEX_A1",
    adjustedReward: Math.round(baseReward * ppp.clampedMultiplier * 10000) / 10000,
    fxMultiplier: fxResult.scalingMultiplier,
    wageMultiplier: wageResult.scalingMultiplier,
    compositeMultiplier: Number(ppp.clampedMultiplier.toFixed(2)),
  };
}
