export type SortingStatus = "UNSORTED" | "SORTED" | "QUARANTINED";

export type FiveTierLevel = 1 | 2 | 3 | 4 | 5;

export type SortedDaoRole =
  | "UNSORTED_GUEST"
  | "CADET_INITIATE"
  | "ECO_DEVELOPER"
  | "DEFI_ARBITRAGEUR"
  | "MESH_VALIDATOR"
  | "GENESIS_ELDER";

export interface PioneerSortingInput {
  uid: string;
  isAuthenticated?: boolean;
  isFrozen?: boolean;
  completedModules: number;
  trustScore: number;
  stakedPi?: number;
  uptimeShield?: number; // percentage, e.g. 92
  hasActiveTelemetry?: boolean;
  isGenesisCohort?: boolean;
}

export interface SortingHatResult {
  uid: string;
  sortingStatus: SortingStatus;
  tierLevel: FiveTierLevel | 0;
  tierLabel:
    | "UNSORTED"
    | "TIER_1_CITIZEN"
    | "TIER_2_NOVICE"
    | "TIER_3_CORE"
    | "TIER_4_GUARDIAN"
    | "TIER_5_GENESIS";
  assignedRole: SortedDaoRole;
  eligibleForSorting: boolean;
  gateReason: string;
  nextStep: string;
}

export function evaluatePioneerSortingHat(
  input: PioneerSortingInput
): SortingHatResult {
  const completedModules = Math.max(0, Number(input.completedModules || 0));
  const trustScore = Math.max(0, Math.min(100, Number(input.trustScore ?? 0)));
  const stakedPi = Math.max(0, Number(input.stakedPi ?? 0));
  const uptimeShield = Math.max(0, Math.min(100, Number(input.uptimeShield ?? 0)));

  if (input.isFrozen) {
    return {
      uid: input.uid,
      sortingStatus: "QUARANTINED",
      tierLevel: 0,
      tierLabel: "UNSORTED",
      assignedRole: "UNSORTED_GUEST",
      eligibleForSorting: false,
      gateReason: "Node or account is frozen/quarantined.",
      nextStep: "Resolve node standing or telemetry quarantine before sorting.",
    };
  }

  // Minimum activity gate: zero completed modules and no active telemetry keeps Pioneer UNSORTED
  const hasMinimumActivity =
    completedModules >= 1 || Boolean(input.hasActiveTelemetry);

  if (!hasMinimumActivity) {
    return {
      uid: input.uid,
      sortingStatus: "UNSORTED",
      tierLevel: 0,
      tierLabel: "UNSORTED",
      assignedRole: "UNSORTED_GUEST",
      eligibleForSorting: false,
      gateReason:
        "Minimum activity gate not met (0 completed modules and no active telemetry).",
      nextStep:
        "Complete Module 01 in MESH Academy or record active node/session telemetry to unlock sorting.",
    };
  }

  // Tier 5: Genesis / Elder (All 4 Modules cleared, TrustScore >= 85, Stake >= 50 Pi, or Genesis Cohort)
  if (
    completedModules >= 4 &&
    ((trustScore >= 85 && stakedPi >= 50) || Boolean(input.isGenesisCohort))
  ) {
    return {
      uid: input.uid,
      sortingStatus: "SORTED",
      tierLevel: 5,
      tierLabel: "TIER_5_GENESIS",
      assignedRole: "GENESIS_ELDER",
      eligibleForSorting: true,
      gateReason: "Cleared Steps 1–4, TrustScore >= 85, and Founding Elder standing.",
      nextStep: "Eligible for Founding Elder governance and 5-Elder dispute panels.",
    };
  }

  // Tier 4: Guardian / Network Steward (Modules 1-3 cleared, or Modules 1-2 with >= 92% Uptime & TS >= 75)
  if (
    completedModules >= 3 ||
    (completedModules >= 2 && uptimeShield >= 92 && trustScore >= 75)
  ) {
    return {
      uid: input.uid,
      sortingStatus: "SORTED",
      tierLevel: 4,
      tierLabel: "TIER_4_GUARDIAN",
      assignedRole: "MESH_VALIDATOR",
      eligibleForSorting: true,
      gateReason: "Cleared Steps 1–3 (Escrow & Disputes) or >= 92% Node Uptime Shield.",
      nextStep: "Finish Step 4 and maintain 85+ Trust Score & 50+ Pi staked for Level 5.",
    };
  }

  // Tier 3: Core / Builder (Modules 1-2 cleared)
  if (completedModules >= 2) {
    return {
      uid: input.uid,
      sortingStatus: "SORTED",
      tierLevel: 3,
      tierLabel: "TIER_3_CORE",
      assignedRole: "DEFI_ARBITRAGEUR",
      eligibleForSorting: true,
      gateReason: "Cleared Steps 1–2 (Security & Swaps) to unlock Builder access.",
      nextStep: "Complete Step 3 (Safe Escrow & Disputes) to unlock Network Steward tools.",
    };
  }

  // Tier 2: Novice / Member (Module 1 cleared)
  if (completedModules >= 1) {
    return {
      uid: input.uid,
      sortingStatus: "SORTED",
      tierLevel: 2,
      tierLabel: "TIER_2_NOVICE",
      assignedRole: "ECO_DEVELOPER",
      eligibleForSorting: true,
      gateReason: "Cleared Step 1 (Security & Sign-In) for Member access.",
      nextStep: "Complete Step 2 (Community Rules & Swaps) to reach Builder (Level 3).",
    };
  }

  // Tier 1: Citizen (Baseline minimum activity cleared)
  return {
    uid: input.uid,
    sortingStatus: "SORTED",
    tierLevel: 1,
    tierLabel: "TIER_1_CITIZEN",
    assignedRole: "CADET_INITIATE",
    eligibleForSorting: true,
    gateReason: "Minimum baseline activity met; assigned foundational Tier 1 Citizen.",
    nextStep: "Complete Module 01 with TrustScore >= 60 to advance to Tier 2.",
  };
}