// Location: app/academy/module-01/page.tsx
'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import PioneerAuthGate from '@/app/components/PioneerAuthGate';
import PiPaymentForge from '@/app/components/PiPaymentForge';
import { isMainnetHost, isTestnetHost } from '@/lib/pi/piClientEnv';
import {
  getLaymanTierMeta,
  normalizeCompletedModuleList,
} from '@/lib/governance/academyCurriculum';
import {
  ArrowLeft,
  ArrowRight,
  Shield,
  CheckCircle2,
  Loader2,
  AlertTriangle,
  Wrench,
} from 'lucide-react';

export default function Module01Page() {
  const { pioneer, login, syncSessionFromServer } = useAuth();
  const router = useRouter();
  const [isCompleted, setIsCompleted] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [stakeTxid, setStakeTxid] = useState<string | null>(null);
  const [currentTier, setCurrentTier] = useState<string>(
    pioneer?.tier || 'CITIZEN'
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [isMainnet, setIsMainnet] = useState<boolean>(
    () => process.env.NEXT_PUBLIC_PI_SANDBOX === 'false'
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const host = window.location.hostname;
    if (isMainnetHost(host)) {
      setIsMainnet(true);
    } else if (isTestnetHost(host)) {
      setIsMainnet(false);
    }
  }, []);

  const piLabel = isMainnet ? 'Pi' : 'Test-Pi';
  const starterStakeAmount = isMainnet ? 0.1 : 1;

  const loadProgress = useCallback(async () => {
    const uid = (pioneer?.uid || '').trim();
    if (!uid) return;

    try {
      const res = await fetch(
        `/api/academy/progress?uid=${encodeURIComponent(uid)}`,
        { cache: 'no-store' }
      );
      if (!res.ok) return;
      const data = await res.json();
      const canonical = normalizeCompletedModuleList(
        data?.canonicalPhases ?? data?.completedModules
      );
      setIsCompleted(canonical.includes('MODULE_01'));
      if (data?.tier) setCurrentTier(String(data.tier));
    } catch (err) {
      console.error('[MODULE_01] Failed to load progress:', err);
    }
  }, [pioneer?.uid]);

  useEffect(() => {
    loadProgress();
  }, [loadProgress]);

  const recordStep1Completion = useCallback(
    async (txid?: string) => {
      const uid = (pioneer?.uid || '').trim();
      if (!uid) {
        setErrorMsg('Please sign in with Pi first.');
        return;
      }

      setIsSyncing(true);
      setErrorMsg(null);
      setStatusMsg(null);

      try {
        const res = await fetch('/api/academy/genesis-upgrade', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            uid,
            moduleId: 'MODULE_01',
            ...(txid ? { txid } : {}),
          }),
        });
        const data = await res.json();
        if (!res.ok || data?.success === false) {
          throw new Error(data?.error || 'Could not save Step 1 completion.');
        }

        const nextTier = data?.tier || 'NOVICE';
        const nextStatus = data?.status || 'ACTIVE';
        setCurrentTier(nextTier);
        setIsCompleted(true);
        setStatusMsg(
          `Step 1 cleared! Level updated to ${getLaymanTierMeta(nextTier).badgeLabel}.`
        );

        login({
          uid,
          username: pioneer?.username || 'Pioneer',
          status: nextStatus,
          tier: nextTier,
        });

        await Promise.all([
          syncSessionFromServer(uid),
          loadProgress(),
          fetch(`/api/sorting-hat?uid=${encodeURIComponent(uid)}`, {
            cache: 'no-store',
          }),
        ]);
      } catch (err: any) {
        setErrorMsg(err?.message || 'Could not sync Step 1 right now.');
      } finally {
        setIsSyncing(false);
      }
    },
    [loadProgress, login, pioneer?.uid, pioneer?.username, syncSessionFromServer]
  );

  const handleStakeSuccess = (txid: string) => {
    setStakeTxid(txid);
    void recordStep1Completion(txid);
  };

  const tierMeta = getLaymanTierMeta(currentTier);

  return (
    <PioneerAuthGate>
      <div className="w-full min-w-0 text-slate-100 flex flex-col gap-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <Link
            href="/academy"
            className="min-h-11 px-3 rounded-xl border border-slate-800 bg-slate-900 text-xs font-mono text-slate-300 hover:border-slate-700 hover:text-cyan-300 inline-flex items-center gap-1.5 transition-colors duration-150 shrink-0 whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>Academy</span>
          </Link>
          <span className="shrink-0 whitespace-nowrap text-[11px] font-mono px-2.5 py-1 rounded-md bg-cyan-950/60 border border-cyan-800/70 text-cyan-300 font-semibold">
            Step 1 of 4
          </span>
        </div>

        {/* Step Overview */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-emerald-300 font-mono text-[11px] font-semibold uppercase tracking-wider">
                <Shield className="w-4 h-4 shrink-0 text-emerald-400" />
                <span>Step 1 · Security &amp; Sign-In</span>
              </div>
              <h1 className="mt-1 text-base font-semibold text-slate-50">
                Protect Your Keys &amp; Verify Account
              </h1>
            </div>
            <span
              className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 text-[10px] font-mono font-semibold ${
                isCompleted
                  ? 'border-emerald-800/70 bg-emerald-950/60 text-emerald-300'
                  : 'border-cyan-800/70 bg-cyan-950/60 text-cyan-300'
              }`}
            >
              {isCompleted ? 'Completed' : 'Current Step'}
            </span>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">
            Keep your Pi passphrase private at all times—Bazaar Republic never asks for it. Complete this step to activate your Pioneer account and unlock Member level.
          </p>

          {/* Account Summary */}
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Account</span>
              <span className="font-mono font-semibold text-amber-300 truncate">
                @{pioneer?.username || 'Pioneer'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Current Level</span>
              <span className="font-mono font-semibold text-cyan-300 shrink-0 whitespace-nowrap">
                {tierMeta.badgeLabel}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Unlocks</span>
              <span className="font-mono font-semibold text-emerald-300 shrink-0 whitespace-nowrap">
                Lvl 2 · Member
              </span>
            </div>
          </div>
        </section>

        {/* Optional Pi Stake via Pi SDK */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
            <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-amber-300 truncate">
              Starter {piLabel} Stake (Optional)
            </h2>
            <span
              className={`shrink-0 whitespace-nowrap text-[10px] font-mono px-2 py-0.5 rounded-md border font-semibold ${
                stakeTxid || isCompleted
                  ? 'border-emerald-800/70 bg-emerald-950/60 text-emerald-300'
                  : 'border-slate-700 bg-slate-950 text-slate-300'
              }`}
            >
              {stakeTxid || isCompleted ? 'Verified' : `${starterStakeAmount} ${piLabel}`}
            </span>
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">
            In Pi Browser, you can lock {starterStakeAmount} {piLabel} starter stake below to verify your wallet and automatically complete Step 1.
          </p>

          {!stakeTxid ? (
            <PiPaymentForge
              memo="MESH Genesis Node Stake - Module 01"
              metadata={{ module: 'MODULE_01', tier: 'NOVICE' }}
              onSuccess={handleStakeSuccess}
            />
          ) : (
            <div className="rounded-xl border border-emerald-800/70 bg-emerald-950/30 p-3 space-y-1 text-xs">
              <p className="text-emerald-300 font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                <span>{piLabel} Stake Confirmed</span>
              </p>
              <p className="text-[11px] text-slate-400 break-all font-mono">
                TX: {stakeTxid}
              </p>
            </div>
          )}
        </section>

        {/* Feedback */}
        {statusMsg && (
          <div className="rounded-2xl border border-emerald-800/70 bg-emerald-950/40 p-3 text-xs text-emerald-200 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span className="min-w-0 wrap-break-word">{statusMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-2xl border border-rose-800/70 bg-rose-950/40 p-3 text-xs text-rose-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span className="min-w-0 wrap-break-word">{errorMsg}</span>
          </div>
        )}

        {/* Primary CTA + Compact Practice Tool */}
        <div className="space-y-2 pt-1">
          {isCompleted ? (
            <button
              type="button"
              onClick={() => router.push('/academy/module-02')}
              className="w-full min-h-11 px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Completed — Continue to Step 2</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void recordStep1Completion()}
              disabled={isSyncing}
              className="w-full min-h-11 px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap cursor-pointer"
            >
              {isSyncing ? (
                <>
                  <Loader2 className="w-4 h-4 shrink-0 animate-spin motion-reduce:animate-none" />
                  <span>Saving Progress...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Complete &amp; Level Up</span>
                </>
              )}
            </button>
          )}

          <Link
            href="/academy/phase-1"
            className="w-full min-h-11 px-4 py-2.5 rounded-xl border border-slate-800 bg-slate-900 hover:border-slate-700 text-cyan-300 font-medium text-xs flex items-center justify-center gap-1.5 transition-colors duration-150 shrink-0 whitespace-nowrap"
          >
            <Wrench className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
            <span>Practice Tool · Quick Quiz</span>
          </Link>
        </div>
      </div>
    </PioneerAuthGate>
  );
}
