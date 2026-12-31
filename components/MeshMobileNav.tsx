// Location: components/MeshMobileNav.tsx
'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu, X, Home, ShoppingBag, Store, Activity, ArrowRight, Shield, Coins } from 'lucide-react';
import { useIsMainnet } from '@/context/RealmContext';
import { useLanguage } from '@/context/LanguageContext';
import LanguageSwitcher from '@/components/i18n/LanguageSwitcher';
import PioneerThemeSwitcher from '@/components/theme/PioneerThemeSwitcher';
import type { TranslationKey } from '@/lib/i18n/translations';

const DRAWER_LINKS: ReadonlyArray<{
  href: string;
  labelKey: TranslationKey;
  descKey: TranslationKey;
  accent: string;
}> = [
  { href: '/mesh', labelKey: 'nav.link.mesh', descKey: 'nav.link.meshDesc', accent: 'text-emerald-300' },
  { href: '/dashboard/marketplace', labelKey: 'nav.link.marketplace', descKey: 'nav.link.marketplaceDesc', accent: 'text-emerald-300' },
  { href: '/mesh/node', labelKey: 'nav.link.seller', descKey: 'nav.link.sellerDesc', accent: 'text-cyan-300' },
  { href: '/mesh/escrow', labelKey: 'nav.link.escrow', descKey: 'nav.link.escrowDesc', accent: 'text-cyan-300' },
  { href: '/dashboard', labelKey: 'nav.link.dashboard', descKey: 'nav.link.dashboardDesc', accent: 'text-amber-300' },
  { href: '/explorer', labelKey: 'nav.link.explorer', descKey: 'nav.link.explorerDesc', accent: 'text-amber-300' },
  { href: '/demo/test-lab', labelKey: 'nav.link.testLab', descKey: 'nav.link.testLabDesc', accent: 'text-amber-300' },
  { href: '/academy', labelKey: 'nav.link.academy', descKey: 'nav.link.academyDesc', accent: 'text-emerald-300' },
  { href: '/governance', labelKey: 'nav.link.governance', descKey: 'nav.link.governanceDesc', accent: 'text-cyan-300' },
  { href: '/menu', labelKey: 'nav.link.menu', descKey: 'nav.link.menuDesc', accent: 'text-slate-200' },
];

interface MeshMobileNavProps {
  initialIsMainnet?: boolean;
}

