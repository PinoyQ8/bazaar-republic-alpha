/**
 * Bazaar Republic — Academy Simulators Lab Engine (Read-Only, Client-Safe BigInt)
 *
 * Strictly standalone, zero-mutation community sandbox:
 * - Reuses read-only BigInt math from goldPegFeasibility.ts and tokenomics evaluator.
 * - Never writes to DB, never calls /api/mint, /api/redeem, /api/swap, or /api/staking/deposit.
 * - Keeps the archived 1mg Au gold-peg lens strictly opt-in behind a NON-MAINNET R&D gate.
 */

import {
  BPS_DENOMINATOR,
  DailyEnvironmentFrame,
  ENetworkTelemetrySnapshot,
  FeasibilitySimConfig,
  MAX_SUPPLY_MBZR_SUBUNITS,
  ModelScenarioRunResult,
  STROOPS_PER_PI,
  SUBUNITS_PER_MBZR,
  SimulationWindowDays,
  clampBigInt,
  computeExactBreakConditions,
  computeGoldImpliedPiStroopsPerMbzr,
  computeGoldMbzrSubunitsPerPi,
  computeGoldParityPiUsdE7,
  computeUsdPerMgGoldE7,
  createDefaultFeasibilityConfig,
  format7Decimals,
  formatBpsPct,
  formatRatioBps,
  formatScaled7,
  formatUsdE7,
  generateDeterministicScenarioFrames,
  parseDecimalTo7Decimals,
  simulateModelScenario,
} from "@/app/lib/economics/sim/goldPegFeasibility";
import {
  TOKENOMICS_PARAMETER_KEYS,
  TOKENOMICS_PARAMETER_SPECS,
  type NetworkEpochInput,
  type TokenomicsParameterKey,
} from "@/app/lib/economics/tokenomics/schema";
import {
  createDefaultTokenomicsConfig,
  setParameterManualOverride,
} from "@/app/lib/economics/tokenomics/overrides";
import { evaluateTokenomicsEngine } from "@/app/lib/economics/tokenomics/evaluator";
import { formatParameterValue } from "@/app/lib/economics/tokenomics/invariants";

export type LabPresetId =
  | "baseline-1000"
  | "pi-drop-35"
  | "oracle-stale-36h"
  | "pi-compute-shift";

export interface LabPresetDefinition {
  id: LabPresetId;
  label: string;
  shortLabel: string;
  badge: string;
  summary: string;
  stressDetail: string;
}

export const LAB_PRESETS: readonly LabPresetDefinition[] = [
  {
    id: "baseline-1000",
    label: "Baseline 1:1,000",
    shortLabel: "Baseline 1:1k",
    badge: "NORMAL",
    summary:
      "Canonical Article III peg (1 Pi = 1,000 mBZR) under balanced E-Network load, 94.5% SoloHost SLA, and mild market drift.",
    stressDetail: "Pi ±6% oscillation · XAU +3.6%/yr drift · 0h oracle lag · 65% infra load",
  },
  {
    id: "pi-drop-35",
    label: "Pi -35% Shock",
    shortLabel: "Pi -35% Shock",
    badge: "VOLATILITY",
    summary:
      "Sharp -35.00% Pi/USD drawdown paired with +10% gold safe-haven bid, 2.2x exit pressure, and brief node congestion.",
    stressDetail: "Pi -35% trough · XAU +10% rally · 2.2x redemptions · 89.5% min SLA",
  },
  {
    id: "oracle-stale-36h",
    label: "Oracle Stale 36h",
    shortLabel: "Oracle 36h",
    badge: "STALE FEED",
    summary:
      "36-hour external feed & telemetry freeze while spot Pi moves -22% (+6% XAU) during freeze #1 and snaps +18% in freeze #2.",
    stressDetail: "36h freeze windows · >30 bps mint arb / >50 bps melt arb triggers",
  },
  {
    id: "pi-compute-shift",
    label: "Pi-Compute Basket Shift",
    shortLabel: "Compute Shift",
    badge: "TELEMETRY",
    summary:
      "Sustained E-Network surge: 97% SoloHost SLA, 88–92% relay/storage/bandwidth load, and 1.75x swap & escrow fee velocity.",
    stressDetail: "Uptime 97% · Infra 90% · Fee velocity 1.75x · Corridor [0.85x, 1.15x]",
  },
] as const;

export interface GovernanceParamCatalogEntry {
  key: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  defaultValue: number;
  category: "ADJUDICATOR" | "TOKENOMICS" | "IMMUTABLE";
  note: string;
  tokenomicsKey?: TokenomicsParameterKey;
}

