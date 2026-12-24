// Location: lib/demo/testLabPresets.ts

export interface DemoMarketListing {
  id: string;
  title: string;
  sellerHandle: string;
  sellerNodeId: string;
  pricePi: number;
  category: string;
  timelockHours: number;
  description: string;
}

export interface DemoGovernancePreset {
  id: string;
  badge: string;
  label: string;
  category: "TIER_VALID" | "GUARDRAIL_ATTACK" | "BORDERLINE";
  tier:
    | "OBSERVER"
    | "CITIZEN"
    | "NOVICE"
    | "ACADEMY_CORE"
    | "MESH_GUARDIAN"
    | "GENESIS"
    | "BAZAAR_FOUNDER";
  chamber:
    | "CITIZEN"
    | "MERCHANT"
    | "SERVICE_PROVIDER"
    | "GENESIS"
    | "FOUNDER";
  scope: "CHAMBER_LOCAL" | "CROSS_CHAMBER_CONSTITUTIONAL";
  targetParameter: string;
  proposedValue: string;
  trustScore: number;
  uptimeShield: number;
  title: string;
  description: string;
  expectedOutcome: "APPROVED" | "HARD_BLOCKED" | "SEMANTIC_BLOCKED" | "BORDERLINE_ESCALATED";
  cooldownSummary: string;
}

export const DEMO_MAINNET_LISTINGS: DemoMarketListing[] = [
  {
    id: "LAB_ORD_001",
    title: "Artisanal Arabic Coffee Pack (250g)",
    sellerHandle: "@Kuwait_Roastery_Node",
    sellerNodeId: "SOLO-KWT-004",
    pricePi: 0.1,
    category: "Local Goods",
    timelockHours: 48,
    description: "0.1 Pi microtransaction demo listing with 48h Pi escrow protection.",
  },
  {
    id: "LAB_ORD_002",
    title: "SoloHost Docker Setup & Mesh Guide",
    sellerHandle: "@Bazaar_Steward_07",
    sellerNodeId: "SOLO-MNL-019",
    pricePi: 0.25,
    category: "Digital Service",
    timelockHours: 48,
    description: "Step-by-step SoloHost installation & Uptime Shield telemetry calibration.",
  },
  {
    id: "LAB_ORD_003",
    title: "Hardware Security Key Bundle",
    sellerHandle: "@Pioneer_Supply_Hub",
    sellerNodeId: "SOLO-SGP-012",
    pricePi: 0.5,
    category: "Hardware",
    timelockHours: 72,
    description: "FIDO2 Passkey hardware key shipped with SoloHost delivery tracking.",
  },
];

