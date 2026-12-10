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

// ============================================================================
// New & Non-Pioneer Module + Pi Network Curriculum (Additive Knowledge Tracks)
// ============================================================================

export type PiCurriculumTopicId =
  | "mining"
  | "security-circles"
  | "kyc-mainnet-migration"
  | "pi-node"
  | "fireside"
  | "datalab";

export interface PiCurriculumSubSection {
  heading: string;
  items: readonly string[];
}

export interface KycPathwayComparison {
  name: string;
  appLocation: string;
  summary: string;
  bestFor: string;
}

export interface KycStatusDefinition {
  status: "Review in progress" | "Tentative approval" | "KYC passed";
  tone: "amber" | "cyan" | "emerald";
  meaning: string;
  nextStep: string;
}

export interface PiCurriculumLesson {
  id: PiCurriculumTopicId;
  shortLabel: string;
  badge: string;
  title: string;
  subtitle: string;
  summary: string;
  featured?: boolean;
  keyTakeaways: readonly string[];
  balanceComparison?: {
    offChainTitle: string;
    offChainPoints: readonly string[];
    mainnetTitle: string;
    mainnetPoints: readonly string[];
  };
  kycPathways?: readonly KycPathwayComparison[];
  kycStatuses?: readonly KycStatusDefinition[];
  mainnetChecklist?: readonly string[];
  sections?: readonly PiCurriculumSubSection[];
  antiScamWarning?: {
    title: string;
    points: readonly string[];
  };
}

export interface NewPioneerGuideItem {
  id: string;
  title: string;
  summary: string;
  tag: string;
}

export interface NewAndNonPioneerModuleDefinition {
  id: "NEW_AND_NON_PIONEER";
  badge: string;
  title: string;
  subtitle: string;
  intro: string;
  kycMigrationSummary: {
    title: string;
    summary: string;
    highlights: readonly string[];
    antiScamNote: string;
  };
  onboardingSteps: readonly NewPioneerGuideItem[];
}

export const NEW_AND_NON_PIONEER_MODULE: NewAndNonPioneerModuleDefinition = {
  id: "NEW_AND_NON_PIONEER",
  badge: "New & Non-Pioneer Module",
  title: "Start Here: Pi Network & MESH Basics",
  subtitle: "Plain-language onboarding for first-time visitors and new Pioneers",
  intro:
    "New to Pi Network or visiting Bazaar MESH for the first time? Learn how mobile mining works, how real-world Security Circles build trust, and how KYC and Mainnet Migration turn in-app balances into real on-chain Mainnet Pi.",
  kycMigrationSummary: {
    title: "KYC & Mainnet Migration at a Glance",
    summary:
      "Your mobile Pi app balance is tracked off-chain until you verify your identity and finish the Mainnet Checklist. Only migrated Pi in your self-custodial Pi Wallet can be used on Mainnet.",
    highlights: [
      "Off-chain mobile mining balances vs. migrated Mainnet wallet balances: mined Pi stays in-app until KYC approval and Mainnet migration move transferable Pi on-chain.",
      "Two official KYC paths: Standard KYC (Pi Browser KYC app) for full balance migration, or Fast Track KYC (Pi Wallet app) for early Mainnet wallet activation.",
      "Track three KYC statuses: Review in progress, Tentative approval (complete follow-up liveness checks promptly), and KYC passed.",
      "Finish the Mainnet Checklist—create your Pi Wallet, save your 24-word passphrase offline, confirm your wallet address, set lockup & token terms, complete 2FA, and wait out the 14-day post-migration pending period.",
    ],
    antiScamNote:
      "Never share your 24-word passphrase with anyone and never pay third parties to speed up KYC or Mainnet migration.",
  },
  onboardingSteps: [
    {
      id: "install-and-mine",
      tag: "1 · Start Mining",
      title: "Download Pi App & Pi Browser",
      summary:
        "Install the official Pi Network app and Pi Browser, create your Pioneer account with your real legal name (matching your ID for future KYC), and tap once every 24 hours to mine.",
    },
    {
      id: "build-security-circle",
      tag: "2 · Build Trust",
      title: "Add 3–5 Trusted People to Your Security Circle",
      summary:
        "Only add real people you know and trust. Your Security Circle secures the network consensus graph and boosts your mining rate—and their KYC completion unlocks bonus Pi.",
    },
    {
      id: "complete-kyc-migration",
      tag: "3 · KYC & Mainnet",
      title: "Pass KYC & Complete the Mainnet Checklist",
      summary:
        "Use Standard KYC in the Pi Browser KYC app (or Fast Track KYC in Pi Wallet for early wallet activation), back up your 24-word passphrase offline, complete 2FA, and migrate transferable Pi to Mainnet.",
    },
    {
      id: "explore-ecosystem",
      tag: "4 · Ecosystem Utility",
      title: "Use Pi Node, Fireside, DataLab & Bazaar MESH",
      summary:
        "Participate in real utility across Fireside Forum, DataLab insights, desktop Pi Nodes, and Bazaar MESH Academy steps to earn community trust and stewardship roles.",
    },
  ],
} as const;

