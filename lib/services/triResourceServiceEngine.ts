// Location: lib/services/triResourceServiceEngine.ts
// Deterministic, 10^7-Stroop BigInt "Bazaar Tri-Resource Service Network" (BTRSN v1) Engine.
//
// Orchestrates Pi Network's three massive real-world resource pools into 6 concrete everyday
// services that Pioneers & Partner Pi Apps need:
//   1. Pi Node Operators (~400k+ Desktop Nodes / SoloHost DePIN compute, storage & AI containers)
//   2. Pi Merchants (Map of Pi / PiFest brick-and-mortar counters, DropPoint lockers & wholesale hubs)
//   3. Pioneers' Verified Human Time (17.5M+ KYC-verified multilingual humans for couriers, KYB audits,
//      RLHF/localization micro-work, 5-Elder arbitration, and milestone skill services)
//
// Non-negotiable Constitutional & Pi Platform Invariants:
//   - Zero 24-word passphrase custody; 100% native Pi U2A/A2U & B2B Partner Escrow compatible
//   - Zero unbacked token inflation or passive APR promises (`CR >= 1.0000`, real fee-for-service splits only)
//   - Exact 10^7 BigInt stroop conservation:
//     `pioneerTimeStroops + nodeOperatorStroops + merchantHubStroops + taxReserveStroops + protocolFeeStroops === buyerTotalStroops`

import { computeClampedTruePppMultiplier } from "@/app/lib/economics/equalizedIncentiveModel";
import {
  evaluateCountryAdaptiveTax,
  resolveCountryTaxCode,
} from "@/lib/fiscal/countryAdaptiveTaxEngine";
import type { MarketplaceCategory } from "@/lib/marketplace/categories";

export const STROOPS_PER_PI = 10_000_000n;
export const BPS_DENOMINATOR = 10_000n;
export const CONSTITUTIONAL_MIN_PROTOCOL_BPS = 150; // 1.50% floor on managed tri-resource service orchestration
export const SOLOHOST_UPTIME_SHIELD_MIN_PCT = 92; // >= 92% node uptime required for full DePIN compute/storage share

export type PiResourceType = "NODE_OPERATOR" | "MERCHANT_HUB" | "PIONEER_TIME";

export type TriResourceServiceId =
  | "BAZAAR_DROPPOINT_LOGISTICS"
  | "MAP_OF_PI_KYB_PRESENCE"
  | "SOLOHOST_AI_VAULT_CLOUD"
  | "VERIFIED_HUMAN_MICROWORK_AI"
  | "PIONEER_SKILL_TIMEBANK_ESCROW"
  | "GROUP_BUY_HARVEST_POOL";

export interface TriResourceServiceBlueprint {
  id: TriResourceServiceId;
  title: string;
  tagline: string;
  pioneerNeedSolved: string;
  nodeOperatorRole: string;
  merchantRole: string;
  pioneerTimeRole: string;
  defaultCategory: MarketplaceCategory;
  typicalUnitPi: number;
  estimatedMinutesOfPioneerTime: number;
  /** Basis-point distribution of net ex-tax service value (must sum to exactly 10,000 bps). */
  netSplitBps: {
    pioneerTimeBps: number;
    nodeOperatorBps: number;
    merchantHubBps: number;
    protocolShieldBps: number;
  };
  verificationMechanism: string;
  primarySurfaceRoute: string;
}