export const GOVERNANCE_PARAM_CATALOG: readonly GovernanceParamCatalogEntry[] = [
  {
    key: "NODE_YIELD_SPLIT_PCT",
    label: "Node / Staker Yield Split (%)",
    unit: "%",
    min: 50,
    max: 85,
    defaultValue: 70,
    category: "ADJUDICATOR",
    note: "Maps directly to stakerFeeShareBps (remaining 15%–50% accrues to POL vault reserves).",
    tokenomicsKey: "stakerFeeShareBps",
  },
  {
    key: "UPTIME_SHIELD_TARGET_PCT",
    label: "Uptime Shield SLA Target (%)",
    unit: "%",
    min: 85,
    max: 99,
    defaultValue: 92,
    category: "ADJUDICATOR",
    note: "Sets SoloHost SLA shield target affecting fee rebates and Pi-Compute Basket uptime score.",
  },
  {
    key: "MERCHANT_TRADE_LEVY_BPS",
    label: "Merchant Trade Levy (bps)",
    unit: "bps",
    min: 50,
    max: 500,
    defaultValue: 100,
    category: "ADJUDICATOR",
    note: "Marketplace commerce fee levy (100 bps = 1.00%); scales escrow fee inflows to POL reserves.",
  },
  {
    key: "ESCROW_TIMELOCK_HOURS",
    label: "Escrow Timelock Window (hours)",
    unit: "hours",
    min: 24,
    max: 168,
    defaultValue: 48,
    category: "ADJUDICATOR",
    note: "Buyer protection timelock duration (48h default); neutral to 1:1,000 solvency invariant.",
  },
  {
    key: "DISPUTE_MIN_BOND_MBZR",
    label: "Min Dispute Bond (mBZR)",
    unit: "mBZR",
    min: 50,
    max: 5000,
    defaultValue: 100,
    category: "ADJUDICATOR",
    note: "Minimum juror/dispute bond (75/25 Schelling split remains constitutionally fixed).",
  },
  {
    key: "MUTUAL_AID_ALLOCATION",
    label: "Mutual Aid Allocation (mBZR)",
    unit: "mBZR",
    min: 50,
    max: 50000,
    defaultValue: 2500,
    category: "ADJUDICATOR",
    note: "Community grant draw measured against remaining 1B mBZR supply headroom.",
  },
  {
    key: "swapFeeBps",
    label: "Base Swap Fee (bps)",
    unit: "bps",
    min: 5,
    max: 150,
    defaultValue: 30,
    category: "TOKENOMICS",
    note: "Dynamic Tokenomics base Pi <-> mBZR swap fee (30 bps = 0.30%).",
    tokenomicsKey: "swapFeeBps",
  },
  {
    key: "meltExitTariffBps",
    label: "L1 Melt Exit Tariff (bps)",
    unit: "bps",
    min: 25,
    max: 300,
    defaultValue: 50,
    category: "TOKENOMICS",
    note: "Redemption exit tariff protecting vault CR during outflow surges (50 bps = 0.50%).",
    tokenomicsKey: "meltExitTariffBps",
  },
  {
    key: "stakerFeeShareBps",
    label: "Staker Fee Share (bps)",
    unit: "bps",
    min: 5000,
    max: 8500,
    defaultValue: 7000,
    category: "TOKENOMICS",
    note: "Exact staker share in bps; POL treasury receives 10,000 - stakerFeeShareBps.",
    tokenomicsKey: "stakerFeeShareBps",
  },
  {
    key: "feeRebateBps",
    label: "Pioneer Fee Rebate (bps)",
    unit: "bps",
    min: 0,
    max: 5000,
    defaultValue: 1000,
    category: "TOKENOMICS",
    note: "Discount off base swap fee for active high-uptime Pioneers.",
    tokenomicsKey: "feeRebateBps",
  },
];

const IMMUTABLE_CONSTITUTIONAL_MAP: Record<string, { article: string; detail: string }> = {
  PI_MBZR_PEG_RATIO: {
    article: "Article III (Monetary & Solvency Integrity)",
    detail:
      "The 1 Pi = 1,000 mBZR peg is constitutionally locked on Mainnet and cannot be altered via governance.",
  },
  MBZR_MAX_SUPPLY_CAP: {
    article: "Article III (Monetary & Solvency Integrity)",
    detail:
      "The 1,000,000,000 mBZR hard supply cap is permanently immutable.",
  },
  CHAMBER_GLOBAL_WEIGHT_CAP: {
    article: "Article II (Chamber Parity & Anti-Capture)",
    detail:
      "Each of the 5 Constitutional Chambers is permanently capped at 20% global weight.",
  },
  VRF_ELDER_PANEL_SIZE: {
    article: "Article IV (Justice & Continuity Shields)",
    detail:
      "5-Elder VRF jury size and 75/25 Schelling bond split are constitutionally fixed.",
  },
  HEIR_INACTIVITY_DAYS: {
    article: "Article IV (Justice & Continuity Shields)",
    detail:
      "90-day inactivity timer + 14-day grace succession shield cannot be weakened via standard proposals.",
  },
};

export interface ProposalDryRunInput {
  proposalId: string;
  proposalTitle: string;
  chamber: string;
  targetParameter: string;
  proposedValueRaw: string;
}

export interface ProposalDryRunOutcome {
  isActive: boolean;
  status:
    | "IDLE"
    | "VALID"
    | "OUT_OF_BOUNDS"
    | "CONSTITUTIONALLY_LOCKED"
    | "POLICY_TEXT";
  headline: string;
  detail: string;
  boundsLabel: string | null;
  normalizedParamKey: string;
  parsedNumericValue: number | null;
  autoFormatted: string | null;
  proposedFormatted: string | null;
  effectiveFormatted: string | null;
  clampedNotice: string | null;
  configOverrides: Partial<FeasibilitySimConfig>;
}

function applyMult(base: bigint, multBps: bigint): bigint {
  const safe = multBps > 500n ? multBps : 500n;
  return (base * safe) / BPS_DENOMINATOR;
}

/**
 * Generate deterministic daily frames tailored to each named community lab preset.
 */
