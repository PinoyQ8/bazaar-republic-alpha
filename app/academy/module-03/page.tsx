// Location: app/academy/module-03/page.tsx
"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
  ShieldCheck,
  Clock,
  Scale,
  AlertTriangle,
  Wrench,
  Lock,
} from "lucide-react";

export default function Module03Page() {
  const { pioneer, login, syncSessionFromServer } = useAuth();
  const router = useRouter();
  const [isCompleted, setIsCompleted] = useState(false);
  const [hasStep2, setHasStep2] = useState(false);
  const [isLoadingProgress, setIsLoadingProgress] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadProgress = useCallback(async () => {
    const uid = (pioneer?.uid || pioneer?.username || "").trim();
    if (!uid) {
      setIsLoadingProgress(false);
      return;
    }

    try {
      const res = await fetch(
        `/api/academy/progress?uid=${encodeURIComponent(uid)}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = await res.json();
        const canonical = normalizeCompletedModuleList(
          data?.canonicalPhases ?? data?.completedModules
        );
        setIsCompleted(canonical.includes("MODULE_03"));
        setHasStep2(canonical.includes("MODULE_02"));
      }
    } catch (err) {
      console.error("[MODULE_03] Failed to load progress:", err);
    } finally {
      setIsLoadingProgress(false);
    }
  }, [pioneer?.uid, pioneer?.username]);

  useEffect(() => {
    loadProgress();
  }, [loadProgress]);

  const handleCompleteStep3 = async () => {
    const identifier = (pioneer?.uid || pioneer?.username || "").trim();
    if (!identifier) {
      setErrorMessage("Please sign in with Pi first.");
      return;
    }

    setIsSyncing(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const response = await commitModuleSignature(identifier, "MODULE_03");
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

        await Promise.all([
          syncSessionFromServer(pioneer?.uid || identifier),
          loadProgress(),
          fetch(`/api/sorting-hat?uid=${encodeURIComponent(identifier)}`, {
            cache: "no-store",
          }),
        ]);

        const tierLabel = response.newTier
          ? getLaymanTierMeta(response.newTier).badgeLabel
          : "Lvl 4 · Network Steward";
        setStatusMessage(`Step 3 cleared! Your level is synced (${tierLabel}).`);
      } else {
        setErrorMessage(
          response.message || "Could not save Step 3 right now. Please try again."
        );
      }
    } catch (err: any) {
      setErrorMessage(err?.message || "Network error while saving Step 3.");
    } finally {
      setIsSyncing(false);
    }
  };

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
          <span className="shrink-0 whitespace-nowrap text-[11px] font-mono px-2.5 py-1 rounded-md bg-emerald-950/60 border border-emerald-800/70 text-emerald-300 font-semibold">
            Step 3 of 4
          </span>
        </div>

        {/* Header */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-mono font-semibold uppercase tracking-wider text-emerald-300">
                Step 3 · Safe Escrow &amp; Disputes
              </div>
              <h1 className="mt-1 text-base font-semibold text-slate-50">
                Protected Trades &amp; Fair Dispute Review
              </h1>
            </div>
            <span
              className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 text-[10px] font-mono font-semibold ${
                isCompleted
                  ? "border-emerald-800/70 bg-emerald-950/60 text-emerald-300"
                  : !hasStep2 && !isLoadingProgress
                  ? "border-slate-800 bg-slate-950 text-slate-400"
                  : "border-cyan-800/70 bg-cyan-950/60 text-cyan-300"
              }`}
            >
              {isCompleted
                ? "Completed"
                : !hasStep2 && !isLoadingProgress
                ? "Locked"
                : "Current Step"}
            </span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            Escrow keeps Pi safe in a vault until both sides confirm delivery. Completing Step 3 unlocks Network Steward access and validator checks.
          </p>
        </section>

        {/* Key Safety Rules */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 flex items-start gap-2.5">
            <Clock className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <h2 className="text-xs font-semibold text-slate-100">
                48-Hour Protected Hold
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                When a buyer pays into escrow, funds stay safely locked during delivery so neither side can run away with the Pi.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 flex items-start gap-2.5">
            <Scale className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <h2 className="text-xs font-semibold text-slate-100">
                5-Reviewer Fair Disputes
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                If a trade has a problem, 5 randomly picked Founding Elders review the proof and vote to release or refund the locked Pi.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <h2 className="text-xs font-semibold text-slate-100">
                Account Safety Locks
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Frozen or paused accounts cannot move escrow funds until safety checks clear.
              </p>
            </div>
          </div>
        </section>

        {/* Prerequisite Notice */}
        {!isLoadingProgress && !hasStep2 && !isCompleted && (
          <div className="rounded-2xl border border-amber-800/60 bg-amber-950/30 p-3 text-xs text-amber-200 flex items-start gap-2">
            <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span className="min-w-0">
              Complete Step 2 (Community Rules &amp; Swaps) first so your level upgrades in order.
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
            <button
              type="button"
              onClick={() => router.push("/academy/module-04")}
              className="w-full min-h-[44px] px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Completed — Continue to Step 4</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          ) : !hasStep2 && !isLoadingProgress ? (
            <Link
              href="/academy/module-02"
              className="w-full min-h-[44px] px-4 py-3 rounded-xl border border-slate-700 bg-slate-900 hover:border-slate-600 text-slate-100 font-semibold text-xs flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap"
            >
              <span>Complete Step 2 First</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Link>
          ) : (
            <button
              type="button"
              onClick={handleCompleteStep3}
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
            href="/mesh/escrow"
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-800 bg-slate-900 hover:border-slate-700 text-cyan-300 font-medium text-xs flex items-center justify-center gap-1.5 transition-colors duration-150 shrink-0 whitespace-nowrap"
          >
            <Wrench className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
            <span>Practice Tool · Escrow Vault</span>
          </Link>
        </div>
      </div>
    </PioneerAuthGate>
  );
}
