// Location: components/governance/SortingHatCard.tsx
"use client";

import React from "react";
import { SortingHatResult } from "@/lib/governance/sortingHat";
import {
  getLaymanGateGuidance,
  getLaymanRoleLabel,
  getLaymanSortingStatusLabel,
  getLaymanTierMeta,
  TOTAL_ACADEMY_PHASES,
} from "@/lib/governance/academyCurriculum";

interface SortingHatCardProps {
  result: SortingHatResult & {
    completedModules?: number;
    trustScore?: number;
    stakedPi?: number;
    uptimeShield?: number;
    storedTier?: string;
    storedChamber?: string;
  };
  onStartActivity?: () => void;
}

export function SortingHatCard({ result, onStartActivity }: SortingHatCardProps) {
  const isUnsorted = result.sortingStatus === "UNSORTED";
  const isQuarantined = result.sortingStatus === "QUARANTINED";

  const effectiveTierInput =
    result.tierLevel > 0 ? result.tierLevel : result.storedTier || 1;
  const tierMeta = getLaymanTierMeta(effectiveTierInput);
  const roleLabel = getLaymanRoleLabel(result.assignedRole);
  const statusLabel = getLaymanSortingStatusLabel(result.sortingStatus);
  const completedCount = Math.max(
    0,
    Math.min(TOTAL_ACADEMY_PHASES, Number(result.completedModules ?? 0))
  );
  const guidance = getLaymanGateGuidance({
    sortingStatus: result.sortingStatus,
    completedCount,
    trustScore: result.trustScore,
    stakedPi: result.stakedPi,
    uptimeShield: result.uptimeShield,
    isAuthenticated: result.uid !== "anonymous_visitor" && Boolean(result.uid),
  });

  const badgeClass = isQuarantined
    ? "bg-rose-950/70 text-rose-300 border-rose-800/70"
    : isUnsorted
    ? "bg-amber-950/70 text-amber-300 border-amber-800/70"
    : "bg-emerald-950/70 text-emerald-300 border-emerald-800/70";

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-slate-100">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-mono uppercase tracking-wider text-slate-400 truncate">
            Pioneer Level &amp; Standing
          </p>
          <h3 className="mt-0.5 text-sm sm:text-base font-semibold text-slate-50 truncate">
            {isUnsorted ? "Getting Started" : tierMeta.badgeLabel}
          </h3>
          <p className="mt-0.5 text-xs text-cyan-300 truncate">{roleLabel}</p>
        </div>
        <span
          className={`shrink-0 whitespace-nowrap rounded-md border px-2.5 py-1 text-[11px] font-mono font-semibold ${badgeClass}`}
        >
          {statusLabel}
        </span>
      </div>

      <p className="mt-2.5 text-xs leading-relaxed text-slate-300">
        {guidance.headline}
      </p>

      <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950 p-2.5 text-xs text-slate-300 leading-snug">
        <span className="font-semibold text-slate-100">Next step: </span>
        {guidance.nextAction}
      </div>

      {isUnsorted && onStartActivity && (
        <button
          type="button"
          onClick={onStartActivity}
          className="mt-3 w-full min-h-[44px] rounded-xl bg-amber-500 px-3 py-2.5 text-xs font-semibold text-slate-950 transition-colors duration-150 hover:bg-amber-400 shrink-0 whitespace-nowrap cursor-pointer"
        >
          Start Step 1
        </button>
      )}
    </section>
  );
}
