// Location: lib/governance/academyCurriculum.ts
import {
  GOVERNANCE_TIER_META,
  normalizeTierLevel,
  type GovernanceTierLevel,
} from "@/app/lib/governance/tierRbac";

export type AcademyModuleKey =
  | "MODULE_01"
  | "MODULE_02"
  | "MODULE_03"
  | "MODULE_04";

export type AcademyStepStatus = "COMPLETED" | "CURRENT" | "LOCKED";

export type AcademyPrismaTierKey =
  | "CITIZEN"
  | "NOVICE"
  | "ACADEMY_CORE"
  | "MESH_GUARDIAN"
  | "GENESIS"
  | "BAZAAR_FOUNDER";

export interface AcademyPhaseDefinition {
  phaseNumber: 1 | 2 | 3 | 4;
  moduleKey: AcademyModuleKey;
  previousModuleKey: AcademyModuleKey | null;
  code: string;
  shortStepLabel: string;
  title: string;
  subtitle: string;
  taskSummary: string;
  unlocksTierLevel: GovernanceTierLevel;
  unlocksTierKey: AcademyPrismaTierKey;
  unlocksTierLabel: string;
  unlocksBenefit: string;
  lockRequirement: string;
  primaryRoute: string;
  practiceRoute: string;
  practiceLabel: string;
}

export const TOTAL_ACADEMY_PHASES = 4;

export const CANONICAL_MODULE_ORDER: readonly AcademyModuleKey[] = [
  "MODULE_01",
  "MODULE_02",
  "MODULE_03",
  "MODULE_04",
] as const;

export const ACADEMY_PHASES: readonly AcademyPhaseDefinition[] = [
  {
    phaseNumber: 1,
    moduleKey: "MODULE_01",
    previousModuleKey: null,
    code: "STEP 1",
    shortStepLabel: "Step 1",
    title: "Security & Sign-In",
    subtitle: "Protect your keys & verify your account",
    taskSummary:
      "Sign in with Pi, confirm the safety checklist, and complete your starter verification to activate your account.",
    unlocksTierLevel: 2,
    unlocksTierKey: "NOVICE",
    unlocksTierLabel: "Member",
    unlocksBenefit:
      "Unlocks Member status, marketplace selling, and safe escrow actions.",
    lockRequirement: "Sign in with Pi to begin Step 1.",
    primaryRoute: "/academy/module-01",
    practiceRoute: "/academy/phase-1",
    practiceLabel: "Practice Quiz",
  },
  {
    phaseNumber: 2,
    moduleKey: "MODULE_02",
    previousModuleKey: "MODULE_01",
    code: "STEP 2",
    shortStepLabel: "Step 2",
    title: "Community Rules & Swaps",
    subtitle: "How group voting & mBZR swaps work",
    taskSummary:
      "Review the 5 community voting groups, then complete a 1 Test-Pi → 1,000 mBZR → 1 Test-Pi round-trip swap to unlock Builder access.",
    unlocksTierLevel: 3,
    unlocksTierKey: "ACADEMY_CORE",
    unlocksTierLabel: "Builder",
    unlocksBenefit:
      "Unlocks Builder access, Pi staking pools, and community proposals.",
    lockRequirement: "Complete Step 1 (Security & Sign-In) to unlock.",
    primaryRoute: "/academy/module-02",
    practiceRoute: "/mesh/swap",
    practiceLabel: "mBZR Swap Desk",
  },
  {
    phaseNumber: 3,
    moduleKey: "MODULE_03",
    previousModuleKey: "MODULE_02",
    code: "STEP 3",
    shortStepLabel: "Step 3",
    title: "Safe Escrow & Disputes",
    subtitle: "Protected trades & fair dispute review",
    taskSummary:
      "Learn how 48-hour escrow holds protect buyers and sellers, and how trusted reviewers settle disputes fairly.",
    unlocksTierLevel: 4,
    unlocksTierKey: "MESH_GUARDIAN",
    unlocksTierLabel: "Network Steward",
    unlocksBenefit:
      "Unlocks Network Steward access, node checks, and validator tools.",
    lockRequirement: "Complete Step 2 (Community Rules & Swaps) to unlock.",
    primaryRoute: "/academy/module-03",
    practiceRoute: "/mesh/escrow",
    practiceLabel: "Escrow Vault",
  },
  {
    phaseNumber: 4,
    moduleKey: "MODULE_04",
    previousModuleKey: "MODULE_03",
    code: "STEP 4",
    shortStepLabel: "Step 4",
    title: "Node & Rewards",
    subtitle: "Keep your node online & earn rewards",
    taskSummary:
      "Track 90%+ node uptime, understand community reward splits, and qualify for Founding Elder stewardship.",
    unlocksTierLevel: 5,
    unlocksTierKey: "GENESIS",
    unlocksTierLabel: "Founding Elder",
    unlocksBenefit:
      "Qualifies you for Founding Elder review, reward settlements, and top stewardship.",
    lockRequirement: "Complete Step 3 (Safe Escrow & Disputes) to unlock.",
    primaryRoute: "/academy/module-04",
    practiceRoute: "/mesh/node",
    practiceLabel: "Node Monitor",
  },
] as const;

