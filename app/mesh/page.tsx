'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import {
  Cpu,
  ShieldCheck,
  RefreshCw,
  Power,
  Terminal,
  Lock,
  ShoppingBag,
  Store,
  Server,
  AlertTriangle,
  ArrowRight,
  PackageCheck,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useNodeHeartbeat } from '@/hooks/useNodeHeartbeat';
import { useLanguage } from '@/context/LanguageContext';

export default function MeshHubPage() {
  const { pioneer, isHydrated } = useAuth();
  const { t } = useLanguage();

  const activeUid = useMemo(() => {
    if (isHydrated && pioneer?.isAuthenticated && pioneer?.uid) {
      return pioneer.uid;
    }
    return undefined;
  }, [isHydrated, pioneer?.isAuthenticated, pioneer?.uid]);

  const heartbeat = useNodeHeartbeat({
    uid: activeUid,
    nodeLabel: pioneer?.username || activeUid,
    role: 'SOLOHOST_OPERATOR',
    runtime: 'SOLOHOST',
    protocolVersion: '30',
    uptimeShield: 92.4,
    intervalMs: 60000,
    enabled: Boolean(activeUid),
  });

  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [logs, setLogs] = useState<string[]>([
    '[HUB] Bazaar Republic Pi Browser (Buyer) & SoloHost (Seller) Hub ready.',
    '[PAYMENT] Native Pi (PI) checkout and 48h escrow enforcement active.',
  ]);

  const appendLog = useCallback((message: string) => {
    const timestamp = new Date().toISOString().split('T')[1].slice(0, 8);
    setLogs((prev) => [`[${timestamp}] ${message}`, ...prev.slice(0, 29)]);
  }, []);

  useEffect(() => {
    if (!heartbeat.lastHeartbeat) return;
    appendLog(
      `[HEARTBEAT v${heartbeat.protocolVersion}] status=${heartbeat.status} · shield=${heartbeat.uptimeShield.toFixed(1)}%`
    );
  }, [
    appendLog,
    heartbeat.lastHeartbeat,
    heartbeat.protocolVersion,
    heartbeat.status,
    heartbeat.uptimeShield,
  ]);

  useEffect(() => {
    if (!heartbeat.warning) return;
    appendLog(`[WARN] ${heartbeat.warning}`);
  }, [appendLog, heartbeat.warning]);

  const handleToggleNode = async () => {
    const nextState = !isOnline;
    setIsOnline(nextState);
    appendLog(`SoloHost heartbeat monitor set to: ${nextState ? 'ONLINE' : 'STANDBY'}`);
    if (nextState) {
      await heartbeat.triggerPulse();
    }
  };

  const effectiveShield =
    typeof heartbeat.uptimeShield === 'number' && Number.isFinite(heartbeat.uptimeShield)
      ? heartbeat.uptimeShield
      : 92.4;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 px-3 sm:px-4 py-4 pb-28">
      <div className="w-full max-w-2xl mx-auto space-y-4">
        {/* Top Bar */}
        <header className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="space-y-0.5">
            <h1 className="text-lg font-semibold text-slate-50 tracking-tight">
              {t('hub.title')}
            </h1>
            <p className="text-xs font-mono text-slate-400">
              {t('hub.subtitle')}
            </p>
          </div>
          <span className="shrink-0 whitespace-nowrap px-2.5 py-1 rounded-lg bg-emerald-950/60 border border-emerald-800/70 text-emerald-300 font-mono text-xs font-semibold inline-flex items-center gap-1.5">
            <ShieldCheck size={13} />
            <span>{t('hub.nativePiBadge')}</span>
          </span>
        </header>

        {heartbeat.warning && (
          <div className="p-3 rounded-2xl bg-amber-950/40 border border-amber-800/70 text-amber-200 font-mono text-xs flex items-start gap-2">
            <AlertTriangle size={15} className="text-amber-400 shrink-0 mt-0.5" />
            <span>{heartbeat.warning}</span>
          </div>
        )}

        {/* Clear Role Split: Buyer (Pi Browser) vs. Seller (SoloHost Node) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Buyer Journey */}
          <section className="rounded-2xl border border-cyan-800/60 bg-slate-900 p-4 space-y-3 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-cyan-300 inline-flex items-center gap-1.5">
                  <ShoppingBag size={14} />
                  <span>{t('hub.buyerJourney')}</span>
                </span>
                <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-cyan-950/70 border border-cyan-800/70 text-cyan-200">
                  Pi Browser
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                {t('hub.buyerJourneyDesc')}
              </p>
            </div>

            <div className="space-y-2 pt-1 font-mono text-xs">
              <Link
                href="/dashboard/marketplace"
                className="w-full min-h-11 px-3 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold flex items-center justify-between transition-colors"
              >
                <span>{t('hub.openBuyerMarketplace')}</span>
                <ArrowRight size={14} className="rtl:rotate-180" />
              </Link>
              <Link
                href="/mesh/escrow"
                className="w-full min-h-11 px-3 py-2 rounded-xl border border-slate-800 bg-slate-950 hover:border-cyan-700 text-cyan-200 flex items-center justify-between transition-colors"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Lock size={13} />
                  <span>{t('hub.myEscrowVaults')}</span>
                </span>
                <ArrowRight size={14} className="rtl:rotate-180" />
              </Link>
              <Link
                href="/mesh/payments/mainnet"
                className="w-full min-h-11 px-3 py-2 rounded-xl border border-slate-800 bg-slate-950 hover:border-slate-700 text-slate-200 flex items-center justify-between transition-colors"
              >
                <span>{t('hub.directPiCheckout')}</span>
                <ArrowRight size={14} className="rtl:rotate-180" />
              </Link>
            </div>
          </section>

          {/* Seller / Merchant Journey */}
          <section className="rounded-2xl border border-emerald-800/60 bg-slate-900 p-4 space-y-3 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-emerald-300 inline-flex items-center gap-1.5">
                  <Store size={14} />
                  <span>{t('hub.sellerFulfillment')}</span>
                </span>
                <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-emerald-950/70 border border-emerald-800/70 text-emerald-200">
                  SoloHost Node
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                {t('hub.sellerFulfillmentDesc')}
              </p>
            </div>

            <div className="space-y-2 pt-1 font-mono text-xs">
              <Link
                href="/mesh/node"
                className="w-full min-h-11 px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold flex items-center justify-between transition-colors"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Server size={14} />
                  <span>{t('hub.soloHostQueue')}</span>
                </span>
                <ArrowRight size={14} className="rtl:rotate-180" />
              </Link>
              <Link
                href="/pos/orders"
                className="w-full min-h-11 px-3 py-2 rounded-xl border border-slate-800 bg-slate-950 hover:border-emerald-700 text-emerald-200 flex items-center justify-between transition-colors"
              >
                <span className="inline-flex items-center gap-1.5">
                  <PackageCheck size={13} />
                  <span>{t('hub.counterPosOrders')}</span>
                </span>
                <ArrowRight size={14} className="rtl:rotate-180" />
              </Link>
              <Link
                href="/pos"
                className="w-full min-h-11 px-3 py-2 rounded-xl border border-slate-800 bg-slate-950 hover:border-slate-700 text-slate-200 flex items-center justify-between transition-colors"
              >
                <span>{t('hub.soloHostPosRegister')}</span>
                <ArrowRight size={14} className="rtl:rotate-180" />
              </Link>
            </div>
          </section>
        </div>

        {/* Live SoloHost Heartbeat Card (No Simulated Balances) */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <Cpu size={16} className="text-emerald-400 shrink-0" />
                <span>{t('hub.heartbeatTitle')}</span>
              </h2>
              <p className="text-xs font-mono text-slate-400 truncate mt-0.5">
                {t('hub.operator')}: <span className="text-slate-200">{pioneer?.username || activeUid || t('hub.notSignedIn')}</span>
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void heartbeat.triggerPulse()}
                disabled={heartbeat.isPulsing || !activeUid}
                className="min-h-10 px-3 py-1.5 rounded-xl border border-slate-800 bg-slate-950 text-cyan-300 hover:border-slate-700 text-xs font-mono inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw size={13} className={heartbeat.isPulsing ? 'animate-spin' : ''} />
                <span>{heartbeat.isPulsing ? t('hub.pulsing') : t('hub.pulse')}</span>
              </button>
              <button
                type="button"
                onClick={handleToggleNode}
                aria-label={isOnline ? 'Pause heartbeat monitor' : 'Resume heartbeat monitor'}
                className={`min-h-10 min-w-10 p-2 rounded-xl border flex items-center justify-center cursor-pointer ${
                  isOnline
                    ? 'bg-emerald-950/60 border-emerald-700/70 text-emerald-300'
                    : 'bg-rose-950/60 border-rose-800/70 text-rose-300'
                }`}
              >
                <Power size={16} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 p-3 rounded-xl bg-slate-950 border border-slate-800 font-mono text-xs tabular-nums">
            <div>
              <span className="text-slate-500 uppercase block">{t('hub.state')}</span>
              <span className={isOnline ? 'text-emerald-300 font-semibold' : 'text-rose-300 font-semibold'}>
                {heartbeat.status !== 'STANDBY' ? heartbeat.status : isOnline ? 'ONLINE' : 'STANDBY'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 uppercase block">{t('hub.shield92')}</span>
              <span className="text-amber-300 font-semibold">{effectiveShield.toFixed(1)}%</span>
            </div>
            <div>
              <span className="text-slate-500 uppercase block">{t('hub.lastPulse')}</span>
              <span className="text-slate-200 font-semibold">
                {heartbeat.lastHeartbeat
                  ? new Date(heartbeat.lastHeartbeat).toLocaleTimeString()
                  : t('hub.awaiting')}
              </span>
            </div>
          </div>
        </section>

        {/* Compact Hub Telemetry Log */}
        <section className="rounded-2xl border border-slate-800 bg-slate-950 p-3.5 font-mono text-xs space-y-2">
          <div className="flex items-center justify-between text-slate-400 pb-1.5 border-b border-slate-800">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-300">
              <Terminal size={13} className="text-emerald-400" />
              <span>{t('hub.eventLog')}</span>
            </span>
            <button
              type="button"
              onClick={() => setLogs(['[RESET] Log cleared.'])}
              className="text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              {t('hub.clear')}
            </button>
          </div>
          <div className="space-y-1 max-h-32 overflow-y-auto">
            {logs.map((line, idx) => (
              <div key={idx} className="text-slate-300 break-all">
                {line}
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
