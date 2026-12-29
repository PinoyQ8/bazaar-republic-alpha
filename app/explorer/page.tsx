"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Coins,
  ExternalLink,
  Gauge,
  Globe,
  Layers,
  RefreshCw,
  Search,
  Server,
  XCircle,
  Zap,
} from "lucide-react";
import { resolveIsMainnetClient } from "@/lib/pi/piClientEnv";
import { useLanguage } from "@/context/LanguageContext";
import type {
  PiExplorerNetwork,
  PiHorizonLookupResult,
  PiHorizonNetworkStats,
} from "@/lib/pi/horizonStats";

const INT_FMT = new Intl.NumberFormat("en-US");
const COMPACT_FMT = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 2,
});

function truncateMiddle(value: string, head = 8, tail = 6): string {
  if (!value || value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

function formatCompactPi(raw?: string | null): string {
  if (!raw) return "—";
  const num = Number(raw);
  if (!Number.isFinite(num)) return "—";
  return `${COMPACT_FMT.format(num)} Pi`;
}

function formatTimeAgo(iso?: string | null): string {
  if (!iso) return "—";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "—";
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  return new Date(ts).toLocaleTimeString("en-US", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export default function PiExplorerPage() {
  const { t } = useLanguage();
  const [network, setNetwork] = useState<PiExplorerNetwork>("mainnet");
  const [networkReady, setNetworkReady] = useState(false);
  const [stats, setStats] = useState<PiHorizonNetworkStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<"transactions" | "ledgers">(
    "transactions"
  );

  // Lookup state (TXID / G-Address / Ledger sequence)
  const [lookupInput, setLookupInput] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] =
    useState<PiHorizonLookupResult | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const paramNet = (params.get("network") || "").trim().toLowerCase();
    const initialNet: PiExplorerNetwork =
      paramNet === "mainnet" || paramNet === "testnet"
        ? paramNet
        : resolveIsMainnetClient()
          ? "mainnet"
          : "testnet";
    setNetwork(initialNet);
    setNetworkReady(true);

    const q = (params.get("q") || params.get("lookup") || "").trim();
    if (q) {
      setLookupInput(q);
    }
  }, []);

  const fetchStats = useCallback(
    async (targetNet: PiExplorerNetwork, forceRefresh = false) => {
      if (forceRefresh) {
        setRefreshing(true);
      } else if (!stats) {
        setLoading(true);
      }
      try {
        const res = await fetch(
          `/api/pi/network-stats?network=${encodeURIComponent(targetNet)}${
            forceRefresh ? "&refresh=1" : ""
          }`,
          { cache: "no-store" }
        );
        const data = (await res.json()) as PiHorizonNetworkStats;
        setStats(data);
      } catch (err: unknown) {
        setStats((prev) =>
          prev
            ? {
                ...prev,
                stale: true,
                reachable: false,
                error:
                  err instanceof Error
                    ? err.message
                    : "Failed to contact Pi Horizon proxy.",
              }
            : null
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useEffect(() => {
    if (!networkReady) return;
    void fetchStats(network, false);
    const interval = setInterval(() => void fetchStats(network, false), 15_000);
    return () => clearInterval(interval);
  }, [network, networkReady, fetchStats]);

  const handleLookupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = lookupInput.trim();
    if (!cleaned || lookupLoading) return;

    setLookupLoading(true);
    setLookupResult(null);
    try {
      const res = await fetch(
        `/api/pi/network-stats?network=${encodeURIComponent(
          network
        )}&lookup=${encodeURIComponent(cleaned)}`,
        { cache: "no-store" }
      );
      const data = (await res.json()) as { lookup?: PiHorizonLookupResult };
      if (data?.lookup) {
        setLookupResult(data.lookup);
      } else {
        setLookupResult({
          ok: false,
          status: res.status,
          code: "LOOKUP_ERROR",
          error: "Unexpected Horizon lookup response.",
          network,
        });
      }
    } catch (err: unknown) {
      setLookupResult({
        ok: false,
        status: 502,
        code: "NETWORK_ERROR",
        error:
          err instanceof Error ? err.message : "Network error during lookup.",
        network,
      });
    } finally {
      setLookupLoading(false);
    }
  };

  const isMainnet = network === "mainnet";
  const m = stats?.metrics;
  const p = stats?.protocol;
  const capacityPct = m?.capacityUsagePct ?? 0;

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-3 sm:px-6 pt-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))] overflow-x-hidden">
      <div className="max-w-3xl mx-auto space-y-4">
        {/* Top Bar */}
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Link
              href="/dashboard"
              className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-300 hover:text-white hover:border-slate-700 transition-colors shrink-0"
              aria-label="Back to Dashboard"
            >
              <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
            </Link>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Globe
                  className={`w-4 h-4 shrink-0 ${
                    isMainnet ? "text-amber-400" : "text-cyan-400"
                  }`}
                />
                <h1 className="text-sm sm:text-base font-bold font-mono uppercase tracking-wider text-slate-100 truncate">
                  {t("explorer.title")}
                </h1>
              </div>
              <p className="text-[11px] font-mono text-slate-400 truncate">
                Live read-only Horizon telemetry ·{" "}
                {isMainnet ? "api.mainnet.minepi.com" : "api.testnet.minepi.com"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div
              role="group"
              aria-label="Select Pi Network"
              className="inline-flex rounded-xl border border-slate-800 bg-slate-900 p-0.5"
            >
              <button
                type="button"
                onClick={() => {
                  setNetwork("mainnet");
                  setLookupResult(null);
                }}
                aria-pressed={isMainnet}
                className={`min-h-9 px-2.5 rounded-lg font-mono text-[11px] font-semibold uppercase transition-colors cursor-pointer ${
                  isMainnet
                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Mainnet
              </button>
              <button
                type="button"
                onClick={() => {
                  setNetwork("testnet");
                  setLookupResult(null);
                }}
                aria-pressed={!isMainnet}
                className={`min-h-9 px-2.5 rounded-lg font-mono text-[11px] font-semibold uppercase transition-colors cursor-pointer ${
                  !isMainnet
                    ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Testnet
              </button>
            </div>

            <button
              type="button"
              onClick={() => void fetchStats(network, true)}
              disabled={refreshing}
              aria-label="Refresh Horizon statistics"
              className="min-h-10 min-w-10 inline-flex items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-300 hover:text-white hover:border-slate-700 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw
                className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`}
              />
            </button>
          </div>
        </header>

        {/* Live Status & Official Explorer Link */}
        <section
          aria-live="polite"
          className="rounded-2xl border border-slate-800 bg-slate-900/90 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-mono"
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                stats?.reachable
                  ? "bg-emerald-950/70 text-emerald-300 border-emerald-700/60"
                  : stats?.stale
                    ? "bg-amber-950/70 text-amber-300 border-amber-700/60"
                    : "bg-rose-950/70 text-rose-300 border-rose-700/60"
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  stats?.reachable
                    ? "bg-emerald-400 animate-pulse"
                    : stats?.stale
                      ? "bg-amber-400"
                      : "bg-rose-400"
                }`}
              />
              {stats?.reachable
                ? "LIVE HORIZON"
                : stats?.stale
                  ? "CACHED SNAPSHOT"
                  : loading
                    ? "SYNCING..."
                    : "OFFLINE"}
            </span>
            {p?.currentProtocolVersion !== null &&
              p?.currentProtocolVersion !== undefined && (
                <span className="text-slate-300">
                  Protocol P{p.currentProtocolVersion}
                </span>
              )}
            {stats?.fetchedAt && (
              <span className="text-slate-400">
                Updated{" "}
                <time dateTime={stats.fetchedAt}>
                  {formatTimeAgo(stats.fetchedAt)}
                </time>
              </span>
            )}
          </div>

          <a
            href={
              stats?.explorerBaseUrl ||
              `https://blockexplorer.minepi.com/${network}`
            }
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] text-amber-300 hover:text-amber-200 underline underline-offset-2 shrink-0"
          >
            <span>blockexplorer.minepi.com</span>
            <ExternalLink className="w-3 h-3 shrink-0" />
          </a>
        </section>

        {/* Deep-Link to Interactive Mainnet Data Analysis & 100B Supply Audit */}
        <Link
          href="/explorer/analytics"
          className="block rounded-2xl border border-amber-500/35 bg-gradient-to-r from-amber-950/35 via-slate-900 to-cyan-950/30 px-3.5 py-3 hover:border-amber-400/60 transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-mono uppercase tracking-wider text-amber-300 font-semibold">
                Mainnet R&amp;D Lab · Protocol P{p?.currentProtocolVersion ?? 28}
              </div>
              <div className="text-xs sm:text-sm font-bold text-slate-100 truncate mt-0.5">
                Pi Mainnet Data Analysis &amp; 100B Genesis Supply Audit
              </div>
              <div className="text-[11px] text-slate-400 truncate mt-0.5">
                Live 65B/20B/10B/5B vault reconciliation, migration buffers &amp; macro simulator
              </div>
            </div>
            <span className="shrink-0 inline-flex items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-mono font-semibold text-amber-200">
              <span>Analyze</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0 rtl:rotate-180" />
            </span>
          </div>
        </Link>

        {/* On-Chain Verify / Lookup Form */}
        <section
          aria-label="Verify Transaction, Account, or Ledger"
          className="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
              <Search className="w-3.5 h-3.5 text-amber-400" />
              <span>{t("explorer.verifyHeading")}</span>
            </h2>
          </div>

          <form
            onSubmit={handleLookupSubmit}
            className="flex flex-col sm:flex-row gap-2"
          >
            <input
              type="text"
              value={lookupInput}
              onChange={(e) => setLookupInput(e.target.value)}
              placeholder="Paste 64-char TXID, G… address, or ledger #"
              aria-label="Transaction hash, Pi wallet address, or ledger sequence"
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              className="flex-1 min-w-0 min-h-11 rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              disabled={lookupLoading || !lookupInput.trim()}
              className="min-h-11 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-mono text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer shrink-0"
            >
              {lookupLoading ? t("explorer.checking") : t("explorer.verifyButton")}
            </button>
          </form>

          {lookupResult && (
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2 text-xs font-mono">
              {!lookupResult.ok ? (
                <div className="flex items-start gap-2 text-rose-300">
                  <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="font-semibold uppercase">
                      {lookupResult.code}
                    </div>
                    <p className="text-slate-300 mt-0.5 break-words">
                      {lookupResult.error}
                    </p>
                  </div>
                </div>
              ) : lookupResult.kind === "transaction" ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      {lookupResult.transaction.successful
                        ? "CONFIRMED TX"
                        : "FAILED TX"}{" "}
                      · Ledger #{INT_FMT.format(lookupResult.transaction.ledger)}
                    </span>
                    <a
                      href={lookupResult.explorerUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-amber-300 hover:underline"
                    >
                      <span>Explorer</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-slate-300">
                    <div className="truncate">
                      <span className="text-slate-500">Hash:</span>{" "}
                      {truncateMiddle(lookupResult.transaction.hash, 12, 8)}
                    </div>
                    <div>
                      <span className="text-slate-500">Fee:</span>{" "}
                      {lookupResult.transaction.feeChargedPi} Pi ·{" "}
                      {lookupResult.transaction.operationCount} op(s)
                    </div>
                    <div className="truncate">
                      <span className="text-slate-500">Source:</span>{" "}
                      {truncateMiddle(
                        lookupResult.transaction.sourceAccount,
                        8,
                        6
                      )}
                    </div>
                    {lookupResult.transaction.memo && (
                      <div className="truncate">
                        <span className="text-slate-500">Memo:</span>{" "}
                        {lookupResult.transaction.memo}
                      </div>
                    )}
                  </div>
                  {lookupResult.transaction.operations.length > 0 && (
                    <div className="border-t border-slate-800 pt-2 space-y-1">
                      <div className="text-[10px] uppercase text-slate-500">
                        Operations
                      </div>
                      {lookupResult.transaction.operations.map((op) => (
                        <div
                          key={op.id}
                          className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-200 bg-slate-900/70 px-2 py-1 rounded"
                        >
                          <span className="uppercase text-cyan-300">
                            {op.type}
                          </span>
                          {op.amountPi && (
                            <span className="font-bold text-amber-300 tabular-nums">
                              {op.amountPi} Pi
                            </span>
                          )}
                          {op.to && (
                            <span className="text-slate-400">
                              → {truncateMiddle(op.to, 6, 4)}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : lookupResult.kind === "account" ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-emerald-300">
                      ACCOUNT · {Number(lookupResult.account.nativeBalancePi).toLocaleString("en-US", { maximumFractionDigits: 4 })} Pi
                    </span>
                    <a
                      href={lookupResult.explorerUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-amber-300 hover:underline"
                    >
                      <span>Explorer</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <div className="text-[11px] text-slate-300 break-all">
                    {lookupResult.account.accountId}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Subentries: {lookupResult.account.subentryCount}
                    {lookupResult.account.lastModifiedLedger
                      ? ` · Last Ledger #${INT_FMT.format(
                          lookupResult.account.lastModifiedLedger
                        )}`
                      : ""}
                  </div>
                  {lookupResult.account.recentPayments.length > 0 && (
                    <div className="border-t border-slate-800 pt-2 space-y-1">
                      <div className="text-[10px] uppercase text-slate-500">
                        Recent Payments
                      </div>
                      {lookupResult.account.recentPayments.map((pay) => (
                        <a
                          key={pay.id}
                          href={pay.explorerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-between gap-2 text-[11px] bg-slate-900/70 hover:bg-slate-900 px-2 py-1 rounded text-slate-200"
                        >
                          <span className="truncate">
                            {pay.amountPi ? `${pay.amountPi} Pi` : pay.type}
                          </span>
                          <span className="text-slate-400 shrink-0">
                            {formatTimeAgo(pay.createdAt)}
                          </span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-emerald-300">
                      LEDGER #{INT_FMT.format(lookupResult.ledger.sequence)}
                    </span>
                    <a
                      href={lookupResult.explorerUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-amber-300 hover:underline"
                    >
                      <span>Explorer</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <div className="text-[11px] text-slate-300">
                    TXs: {lookupResult.ledger.successfulTransactionCount} ok /{" "}
                    {lookupResult.ledger.failedTransactionCount} fail · Ops:{" "}
                    {lookupResult.ledger.operationCount} · Protocol P
                    {lookupResult.ledger.protocolVersion}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Closed:{" "}
                    <time dateTime={lookupResult.ledger.closedAt}>
                      {lookupResult.ledger.closedAt}
                    </time>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* 6-KPI Statistical Grid */}
        <section
          aria-label="Pi Network Live Statistics"
          className="grid grid-cols-2 sm:grid-cols-3 gap-2.5"
        >
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-3 space-y-1 min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-slate-400">
              <Layers className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="truncate">{t("explorer.latestLedger")}</span>
            </div>
            <div className="font-mono text-base sm:text-lg font-bold text-slate-100 tabular-nums truncate">
              {m?.latestLedgerSequence
                ? `#${INT_FMT.format(m.latestLedgerSequence)}`
                : loading
                  ? "…"
                  : "—"}
            </div>
            <div className="text-[11px] font-mono text-slate-400 truncate">
              {m?.latestLedgerClosedAt
                ? formatTimeAgo(m.latestLedgerClosedAt)
                : "Awaiting ledger"}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-3 space-y-1 min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-slate-400">
              <Clock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span className="truncate">{t("explorer.avgBlockTime")}</span>
            </div>
            <div className="font-mono text-base sm:text-lg font-bold text-slate-100 tabular-nums">
              {m?.avgCloseTimeSec !== null && m?.avgCloseTimeSec !== undefined
                ? `${m.avgCloseTimeSec.toFixed(2)}s`
                : loading
                  ? "…"
                  : "—"}
            </div>
            <div className="text-[11px] font-mono text-slate-400 truncate">
              Last {m?.sampleLedgerCount || 10} ledgers
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-3 space-y-1 min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-slate-400">
              <Zap className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="truncate">{t("explorer.throughput")}</span>
            </div>
            <div className="font-mono text-base sm:text-lg font-bold text-emerald-300 tabular-nums">
              {m?.liveTps !== null && m?.liveTps !== undefined
                ? `${m.liveTps.toFixed(2)} TPS`
                : loading
                  ? "…"
                  : "—"}
            </div>
            <div className="text-[11px] font-mono text-slate-400 tabular-nums truncate">
              {m?.liveOpsPerSec !== null && m?.liveOpsPerSec !== undefined
                ? `${m.liveOpsPerSec.toFixed(2)} ops/s · ${m.recentSuccessfulTx} tx`
                : "—"}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-3 space-y-1.5 min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-slate-400">
              <Gauge className="w-3.5 h-3.5 text-violet-400 shrink-0" />
              <span className="truncate">{t("explorer.capacity")}</span>
            </div>
            <div className="font-mono text-base sm:text-lg font-bold text-slate-100 tabular-nums">
              {m?.capacityUsagePct !== null && m?.capacityUsagePct !== undefined
                ? `${m.capacityUsagePct.toFixed(1)}%`
                : loading
                  ? "…"
                  : "—"}
            </div>
            <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-amber-400 transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(2, capacityPct))}%` }}
              />
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-3 space-y-1 min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-slate-400">
              <Activity className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span className="truncate">{t("explorer.baseFee")}</span>
            </div>
            <div className="font-mono text-base sm:text-lg font-bold text-slate-100 tabular-nums truncate">
              {m?.baseFeePi ? `${m.baseFeePi} Pi` : loading ? "…" : "—"}
            </div>
            <div className="text-[11px] font-mono text-slate-400 truncate">
              p50: {m?.medianFeePi ? `${m.medianFeePi} Pi` : "—"}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-3 space-y-1 min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-slate-400">
              <Coins className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="truncate">{t("explorer.totalCoins")}</span>
            </div>
            <div className="font-mono text-base sm:text-lg font-bold text-amber-300 tabular-nums truncate">
              {formatCompactPi(m?.totalCoinsPi)}
            </div>
            <div className="text-[11px] font-mono text-slate-400 truncate">
              Fee Pool: {formatCompactPi(m?.feePoolPi)}
            </div>
          </div>
        </section>

        {/* Live Feed Tabs: Recent Transactions vs. Recent Ledgers */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="On-chain feed view"
              className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "transactions"}
                onClick={() => setActiveTab("transactions")}
                className={`min-h-9 px-3 rounded-lg font-mono text-xs font-semibold uppercase cursor-pointer transition-colors ${
                  activeTab === "transactions"
                    ? "bg-slate-800 text-amber-300"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {t("explorer.recentTxs")} ({stats?.recentTransactions?.length ?? 0})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "ledgers"}
                onClick={() => setActiveTab("ledgers")}
                className={`min-h-9 px-3 rounded-lg font-mono text-xs font-semibold uppercase cursor-pointer transition-colors ${
                  activeTab === "ledgers"
                    ? "bg-slate-800 text-cyan-300"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {t("explorer.recentLedgers")} ({stats?.recentLedgers?.length ?? 0})
              </button>
            </div>

            {p?.coreVersion && (
              <span className="text-[10px] font-mono text-slate-500 flex items-center gap-1 truncate">
                <Server className="w-3 h-3 shrink-0" />
                <span className="truncate">{p.coreVersion}</span>
              </span>
            )}
          </div>

          {stats?.error && !stats.reachable && (
            <div className="rounded-xl border border-rose-900/60 bg-rose-950/30 p-3 text-xs font-mono text-rose-300">
              Horizon notice: {stats.error}
            </div>
          )}

          {activeTab === "transactions" ? (
            <div className="space-y-2">
              {loading && !stats ? (
                <div className="py-8 text-center font-mono text-xs text-slate-400">
                  Loading live Pi {network} transactions…
                </div>
              ) : (stats?.recentTransactions?.length ?? 0) === 0 ? (
                <div className="py-8 text-center font-mono text-xs text-slate-400">
                  No recent transactions returned by Horizon.
                </div>
              ) : (
                stats!.recentTransactions.map((tx) => (
                  <div
                    key={tx.hash}
                    className="rounded-xl border border-slate-800 bg-slate-950 p-3 flex flex-col gap-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 font-mono text-xs">
                        {tx.successful ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setLookupInput(tx.hash);
                          }}
                          className="text-slate-100 hover:text-amber-300 font-semibold truncate cursor-pointer"
                          title="Fill TXID into verifier"
                        >
                          {truncateMiddle(tx.hash, 10, 8)}
                        </button>
                      </div>
                      <a
                        href={tx.explorerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-mono text-amber-300 hover:text-amber-200 shrink-0"
                      >
                        <span>#{INT_FMT.format(tx.ledger)}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                      <span className="truncate">
                        From {truncateMiddle(tx.sourceAccount, 6, 4)} ·{" "}
                        {tx.operationCount} op(s) · {tx.feeChargedPi} Pi
                      </span>
                      <time dateTime={tx.createdAt} className="shrink-0">
                        {formatTimeAgo(tx.createdAt)}
                      </time>
                    </div>
                    {tx.memo && (
                      <div className="text-[11px] font-mono text-cyan-300/90 truncate">
                        Memo: {tx.memo}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {loading && !stats ? (
                <div className="py-8 text-center font-mono text-xs text-slate-400">
                  Loading live Pi {network} ledgers…
                </div>
              ) : (stats?.recentLedgers?.length ?? 0) === 0 ? (
                <div className="py-8 text-center font-mono text-xs text-slate-400">
                  No recent ledgers returned by Horizon.
                </div>
              ) : (
                stats!.recentLedgers.map((l) => (
                  <div
                    key={l.sequence}
                    className="rounded-xl border border-slate-800 bg-slate-950 p-3 flex flex-wrap items-center justify-between gap-2 font-mono text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-100 tabular-nums">
                        Ledger #{INT_FMT.format(l.sequence)}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                        {l.successfulTransactionCount} ok ·{" "}
                        {l.failedTransactionCount} fail · {l.operationCount} ops
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <time
                        dateTime={l.closedAt}
                        className="text-[11px] text-slate-400"
                      >
                        {formatTimeAgo(l.closedAt)}
                      </time>
                      <a
                        href={l.explorerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`View ledger ${l.sequence} on Pi Block Explorer`}
                        className="min-h-9 min-w-9 inline-flex items-center justify-center rounded-lg border border-slate-800 bg-slate-900 text-amber-300 hover:border-amber-500/40"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