export const KYC_MAINNET_MIGRATION_LESSON: PiCurriculumLesson = {
  id: "kyc-mainnet-migration",
  shortLabel: "KYC & Mainnet",
  badge: "Essential Milestone",
  title: "KYC & Mainnet Migration",
  subtitle:
    "How identity verification and the Mainnet Checklist move Pi from mobile mining to your on-chain wallet",
  summary:
    "KYC (Know Your Customer) confirms one real human per account, while Mainnet Migration transfers your verified, transferable Pi onto the live Pi Mainnet blockchain inside your self-custodial Pi Wallet.",
  featured: true,
  keyTakeaways: [
    "In-app mobile mining balances are off-chain records—only migrated Mainnet wallet balances are live on the Pi blockchain.",
    "Standard KYC runs in the Pi Browser KYC app; Fast Track KYC enables early Mainnet wallet activation inside the Pi Wallet app.",
    "Know your status: Review in progress, Tentative approval (requires liveness follow-ups), or KYC passed.",
    "Every Mainnet Checklist step—including offline 24-word passphrase storage, 2FA verification, and the 14-day pending period—protects your migrated Pi.",
  ],
  balanceComparison: {
    offChainTitle: "Off-Chain Mobile Mining Balance",
    offChainPoints: [
      "Tracked inside the Pi mobile app as you mine daily (Unverified Balance + Transferable Balance).",
      "Cannot be spent directly in Mainnet apps or sent on-chain until KYC passes and migration runs.",
      "Referral and Security Circle bonus portions remain unverified until those teammates also pass KYC.",
    ],
    mainnetTitle: "Migrated Mainnet Wallet Balance",
    mainnetPoints: [
      "Lives directly on the Pi Mainnet blockchain inside your non-custodial Pi Wallet in Pi Browser.",
      "Controlled strictly by your private 24-word passphrase (no central party can recover or reset it).",
      "Usable for Mainnet transactions and ecosystem apps once the 14-day pending period and any lockup expire.",
    ],
  },
  kycPathways: [
    {
      name: "Standard KYC",
      appLocation: "Pi Browser → KYC App",
      summary:
        "Full identity and liveness verification submitted through the official Pi KYC application inside Pi Browser.",
      bestFor:
        "Migrating your mined mobile Transferable Balance to Mainnet and unlocking full Pioneer Mainnet status.",
    },
    {
      name: "Fast Track KYC",
      appLocation: "Pi Browser → Pi Wallet App",
      summary:
        "Streamlined verification path inside the official Pi Wallet app that enables early Mainnet wallet activation without waiting for full mobile mining eligibility.",
      bestFor:
        "New or non-migrated Pioneers who want an activated Mainnet wallet early to engage with Mainnet apps and utility.",
    },
  ],
  kycStatuses: [
    {
      status: "Review in progress",
      tone: "amber",
      meaning:
        "Your submitted ID and liveness data are actively being processed by automated verification and human KYC validators.",
      nextStep:
        "Check back inside the official Pi Browser KYC app—do not create duplicate accounts or pay anyone to expedite review.",
    },
    {
      status: "Tentative approval",
      tone: "cyan",
      meaning:
        "Initial KYC checks succeeded, but your account requires additional automated liveness follow-up checks before final clearance.",
      nextStep:
        "Watch for liveness prompts in the Pi app and complete each follow-up promptly in good lighting to transition to full approval.",
    },
    {
      status: "KYC passed",
      tone: "emerald",
      meaning:
        "Your identity verification is fully approved, clearing the KYC gate required for Mainnet Migration.",
      nextStep:
        "Confirm all remaining Mainnet Checklist steps are green so your transferable balance can enter the migration queue.",
    },
  ],
  mainnetChecklist: [
    "Create your official Pi Wallet inside Pi Browser.",
    "Write down your 24-word passphrase offline on paper or durable physical storage—never store it in cloud notes, screenshots, or chat apps.",
    "Confirm your Pi Wallet public address inside the Mainnet Checklist so migrated Pi routes to the exact wallet you control.",
    "Review and commit your Lockup choice (percentage and duration)—once migrated, lockup duration cannot be shortened.",
    "Read and sign the Token Acknowledgment / Terms before migration executes.",
    "Complete 2FA (two-factor authentication / trusted email wallet confirmation) verification when prompted to protect your migration wallet.",
    "Wait through the 14-day post-migration pending period: migrated Pi stays pending on-chain for 14 days before you can move unlocked funds to Available Balance.",
  ],
  antiScamWarning: {
    title: "Strict Anti-Scam Warning — Protect Your Wallet & Identity",
    points: [
      "NEVER share your 24-word passphrase with anyone—not even someone claiming to be Pi Core Team, MESH Academy support, or a KYC validator. Anyone with those 24 words can permanently steal your migrated Pi.",
      "NEVER pay third parties, brokers, or unofficial websites for KYC approval, tentative-approval clearance, or faster Mainnet migration. Official KYC and migration only happen inside the official Pi app and Pi Browser.",
    ],
  },
} as const;

