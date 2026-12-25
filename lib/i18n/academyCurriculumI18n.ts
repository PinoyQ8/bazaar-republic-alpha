// Location: lib/i18n/academyCurriculumI18n.ts
// Provides full Global 6 (EN / TL / AR / ES / ID / ZH) localized views of the
// Bazaar Republic Academy 4-step path, New & Non-Pioneer module, Pi Network 6-lesson
// curriculum, layman labels, and gate guidance while keeping canonical keys intact.

import {
  ACADEMY_PHASES,
  NEW_AND_NON_PIONEER_MODULE,
  PI_NETWORK_CURRICULUM,
  TOTAL_ACADEMY_PHASES,
  getLaymanChamberLabel,
  getLaymanGateGuidance,
  getLaymanRoleLabel,
  getLaymanSortingStatusLabel,
  getLaymanStepStatusLabel,
  type AcademyPhaseDefinition,
  type AcademyStepStatus,
  type NewAndNonPioneerModuleDefinition,
} from "@/lib/governance/academyCurriculum";
import type { LocaleCode } from "@/lib/i18n/translations";
import type {
  LocalizedAcademyCurriculumPack,
  LocalizedAcademyUiCopy,
  LocalizedPiCurriculumLesson,
} from "@/lib/i18n/curriculum/types";
import { ACADEMY_CURRICULUM_TL } from "@/lib/i18n/curriculum/tl";
import { ACADEMY_CURRICULUM_AR } from "@/lib/i18n/curriculum/ar";
import { ACADEMY_CURRICULUM_ES } from "@/lib/i18n/curriculum/es";
import { ACADEMY_CURRICULUM_ID } from "@/lib/i18n/curriculum/id";
import { ACADEMY_CURRICULUM_ZH } from "@/lib/i18n/curriculum/zh";

const EN_UI_COPY: LocalizedAcademyUiCopy = {
  unlocks: "Unlocks",
  readOnlyOverviewNote:
    "Read-only overview on Mainnet. Interactive module completions, Test-Pi swaps, and tier upgrades execute in the Academy Sandbox.",
  runHandsOnLab: "Run Hands-On Lab in Academy Sandbox",
  completedReviewStep: "Completed — Review Step",
  goToCurrentStep: "Go to Current Step",
  signInToStartStep: "Sign In to Start Step",
  savingProgress: "Saving Progress...",
  completeLevelUp: "Complete & Level Up",
  startStep: "Start Step",
  fullStepGuide: "Full Step Guide",
  practiceTool: "Practice Tool",
  allFourSteps: "All 4 Academy Steps",
  allStepsCleared: "All Steps Cleared",
  startHere: "Start Here",
  readFullKycLesson: "Read Full KYC & Mainnet Migration Lesson",
  piCurriculumEyebrow: "Pi Network Curriculum",
  piCurriculumHeading: "Core Ecosystem Pillars & Mainnet Readiness",
  piCurriculumSubheading:
    "Explore Mining, Security Circles, KYC & Mainnet Migration, Pi Node, Fireside, and DataLab.",
  lessonsLabel: "Lessons",
  priorityTrack: "Priority Track",
  balanceCompHeading: "Off-Chain Mining vs. Migrated Mainnet Wallet",
  kycPathwaysHeading: "Standard KYC vs. Fast Track KYC",
  bestFor: "Best for",
  kycStatusHeading: "Understanding Your KYC Status",
  nextStep: "Next step",
  mainnetChecklistHeading: "Mainnet Checklist Essentials",
  keyTakeaways: "Key Takeaways",
  simulatorsTitle: "Community Simulators Lab",
  simulatorsBadge: "Optional · Read-Only",
  simulatorsBody:
    "Stress-test tokenomics presets, Pi-Compute Basket shifts, and DAO proposal parameters locally without altering live balances. Not required for Academy phase completion.",
  openSimulators: "Open Community Simulators Lab",
  supportTitle: "Community Support & Open Guides",
  supportBadge: "Open Access",
  supportBody:
    "All learning guides stay free for every Pioneer. Completing steps saves your progress and upgrades your level automatically.",
  gettingStartedBadge: "Lvl 1 · Getting Started",
};