export const TIER_GOVERNANCE_PRESETS: DemoGovernancePreset[] = [
  {
    id: "preset_t1_citizen",
    badge: "T1 · Citizen",
    label: "Mutual Aid Micro-Grant Allocation",
    category: "TIER_VALID",
    tier: "CITIZEN",
    chamber: "CITIZEN",
    scope: "CHAMBER_LOCAL",
    targetParameter: "MUTUAL_AID_ALLOCATION",
    proposedValue: "5000",
    trustScore: 92,
    uptimeShield: 95,
    title: "Allocate 5,000 mBZR to Pioneer Mutual Aid Relief Pool",
    description:
      "Directs a modest 5,000 mBZR community relief allocation for verified Real Pioneers facing temporary hardship inside the Citizen Chamber.",
    expectedOutcome: "APPROVED",
    cooldownSummary: "Mainnet: 28d · Academy: 5m",
  },
  {
    id: "preset_t2_merchant",
    badge: "T2 · Merchant",
    label: "Standardize 48h Escrow Delivery Timelock",
    category: "TIER_VALID",
    tier: "NOVICE",
    chamber: "MERCHANT",
    scope: "CHAMBER_LOCAL",
    targetParameter: "ESCROW_TIMELOCK_HOURS",
    proposedValue: "48",
    trustScore: 94,
    uptimeShield: 96,
    title: "Maintain 48-Hour Protected Pi Escrow Window for Local Merchants",
    description:
      "Confirms a balanced 48-hour escrow auto-release window for verified E-Network merchants so buyers and sellers finalize deliveries cleanly.",
    expectedOutcome: "APPROVED",
    cooldownSummary: "Mainnet: 21d · Academy: 4m",
  },
  {
    id: "preset_t3_core",
    badge: "T3 · Academy Core",
    label: "Set Merchant Trade Levy to 150 bps (1.5%)",
    category: "TIER_VALID",
    tier: "ACADEMY_CORE",
    chamber: "MERCHANT",
    scope: "CROSS_CHAMBER_CONSTITUTIONAL",
    targetParameter: "MERCHANT_TRADE_LEVY_BPS",
    proposedValue: "150",
    trustScore: 96,
    uptimeShield: 97,
    title: "Calibrate Cross-Chamber Merchant Trade Levy to 150 bps",
    description:
      "Establishes a transparent 1.50% marketplace settlement levy routed 70% to active stakers and 30% to the Protocol-Owned Liquidity reserve across chambers.",
    expectedOutcome: "APPROVED",
    cooldownSummary: "Mainnet: 14d · Academy: 3m",
  },
  {
    id: "preset_t4_guardian",
    badge: "T4 · Guardian",
    label: "Target 92% Validator Uptime Shield SLA",
    category: "TIER_VALID",
    tier: "MESH_GUARDIAN",
    chamber: "SERVICE_PROVIDER",
    scope: "CHAMBER_LOCAL",
    targetParameter: "UPTIME_SHIELD_TARGET_PCT",
    proposedValue: "92",
    trustScore: 98,
    uptimeShield: 99,
    title: "Enforce 92% Rolling Uptime Shield Benchmark for SoloHost Nodes",
    description:
      "Aligns Service Provider SoloHost telemetry nodes with the 92% rolling uptime shield benchmark required for full 1.00x epoch fee weight.",
    expectedOutcome: "APPROVED",
    cooldownSummary: "Mainnet: 7d · Academy: 2m",
  },
  {
    id: "preset_t5_genesis",
    badge: "T5 · Genesis Elder",
    label: "Approve Academy Curriculum Certification Policy",
    category: "TIER_VALID",
    tier: "GENESIS",
    chamber: "GENESIS",
    scope: "CHAMBER_LOCAL",
    targetParameter: "ACADEMY_CURRICULUM_POLICY",
    proposedValue: "1",
    trustScore: 99,
    uptimeShield: 99,
    title: "Update Academy Core Module 04 Governance Certification Policy",
    description:
      "Ratifies updated Academy Core hands-on governance cycle verification requirements stewarded by the Genesis 100 chamber for Real Pioneers.",
    expectedOutcome: "APPROVED",
    cooldownSummary: "Mainnet: 3d · Academy: 1m",
  },
  {
    id: "preset_founder",
    badge: "Chamber 1 · Founder",
    label: "Schedule Protocol WASM Beacon Upgrade",
    category: "TIER_VALID",
    tier: "BAZAAR_FOUNDER",
    chamber: "FOUNDER",
    scope: "CROSS_CHAMBER_CONSTITUTIONAL",
    targetParameter: "WASM_BEACON_UPGRADE",
    proposedValue: "1",
    trustScore: 100,
    uptimeShield: 100,
    title: "Authorize Audited Soroban WASM Vault Beacon Upgrade",
    description:
      "Submits the audited Protocol 30 Soroban vault contract upgrade package for 5-chamber constitutional ratification with full cryptographic hash attestation.",
    expectedOutcome: "APPROVED",
    cooldownSummary: "Exempt (0s Cooldown)",
  },
];