const MODULE_ALIAS_MAP: Record<string, AcademyModuleKey> = {
  // Phase 1
  MODULE_01: "MODULE_01",
  MODULE_1: "MODULE_01",
  "01": "MODULE_01",
  "1": "MODULE_01",
  PHASE_1: "MODULE_01",
  PHASE_01: "MODULE_01",
  STEP_1: "MODULE_01",
  STEP_01: "MODULE_01",
  MESH_101: "MODULE_01",
  MESH_01: "MODULE_01",
  MODULE_01_GENESIS: "MODULE_01",
  MESH_PROTO_01: "MODULE_01",
  MOD_GOV_01: "MODULE_01",
  GENESIS: "MODULE_01",

  // Phase 2
  MODULE_02: "MODULE_02",
  MODULE_2: "MODULE_02",
  "02": "MODULE_02",
  "2": "MODULE_02",
  PHASE_2: "MODULE_02",
  PHASE_02: "MODULE_02",
  STEP_2: "MODULE_02",
  STEP_02: "MODULE_02",
  MESH_201: "MODULE_02",
  MESH_02: "MODULE_02",
  POS_OPERATIONS_02: "MODULE_02",
  DAO_ARCHITECTURE: "MODULE_02",

  // Phase 3
  MODULE_03: "MODULE_03",
  MODULE_3: "MODULE_03",
  "03": "MODULE_03",
  "3": "MODULE_03",
  PHASE_3: "MODULE_03",
  PHASE_03: "MODULE_03",
  STEP_3: "MODULE_03",
  STEP_03: "MODULE_03",
  MESH_301: "MODULE_03",
  MESH_03: "MODULE_03",
  STAKING_V23_03: "MODULE_03",
  ALPHA_TRACK: "MODULE_03",
  ESCROW: "MODULE_03",

  // Phase 4
  MODULE_04: "MODULE_04",
  MODULE_4: "MODULE_04",
  "04": "MODULE_04",
  "4": "MODULE_04",
  PHASE_4: "MODULE_04",
  PHASE_04: "MODULE_04",
  STEP_4: "MODULE_04",
  STEP_04: "MODULE_04",
  MESH_401: "MODULE_04",
  MESH_04: "MODULE_04",
  GENESIS_100: "MODULE_04",
  GENESIS_CAPSTONE: "MODULE_04",
  NODE_REWARDS: "MODULE_04",
};