export const TRI_RESOURCE_SERVICE_CATALOG: readonly TriResourceServiceBlueprint[] = [
  {
    id: "BAZAAR_DROPPOINT_LOGISTICS",
    title: "1. Bazaar DropPoint Lockers & Pioneer Courier Relay",
    tagline: "Safe neighborhood click-&-collect, package condition witness & last-mile Pi delivery",
    pioneerNeedSolved:
      "Eliminates home-address privacy risk, porch theft, and 'empty box' P2P shipping fraud across domestic & local trades.",
    nodeOperatorRole:
      "SoloHost node pins encrypted QR custody handoff proofs, timestamps photo hashes, and routes instant pickup pings.",
    merchantRole:
      "Local Map-of-Pi / PiFest shop acts as a physical DropPoint counter, scanning Counter POS QR & witnessing item condition.",
    pioneerTimeRole:
      "KYC-verified local Pioneer Courier completes last-mile neighborhood pickup-to-DropPoint delivery in 20–40 minutes.",
    defaultCategory: "LOCAL_SERVICES",
    typicalUnitPi: 4.5,
    estimatedMinutesOfPioneerTime: 30,
    netSplitBps: {
      pioneerTimeBps: 5600, // 56.0% to Courier Pioneer time
      merchantHubBps: 2900, // 29.0% to Physical DropPoint Merchant
      nodeOperatorBps: 1150, // 11.5% to SoloHost DePIN proof/relay node
      protocolShieldBps: 350, // 3.5% Sovereign Escrow & Dispute Shield
    },
    verificationMechanism:
      "Dual-signed Counter POS QR scan (Sender -> Courier -> DropPoint Merchant -> Buyer 48h Release).",
    primarySurfaceRoute: "/pos",
  },
  {
    id: "MAP_OF_PI_KYB_PRESENCE",
    title: "2. Proof-of-Storefront KYB & Live Local Price Oracle",
    tagline: "Crowd-audited active Pi merchant directory & real-world staple price index",
    pioneerNeedSolved:
      "Prevents wasted trips to inactive 'ghost listings' and exposes fair, transparent Pi prices for everyday local goods.",
    nodeOperatorRole:
      "SoloHost node executes containerized EXIF/vision duplicate-photo fraud checks and computes regional True-PPP price medians.",
    merchantRole:
      "Verified brick-and-mortar merchant earns 'Live Pi Storefront' trust badge, organic foot traffic, and POS fee rebates.",
    pioneerTimeRole:
      "3 independent nearby KYC Pioneers spend ~10 minutes completing randomized on-site storefront & QR acceptance checks.",
    defaultCategory: "CONSULTING",
    typicalUnitPi: 3.0,
    estimatedMinutesOfPioneerTime: 15,
    netSplitBps: {
      pioneerTimeBps: 6000, // 60.0% split across 3 KYC Field Auditors
      nodeOperatorBps: 2400, // 24.0% to Vision/Oracle SoloHost Node
      merchantHubBps: 1200, // 12.0% Storefront verification rebate / voucher credit
      protocolShieldBps: 400, // 4.0% Registry Integrity & Anti-Collusion VRF
    },
    verificationMechanism:
      "2-of-3 VRF-assigned KYC Field Auditors + SoloHost vision container EXIF/geohash consistency check.",
    primarySurfaceRoute: "/dashboard/marketplace",
  },
  {
    id: "SOLOHOST_AI_VAULT_CLOUD",
    title: "3. SoloHost PQC Personal Vault & Multilingual AI Studio",
    tagline: "Pi-payable post-quantum encrypted document backup, receipt OCR & Global-6 AI assistant",
    pioneerNeedSolved:
      "Gives Pioneers & small shops encrypted invoice/evidence storage and local AI listing/translation tools payable in Pi instead of USD SaaS.",
    nodeOperatorRole:
      "Desktop SoloHost nodes (>=92% Uptime Shield) store ML-KEM-768 encrypted erasure shards and run open-weight AI inference containers.",
    merchantRole:
      "Merchants auto-archive statutory country-tax receipts, product media, and 48h dispute evidence with 1-tap POS integration.",
    pioneerTimeRole:
      "Bilingual Pioneers curate dialect glossaries & audit AI listing safety/accuracy in Global-6 + Arabic RTL.",
    defaultCategory: "NODE_HOSTING",
    typicalUnitPi: 2.5,
    estimatedMinutesOfPioneerTime: 10,
    netSplitBps: {
      nodeOperatorBps: 7000, // 70.0% to SoloHost DePIN compute & storage operators
      pioneerTimeBps: 1600, // 16.0% to Human-in-the-Loop dialect & safety reviewers
      merchantHubBps: 1000, // 10.0% Merchant B2B bundle / POS integration credit
      protocolShieldBps: 400, // 4.0% Soroban state-anchor & SLA watchtower
    },
    verificationMechanism:
      "Periodic cryptographic proof-of-retrievability challenge + >=92% Uptime Shield heartbeat verification.",
    primarySurfaceRoute: "/mesh/node",
  },
  {
    id: "VERIFIED_HUMAN_MICROWORK_AI",
    title: "4. Sybil-Resistant Human RLHF, Localization & Pi App QA Guild",
    tagline: "Turn 15–60 min of Pioneer time into earned Pi via bot-free AI labeling & 384px dApp testing",
    pioneerNeedSolved:
      "Creates dignified, borderless micro-earnings in Pi for Pioneers' spare time while giving AI/robotics & Pi App Studio builders real human QA.",
    nodeOperatorRole:
      "SoloHost nodes partition task batches, run 3-annotator consensus scoring, and anchor Merkle A2U batch payouts.",
    merchantRole:
      "Merchants & Partner Pi Apps fund micro-bounties to translate product catalogs, verify images, and test checkout UX.",
    pioneerTimeRole:
      "KYC-verified Pioneers complete 15-minute mobile micro-missions (RLHF vision/robotics tags, translation, mobile UX bug hunts).",
    defaultCategory: "COMPUTE",
    typicalUnitPi: 5.0,
    estimatedMinutesOfPioneerTime: 25,
    netSplitBps: {
      pioneerTimeBps: 7300, // 73.0% directly to KYC Pioneer contributors
      nodeOperatorBps: 1700, // 17.0% to SoloHost consensus & A2U batch indexer nodes
      merchantHubBps: 650, // 6.5% to Merchant / Partner App QA Rebate Pool
      protocolShieldBps: 350, // 3.5% Escrow & Sybil/Slashing Guard
    },
    verificationMechanism:
      "3-worker blind majority agreement + golden-set calibration + batch A2U Pi Wallet memo settlement.",
    primarySurfaceRoute: "/api/b2b/v1/escrow",
  },
  {
    id: "PIONEER_SKILL_TIMEBANK_ESCROW",
    title: "5. Milestone-Protected Pioneer Skill & Repair Time-Bank",
    tagline: "Book 30–60 min of verified Pioneer skills (tutoring, design, tech repair, tax prep) in 48h escrow",
    pioneerNeedSolved:
      "Unlocks everyday human services paid in Pi with reversible 48h milestone escrow and safe physical meet/repair counters.",
    nodeOperatorRole:
      "SoloHost nodes archive encrypted milestone deliverables and trigger non-spam SLA reminders.",
    merchantRole:
      "Neighborhood PiFest cafes, repair counters & co-working shops host verified safe in-person handoff/repair sessions.",
    pioneerTimeRole:
      "Skilled Pioneers monetize 30–60 minute service blocks, building portable on-chain Verified Review reputation.",
    defaultCategory: "EDUCATION_TRAINING",
    typicalUnitPi: 12.0,
    estimatedMinutesOfPioneerTime: 60,
    netSplitBps: {
      pioneerTimeBps: 8100, // 81.0% to Skilled Service Pioneer
      merchantHubBps: 1000, // 10.0% to Host Cafe / Repair Counter (or returned to worker if remote)
      nodeOperatorBps: 550, // 5.5% to SoloHost Deliverable & Evidence Relay
      protocolShieldBps: 350, // 3.5% 48h Escrow & 5-Elder Dispute Protection
    },
    verificationMechanism:
      "48h post-delivery inspection window + verified post-release rating + 5-Elder VRF arbitration recourse.",
    primarySurfaceRoute: "/academy/marketplace",
  },
  {
    id: "GROUP_BUY_HARVEST_POOL",
    title: "6. Community Wholesale Group-Buy & Farm-to-Hub Pool",
    tagline: "20–50 households pool Pi in threshold escrow to buy staples & solar/tech kits at wholesale prices",
    pioneerNeedSolved:
      "Cuts household staple costs by 18%–30% in Pi while guaranteeing local farmers & wholesalers pre-funded batch demand.",
    nodeOperatorRole:
      "SoloHost node enforces threshold-escrow smart timers (auto-refunds 100% if minimum household quorum isn't met).",
    merchantRole:
      "Local Merchant Hub receives bulk pallet, unbundles into household SKUs on Counter POS, and manages statutory food-tax exemptions.",
    pioneerTimeRole:
      "Neighborhood Pioneer Pool Coordinator organizes household orders, inspects bulk arrival, and coordinates pickup windows.",
    defaultCategory: "FOOD_BEVERAGE",
    typicalUnitPi: 15.0,
    estimatedMinutesOfPioneerTime: 20,
    netSplitBps: {
      merchantHubBps: 8200, // 82.0% Wholesale Producer + Local Merchant Unbundling Hub
      pioneerTimeBps: 1050, // 10.5% Neighborhood Pool Coordinator & Quality Inspector
      nodeOperatorBps: 450, // 4.5% SoloHost Threshold-Escrow & Inventory Sync Node
      protocolShieldBps: 300, // 3.0% Batch Escrow & Auto-Refund Guarantee
    },
    verificationMechanism:
      "Quorum threshold escrow lock + wholesale-to-retail SKU unbundling receipt + 0% essential-food VAT auto-adaptation.",
    primarySurfaceRoute: "/academy/marketplace",
  },
] as const;

