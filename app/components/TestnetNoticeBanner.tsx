// app/components/TestnetNoticeBanner.tsx
'use client';

import React from 'react';
import { ShieldAlert, ShieldCheck, Info, GraduationCap, Coins } from 'lucide-react';
import { useIsMainnet } from '@/context/RealmContext';
import { useLanguage } from '@/context/LanguageContext';
import LanguageSwitcher from '@/components/i18n/LanguageSwitcher';

interface TestnetNoticeBannerProps {
  initialIsMainnet?: boolean;
}

export function TestnetNoticeBanner({
  initialIsMainnet,
}: TestnetNoticeBannerProps = {}) {
  const isMainnet = useIsMainnet(initialIsMainnet);
  const { t } = useLanguage();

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
              <span className="truncate">{t('banner.mainnet.title')}</span>
            </div>
            <span className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 font-mono text-[10px] px-2 py-0.5 rounded-md bg-emerald-950/70 text-emerald-300 border border-emerald-800/70">
              <Coins className="w-3 h-3 shrink-0" />
              <span>{t('banner.mainnet.badge')}</span>
            </span>
          </div>

          {/* Row 2: Primary Transparency Explainer */}
          <p className="text-[11px] leading-snug text-slate-300">
            {t('banner.mainnet.body')}
          </p>

          {/* Row 3: Secondary Scope / Governance Note + Language Selector */}
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 text-[10px] text-slate-400 border-t border-slate-800 pt-1.5">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <Info className="w-3 h-3 text-emerald-400 shrink-0" />
              <span className="min-w-0 truncate">{t('banner.mainnet.footer')}</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="whitespace-nowrap font-mono text-emerald-300 font-semibold tracking-tight">
                {t('banner.mainnet.tag')}
              </span>
              <LanguageSwitcher variant="select" />
            </div>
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
            <span className="truncate">{t('banner.testnet.title')}</span>
          </div>
          <span className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 font-mono text-[10px] px-2 py-0.5 rounded-md bg-amber-950/70 text-amber-300 border border-amber-800/70">
            <GraduationCap className="w-3 h-3 shrink-0" />
            <span>{t('banner.testnet.badge')}</span>
          </span>
        </div>

        {/* Row 2: Primary Transparency Explainer */}
        <p className="text-[11px] leading-snug text-slate-300">
          {t('banner.testnet.body')}
        </p>

        {/* Row 3: Secondary Scope / Ledger Assurance + Language Selector */}
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 text-[10px] text-slate-400 border-t border-slate-800 pt-1.5">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <Info className="w-3 h-3 text-amber-400 shrink-0" />
            <span className="min-w-0 truncate">{t('banner.testnet.footer')}</span>
          </div>
          <LanguageSwitcher variant="select" />
        </div>
      </div>
    </aside>
  );
}