const MODULE_STORAGE_ALIASES: Record<AcademyModuleKey, readonly string[]> = {
  MODULE_01: [
    "MODULE_01",
    "MODULE-01",
    "01",
    "PHASE_1",
    "PHASE-1",
    "MESH-101",
    "MESH_101",
    "MODULE_01_GENESIS",
    "MESH_PROTO_01",
    "MOD_GOV_01",
  ],
  MODULE_02: [
    "MODULE_02",
    "MODULE-02",
    "02",
    "PHASE_2",
    "PHASE-2",
    "MESH-201",
    "MESH_201",
    "POS_OPERATIONS_02",
  ],
  MODULE_03: [
    "MODULE_03",
    "MODULE-03",
    "03",
    "PHASE_3",
    "PHASE-3",
    "MESH-301",
    "MESH_301",
    "STAKING_V23_03",
  ],
  MODULE_04: [
    "MODULE_04",
    "MODULE-04",
    "04",
    "PHASE_4",
    "PHASE-4",
    "MESH-401",
    "MESH_401",
    "GENESIS_100",
  ],
};

/**
 * Normalizes any module or phase identifier (e.g. "MODULE-02", "MESH-101", "phase-3", "04")
 * to its canonical AcademyModuleKey ("MODULE_01" .. "MODULE_04"), or null if unrecognized.
 */
export function normalizeAcademyModuleId(raw: unknown): AcademyModuleKey | null {
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 1 && raw <= 4) {
    return CANONICAL_MODULE_ORDER[raw - 1];
  }
  if (typeof raw !== "string") return null;

  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_")
    .replace(/_+/g, "_");

  if (!cleaned) return null;
  if (MODULE_ALIAS_MAP[cleaned]) {
    return MODULE_ALIAS_MAP[cleaned];
  }

  if (cleaned.includes("MODULE_01") || cleaned.includes("MESH_101")) return "MODULE_01";
  if (cleaned.includes("MODULE_02") || cleaned.includes("MESH_201")) return "MODULE_02";
  if (cleaned.includes("MODULE_03") || cleaned.includes("MESH_301")) return "MODULE_03";
  if (cleaned.includes("MODULE_04") || cleaned.includes("MESH_401")) return "MODULE_04";

  return null;
}

/**
 * Returns all known storage aliases for a canonical module key so backend queries
 * detect already-completed legacy records before inserting duplicates.
 */
export function getModuleStorageAliases(raw: unknown): string[] {
  const canonical = normalizeAcademyModuleId(raw);
  if (canonical) {
    return [...MODULE_STORAGE_ALIASES[canonical]];
  }
  if (typeof raw === "string" && raw.trim()) {
    const trimmed = raw.trim();
    const upperUnderscore = trimmed.toUpperCase().replace(/[\s-]+/g, "_");
    return Array.from(new Set([trimmed, upperUnderscore]));
  }
  return [];
}

/**
 * Deduplicates and orders any list of raw module keys into canonical Phase 1..4 order.
 */
export function normalizeCompletedModuleList(
  rawModules: readonly unknown[] | null | undefined
): AcademyModuleKey[] {
  if (!Array.isArray(rawModules)) return [];
  const seen = new Set<AcademyModuleKey>();
  for (const entry of rawModules) {
    const key = normalizeAcademyModuleId(entry);
    if (key) seen.add(key);
  }
  return CANONICAL_MODULE_ORDER.filter((key) => seen.has(key));
}

export function getPhaseByModuleKey(
  raw: unknown
): AcademyPhaseDefinition | null {
  const key = normalizeAcademyModuleId(raw);
  if (!key) return null;
  return ACADEMY_PHASES.find((phase) => phase.moduleKey === key) ?? null;
}

/**
 * Evaluates each of the 4 phases into Completed, Current Step, or Locked
 * based on real completed canonical module keys.
 */
export function getAcademyStepStatuses(
  completedModules: readonly AcademyModuleKey[]
): {
  statuses: Record<AcademyModuleKey, AcademyStepStatus>;
  currentPhaseNumber: 1 | 2 | 3 | 4;
  completedCount: number;
  allCompleted: boolean;
} {
  const completedSet = new Set<AcademyModuleKey>(completedModules);
  const statuses = {} as Record<AcademyModuleKey, AcademyStepStatus>;
  let firstIncompletePhase: 1 | 2 | 3 | 4 | null = null;

  for (const phase of ACADEMY_PHASES) {
    if (completedSet.has(phase.moduleKey)) {
      statuses[phase.moduleKey] = "COMPLETED";
    } else if (firstIncompletePhase === null) {
      statuses[phase.moduleKey] = "CURRENT";
      firstIncompletePhase = phase.phaseNumber;
    } else {
      statuses[phase.moduleKey] = "LOCKED";
    }
  }

  return {
    statuses,
    currentPhaseNumber: firstIncompletePhase ?? 4,
    completedCount: completedSet.size,
    allCompleted: completedSet.size >= TOTAL_ACADEMY_PHASES,
  };
}