export function generateLabPresetFrames(
  config: FeasibilitySimConfig,
  presetId: LabPresetId,
  windowDays: SimulationWindowDays
): DailyEnvironmentFrame[] {
  if (presetId === "baseline-1000") {
    return generateDeterministicScenarioFrames(config, windowDays, "NORMAL");
  }

  const frames: DailyEnvironmentFrame[] = [];
  let lastFreshXau = config.xauUsdE7;
  let lastFreshPi = config.piUsdE7;
  let lastFreshTelemetry: ENetworkTelemetrySnapshot = {
    nodeUptimeSlaBps: 9_450n,
    relayUtilBps: 6_500n,
    storageUtilBps: 6_500n,
    bandwidthUtilBps: 6_500n,
    swapFeeVelocityBps: 10_000n,
    escrowFeeVelocityBps: 10_000n,
  };

  for (let day = 1; day <= windowDays; day += 1) {
    let piMultBps = BPS_DENOMINATOR;
    let xauMultBps = BPS_DENOMINATOR;
    let oracleStaleHours = 0;
    let telemetryStaleHours = 0;

    let nodeUptimeSlaBps = 9_450n;
    let relayUtilBps = 6_600n;
    let storageUtilBps = 6_500n;
    let bandwidthUtilBps = 6_550n;
    let swapFeeVelocityBps = 10_200n;
    let escrowFeeVelocityBps = 10_100n;

    let organicMintMultBps = 10_000n;
    let organicRedeemMultBps = 10_000n;
    let swapVolMultBps = 10_000n;
    let escrowFeeMultBps = 10_000n;

    if (presetId === "pi-drop-35") {
      // Deterministic -35.00% Pi shock + +10.00% XAU safe-haven bid
      let stressBps = 0n;
      if (day >= 6 && day <= 14) {
        stressBps = clampBigInt(BigInt(day - 5) * 1_112n, 0n, BPS_DENOMINATOR);
      } else if (day > 14 && day <= 20) {
        stressBps = BPS_DENOMINATOR; // sustained -35% trough
      } else if (day > 20 && day <= 30) {
        stressBps = BPS_DENOMINATOR - BigInt(day - 20) * 550n;
      } else if (day >= 42 && day <= 52) {
        stressBps = clampBigInt(4_500n + BigInt(day - 41) * 550n, 0n, 9_500n);
      } else if (day > 52 && day <= 60) {
        stressBps = 9_500n - BigInt(day - 52) * 500n;
      } else if (day >= 72 && day <= 82) {
        stressBps = clampBigInt(5_500n + BigInt(day - 71) * 450n, 0n, BPS_DENOMINATOR);
      } else if (day > 82) {
        stressBps = BPS_DENOMINATOR - BigInt(day - 82) * 350n;
      } else {
        stressBps = 1_500n;
      }
      stressBps = clampBigInt(stressBps, 0n, BPS_DENOMINATOR);

      piMultBps = BPS_DENOMINATOR - (3_500n * stressBps) / BPS_DENOMINATOR; // exact -35.00% trough
      xauMultBps = BPS_DENOMINATOR + (1_000n * stressBps) / BPS_DENOMINATOR; // +10.00% gold rally

      nodeUptimeSlaBps = clampBigInt(
        9_500n - (550n * stressBps) / BPS_DENOMINATOR,
        8_950n,
        9_700n
      );
      relayUtilBps = 6_500n + (2_200n * stressBps) / BPS_DENOMINATOR;
      storageUtilBps = 6_500n + (1_300n * stressBps) / BPS_DENOMINATOR;
      bandwidthUtilBps = 6_500n + (2_100n * stressBps) / BPS_DENOMINATOR;
      swapFeeVelocityBps = 10_000n + (7_500n * stressBps) / BPS_DENOMINATOR;
      escrowFeeVelocityBps = 10_000n + (3_500n * stressBps) / BPS_DENOMINATOR;

      organicMintMultBps = 7_500n;
      organicRedeemMultBps = 10_000n + (12_000n * stressBps) / BPS_DENOMINATOR; // up to 2.2x exits
      swapVolMultBps = 10_000n + (10_000n * stressBps) / BPS_DENOMINATOR;
      escrowFeeMultBps = 10_000n + (3_000n * stressBps) / BPS_DENOMINATOR;
    } else if (presetId === "oracle-stale-36h") {
      // Exact 36-hour oracle/telemetry freeze windows (24h on day 1 of freeze, 36h on day 2)
      const freeze1 = day === 10 || day === 11;
      const freeze2 = day === 40 || day === 41;
      const freeze3 = day === 70 || day === 71;

      if (freeze1) {
        const step = day === 10 ? 1n : 2n;
        oracleStaleHours = day === 10 ? 24 : 36;
        telemetryStaleHours = oracleStaleHours;
        piMultBps = BPS_DENOMINATOR - step * 1_100n; // -22% during 36h freeze
        xauMultBps = BPS_DENOMINATOR + step * 300n; // +6% during 36h freeze
        nodeUptimeSlaBps = 9_450n - step * 250n;
        relayUtilBps = 6_500n - step * 500n;
        storageUtilBps = 6_500n - step * 250n;
        bandwidthUtilBps = 6_500n - step * 500n;
        swapFeeVelocityBps = 10_000n - step * 1_000n;
        escrowFeeVelocityBps = 10_000n - step * 900n;
      } else if (day > 11 && day < 40) {
        const rec = BigInt(Math.min(day - 11, 10));
        piMultBps = 7_800n + rec * 140n;
        xauMultBps = 10_600n - rec * 25n;
      } else if (freeze2) {
        const step = day === 40 ? 1n : 2n;
        oracleStaleHours = day === 40 ? 24 : 36;
        telemetryStaleHours = oracleStaleHours;
        // Sharp +18% Pi snapback during freeze -> stale melt-arb drain
        piMultBps = 9_200n + step * 900n;
        xauMultBps = 10_350n - step * 200n;
        nodeUptimeSlaBps = 9_500n + step * 100n;
        relayUtilBps = 6_800n + step * 600n;
        bandwidthUtilBps = 6_800n + step * 600n;
        swapFeeVelocityBps = 10_500n + step * 1_500n;
      } else if (day > 41 && day < 70) {
        const settle = BigInt(Math.min(day - 41, 10));
        piMultBps = 11_000n - settle * 120n;
        xauMultBps = 9_950n + settle * 45n;
      } else if (freeze3) {
        const step = day === 70 ? 1n : 2n;
        oracleStaleHours = day === 70 ? 24 : 36;
        telemetryStaleHours = oracleStaleHours;
        piMultBps = 9_800n - step * 1_250n; // -25% drop
        xauMultBps = 10_400n + step * 400n; // +8% gold spike
        nodeUptimeSlaBps = 9_400n - step * 300n;
        relayUtilBps = 6_600n - step * 600n;
      } else if (day >= 72) {
        piMultBps = 7_500n;
        xauMultBps = 11_200n;
      }
    } else if (presetId === "pi-compute-shift") {
      // Sustained E-Network utilization, SLA excellence & swap/escrow fee velocity surge
      const rampBps = clampBigInt(BigInt(day) * 700n, 1_500n, BPS_DENOMINATOR);
      piMultBps = BPS_DENOMINATOR + (day % 2 === 0 ? 250n : -250n); // calm +/-2.5% Pi
      xauMultBps = BPS_DENOMINATOR + BigInt(day) * 2n; // gentle gold drift

      nodeUptimeSlaBps = clampBigInt(
        9_350n + (450n * rampBps) / BPS_DENOMINATOR,
        9_200n,
        9_850n
      );
      relayUtilBps = clampBigInt(
        6_600n + (2_500n * rampBps) / BPS_DENOMINATOR,
        6_500n,
        9_200n
      );
      storageUtilBps = clampBigInt(
        6_500n + (2_200n * rampBps) / BPS_DENOMINATOR,
        6_500n,
        8_800n
      );
      bandwidthUtilBps = clampBigInt(
        6_600n + (2_400n * rampBps) / BPS_DENOMINATOR,
        6_500n,
        9_100n
      );
      swapFeeVelocityBps = clampBigInt(
        10_500n + (7_500n * rampBps) / BPS_DENOMINATOR,
        10_000n,
        18_500n
      );
      escrowFeeVelocityBps = clampBigInt(
        10_500n + (6_500n * rampBps) / BPS_DENOMINATOR,
        10_000n,
        17_500n
      );

      organicMintMultBps = 12_500n;
      organicRedeemMultBps = 9_000n;
      swapVolMultBps = 16_500n;
      escrowFeeMultBps = 16_000n;
    }

    const trueXauUsdE7 = applyMult(config.xauUsdE7, xauMultBps);
    const truePiUsdE7 = applyMult(config.piUsdE7, piMultBps);
    const trueTelemetry: ENetworkTelemetrySnapshot = {
      nodeUptimeSlaBps: clampBigInt(nodeUptimeSlaBps, 0n, BPS_DENOMINATOR),
      relayUtilBps: clampBigInt(relayUtilBps, 0n, BPS_DENOMINATOR),
      storageUtilBps: clampBigInt(storageUtilBps, 0n, BPS_DENOMINATOR),
      bandwidthUtilBps: clampBigInt(bandwidthUtilBps, 0n, BPS_DENOMINATOR),
      swapFeeVelocityBps: clampBigInt(swapFeeVelocityBps, 0n, 30_000n),
      escrowFeeVelocityBps: clampBigInt(escrowFeeVelocityBps, 0n, 30_000n),
    };

    const oracleXauUsdE7 = oracleStaleHours > 0 ? lastFreshXau : trueXauUsdE7;
    const oraclePiUsdE7 = oracleStaleHours > 0 ? lastFreshPi : truePiUsdE7;
    const reportedTelemetry =
      telemetryStaleHours > 0 ? lastFreshTelemetry : trueTelemetry;

    if (oracleStaleHours === 0) {
      lastFreshXau = trueXauUsdE7;
      lastFreshPi = truePiUsdE7;
    }
    if (telemetryStaleHours === 0) {
      lastFreshTelemetry = trueTelemetry;
    }

    frames.push({
      day,
      trueXauUsdE7,
      truePiUsdE7,
      oracleXauUsdE7,
      oraclePiUsdE7,
      oracleStaleHours,
      trueTelemetry,
      reportedTelemetry,
      telemetryStaleHours,
      organicMintMbzrSubunits:
        (config.baseDailyOrganicMintMbzrSubunits * organicMintMultBps) /
        BPS_DENOMINATOR,
      organicRedeemMbzrSubunits:
        (config.baseDailyOrganicRedeemMbzrSubunits * organicRedeemMultBps) /
        BPS_DENOMINATOR,
      swapVolumePiStroops:
        (config.baseDailySwapVolumePiStroops * swapVolMultBps) / BPS_DENOMINATOR,
      escrowFeePiStroops:
        (config.baseDailyEscrowFeePiStroops * escrowFeeMultBps) / BPS_DENOMINATOR,
    });
  }

  return frames;
}

