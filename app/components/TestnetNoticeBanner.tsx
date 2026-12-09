// app/components/TestnetNoticeBanner.tsx
'use client';

import React from 'react';
import { ShieldAlert, Info, GraduationCap } from 'lucide-react';

export function TestnetNoticeBanner() {
  const isSandbox = process.env.NEXT_PUBLIC_PI_SANDBOX !== 'false';

  if (!isSandbox) return null;

  return (
    <aside
      aria-label="Testnet Notice"
      className="w-full bg-slate-900 border-b border-amber-800/60 px-3 sm:px-4 py-2.5"
    >
      <div className="w-full flex flex-col gap-1.5">
        {/* Row 1: Status & Mode Tag */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 text-amber-300 font-mono font-semibold text-[11px] uppercase tracking-wider">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="truncate">MESH Academy Active</span>
          </div>
          <span className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 font-mono text-[10px] px-2 py-0.5 rounded-md bg-amber-950/70 text-amber-300 border border-amber-800/70">
            <GraduationCap className="w-3 h-3 shrink-0" />
            <span>Sandbox Mode</span>
          </span>
        </div>

        {/* Row 2: Primary Transparency Explainer */}
        <p className="text-[11px] leading-snug text-slate-300">
          All wallet balances, swap operations, and gas burns operate strictly with{' '}
          <span className="font-mono font-semibold text-amber-300">Academy Test-Pi</span>{' '}
          (0 economic value).
        </p>

        {/* Row 3: Secondary Scope / Ledger Assurance */}
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[10px] text-slate-400 border-t border-slate-800 pt-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <Info className="w-3 h-3 text-amber-400 shrink-0" />
            <span className="min-w-0">Mainnet & Bazaar Republic tabs are sandbox simulations</span>
          </div>
          <span className="shrink-0 whitespace-nowrap font-mono text-amber-300 font-semibold tracking-tight">
            ZERO LIVE ASSETS
          </span>
        </div>
      </div>
    </aside>
  );
}
