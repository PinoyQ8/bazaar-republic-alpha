// Location: app/academy/page.tsx
'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import {
  evaluatePioneerSortingHat,
  type SortingHatResult,
} from '@/lib/governance/sortingHat';
import { normalizeTierLevel } from '@/app/lib/governance/tierRbac';
import {
  getAcademyStepStatuses,
  getLaymanTierMeta,
  normalizeCompletedModuleList,
  TOTAL_ACADEMY_PHASES,
  type AcademyModuleKey,
  type PiCurriculumTopicId,
} from '@/lib/governance/academyCurriculum';
import { CANONICAL_TESTNET_PINET_ORIGIN } from '@/lib/pi/piClientEnv';
import { useIsMainnet } from '@/context/RealmContext';
import { useLanguage } from '@/context/LanguageContext';
import { getLocalizedAcademyCurriculum } from '@/lib/i18n/academyCurriculumI18n';
import {
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Lock,
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  GraduationCap,
  RefreshCw,
  Wrench,
  Sparkles,
  HeartHandshake,
  ShieldCheck,
  ShieldAlert,
  BookOpen,
  Compass,
  Smartphone,
  Users,
  Cpu,
  Flame,
  BarChart3,
  Wallet,
  CheckSquare,
  Clock,
  FlaskConical,
  Hand,
  ShoppingBag,
} from 'lucide-react';
import AdvancedProtectionDrawer from '@/components/academy/AdvancedProtectionDrawer';

interface AcademyRemoteProgress {
  tier?: string | null;
  tierLevel?: number;
  assignedChamber?: string | null;
  status?: string | null;
  isFrozen?: boolean;
  trustScore?: number;
  stakedPi?: number;
  uptimeShield?: number;
  mbzrBalance?: number;
  dormancyPiBalance?: number;
  completedModules: AcademyModuleKey[];
}

interface SortingEvaluationWithStats extends SortingHatResult {
  username?: string;
  trustScore?: number;
  completedModules?: number;
  completedModuleKeys?: AcademyModuleKey[];
  totalPhases?: number;
  stakedPi?: number;
  uptimeShield?: number;
  storedTier?: string;
  storedChamber?: string;
}