function isTokenomicsKey(raw: string): raw is TokenomicsParameterKey {
  return (TOKENOMICS_PARAMETER_KEYS as readonly string[]).includes(raw);
}

/**
 * Evaluate a DAO proposal parameter dry-run (from URL query params or manual lab selection)
 * without mutating any live state.
 */
export function evaluateProposalDryRun(
  input: ProposalDryRunInput,
  baseConfig: FeasibilitySimConfig
): ProposalDryRunOutcome {
  const trimmedParam = input.targetParameter.trim();
  const trimmedVal = input.proposedValueRaw.trim();
  const hasAny =
    input.proposalId.trim().length > 0 ||
    trimmedParam.length > 0 ||
    trimmedVal.length > 0;

  if (!hasAny) {
    return {
      isActive: false,
      status: "IDLE",
      headline: "No proposal pre-filled",
      detail:
        "Choose a DAO parameter below or open this lab from any Governance Proposal card via \"Simulate in Lab\".",
      boundsLabel: null,
      normalizedParamKey: "",
      parsedNumericValue: null,
      autoFormatted: null,
      proposedFormatted: null,
      effectiveFormatted: null,
      clampedNotice: null,
      configOverrides: {},
    };
  }

  const upperKey = trimmedParam.toUpperCase();

  // 1. Constitutional Lock Check
  if (IMMUTABLE_CONSTITUTIONAL_MAP[upperKey]) {
    const lock = IMMUTABLE_CONSTITUTIONAL_MAP[upperKey];
    return {
      isActive: true,
      status: "CONSTITUTIONALLY_LOCKED",
      headline: `Constitutional Lock · ${lock.article}`,
      detail: lock.detail,
      boundsLabel: "IMMUTABLE",
      normalizedParamKey: upperKey,
      parsedNumericValue: trimmedVal ? Number(trimmedVal) : null,
      autoFormatted: null,
      proposedFormatted: trimmedVal || null,
      effectiveFormatted: "REJECTED BY ADJUDICATOR",
      clampedNotice: "Cannot be modified via governance ballot.",
      configOverrides: {},
    };
  }

  const parsedNum =
    trimmedVal !== "" && Number.isFinite(Number(trimmedVal))
      ? Number(trimmedVal)
      : null;

  // Build deterministic healthy network epoch input for Dynamic Tokenomics preview
  const epochInput: NetworkEpochInput = {
    epochNumber: 12,
    circulatingMbzrSubunits: baseConfig.initialCirculatingMbzrSubunits,
    vaultCollateralPiStroops:
      (baseConfig.initialCirculatingMbzrSubunits *
        baseConfig.initialCollateralRatioBps) /
      (1_000n * BPS_DENOMINATOR),
    epochSwapVolumePiStroops: baseConfig.baseDailySwapVolumePiStroops,
    epochMintDemandMbzrSubunits: baseConfig.dailyMintQuotaMbzrSubunits,
    unbondingQueuePiStroops: 500n * STROOPS_PER_PI,
    totalStakedPiStroops: 10_000n * STROOPS_PER_PI,
    networkUptimeShieldPct: 95,
  };
  const defaultTokCfg = createDefaultTokenomicsConfig();

  // 2. Direct Dynamic Tokenomics Parameter Key
  if (isTokenomicsKey(trimmedParam)) {
    const spec = TOKENOMICS_PARAMETER_SPECS[trimmedParam];
    const boundsLabel = `[${formatParameterValue(trimmedParam, spec.min)} .. ${formatParameterValue(trimmedParam, spec.max)}]`;

    if (parsedNum === null || parsedNum < 0) {
      return {
        isActive: true,
        status: "OUT_OF_BOUNDS",
        headline: `${spec.label} requires a valid non-negative integer`,
        detail: `Enter an integer value inside ${boundsLabel}.`,
        boundsLabel,
        normalizedParamKey: trimmedParam,
        parsedNumericValue: parsedNum,
        autoFormatted: formatParameterValue(trimmedParam, spec.defaultValue),
        proposedFormatted: trimmedVal || "—",
        effectiveFormatted: null,
        clampedNotice: null,
        configOverrides: {},
      };
    }

    const candidateBigInt = BigInt(Math.round(parsedNum));
    const overrideRes = setParameterManualOverride(
      defaultTokCfg,
      trimmedParam,
      candidateBigInt,
      {
        updatedBy: "ACADEMY_LAB_DRY_RUN",
        reason: `Read-only proposal simulation (${input.proposalId || "custom"})`,
        networkInput: epochInput,
      }
    );

    const evalCfg = overrideRes.ok ? overrideRes.config : defaultTokCfg;
    const evaluation = evaluateTokenomicsEngine(evalCfg, epochInput);
    const paramState = evaluation.parameters[trimmedParam];

    const configOverrides: Partial<FeasibilitySimConfig> = {};
    if (overrideRes.ok) {
      if (trimmedParam === "swapFeeBps") {
        configOverrides.swapFeeBps = paramState.effectiveValue;
      } else if (trimmedParam === "meltExitTariffBps") {
        configOverrides.meltTariffBps = paramState.effectiveValue;
      } else if (trimmedParam === "stakerFeeShareBps") {
        configOverrides.polFeeShareBps =
          BPS_DENOMINATOR - paramState.effectiveValue;
      } else if (trimmedParam === "epochMintQuotaMbzrSubunits") {
        configOverrides.dailyMintQuotaMbzrSubunits = paramState.effectiveValue;
      }
    }

    return {
      isActive: true,
      status: overrideRes.ok ? "VALID" : "OUT_OF_BOUNDS",
      headline: overrideRes.ok
        ? `${spec.label} within constitutional bounds`
        : `${spec.label} rejected by hard invariant guard`,
      detail: overrideRes.ok
        ? spec.description
        : overrideRes.errors.map((e) => e.message).join(" "),
      boundsLabel,
      normalizedParamKey: trimmedParam,
      parsedNumericValue: parsedNum,
      autoFormatted: formatParameterValue(trimmedParam, paramState.autoValue),
      proposedFormatted: formatParameterValue(trimmedParam, candidateBigInt),
      effectiveFormatted: overrideRes.ok
        ? formatParameterValue(trimmedParam, paramState.effectiveValue)
        : "BLOCKED",
      clampedNotice:
        paramState.clampsApplied.length > 0
          ? paramState.clampsApplied.map((c) => c.detail).join(" ")
          : null,
      configOverrides,
    };
  }

  // 3. Registered Governance Adjudicator Parameter
  const catalogHit = GOVERNANCE_PARAM_CATALOG.find(
    (entry) => entry.key.toUpperCase() === upperKey
  );

  if (catalogHit) {
    const boundsLabel = `${catalogHit.min.toLocaleString()} – ${catalogHit.max.toLocaleString()} ${catalogHit.unit}`;
    if (parsedNum === null) {
      return {
        isActive: true,
        status: "POLICY_TEXT",
        headline: `${catalogHit.label} (no numeric override supplied)`,
        detail: `${catalogHit.note} Enter a proposed value within ${boundsLabel} to simulate its impact.`,
        boundsLabel,
        normalizedParamKey: catalogHit.key,
        parsedNumericValue: null,
        autoFormatted: `${catalogHit.defaultValue} ${catalogHit.unit}`,
        proposedFormatted: "Not specified",
        effectiveFormatted: `${catalogHit.defaultValue} ${catalogHit.unit}`,
        clampedNotice: null,
        configOverrides: {},
      };
    }

    const inBounds = parsedNum >= catalogHit.min && parsedNum <= catalogHit.max;
    const configOverrides: Partial<FeasibilitySimConfig> = {};
    let extraNote = catalogHit.note;

    if (inBounds) {
      if (catalogHit.key === "NODE_YIELD_SPLIT_PCT") {
        const stakerBps = BigInt(Math.round(parsedNum * 100));
        const polBps = BPS_DENOMINATOR - stakerBps;
        configOverrides.polFeeShareBps = polBps;
        extraNote = `Routes ${parsedNum}% of real fees to SoloHost nodes and ${formatBpsPct(polBps)} to POL vault reserves.`;
      } else if (catalogHit.key === "UPTIME_SHIELD_TARGET_PCT") {
        const targetBps = BigInt(Math.round(parsedNum * 100));
        configOverrides.computeBasket = {
          ...baseConfig.computeBasket,
          targetUptimeSlaBps: targetBps,
        };
        extraNote = `Shifts SoloHost Uptime Shield baseline to ${parsedNum}% (updating Pi-Compute Basket SLA normalization).`;
      } else if (catalogHit.key === "MERCHANT_TRADE_LEVY_BPS") {
        // Scale daily escrow fee stream proportionally vs 100 bps default levy
        const scaledEscrowFees =
          (baseConfig.baseDailyEscrowFeePiStroops * BigInt(Math.round(parsedNum))) /
          100n;
        configOverrides.baseDailyEscrowFeePiStroops = scaledEscrowFees;
        extraNote = `Adjusts marketplace levy to ${parsedNum} bps (${(parsedNum / 100).toFixed(2)}%), scaling POL escrow fee inflow to ${formatScaled7(scaledEscrowFees, 2)} Pi/day.`;
      } else if (catalogHit.key === "MUTUAL_AID_ALLOCATION") {
        const grantSubunits = BigInt(Math.round(parsedNum)) * SUBUNITS_PER_MBZR;
        const remaining =
          MAX_SUPPLY_MBZR_SUBUNITS - baseConfig.initialCirculatingMbzrSubunits;
        const shareBps = (grantSubunits * 100_000n) / remaining;
        extraNote = `Allocates ${parsedNum.toLocaleString()} mBZR (${(parsedNum / 1000).toFixed(3)} Pi eq · ${(Number(shareBps) / 1000).toFixed(4)}% of remaining 1B supply headroom).`;
      }
    }

    return {
      isActive: true,
      status: inBounds ? "VALID" : "OUT_OF_BOUNDS",
      headline: inBounds
        ? `${catalogHit.label} passes Adjudicator bounds`
        : `${catalogHit.label} exceeds Article V bounds`,
      detail: inBounds
        ? extraNote
        : `Proposed value ${parsedNum} ${catalogHit.unit} is outside allowed bounds (${boundsLabel}).`,
      boundsLabel,
      normalizedParamKey: catalogHit.key,
      parsedNumericValue: parsedNum,
      autoFormatted: `${catalogHit.defaultValue} ${catalogHit.unit}`,
      proposedFormatted: `${parsedNum} ${catalogHit.unit}`,
      effectiveFormatted: inBounds ? `${parsedNum} ${catalogHit.unit}` : "REJECTED",
      clampedNotice: inBounds
        ? null
        : `Hard Adjudicator reject: must stay within ${boundsLabel}.`,
      configOverrides,
    };
  }

  // 4. Qualitative / Custom Policy Text Proposal
  return {
    isActive: true,
    status: "POLICY_TEXT",
    headline: trimmedParam
      ? `Policy / Custom Target: ${trimmedParam}`
      : "Qualitative Policy Proposal Dry-Run",
    detail:
      "No registered numeric tokenomics lever matched; running baseline stress envelope with canonical 1:1,000 invariants intact for DAO review.",
    boundsLabel: "ELDER_REVIEW",
    normalizedParamKey: trimmedParam || "POLICY_TEXT",
    parsedNumericValue: parsedNum,
    autoFormatted: "Canonical 1:1,000",
    proposedFormatted: trimmedVal || "Policy Text",
    effectiveFormatted: "Canonical 1:1,000",
    clampedNotice:
      "Qualitative proposals route through Council of Elders constitutional review.",
    configOverrides: {},
  };
}

