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
      ? 'border-rose-800/70 bg-rose-950/50 text-rose-300'
      : sortingState.sortingStatus === 'UNSORTED'
      ? 'border-amber-800/70 bg-amber-950/50 text-amber-300'
      : 'border-emerald-800/70 bg-emerald-950/50 text-emerald-300';

  return (
    <main className="w-full max-w-[384px] mx-auto p-3 sm:p-4 pb-24 min-h-screen bg-slate-950 text-slate-100 font-mono selection:bg-emerald-500/30 flex flex-col gap-4">
      {/* HEADER */}
      <header className="border-b border-slate-800 pb-3 mt-1 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Link
            href="/dashboard"
            className="p-1.5 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-cyan-400 rounded-lg transition-colors shrink-0"
            title="Return to Staking & Vault"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-emerald-400 font-bold tracking-wider uppercase text-xs sm:text-sm flex items-center gap-1.5 truncate">
              <GraduationCap className="w-4 h-4 text-amber-400 shrink-0" /> MESH ACADEMY
            </h1>
            <p className="text-[10px] text-slate-500 uppercase tracking-wider truncate">
              Open Curriculum • Genesis 100 Stewards
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={syncAcademyAndSorting}
            disabled={isLoading}
            className="p-1.5 rounded-lg border border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700 disabled:opacity-50"
            title="Sync Progress & Sorting Hat"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
          <div className="text-right">
            <span className="block text-[9px] text-slate-500 uppercase">TIER</span>
            <span
              className={`text-[10px] font-bold ${
                isActivated ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              [{activeUid ? pioneer?.tier || 'CITIZEN' : 'GUEST'}]
            </span>
          </div>
        </div>
      </header>

      {/* SORTING HAT & ACTIVITY GATE CARD */}
      <section className="p-3.5 rounded-xl border border-slate-800 bg-slate-900/70 flex flex-col gap-2.5 shadow-lg">
        <div className="flex justify-between items-center gap-2">
          <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold flex items-center gap-1.5">
            <Award className="w-3.5 h-3.5 text-amber-400" /> Sorting Hat & Role
          </span>
          <span
            className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${statusBadgeStyle}`}
          >
            {sortingState.sortingStatus}
          </span>
        </div>

        <div className="flex items-center justify-between text-xs">
          <span className="font-bold text-white">{sortingState.tierLabel}</span>
          <span className="text-[11px] font-semibold text-cyan-300">
            {sortingState.assignedRole}
          </span>
        </div>

        <p className="text-[11px] text-slate-300 leading-relaxed">
          {sortingState.gateReason}
        </p>

        <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2 text-[10px] text-slate-400">
          <strong className="text-slate-200">Next Step:</strong> {sortingState.nextStep}
        </div>

        <div className="pt-2 border-t border-slate-800/80 flex justify-between items-center text-[10px] text-slate-400">
          <span>Modules Cleared:</span>
          {activeUid ? (
            <span className="text-white font-bold">
              {isLoading ? 'Syncing…' : `${completedModules.length} / ${PHASES.length} Phases`}
            </span>
          ) : (
            <Link href="/log-in" className="text-emerald-400 underline font-bold">
              Sign In to Track
            </Link>
          )}
        </div>
      </section>

      {/* PIPELINE GRID */}
      <div className="bg-slate-900/50 border border-slate-800 p-3 rounded-2xl space-y-2">
        <div className="flex justify-between items-center text-[10px] text-slate-400 font-bold uppercase tracking-wider">
          <span>Curriculum Pipeline</span>
          <span className={isQuarantined ? 'text-rose-400' : 'text-emerald-400'}>
            {isQuarantined
              ? 'Node Restricted'
              : isActivated
              ? 'Node Active'
              : 'Open Study Mode'}
          </span>
        </div>

        <div className="grid grid-cols-4 gap-1 pt-1">
          {PHASES.map((p) => {
            const isCurrent = activePhaseNum === p.phaseNumber;
            return (
              <button
                key={p.phaseNumber}
                type="button"
                onClick={() => setActivePhaseNum(p.phaseNumber)}
                className={`py-1.5 px-1 rounded-lg text-center border transition-all ${
                  isCurrent
                    ? 'bg-emerald-950 border-emerald-500 text-emerald-300 font-bold'
                    : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <span className="block text-[9px]">P{p.phaseNumber}</span>
                <span className="block text-[8px] truncate">{p.code}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ERROR FAULT */}
      {error && (
        <div className="p-2.5 bg-rose-950/40 border border-rose-800/80 rounded-xl text-[10px] text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>[MESH FAULT] {error}</span>
        </div>
      )}

      {/* ACCORDION MODULE CARDS */}
      <div className="space-y-3">
        {PHASES.map((phase) => {
          const isSelected = activePhaseNum === phase.phaseNumber;

          return (
            <div
              key={phase.phaseNumber}
              className={`border rounded-xl transition-all overflow-hidden ${
                isSelected
                  ? 'bg-slate-900/80 border-emerald-500/60 ring-1 ring-emerald-500/20 shadow-lg'
                  : 'bg-slate-900/40 border-slate-800 hover:border-slate-700'
              }`}
            >
              <button
                type="button"
                onClick={() => setActivePhaseNum(isSelected ? 0 : phase.phaseNumber)}
                className="w-full p-3 text-left flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
                      isActivated
                        ? 'bg-emerald-950 text-emerald-400 border border-emerald-800'
                        : 'bg-slate-950 text-amber-400 border border-slate-800'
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

                  <div>
                    <div className="text-[9px] text-emerald-400 font-bold uppercase tracking-wider">
                      Phase 0{phase.phaseNumber} • {phase.code}
                    </div>
                    <div className="text-xs font-bold text-slate-100 leading-tight">
                      {phase.title}
                    </div>
                  </div>
                </div>

                <ChevronRight
                  className={`w-4 h-4 text-slate-500 transition-transform ${
                    isSelected ? 'rotate-90 text-emerald-400' : ''
                  }`}
                />
              </button>

              {isSelected && (
                <div className="px-3 pb-3 pt-2 border-t border-slate-800/80 space-y-2.5">
                  <p className="text-[10px] text-slate-400 leading-relaxed">
                    {phase.summary}
                  </p>

                  {phase.phaseNumber === 1 && activeUid && !isActivated && !isQuarantined && (
                    <button
                      type="button"
                      onClick={handleGenesisUpgrade}
                      disabled={isUpgrading}
                      className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 text-[10px] font-bold uppercase tracking-wider rounded transition-colors flex justify-center items-center gap-2 shadow-lg"
                    >
                      {isUpgrading ? (
                        <>
                          <Loader2 className="w-3 h-3 animate-spin" /> SYNCHRONIZING LEDGER...
                        </>
                      ) : (
                        'ACKNOWLEDGE & ANCHOR NODE'
                      )}
                    </button>
                  )}

                  <div className="space-y-1.5 pt-1">
                    <Link
                      href={phase.primaryRoute}
                      className="w-full py-2.5 bg-emerald-950/50 text-emerald-400 border border-emerald-800 hover:bg-emerald-900/60 text-center text-[10px] font-bold uppercase tracking-wider rounded flex items-center justify-center gap-2 transition-colors"
                    >
                      Enter Core Module <ArrowRight className="w-3 h-3" />
                    </Link>

                    {phase.secondaryRoute && (
                      <Link
                        href={phase.secondaryRoute}
                        className="w-full py-2 bg-slate-800/80 hover:bg-slate-700 text-cyan-300 border border-slate-700/80 text-center text-[9px] font-bold uppercase tracking-wider rounded flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Zap className="w-3 h-3 text-cyan-400" /> Launch {phase.secondaryLabel}
                      </Link>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* HEALTH & SOCIAL SUPPORT + GOVERNANCE STEWARDSHIP */}
      <div className="p-3 bg-slate-900/40 border border-slate-800/80 rounded-xl space-y-1 text-[10px]">
        <div className="flex justify-between items-center text-slate-300">
          <span className="font-bold flex items-center gap-1 text-emerald-400">
            <HeartHandshake className="w-3 h-3" /> Health & Social Support
          </span>
          <span className="text-slate-500">Mutual Aid</span>
        </div>
        <p className="text-slate-400 leading-relaxed">
          Community welfare and operator emergency reserves operate transparently under Republic rules alongside open Academy education.
        </p>
      </div>

      <div className="p-3 bg-slate-900/40 border border-slate-800/80 rounded-xl space-y-1 text-[10px]">
        <div className="flex justify-between items-center text-slate-400">
          <span className="font-bold flex items-center gap-1 text-emerald-400">
            <Sparkles className="w-3 h-3" /> Genesis 100 Stewardship
          </span>
          <span className="text-slate-500">Open Access</span>
        </div>
        <p className="text-slate-500 leading-relaxed">
          Curriculum guides remain open to all Pioneers; Genesis 100 stewards oversee curriculum standards while module attestations and telemetry drive Sorting Hat progression.
        </p>
      </div>
    </main>
  );
}