export default function AcademyPage() {
  const { pioneer, login, syncSessionFromServer, isHydrated, accessToken, isFounder } = useAuth();
  const [isUpgrading, setIsUpgrading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [selectedPhaseNum, setSelectedPhaseNum] = useState<1 | 2 | 3 | 4>(1);
  const [hasUserPickedStep, setHasUserPickedStep] = useState(false);
  const [selectedCurriculumId, setSelectedCurriculumId] =
    useState<PiCurriculumTopicId>('kyc-mainnet-migration');
  const [progressRemote, setProgressRemote] =
    useState<AcademyRemoteProgress | null>(null);
  const [sortingRemote, setSortingRemote] =
    useState<SortingEvaluationWithStats | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const isMainnet = useIsMainnet();
  const { locale, t } = useLanguage();
  const curriculum = useMemo(
    () => getLocalizedAcademyCurriculum(locale),
    [locale]
  );

  const academySandboxUrl = `${CANONICAL_TESTNET_PINET_ORIGIN}/academy`;

  const activeUid = useMemo(() => {
    if (!isHydrated || !pioneer?.isAuthenticated || !pioneer?.uid) return null;
    return String(pioneer.uid).trim();
  }, [isHydrated, pioneer?.isAuthenticated, pioneer?.uid]);

  const syncAcademyAndSorting = useCallback(async () => {
    if (!isHydrated) return;
    setIsLoading(true);
    setError(null);

    if (!activeUid) {
      setProgressRemote(null);
      setSortingRemote(null);
      setIsLoading(false);
      return;
    }

    try {
      const [progressRes, sortingRes] = await Promise.all([
        fetch(`/api/academy/progress?uid=${encodeURIComponent(activeUid)}`, {
          cache: 'no-store',
        }),
        fetch(`/api/sorting-hat?uid=${encodeURIComponent(activeUid)}`, {
          cache: 'no-store',
        }),
      ]);

      let canonicalCompleted: AcademyModuleKey[] = [];

      if (progressRes.ok) {
        const pData = await progressRes.json();
        canonicalCompleted = normalizeCompletedModuleList(
          pData?.canonicalPhases ?? pData?.completedModules
        );
        setProgressRemote({
          tier: pData?.tier ?? null,
          tierLevel: pData?.tierLevel,
          assignedChamber: pData?.assignedChamber ?? null,
          status: pData?.status ?? null,
          isFrozen: Boolean(pData?.isFrozen),
          trustScore:
            typeof pData?.trustScore === 'number' ? pData.trustScore : undefined,
          stakedPi:
            typeof pData?.stakedPi === 'number' ? pData.stakedPi : undefined,
          uptimeShield:
            typeof pData?.uptimeShield === 'number'
              ? pData.uptimeShield
              : undefined,
          mbzrBalance:
            typeof pData?.mbzrBalance === 'number'
              ? pData.mbzrBalance
              : undefined,
          dormancyPiBalance:
            typeof pData?.dormancyPiBalance === 'number'
              ? pData.dormancyPiBalance
              : undefined,
          completedModules: canonicalCompleted,
        });
      }

      if (sortingRes.ok) {
        const sData = await sortingRes.json();
        if (sData?.evaluation) {
          setSortingRemote(sData.evaluation as SortingEvaluationWithStats);
        }
      }
    } catch (err) {
      console.error('Failed to sync Academy & Sorting state:', err);
      setError('Could not load your latest Academy progress. Tap Refresh to try again.');
    } finally {
      setIsLoading(false);
    }
  }, [activeUid, isHydrated]);

  useEffect(() => {
    syncAcademyAndSorting();
  }, [syncAcademyAndSorting, pioneer?.status]);

  // Combine real backend completed module keys across /api/academy/progress and /api/sorting-hat
  const completedModules = useMemo<AcademyModuleKey[]>(() => {
    return normalizeCompletedModuleList([
      ...(progressRemote?.completedModules ?? []),
      ...(sortingRemote?.completedModuleKeys ?? []),
    ]);
  }, [progressRemote?.completedModules, sortingRemote?.completedModuleKeys]);

  const { statuses, currentPhaseNumber, completedCount, allCompleted } = useMemo(
    () => getAcademyStepStatuses(completedModules),
    [completedModules]
  );

  // Auto-focus the active step on load or after progress updates unless user tapped a specific step
  useEffect(() => {
    if (!hasUserPickedStep) {
      setSelectedPhaseNum(currentPhaseNumber);
    }
  }, [currentPhaseNumber, hasUserPickedStep]);

  const nodeStatusUpper = String(
    progressRemote?.status || pioneer?.status || ''
  ).toUpperCase();
  const isQuarantined =
    Boolean(progressRemote?.isFrozen) ||
    sortingRemote?.sortingStatus === 'QUARANTINED' ||
    nodeStatusUpper === 'FROZEN' ||
    nodeStatusUpper === 'SUSPENDED' ||
    nodeStatusUpper === 'QUARANTINED';

  const trustScore = Math.round(
    Number(
      sortingRemote?.trustScore ??
        progressRemote?.trustScore ??
        (activeUid ? pioneer?.trustScore ?? 0 : 0)
    )
  );
  const stakedPi = Number(
    sortingRemote?.stakedPi ?? progressRemote?.stakedPi ?? 0
  );
  const uptimeShield = Math.round(
    Number(sortingRemote?.uptimeShield ?? progressRemote?.uptimeShield ?? 0)
  );

  const sortingState: SortingHatResult = useMemo(() => {
    if (sortingRemote) return sortingRemote;
    return evaluatePioneerSortingHat({
      uid: activeUid || 'guest_observer',
      isAuthenticated: Boolean(activeUid),
      isFrozen: isQuarantined,
      completedModules: completedCount,
      trustScore,
      stakedPi,
      uptimeShield,
      hasActiveTelemetry: Boolean(activeUid) && completedCount > 0,
      isGenesisCohort: String(progressRemote?.tier || pioneer?.tier || '')
        .toUpperCase()
        .includes('GENESIS'),
    });
  }, [
    activeUid,
    completedCount,
    isQuarantined,
    pioneer?.tier,
    progressRemote?.tier,
    sortingRemote,
    stakedPi,
    trustScore,
    uptimeShield,
  ]);

  // Synchronized tier level: highest of persisted DB tier and Sorting Hat evaluation
  const effectiveTierLevel = useMemo(() => {
    if (!activeUid) return 1 as const;
    const storedLevel = normalizeTierLevel(
      progressRemote?.tier || sortingRemote?.storedTier || pioneer?.tier || 1
    );
    const evaluatedLevel =
      sortingState.tierLevel > 0 ? normalizeTierLevel(sortingState.tierLevel) : 1;
    return (Math.max(storedLevel, evaluatedLevel) as 1 | 2 | 3 | 4 | 5);
  }, [
    activeUid,
    pioneer?.tier,
    progressRemote?.tier,
    sortingRemote?.storedTier,
    sortingState.tierLevel,
  ]);

  const tierMeta = getLaymanTierMeta(effectiveTierLevel);
  const roleLabel = curriculum.getRoleLabel(sortingState.assignedRole);
  const chamberLabel = curriculum.getChamberLabel(
    progressRemote?.assignedChamber || sortingRemote?.storedChamber || pioneer?.role
  );
  const sortingBadgeLabel = activeUid
    ? curriculum.getSortingStatusLabel(sortingState.sortingStatus)
    : curriculum.getSortingStatusLabel('UNSORTED');

  const guidance = useMemo(
    () =>
      curriculum.getGateGuidance({
        sortingStatus: sortingState.sortingStatus,
        completedCount,
        trustScore,
        stakedPi,
        uptimeShield,
        isAuthenticated: Boolean(activeUid),
      }),
    [
      curriculum,
      activeUid,
      completedCount,
      sortingState.sortingStatus,
      stakedPi,
      trustScore,
      uptimeShield,
    ]
  );

  const activePhase = useMemo(
    () =>
      curriculum.phases.find((phase) => phase.phaseNumber === selectedPhaseNum) ??
      curriculum.phases[0],
    [curriculum.phases, selectedPhaseNum]
  );
  const activeStepStatus = statuses[activePhase.moduleKey];
  const progressPct = Math.round((completedCount / TOTAL_ACADEMY_PHASES) * 100);
  const activeCurriculumLesson = useMemo(
    () =>
      curriculum.curriculumLessons.find(
        (lesson) => lesson.id === selectedCurriculumId
      ) ?? curriculum.curriculumLessons[0],
    [curriculum.curriculumLessons, selectedCurriculumId]
  );

  const renderCurriculumIcon = (id: PiCurriculumTopicId) => {
    switch (id) {
      case 'mining':
        return <Smartphone className="w-3.5 h-3.5 shrink-0" />;
      case 'security-circles':
        return <Users className="w-3.5 h-3.5 shrink-0" />;
      case 'kyc-mainnet-migration':
        return <ShieldCheck className="w-3.5 h-3.5 shrink-0" />;
      case 'pi-node':
        return <Cpu className="w-3.5 h-3.5 shrink-0" />;
      case 'fireside':
        return <Flame className="w-3.5 h-3.5 shrink-0" />;
      case 'datalab':
        return <BarChart3 className="w-3.5 h-3.5 shrink-0" />;
    }
  };

  const handleStep1QuickUpgrade = async () => {
    if (isMainnet) {
      return;
    }
    if (!activeUid) {
      setError('Sign in with Pi first to save your progress.');
      return;
    }

    setIsUpgrading(true);
    setError(null);
    setStatusNotice(null);

    try {
      const res = await fetch('/api/academy/genesis-upgrade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid: activeUid, moduleId: 'MODULE_01' }),
      });

      const data = await res.json();
      if (!res.ok || data?.success === false) {
        throw new Error(data?.error || 'Could not save Step 1 completion.');
      }

      const nextStatus = data.status || pioneer?.status || 'ACTIVE';
      const nextTier = data.tier || pioneer?.tier || 'NOVICE';

      login({
        uid: activeUid,
        username: pioneer?.username,
        status: nextStatus,
        tier: nextTier,
      });

      await Promise.all([syncSessionFromServer(activeUid), syncAcademyAndSorting()]);
      setHasUserPickedStep(false);
      setSelectedPhaseNum(2);
      setStatusNotice(
        `Step 1 cleared! Your level is now ${getLaymanTierMeta(nextTier).badgeLabel}.`
      );
    } catch (err: any) {
      console.error('[MESH-ACADEMY] Upgrade Fault:', err);
      setError(err?.message || 'Could not complete Step 1 right now.');
    } finally {
      setIsUpgrading(false);
    }
  };

  const statusBadgeClass =
    sortingState.sortingStatus === 'QUARANTINED'
      ? 'border-rose-800/70 bg-rose-950/60 text-rose-300'
      : !activeUid || sortingState.sortingStatus === 'UNSORTED'
      ? 'border-amber-800/70 bg-amber-950/60 text-amber-300'
      : 'border-emerald-800/70 bg-emerald-950/60 text-emerald-300';

  const activeStepBadgeClass =
    activeStepStatus === 'COMPLETED'
      ? 'border-emerald-800/70 bg-emerald-950/60 text-emerald-300'
      : activeStepStatus === 'CURRENT'
      ? 'border-cyan-800/70 bg-cyan-950/60 text-cyan-300'
      : 'border-slate-800 bg-slate-950 text-slate-400';

  return (
    <div className="w-full min-w-0 text-slate-100 flex flex-col gap-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
      {/* Page Title Bar */}
      <header className="border-b border-slate-800 pb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/dashboard"
            aria-label="Back to Dashboard"
            title="Back to Dashboard"
            className="shrink-0 min-h-11 min-w-11 inline-flex items-center justify-center bg-slate-900 hover:border-slate-700 border border-slate-800 text-slate-300 hover:text-cyan-300 rounded-xl transition-colors duration-150"
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-semibold text-slate-50 flex items-center gap-1.5 truncate">
              <GraduationCap className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="truncate">
                {isMainnet ? t('academy.titleReadOnly') : t('academy.title')}
              </span>
            </h1>
            <p className="text-xs text-slate-400 truncate mt-0.5">
              {isMainnet ? t('academy.subtitleMainnet') : t('academy.subtitleTestnet')}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={syncAcademyAndSorting}
          disabled={isLoading}
          aria-label={t('academy.refresh')}
          title={t('academy.refresh')}
          className="shrink-0 whitespace-nowrap min-h-11 min-w-11 px-2.5 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 text-slate-200 hover:border-slate-700 disabled:opacity-50 transition-colors duration-150 cursor-pointer text-xs font-mono"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 shrink-0 ${
              isLoading ? 'animate-spin motion-reduce:animate-none' : ''
            }`}
          />
          <span className="hidden sm:inline">{t('academy.refresh')}</span>
        </button>
      </header>

      {/* Mainnet Read-Only Academy Status & Sandbox Handoff */}
      {isMainnet && (
        <section
          aria-label="Mainnet Read-Only Academy Overview"
          className="rounded-2xl border border-emerald-800/70 bg-slate-900 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-emerald-300 truncate">
                {t('academy.mainnetBannerTitle')}
              </h2>
            </div>
            {allCompleted || (Boolean(activeUid) && completedCount > 0) || Boolean(isFounder) ? (
              <span className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 rounded-md border border-emerald-700/80 bg-emerald-950/70 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>{allCompleted ? t('academy.gradVerified') : t('academy.trainedBadge')}</span>
              </span>
            ) : (
              <span className="shrink-0 whitespace-nowrap rounded-md border border-slate-700 bg-slate-950 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-slate-300">
                {t('academy.overviewBadge')}
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            {t('academy.mainnetBannerBody')}
          </p>
          <a
            href={academySandboxUrl}
            className="w-full min-h-11 px-4 py-2.5 rounded-xl border border-amber-700/70 bg-amber-950/40 hover:bg-amber-900/40 text-amber-200 font-mono text-xs font-semibold flex items-center justify-between gap-2 transition-colors duration-150"
          >
            <span className="truncate">{t('academy.openSandboxCta')}</span>
            <ExternalLink className="w-4 h-4 shrink-0 text-amber-300" />
          </a>
        </section>
      )}

      {/* 1. Top Status & Progress Header */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="block text-xs font-mono uppercase tracking-wider text-slate-400">
              {t('academy.currentLevel')}
            </span>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span
                className={`shrink-0 whitespace-nowrap rounded-md border px-2.5 py-0.5 text-xs font-mono font-semibold ${tierMeta.badgeClass}`}
              >
                {activeUid ? tierMeta.badgeLabel : curriculum.ui.gettingStartedBadge}
              </span>
              <span
                className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-mono font-semibold ${statusBadgeClass}`}
              >
                {sortingBadgeLabel}
              </span>
            </div>
            <p className="mt-1.5 text-xs sm:text-sm text-slate-300 truncate">
              {t('academy.roleLabel')}: <span className="text-slate-100 font-medium">{roleLabel}</span>
              <span className="text-slate-600"> · </span>
              <span className="text-cyan-300">{chamberLabel}</span>
            </p>
          </div>
        </div>

        {/* Key Pioneer Stats (tabular-nums) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <span className="block text-xs font-mono text-slate-400 truncate">
              {t('academy.stepsDone')}
            </span>
            <span className="mt-0.5 block text-base font-semibold text-slate-50 tabular-nums">
              {isLoading && activeUid ? '…' : `${completedCount} / ${TOTAL_ACADEMY_PHASES}`}
            </span>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <span className="block text-xs font-mono text-slate-400 truncate">
              {t('academy.trustScore')}
            </span>
            <span className="mt-0.5 block text-base font-semibold text-slate-50 tabular-nums">
              {trustScore}
            </span>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <span className="block text-xs font-mono text-slate-400 truncate">
              {t('academy.nodeUptime')}
            </span>
            <span className="mt-0.5 block text-base font-semibold text-slate-50 tabular-nums">
              {uptimeShield}%
            </span>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <span className="block text-xs font-mono text-slate-400 truncate">
              {t('academy.stakedPi')}
            </span>
            <span className="mt-0.5 block text-base font-semibold text-slate-50 tabular-nums">
              {stakedPi} π
            </span>
          </div>
        </div>

        {!isMainnet && activeUid && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 min-w-0 flex items-center justify-between gap-2">
              <span className="text-xs font-mono text-slate-400 truncate">
                {t('academy.mbzrBalance')}
              </span>
              <span className="text-sm font-mono font-semibold text-cyan-300 tabular-nums shrink-0 whitespace-nowrap">
                {Number(progressRemote?.mbzrBalance ?? 0).toLocaleString(undefined, {
                  maximumFractionDigits: 2,
                })}{' '}
                mBZR
              </span>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 min-w-0 flex items-center justify-between gap-2">
              <span className="text-xs font-mono text-slate-400 truncate">
                {t('academy.returnedTestPi')}
              </span>
              <span className="text-sm font-mono font-semibold text-amber-300 tabular-nums shrink-0 whitespace-nowrap">
                {Number(progressRemote?.dormancyPiBalance ?? 0).toLocaleString(undefined, {
                  maximumFractionDigits: 4,
                })}{' '}
                π
              </span>
            </div>
          </div>
        )}

        {/* Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
            <span className="font-medium text-slate-200 truncate tabular-nums">
              {completedCount} / {TOTAL_ACADEMY_PHASES} · {t('academy.stepsClearedOf')}
            </span>
            {activeUid ? (
              <span className="font-mono text-xs font-semibold text-emerald-300 tabular-nums shrink-0 whitespace-nowrap">
                {progressPct}%
              </span>
            ) : (
              <Link
                href="/scan"
                className="shrink-0 whitespace-nowrap min-h-10 inline-flex items-center text-xs font-semibold text-emerald-300 hover:text-emerald-200 underline"
              >
                {t('academy.signInToSave')}
              </Link>
            )}
          </div>
          <div
            role="progressbar"
            aria-label="Academy steps cleared"
            aria-valuenow={completedCount}
            aria-valuemin={0}
            aria-valuemax={TOTAL_ACADEMY_PHASES}
            className="h-2 w-full rounded-full bg-slate-950 border border-slate-800 overflow-hidden"
          >
            <div
              className="h-full bg-emerald-500 transition-all duration-200 motion-reduce:transition-none"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <p className="text-sm text-slate-400 leading-relaxed pt-0.5">
            {guidance.nextAction}
          </p>
        </div>
      </section>

      {/* Feedback Banners */}
      {statusNotice && (
        <div className="p-3 rounded-2xl border border-emerald-800/70 bg-emerald-950/40 text-sm text-emerald-200 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <span className="min-w-0 wrap-break-word">{statusNotice}</span>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-2xl border border-rose-800/70 bg-rose-950/40 text-sm text-rose-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span className="min-w-0 wrap-break-word">{error}</span>
        </div>
      )}

      {/* 2. 4-Phase Stepper + Active Step Card */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-slate-300 truncate">
            {t('academy.progressPath')}
          </h2>
          <span className="shrink-0 whitespace-nowrap font-mono text-xs text-slate-400 tabular-nums">
            {t('academy.stepOf')} {activePhase.phaseNumber} / {TOTAL_ACADEMY_PHASES}
          </span>
        </div>

        {/* 4-Phase Stepper Buttons */}
        <div className="grid grid-cols-4 gap-1.5" role="tablist" aria-label="Academy Steps">
          {curriculum.phases.map((phase) => {
            const stepStatus = statuses[phase.moduleKey];
            const isSelected = activePhase.phaseNumber === phase.phaseNumber;
            const isDone = stepStatus === 'COMPLETED';
            const isCurrent = stepStatus === 'CURRENT';

            return (
              <button
                key={phase.moduleKey}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => {
                  setHasUserPickedStep(true);
                  setSelectedPhaseNum(phase.phaseNumber);
                }}
                className={`min-h-12 min-w-0 rounded-xl border px-1.5 py-2 flex flex-col items-center justify-center gap-0.5 transition-colors duration-150 cursor-pointer ${
                  isSelected
                    ? 'border-emerald-600 bg-emerald-950/60 text-emerald-200 font-semibold'
                    : isDone
                    ? 'border-emerald-900/70 bg-slate-950 text-emerald-300 hover:border-emerald-700'
                    : isCurrent
                    ? 'border-cyan-800/70 bg-slate-950 text-cyan-200 hover:border-cyan-600'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
                }`}
              >
                <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums shrink-0 whitespace-nowrap">
                  {isDone ? (
                    <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                  ) : stepStatus === 'LOCKED' ? (
                    <Lock className="w-3 h-3 text-slate-500 shrink-0" />
                  ) : (
                    <Sparkles className="w-3 h-3 text-cyan-300 shrink-0" />
                  )}
                  <span>S{phase.phaseNumber}</span>
                </span>
                <span className="text-xs truncate max-w-full">
                  {isDone ? t('academy.stepDone') : isCurrent ? t('academy.stepNext') : t('academy.stepLocked')}
                </span>
              </button>
            );
          })}
        </div>

        {/* Highlighted Active Step Card */}
        <article className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-mono font-semibold text-emerald-300 uppercase tracking-wider tabular-nums">
                {activePhase.shortStepLabel} / {TOTAL_ACADEMY_PHASES}
              </div>
              <h3 className="mt-0.5 text-base font-semibold text-slate-50 leading-snug">
                {activePhase.title}
              </h3>
              <p className="mt-0.5 text-sm text-slate-400">
                {activePhase.subtitle}
              </p>
            </div>
            <span
              className={`shrink-0 whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-mono font-semibold ${activeStepBadgeClass}`}
            >
              {curriculum.getStepStatusLabel(activeStepStatus)}
            </span>
          </div>

          {/* What to do */}
          <p className="text-sm text-slate-300 leading-relaxed">
            {activePhase.taskSummary}
          </p>

          {/* What this unlocks */}
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-mono text-xs uppercase tracking-wider text-slate-400">
                {curriculum.ui.unlocks}
              </span>
              <span className="shrink-0 whitespace-nowrap font-mono text-xs font-semibold text-cyan-300 tabular-nums">
                Lvl {activePhase.unlocksTierLevel} · {activePhase.unlocksTierLabel}
              </span>
            </div>
            <p className="text-sm text-slate-300 leading-snug">
              {activePhase.unlocksBenefit}
            </p>
          </div>

          {/* Locked Requirement Notice */}
          {activeStepStatus === 'LOCKED' && (
            <div className="rounded-xl border border-amber-800/60 bg-amber-950/30 p-3 flex items-start gap-2 text-sm text-amber-200">
              <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span className="min-w-0 leading-snug">
                {activePhase.lockRequirement}
              </span>
            </div>
          )}

          {/* Primary CTA (Interactive on Testnet Academy; Read-Only Sandbox Link on Mainnet) */}
          {isMainnet ? (
            <div className="space-y-2 pt-0.5">
              <div className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2.5 text-xs text-slate-300 leading-relaxed">
                {curriculum.ui.readOnlyOverviewNote}
              </div>
              <a
                href={academySandboxUrl}
                className="w-full min-h-11 px-4 py-2.5 rounded-xl border border-amber-700/70 bg-amber-950/35 hover:bg-amber-900/40 text-amber-200 font-semibold text-xs font-mono flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap"
              >
                <span className="truncate">{curriculum.ui.runHandsOnLab}</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </a>
            </div>
          ) : (
            <div className="space-y-2 pt-0.5">
              {activeStepStatus === 'COMPLETED' ? (
                <Link
                  href={activePhase.primaryRoute}
                  className="w-full min-h-11 px-4 py-2.5 rounded-xl border border-emerald-700/70 bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-200 font-semibold text-sm flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>{curriculum.ui.completedReviewStep}</span>
                </Link>
              ) : activeStepStatus === 'LOCKED' ? (
                <button
                  type="button"
                  onClick={() => {
                    setHasUserPickedStep(false);
                    setSelectedPhaseNum(currentPhaseNumber);
                  }}
                  className="w-full min-h-11 px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-900 hover:border-slate-600 text-slate-200 font-semibold text-sm flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap cursor-pointer"
                >
                  <span>{curriculum.ui.goToCurrentStep} ({t('academy.stepOf')} {currentPhaseNumber})</span>
                  <ArrowRight className="w-4 h-4 shrink-0 rtl:rotate-180" />
                </button>
              ) : !activeUid ? (
                <Link
                  href="/scan"
                  className="w-full min-h-11 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap"
                >
                  <span>{curriculum.ui.signInToStartStep}</span>
                  <ArrowRight className="w-4 h-4 shrink-0 rtl:rotate-180" />
                </Link>
              ) : activePhase.phaseNumber === 1 && !isQuarantined ? (
                <button
                  type="button"
                  onClick={handleStep1QuickUpgrade}
                  disabled={isUpgrading}
                  className="w-full min-h-11 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap cursor-pointer"
                >
                  {isUpgrading ? (
                    <>
                      <Loader2 className="w-4 h-4 shrink-0 animate-spin motion-reduce:animate-none" />
                      <span>{curriculum.ui.savingProgress}</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>{curriculum.ui.completeLevelUp}</span>
                    </>
                  )}
                </button>
              ) : (
                <Link
                  href={activePhase.primaryRoute}
                  className="w-full min-h-11 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap"
                >
                  <span>{curriculum.ui.startStep}</span>
                  <ArrowRight className="w-4 h-4 shrink-0 rtl:rotate-180" />
                </Link>
              )}

              {/* Compact Practice Tool Link (only where helpful) */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {activePhase.phaseNumber === 1 && activeStepStatus === 'CURRENT' && activeUid ? (
                  <Link
                    href={activePhase.primaryRoute}
                    className="min-h-11 flex-1 px-3 py-2 rounded-xl border border-slate-800 bg-slate-900 hover:border-slate-700 text-slate-200 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors duration-150 shrink-0 whitespace-nowrap"
                  >
                    <span>{curriculum.ui.fullStepGuide}</span>
                  </Link>
                ) : null}

                <Link
                  href={activePhase.practiceRoute}
                  className="min-h-11 flex-1 px-3 py-2 rounded-xl border border-slate-800 bg-slate-900 hover:border-slate-700 text-cyan-300 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors duration-150 shrink-0 whitespace-nowrap"
                >
                  <Wrench className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
                  <span>{curriculum.ui.practiceTool} · {activePhase.practiceLabel}</span>
                </Link>
              </div>
            </div>
          )}
        </article>
      </section>

      {/* 3. All 4 Steps Quick List */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-slate-400">
            {curriculum.ui.allFourSteps}
          </h2>
          {allCompleted && (
            <span className="shrink-0 whitespace-nowrap rounded-md border border-emerald-800/70 bg-emerald-950/60 px-2 py-0.5 text-xs font-mono font-semibold text-emerald-300">
              {curriculum.ui.allStepsCleared}
            </span>
          )}
        </div>

        <div className="space-y-2">
          {curriculum.phases.map((phase) => {
            const stepStatus = statuses[phase.moduleKey];
            const isSelected = activePhase.phaseNumber === phase.phaseNumber;
            const isDone = stepStatus === 'COMPLETED';
            const isCurrent = stepStatus === 'CURRENT';

            const badgeClass = isDone
              ? 'border-emerald-800/70 bg-emerald-950/60 text-emerald-300'
              : isCurrent
              ? 'border-cyan-800/70 bg-cyan-950/60 text-cyan-300'
              : 'border-slate-800 bg-slate-950 text-slate-400';

            return (
              <button
                key={phase.moduleKey}
                type="button"
                onClick={() => {
                  setHasUserPickedStep(true);
                  setSelectedPhaseNum(phase.phaseNumber);
                }}
                className={`w-full min-h-14 rounded-2xl border p-3 text-start flex items-center justify-between gap-2.5 transition-colors duration-150 cursor-pointer ${
                  isSelected
                    ? 'border-emerald-700/70 bg-slate-900'
                    : 'border-slate-800 bg-slate-900/70 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 text-xs font-mono font-semibold tabular-nums ${
                      isDone
                        ? 'border-emerald-800/70 bg-emerald-950/60 text-emerald-300'
                        : isCurrent
                        ? 'border-cyan-800/70 bg-cyan-950/60 text-cyan-300'
                        : 'border-slate-800 bg-slate-950 text-slate-400'
                    }`}
                  >
                    {isDone ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    ) : stepStatus === 'LOCKED' ? (
                      <Lock className="w-3.5 h-3.5 text-slate-500" />
                    ) : (
                      phase.phaseNumber
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-100 truncate">
                      {phase.shortStepLabel}: {phase.title}
                    </div>
                    <div className="text-xs text-slate-400 truncate">
                      {curriculum.ui.unlocks}: {phase.unlocksTierLabel}
                    </div>
                  </div>
                </div>

                <span
                  className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-1 text-xs font-mono font-semibold ${badgeClass}`}
                >
                  {curriculum.getStepStatusLabel(stepStatus)}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4. New & Non-Pioneer Module */}
      <section
        aria-label="New and Non-Pioneer Module"
        className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3.5"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold uppercase tracking-wider text-cyan-300">
              <Compass className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
              <span>{curriculum.newPioneerModule.badge}</span>
            </span>
            <h2 className="mt-1 text-sm sm:text-base font-semibold text-slate-50 leading-snug">
              {curriculum.newPioneerModule.title}
            </h2>
            <p className="mt-0.5 text-sm text-slate-400 leading-relaxed">
              {curriculum.newPioneerModule.intro}
            </p>
          </div>
          <span className="shrink-0 whitespace-nowrap rounded-md border border-cyan-800/70 bg-cyan-950/60 px-2 py-0.5 text-xs font-mono font-semibold text-cyan-300">
            {curriculum.ui.startHere}
          </span>
        </div>

        {/* Newcomer Onboarding Steps */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {curriculum.newPioneerModule.onboardingSteps.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1 min-w-0"
            >
              <span className="inline-block text-xs font-mono font-semibold uppercase tracking-wider text-emerald-300">
                {item.tag}
              </span>
              <h3 className="text-sm font-semibold text-slate-100 leading-snug">
                {item.title}
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                {item.summary}
              </p>
            </div>
          ))}
        </div>

        {/* KYC & Mainnet Migration Quick Summary inside New & Non-Pioneer Module */}
        <div className="rounded-xl border border-emerald-800/60 bg-emerald-950/25 p-3.5 space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-emerald-200 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{curriculum.newPioneerModule.kycMigrationSummary.title}</span>
              </h3>
              <p className="mt-1 text-sm text-slate-300 leading-relaxed">
                {curriculum.newPioneerModule.kycMigrationSummary.summary}
              </p>
            </div>
          </div>

          <ul className="space-y-1.5 text-xs text-slate-200 leading-relaxed">
            {curriculum.newPioneerModule.kycMigrationSummary.highlights.map(
              (highlight) => (
                <li key={highlight} className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span className="min-w-0 wrap-break-word">{highlight}</span>
                </li>
              )
            )}
          </ul>

          <div className="rounded-lg border border-rose-800/70 bg-rose-950/40 px-3 py-2 flex items-start gap-2 text-xs text-rose-200">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span className="min-w-0 leading-snug font-medium">
              {curriculum.newPioneerModule.kycMigrationSummary.antiScamNote}
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              setSelectedCurriculumId('kyc-mainnet-migration');
              const target = document.getElementById('pi-network-curriculum');
              target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            className="w-full min-h-11 px-3 py-2 rounded-xl border border-emerald-700/70 bg-slate-950 hover:bg-emerald-950/60 text-emerald-200 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 text-center transition-colors duration-150 cursor-pointer"
          >
            <span>{curriculum.ui.readFullKycLesson}</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0 rtl:rotate-180" />
          </button>
        </div>
      </section>

      {/* 5. Pi Network Curriculum (Mining, Security Circles, KYC & Mainnet Migration, Pi Node, Fireside, DataLab) */}
      <section
        id="pi-network-curriculum"
        aria-label="Pi Network Curriculum"
        className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-4 scroll-mt-4"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold uppercase tracking-wider text-emerald-300">
              <BookOpen className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
              <span>{curriculum.ui.piCurriculumEyebrow}</span>
            </span>
            <h2 className="mt-1 text-sm sm:text-base font-semibold text-slate-50 leading-snug">
              {curriculum.ui.piCurriculumHeading}
            </h2>
            <p className="mt-0.5 text-sm text-slate-400 leading-relaxed">
              {curriculum.ui.piCurriculumSubheading}
            </p>
          </div>
          <span className="shrink-0 whitespace-nowrap rounded-md border border-slate-800 bg-slate-950 px-2 py-0.5 text-xs font-mono font-semibold text-slate-300 tabular-nums">
            {curriculum.curriculumLessons.length} {curriculum.ui.lessonsLabel}
          </span>
        </div>

        {/* 6-Topic Selector Tabs */}
        <div
          className="grid grid-cols-2 sm:grid-cols-3 gap-1.5"
          role="tablist"
          aria-label="Pi Network Curriculum Topics"
        >
          {curriculum.curriculumLessons.map((lesson) => {
            const isSelected = lesson.id === activeCurriculumLesson.id;
            const isKyc = lesson.id === 'kyc-mainnet-migration';

            return (
              <button
                key={lesson.id}
                id={`curriculum-tab-${lesson.id}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls={`curriculum-panel-${lesson.id}`}
                onClick={() => setSelectedCurriculumId(lesson.id)}
                className={`min-h-11 min-w-0 rounded-xl border px-2.5 py-2 flex items-center justify-center gap-1.5 text-xs transition-colors duration-150 cursor-pointer ${
                  isSelected
                    ? 'border-emerald-500 bg-emerald-950/70 text-emerald-200 font-semibold'
                    : isKyc
                    ? 'border-cyan-800/80 bg-slate-950 text-cyan-200 hover:border-cyan-600 font-medium'
                    : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700'
                }`}
              >
                {renderCurriculumIcon(lesson.id)}
                <span className="truncate">{lesson.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Active Curriculum Lesson Panel */}
        <article
          id={`curriculum-panel-${activeCurriculumLesson.id}`}
          role="tabpanel"
          aria-labelledby={`curriculum-tab-${activeCurriculumLesson.id}`}
          className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="text-xs font-mono font-semibold uppercase tracking-wider text-emerald-300">
                {activeCurriculumLesson.badge}
              </span>
              <h3 className="mt-0.5 text-base font-semibold text-slate-50 leading-snug">
                {activeCurriculumLesson.title}
              </h3>
              <p className="mt-0.5 text-sm text-slate-400">
                {activeCurriculumLesson.subtitle}
              </p>
            </div>
            {activeCurriculumLesson.featured && (
              <span className="shrink-0 whitespace-nowrap rounded-md border border-emerald-800/70 bg-emerald-950/60 px-2 py-0.5 text-xs font-mono font-semibold text-emerald-300">
                {curriculum.ui.priorityTrack}
              </span>
            )}
          </div>

          <p className="text-sm text-slate-300 leading-relaxed">
            {activeCurriculumLesson.summary}
          </p>

          {/* Off-Chain Mobile Mining Balance vs. Migrated Mainnet Wallet Balance */}
          {activeCurriculumLesson.balanceComparison && (
            <div className="space-y-2">
              <h4 className="text-xs font-mono font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <Wallet className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>{curriculum.ui.balanceCompHeading}</span>
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-amber-800/50 bg-amber-950/20 p-3 space-y-1.5">
                  <div className="text-sm font-semibold text-amber-200">
                    {activeCurriculumLesson.balanceComparison.offChainTitle}
                  </div>
                  <ul className="space-y-1 text-xs text-slate-300 leading-relaxed list-disc ps-4">
                    {activeCurriculumLesson.balanceComparison.offChainPoints.map(
                      (point) => (
                        <li key={point}>{point}</li>
                      )
                    )}
                  </ul>
                </div>
                <div className="rounded-xl border border-emerald-800/50 bg-emerald-950/20 p-3 space-y-1.5">
                  <div className="text-sm font-semibold text-emerald-200">
                    {activeCurriculumLesson.balanceComparison.mainnetTitle}
                  </div>
                  <ul className="space-y-1 text-xs text-slate-300 leading-relaxed list-disc ps-4">
                    {activeCurriculumLesson.balanceComparison.mainnetPoints.map(
                      (point) => (
                        <li key={point}>{point}</li>
                      )
                    )}
                  </ul>
                </div>
              </div>
            </div>
          )}

          {/* Standard KYC vs. Fast Track KYC */}
          {activeCurriculumLesson.kycPathways && (
            <div className="space-y-2">
              <h4 className="text-xs font-mono font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>{curriculum.ui.kycPathwaysHeading}</span>
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {activeCurriculumLesson.kycPathways.map((pathway) => (
                  <div
                    key={pathway.name}
                    className="rounded-xl border border-slate-800 bg-slate-900 p-3 space-y-1.5 min-w-0"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-100">
                        {pathway.name}
                      </span>
                      <span className="shrink-0 whitespace-nowrap rounded border border-cyan-800/70 bg-cyan-950/50 px-1.5 py-0.5 text-xs font-mono text-cyan-300">
                        {pathway.appLocation}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {pathway.summary}
                    </p>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      <span className="font-semibold text-slate-200">{curriculum.ui.bestFor}:</span>{' '}
                      {pathway.bestFor}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* KYC Statuses */}
          {activeCurriculumLesson.kycStatuses && (
            <div className="space-y-2">
              <h4 className="text-xs font-mono font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>{curriculum.ui.kycStatusHeading}</span>
              </h4>
              <div className="space-y-2">
                {activeCurriculumLesson.kycStatuses.map((item) => {
                  const statusToneClass =
                    item.tone === 'emerald'
                      ? 'border-emerald-800/70 bg-emerald-950/60 text-emerald-300'
                      : item.tone === 'cyan'
                      ? 'border-cyan-800/70 bg-cyan-950/60 text-cyan-300'
                      : 'border-amber-800/70 bg-amber-950/60 text-amber-300';

                  return (
                    <div
                      key={item.status}
                      className="rounded-xl border border-slate-800 bg-slate-900 p-3 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`shrink-0 whitespace-nowrap inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-mono font-semibold ${statusToneClass}`}
                        >
                          {item.status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        {item.meaning}
                      </p>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        <span className="font-semibold text-slate-200">{curriculum.ui.nextStep}:</span>{' '}
                        {item.nextStep}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Mainnet Checklist Essentials */}
          {activeCurriculumLesson.mainnetChecklist && (
            <div className="space-y-2">
              <h4 className="text-xs font-mono font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <CheckSquare className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>{curriculum.ui.mainnetChecklistHeading}</span>
              </h4>
              <ol className="space-y-1.5">
                {activeCurriculumLesson.mainnetChecklist.map((step, index) => (
                  <li
                    key={step}
                    className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 flex items-start gap-2.5 text-xs text-slate-200 leading-relaxed"
                  >
                    <span className="w-6 h-6 rounded-md border border-emerald-800/70 bg-emerald-950/60 text-emerald-300 font-mono text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                      {index + 1}
                    </span>
                    <span className="min-w-0 wrap-break-word">{step}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {/* Standard Lesson Subsections (for Mining, Security Circles, Pi Node, Fireside, DataLab) */}
          {activeCurriculumLesson.sections &&
            activeCurriculumLesson.sections.map((section) => (
              <div
                key={section.heading}
                className="rounded-xl border border-slate-800 bg-slate-900 p-3 space-y-1.5"
              >
                <h4 className="text-xs font-mono font-semibold uppercase tracking-wider text-cyan-300">
                  {section.heading}
                </h4>
                <ul className="space-y-1 text-xs text-slate-300 leading-relaxed list-disc ps-4">
                  {section.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}

          {/* Key Takeaways */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-1.5">
            <h4 className="text-xs font-mono font-semibold uppercase tracking-wider text-slate-400">
              {curriculum.ui.keyTakeaways}
            </h4>
            <ul className="space-y-1 text-xs text-slate-200 leading-relaxed">
              {activeCurriculumLesson.keyTakeaways.map((takeaway) => (
                <li key={takeaway} className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span className="min-w-0 wrap-break-word">{takeaway}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Strict Anti-Scam Warning */}
          {activeCurriculumLesson.antiScamWarning && (
            <div
              role="alert"
              className="rounded-xl border border-rose-700/80 bg-rose-950/45 p-3.5 space-y-2"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-rose-200">
                <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{activeCurriculumLesson.antiScamWarning.title}</span>
              </div>
              <ul className="space-y-1.5 text-xs text-rose-100 leading-relaxed list-disc ps-4">
                {activeCurriculumLesson.antiScamWarning.points.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            </div>
          )}
        </article>
      </section>

      {/* 6. Advanced Account Protection (Testnet Academy only; hidden on read-only Mainnet) */}
      {!isMainnet && (
        <AdvancedProtectionDrawer
          uid={activeUid}
          accessToken={accessToken || pioneer?.accessToken || null}
          walletAddress={pioneer?.publicKey || null}
          tierLevel={effectiveTierLevel}
          isFounder={Boolean(isFounder)}
          onResetComplete={syncAcademyAndSorting}
        />
      )}

      {/* Secondary Link: Optional Community Simulators Lab (Never Required for 4-Step Completion) */}
      <section
        aria-label="Community Simulators Lab"
        className="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold flex items-center gap-1.5 text-cyan-300 min-w-0 truncate">
            <FlaskConical className="w-4 h-4 shrink-0 text-cyan-400" />
            <span className="truncate">{curriculum.ui.simulatorsTitle}</span>
          </span>
          <span className="shrink-0 whitespace-nowrap rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-xs text-slate-400">
            {curriculum.ui.simulatorsBadge}
          </span>
        </div>
        <p className="text-xs text-slate-400 leading-relaxed">
          {curriculum.ui.simulatorsBody}
        </p>
        <Link
          href="/academy/simulators"
          className="w-full min-h-11 px-3 py-2 rounded-xl border border-cyan-800/70 bg-slate-950 hover:border-cyan-600 text-cyan-300 text-xs font-semibold inline-flex items-center justify-between gap-2 transition-colors duration-150"
        >
          <span className="truncate">{curriculum.ui.openSimulators}</span>
          <ArrowRight className="w-4 h-4 shrink-0 rtl:rotate-180" />
        </Link>
        <Link
          href="/academy/marketplace"
          className="w-full min-h-11 px-3 py-2 rounded-xl border border-emerald-800/70 bg-slate-950 hover:border-emerald-600 text-emerald-300 text-xs font-semibold inline-flex items-center justify-between gap-2 transition-colors duration-150"
        >
          <span className="inline-flex items-center gap-1.5 truncate">
            <ShoppingBag className="w-4 h-4 shrink-0 text-emerald-400" />
            <span className="truncate">
              {locale === 'ar'
                ? 'مختبر السوق الافتراضي (100 Test-Pi)'
                : locale === 'tl'
                ? 'Virtual Marketplace Lab (100 Test-Pi)'
                : locale === 'es'
                ? 'Laboratorio de Mercado Virtual (100 Test-Pi)'
                : locale === 'id'
                ? 'Lab Marketplace Virtual (100 Test-Pi)'
                : locale === 'zh'
                ? '虚拟市场实验室 (100 测试币)'
                : 'Virtual Marketplace Lab (100 Test-Pi)'}
            </span>
          </span>
          <ArrowRight className="w-4 h-4 shrink-0 rtl:rotate-180" />
        </Link>
        <Link
          href="/academy/ecosystem-utility"
          className="w-full min-h-11 px-3 py-2 rounded-xl border border-amber-800/70 bg-slate-950 hover:border-amber-600 text-amber-300 text-xs font-semibold inline-flex items-center justify-between gap-2 transition-colors duration-150"
        >
          <span className="inline-flex items-center gap-1.5 truncate">
            <Sparkles className="w-4 h-4 shrink-0 text-amber-400" />
            <span className="truncate">
              {locale === 'ar'
                ? 'مركز منفعة نظام Pi واستبقاء الرواد'
                : locale === 'tl'
                ? 'Pi Ecosystem Utility & Retention Hub'
                : locale === 'es'
                ? 'Centro de Utilidad y Retención Pi'
                : locale === 'id'
                ? 'Pusat Utilitas & Retensi Ekosistem Pi'
                : locale === 'zh'
                ? 'Pi 生态实用性与先锋留存中心'
                : 'Pi Ecosystem Utility & Pioneer Retention Hub'}
            </span>
          </span>
          <ArrowRight className="w-4 h-4 shrink-0 rtl:rotate-180" />
        </Link>
        <Link
          href="/academy/resource-services"
          className="w-full min-h-11 px-3 py-2 rounded-xl border border-violet-800/70 bg-slate-950 hover:border-violet-600 text-violet-300 text-xs font-semibold inline-flex items-center justify-between gap-2 transition-colors duration-150"
        >
          <span className="inline-flex items-center gap-1.5 truncate">
            <Wrench className="w-4 h-4 shrink-0 text-violet-400" />
            <span className="truncate">
              {locale === 'ar'
                ? 'مركز خدمات موارد Pi (العقد + التجار + وقت الرواد)'
                : locale === 'tl'
                ? 'Pi Resource Services (Nodes + Merchants + Oras)'
                : locale === 'es'
                ? 'Servicios de Recursos Pi (Nodos + Comercios + Tiempo)'
                : locale === 'id'
                ? 'Layanan Sumber Daya Pi (Node + Merchant + Waktu)'
                : locale === 'zh'
                ? 'Pi 三元资源服务中心（节点 + 商家 + 先锋时间）'
                : 'Pi Resource-Powered Services (Nodes + Merchants + Time)'}
            </span>
          </span>
          <ArrowRight className="w-4 h-4 shrink-0 rtl:rotate-180" />
        </Link>
        <Link
          href="/academy/palm-handshake"
          className="w-full min-h-11 px-3 py-2 rounded-xl border border-teal-800/70 bg-slate-950 hover:border-teal-500 text-teal-300 text-xs font-semibold inline-flex items-center justify-between gap-2 transition-colors duration-150"
        >
          <span className="inline-flex items-center gap-1.5 truncate">
            <Hand className="w-4 h-4 shrink-0 text-teal-400" />
            <span className="truncate">
              {locale === 'ar'
                ? 'مختبر مصافحة بصمة الكف اللاتلامسية (المراحل 1–3 · NIR + PiVerify)'
                : locale === 'tl'
                ? 'Contactless Palm-Handshake Lab (Phases 1–3 · NIR + PiVerify)'
                : locale === 'es'
                ? 'Laboratorio Palm-Handshake Sin Contacto (Fases 1–3 · NIR + PiVerify)'
                : locale === 'id'
                ? 'Lab Palm-Handshake Nirsentuh (Fase 1–3 · NIR + PiVerify)'
                : locale === 'zh'
                ? '无接触掌纹握手实验室（第 1–3 阶段 · 近红外静脉 + PiVerify）'
                : 'Contactless Palm-Handshake Lab (Phases 1–3 · NIR + PiVerify)'}
            </span>
          </span>
          <ArrowRight className="w-4 h-4 shrink-0 rtl:rotate-180" />
        </Link>
      </section>

      {/* 5. Community Support Note */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold flex items-center gap-1.5 text-emerald-300 min-w-0 truncate">
            <HeartHandshake className="w-4 h-4 shrink-0 text-emerald-400" />
            <span className="truncate">{curriculum.ui.supportTitle}</span>
          </span>
          <span className="shrink-0 whitespace-nowrap font-mono text-xs text-slate-400">
            {curriculum.ui.supportBadge}
          </span>
        </div>
        <p className="text-sm text-slate-400 leading-relaxed">
          {curriculum.ui.supportBody}
        </p>
      </section>
    </div>
  );
}