export interface LabSimulationBundle {
  preset: LabPresetDefinition;
  windowDays: SimulationWindowDays;
  config: FeasibilitySimConfig;
  proposalOutcome: ProposalDryRunOutcome;
  baselineRun: ModelScenarioRunResult;
  computeBasketRun: ModelScenarioRunResult;
  archivedGoldRun: ModelScenarioRunResult;
  goldUsdPerMgE7: bigint;
  goldParityPiUsdE7: bigint;
  goldImpliedPiPerMbzr: bigint;
  goldImpliedMbzrPerPi: bigint;
  goldBreakPiDropBps: bigint;
  goldBreakPiUsdE7: bigint;
  goldBreakXauRiseBps: bigint;
  goldBreakXauUsdE7: bigint;
  brownfield110kCrBps: bigint;
}

export function runCommunityLabSimulation(params: {
  presetId: LabPresetId;
  windowDays: SimulationWindowDays;
  initialCrBps: bigint;
  circuitBreaker24h: boolean;
  xauUsdStr: string;
  piUsdStr: string;
  proposal: ProposalDryRunInput;
}): LabSimulationBundle {
  const preset =
    LAB_PRESETS.find((p) => p.id === params.presetId) ?? LAB_PRESETS[0];

  let xauUsdE7: bigint;
  try {
    const parsed = parseDecimalTo7Decimals(params.xauUsdStr || "2650.00");
    xauUsdE7 = parsed > 0n ? parsed : parseDecimalTo7Decimals("2650.00");
  } catch {
    xauUsdE7 = parseDecimalTo7Decimals("2650.00");
  }

  let piUsdE7: bigint;
  try {
    const parsed = parseDecimalTo7Decimals(params.piUsdStr || "0.50");
    piUsdE7 = parsed > 0n ? parsed : parseDecimalTo7Decimals("0.50");
  } catch {
    piUsdE7 = parseDecimalTo7Decimals("0.50");
  }

  const baseConfig = createDefaultFeasibilityConfig({
    xauUsdE7,
    piUsdE7,
    initialCollateralRatioBps: params.initialCrBps,
    oracleStaleCircuitBreakerHours: params.circuitBreaker24h ? 24 : null,
  });

  const proposalOutcome = evaluateProposalDryRun(params.proposal, baseConfig);
  const effectiveConfig: FeasibilitySimConfig = {
    ...baseConfig,
    ...proposalOutcome.configOverrides,
    computeBasket:
      proposalOutcome.configOverrides.computeBasket ?? baseConfig.computeBasket,
  };

  const frames = generateLabPresetFrames(
    effectiveConfig,
    preset.id,
    params.windowDays
  );

  const baselineRun = simulateModelScenario(
    effectiveConfig,
    "BASELINE_PI_PEG",
    params.windowDays,
    preset.id === "baseline-1000" ? "NORMAL" : "VOLATILITY_SPIKE",
    frames
  );
  const computeBasketRun = simulateModelScenario(
    effectiveConfig,
    "PI_COMPUTE_BASKET",
    params.windowDays,
    preset.id === "oracle-stale-36h" ? "ORACLE_STALE" : "VOLATILITY_SPIKE",
    frames
  );
  const archivedGoldRun = simulateModelScenario(
    effectiveConfig,
    "GOLD_1MG_PEG",
    params.windowDays,
    preset.id === "oracle-stale-36h" ? "ORACLE_STALE" : "VOLATILITY_SPIKE",
    frames
  );

  const breaks = computeExactBreakConditions(effectiveConfig, [
    effectiveConfig.initialCollateralRatioBps,
  ]);
  const activeTier = breaks.tiers[0];

  return {
    preset,
    windowDays: params.windowDays,
    config: effectiveConfig,
    proposalOutcome,
    baselineRun,
    computeBasketRun,
    archivedGoldRun,
    goldUsdPerMgE7: computeUsdPerMgGoldE7(effectiveConfig.xauUsdE7),
    goldParityPiUsdE7: computeGoldParityPiUsdE7(effectiveConfig.xauUsdE7),
    goldImpliedPiPerMbzr: computeGoldImpliedPiStroopsPerMbzr(
      effectiveConfig.xauUsdE7,
      effectiveConfig.piUsdE7
    ),
    goldImpliedMbzrPerPi: computeGoldMbzrSubunitsPerPi(
      effectiveConfig.xauUsdE7,
      effectiveConfig.piUsdE7
    ),
    goldBreakPiDropBps: activeTier.goldMaxPiDropBps,
    goldBreakPiUsdE7: activeTier.goldPiBreakUsdE7,
    goldBreakXauRiseBps: activeTier.goldMaxXauRiseBps,
    goldBreakXauUsdE7: activeTier.goldXauBreakUsdE7,
    brownfield110kCrBps: breaks.brownfieldExisting110kPiVaultCrUnderGoldBps,
  };
}

