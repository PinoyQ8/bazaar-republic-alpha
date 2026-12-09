// Location: app/academy/page.tsx
'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import {
  evaluatePioneerSortingHat,
  type SortingHatResult,
} from '@/lib/governance/sortingHat';
import {
  Loader2,
  AlertTriangle,
  ShieldCheck,
  Lock,
  Unlock,
  ArrowLeft,
  ChevronRight,
  Sparkles,
  Zap,
  GraduationCap,
  ArrowRight,
  Award,
  HeartHandshake,
  RefreshCw,
} from 'lucide-react';

interface AcademyPhase {
  phaseNumber: number;
  code: string;
  title: string;
  subtitle: string;
  summary: string;
  primaryRoute: string;
  secondaryRoute?: string;
  secondaryLabel?: string;
  tierUnlocked: string;
}

const PHASES: AcademyPhase[] = [
  {
    phaseNumber: 1,
    code: 'MESH-101',
    title: 'Genesis Identity & Passkeys',
    subtitle: 'Hardware Enclave & Republic Mandate',
    summary:
      'Review the Republic Mandate & mutual-aid ethos, anchor your Pioneer identity, and bind passkey credentials.',
    primaryRoute: '/academy/module-01',
    secondaryRoute: '/mesh/harness',
    secondaryLabel: 'Passkey Harness',
    tierUnlocked: 'NOVICE',
  },
  {
    phaseNumber: 2,
    code: 'MESH-201',
    title: 'DAO Architecture & $mBZR AMM',
    subtitle: '5-Tier Governance & Genesis 100 Stewardship',
    summary:
      'Learn 5-tier chamber routing, quorum rules, Genesis 100 curriculum oversight, and 1:1,000 mBZR mechanics.',
    primaryRoute: '/academy/module-02',
    secondaryRoute: '/governance',
    secondaryLabel: 'DAO Council',
    tierUnlocked: 'ACADEMY_CORE',
  },
  {
    phaseNumber: 3,
    code: 'MESH-301',
    title: 'Alpha Track & Merchant Escrow',
    subtitle: '48-Hour Timelocks & Dispute Adjudication',
    summary:
      'Practice timelocked merchant escrows, rail guard checks, and 5-Elder VRF dispute resolution rules.',
    primaryRoute: '/alpha-track',
    secondaryRoute: '/mesh/escrow',
    secondaryLabel: 'Escrow Vaults',
    tierUnlocked: 'ACADEMY_CORE',
  },
  {
    phaseNumber: 4,
    code: 'MESH-401',
    title: 'DePIN Operations & 70/30 Matrix',
    subtitle: 'Uptime Shield, TTL Keepers & Epoch Splits',
    summary:
      'Monitor node health, TTL preservation, staking pools, and epoch fee distributions.',
    primaryRoute: '/mesh/node',
    secondaryRoute: '/dashboard',
    secondaryLabel: 'Vault & Staking',
    tierUnlocked: 'MESH_GUARDIAN',
  },
];

function normalizeModuleSlug(val: string): string {
  return String(val || '').trim().toUpperCase().replace(/_/g, '-');
}

