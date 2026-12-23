// app/components/TestnetNoticeBanner.tsx
'use client';

import React, { useEffect, useState } from 'react';
import { ShieldAlert, ShieldCheck, Info, GraduationCap, Coins } from 'lucide-react';
import { isMainnetHost, isTestnetHost } from '@/lib/pi/piClientEnv';

export function TestnetNoticeBanner() {
  const [isMainnet, setIsMainnet] = useState<boolean>(
    () => process.env.NEXT_PUBLIC_PI_SANDBOX === 'false'
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const host = window.location.hostname;
    if (isMainnetHost(host)) {
      setIsMainnet(true);
    } else if (isTestnetHost(host)) {
      setIsMainnet(false);
    }
  }, []);

  if (isMainnet) {
    return (
      <aside
        aria-label="Mainnet Microtransaction Testing Notice"
        className="w-full bg-slate-900 border-b border-emerald-800/70 px-3 sm:px-4 py-2.5"
      >
        <div className="w-full flex flex-col gap-1.5">
          {/* Row 1: Status & Mode Tag */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0 text-emerald-300 font-mono font-semibold text-[11px] uppercase tracking-wider">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="truncate">
                Mainnet Live Microtransaction Testing: 0.1 Pi (Escrow &amp; Staking)
              </span>
            </div>
            <span className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 font-mono text-[10px] px-2 py-0.5 rounded-md bg-emerald-950/70 text-emerald-300 border border-emerald-800/70">
              <Coins className="w-3 h-3 shrink-0" />
              <span>0.1 Pi Live</span>
            </span>
          </div>

          {/* Row 2: Primary Transparency Explainer */}
          <p className="text-[11px] leading-snug text-slate-300">
            Bazaar Republic Mainnet is currently testing{' '}
            <span className="font-mono font-semibold text-emerald-300">0.1 Pi</span>{' '}
            microtransactions for escrow &amp; staking. Academy Testnet remains at{' '}
            <span className="font-mono font-semibold text-amber-300">1 Test-Pi</span>.
          </p>

          {/* Row 3: Secondary Scope / Governance Note */}
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[10px] text-slate-400 border-t border-slate-800 pt-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <Info className="w-3 h-3 text-emerald-400 shrink-0" />
              <span className="min-w-0">
                Production Mainnet · Standard governance cooldowns active (T1–T5: 28d–3d; Founder: 0)
              </span>
            </div>
            <span className="shrink-0 whitespace-nowrap font-mono text-emerald-300 font-semibold tracking-tight">
              NATIVE PI ONLY
            </span>
          </div>
        </div>
      </aside>
    );
  }

  return (
    <aside
      aria-label="Testnet Academy Sandbox Notice"
      className="w-full bg-slate-900 border-b border-amber-800/60 px-3 sm:px-4 py-2.5"
    >
      <div className="w-full flex flex-col gap-1.5">
        {/* Row 1: Status & Mode Tag */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 text-amber-300 font-mono font-semibold text-[11px] uppercase tracking-wider">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="truncate">
              Academy Sandbox: 1 Test-Pi · Enhanced Governance Cooldowns (1–5 min)
            </span>
          </div>
          <span className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 font-mono text-[10px] px-2 py-0.5 rounded-md bg-amber-950/70 text-amber-300 border border-amber-800/70">
            <GraduationCap className="w-3 h-3 shrink-0" />
            <span>Sandbox Mode</span>
          </span>
        </div>

        {/* Row 2: Primary Transparency Explainer */}
        <p className="text-[11px] leading-snug text-slate-300">
          Academy Testnet operates at{' '}
          <span className="font-mono font-semibold text-amber-300">1 Test-Pi</span>{' '}
          (0 economic value) with enhanced governance cooldowns (T1–T5: 5m–1m; Founder: none).
          Mainnet is live-testing{' '}
          <span className="font-mono font-semibold text-emerald-300">0.1 Pi</span>{' '}
          microtransactions for escrow &amp; staking.
        </p>

        {/* Row 3: Secondary Scope / Ledger Assurance */}
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[10px] text-slate-400 border-t border-slate-800 pt-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <Info className="w-3 h-3 text-amber-400 shrink-0" />
            <span className="min-w-0">
              All Testnet wallet balances, swaps, and governance drills use Test-Pi
            </span>
          </div>
          <span className="shrink-0 whitespace-nowrap font-mono text-amber-300 font-semibold tracking-tight">
            ZERO LIVE ASSETS
          </span>
        </div>
      </div>
    </aside>
  );
}
