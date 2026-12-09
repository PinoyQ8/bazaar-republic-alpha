"use client";

import React from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { getLaymanTierMeta } from "@/lib/governance/academyCurriculum";
import { Activity, ArrowLeft } from "lucide-react";

const GOVERNANCE_TIERS = [
  { tier: "BAZAAR_FOUNDER", label: "Founding Council", weight: "20% + 72h Hold", role: "Constitutional Oversight" },
  { tier: "GENESIS", label: "Founding Elders (Lvl 5)", weight: "20%", role: "5-Elder Review & Stewardship" },
  { tier: "MESH_GUARDIAN", label: "Network Stewards (Lvl 4)", weight: "20%", role: "Node Uptime & Validation" },
  { tier: "ACADEMY_CORE", label: "Builders & Sellers (Lvl 2–3)", weight: "20%", role: "Commerce, Staking & Proposals" },
  { tier: "CITIZEN", label: "Community Members (Lvl 1)", weight: "20%", role: "Everyday Governance Participation" },
];

export default function DaoArchitectureModule() {
  const { pioneer, isHydrated } = useAuth();

  if (isHydrated === false) {
    return (
      <div className="w-full p-4 py-12 bg-slate-950 flex items-center justify-center font-mono">
        <p className="text-emerald-400 text-xs uppercase tracking-wider">
          Loading community rules...
        </p>
      </div>
    );
  }

  const currentUsername = pioneer?.username || "Pioneer";
  const currentTier = pioneer?.tier || "CITIZEN";
  const tierMeta = getLaymanTierMeta(currentTier);
  const currentTrustScore = pioneer?.trustScore ?? 0;
  const currentStatus = pioneer?.status || "ACTIVE";

  return (
    <div className="w-full min-w-0 pb-[calc(7.5rem+env(safe-area-inset-bottom))] bg-slate-950 text-slate-100 space-y-4">
      <div className="border-b border-slate-800 pb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/academy"
            aria-label="Back to Academy"
            className="min-h-[44px] min-w-[44px] shrink-0 rounded-xl border border-slate-800 bg-slate-900 hover:border-slate-700 text-slate-300 hover:text-cyan-300 inline-flex items-center justify-center transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-semibold text-slate-50 truncate">
              Community Voting Architecture
            </h1>
            <p className="text-[11px] font-mono text-slate-400">
              5 Equal Chambers · 80% Ratification
            </p>
          </div>
        </div>
        <span className="shrink-0 whitespace-nowrap text-[10px] font-mono text-emerald-300 border border-emerald-800/70 px-2 py-1 rounded-md bg-emerald-950/60">
          LIVE
        </span>
      </div>

      {/* Live Account Snapshot */}
      <section className="p-4 bg-slate-900 border border-slate-800 rounded-2xl">
        <h2 className="text-[10px] font-mono text-emerald-400 uppercase tracking-wider mb-3 flex items-center gap-1.5">
          <Activity className="w-3.5 h-3.5 shrink-0" /> Your Governance Standing
        </h2>
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <p className="text-[10px] font-mono text-slate-400 uppercase mb-0.5">Account</p>
            <p className="font-mono font-semibold text-slate-100 truncate">@{currentUsername}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <p className="text-[10px] font-mono text-slate-400 uppercase mb-0.5">Current Level</p>
            <p className="font-mono font-semibold text-emerald-300 truncate">{tierMeta.badgeLabel}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <p className="text-[10px] font-mono text-slate-400 uppercase mb-0.5">Trust Score</p>
            <p className="font-mono font-semibold text-cyan-300 tabular-nums">{currentTrustScore}/100</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <p className="text-[10px] font-mono text-slate-400 uppercase mb-0.5">Status</p>
            <p className="font-mono font-semibold text-emerald-300 truncate">{currentStatus}</p>
          </div>
        </div>
      </section>

      {/* 5-Chamber Governance */}
      <section className="p-4 bg-slate-900 border border-slate-800 rounded-2xl space-y-3">
        <h2 className="text-emerald-300 font-mono font-semibold text-xs tracking-wider uppercase border-b border-slate-800 pb-2">
          5-Chamber Voting Split
        </h2>
        <div className="space-y-2">
          {GOVERNANCE_TIERS.map((item) => {
            const isSelected = currentTier === item.tier;
            return (
              <div
                key={item.tier}
                className={`flex justify-between items-center gap-2 text-xs p-3 rounded-xl border transition-colors ${
                  isSelected
                    ? "bg-emerald-950/50 border-emerald-700"
                    : "bg-slate-950 border-slate-800 text-slate-300"
                }`}
              >
                <div className="min-w-0">
                  <div className={`font-semibold truncate ${isSelected ? "text-emerald-300" : "text-slate-100"}`}>
                    {item.label}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">{item.role}</div>
                </div>
                <span className="shrink-0 whitespace-nowrap font-mono text-xs font-semibold text-cyan-300 tabular-nums">
                  {item.weight}
                </span>
              </div>
            );
          })}
        </div>
        <p className="text-xs text-slate-400 pt-2 border-t border-slate-800 leading-relaxed">
          Every proposal first clears its home group (Stage 1), then needs at least 4 of 5 groups (80%) for global ratification (Stage 2).
        </p>
      </section>

      {/* Protocol Anchors */}
      <section className="p-4 bg-slate-900 border border-slate-800 rounded-2xl space-y-3">
        <h2 className="text-emerald-300 font-mono font-semibold text-xs tracking-wider uppercase border-b border-slate-800 pb-2">
          Core Community Rules
        </h2>
        <div className="space-y-2.5 text-xs">
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
            <h3 className="text-slate-100 font-semibold mb-1">Uptime Shield (85% Floor / 90% Target)</h3>
            <p className="text-slate-400 leading-relaxed">
              Keep your node online at 90%+ for steady standing. Voting pauses below 85% until healthy again.
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
            <h3 className="text-slate-100 font-semibold mb-1">Fixed Conversion Rate</h3>
            <p className="text-amber-300 font-mono font-semibold mb-1">1 Pi = 1 BZR = 1,000 mBZR</p>
            <p className="text-slate-400 leading-relaxed">
              Predictable 1:1,000 unit accounting across marketplace and staking flows.
            </p>
          </div>
        </div>
      </section>

      {/* Navigation */}
      <div className="flex flex-col gap-2">
        <Link
          href="/governance"
          className="w-full min-h-[44px] py-3 px-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold rounded-xl flex items-center justify-center transition-colors shrink-0 whitespace-nowrap"
        >
          Open Web3 DAO Hub
        </Link>
        <Link
          href="/academy"
          className="w-full min-h-[44px] py-3 px-4 bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-200 text-xs font-semibold rounded-xl flex items-center justify-center transition-colors shrink-0 whitespace-nowrap"
        >
          Back to Academy
        </Link>
      </div>
    </div>
  );
}