// Location: lib/governance/academyQuizBank.ts
import type { AcademyModuleKey } from "@/lib/governance/academyCurriculum";

export interface AcademyQuizOption {
  id: string;
  text: string;
}

export interface AcademyQuizQuestion {
  id: string;
  phase: 1 | 2 | 3 | 4;
  moduleKey: AcademyModuleKey;
  category: string;
  text: string;
  options: AcademyQuizOption[];
  correctOptionId: string;
}

export const ACADEMY_QUIZ_BANK: readonly AcademyQuizQuestion[] = [
  // ======================== PHASE 1: SECURITY & SIGN-IN ========================
  {
    id: "p1_q1",
    phase: 1,
    moduleKey: "MODULE_01",
    category: "Passphrase Safety",
    text: "When will Bazaar Republic staff or an app screen ask you to enter your 24-word Pi wallet passphrase?",
    options: [
      { id: "a", text: "Never — your 24-word passphrase stays strictly private with you." },
      { id: "b", text: "During Step 1 to verify your account level." },
      { id: "c", text: "Whenever you open a marketplace dispute." },
      { id: "d", text: "Once every 90 days to reset the inactivity timer." },
    ],
    correctOptionId: "a",
  },
  {
    id: "p1_q2",
    phase: 1,
    moduleKey: "MODULE_01",
    category: "Account Protection",
    text: "Where is the safest place to back up your Pi wallet recovery passphrase?",
    options: [
      { id: "a", text: "Offline on paper or metal in a secure physical location you control." },
      { id: "b", text: "In a pinned chat message inside Elders Help Chat." },
      { id: "c", text: "In a public browser extension note." },
      { id: "d", text: "Shared with a trusted marketplace seller." },
    ],
    correctOptionId: "a",
  },
  {
    id: "p1_q3",
    phase: 1,
    moduleKey: "MODULE_01",
    category: "Identity Verification",
    text: "How should you sign in to Bazaar Republic to keep your account non-custodial?",
    options: [
      { id: "a", text: "Through official Pi Browser sign-in or a device biometric passkey." },
      { id: "b", text: "By pasting your secret key into a form." },
      { id: "c", text: "By sending 10 Pi to an unverified moderator." },
      { id: "d", text: "By sharing your login cookie with another Pioneer." },
    ],
    correctOptionId: "a",
  },
  {
    id: "p1_q4",
    phase: 1,
    moduleKey: "MODULE_01",
    category: "Anti-Phishing",
    text: "Someone messages you claiming to be a Founding Elder and asks for your seed phrase to 'unfreeze' your account. What should you do?",
    options: [
      { id: "a", text: "Refuse immediately — no Elder or Founder ever asks for a seed phrase." },
      { id: "b", text: "Send the first 12 words only." },
      { id: "c", text: "Paste the phrase into the recovery form they link." },
      { id: "d", text: "Reply with your wallet secret key instead." },
    ],
    correctOptionId: "a",
  },
  {
    id: "p1_q5",
    phase: 1,
    moduleKey: "MODULE_01",
    category: "Member Access",
    text: "What does completing Step 1 (Security & Sign-In) unlock for a Pioneer?",
    options: [
      { id: "a", text: "Member (Level 2) access to list marketplace items and use protected escrow." },
      { id: "b", text: "Unrestricted ability to edit community rules without a vote." },
      { id: "c", text: "Instant access to another user's vaulted Pi." },
      { id: "d", text: "Exemption from 48-hour escrow holds." },
    ],
    correctOptionId: "a",
  },
  {
    id: "p1_q6",
    phase: 1,
    moduleKey: "MODULE_01",
    category: "Account Pauses",
    text: "What happens to write actions like escrow or voting if an account is paused or frozen for a safety check?",
    options: [
      { id: "a", text: "Write actions are blocked until the safety check is cleared." },
      { id: "b", text: "The account can still vote with double weight." },
      { id: "c", text: "Escrow locks release automatically to the seller." },
      { id: "d", text: "Nothing changes; freezes are cosmetic." },
    ],
    correctOptionId: "a",
  },

  // ======================== PHASE 2: RULES & SWAPS ========================
  {
    id: "p2_q1",
    phase: 2,
    moduleKey: "MODULE_02",
    category: "Token Parity",
    text: "What is the fixed conversion rate between Test-Pi / Pi and mBZR inside Bazaar Republic?",
    options: [
      { id: "a", text: "1 Pi = 1,000 mBZR." },
      { id: "b", text: "1 Pi = 100 mBZR." },
      { id: "c", text: "1 Pi = 10,000 mBZR." },
      { id: "d", text: "It floats randomly every hour." },
    ],
    correctOptionId: "a",
  },
  {
    id: "p2_q2",
    phase: 2,
    moduleKey: "MODULE_02",
    category: "Community Voting",
    text: "How is voting weight distributed across the 5 community chambers?",
    options: [
      { id: "a", text: "Equally capped at 20% per chamber, requiring 4 of 5 chambers (80%) for global ratification." },
      { id: "b", text: "100% controlled by the largest stakers." },
      { id: "c", text: "50% Founder, 50% Merchants only." },
      { id: "d", text: "First-come-first-served with no quorum." },
    ],
    correctOptionId: "a",
  },
  {
    id: "p2_q3",
    phase: 2,
    moduleKey: "MODULE_02",
    category: "Two-Stage Voting",
    text: "How does a new DAO proposal move from Stage 1 to Stage 2?",
    options: [
      { id: "a", text: "Its origin chamber must pass it with >= 80% support and quorum before the other 4 chambers vote." },
      { id: "b", text: "Any single vote immediately executes it." },
      { id: "c", text: "It skips the origin chamber completely." },
      { id: "d", text: "Only Founding Elders can vote in Stage 1." },
    ],
    correctOptionId: "a",
  },
  {
    id: "p2_q4",
    phase: 2,
    moduleKey: "MODULE_02",
    category: "Swap Practice",
    text: "Why does Step 2 include a 1 Test-Pi → 1,000 mBZR → 1 Test-Pi round-trip swap?",
    options: [
      { id: "a", text: "To verify balanced ledger minting and redemption without overdrawing balances." },
      { id: "b", text: "To permanently burn your Test-Pi." },
      { id: "c", text: "To charge a 50% entry fee." },
      { id: "d", text: "To disable your wallet." },
    ],
    correctOptionId: "a",
  },
  {
    id: "p2_q5",
    phase: 2,
    moduleKey: "MODULE_02",
    category: "Builder Access",
    text: "What does clearing Step 2 unlock for your account?",
    options: [
      { id: "a", text: "Builder (Level 3) access for Pi staking pools and community proposals." },
      { id: "b", text: "Admin deletion of other users' listings." },
      { id: "c", text: "Bypassing escrow disputes." },
      { id: "d", text: "Downgrading from Founding Elder." },
    ],
    correctOptionId: "a",
  },

  // ======================== PHASE 3: ESCROW & DISPUTES ========================
  {
    id: "p3_q1",
    phase: 3,
    moduleKey: "MODULE_03",
    category: "Escrow Protection",
    text: "How long is the standard buyer-protection timelock hold on a Marketplace escrow vault?",
    options: [
      { id: "a", text: "48 hours." },
      { id: "b", text: "5 minutes." },
      { id: "c", text: "1 year." },
      { id: "d", text: "There is no timelock." },
    ],
    correctOptionId: "a",
  },
  {
    id: "p3_q2",
    phase: 3,
    moduleKey: "MODULE_03",
    category: "Dispute Arbitration",
    text: "If a buyer and seller disagree on delivery, who reviews and settles the dispute?",
    options: [
      { id: "a", text: "5 randomly drawn non-conflicted Founding Elders (3-of-5 majority)." },
      { id: "b", text: "The seller alone." },
      { id: "c", text: "A random unregistered visitor." },
      { id: "d", text: "Nobody; the funds are lost forever." },
    ],
    correctOptionId: "a",
  },
  {
    id: "p3_q3",
    phase: 3,
    moduleKey: "MODULE_03",
    category: "Bond Economics",
    text: "How is the losing party's dispute bond split after a 5-Elder ruling?",
    options: [
      { id: "a", text: "75% compensates the winning party and 25% rewards the unbiased majority Elders." },
      { id: "b", text: "100% goes to the losing party." },
      { id: "c", text: "100% is burned immediately." },
      { id: "d", text: "50% goes to the Founder personally." },
    ],
    correctOptionId: "a",
  },
  {
    id: "p3_q4",
    phase: 3,
    moduleKey: "MODULE_03",
    category: "Conflict of Interest",
    text: "Can the buyer, the seller, or the Founder sit on the 5-Elder dispute panel for an escrow trade?",
    options: [
      { id: "a", text: "No — conflicted parties and the Founder are segregated from 5-Elder dispute panels." },
      { id: "b", text: "Yes, the seller gets two votes." },
      { id: "c", text: "Yes, the buyer picks their own friends." },
      { id: "d", text: "Only if they pay extra mBZR." },
    ],
    correctOptionId: "a",
  },
  {
    id: "p3_q5",
    phase: 3,
    moduleKey: "MODULE_03",
    category: "Timelock Refunds",
    text: "When can an expired unfulfilled escrow lock be refunded to the buyer?",
    options: [
      { id: "a", text: "After the timelock window expires while the escrow is still locked and non-disputed." },
      { id: "b", text: "After funds have already been released to the merchant." },
      { id: "c", text: "While the account is frozen by protocol sanction." },
      { id: "d", text: "Before any escrow lock is created." },
    ],
    correctOptionId: "a",
  },

  // ======================== PHASE 4: NODE & REWARDS ========================
  {
    id: "p4_q1",
    phase: 4,
    moduleKey: "MODULE_04",
    category: "Node Uptime",
    text: "What minimum Uptime Shield is required to keep voting rights active (and what is the healthy target)?",
    options: [
      { id: "a", text: "85% minimum floor to vote, with 90%+ target (92% for full voting bonus)." },
      { id: "b", text: "10% minimum floor." },
      { id: "c", text: "100% forever with zero tolerance." },
      { id: "d", text: "Uptime does not affect voting." },
    ],
    correctOptionId: "a",
  },
  {
    id: "p4_q2",
    phase: 4,
    moduleKey: "MODULE_04",
    category: "Reward Split",
    text: "How are protocol fee inflows split each epoch?",
    options: [
      { id: "a", text: "70% to active stakers & node operators, and 30% to community POL reserves." },
      { id: "b", text: "10% to stakers and 90% to a single wallet." },
      { id: "c", text: "50% burned and 50% locked forever." },
      { id: "d", text: "Fees are never distributed." },
    ],
    correctOptionId: "a",
  },
  {
    id: "p4_q3",
    phase: 4,
    moduleKey: "MODULE_04",
    category: "Founding Elder",
    text: "Besides finishing all 4 Academy steps, what standing qualifies a Pioneer for Founding Elder (Level 5)?",
    options: [
      { id: "a", text: "85+ Trust Score and 50+ Pi staked (or verified Genesis cohort standing)." },
      { id: "b", text: "Zero Trust Score and zero stake." },
      { id: "c", text: "Pasting a seed phrase into chat." },
      { id: "d", text: "Creating 100 duplicate accounts." },
    ],
    correctOptionId: "a",
  },
  {
    id: "p4_q4",
    phase: 4,
    moduleKey: "MODULE_04",
    category: "Non-Downgrading",
    text: "If a Founding Elder reviews an earlier Academy step, what happens to their tier?",
    options: [
      { id: "a", text: "Higher tiers are preserved — Academy progression is strictly non-downgrading." },
      { id: "b", text: "Their tier resets back to Level 1." },
      { id: "c", text: "Their staked Pi is slashed." },
      { id: "d", text: "Their chamber is deleted." },
    ],
    correctOptionId: "a",
  },
  {
    id: "p4_q5",
    phase: 4,
    moduleKey: "MODULE_04",
    category: "Continuity",
    text: "What optional advanced safeguards are available once you understand core security?",
    options: [
      { id: "a", text: "Device biometric passkeys, heir allocation registry, and inactivity succession timers." },
      { id: "b", text: "Sharing your passphrase with a public forum." },
      { id: "c", text: "Disabling all escrow checks." },
      { id: "d", text: "Running unverified scripts on your wallet." },
    ],
    correctOptionId: "a",
  },
] as const;

export function getQuizQuestionsForPhase(phase: number): AcademyQuizQuestion[] {
  const normalized = phase >= 1 && phase <= 4 ? phase : 1;
  return ACADEMY_QUIZ_BANK.filter((q) => q.phase === normalized);
}

export function getQuizQuestionById(id: string): AcademyQuizQuestion | undefined {
  return ACADEMY_QUIZ_BANK.find((q) => q.id === id);
}