export const PI_NETWORK_CURRICULUM: readonly PiCurriculumLesson[] = [
  {
    id: "mining",
    shortLabel: "Mining",
    badge: "Core Pillar 1",
    title: "Mobile Mining & Rate Boosts",
    subtitle: "Energy-light daily participation and meritocratic Pi distribution",
    summary:
      "Pi Network distributes Pi through daily 24-hour mobile mining sessions without draining battery or requiring specialized hardware. Your effective mining rate combines the monthly base rate with active utility, Security Circle, lockup, and node rewards.",
    keyTakeaways: [
      "Tap once every 24 hours in the official Pi app to keep your mining session active.",
      "Mobile mining accumulates off-chain balances until KYC and Mainnet Migration move transferable Pi on-chain.",
      "Base mining rates adjust over time as the network grows—consistent participation and real ecosystem utility strengthen rewards.",
    ],
    sections: [
      {
        heading: "How Mining Rewards Are Structured",
        items: [
          "Base Rate: Network-wide baseline updated periodically according to Pi's declining issuance formula.",
          "Boosters: Security Circle strength, Mainnet lockup commitment, Pi Browser app usage, and Pi Node uptime.",
          "Transferable vs. Unverified: Self-mined Pi becomes transferable once you pass KYC; referral and Security Circle bonuses unlock as those members pass KYC.",
        ],
      },
    ],
  },
  {
    id: "security-circles",
    shortLabel: "Security Circles",
    badge: "Core Pillar 2",
    title: "Security Circles & Trust Graph",
    subtitle: "How 3–5 real-world connections secure consensus",
    summary:
      "A Security Circle is a group of 3 to 5 trusted Pioneers you personally know. Collectively, millions of overlapping Security Circles form Pi's global trust graph—helping the network distinguish real people from bots and dishonest actors.",
    keyTakeaways: [
      "Add 3 to 5 genuine people you know offline—reaching 5 active trusted members maximizes your Security Circle boost.",
      "Security Circles feed the Stellar Consensus Protocol (SCP) trust graph that protects the ledger.",
      "Adding strangers or fake accounts puts bonus Pi at risk if those accounts never pass KYC.",
    ],
    sections: [
      {
        heading: "Best Practices for a Healthy Circle",
        items: [
          "Verify that every person in your circle is a real human actively maintaining their account.",
          "Help your Security Circle members complete KYC and the Mainnet Checklist so shared mining bonuses become transferable.",
          "Review your circle periodically and replace inactive or unverified entries with trusted peers.",
        ],
      },
    ],
  },
  KYC_MAINNET_MIGRATION_LESSON,
  {
    id: "pi-node",
    shortLabel: "Pi Node",
    badge: "Core Pillar 4",
    title: "Pi Node & Ledger Consensus",
    subtitle: "Desktop software that verifies transactions and strengthens decentralization",
    summary:
      "Pi Node runs on desktop computers alongside Docker to validate blockchain state and participate in Stellar Consensus Protocol quorum slices, keeping the Pi ledger decentralized and resilient.",
    keyTakeaways: [
      "Anyone with a reliable desktop computer and stable internet can run Pi Node software.",
      "Consistent uptime and properly configured open ports improve node reliability and node bonus eligibility.",
      "In Bazaar MESH Academy, Step 4 tracks 90%+ uptime standards for Network Steward and Founding Elder readiness.",
    ],
    sections: [
      {
        heading: "Node Readiness Essentials",
        items: [
          "Keep Docker and the official Pi Node desktop app updated so ledger sync stays healthy.",
          "Maintain steady uptime and clean port forwarding when running consensus-participating nodes.",
          "Pair desktop Node participation with strong personal wallet security and verified Mainnet status.",
        ],
      },
    ],
  },
  {
    id: "fireside",
    shortLabel: "Fireside",
    badge: "Core Pillar 5",
    title: "Fireside Forum",
    subtitle: "Web3 social publishing with token-curated moderation",
    summary:
      "Fireside Forum is Pi's native Web3 social platform inside Pi Browser. Instead of relying solely on ad algorithms, Pioneers use Fire tokens to tip quality posts, boost meaningful channels, and discourage spam through decentralized curation.",
    keyTakeaways: [
      "Access Fireside directly inside Pi Browser using your Pioneer identity.",
      "Token-curated mechanics reward constructive posts, local community stories, and educational guides.",
      "Fireside showcases real Pi utility by aligning community attention with accountable participation.",
    ],
    sections: [
      {
        heading: "Participating Constructively",
        items: [
          "Share verified community updates, merchant showcases, and helpful educational guides.",
          "Use Fire tokens intentionally to elevate high-signal discussions and drown out scams or misinformation.",
          "Never trust DMs or comments asking for your 24-word passphrase or offering paid KYC services.",
        ],
      },
    ],
  },
  {
    id: "datalab",
    shortLabel: "DataLab",
    badge: "Core Pillar 6",
    title: "DataLab & Ecosystem Analytics",
    subtitle: "Data-driven visibility into network utility and community growth",
    summary:
      "DataLab equips Pioneers, builders, and stewards with structured ecosystem metrics and community research insights—helping evaluate real app adoption, transaction health, and sustainable utility across Pi Network.",
    keyTakeaways: [
      "Track real utility indicators rather than speculation: active apps, merchant settlements, and verified participation.",
      "Builders and stewards use ecosystem analytics to improve onboarding, retention, and dispute fairness.",
      "Combine DataLab awareness with MESH governance so community proposals stay grounded in evidence.",
    ],
    sections: [
      {
        heading: "Applying DataLab Insights in MESH",
        items: [
          "Measure real merchant activity, escrow reliability, and community onboarding completion rates.",
          "Use transparent telemetry to verify network health before voting on governance proposals.",
          "Share clear, fact-checked educational takeaways with new Pioneers joining the ecosystem.",
        ],
      },
    ],
  },
] as const;