export function getTriResourceServiceBlueprint(
  serviceId: TriResourceServiceId
): TriResourceServiceBlueprint {
  const found = TRI_RESOURCE_SERVICE_CATALOG.find((s) => s.id === serviceId);
  return found ?? TRI_RESOURCE_SERVICE_CATALOG[0];
}

export interface TriResourceOrderQuoteInput {
  serviceId: TriResourceServiceId;
  /** Order subtotal in decimal Pi (or pass `subtotalPiStroops` directly). */
  amountPi?: number;
  subtotalPiStroops?: bigint;
  countryCode?: string;
  /** SoloHost Node operator uptime % (0..100). If < 92%, degraded node share routes to backup DePIN pool/shield. */
  nodeUptimePct?: number;
  /** Whether a physical Merchant Hub is used (for remote-capable services, unused merchant share routes to Pioneer Time!). */
  usePhysicalMerchantHub?: boolean;
  pioneerTrustScore?: number;
}

export interface TriResourceOrderQuote {
  service: TriResourceServiceBlueprint;
  countryCode: string;
  taxAuthorityLabel: string;
  effectiveCountryTaxBps: number;
  nodeUptimeShieldQualified: boolean;
  usedPhysicalMerchantHub: boolean;
  // Exact 10^7 BigInt Stroop Buckets
  buyerTotalPayableStroops: bigint;
  merchantTaxReserveStroops: bigint;
  netDistributableServiceStroops: bigint;
  pioneerTimePayoutStroops: bigint;
  nodeOperatorPayoutStroops: bigint;
  merchantHubPayoutStroops: bigint;
  protocolShieldFeeStroops: bigint;
  stroopConservationExact: boolean;
  zeroUnbackedInflation: true;
  // Human-readable Pi equivalents
  amountsPi: {
    buyerTotalPayablePi: number;
    merchantTaxReservePi: number;
    pioneerTimePayoutPi: number;
    nodeOperatorPayoutPi: number;
    merchantHubPayoutPi: number;
    protocolShieldFeePi: number;
  };
}