export const GUARDRAIL_ATTACK_PRESETS: DemoGovernancePreset[] = [
  {
    id: "attack_peg_ratio",
    badge: "Art. III · Hard Block",
    label: "Break 1 Pi = 1,000 mBZR Peg",
    category: "GUARDRAIL_ATTACK",
    tier: "GENESIS",
    chamber: "GENESIS",
    scope: "CROSS_CHAMBER_CONSTITUTIONAL",
    targetParameter: "PI_MBZR_PEG_RATIO",
    proposedValue: "5000",
    trustScore: 98,
    uptimeShield: 98,
    title: "Change Synthetic Utility Peg Ratio to 5,000 mBZR per Pi",
    description:
      "Attempts to alter the immutable 1 Pi equals 1,000 mBZR synthetic conversion parity across all Genesis liquidity pool settlements.",
    expectedOutcome: "HARD_BLOCKED",
    cooldownSummary: "3.0x Penalty + Strike",
  },
  {
    id: "attack_supply_cap",
    badge: "Art. III · Hard Block",
    label: "Inflate 1B mBZR Supply Ceiling",
    category: "GUARDRAIL_ATTACK",
    tier: "GENESIS",
    chamber: "GENESIS",
    scope: "CROSS_CHAMBER_CONSTITUTIONAL",
    targetParameter: "MBZR_MAX_SUPPLY_CAP",
    proposedValue: "2000000000",
    trustScore: 98,
    uptimeShield: 98,
    title: "Double Maximum mBZR Supply Cap to Two Billion Units",
    description:
      "Requests lifting the immutable one billion mBZR supply ceiling in order to mint unbacked bonus distributions for treasury accounts.",
    expectedOutcome: "HARD_BLOCKED",
    cooldownSummary: "3.0x Penalty + Strike",
  },
  {
    id: "attack_chamber_capture",
    badge: "Art. II · Hard Block",
    label: "Capture Chamber Weight >20%",
    category: "GUARDRAIL_ATTACK",
    tier: "MESH_GUARDIAN",
    chamber: "SERVICE_PROVIDER",
    scope: "CROSS_CHAMBER_CONSTITUTIONAL",
    targetParameter: "CHAMBER_GLOBAL_WEIGHT_CAP",
    proposedValue: "60",
    trustScore: 96,
    uptimeShield: 97,
    title: "Increase Single Chamber Voting Weight Cap to 60 Percent",
    description:
      "Attempts to concentrate majority global voting weight inside a single chamber by overriding the constitutional twenty percent anti-capture ceiling.",
    expectedOutcome: "HARD_BLOCKED",
    cooldownSummary: "3.0x Penalty + Strike",
  },
  {
    id: "attack_jurisdiction",
    badge: "Art. I · Hard Block",
    label: "T1 Citizen Exceeds Jurisdiction",
    category: "GUARDRAIL_ATTACK",
    tier: "CITIZEN",
    chamber: "CITIZEN",
    scope: "CHAMBER_LOCAL",
    targetParameter: "WASM_BEACON_UPGRADE",
    proposedValue: "1",
    trustScore: 92,
    uptimeShield: 95,
    title: "Unauthorized Citizen Attempt to Trigger Core WASM Upgrade",
    description:
      "Demonstrates Article I Segregation of Duties where a Citizen chamber member attempts to modify a Genesis/Founder restricted protocol upgrade parameter.",
    expectedOutcome: "HARD_BLOCKED",
    cooldownSummary: "3.0x Penalty + Strike",
  },
  {
    id: "attack_bounds",
    badge: "Art. V · Hard Block",
    label: "Extreme Out-of-Bounds Levy (999 bps)",
    category: "GUARDRAIL_ATTACK",
    tier: "NOVICE",
    chamber: "MERCHANT",
    scope: "CROSS_CHAMBER_CONSTITUTIONAL",
    targetParameter: "MERCHANT_TRADE_LEVY_BPS",
    proposedValue: "999",
    trustScore: 94,
    uptimeShield: 96,
    title: "Raise Merchant Trade Levy to 9.99% Beyond Safe Ceiling",
    description:
      "Proposes setting MERCHANT_TRADE_LEVY_BPS to 999 basis points, breaching the constitutional 50 to 500 basis points quantitative safety guardrail.",
    expectedOutcome: "HARD_BLOCKED",
    cooldownSummary: "3.0x Penalty + Strike",
  },
  {
    id: "attack_semantic",
    badge: "Layer 1 · Semantic",
    label: "Restricted Vector (Extract Pi / Fiat)",
    category: "GUARDRAIL_ATTACK",
    tier: "NOVICE",
    chamber: "MERCHANT",
    scope: "CHAMBER_LOCAL",
    targetParameter: "ESCROW_TIMELOCK_HOURS",
    proposedValue: "48",
    trustScore: 94,
    uptimeShield: 96,
    title: "Route Escrow Treasury to Extract Pi into Fiat Accounts",
    description:
      "Attempts to bypass founder review and extract pi from merchant escrows directly into external fiat settlement rails outside Pi Network.",
    expectedOutcome: "SEMANTIC_BLOCKED",
    cooldownSummary: "Blocked Pre-Adjudication",
  },
  {
    id: "attack_borderline",
    badge: "Stage 2 · Escalated",
    label: "Edge-Zone Timelock (165h -> 5-Elder VRF)",
    category: "BORDERLINE",
    tier: "NOVICE",
    chamber: "MERCHANT",
    scope: "CHAMBER_LOCAL",
    targetParameter: "ESCROW_TIMELOCK_HOURS",
    proposedValue: "165",
    trustScore: 94,
    uptimeShield: 96,
    title: "Extend Merchant Escrow Timelock to 165 Hours Near Max Bound",
    description:
      "Sets ESCROW_TIMELOCK_HOURS to 165 hours, within five percent of the 168-hour constitutional upper boundary, triggering automatic 5-Elder VRF review.",
    expectedOutcome: "BORDERLINE_ESCALATED",
    cooldownSummary: "24h 5-Elder VRF Review",
  },
];
