"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Activity, ArrowRight, Globe, Layers, Zap } from "lucide-react";
import { resolveIsMainnetClient } from "@/lib/pi/piClientEnv";
import { useLanguage } from "@/context/LanguageContext";
import type {
  PiExplorerNetwork,
  PiHorizonNetworkStats,
} from "@/lib/pi/horizonStats";

const INT_FMT = new Intl.NumberFormat("en-US");

export default function PiNetworkStatsStrip() {
  const { t } = useLanguage();
  const [network, setNetwork] = useState<PiExplorerNetwork>("mainnet");
  const [stats, setStats] = useState<PiHorizonNetworkStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const isMainnet = resolveIsMainnetClient();
    setNetwork(isMainnet ? "mainnet" : "testnet");
  }, []);

  const loadStats = useCallback(async (targetNet: PiExplorerNetwork) => {
    try {
      const res = await fetch(
        `/api/pi/network-stats?network=${encodeURIComponent(targetNet)}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = (await res.json()) as PiHorizonNetworkStats;
        setStats(data);
      }
    } catch {
      // Silent degrade; card shows last known or offline pill
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStats(network);
    const id = setInterval(() => void loadStats(network), 20_000);
    return () => clearInterval(id);
  }, [network, loadStats]);

  const isMainnet = network === "mainnet";
  const latestLedger = stats?.metrics?.latestLedgerSequence;
  const avgClose = stats?.metrics?.avgCloseTimeSec;
  const liveTps = stats?.metrics?.liveTps;
  const capacityPct = stats?.metrics?.capacityUsagePct;
  const protocolVer = stats?.protocol?.currentProtocolVersion;

  return (
    <section
      aria-label="Pi Network Live Horizon Stats"
      aria-live="polite"
      className="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Globe
            className={`w-4 h-4 shrink-0 ${
              isMainnet ? "text-amber-400" : "text-cyan-400"
            }`}
            strokeWidth={1.75}
          />
          <span className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200 truncate">
            Pi {isMainnet ? "Mainnet" : "Testnet"} Horizon
          </span>
          {protocolVer !== null && protocolVer !== undefined && (
            <span className="shrink-0 font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
              P{protocolVer}
            </span>
          )}
        </div>

        <Link
          href={`/explorer?network=${network}`}
          className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-amber-300 hover:text-amber-200 transition-colors shrink-0 whitespace-nowrap"
        >
          <span>{t("dashboard.blockExplorer")}</span>
          <ArrowRight className="w-3.5 h-3.5 shrink-0 rtl:rotate-180" strokeWidth={2} />
        </Link>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl bg-slate-950 border border-slate-800/80 px-2.5 py-2 min-w-0">
          <div className="flex items-center gap-1 text-[10px] font-mono uppercase text-slate-400">
            <Layers className="w-3 h-3 shrink-0 text-amber-400" />
            <span className="truncate">{t("dashboard.ledgerLabel")}</span>
          </div>
          <div className="font-mono text-xs sm:text-sm font-bold text-slate-100 tabular-nums truncate mt-0.5">
            {loading && !stats
              ? "…"
              : latestLedger !== null && latestLedger !== undefined
                ? `#${INT_FMT.format(latestLedger)}`
                : "Offline"}
          </div>
        </div>

        <div className="rounded-xl bg-slate-950 border border-slate-800/80 px-2.5 py-2 min-w-0">
          <div className="flex items-center gap-1 text-[10px] font-mono uppercase text-slate-400">
            <Zap className="w-3 h-3 shrink-0 text-emerald-400" />
            <span className="truncate">{t("dashboard.liveTps")}</span>
          </div>
          <div className="font-mono text-xs sm:text-sm font-bold text-emerald-300 tabular-nums truncate mt-0.5">
            {loading && !stats
              ? "…"
              : liveTps !== null && liveTps !== undefined
                ? `${liveTps.toFixed(2)}/s`
                : "—"}
          </div>
        </div>

        <div className="rounded-xl bg-slate-950 border border-slate-800/80 px-2.5 py-2 min-w-0">
          <div className="flex items-center gap-1 text-[10px] font-mono uppercase text-slate-400">
            <Activity className="w-3 h-3 shrink-0 text-cyan-400" />
            <span className="truncate">{t("dashboard.blockCap")}</span>
          </div>
          <div className="font-mono text-xs sm:text-sm font-bold text-slate-100 tabular-nums truncate mt-0.5">
            {loading && !stats
              ? "…"
              : avgClose !== null && avgClose !== undefined
                ? `${avgClose.toFixed(1)}s${
                    capacityPct !== null && capacityPct !== undefined
                      ? ` · ${capacityPct.toFixed(0)}%`
                      : ""
                  }`
                : "—"}
          </div>
        </div>
      </div>
    </section>
  );
}