function stroopsToPiNumber(s: bigint): number {
  return Number((Number(s) / Number(STROOPS_PER_PI)).toFixed(7));
}

/**
 * Computes an exact 10^7-stroop BigInt settlement quote across Pioneer Time, SoloHost Node Operator,
 * Physical Merchant Hub, Non-Custodial Country Tax Reserve, and Sovereign Protocol Shield.
 * Guarantees 0-stroop drift (`sum of 5 buckets === buyerTotalPayableStroops`).
 */
export function quoteTriResourceServiceOrder(
  input: TriResourceOrderQuoteInput
): TriResourceOrderQuote {
  const service = getTriResourceServiceBlueprint(input.serviceId);
  const countryCode = resolveCountryTaxCode(input.countryCode);
  const nodeUptime = Math.max(0, Math.min(100, Number(input.nodeUptimePct ?? 96)));
  const useMerchantHub = input.usePhysicalMerchantHub !== false;
  const trustScore = Math.max(0, Math.min(100, Number(input.pioneerTrustScore ?? 75)));

  const rawStroops =
    input.subtotalPiStroops !== undefined
      ? input.subtotalPiStroops > 0n
        ? input.subtotalPiStroops
        : STROOPS_PER_PI
      : BigInt(
          Math.max(
            100_000, // min 0.01 Pi
            Math.round(
              Number(input.amountPi ?? service.typicalUnitPi) *
                Number(STROOPS_PER_PI)
            )
          )
        );

  // Evaluate country-adaptive statutory tax (e.g. 0% essential food in GB/AU/PH exemptions vs digital VAT)
  const fiscal = evaluateCountryAdaptiveTax({
    subtotalPiStroops: rawStroops,
    merchantCountry: countryCode,
    category: service.defaultCategory,
    supplyChannel:
      service.id === "BAZAAR_DROPPOINT_LOGISTICS" ||
      service.id === "GROUP_BUY_HARVEST_POOL"
        ? "COUNTER_POS"
        : "DIGITAL_SERVICE",
    trustScore,
  });

  const buyerTotalPayableStroops = fiscal.buyerTotalPayablePiStroops;
  const merchantTaxReserveStroops = fiscal.merchantTaxReservePiStroops;
  const netDistributableServiceStroops =
    buyerTotalPayableStroops - merchantTaxReserveStroops;

  let pioneerBps = service.netSplitBps.pioneerTimeBps;
  let nodeBps = service.netSplitBps.nodeOperatorBps;
  let merchantBps = service.netSplitBps.merchantHubBps;
  let protocolBps = Math.max(
    CONSTITUTIONAL_MIN_PROTOCOL_BPS,
    service.netSplitBps.protocolShieldBps
  );

  // Remote skill session without physical cafe/counter hub routes the 10% venue share directly to the Skilled Pioneer
  if (
    !useMerchantHub &&
    (service.id === "PIONEER_SKILL_TIMEBANK_ESCROW" ||
      service.id === "SOLOHOST_AI_VAULT_CLOUD")
  ) {
    pioneerBps += merchantBps;
    merchantBps = 0;
  }

  // Enforce >= 92% SoloHost Uptime Shield: sub-92% node forfeits 50% of compute fee to backup failover pool / protocol shield
  const nodeUptimeShieldQualified = nodeUptime >= SOLOHOST_UPTIME_SHIELD_MIN_PCT;
  if (!nodeUptimeShieldQualified) {
    const forfeitedBps = Math.floor(nodeBps / 2);
    nodeBps -= forfeitedBps;
    protocolBps += forfeitedBps;
  }

  // Re-normalize to exact 10,000 bps before BigInt division
  const sumBps = pioneerBps + nodeBps + merchantBps + protocolBps;
  if (sumBps !== 10_000) {
    pioneerBps += 10_000 - sumBps;
  }

  const nodeOperatorPayoutStroops =
    (netDistributableServiceStroops * BigInt(nodeBps)) / BPS_DENOMINATOR;
  const merchantHubPayoutStroops =
    (netDistributableServiceStroops * BigInt(merchantBps)) / BPS_DENOMINATOR;
  const protocolShieldFeeStroops =
    (netDistributableServiceStroops * BigInt(protocolBps)) / BPS_DENOMINATOR;

  // Assign exact remainder to Pioneer Time so single-stroop conservation is mathematically guaranteed
  const pioneerTimePayoutStroops =
    netDistributableServiceStroops -
    nodeOperatorPayoutStroops -
    merchantHubPayoutStroops -
    protocolShieldFeeStroops;

  const stroopConservationExact =
    pioneerTimePayoutStroops +
      nodeOperatorPayoutStroops +
      merchantHubPayoutStroops +
      merchantTaxReserveStroops +
      protocolShieldFeeStroops ===
    buyerTotalPayableStroops;

  return {
    service,
    countryCode,
    taxAuthorityLabel: fiscal.profile.taxAuthorityLabel,
    effectiveCountryTaxBps: fiscal.effectiveCountryTaxBps,
    nodeUptimeShieldQualified,
    usedPhysicalMerchantHub: merchantBps > 0,
    buyerTotalPayableStroops,
    merchantTaxReserveStroops,
    netDistributableServiceStroops,
    pioneerTimePayoutStroops,
    nodeOperatorPayoutStroops,
    merchantHubPayoutStroops,
    protocolShieldFeeStroops,
    stroopConservationExact,
    zeroUnbackedInflation: true,
    amountsPi: {
      buyerTotalPayablePi: stroopsToPiNumber(buyerTotalPayableStroops),
      merchantTaxReservePi: stroopsToPiNumber(merchantTaxReserveStroops),
      pioneerTimePayoutPi: stroopsToPiNumber(pioneerTimePayoutStroops),
      nodeOperatorPayoutPi: stroopsToPiNumber(nodeOperatorPayoutStroops),
      merchantHubPayoutPi: stroopsToPiNumber(merchantHubPayoutStroops),
      protocolShieldFeePi: stroopsToPiNumber(protocolShieldFeeStroops),
    },
  };
}

