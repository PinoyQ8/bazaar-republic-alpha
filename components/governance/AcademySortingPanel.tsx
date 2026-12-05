// Location: components/governance/AcademySortingPanel.tsx
"use client";

import React from "react";
import Link from "next/link";
import { RefreshCw, ShieldCheck, Lock, Sparkles, Server } from "lucide-react";
import { useSortingHat } from "@/hooks/useSortingHat";
import { SortingHatCard } from "@/components/governance/SortingHatCard";

interface AcademySortingPanelProps {
  pioneerUid?: string | null;
}

const ACADEMY_MODULES = [
  {
    href: "/academy/module-01",
    code: "MODULE 01",
    title: "Genesis Protocol & Identity",
    requirement: "Unlocks Tier 2 (TrustScore >= 60)",
  },
  {
    href: "/academy/module-02",
    code: "MODULE 02",
    title: "5-Tier Governance & DAO Architecture",
    requirement: "Advances toward Tier 3–4 eligibility",
  },
  {
    href: "/academy/module-03",
    code: "MODULE 03",
    title: "Adjudication, Reserves & Genesis Gate",
    requirement: "Required for Tier 5 Genesis Elder track",
  },
];

export function AcademySortingPanel({ pioneerUid }: AcademySortingPanelProps) {
  const { sorting, loading, error, refresh } = useSortingHat(pioneerUid);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-mono text-zinc-400">
          <Sparkles className="h-4 w-4 text-amber-400" />
          <span>SORTING HAT & ACTIVITY GATE</span>
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-mono text-zinc-200 transition hover:border-zinc-700 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>{loading ? "Syncing..." : "Re-Evaluate"}</span>
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-amber-800/60 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">
          {error}
        </div>
      )}

      <SortingHatCard result={sorting} />

      {/* Objective Telemetry Snapshot */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-xl border border-zinc-800/90 bg-zinc-950 p-3">
          <div className="text-[11px] font-mono text-zinc-400">MODULES</div>
          <div className="mt-1 text-lg font-semibold text-white">
            {sorting.completedModules ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-zinc-800/90 bg-zinc-950 p-3">
          <div className="text-[11px] font-mono text-zinc-400">TRUST SCORE</div>
          <div className="mt-1 text-lg font-semibold text-white">
            {sorting.trustScore ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-zinc-800/90 bg-zinc-950 p-3">
          <div className="text-[11px] font-mono text-zinc-400">UPTIME SHIELD</div>
          <div className="mt-1 text-lg font-semibold text-white">
            {sorting.uptimeShield ?? 0}%
          </div>
        </div>
        <div className="rounded-xl border border-zinc-800/90 bg-zinc-950 p-3">
          <div className="text-[11px] font-mono text-zinc-400">STAKED PI</div>
          <div className="mt-1 text-lg font-semibold text-white">
            {sorting.stakedPi ?? 0}
          </div>
        </div>
      </div>

      {/* Curriculum & SoloHost Node Links */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs font-mono text-zinc-400">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            CURRICULUM PATHWAYS
          </span>
          <Link
            href="/mesh/node"
            className="inline-flex items-center gap-1 text-cyan-400 hover:underline"
          >
            <Server className="h-3.5 w-3.5" />
            <span>/mesh/node</span>
          </Link>
        </div>

        <div className="grid gap-2.5">
          {ACADEMY_MODULES.map((mod) => (
            <Link
              key={mod.href}
              href={mod.href}
              className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/80 p-3 transition hover:border-zinc-700 hover:bg-zinc-900/70"
            >
              <div>
                <div className="text-[11px] font-mono text-amber-400">
                  {mod.code}
                </div>
                <div className="text-sm font-medium text-white">
                  {mod.title}
                </div>
                <div className="text-xs text-zinc-400">{mod.requirement}</div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-mono text-zinc-300">
                {sorting.sortingStatus === "UNSORTED" ? (
                  <>
                    <Lock className="h-3 w-3 text-amber-400" />
                    <span>Unlock</span>
                  </>
                ) : (
                  <span>Open</span>
                )}
              </span>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}