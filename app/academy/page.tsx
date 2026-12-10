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
  ACADEMY_PHASES,
  getAcademyStepStatuses,
  getLaymanChamberLabel,
  getLaymanGateGuidance,
  getLaymanRoleLabel,
  getLaymanSortingStatusLabel,
  getLaymanStepStatusLabel,
  getLaymanTierMeta,
  normalizeCompletedModuleList,
  TOTAL_ACADEMY_PHASES,
  type AcademyModuleKey,
} from '@/lib/governance/academyCurriculum';
import {
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Lock,
  ArrowLeft,
  ArrowRight,
  GraduationCap,
  RefreshCw,
  Wrench,
  Sparkles,
  HeartHandshake,
  ShieldCheck,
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
  const [progressRemote, setProgressRemote] =
    useState<AcademyRemoteProgress | null>(null);
  const [sortingRemote, setSortingRemote] =
    useState<SortingEvaluationWithStats | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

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
  const roleLabel = getLaymanRoleLabel(sortingState.assignedRole);
  const chamberLabel = getLaymanChamberLabel(
    progressRemote?.assignedChamber || sortingRemote?.storedChamber || pioneer?.role
  );
  const sortingBadgeLabel = activeUid
    ? getLaymanSortingStatusLabel(sortingState.sortingStatus)
    : 'Guest Mode';

  const guidance = useMemo(
    () =>
      getLaymanGateGuidance({
        sortingStatus: sortingState.sortingStatus,
        completedCount,
        trustScore,
        stakedPi,
        uptimeShield,
        isAuthenticated: Boolean(activeUid),
      }),
    [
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
      ACADEMY_PHASES.find((phase) => phase.phaseNumber === selectedPhaseNum) ??
      ACADEMY_PHASES[0],
    [selectedPhaseNum]
  );
  const activeStepStatus = statuses[activePhase.moduleKey];
  const progressPct = Math.round((completedCount / TOTAL_ACADEMY_PHASES) * 100);

  const handleStep1QuickUpgrade = async () => {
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
            className="shrink-0 min-h-[44px] min-w-[44px] inline-flex items-center justify-center bg-slate-900 hover:border-slate-700 border border-slate-800 text-slate-300 hover:text-cyan-300 rounded-xl transition-colors duration-150"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-semibold text-slate-50 flex items-center gap-1.5 truncate">
              <GraduationCap className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="truncate">Pioneer Academy</span>
            </h1>
            <p className="text-[11px] text-slate-400 truncate mt-0.5">
              4 steps to unlock member, builder &amp; steward tools
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={syncAcademyAndSorting}
          disabled={isLoading}
          aria-label="Refresh Academy Progress"
          title="Refresh Academy Progress"
          className="shrink-0 whitespace-nowrap min-h-[44px] min-w-[44px] px-2.5 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 text-slate-200 hover:border-slate-700 disabled:opacity-50 transition-colors duration-150 cursor-pointer text-xs font-mono"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 shrink-0 ${
              isLoading ? 'animate-spin motion-reduce:animate-none' : ''
            }`}
          />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </header>

      {/* 1. Top Status & Progress Header */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="block text-[11px] font-mono uppercase tracking-wider text-slate-400">
              Your Current Level
            </span>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span
                className={`shrink-0 whitespace-nowrap rounded-md border px-2.5 py-0.5 text-xs font-mono font-semibold ${tierMeta.badgeClass}`}
              >
                {activeUid ? tierMeta.badgeLabel : 'Lvl 1 · Getting Started'}
              </span>
              <span
                className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-mono font-semibold ${statusBadgeClass}`}
              >
                {sortingBadgeLabel}
              </span>
            </div>
            <p className="mt-1.5 text-xs text-slate-300 truncate">
              Role: <span className="text-slate-100 font-medium">{roleLabel}</span>
              <span className="text-slate-600"> · </span>
              <span className="text-cyan-300">{chamberLabel}</span>
            </p>
          </div>
        </div>

        {/* Key Pioneer Stats (tabular-nums) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <span className="block text-[10px] font-mono text-slate-400 truncate">
              STEPS DONE
            </span>
            <span className="mt-0.5 block text-base font-semibold text-slate-50 tabular-nums">
              {isLoading && activeUid ? '…' : `${completedCount} / ${TOTAL_ACADEMY_PHASES}`}
            </span>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <span className="block text-[10px] font-mono text-slate-400 truncate">
              TRUST SCORE
            </span>
            <span className="mt-0.5 block text-base font-semibold text-slate-50 tabular-nums">
              {trustScore}
            </span>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <span className="block text-[10px] font-mono text-slate-400 truncate">
              NODE UPTIME
            </span>
            <span className="mt-0.5 block text-base font-semibold text-slate-50 tabular-nums">
              {uptimeShield}%
            </span>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <span className="block text-[10px] font-mono text-slate-400 truncate">
              STAKED PI
            </span>
            <span className="mt-0.5 block text-base font-semibold text-slate-50 tabular-nums">
              {stakedPi} π
            </span>
          </div>
        </div>

        {activeUid && (
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 min-w-0 flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono text-slate-400 truncate">
                mBZR BALANCE
              </span>
              <span className="text-xs font-mono font-semibold text-cyan-300 tabular-nums shrink-0 whitespace-nowrap">
                {Number(progressRemote?.mbzrBalance ?? 0).toLocaleString(undefined, {
                  maximumFractionDigits: 2,
                })}{' '}
                mBZR
              </span>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 min-w-0 flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono text-slate-400 truncate">
                RETURNED TEST-PI
              </span>
              <span className="text-xs font-mono font-semibold text-amber-300 tabular-nums shrink-0 whitespace-nowrap">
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
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-200 truncate">
              {completedCount} of {TOTAL_ACADEMY_PHASES} Steps Cleared
            </span>
            {activeUid ? (
              <span className="font-mono text-[11px] font-semibold text-emerald-300 tabular-nums shrink-0 whitespace-nowrap">
                {progressPct}%
              </span>
            ) : (
              <Link
                href="/scan"
                className="shrink-0 whitespace-nowrap text-xs font-semibold text-emerald-300 hover:text-emerald-200 underline"
              >
                Sign In to Save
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
          <p className="text-xs text-slate-400 leading-relaxed pt-0.5">
            {guidance.nextAction}
          </p>
        </div>
      </section>

      {/* Feedback Banners */}
      {statusNotice && (
        <div className="p-3 rounded-2xl border border-emerald-800/70 bg-emerald-950/40 text-xs text-emerald-200 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <span className="min-w-0 break-words">{statusNotice}</span>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-2xl border border-rose-800/70 bg-rose-950/40 text-xs text-rose-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}

      {/* 2. 4-Phase Stepper + Active Step Card */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-slate-300 truncate">
            4-Step Progress Path
          </h2>
          <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-slate-400 tabular-nums">
            Step {activePhase.phaseNumber} of {TOTAL_ACADEMY_PHASES}
          </span>
        </div>

        {/* 4-Phase Stepper Buttons */}
        <div className="grid grid-cols-4 gap-1.5" role="tablist" aria-label="Academy Steps">
          {ACADEMY_PHASES.map((phase) => {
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
                className={`min-h-[48px] min-w-0 rounded-xl border px-1.5 py-2 flex flex-col items-center justify-center gap-0.5 transition-colors duration-150 cursor-pointer ${
                  isSelected
                    ? 'border-emerald-600 bg-emerald-950/60 text-emerald-200 font-semibold'
                    : isDone
                    ? 'border-emerald-900/70 bg-slate-950 text-emerald-300 hover:border-emerald-700'
                    : isCurrent
                    ? 'border-cyan-800/70 bg-slate-950 text-cyan-200 hover:border-cyan-600'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
                }`}
              >
                <span className="inline-flex items-center gap-1 text-[11px] font-mono shrink-0 whitespace-nowrap">
                  {isDone ? (
                    <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                  ) : stepStatus === 'LOCKED' ? (
                    <Lock className="w-3 h-3 text-slate-500 shrink-0" />
                  ) : (
                    <Sparkles className="w-3 h-3 text-cyan-300 shrink-0" />
                  )}
                  <span>S{phase.phaseNumber}</span>
                </span>
                <span className="text-[10px] truncate max-w-full">
                  {isDone ? 'Done' : isCurrent ? 'Next' : 'Locked'}
                </span>
              </button>
            );
          })}
        </div>

        {/* Highlighted Active Step Card */}
        <article className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-mono font-semibold text-emerald-300 uppercase tracking-wider">
                {activePhase.shortStepLabel} of {TOTAL_ACADEMY_PHASES}
              </div>
              <h3 className="mt-0.5 text-base font-semibold text-slate-50 leading-snug">
                {activePhase.title}
              </h3>
              <p className="mt-0.5 text-xs text-slate-400">
                {activePhase.subtitle}
              </p>
            </div>
            <span
              className={`shrink-0 whitespace-nowrap rounded-md border px-2.5 py-1 text-[11px] font-mono font-semibold ${activeStepBadgeClass}`}
            >
              {getLaymanStepStatusLabel(activeStepStatus)}
            </span>
          </div>

          {/* What to do */}
          <p className="text-xs text-slate-300 leading-relaxed">
            {activePhase.taskSummary}
          </p>

          {/* What this unlocks */}
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
                Unlocks
              </span>
              <span className="shrink-0 whitespace-nowrap font-mono text-[11px] font-semibold text-cyan-300">
                Lvl {activePhase.unlocksTierLevel} · {activePhase.unlocksTierLabel}
              </span>
            </div>
            <p className="text-xs text-slate-300 leading-snug">
              {activePhase.unlocksBenefit}
            </p>
          </div>

          {/* Locked Requirement Notice */}
          {activeStepStatus === 'LOCKED' && (
            <div className="rounded-xl border border-amber-800/60 bg-amber-950/30 p-3 flex items-start gap-2 text-xs text-amber-200">
              <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span className="min-w-0 leading-snug">
                {activePhase.lockRequirement}
              </span>
            </div>
          )}

          {/* Primary CTA (single clear primary action) + Optional Compact Practice Tool */}
          <div className="space-y-2 pt-0.5">
            {activeStepStatus === 'COMPLETED' ? (
              <Link
                href={activePhase.primaryRoute}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-emerald-700/70 bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-200 font-semibold text-xs flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Completed — Review Step</span>
              </Link>
            ) : activeStepStatus === 'LOCKED' ? (
              <button
                type="button"
                onClick={() => {
                  setHasUserPickedStep(false);
                  setSelectedPhaseNum(currentPhaseNumber);
                }}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-900 hover:border-slate-600 text-slate-200 font-semibold text-xs flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap cursor-pointer"
              >
                <span>Go to Current Step (Step {currentPhaseNumber})</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            ) : !activeUid ? (
              <Link
                href="/scan"
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap"
              >
                <span>Sign In to Start Step</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </Link>
            ) : activePhase.phaseNumber === 1 && !isQuarantined ? (
              <button
                type="button"
                onClick={handleStep1QuickUpgrade}
                disabled={isUpgrading}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap cursor-pointer"
              >
                {isUpgrading ? (
                  <>
                    <Loader2 className="w-4 h-4 shrink-0 animate-spin motion-reduce:animate-none" />
                    <span>Saving Progress...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>Complete &amp; Level Up</span>
                  </>
                )}
              </button>
            ) : (
              <Link
                href={activePhase.primaryRoute}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap"
              >
                <span>Start Step</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </Link>
            )}

            {/* Compact Practice Tool Link (only where helpful) */}
            <div className="flex items-center justify-between gap-2 pt-1">
              {activePhase.phaseNumber === 1 && activeStepStatus === 'CURRENT' && activeUid ? (
                <Link
                  href={activePhase.primaryRoute}
                  className="min-h-[44px] flex-1 px-3 py-2 rounded-xl border border-slate-800 bg-slate-900 hover:border-slate-700 text-slate-200 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors duration-150 shrink-0 whitespace-nowrap"
                >
                  <span>Full Step Guide</span>
                </Link>
              ) : null}

              <Link
                href={activePhase.practiceRoute}
                className="min-h-[44px] flex-1 px-3 py-2 rounded-xl border border-slate-800 bg-slate-900 hover:border-slate-700 text-cyan-300 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors duration-150 shrink-0 whitespace-nowrap"
              >
                <Wrench className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
                <span>Practice Tool · {activePhase.practiceLabel}</span>
              </Link>
            </div>
          </div>
        </article>
      </section>

      {/* 3. All 4 Steps Quick List */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-slate-400">
            All 4 Academy Steps
          </h2>
          {allCompleted && (
            <span className="shrink-0 whitespace-nowrap rounded-md border border-emerald-800/70 bg-emerald-950/60 px-2 py-0.5 text-[10px] font-mono font-semibold text-emerald-300">
              All Steps Cleared
            </span>
          )}
        </div>

        <div className="space-y-2">
          {ACADEMY_PHASES.map((phase) => {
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
                className={`w-full min-h-[56px] rounded-2xl border p-3 text-left flex items-center justify-between gap-2.5 transition-colors duration-150 cursor-pointer ${
                  isSelected
                    ? 'border-emerald-700/70 bg-slate-900'
                    : 'border-slate-800 bg-slate-900/70 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 text-xs font-mono font-semibold ${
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
                    <div className="text-xs sm:text-sm font-semibold text-slate-100 truncate">
                      {phase.shortStepLabel}: {phase.title}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      Unlocks {phase.unlocksTierLabel}
                    </div>
                  </div>
                </div>

                <span
                  className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-1 text-[10px] font-mono font-semibold ${badgeClass}`}
                >
                  {getLaymanStepStatusLabel(stepStatus)}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4. Advanced Account Protection (Collapsed / Hidden by Default) */}
      <AdvancedProtectionDrawer
        uid={activeUid}
        accessToken={accessToken || pioneer?.accessToken || null}
        walletAddress={pioneer?.publicKey || null}
        tierLevel={effectiveTierLevel}
        isFounder={Boolean(isFounder)}
        onResetComplete={syncAcademyAndSorting}
      />

      {/* 5. Community Support Note */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold flex items-center gap-1.5 text-emerald-300 min-w-0 truncate">
            <HeartHandshake className="w-4 h-4 shrink-0 text-emerald-400" />
            <span className="truncate">Community Support &amp; Open Guides</span>
          </span>
          <span className="shrink-0 whitespace-nowrap font-mono text-[10px] text-slate-400">
            Open Access
          </span>
        </div>
        <p className="text-xs text-slate-400 leading-relaxed">
          All learning guides stay free for every Pioneer. Completing steps saves your progress and upgrades your level automatically.
        </p>
      </section>
    </div>
  );
}