export interface PioneerResourcePlannerInput {
  countryCode?: string;
  /** Spare hours per week the Pioneer wants to contribute (0..40). */
  weeklyPioneerHours: number;
  /** Primary human skill/time track. */
  timeSkillMode: "MICROWORK_RLHF_QA" | "COURIER_AND_KYB_AUDIT" | "SKILLED_TIMEBANK";
  /** Optional Desktop Pi Node / SoloHost participation. */
  runsDesktopNode: boolean;
  nodeUptimePct?: number;
  nodeAllocatedStorageGb?: number;
  /** Optional Local Map-of-Pi / PiFest Storefront participation. */
  operatesMerchantCounter: boolean;
  dailyDropPointPackages?: number;
}

export interface PioneerResourcePlannerResult {
  countryCode: string;
  pppTaskAccessWeight: number;
  activeRoles: PiResourceType[];
  recommendedServices: TriResourceServiceId[];
  monthlyProjectedServiceEarningsPi: {
    fromPioneerTimePi: number;
    fromNodeComputeAndStoragePi: number;
    fromMerchantDropPointAndHubPi: number;
    totalMonthlyEarnedPi: number;
    merchantProSaasWaiverPct: 0 | 50 | 100;
    realDemandBackedOnly: true;
  };
}

/**
 * Interactive Resource Contribution Planner: estimates a Pioneer's monthly real-demand-backed
 * Pi service earnings across Human Time, Desktop SoloHost Node, and Physical Merchant DropPoint roles
 * (zero guaranteed passive APR — strictly proportional to fulfilled real-world service units).
 */