/**
 * Resolves the safe, non-downgrading Prisma Tier enum after completing Academy phases.
 * Preserves existing higher tiers (e.g. BAZAAR_FOUNDER, GENESIS, MESH_GUARDIAN).
 */
export function resolveUpgradedTierForProgress(params: {
  currentTier?: unknown;
  completedModules: readonly AcademyModuleKey[];
  trustScore?: number;
  stakedPi?: number;
  isGenesisCohort?: boolean;
}): {
  nextTier: AcademyPrismaTierKey | null;
  nextTierLevel: GovernanceTierLevel;
  upgraded: boolean;
} {
  const currentRaw = String(params.currentTier || "").trim().toUpperCase();
  const currentLevel = normalizeTierLevel(currentRaw || 1);
  const completedSet = new Set(params.completedModules);
  const trustScore = Number(params.trustScore ?? 0);
  const stakedPi = Number(params.stakedPi ?? 0);

  let earnedLevel: GovernanceTierLevel = 1;
  let earnedTier: AcademyPrismaTierKey = "CITIZEN";

  if (completedSet.has("MODULE_01")) {
    earnedLevel = 2;
    earnedTier = "NOVICE";
  }
  if (completedSet.has("MODULE_01") && completedSet.has("MODULE_02")) {
    earnedLevel = 3;
    earnedTier = "ACADEMY_CORE";
  }
  if (
    completedSet.has("MODULE_01") &&
    completedSet.has("MODULE_02") &&
    completedSet.has("MODULE_03")
  ) {
    earnedLevel = 4;
    earnedTier = "MESH_GUARDIAN";
  }
  if (
    completedSet.has("MODULE_01") &&
    completedSet.has("MODULE_02") &&
    completedSet.has("MODULE_03") &&
    completedSet.has("MODULE_04") &&
    ((trustScore >= 85 && stakedPi >= 50) || Boolean(params.isGenesisCohort))
  ) {
    earnedLevel = 5;
    earnedTier = "GENESIS";
  }

  // Never downgrade an existing tier; upgrade OBSERVER/unset to at least CITIZEN
  if (currentRaw === "OBSERVER" || !currentRaw) {
    return {
      nextTier: earnedTier,
      nextTierLevel: earnedLevel,
      upgraded: true,
    };
  }

  if (earnedLevel > currentLevel) {
    return {
      nextTier: earnedTier,
      nextTierLevel: earnedLevel,
      upgraded: true,
    };
  }

  return {
    nextTier: null,
    nextTierLevel: currentLevel,
    upgraded: false,
  };
}

// ============================================================================
// Layman-Friendly Display Helpers (Internal Keys Preserved Unchanged)
// ============================================================================

export function getLaymanTierMeta(tierInput: unknown): {
  level: GovernanceTierLevel;
  name: string;
  badgeLabel: string;
  badgeClass: string;
  summary: string;
} {
  const level = normalizeTierLevel(tierInput);
  const meta = GOVERNANCE_TIER_META[level];
  return {
    level,
    name: meta.laymanLabel,
    badgeLabel: meta.laymanShortLabel,
    badgeClass: meta.badgeClass,
    summary: meta.laymanSummary,
  };
}

const ROLE_LAYMAN_LABELS: Record<string, string> = {
  UNSORTED_GUEST: "New Visitor",
  CADET_INITIATE: "New Pioneer",
  ECO_DEVELOPER: "Community Member",
  DEFI_ARBITRAGEUR: "Community Builder",
  MESH_VALIDATOR: "Network Steward",
  GENESIS_ELDER: "Founding Elder",
  ARCHITECT: "Founding Council",
  MERCHANT: "Seller & Builder",
  NODE_OPERATOR: "Node Operator",
  COMMUNITY_MANAGER: "Community Guide",
  SECURITY_CIRCLE_LEAD: "Safety Lead",
  NONE: "Getting Started",
};