export default function MeshMobileNav({
  initialIsMainnet,
}: MeshMobileNavProps = {}) {
  const pathname = usePathname();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const isMainnet = useIsMainnet(initialIsMainnet);
  const { t } = useLanguage();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isDrawerOpen) {
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') {
          dialog.showModal();
        } else {
          dialog.setAttribute('open', '');
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isDrawerOpen]);

  const closeDrawer = () => setIsDrawerOpen(false);
  const toggleDrawer = () => setIsDrawerOpen((prev) => !prev);
  const isActive = (path: string) =>
    pathname === path || (path !== '/dashboard' && pathname?.startsWith(path));

  return (
    <>
      <dialog
        ref={dialogRef}
        id="mesh-command-drawer"
        aria-labelledby="mesh-command-title"
        onCancel={(e) => {
          e.preventDefault();
          closeDrawer();
        }}
        onClose={closeDrawer}
        onClick={(e) => {
          if (sheetRef.current && !sheetRef.current.contains(e.target as Node)) {
            closeDrawer();
          }
        }}
        className="fixed inset-0 m-0 h-dvh w-full max-h-none max-w-none bg-transparent p-0 text-slate-100 backdrop:bg-slate-950/80 open:flex open:items-end open:justify-center"
      >
        <div
          ref={sheetRef}
          className="w-full max-w-lg rounded-t-2xl border-t sm:border border-slate-800 bg-slate-950 px-4 pt-4 pb-[max(3.25rem,calc(1.25rem+env(safe-area-inset-bottom)))] max-h-[85dvh] overflow-y-auto overscroll-contain"
        >
          <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-800">
            <div className="flex items-center gap-2 min-w-0">
              <h2
                id="mesh-command-title"
                className="font-mono text-xs font-semibold text-amber-300 uppercase tracking-wider flex items-center gap-1.5 min-w-0 truncate"
              >
                <Shield className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                <span className="truncate">{t('nav.drawerTitle')}</span>
              </h2>
              <span
                className={`shrink-0 whitespace-nowrap inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                  isMainnet
                    ? 'border-emerald-700/80 bg-emerald-950/70 text-emerald-300'
                    : 'border-amber-700/80 bg-amber-950/70 text-amber-300'
                }`}
              >
                <Coins className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                <span>{isMainnet ? 'Mainnet · 0.1 Pi' : 'Testnet · 1 Test-Pi'}</span>
              </span>
            </div>
            <button
              type="button"
              onClick={closeDrawer}
              aria-label="Close navigation menu"
              className="shrink-0 min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-100 hover:border-slate-700 transition-colors duration-150 cursor-pointer"
            >
              <X className="w-5 h-5 shrink-0" strokeWidth={1.75} />
            </button>
          </div>

          <LanguageSwitcher variant="grid" className="mb-2.5" />
          <PioneerThemeSwitcher variant="drawer" className="mb-3" />

          <div
            className={`mb-3 rounded-xl border px-3 py-2 font-mono text-[11px] leading-snug ${
              isMainnet
                ? 'border-emerald-800/60 bg-emerald-950/25 text-emerald-200'
                : 'border-amber-800/60 bg-amber-950/25 text-amber-200'
            }`}
          >
            {isMainnet ? t('banner.mainnet.title') : t('banner.testnet.title')}
          </div>

          <div className="flex flex-col gap-2">
            {DRAWER_LINKS.map((item) => {
              const active = isActive(item.href);
              const description =
                item.href === '/academy' && isMainnet
                  ? t('nav.link.academyReadOnly')
                  : t(item.descKey);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={closeDrawer}
                  aria-current={active ? 'page' : undefined}
                  className={`min-h-12 px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 transition-colors duration-150 ${
                    active
                      ? 'bg-slate-900 border-slate-700 text-slate-50'
                      : 'bg-slate-900/60 border-slate-800 text-slate-200 hover:bg-slate-900 hover:border-slate-700'
                  }`}
                >
                  <div className="min-w-0">
                    <div className={`text-sm font-medium truncate ${active ? item.accent : 'text-slate-100'}`}>
                      {t(item.labelKey)}
                    </div>
                    <div className="text-xs text-slate-400 truncate">
                      {description}
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 shrink-0 text-slate-500 rtl:rotate-180" strokeWidth={1.75} />
                </Link>
              );
            })}
          </div>
        </div>
      </dialog>

      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-0 inset-x-0 z-40 border-t border-slate-800 bg-slate-950 pb-[max(2.75rem,env(safe-area-inset-bottom))]"
      >
        <div className="grid grid-cols-5 gap-1 max-w-lg mx-auto px-2 pt-1.5 pb-1">
          <Link
            href="/dashboard/marketplace"
            onClick={closeDrawer}
            aria-current={isActive('/dashboard/marketplace') && !isDrawerOpen ? 'page' : undefined}
            className={`min-h-11 min-w-0 rounded-lg px-1 py-1 flex flex-col items-center justify-center gap-0.5 transition-colors duration-150 ${
              isActive('/dashboard/marketplace') && !isDrawerOpen
                ? 'bg-slate-900 text-emerald-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ShoppingBag className="w-4.5 h-4.5 shrink-0" strokeWidth={1.75} />
            <span className="font-mono text-[11px] uppercase tracking-tight max-w-full truncate whitespace-nowrap">{t('nav.market')}</span>
          </Link>

          <Link
            href="/mesh/node"
            onClick={closeDrawer}
            aria-current={isActive('/mesh/node') && !isDrawerOpen ? 'page' : undefined}
            className={`min-h-11 min-w-0 rounded-lg px-1 py-1 flex flex-col items-center justify-center gap-0.5 transition-colors duration-150 ${
              isActive('/mesh/node') && !isDrawerOpen
                ? 'bg-slate-900 text-cyan-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Store className="w-4.5 h-4.5 shrink-0" strokeWidth={1.75} />
            <span className="font-mono text-[11px] uppercase tracking-tight max-w-full truncate whitespace-nowrap">{t('nav.seller')}</span>
          </Link>

          <Link
            href="/mesh/escrow"
            onClick={closeDrawer}
            aria-current={isActive('/mesh/escrow') && !isDrawerOpen ? 'page' : undefined}
            className={`min-h-11 min-w-0 rounded-lg px-1 py-1 flex flex-col items-center justify-center gap-0.5 transition-colors duration-150 ${
              isActive('/mesh/escrow') && !isDrawerOpen
                ? 'bg-slate-900 text-cyan-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Activity className="w-4.5 h-4.5 shrink-0" strokeWidth={1.75} />
            <span className="font-mono text-[11px] uppercase tracking-tight max-w-full truncate whitespace-nowrap">{t('nav.escrow')}</span>
          </Link>

          <Link
            href="/dashboard"
            onClick={closeDrawer}
            aria-current={isActive('/dashboard') && !isDrawerOpen ? 'page' : undefined}
            className={`min-h-11 min-w-0 rounded-lg px-1 py-1 flex flex-col items-center justify-center gap-0.5 transition-colors duration-150 ${
              isActive('/dashboard') && !isDrawerOpen
                ? 'bg-slate-900 text-amber-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Home className="w-4.5 h-4.5 shrink-0" strokeWidth={1.75} />
            <span className="font-mono text-[11px] uppercase tracking-tight max-w-full truncate whitespace-nowrap">{t('nav.vault')}</span>
          </Link>

          <button
            type="button"
            onClick={toggleDrawer}
            aria-expanded={isDrawerOpen}
            aria-controls="mesh-command-drawer"
            className={`min-h-11 min-w-0 rounded-lg px-1 py-1 flex flex-col items-center justify-center gap-0.5 transition-colors duration-150 cursor-pointer ${
              isDrawerOpen
                ? 'bg-slate-900 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Menu className="w-4.5 h-4.5 shrink-0" strokeWidth={1.75} />
            <span className="font-mono text-[11px] uppercase tracking-tight max-w-full truncate whitespace-nowrap">{t('nav.menu')}</span>
          </button>
        </div>
      </nav>
    </>
  );
}