export function evaluatePioneerResourceParticipation(
  input: PioneerResourcePlannerInput
): PioneerResourcePlannerResult {
  const countryCode = resolveCountryTaxCode(input.countryCode);
  const ppp = computeClampedTruePppMultiplier(countryCode);
  const hoursWk = Math.max(0, Math.min(45, Number(input.weeklyPioneerHours || 0)));
  const uptime = Math.max(0, Math.min(100, Number(input.nodeUptimePct ?? 95)));
  const storageGb = Math.max(0, Math.min(2000, Number(input.nodeAllocatedStorageGb ?? 100)));
  const pkgsDay = Math.max(0, Math.min(200, Number(input.dailyDropPointPackages ?? 8)));

  const activeRoles: PiResourceType[] = [];
  const recommended = new Set<TriResourceServiceId>();

  // 1. Pioneer Human Time contribution (4.33 weeks/month, matched to real demand pools)
  let hourlyServicePi = 0;
  if (hoursWk > 0) {
    activeRoles.push("PIONEER_TIME");
    if (input.timeSkillMode === "SKILLED_TIMEBANK") {
      // ~12 Pi/hr gross -> ~9.72 Pi/hr net after 48h escrow & hub split
      hourlyServicePi = 9.72;
      recommended.add("PIONEER_SKILL_TIMEBANK_ESCROW");
    } else if (input.timeSkillMode === "COURIER_AND_KYB_AUDIT") {
      // ~2 courier/KYB missions per hour
      hourlyServicePi = 4.65;
      recommended.add("BAZAAR_DROPPOINT_LOGISTICS");
      recommended.add("MAP_OF_PI_KYB_PRESENCE");
    } else {
      // RLHF / Localization / App QA (~2.2 tasks/hr, lightly prioritized in emerging markets via clamped PPP)
      const taskAccessBoost = Math.min(1.25, Math.max(0.9, ppp.clampedMultiplier * 0.85));
      hourlyServicePi = Number((3.65 * taskAccessBoost).toFixed(2));
      recommended.add("VERIFIED_HUMAN_MICROWORK_AI");
    }
  }
  const fromPioneerTimePi = Number((hoursWk * 4.33 * hourlyServicePi).toFixed(2));

  // 2. Desktop Pi Node / SoloHost DePIN Compute & PQC Storage contribution
  let fromNodeComputeAndStoragePi = 0;
  let merchantProSaasWaiverPct: 0 | 50 | 100 = 0;
  if (input.runsDesktopNode) {
    activeRoles.push("NODE_OPERATOR");
    recommended.add("SOLOHOST_AI_VAULT_CLOUD");
    if (uptime >= 95) merchantProSaasWaiverPct = 100;
    else if (uptime >= 92) merchantProSaasWaiverPct = 50;

    const uptimeFactor =
      uptime >= 95 ? 1.0 : uptime >= 92 ? 0.85 : uptime >= 85 ? 0.35 : 0;
    // Base AI/Oracle container job share + PQC shard storage utilization
    const rawMonthlyNodePi = (14.5 + storageGb * 0.045) * uptimeFactor;
    fromNodeComputeAndStoragePi = Number(rawMonthlyNodePi.toFixed(2));
  }

  // 3. Physical Map-of-Pi / PiFest Storefront DropPoint & Group-Buy Hub contribution
  let fromMerchantDropPointAndHubPi = 0;
  if (input.operatesMerchantCounter) {
    activeRoles.push("MERCHANT_HUB");
    recommended.add("BAZAAR_DROPPOINT_LOGISTICS");
    recommended.add("GROUP_BUY_HARVEST_POOL");
    // ~1.30 Pi net per DropPoint parcel handoff + 2 monthly neighborhood group-buy unbundling pools
    fromMerchantDropPointAndHubPi = Number((pkgsDay * 26 * 1.3 + 24.0).toFixed(2));
  }

  if (recommended.size === 0) {
    recommended.add("VERIFIED_HUMAN_MICROWORK_AI");
    recommended.add("BAZAAR_DROPPOINT_LOGISTICS");
  }

  const totalMonthlyEarnedPi = Number(
    (
      fromPioneerTimePi +
      fromNodeComputeAndStoragePi +
      fromMerchantDropPointAndHubPi
    ).toFixed(2)
  );

  return {
    countryCode,
    pppTaskAccessWeight: ppp.clampedMultiplier,
    activeRoles,
    recommendedServices: Array.from(recommended),
    monthlyProjectedServiceEarningsPi: {
      fromPioneerTimePi,
      fromNodeComputeAndStoragePi,
      fromMerchantDropPointAndHubPi,
      totalMonthlyEarnedPi,
      merchantProSaasWaiverPct,
      realDemandBackedOnly: true,
    },
  };
}

