// Location: /app/utils/mesh-adjudicator.ts
// @deprecated Legacy adjudicator helper. Use `@/lib/governance/meshAdjudicator`
// as the canonical source of truth for dual-mode cooldowns and adjudication.
import { createHash } from 'crypto';
import { requireEnvSecret } from '@/lib/auth/env-secrets';
import {
  MAINNET_COOLDOWN_MS,
  TESTNET_ACADEMY_COOLDOWN_MS,
  evaluateProposalCooldown,
  adjudicateProposalTriState,
  getGovernanceWindowDurations,
} from '@/lib/governance/meshAdjudicator';

export {
  MAINNET_COOLDOWN_MS,
  TESTNET_ACADEMY_COOLDOWN_MS,
  evaluateProposalCooldown,
  adjudicateProposalTriState,
  getGovernanceWindowDurations,
};

const ADJUDICATOR_SALT_ENV_KEYS = [
  'ADJUDICATOR_SALT',
  'SYNC_WORKER_SECRET',
  'PASSPORT_COOKIE_SECRET',
  'PI_MAINNET_API_KEY',
  'PI_TESTNET_API_KEY',
  'PI_API_KEY',
] as const;

/**
 * @deprecated Derived from `MAINNET_COOLDOWN_MS` in `@/lib/governance/meshAdjudicator`.
 */
export const TIER_COOLDOWNS = {
  Founder: MAINNET_COOLDOWN_MS.BAZAAR_FOUNDER,   // 0 (no cooldown)
  Genesis: MAINNET_COOLDOWN_MS.GENESIS,          // Tier 5: 3 days
  Guardian: MAINNET_COOLDOWN_MS.MESH_GUARDIAN,   // Tier 4: 7 days
  Core: MAINNET_COOLDOWN_MS.ACADEMY_CORE,        // Tier 3: 14 days
  Merchant: MAINNET_COOLDOWN_MS.NOVICE,          // Tier 2: 21 days
  Citizen: MAINNET_COOLDOWN_MS.CITIZEN,          // Tier 1: 28 days
};

const TS_THRESHOLDS = {
  Founder: 0,
  Genesis: 90,
  Guardian: 80,
  Core: 75,
  Merchant: 75,
  Citizen: 50,
};

// --- INTERFACES ---
export type TierLevel = keyof typeof TIER_COOLDOWNS;

export interface ProposerContext {
  nodeId: string;
  tier: TierLevel;
  lastProposalTimestamp: number | null; // Unix timestamp
  currentTS: number;
}

export interface ProposalDraft {
  draftId: string;
  title: string;
  rawText: string;
}

export interface AdjudicatorResult {
  status: 'PASSED' | 'REJECTED';
  clearanceHash?: string;
  violationLog?: string;
}

// --- ARCHITECTURAL LOGIC ---
export class SecurityAdjudicator {
  
  /**
   * Main Pipeline: Processes the draft through all security gates.
   */
  public static verifyProposal(draft: ProposalDraft, context: ProposerContext): AdjudicatorResult {
    // GATE 1: Cooldown Frequency Check
    if (!this.checkCooldown(context)) {
      return this.reject('COOLDOWN_VIOLATION: Node has not cleared the required frequency matrix delay.');
    }

    // GATE 2: TrustScore (TS) Validation
    if (context.currentTS < TS_THRESHOLDS[context.tier]) {
      return this.reject(`TS_VIOLATION: Node TS (${context.currentTS}) is below the required ${TS_THRESHOLDS[context.tier]} threshold for ${context.tier} tier.`);
    }

    // GATE 3: Constitutional Integrity Scan
    if (!this.scanConstitution(draft.rawText)) {
      // NOTE: A failure here triggers the P_slash penalty in the main ledger logic
      return this.reject('CONSTITUTIONAL_VIOLATION: Draft conflicts with Republic Vision, Mission, or Core Architecture.');
    }

    // ALL GATES CLEARED: Generate 26.1.0 execution clearance hash
    const hash = this.generateClearanceHash(draft);
    return {
      status: 'PASSED',
      clearanceHash: hash,
    };
  }

  /**
   * GATE 1 LOGIC: Verifies elapsed time against tier limits.
   */
  private static checkCooldown(context: ProposerContext): boolean {
    if (context.tier === 'Founder') return true; 
    if (!context.lastProposalTimestamp) return true; // First time proposer

    const timeSinceLastProposal = Date.now() - context.lastProposalTimestamp;
    const requiredCooldown = TIER_COOLDOWNS[context.tier];

    return timeSinceLastProposal >= requiredCooldown;
  }

  /**
   * GATE 3 LOGIC: Scans for constitutional invariants (Keyword/AI filter logic)
   */
  private static scanConstitution(rawText: string): boolean {
    const uppercaseText = rawText.toUpperCase();
    
    // Array of forbidden operational invariants (e.g., centralization attempts)
    const FORBIDDEN_INVARIANTS = [
      'BYPASS V26.1.0', 
      'REMOVE UPTIME SHIELD', 
      'CENTRALIZED AUTHORITY', 
      'SUSPEND CONSTITUTION'
    ];

    for (const invariant of FORBIDDEN_INVARIANTS) {
      if (uppercaseText.includes(invariant)) {
        return false; 
      }
    }
    
    // In a fully deployed state, this connects to a deeper NLP or LLM Constitution auditor.
    return true; 
  }

  /**
   * HELPER: Cryptographically stamps approved drafts for the MESH ledger.
   */
  private static generateClearanceHash(draft: ProposalDraft): string {
    const salt = requireEnvSecret(ADJUDICATOR_SALT_ENV_KEYS, 'app/utils/mesh-adjudicator');
    const payload = `${draft.draftId}:${draft.title}:${Date.now()}:${salt}`;
    return createHash('sha256').update(payload).digest('hex');
  }

  /**
   * HELPER: Standardizes rejection logging.
   */
  private static reject(reason: string): AdjudicatorResult {
    return {
      status: 'REJECTED',
      violationLog: reason,
    };
  }
}