export default function AcademyPage() {
  const { pioneer, login, isHydrated } = useAuth();
  const [isUpgrading, setIsUpgrading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activePhaseNum, setActivePhaseNum] = useState<number>(1);
  const [completedModules, setCompletedModules] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [sortingRemote, setSortingRemote] = useState<SortingHatResult | null>(null);

  const activeUid = useMemo(() => {
    if (!isHydrated || !pioneer?.isAuthenticated || !pioneer?.uid) return null;
    return String(pioneer.uid).trim();
  }, [isHydrated, pioneer?.isAuthenticated, pioneer?.uid]);

  const nodeStatusUpper = (pioneer?.status || '').toUpperCase();
  const isQuarantined =
    nodeStatusUpper === 'FROZEN' ||
    nodeStatusUpper === 'SUSPENDED' ||
    Boolean((pioneer as any)?.isFrozen);
  const isActivated =
    Boolean(activeUid) &&
    !isQuarantined &&
    (nodeStatusUpper === 'ACTIVE' || Boolean(pioneer?.tier));

  const syncAcademyAndSorting = useCallback(async () => {
    if (!isHydrated) return;
    setIsLoading(true);
    setError(null);

    if (!activeUid) {
      setCompletedModules([]);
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

      let mods: string[] = [];
      if (progressRes.ok) {
        const pData = await progressRes.json();
        if (Array.isArray(pData.completedModules)) {
          mods = pData.completedModules.map(normalizeModuleSlug).filter(Boolean);
          setCompletedModules(mods);
        }
      }

      if (sortingRes.ok) {
        const sData = await sortingRes.json();
        if (sData?.evaluation) {
          setSortingRemote(sData.evaluation);
        }
      } else {
        setSortingRemote(
          evaluatePioneerSortingHat({
            uid: activeUid,
            isAuthenticated: true,
            isFrozen: isQuarantined,
            completedModules: mods.length,
            trustScore: Number(pioneer?.trustScore ?? 0),
            stakedPi: Number((pioneer as any)?.stakedPi ?? 0),
            uptimeShield: Number((pioneer as any)?.uptimeShield ?? 0),
            hasActiveTelemetry: mods.length > 0 || isActivated,
            isGenesisCohort: String(pioneer?.tier || '')
              .toUpperCase()
              .includes('GENESIS'),
          })
        );
      }
    } catch (err) {
      console.error('Failed to sync Academy & Sorting state:', err);
    } finally {
      setIsLoading(false);
    }
  }, [activeUid, isActivated, isHydrated, isQuarantined, pioneer?.tier, pioneer?.trustScore]);

  useEffect(() => {
    syncAcademyAndSorting();
  }, [syncAcademyAndSorting]);

  const sortingState: SortingHatResult = useMemo(() => {
    if (sortingRemote) return sortingRemote;
    return evaluatePioneerSortingHat({
      uid: activeUid || 'guest_observer',
      isAuthenticated: Boolean(activeUid),
      isFrozen: isQuarantined,
      completedModules: completedModules.length,
      trustScore: activeUid ? Number(pioneer?.trustScore ?? 0) : 0,
      stakedPi: activeUid ? Number((pioneer as any)?.stakedPi ?? 0) : 0,
      uptimeShield: activeUid ? Number((pioneer as any)?.uptimeShield ?? 0) : 0,
      hasActiveTelemetry: Boolean(activeUid) && (completedModules.length > 0 || isActivated),
      isGenesisCohort: String(pioneer?.tier || '')
        .toUpperCase()
        .includes('GENESIS'),
    });
  }, [
    activeUid,
    completedModules.length,
    isActivated,
    isQuarantined,
    pioneer?.tier,
    pioneer?.trustScore,
    sortingRemote,
  ]);

  const handleGenesisUpgrade = async () => {
    if (!activeUid) {
      setError('Sign in first to anchor node progress.');
      return;
    }

    setIsUpgrading(true);
    setError(null);

    try {
      const res = await fetch('/api/academy/genesis-upgrade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid: activeUid }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Ledger synchronization failed.');

      const nextStatus = data.status || data.node?.status || pioneer?.status || 'ACTIVE';
      const nextTier = data.tier || data.node?.tier || pioneer?.tier || 'CITIZEN';

      login({
        uid: activeUid,
        username: pioneer?.username,
        status: nextStatus,
        tier: nextTier,
      });

      await syncAcademyAndSorting();
      setActivePhaseNum(2);
    } catch (err: any) {
      console.error('[MESH-ACADEMY] Upgrade Fault:', err);
      setError(err.message || 'Critical fault during upgrade sequence.');
    } finally {
      setIsUpgrading(false);
    }
  };

  const statusBadgeStyle =
    sortingState.sortingStatus === 'QUARANTINED'
      ? 'border-rose-800/70 bg-rose-950/60 text-rose-300'
      : sortingState.sortingStatus === 'UNSORTED'
      ? 'border-amber-800/70 bg-amber-950/60 text-amber-300'
      : 'border-emerald-800/70 bg-emerald-950/60 text-emerald-300';

  return (
    <div className="w-full min-w-0 text-slate-100 flex flex-col gap-4">
      {/* Header */}
      <header className="border-b border-slate-800 pb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Link
            href="/dashboard"
            aria-label="Return to Staking & Vault"
            title="Return to Staking & Vault"
            className="shrink-0 min-h-[40px] min-w-[40px] inline-flex items-center justify-center bg-slate-900 hover:border-slate-700 border border-slate-800 text-slate-300 hover:text-cyan-300 rounded-xl transition-colors duration-150"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="font-mono text-emerald-300 font-semibold tracking-wider uppercase text-xs sm:text-sm flex items-center gap-1.5 truncate">
              <GraduationCap className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="truncate">MESH ACADEMY</span>
            </h1>
            <p className="font-mono text-[10px] text-slate-400 uppercase tracking-wider truncate mt-0.5">
              Open Curriculum · Genesis 100 Stewards
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={syncAcademyAndSorting}
            disabled={isLoading}
            aria-label="Sync Progress & Sorting Hat"
            title="Sync Progress & Sorting Hat"
            className="shrink-0 min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700 hover:text-slate-100 disabled:opacity-50 transition-colors duration-150 cursor-pointer"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${
                isLoading ? 'animate-spin motion-reduce:animate-none' : ''
              }`}
            />
          </button>
          <span
            className={`shrink-0 whitespace-nowrap font-mono text-[10px] font-semibold px-2 py-1 rounded-md border ${
              isActivated
                ? 'border-emerald-800/70 bg-emerald-950/50 text-emerald-300'
                : 'border-amber-800/70 bg-amber-950/50 text-amber-300'
            }`}
          >
            {activeUid ? pioneer?.tier || 'CITIZEN' : 'GUEST'}
          </span>
        </div>
      </header>

      {/* Sorting Hat & Activity Gate Card */}
      <section className="p-3.5 sm:p-4 rounded-2xl border border-slate-800 bg-slate-900 flex flex-col gap-2.5">
        <div className="flex flex-wrap justify-between items-center gap-2">
          <span className="font-mono text-[11px] uppercase tracking-wider text-slate-300 font-semibold flex items-center gap-1.5 min-w-0">
            <Award className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="truncate">Sorting Hat &amp; Role</span>
          </span>
          <span
            className={`shrink-0 whitespace-nowrap font-mono text-[10px] font-semibold uppercase px-2 py-0.5 rounded-md border ${statusBadgeStyle}`}
          >
            {sortingState.sortingStatus}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-50 min-w-0 truncate">
            {sortingState.tierLabel}
          </span>
          <span className="font-mono text-[11px] font-semibold text-cyan-300 shrink-0">
            {sortingState.assignedRole}
          </span>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">
          {sortingState.gateReason}
        </p>

        <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 text-[11px] text-slate-400 leading-snug">
          <strong className="text-slate-200 font-medium">Next Step:</strong>{' '}
          {sortingState.nextStep}
        </div>

        <div className="pt-2 border-t border-slate-800 flex flex-wrap justify-between items-center gap-2 font-mono text-[11px] text-slate-400">
          <span>Modules Cleared</span>
          {activeUid ? (
            <span className="text-slate-100 font-semibold tabular-nums">
              {isLoading ? 'Syncing…' : `${completedModules.length} / ${PHASES.length} Phases`}
            </span>
          ) : (
            <Link
              href="/scan"
              className="shrink-0 whitespace-nowrap text-emerald-300 hover:text-emerald-200 underline font-semibold transition-colors duration-150"
            >
              Sign In to Track
            </Link>
          )}
        </div>
      </section>

      {/* Pipeline Grid */}
      <section className="bg-slate-900 border border-slate-800 p-3.5 rounded-2xl space-y-2.5">
        <div className="flex flex-wrap justify-between items-center gap-2 font-mono text-[11px] text-slate-300 font-semibold uppercase tracking-wider">
          <span>Curriculum Pipeline</span>
          <span
            className={`shrink-0 whitespace-nowrap text-[10px] ${
              isQuarantined ? 'text-rose-300' : 'text-emerald-300'
            }`}
          >
            {isQuarantined
              ? 'Node Restricted'
              : isActivated
              ? 'Node Active'
              : 'Open Study Mode'}
          </span>
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {PHASES.map((p) => {
            const isCurrent = activePhaseNum === p.phaseNumber;
            return (
              <button
                key={p.phaseNumber}
                type="button"
                onClick={() => setActivePhaseNum(p.phaseNumber)}
                aria-pressed={isCurrent}
                className={`min-h-[44px] min-w-0 py-1.5 px-1 rounded-xl text-center border font-mono transition-colors duration-150 cursor-pointer ${
                  isCurrent
                    ? 'bg-emerald-950/70 border-emerald-700/80 text-emerald-200 font-semibold'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                <span className="block text-[10px]">P{p.phaseNumber}</span>
                <span className="block text-[9px] truncate">{p.code}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Error Fault */}
      {error && (
        <div className="p-3 bg-rose-950/40 border border-rose-800/70 rounded-2xl text-xs text-rose-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span className="min-w-0 break-words font-mono text-[11px]">
            [MESH FAULT] {error}
          </span>
        </div>
      )}

      {/* Accordion Module Cards */}
      <div className="space-y-3">
        {PHASES.map((phase) => {
          const isSelected = activePhaseNum === phase.phaseNumber;

          return (
            <article
              key={phase.phaseNumber}
              className={`border rounded-2xl overflow-hidden transition-colors duration-150 ${
                isSelected
                  ? 'bg-slate-900 border-emerald-700/70'
                  : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
              }`}
            >
              <button
                type="button"
                onClick={() => setActivePhaseNum(isSelected ? 0 : phase.phaseNumber)}
                aria-expanded={isSelected}
                className="w-full min-h-[56px] p-3.5 text-left flex items-center justify-between gap-2.5 cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border ${
                      isActivated
                        ? 'bg-emerald-950/60 text-emerald-300 border-emerald-800/70'
                        : 'bg-slate-950 text-amber-300 border-slate-800'
                    }`}
                  >
                    {isActivated ? (
                      <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    ) : activeUid ? (
                      <Unlock className="w-3.5 h-3.5" />
                    ) : (
                      <Lock className="w-3.5 h-3.5 text-cyan-400" />
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="font-mono text-[10px] text-emerald-300 font-semibold uppercase tracking-wider truncate">
                      Phase 0{phase.phaseNumber} · {phase.code}
                    </div>
                    <div className="text-xs sm:text-sm font-semibold text-slate-100 leading-snug truncate">
                      {phase.title}
                    </div>
                  </div>
                </div>

                <ChevronRight
                  className={`w-4 h-4 shrink-0 text-slate-400 transition-transform duration-150 ${
                    isSelected ? 'rotate-90 text-emerald-400' : ''
                  }`}
                />
              </button>

              {isSelected && (
                <div className="px-3.5 pb-3.5 pt-2.5 border-t border-slate-800 space-y-3">
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {phase.summary}
                  </p>

                  {phase.phaseNumber === 1 && activeUid && !isActivated && !isQuarantined && (
                    <button
                      type="button"
                      onClick={handleGenesisUpgrade}
                      disabled={isUpgrading}
                      className="w-full min-h-[44px] py-2.5 px-3 bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-mono text-xs font-semibold uppercase tracking-wider rounded-xl transition-colors duration-150 flex justify-center items-center gap-2 cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {isUpgrading ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin motion-reduce:animate-none" />
                          <span>Synchronizing Ledger...</span>
                        </>
                      ) : (
                        <span>Acknowledge &amp; Anchor Node</span>
                      )}
                    </button>
                  )}

                  <div className="space-y-2">
                    <Link
                      href={phase.primaryRoute}
                      className="w-full min-h-[44px] py-2.5 px-3 bg-emerald-950/60 text-emerald-200 border border-emerald-800/70 hover:bg-emerald-900/60 text-center font-mono text-xs font-semibold uppercase tracking-wider rounded-xl flex items-center justify-center gap-2 transition-colors duration-150 whitespace-nowrap"
                    >
                      <span>Enter Core Module</span>
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                    </Link>

                    {phase.secondaryRoute && (
                      <Link
                        href={phase.secondaryRoute}
                        className="w-full min-h-[42px] py-2 px-3 bg-slate-950 hover:border-slate-700 text-cyan-300 border border-slate-800 text-center font-mono text-[11px] font-semibold uppercase tracking-wider rounded-xl flex items-center justify-center gap-1.5 transition-colors duration-150 whitespace-nowrap"
                      >
                        <Zap className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
                        <span className="truncate">Launch {phase.secondaryLabel}</span>
                      </Link>
                    )}
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>

      {/* Health & Social Support + Governance Stewardship */}
      <section className="p-3.5 bg-slate-900 border border-slate-800 rounded-2xl space-y-1.5">
        <div className="flex flex-wrap justify-between items-center gap-2">
          <span className="font-mono text-[11px] font-semibold flex items-center gap-1.5 text-emerald-300">
            <HeartHandshake className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
            <span>Health &amp; Social Support</span>
          </span>
          <span className="shrink-0 whitespace-nowrap font-mono text-[10px] text-slate-400">
            Mutual Aid
          </span>
        </div>
        <p className="text-xs text-slate-400 leading-relaxed">
          Community welfare and operator emergency reserves operate transparently under Republic rules alongside open Academy education.
        </p>
      </section>

      <section className="p-3.5 bg-slate-900 border border-slate-800 rounded-2xl space-y-1.5">
        <div className="flex flex-wrap justify-between items-center gap-2">
          <span className="font-mono text-[11px] font-semibold flex items-center gap-1.5 text-emerald-300">
            <Sparkles className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
            <span>Genesis 100 Stewardship</span>
          </span>
          <span className="shrink-0 whitespace-nowrap font-mono text-[10px] text-slate-400">
            Open Access
          </span>
        </div>
        <p className="text-xs text-slate-400 leading-relaxed">
          Curriculum guides remain open to all Pioneers; Genesis 100 stewards oversee curriculum standards while module attestations and telemetry drive Sorting Hat progression.
        </p>
      </section>
    </div>
  );
}