/** Deterministic lightweight receipt tag for DAO discussion cross-referencing. */
function computeReceiptHashTag(payload: string): string {
  let hash = 2166136261;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `SIM-${(hash >>> 0).toString(16).toUpperCase().padStart(8, "0")}`;
}

export function buildDaoDiscussionReceipt(
  bundle: LabSimulationBundle,
  proposal: ProposalDryRunInput,
  includeArchivedGoldLens: boolean
): { receiptText: string; receiptId: string } {
  const { baselineRun, computeBasketRun, archivedGoldRun, proposalOutcome, config } =
    bundle;

  const lines: string[] = [
    `[BAZAAR REPUBLIC · ACADEMY SIMULATORS LAB · READ-ONLY DAO RECEIPT]`,
    `Preset: ${bundle.preset.label} (${bundle.preset.badge}) | Window: ${bundle.windowDays}d | Init CR: ${formatRatioBps(config.initialCollateralRatioBps)} | 24h Stale CB: ${config.oracleStaleCircuitBreakerHours ? "ON" : "OFF"}`,
    `Mainnet Guardrails: 1 Pi = 1,000 mBZR · 1B Cap · CR >= 1.0 (READ_ONLY_DRY_RUN · ZERO_LIVE_MUTATIONS)`,
  ];

  if (proposalOutcome.isActive) {
    lines.push(
      `Proposal Dry-Run: ${proposal.proposalId ? `#${proposal.proposalId}` : "Custom"}${proposal.proposalTitle ? ` — ${proposal.proposalTitle}` : ""}`
    );
    lines.push(
      `  Target: ${proposalOutcome.normalizedParamKey} | Proposed: ${proposalOutcome.proposedFormatted ?? "—"} | Status: ${proposalOutcome.status}${proposalOutcome.boundsLabel ? ` (${proposalOutcome.boundsLabel})` : ""}`
    );
  }

  lines.push(
    `1) Baseline (1 Pi = 1,000 mBZR): End Rate ${format7Decimals(baselineRun.endPiStroopsPerMbzr)} Pi/mBZR | Min CR ${formatRatioBps(baselineRun.minTrueCrBps)} | End CR ${formatRatioBps(baselineRun.endTrueCrBps)} | CR<1 Days: ${baselineRun.daysBelowCr1} | Peak 1B Cap: ${formatScaled7(baselineRun.peakImplied1BCapPiStroops, 0)} Pi`
  );
  lines.push(
    `2) Pi-Compute Basket (E-Network Telemetry): End Rate ${format7Decimals(computeBasketRun.endPiStroopsPerMbzr)} Pi/mBZR | Min CR ${formatRatioBps(computeBasketRun.minTrueCrBps)} | End CR ${formatRatioBps(computeBasketRun.endTrueCrBps)} | CR<1 Days: ${computeBasketRun.daysBelowCr1} | Arb Drain: ${formatScaled7(computeBasketRun.cumulativeToxicArbDrainPiStroops, 2)} Pi | Peak 1B Cap: ${formatScaled7(computeBasketRun.peakImplied1BCapPiStroops, 0)} Pi`
  );

  if (includeArchivedGoldLens) {
    lines.push(
      `3) [NON-MAINNET R&D ARCHIVE] 1mg Au Gold Peg (XAU ${formatUsdE7(config.xauUsdE7, 2)}/oz, Pi ${formatUsdE7(config.piUsdE7, 4)}): End Rate ${format7Decimals(archivedGoldRun.endPiStroopsPerMbzr)} Pi/mBZR | Min CR ${formatRatioBps(archivedGoldRun.minTrueCrBps)} | CR<1 Days: ${archivedGoldRun.daysBelowCr1} | Peak Deficit: ${formatScaled7(archivedGoldRun.peakCollateralDeficitPiStroops, 2)} Pi | Peak 1B Cap: ${formatScaled7(archivedGoldRun.peakImplied1BCapPiStroops, 0)} Pi`
    );
  }

  const corePayload = lines.join("\n");
  const receiptId = computeReceiptHashTag(corePayload);
  lines.push(`Receipt ID: ${receiptId} | Route: /academy/simulators`);

  return {
    receiptText: lines.join("\n"),
    receiptId,
  };
}
