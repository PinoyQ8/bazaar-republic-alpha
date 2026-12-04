// Location: lib/mesh/trustBooster.ts

export const TS_ACTIVITY_MULTIPLIER: Record<string, number> = {
  OBSERVER: 0.0,
  CITIZEN: 1.0,
  STANDARD: 1.0,
  PIONEER: 1.2,
  NOVICE: 1.5,
  ECO_DEVELOPER: 2.0,
  ACADEMY_CORE: 2.0,
  MESH_GUARDIAN: 2.5,
  MESH_VALIDATOR: 2.5,
  GENESIS: 2.75,
  GENESIS_100: 2.75,
  GENESIS_ELDER: 2.75,
  BAZAAR_FOUNDER: 3.0,
};

export function getTsActivityMultiplier(
  tier?: string | null,
  storedMultiplier?: number | null
): number {
  const normalized = (tier || "").trim().toUpperCase();
  if (normalized && normalized in TS_ACTIVITY_MULTIPLIER) {
    return TS_ACTIVITY_MULTIPLIER[normalized];
  }
  if (
    typeof storedMultiplier === "number" &&
    Number.isFinite(storedMultiplier) &&
    storedMultiplier >= 0
  ) {
    return storedMultiplier;
  }
  return 1.0;
}

export interface BoostedTrustScoreInput {
  currentTrustScore: number;
  baseDelta: number;
  tier?: string | null;
  storedMultiplier?: number | null;
  floor?: number;
  ceiling?: number;
}

export interface BoostedTrustScoreResult {
  newTrustScore: number;
  effectiveDelta: number;
  multiplier: number;
}

/**
 * Scales TrustScore adjustments by the tier's activity booster:
 * - Positive gains scale by `multiplier` (e.g., 3.0x for BAZAAR_FOUNDER)
 * - Negative inactivity/maintenance deltas scale by `1 / multiplier` (e.g., 1/3 decay load)
 * - Clamped strictly to [floor, ceiling] (defaults to [0, 100])
 */
export function computeBoostedTrustScore(
  params: BoostedTrustScoreInput
): BoostedTrustScoreResult {
  const {
    currentTrustScore,
    baseDelta,
    tier,
    storedMultiplier,
    floor = 0,
    ceiling = 100,
  } = params;

  const safeCurrent = Number.isFinite(currentTrustScore) ? currentTrustScore : 0;
  const safeDelta = Number.isFinite(baseDelta) ? baseDelta : 0;
  const multiplier = getTsActivityMultiplier(tier, storedMultiplier);

  let effectiveDelta = 0;
  if (safeDelta >= 0) {
    effectiveDelta = safeDelta * multiplier;
  } else if (multiplier > 0) {
    effectiveDelta = safeDelta / multiplier;
  } else {
    effectiveDelta = safeDelta;
  }

  const rawNext = safeCurrent + effectiveDelta;
  const clamped = Math.max(floor, Math.min(ceiling, rawNext));

  return {
    newTrustScore: parseFloat(clamped.toFixed(2)),
    effectiveDelta: parseFloat(effectiveDelta.toFixed(2)),
    multiplier,
  };
}