const CHAMBER_LAYMAN_LABELS: Record<string, string> = {
  CITIZEN: "Community Group",
  MERCHANT: "Seller & Builder Group",
  SERVICE_PROVIDER: "Node Operator Group",
  GENESIS: "Founding Group",
  FOUNDER: "Founding Council",
};

const SORTING_STATUS_LAYMAN_LABELS: Record<string, string> = {
  UNSORTED: "Not Started",
  SORTED: "Active",
  QUARANTINED: "Account Paused",
};

export function getLaymanRoleLabel(roleKey?: string | null): string {
  const normalized = String(roleKey || "").trim().toUpperCase();
  return ROLE_LAYMAN_LABELS[normalized] ?? "Community Pioneer";
}

export function getLaymanChamberLabel(chamberKey?: string | null): string {
  const normalized = String(chamberKey || "").trim().toUpperCase();
  return CHAMBER_LAYMAN_LABELS[normalized] ?? "Community Group";
}

export function getLaymanSortingStatusLabel(status?: string | null): string {
  const normalized = String(status || "").trim().toUpperCase();
  return SORTING_STATUS_LAYMAN_LABELS[normalized] ?? "Getting Started";
}

export function getLaymanStepStatusLabel(status: AcademyStepStatus): string {
  switch (status) {
    case "COMPLETED":
      return "Completed";
    case "CURRENT":
      return "Current Step";
    case "LOCKED":
      return "Locked";
  }
}

export function getLaymanGateGuidance(params: {
  sortingStatus?: string | null;
  completedCount: number;
  trustScore?: number;
  stakedPi?: number;
  uptimeShield?: number;
  isAuthenticated?: boolean;
}): { headline: string; nextAction: string } {
  const status = String(params.sortingStatus || "UNSORTED").toUpperCase();
  const done = Math.max(0, Math.min(TOTAL_ACADEMY_PHASES, params.completedCount));

  if (status === "QUARANTINED") {
    return {
      headline: "Your account is paused for a safety check.",
      nextAction: "Resolve your account notice before leveling up.",
    };
  }

  if (!params.isAuthenticated) {
    return {
      headline: "Browse all 4 steps anytime. Sign in with Pi to save progress.",
      nextAction: "Sign in to start Step 1 (Security & Sign-In) and unlock Member status.",
    };
  }

  if (done === 0) {
    return {
      headline: "Start Step 1 to activate your Pioneer account.",
      nextAction: "Finish Security & Sign-In to reach Member level.",
    };
  }

  if (done === 1) {
    return {
      headline: "Step 1 cleared! You are ready for Community Rules & Swaps.",
      nextAction: "Finish Step 2 to unlock Builder access and Pi staking pools.",
    };
  }

  if (done === 2) {
    return {
      headline: "Halfway there! Learn how escrow and disputes keep trades safe.",
      nextAction: "Finish Step 3 to unlock Network Steward tools.",
    };
  }

  if (done === 3) {
    return {
      headline: "One step left! Learn node health and community rewards.",
      nextAction: "Finish Step 4 to complete the Academy and qualify for Founding Elder.",
    };
  }

  const trust = Number(params.trustScore ?? 0);
  const stake = Number(params.stakedPi ?? 0);
  const uptime = Number(params.uptimeShield ?? 0);

  if (trust >= 85 && stake >= 50) {
    return {
      headline: "All 4 Academy steps cleared! You meet Founding Elder standards.",
      nextAction:
        uptime >= 90
          ? "Keep your node online and join community votes anytime."
          : "Keep your node uptime at 90% or higher to maintain full voting power.",
    };
  }

  return {
    headline: "All 4 Academy steps cleared!",
    nextAction:
      "Build 85+ Trust Score, 50+ Pi staked, and 90%+ uptime to qualify for Founding Elder.",
  };
}
