// Location: app/academy/module-02/page.tsx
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
  Loader2,
  ArrowLeft,
  ArrowRight,
  Vote,
  CheckCircle2,
  AlertTriangle,
  Wrench,
  Coins,
} from "lucide-react";

const COMMUNITY_GROUPS = [
  { name: "Getting Started (Lvl 1)", share: "20%" },
  { name: "Members (Lvl 2)", share: "20%" },
  { name: "Builders (Lvl 3)", share: "20%" },
  { name: "Network Stewards (Lvl 4)", share: "20%" },
  { name: "Founding Elders (Lvl 5)", share: "20%" },
];

export default function Module02Governance() {
  const { pioneer, login, syncSessionFromServer } = useAuth();
  const router = useRouter();
  const [isSyncing, setIsSyncing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isCompleted, setIsCompleted] = useState(false);

  const loadProgress = useCallback(async () => {
    const uid = (pioneer?.uid || pioneer?.username || "").trim();
    if (!uid) return;

    try {
      const res = await fetch(
        `/api/academy/progress?uid=${encodeURIComponent(uid)}`,
        { cache: "no-store" }
      );
      if (!res.ok) return;
      const data = await res.json();
      const canonical = normalizeCompletedModuleList(
        data?.canonicalPhases ?? data?.completedModules
      );
      setIsCompleted(canonical.includes("MODULE_02"));
    } catch (err) {
      console.error("[MODULE_02] Failed to load progress:", err);
    }
  }, [pioneer?.uid, pioneer?.username]);

  useEffect(() => {
    loadProgress();
  }, [loadProgress]);

  const handleModuleCompletion = async () => {
    const identifier = (pioneer?.uid || pioneer?.username || "").trim();

    if (!identifier) {
      setErrorMessage("Please sign in with Pi before saving your progress.");
      return;
    }

    setIsSyncing(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const response = await commitModuleSignature(identifier, "MODULE_02");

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
          syncSessionFromServer(pioneer?.uid),
          loadProgress(),
          fetch(`/api/sorting-hat?uid=${encodeURIComponent(identifier)}`, {
            cache: "no-store",
          }),
        ]);

        const tierLabel = response.newTier
          ? getLaymanTierMeta(response.newTier).badgeLabel
          : "Lvl 3 · Builder";
        setStatusMessage(`Step 2 cleared! Your level is synced (${tierLabel}).`);
      } else {
        setErrorMessage(
          response.message || "Could not save Step 2 right now. Please try again."
        );
      }
    } catch (err: any) {
      console.error("[MESH-SCAN] Module 02 Execution Fault:", err);
      setErrorMessage("Network error while saving Step 2. Please try again.");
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
          <span className="shrink-0 whitespace-nowrap text-[11px] font-mono px-2.5 py-1 rounded-md bg-indigo-950/60 border border-indigo-800/70 text-indigo-300 font-semibold">
            Step 2 of 4
          </span>
        </div>

        {/* Header Card */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-mono font-semibold uppercase tracking-wider text-indigo-300">
                Step 2 · Community Rules &amp; Swaps
              </div>
              <h1 className="mt-1 text-base font-semibold text-slate-50">
                Fair Community Voting &amp; mBZR Swaps
              </h1>
            </div>
            <span
              className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 text-[10px] font-mono font-semibold ${
                isCompleted
                  ? "border-emerald-800/70 bg-emerald-950/60 text-emerald-300"
                  : "border-cyan-800/70 bg-cyan-950/60 text-cyan-300"
              }`}
            >
              {isCompleted ? "Completed" : "Current Step"}
            </span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            No single person or large holder can take over Bazaar Republic. Voting power is split evenly across 5 community levels, and everyday swaps follow a fixed rate.
          </p>
        </section>

        {/* 5 Equal Groups Card */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
          <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
            <Vote className="w-4 h-4 shrink-0" />
            <span>5 Equal Community Groups</span>
          </h2>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2 text-xs">
            {COMMUNITY_GROUPS.map((group) => (
              <div
                key={group.name}
                className="flex items-center justify-between gap-2"
              >
                <span className="text-slate-300 truncate">{group.name}</span>
                <span className="font-mono font-semibold text-cyan-300 tabular-nums shrink-0 whitespace-nowrap">
                  {group.share}
                </span>
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Major rule changes pass only when at least 4 of the 5 groups agree (80% support).
          </p>
        </section>

        {/* Fixed Swap Rate Card */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-2">
          <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
            <Coins className="w-4 h-4 shrink-0" />
            <span>Fixed Swap Rate</span>
          </h2>
          <p className="text-sm font-mono font-semibold text-slate-100 tabular-nums">
            1 Pi = 1 BZR = 1,000 mBZR
          </p>
          <p className="text-xs text-slate-400 leading-relaxed">
            This simple fixed unit makes small everyday payments easy to read and verify. Completing this step unlocks Builder access and Pi staking pools.
          </p>
        </section>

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
              onClick={() => router.push("/academy/module-03")}
              className="w-full min-h-[44px] px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Completed — Continue to Step 3</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleModuleCompletion}
              disabled={isSyncing}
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
            href="/governance"
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-800 bg-slate-900 hover:border-slate-700 text-cyan-300 font-medium text-xs flex items-center justify-center gap-1.5 transition-colors duration-150 shrink-0 whitespace-nowrap"
          >
            <Wrench className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
            <span>Practice Tool · Community Votes</span>
          </Link>
        </div>
      </div>
    </PioneerAuthGate>
  );
}
