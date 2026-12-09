// Location: app/academy/module-04/page.tsx
"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import PioneerAuthGate from "@/app/components/PioneerAuthGate";
import { commitModuleSignature } from "@/app/actions/academyActions";
import {
  getLaymanTierMeta,
  normalizeCompletedModuleList,
} from "@/lib/governance/academyCurriculum";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Server,
  Coins,
  Award,
  AlertTriangle,
  Wrench,
  Lock,
} from "lucide-react";

export default function Module04NodeRewardsPage() {
  const { pioneer, login, syncSessionFromServer } = useAuth();
  const [isCompleted, setIsCompleted] = useState(false);
  const [hasStep3, setHasStep3] = useState(false);
  const [isLoadingProgress, setIsLoadingProgress] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [stats, setStats] = useState<{
    trustScore: number;
    uptimeShield: number;
    stakedPi: number;
    tier: string;
  }>({
    trustScore: 0,
    uptimeShield: 0,
    stakedPi: 0,
    tier: pioneer?.tier || "CITIZEN",
  });
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadProgress = useCallback(async () => {
    const uid = (pioneer?.uid || pioneer?.username || "").trim();
    if (!uid) {
      setIsLoadingProgress(false);
      return;
    }

    try {
      const [progressRes, sortingRes] = await Promise.all([
        fetch(`/api/academy/progress?uid=${encodeURIComponent(uid)}`, {
          cache: "no-store",
        }),
        fetch(`/api/sorting-hat?uid=${encodeURIComponent(uid)}`, {
          cache: "no-store",
        }),
      ]);

      let canonical = [] as string[];
      let nextTier: string = pioneer?.tier || "CITIZEN";
      let trust = Number(pioneer?.trustScore ?? 0);
      let uptime = 0;
      let stake = 0;

      if (progressRes.ok) {
        const pData = await progressRes.json();
        canonical = normalizeCompletedModuleList(
          pData?.canonicalPhases ?? pData?.completedModules
        );
        if (pData?.tier) nextTier = String(pData.tier);
        if (typeof pData?.trustScore === "number") trust = pData.trustScore;
        if (typeof pData?.uptimeShield === "number") uptime = pData.uptimeShield;
        if (typeof pData?.stakedPi === "number") stake = pData.stakedPi;
      }

      if (sortingRes.ok) {
        const sData = await sortingRes.json();
        const ev = sData?.evaluation;
        if (ev) {
          if (typeof ev.trustScore === "number") trust = ev.trustScore;
          if (typeof ev.uptimeShield === "number") uptime = ev.uptimeShield;
          if (typeof ev.stakedPi === "number") stake = ev.stakedPi;
          if (ev.storedTier) nextTier = String(ev.storedTier);
        }
      }

      setIsCompleted(canonical.includes("MODULE_04"));
      setHasStep3(canonical.includes("MODULE_03"));
      setStats({
        trustScore: Math.round(trust),
        uptimeShield: Math.round(uptime),
        stakedPi: stake,
        tier: nextTier,
      });
    } catch (err) {
      console.error("[MODULE_04] Failed to load progress:", err);
    } finally {
      setIsLoadingProgress(false);
    }
  }, [pioneer?.tier, pioneer?.trustScore, pioneer?.uid, pioneer?.username]);

  useEffect(() => {
    loadProgress();
  }, [loadProgress]);

  const handleCompleteStep4 = async () => {
    const identifier = (pioneer?.uid || pioneer?.username || "").trim();
    if (!identifier) {
      setErrorMessage("Please sign in with Pi first.");
      return;
    }

    setIsSyncing(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const response = await commitModuleSignature(identifier, "MODULE_04");
      if (
        response.success ||
        response.message === "MODULE_ALREADY_SIGNED_AND_CLAIMED"
      ) {
        setIsCompleted(true);
        if (response.newTier && pioneer?.uid) {
          login({
            uid: pioneer.uid,
            username: pioneer.username,
            tier: response.newTier as any,
            status: "ACTIVE",
            ...(typeof response.newTrustScore === "number"
              ? { trustScore: response.newTrustScore }
              : {}),
          });
        }

        await Promise.all([syncSessionFromServer(pioneer?.uid), loadProgress()]);

        const tierLabel = response.newTier
          ? getLaymanTierMeta(response.newTier).badgeLabel
          : getLaymanTierMeta(stats.tier).badgeLabel;
        setStatusMessage(
          `All 4 steps cleared! Your level is synced (${tierLabel}).`
        );
      } else {
        setErrorMessage(
          response.message || "Could not save Step 4 right now. Please try again."
        );
      }
    } catch (err: any) {
      setErrorMessage(err?.message || "Network error while saving Step 4.");
    } finally {
      setIsSyncing(false);
    }
  };

  const tierMeta = getLaymanTierMeta(stats.tier);

  return (
    <PioneerAuthGate>
      <div className="w-full min-w-0 text-slate-100 flex flex-col gap-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <Link
            href="/academy"
            className="min-h-[44px] px-3 rounded-xl border border-slate-800 bg-slate-900 text-xs font-mono text-slate-300 hover:border-slate-700 hover:text-cyan-300 inline-flex items-center gap-1.5 transition-colors duration-150 shrink-0 whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>Academy</span>
          </Link>
          <span className="shrink-0 whitespace-nowrap text-[11px] font-mono px-2.5 py-1 rounded-md bg-amber-950/60 border border-amber-800/70 text-amber-300 font-semibold">
            Step 4 of 4
          </span>
        </div>

        {/* Header */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-mono font-semibold uppercase tracking-wider text-amber-300">
                Step 4 · Node &amp; Rewards
              </div>
              <h1 className="mt-1 text-base font-semibold text-slate-50">
                Keep Your Node Online &amp; Earn Rewards
              </h1>
            </div>
            <span
              className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 text-[10px] font-mono font-semibold ${
                isCompleted
                  ? "border-emerald-800/70 bg-emerald-950/60 text-emerald-300"
                  : !hasStep3 && !isLoadingProgress
                  ? "border-slate-800 bg-slate-950 text-slate-400"
                  : "border-cyan-800/70 bg-cyan-950/60 text-cyan-300"
              }`}
            >
              {isCompleted
                ? "Completed"
                : !hasStep3 && !isLoadingProgress
                ? "Locked"
                : "Current Step"}
            </span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            Reliable nodes keep the community fast and resilient. Finish this final step to complete the 4-step Academy and track your path to Founding Elder.
          </p>
        </section>

        {/* Live Standing Snapshot */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-slate-300">
              Your Live Standing
            </h2>
            <span
              className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 text-[10px] font-mono font-semibold ${tierMeta.badgeClass}`}
            >
              {tierMeta.badgeLabel}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
              <span className="block text-[10px] font-mono text-slate-400 truncate">
                TRUST SCORE
              </span>
              <span className="mt-0.5 block text-sm font-semibold text-slate-100 tabular-nums">
                {stats.trustScore} / 85
              </span>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
              <span className="block text-[10px] font-mono text-slate-400 truncate">
                UPTIME
              </span>
              <span className="mt-0.5 block text-sm font-semibold text-slate-100 tabular-nums">
                {stats.uptimeShield}% / 90%
              </span>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
              <span className="block text-[10px] font-mono text-slate-400 truncate">
                STAKED PI
              </span>
              <span className="mt-0.5 block text-sm font-semibold text-slate-100 tabular-nums">
                {stats.stakedPi} / 50
              </span>
            </div>
          </div>
        </section>

        {/* Node & Rewards Summary */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 flex items-start gap-2.5">
            <Server className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <h2 className="text-xs font-semibold text-slate-100">
                90%+ Node Uptime Target
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Keep your node healthy at 90% or higher uptime (92% target for top voting bonus). Nodes below 85% pause voting until healthy again.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 flex items-start gap-2.5">
            <Coins className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <h2 className="text-xs font-semibold text-slate-100">
                70 / 30 Community Reward Split
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Protocol fees are shared transparently: 70% supports active stakers and node operators, while 30% funds community reserves and mutual aid.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 flex items-start gap-2.5">
            <Award className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <h2 className="text-xs font-semibold text-slate-100">
                Founding Elder Checklist
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Finish all 4 Academy steps, maintain 85+ Trust Score, and stake 50+ Pi to qualify for Founding Elder (Lvl 5) duties.
              </p>
            </div>
          </div>
        </section>

        {/* Prerequisite Notice */}
        {!isLoadingProgress && !hasStep3 && !isCompleted && (
          <div className="rounded-2xl border border-amber-800/60 bg-amber-950/30 p-3 text-xs text-amber-200 flex items-start gap-2">
            <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span className="min-w-0">
              Complete Step 3 (Safe Escrow &amp; Disputes) first before finishing Step 4.
            </span>
          </div>
        )}

        {/* Feedback */}
        {statusMessage && (
          <div className="rounded-2xl border border-emerald-800/70 bg-emerald-950/40 p-3 text-xs text-emerald-200 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span className="min-w-0 break-words">{statusMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div className="rounded-2xl border border-rose-800/70 bg-rose-950/40 p-3 text-xs text-rose-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span className="min-w-0 break-words">{errorMessage}</span>
          </div>
        )}

        {/* Primary Action + Practice Tool */}
        <div className="space-y-2 pt-1">
          {isCompleted ? (
            <Link
              href="/dashboard"
              className="w-full min-h-[44px] px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Completed — Open Dashboard</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Link>
          ) : !hasStep3 && !isLoadingProgress ? (
            <Link
              href="/academy/module-03"
              className="w-full min-h-[44px] px-4 py-3 rounded-xl border border-slate-700 bg-slate-900 hover:border-slate-600 text-slate-100 font-semibold text-xs flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap"
            >
              <span>Complete Step 3 First</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Link>
          ) : (
            <button
              type="button"
              onClick={handleCompleteStep4}
              disabled={isSyncing || isLoadingProgress}
              className="w-full min-h-[44px] px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap cursor-pointer"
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
            href="/mesh/node"
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-800 bg-slate-900 hover:border-slate-700 text-cyan-300 font-medium text-xs flex items-center justify-center gap-1.5 transition-colors duration-150 shrink-0 whitespace-nowrap"
          >
            <Wrench className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
            <span>Practice Tool · Node Monitor</span>
          </Link>
        </div>
      </div>
    </PioneerAuthGate>
  );
}
