"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft, Lock, MessageSquare, ShieldCheck } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { normalizeTierLevel } from "@/app/lib/governance/tierRbac";
import { getLaymanTierMeta } from "@/lib/governance/academyCurriculum";

export default function SeniorChatNode() {
  const { pioneer, isFounder } = useAuth();
  const tierLevel = normalizeTierLevel(pioneer?.tier ?? 1);
  const tierMeta = getLaymanTierMeta(tierLevel);
  const isAuthorized = Boolean(pioneer?.isAuthenticated) && (isFounder || tierLevel >= 4);

  return (
    <div className="w-full min-w-0 bg-slate-950 text-slate-100 pb-[calc(7.5rem+env(safe-area-inset-bottom))] space-y-4">
      <header className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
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
              Steward &amp; Elder Coordination
            </h1>
            <p className="text-[11px] font-mono text-slate-400 truncate">
              Level 4+ Network Steward &amp; Founding Elder Channel
            </p>
          </div>
        </div>
        <span className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 text-[10px] font-mono font-semibold ${tierMeta.badgeClass}`}>
          {tierMeta.badgeLabel}
        </span>
      </header>

      {!isAuthorized ? (
        <section className="rounded-2xl border border-amber-800/70 bg-amber-950/30 p-4 space-y-3 text-xs text-amber-200">
          <div className="flex items-center gap-2 font-semibold text-amber-300">
            <Lock className="w-4 h-4 shrink-0" />
            <span>Network Steward (Level 4+) Required</span>
          </div>
          <p className="text-slate-300 leading-relaxed">
            Sign in with Pi and complete Steps 1–3 in Pioneer Academy to unlock Steward &amp; Elder coordination channels.
          </p>
          <Link
            href="/academy"
            className="w-full min-h-[44px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center"
          >
            Go to Pioneer Academy
          </Link>
        </section>
      ) : (
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3.5 text-xs">
          <div className="flex items-center gap-2 text-emerald-300 font-semibold">
            <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>Clearance Verified for @{pioneer?.username || pioneer?.uid}</span>
          </div>
          <p className="text-slate-300 leading-relaxed">
            Peer-to-peer Steward chat relays are unified with the live Elders Help Chat and Web3 DAO Hub so every constitutional discussion and dispute review stays auditable.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Link
              href="/academy/elders-chat"
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5"
            >
              <MessageSquare className="w-4 h-4 shrink-0" />
              <span>Open Live Elders Chat</span>
            </Link>
            <Link
              href="/governance"
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-950 hover:border-cyan-600 text-cyan-300 font-semibold text-xs flex items-center justify-center"
            >
              <span>Open Web3 DAO Hub</span>
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}