const NON_EN_PACKS: Record<
  Exclude<LocaleCode, "en">,
  LocalizedAcademyCurriculumPack
> = {
  tl: ACADEMY_CURRICULUM_TL,
  ar: ACADEMY_CURRICULUM_AR,
  es: ACADEMY_CURRICULUM_ES,
  id: ACADEMY_CURRICULUM_ID,
  zh: ACADEMY_CURRICULUM_ZH,
};

export interface ResolvedLocalizedAcademyCurriculum {
  phases: readonly AcademyPhaseDefinition[];
  newPioneerModule: NewAndNonPioneerModuleDefinition;
  curriculumLessons: readonly LocalizedPiCurriculumLesson[];
  ui: LocalizedAcademyUiCopy;
  getStepStatusLabel: (status: AcademyStepStatus) => string;
  getRoleLabel: (roleKey?: string | null) => string;
  getChamberLabel: (chamberKey?: string | null) => string;
  getSortingStatusLabel: (status?: string | null) => string;
  getGateGuidance: (params: {
    sortingStatus?: string | null;
    completedCount: number;
    trustScore?: number;
    stakedPi?: number;
    uptimeShield?: number;
    isAuthenticated?: boolean;
  }) => { headline: string; nextAction: string };
}

export function getLocalizedAcademyCurriculum(
  locale: LocaleCode
): ResolvedLocalizedAcademyCurriculum {
  if (locale === "en") {
    return {
      phases: ACADEMY_PHASES,
      newPioneerModule: NEW_AND_NON_PIONEER_MODULE,
      curriculumLessons: PI_NETWORK_CURRICULUM,
      ui: EN_UI_COPY,
      getStepStatusLabel: getLaymanStepStatusLabel,
      getRoleLabel: getLaymanRoleLabel,
      getChamberLabel: getLaymanChamberLabel,
      getSortingStatusLabel: getLaymanSortingStatusLabel,
      getGateGuidance: getLaymanGateGuidance,
    };
  }

  const pack = NON_EN_PACKS[locale];

  const phases: AcademyPhaseDefinition[] = ACADEMY_PHASES.map((base) => ({
    ...base,
    ...pack.phases[base.moduleKey],
  }));

  return {
    phases,
    newPioneerModule: pack.newPioneerModule,
    curriculumLessons: pack.curriculumLessons,
    ui: pack.ui,
    getStepStatusLabel: (status) => pack.stepStatuses[status],
    getRoleLabel: (roleKey) => {
      const key = String(roleKey || "").trim().toUpperCase();
      return pack.roles[key] ?? pack.fallbackRole;
    },
    getChamberLabel: (chamberKey) => {
      const key = String(chamberKey || "").trim().toUpperCase();
      return pack.chambers[key] ?? pack.fallbackChamber;
    },
    getSortingStatusLabel: (status) => {
      const key = String(status || "").trim().toUpperCase();
      return pack.sortingStatuses[key] ?? pack.fallbackSortingStatus;
    },
    getGateGuidance: (params) => {
      const status = String(params.sortingStatus || "UNSORTED").toUpperCase();
      const done = Math.max(0, Math.min(TOTAL_ACADEMY_PHASES, params.completedCount));

      if (status === "QUARANTINED") return pack.gateGuidance.quarantined;
      if (!params.isAuthenticated) return pack.gateGuidance.unauthenticated;
      if (done === 0) return pack.gateGuidance.step0;
      if (done === 1) return pack.gateGuidance.step1;
      if (done === 2) return pack.gateGuidance.step2;
      if (done === 3) return pack.gateGuidance.step3;

      const trust = Number(params.trustScore ?? 0);
      const stake = Number(params.stakedPi ?? 0);
      const uptime = Number(params.uptimeShield ?? 0);

      if (trust >= 85 && stake >= 50) {
        return uptime >= 90
          ? pack.gateGuidance.elderReadyUptimeOk
          : pack.gateGuidance.elderReadyNeedUptime;
      }
      return pack.gateGuidance.allDoneNeedMetrics;
    },
  };
}