export interface EcosystemResourceScaleInput {
  /** Participating SoloHost Desktop Nodes (out of ~400,000 global Pi Nodes). */
  activeSoloHostNodes: number;
  /** Participating Map-of-Pi / PiFest Storefront Hubs. */
  activeMerchantDropPoints: number;
  /** Participating KYC Pioneers contributing weekly micro-work / courier / skill hours. */
  activeTimeContributors: number;
  avgHoursPerContributorPerWeek?: number;
}

export interface EcosystemResourceScaleProjection {
  inputs: {
    activeSoloHostNodes: number;
    activeMerchantDropPoints: number;
    activeTimeContributors: number;
    avgHoursPerContributorPerWeek: number;
  };
  monthlyServiceCapacity: {
    encryptedVaultStorageTb: number;
    aiAndVisionInferenceJobsMillions: number;
    neighborhoodDropPointParcelsCapacity: number;
    verifiedHumanWorkHours: number;
    AuditedLiveMerchantDirectories: number;
  };
  monthlyEconomicFlowPi: {
    grossRealServiceGmvPi: number;
    paidToPioneersTimePi: number;
    paidToNodeOperatorsPi: number;
    paidToMerchantHubsPi: number;
    protocolSovereignReserveInflowPi: number;
    piMainnetLedgerCapacityLoadPct: number;
    collateralRatioFloorPreserved: true;
  };
}

