"use client";

import React from "react";
import { SortingHatResult } from "@/lib/governance/sortingHat";

interface SortingHatCardProps {
  result: SortingHatResult;
  onStartActivity?: () => void;
}

export function SortingHatCard({ result, onStartActivity }: SortingHatCardProps) {
  const isUnsorted = result.sortingStatus === "UNSORTED";
  const isQuarantined = result.sortingStatus === "QUARANTINED";

  const badgeClass = isQuarantined
    ? "bg-red-950/70 text-red-300 border-red-700/60"
    : isUnsorted
    ? "bg-amber-950/70 text-amber-300 border-amber-700/60"
    : "bg-emerald-950/70 text-emerald-300 border-emerald-700/60";

  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-950/90 p-4 text-zinc-100 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
            MESH Sorting Hat
          </p>
          <h3 className="text-base font-semibold text-white">
            {isUnsorted
              ? "Awaiting Minimum Activity"
              : `${result.tierLabel} · ${result.assignedRole}`}
          </h3>
        </div>
        <span
          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-mono font-medium ${badgeClass}`}
        >
          {result.sortingStatus}
        </span>
      </div>

      <p className="mt-2.5 text-xs leading-relaxed text-zinc-300">
        {result.gateReason}
      </p>

      <div className="mt-3 rounded-lg border border-zinc-800/80 bg-zinc-900/70 p-2.5 text-xs text-zinc-400">
        <span className="font-medium text-zinc-200">Next step: </span>
        {result.nextStep}
      </div>

      {isUnsorted && onStartActivity && (
        <button
          type="button"
          onClick={onStartActivity}
          className="mt-3 w-full rounded-lg bg-amber-500 px-3 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400"
        >
          Complete Minimum Activity Gate
        </button>
      )}
    </section>
  );
}