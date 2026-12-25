// Location: lib/i18n/curriculum/types.ts
import type {
  AcademyModuleKey,
  AcademyStepStatus,
  KycPathwayComparison,
  NewAndNonPioneerModuleDefinition,
  PiCurriculumSubSection,
  PiCurriculumTopicId,
} from "@/lib/governance/academyCurriculum";

export interface LocalizedKycStatusDefinition {
  status: string;
  tone: "amber" | "cyan" | "emerald";
  meaning: string;
  nextStep: string;
}

export interface LocalizedPiCurriculumLesson {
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
  kycStatuses?: readonly LocalizedKycStatusDefinition[];
  mainnetChecklist?: readonly string[];
  sections?: readonly PiCurriculumSubSection[];
  antiScamWarning?: {
    title: string;
    points: readonly string[];
  };
}

export interface LocalizedPhaseCopy {
  code: string;
  shortStepLabel: string;
  title: string;
  subtitle: string;
  taskSummary: string;
  unlocksTierLabel: string;
  unlocksBenefit: string;
  lockRequirement: string;
  practiceLabel: string;
}

export interface LocalizedAcademyUiCopy {
  unlocks: string;
  readOnlyOverviewNote: string;
  runHandsOnLab: string;
  completedReviewStep: string;
  goToCurrentStep: string;
  signInToStartStep: string;
  savingProgress: string;
  completeLevelUp: string;
  startStep: string;
  fullStepGuide: string;
  practiceTool: string;
  allFourSteps: string;
  allStepsCleared: string;
  startHere: string;
  readFullKycLesson: string;
  piCurriculumEyebrow: string;
  piCurriculumHeading: string;
  piCurriculumSubheading: string;
  lessonsLabel: string;
  priorityTrack: string;
  balanceCompHeading: string;
  kycPathwaysHeading: string;
  bestFor: string;
  kycStatusHeading: string;
  nextStep: string;
  mainnetChecklistHeading: string;
  keyTakeaways: string;
  simulatorsTitle: string;
  simulatorsBadge: string;
  simulatorsBody: string;
  openSimulators: string;
  supportTitle: string;
  supportBadge: string;
  supportBody: string;
  gettingStartedBadge: string;
}

export interface LocalizedGateGuidancePack {
  quarantined: { headline: string; nextAction: string };
  unauthenticated: { headline: string; nextAction: string };
  step0: { headline: string; nextAction: string };
  step1: { headline: string; nextAction: string };
  step2: { headline: string; nextAction: string };
  step3: { headline: string; nextAction: string };
  elderReadyUptimeOk: { headline: string; nextAction: string };
  elderReadyNeedUptime: { headline: string; nextAction: string };
  allDoneNeedMetrics: { headline: string; nextAction: string };
}

export interface LocalizedAcademyCurriculumPack {
  phases: Record<AcademyModuleKey, LocalizedPhaseCopy>;
  stepStatuses: Record<AcademyStepStatus, string>;
  roles: Record<string, string>;
  chambers: Record<string, string>;
  sortingStatuses: Record<string, string>;
  fallbackRole: string;
  fallbackChamber: string;
  fallbackSortingStatus: string;
  gateGuidance: LocalizedGateGuidancePack;
  newPioneerModule: NewAndNonPioneerModuleDefinition;
  curriculumLessons: readonly LocalizedPiCurriculumLesson[];
  ui: LocalizedAcademyUiCopy;
}