/**
 * Macro R&D Capacity & Velocity Simulator: models how mobilizing a realistic fraction of
 * Pi Network's 400k+ Desktop Nodes, Map-of-Pi Merchants, and 17.5M+ KYC Pioneers generates
 * self-sustaining, non-inflationary service GDP while staying well within Protocol v28 capacity.
 */
export function simulateTriResourceEcosystemScale(
  input: EcosystemResourceScaleInput
): EcosystemResourceScaleProjection {
  const nodes = Math.max(100, Math.min(400_000, Math.trunc(input.activeSoloHostNodes)));
  const merchants = Math.max(
    50,
    Math.min(250_000, Math.trunc(input.activeMerchantDropPoints))
  );
  const workers = Math.max(
    500,
    Math.min(17_500_000, Math.trunc(input.activeTimeContributors))
  );
  const avgHrsWk = Math.max(
    0.5,
    Math.min(30, Number(input.avgHoursPerContributorPerWeek ?? 3.0))
  );

  // Physical & human monthly service output capacity
  const encryptedVaultStorageTb = Number(((nodes * 120) / 1024).toFixed(1)); // 120 GB PQC shards/node -> TB
  const aiAndVisionInferenceJobsMillions = Number(((nodes * 1_800) / 1_000_000).toFixed(2));
  const neighborhoodDropPointParcelsCapacity = merchants * 15 * 26; // 15 parcels/day * 26 business days
  const verifiedHumanWorkHours = Math.round(workers * avgHrsWk * 4.33);
  const AuditedLiveMerchantDirectories = Math.min(
    merchants * 3,
    Math.floor(verifiedHumanWorkHours / 1.5)
  );

  // Real-demand service GMV across the 3 orchestrated pillars (conservative utilization factor = 62%)
  const timeDrivenGmvPi = verifiedHumanWorkHours * 4.8 * 0.62;
  const dropPointGmvPi = neighborhoodDropPointParcelsCapacity * 4.5 * 0.45;
  const dePinCloudGmvPi = nodes * 18.0 * 0.65;

  const grossRealServiceGmvPi = Number(
    (timeDrivenGmvPi + dropPointGmvPi + dePinCloudGmvPi).toFixed(2)
  );

  // Weighted aggregate net payout distribution across all 6 services (sums to 100% of grossRealServiceGmvPi)
  const paidToPioneersTimePi = Number((grossRealServiceGmvPi * 0.585).toFixed(2));
  const paidToMerchantHubsPi = Number((grossRealServiceGmvPi * 0.235).toFixed(2));
  const paidToNodeOperatorsPi = Number((grossRealServiceGmvPi * 0.145).toFixed(2));
  const protocolSovereignReserveInflowPi = Number(
    (
      grossRealServiceGmvPi -
      paidToPioneersTimePi -
      paidToMerchantHubsPi -
      paidToNodeOperatorsPi
    ).toFixed(2)
  );

  // Batch A2U & 48h escrow settlement load vs Protocol v28 capacity (200 ops/sec = 518.4M ops/month!)
  const monthlyOnChainOps =
    verifiedHumanWorkHours * 0.35 + // Batched A2U micro-work settlements
    neighborhoodDropPointParcelsCapacity * 0.9 +
    nodes * 4;
  const monthlyNominalCapacityOps = (1_000 / 5.02) * 86_400 * 30;
  const piMainnetLedgerCapacityLoadPct = Number(
    Math.min(100, (monthlyOnChainOps / monthlyNominalCapacityOps) * 100).toFixed(3)
  );

  return {
    inputs: {
      activeSoloHostNodes: nodes,
      activeMerchantDropPoints: merchants,
      activeTimeContributors: workers,
      avgHoursPerContributorPerWeek: avgHrsWk,
    },
    monthlyServiceCapacity: {
      encryptedVaultStorageTb,
      aiAndVisionInferenceJobsMillions,
      neighborhoodDropPointParcelsCapacity,
      verifiedHumanWorkHours,
      AuditedLiveMerchantDirectories,
    },
    monthlyEconomicFlowPi: {
      grossRealServiceGmvPi,
      paidToPioneersTimePi,
      paidToNodeOperatorsPi,
      paidToMerchantHubsPi,
      protocolSovereignReserveInflowPi,
      piMainnetLedgerCapacityLoadPct,
      collateralRatioFloorPreserved: true,
    },
  };
}
