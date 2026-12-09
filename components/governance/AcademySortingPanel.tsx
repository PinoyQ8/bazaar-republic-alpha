// Location: components/governance/AcademySortingPanel.tsx
"use client";

import React from "react";
import Link from "next/link";
import {
  RefreshCw,
  CheckCircle2,
  Lock,
  Sparkles,
  Server,
  ArrowRight,
  GraduationCap,
} from "lucide-react";
import { useSortingHat } from "@/hooks/useSortingHat";
import { SortingHatCard } from "@/components/governance/SortingHatCard";
import {
  ACADEMY_PHASES,
  getAcademyStepStatuses,
  getLaymanChamberLabel,
  getLaymanStepStatusLabel,
  getLaymanTierMeta,
  normalizeCompletedModuleList,
  TOTAL_ACADEMY_PHASES,
} from "@/lib/governance/academyCurriculum";

interface AcademySortingPanelProps {
  pioneerUid?: string | null;
}

export function AcademySortingPanel({ pioneerUid }: AcademySortingPanelProps) {
  const { sorting, loading, error, refresh } = useSortingHat(pioneerUid);

  const completedKeys = normalizeCompletedModuleList(sorting.completedModuleKeys);
  const { statuses, completedCount } = getAcademyStepStatuses(completedKeys);
  const resolvedCount = Math.max(
    completedCount,
    Math.min(TOTAL_ACADEMY_PHASES, Number(sorting.completedModules ?? 0))
  );
  const progressPct = Math.round((resolvedCount / TOTAL_ACADEMY_PHASES) * 100);
  const effectiveTier =
    sorting.tierLevel > 0 ? sorting.tierLevel : sorting.storedTier || 1;
  const tierMeta = getLaymanTierMeta(effectiveTier);
  const chamberLabel = getLaymanChamberLabel(sorting.storedChamber);

  return (
    <div className="w-full min-w-0 space-y-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 text-xs font-mono text-slate-300">
          <Sparkles className="h-4 w-4 text-amber-400 shrink-0" />
          <span className="truncate font-semibold uppercase tracking-wider">
            Your Level &amp; Progress
          </span>
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={loading}
          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-mono text-slate-200 transition-colors duration-150 hover:border-slate-700 disabled:opacity-50 shrink-0 whitespace-nowrap cursor-pointer"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 shrink-0 ${
              loading ? "animate-spin motion-reduce:animate-none" : ""
            }`}
          />
          <span>{loading ? "Syncing..." : "Refresh"}</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-amber-800/70 bg-amber-950/40 px-3 py-2.5 text-xs text-amber-200 break-words">
          {error}
        </div>
      )}

      <SortingHatCard result={sorting} />

      {/* Tier + Progress Summary */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="block text-[11px] font-mono text-slate-400">
              Community Group
            </span>
            <span className="block text-xs font-semibold text-slate-100 truncate">
              {chamberLabel}
            </span>
          </div>
          <span
            className={`shrink-0 whitespace-nowrap rounded-md border px-2.5 py-1 text-[11px] font-mono font-semibold ${tierMeta.badgeClass}`}
          >
            {tierMeta.badgeLabel}
          </span>
        </div>

        {/* 4-Step Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-200">
              Academy Progress
            </span>
            <span className="font-mono font-semibold text-emerald-300 tabular-nums shrink-0 whitespace-nowrap">
              {resolvedCount} of {TOTAL_ACADEMY_PHASES} Steps Cleared
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Academy steps completed"
            aria-valuenow={resolvedCount}
            aria-valuemin={0}
            aria-valuemax={TOTAL_ACADEMY_PHASES}
            className="h-2 w-full rounded-full bg-slate-950 border border-slate-800 overflow-hidden"
          >
            <div
              className="h-full bg-emerald-500 transition-all duration-200 motion-reduce:transition-none"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Pioneer Stats */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <div className="text-[10px] font-mono text-slate-400 truncate">
              STEPS DONE
            </div>
            <div className="mt-1 text-base font-semibold text-slate-50 tabular-nums">
              {resolvedCount} / {TOTAL_ACADEMY_PHASES}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <div className="text-[10px] font-mono text-slate-400 truncate">
              TRUST SCORE
            </div>
            <div className="mt-1 text-base font-semibold text-slate-50 tabular-nums">
              {Math.round(Number(sorting.trustScore ?? 0))}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <div className="text-[10px] font-mono text-slate-400 truncate">
              UPTIME
            </div>
            <div className="mt-1 text-base font-semibold text-slate-50 tabular-nums">
              {Math.round(Number(sorting.uptimeShield ?? 0))}%
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <div className="text-[10px] font-mono text-slate-400 truncate">
              STAKED PI
            </div>
            <div className="mt-1 text-base font-semibold text-slate-50 tabular-nums">
              {Number(sorting.stakedPi ?? 0)}
            </div>
          </div>
        </div>
      </section>

      {/* 4-Phase Curriculum Cards */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 text-xs font-mono text-slate-400">
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <GraduationCap className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
            <span className="truncate uppercase tracking-wider text-slate-300 font-semibold">
              4-Step Academy Path
            </span>
          </span>
          <Link
            href="/mesh/node"
            className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-slate-800 bg-slate-900 px-3 text-cyan-300 hover:border-slate-700 hover:text-cyan-200 shrink-0 whitespace-nowrap"
          >
            <Server className="h-3.5 w-3.5 shrink-0" />
            <span>Node Monitor</span>
          </Link>
        </div>

        <div className="grid gap-2.5">
          {ACADEMY_PHASES.map((phase) => {
            const stepStatus = statuses[phase.moduleKey];
            const isCompleted = stepStatus === "COMPLETED";
            const isCurrent = stepStatus === "CURRENT";
            const isLocked = stepStatus === "LOCKED";
            const statusLabel = getLaymanStepStatusLabel(stepStatus);

            const badgeClass = isCompleted
              ? "border-emerald-800/70 bg-emerald-950/60 text-emerald-300"
              : isCurrent
              ? "border-cyan-800/70 bg-cyan-950/60 text-cyan-300"
              : "border-slate-800 bg-slate-950 text-slate-400";

            return (
              <Link
                key={phase.moduleKey}
                href={phase.primaryRoute}
                className={`min-h-[56px] flex items-center justify-between gap-3 rounded-2xl border p-3.5 transition-colors duration-150 ${
                  isCurrent
                    ? "border-emerald-700/70 bg-slate-900 hover:border-emerald-600"
                    : "border-slate-800 bg-slate-900/70 hover:border-slate-700"
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
                    <span className="text-emerald-300 font-semibold shrink-0 whitespace-nowrap">
                      {phase.shortStepLabel}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">
                      Unlocks {phase.unlocksTierLabel}
                    </span>
                  </div>
                  <div className="mt-0.5 text-sm font-semibold text-slate-100 truncate">
                    {phase.title}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-400 truncate">
                    {isLocked ? phase.lockRequirement : phase.subtitle}
                  </div>
                </div>

                <span
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-mono font-semibold shrink-0 whitespace-nowrap ${badgeClass}`}
                >
                  {isCompleted ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  ) : isLocked ? (
                    <Lock className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                  ) : (
                    <ArrowRight className="h-3.5 w-3.5 text-cyan-300 shrink-0" />
                  )}
                  <span>{statusLabel}</span>
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
