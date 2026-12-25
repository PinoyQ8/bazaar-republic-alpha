// Location: app/dashboard/page.tsx
"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useNodeHeartbeat } from "@/hooks/useNodeHeartbeat";
import { useAuth } from "@/context/AuthContext";
import {
  Shield,
  Server,
  ArrowRight,
  RefreshCw,
  Lock,
  Crown,
  Sliders,
  Smartphone,
  ShoppingBag,
  Store,
} from "lucide-react";
import StakingPoolCard from "@/app/dashboard/components/StakingPoolCard";
import StakingPoolEpochLedger from "@/components/staking/StakingPoolEpochLedger";
import PiNetworkStatsStrip from "@/components/explorer/PiNetworkStatsStrip";
import PiShareButton from "@/components/pi/PiShareButton";
import { useLanguage } from "@/context/LanguageContext";
import {
  canAccessDashboardSection,
  canPerformGovernanceAction,
  GOVERNANCE_TIER_META,
  GovernanceTierLevel,
  normalizeTierLevel,
} from "@/app/lib/governance/tierRbac";

interface MeshHealthResponse {
  status?: string;
  node?: {
    id?: string;
    role?: string;
    uptimeSeconds?: number;
  };
  meshLedger?: {
    dbStatus?: string;
    dbLatencyMs?: number;
    activeLocks?: number;
    pendingDisputes?: number;
    settledContracts?: number;
  };
}

export interface DashboardPageProps {
  governanceTier?: GovernanceTierLevel | string;
}

const TIER_LEVELS: GovernanceTierLevel[] = [1, 2, 3, 4, 5];
const SANCTIONED_STATUSES = new Set(["FROZEN", "QUARANTINED", "SUSPENDED"]);
const IS_DEV_OR_TEST = process.env.NODE_ENV !== "production";
const DEV_FALLBACK_CITIZEN_UID =
  "GDNL2PDN23QNUNWDTPVVYDHSGQTPPALHUIW7GOEGQNSSR4QVW2FDB2RZ";

export default function DashboardPage({
  governanceTier,
}: DashboardPageProps) {
  const { pioneer, isHydrated, isFounder, executeStakePayment } = useAuth();
  const { t } = useLanguage();

  const resolvedBaseTier = normalizeTierLevel(
    governanceTier ?? (pioneer?.isAuthenticated ? pioneer?.tier : 1) ?? 1
  );

  const [selectedTier, setSelectedTier] = useState<GovernanceTierLevel>(
    resolvedBaseTier
  );
  const [healthData, setHealthData] = useState<MeshHealthResponse | null>(null);

  useEffect(() => {
    setSelectedTier(resolvedBaseTier);
  }, [resolvedBaseTier]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const tierParam = new URLSearchParams(window.location.search).get("tier");
    if (tierParam) {
      setSelectedTier(normalizeTierLevel(tierParam));
    }
  }, []);

  const heartbeat = useNodeHeartbeat({
    nodeId: "Node-001-X570-Taichi",
    role: "PRIMARY_VALIDATOR",
    protocolVersion: "28",
    uptimeShield: 92.4,
    intervalMs: 60000,
  });

  const fetchHealth = useCallback(async () => {
    try {
      const res = await fetch("/api/mesh/health", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as MeshHealthResponse;
        setHealthData(data);
      }
    } catch (err) {
      console.error("[DASHBOARD_MESH_HEALTH_FAULT]:", err);
    }
  }, []);

  useEffect(() => {
    fetchHealth();
    const interval = setInterval(fetchHealth, 15000);
    return () => clearInterval(interval);
  }, [fetchHealth]);

  const rawStatus = String(pioneer?.status || "ACTIVE").toUpperCase();
  const isNodeFrozen = SANCTIONED_STATUSES.has(rawStatus);
  const hasPassport = isHydrated ? Boolean(pioneer?.isAuthenticated) : false;
  const hasRole = Boolean(pioneer?.role && pioneer.role !== "NONE");

  const canShowPreviewBar = IS_DEV_OR_TEST || Boolean(isFounder);
  const effectiveTier = canShowPreviewBar ? selectedTier : resolvedBaseTier;

  const activePioneerUid = pioneer?.uid || pioneer?.publicKey || "";
  const registryCitizenUid =
    activePioneerUid || (IS_DEV_OR_TEST ? DEV_FALLBACK_CITIZEN_UID : "");
  void registryCitizenUid;

  const effectiveShield =
    typeof heartbeat.uptimeShield === "number" &&
    Number.isFinite(heartbeat.uptimeShield)
      ? heartbeat.uptimeShield
      : 92.4;
  const shieldHealthy = effectiveShield >= 92.0;

  const tierMeta = GOVERNANCE_TIER_META[effectiveTier];
  const nodePulsePerm = canPerformGovernanceAction(
    effectiveTier,
    "TRIGGER_NODE_PULSE",
    {
      hasPassport,
      isFrozen: isNodeFrozen,
      hasRole,
    }
  );
  const validatorSectionPerm = canAccessDashboardSection(
    effectiveTier,
    "VALIDATOR_TELEMETRY_CARD"
  );
  const elderSectionPerm = canAccessDashboardSection(
    effectiveTier,
    "ELDER_ADJUDICATION_PANEL"
  );

  const nodeDisplayId = healthData?.node?.id || "Node-001";

  return (
    <div className="w-full min-w-0 space-y-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))] text-slate-100">
      {/* Header */}
      <header className="border-b border-slate-800 pb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${
              heartbeat.warning || isNodeFrozen
                ? "bg-amber-400"
                : "bg-emerald-400"
            }`}
          />
          <h1 className="font-mono font-semibold text-xs sm:text-sm tracking-wider uppercase text-slate-100 truncate">
            BAZAAR REPUBLIC // L2
          </h1>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-xs font-semibold ${tierMeta.badgeClass}`}
          >
            {tierMeta.shortLabel}
          </span>

          <button
            type="button"
            disabled={!nodePulsePerm.allowed}
            onClick={() => {
              if (!nodePulsePerm.allowed) return;
              heartbeat.triggerPulse();
              fetchHealth();
            }}
            title={
              nodePulsePerm.allowed
                ? `Trigger Validator Heartbeat Pulse (${nodeDisplayId})`
                : nodePulsePerm.reason
            }
            className="shrink-0 whitespace-nowrap min-h-11 px-2.5 py-1.5 rounded-lg border border-slate-800 bg-slate-900 font-mono text-xs text-cyan-300 hover:border-slate-700 hover:text-cyan-200 disabled:text-slate-500 disabled:cursor-not-allowed inline-flex items-center gap-1.5 transition-colors duration-150 cursor-pointer"
          >
            {nodePulsePerm.allowed ? (
              <RefreshCw
                className={`w-4 h-4 shrink-0 ${
                  heartbeat.isPulsing ? "animate-spin motion-reduce:animate-none" : ""
                }`}
                strokeWidth={2}
              />
            ) : (
              <Lock className="w-4 h-4 shrink-0 text-amber-400" strokeWidth={2} />
            )}
            <span className="max-w-26 sm:max-w-35 truncate">
              {nodeDisplayId}
            </span>
          </button>
        </div>
      </header>

      {/* Buyer (Pi Browser) vs. SoloHost (Seller) Role Switcher */}
      <section
        aria-label="Buyer and Seller Commerce Roles"
        className="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
            {t("dashboard.commerceRoles")}
          </span>
          <Link
            href="/mesh"
            className="shrink-0 whitespace-nowrap font-mono text-[11px] font-semibold text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1"
          >
            <span>{t("dashboard.roleOverview")}</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0 rtl:rotate-180" strokeWidth={1.75} />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <Link
            href="/dashboard/marketplace"
            className="min-h-14 rounded-xl border border-emerald-800/70 bg-emerald-950/25 hover:border-emerald-600/80 p-3 flex items-start justify-between gap-2.5 transition-colors duration-150"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <Smartphone className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" strokeWidth={1.75} />
              <div className="min-w-0">
                <div className="font-mono text-[11px] font-semibold uppercase text-emerald-300 flex items-center gap-1">
                  <ShoppingBag className="w-3 h-3 shrink-0" strokeWidth={2} />
                  <span className="truncate">{t("dashboard.buyerTitle")}</span>
                </div>
                <p className="text-xs text-slate-300 leading-snug mt-0.5">
                  {t("dashboard.buyerDesc")}
                </p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5 rtl:rotate-180" strokeWidth={1.75} />
          </Link>

          <Link
            href="/mesh/node"
            className="min-h-14 rounded-xl border border-cyan-800/70 bg-cyan-950/20 hover:border-cyan-600/80 p-3 flex items-start justify-between gap-2.5 transition-colors duration-150"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <Store className="w-4 h-4 shrink-0 text-cyan-400 mt-0.5" strokeWidth={1.75} />
              <div className="min-w-0">
                <div className="font-mono text-[11px] font-semibold uppercase text-cyan-300 truncate">
                  {t("dashboard.sellerTitle")}
                </div>
                <p className="text-xs text-slate-300 leading-snug mt-0.5">
                  {t("dashboard.sellerDesc")}
                </p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 shrink-0 text-cyan-400 mt-0.5 rtl:rotate-180" strokeWidth={1.75} />
          </Link>
        </div>
      </section>

      {/* Live Pi Mainnet / Testnet Horizon Block Explorer Strip */}
      <PiNetworkStatsStrip />

      {/* Native Pi Browser Share / Pioneer Invite CTA */}
      <PiShareButton variant="card" />

      {/* Dev / Founder 5-Tier RBAC Preview Switcher */}
      {canShowPreviewBar && (
        <section
          aria-label="RBAC Tier Preview"
          className="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 min-w-0 font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
              <Sliders className="w-4 h-4 shrink-0 text-cyan-400" strokeWidth={1.75} />
              <span className="truncate">{t("dashboard.rbacPreview")}</span>
            </span>
            <span className="shrink-0 whitespace-nowrap font-mono text-xs text-slate-400">
              {t("dashboard.fiveTierGate")}
            </span>
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            {TIER_LEVELS.map((lvl) => {
              const active = effectiveTier === lvl;
              return (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setSelectedTier(lvl)}
                  aria-pressed={active}
                  className={`min-h-11 rounded-lg border font-mono text-xs font-semibold tabular-nums cursor-pointer transition-colors duration-150 shrink-0 whitespace-nowrap ${
                    active
                      ? "border-cyan-600/80 bg-cyan-950/70 text-cyan-200"
                      : "border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                  }`}
                >
                  T{lvl}
                </button>
              );
            })}
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">
            <strong className="text-slate-200 font-medium">{tierMeta.label}:</strong>{" "}
            {tierMeta.summary}
          </p>
        </section>
      )}

      {/* Validator Telemetry & 92.0% Shield Indicator */}
      <section
        aria-label="Validator Telemetry"
        className="rounded-2xl bg-slate-900 border border-slate-800 p-3.5 sm:p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs text-slate-200 font-semibold uppercase tracking-wider font-mono flex items-center gap-1.5 min-w-0">
            <Server className="w-4 h-4 shrink-0 text-amber-400" strokeWidth={1.75} />
            <span className="truncate">{t("dashboard.validatorTelemetry")}</span>
          </h2>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {!validatorSectionPerm.allowed && (
              <span className="shrink-0 whitespace-nowrap font-mono text-xs text-amber-300 font-semibold px-2 py-0.5 rounded-md bg-amber-950/60 border border-amber-800/70 inline-flex items-center gap-1">
                <Lock className="w-3.5 h-3.5 shrink-0" strokeWidth={2} /> {t("dashboard.t4Controls")}
              </span>
            )}
            <span
              className={`shrink-0 whitespace-nowrap font-mono text-xs font-semibold px-2 py-0.5 rounded-md border ${
                isNodeFrozen
                  ? "text-rose-300 bg-rose-950/60 border-rose-800/70"
                  : "text-emerald-300 bg-emerald-950/60 border-emerald-800/70"
              }`}
            >
              {isNodeFrozen
                ? rawStatus
                : heartbeat.nodeStatus || healthData?.status || "ONLINE"}
            </span>
          </div>
        </div>

        {/* Dedicated 92.0% Shield Indicator Banner */}
        <div className="rounded-xl bg-slate-950 border border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="font-mono text-xs uppercase tracking-wider text-slate-400 block truncate tabular-nums">
              {t("dashboard.shieldIndicator")}
            </span>
            <span
              className={`font-mono text-sm font-semibold block truncate mt-0.5 tabular-nums ${
                shieldHealthy ? "text-emerald-300" : "text-amber-300"
              }`}
            >
              {shieldHealthy ? t("dashboard.shieldLocked") : t("dashboard.shieldBelow")}
            </span>
          </div>
          <span
            className={`shrink-0 whitespace-nowrap font-mono text-xs font-semibold tabular-nums px-2 py-1 rounded-md border ${
              shieldHealthy
                ? "text-emerald-300 bg-emerald-950/60 border-emerald-800/70"
                : "text-amber-300 bg-amber-950/60 border-amber-800/70"
            }`}
          >
            {t("dashboard.shieldTarget")}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="min-w-0 bg-slate-950 p-3 rounded-xl border border-slate-800">
            <span className="font-mono text-slate-400 block text-xs uppercase tracking-wider truncate">
              {t("dashboard.uptimeShield")}
            </span>
            <span
              className={`font-mono tabular-nums text-base font-semibold block mt-1 ${
                shieldHealthy ? "text-emerald-300" : "text-amber-300"
              }`}
            >
              {effectiveShield.toFixed(1)}%
            </span>
            <span className="text-xs text-slate-500 block mt-0.5 truncate tabular-nums">
              {t("dashboard.slaFloor")}
            </span>
          </div>

          <div className="min-w-0 bg-slate-950 p-3 rounded-xl border border-slate-800">
            <span className="font-mono text-slate-400 block text-xs uppercase tracking-wider truncate">
              {t("dashboard.dbLatency")}
            </span>
            <span className="font-mono tabular-nums text-base font-semibold text-cyan-300 block mt-1">
              {healthData?.meshLedger?.dbLatencyMs !== undefined
                ? `${healthData.meshLedger.dbLatencyMs}ms`
                : "<200ms"}
            </span>
            <span className="text-xs text-slate-500 block mt-0.5 truncate">
              {healthData?.meshLedger?.dbStatus || "MongoDB bzr-db"}
            </span>
          </div>
        </div>

        {heartbeat.warning && (
          <div className="text-xs text-amber-200 bg-amber-950/40 border border-amber-800/70 rounded-xl p-2.5 leading-snug">
            {heartbeat.warning}
          </div>
        )}
      </section>

      {/* Genesis LP Staking Pool & Epoch Ledger */}
      <StakingPoolCard
        pioneerUid={activePioneerUid}
        stellarAddress={pioneer?.publicKey}
        governanceTier={effectiveTier}
        defaultUptimeShieldPct={Math.round(effectiveShield)}
        hasPassport={hasPassport}
        isFrozen={isNodeFrozen}
        onExecuteStake={executeStakePayment}
      />

      <StakingPoolEpochLedger
        poolId="GENESIS_LP_1000_PI"
        pioneerUid={activePioneerUid || undefined}
      />

      {/* Tier 5 Genesis / Founder Oversight Clearance Card */}
      <section
        aria-label="Tier 5 and Founder Clearance"
        className={`rounded-2xl border p-3.5 space-y-3 ${
          isFounder || elderSectionPerm.allowed
            ? "border-amber-800/70 bg-amber-950/25 text-amber-200"
            : "border-slate-800 bg-slate-900 text-slate-400"
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            {isFounder || elderSectionPerm.allowed ? (
              <Crown className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" strokeWidth={1.75} />
            ) : (
              <Lock className="w-4 h-4 shrink-0 text-slate-500 mt-0.5" strokeWidth={1.75} />
            )}
            <div className="min-w-0">
              <span className="font-semibold block text-sm text-slate-100 truncate">
                {isFounder
                  ? t("dashboard.founderOversight")
                  : elderSectionPerm.allowed
                  ? t("dashboard.elderClearanceActive")
                  : t("dashboard.elderControlsLocked")}
              </span>
              <span className="text-xs text-slate-300 block leading-relaxed mt-0.5">
                {isFounder
                  ? effectiveTier < 5
                    ? `T${effectiveTier} · ${t("dashboard.founderOversightDesc")}`
                    : t("dashboard.founderOversightDesc")
                  : elderSectionPerm.allowed
                  ? t("dashboard.elderClearanceDesc")
                  : t("dashboard.elderLockedDesc")}
              </span>
            </div>
          </div>
          <span
            className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-xs font-semibold ${
              isFounder || elderSectionPerm.allowed
                ? "border-amber-700/80 bg-amber-950/70 text-amber-300"
                : "border-slate-700 bg-slate-950 text-slate-400"
            }`}
          >
            {isFounder
              ? "CHAMBER 1"
              : elderSectionPerm.allowed
              ? "T5 UNLOCKED"
              : "T5 GATE"}
          </span>
        </div>

        {isFounder ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Link
              href="/founder"
              className="min-h-11 px-3 py-2 rounded-xl border border-amber-700/80 bg-slate-950 hover:border-amber-500 text-amber-200 font-mono text-xs font-semibold flex items-center justify-between gap-2 transition-colors"
            >
              <span className="truncate">{t("dashboard.founderConsole")}</span>
              <ArrowRight className="w-4 h-4 shrink-0 rtl:rotate-180" strokeWidth={1.75} />
            </Link>
            <Link
              href="/mesh/escrow"
              className="min-h-11 px-3 py-2 rounded-xl border border-slate-700 bg-slate-950 hover:border-cyan-600 text-cyan-200 font-mono text-xs font-semibold flex items-center justify-between gap-2 transition-colors"
            >
              <span className="truncate">{t("dashboard.disputeOversight")}</span>
              <ArrowRight className="w-4 h-4 shrink-0 rtl:rotate-180" strokeWidth={1.75} />
            </Link>
            {effectiveTier < 5 && (
              <button
                type="button"
                onClick={() => setSelectedTier(5)}
                className="sm:col-span-2 min-h-11 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-mono text-xs font-semibold shrink-0 whitespace-nowrap transition-colors cursor-pointer"
              >
                {t("dashboard.restoreT5Preview")}
              </button>
            )}
          </div>
        ) : elderSectionPerm.allowed ? (
          <Link
            href="/mesh/escrow"
            className="w-full min-h-11 px-3 py-2 rounded-xl border border-amber-700/80 bg-slate-950 hover:border-amber-500 text-amber-200 font-mono text-xs font-semibold flex items-center justify-between gap-2 transition-colors"
          >
            <span className="truncate">{t("dashboard.openElderPortal")}</span>
            <ArrowRight className="w-4 h-4 shrink-0 rtl:rotate-180" strokeWidth={1.75} />
          </Link>
        ) : (
          <Link
            href="/academy"
            className="w-full min-h-11 px-3 py-2 rounded-xl border border-slate-800 bg-slate-950 hover:border-slate-700 text-slate-200 font-mono text-xs font-semibold flex items-center justify-between gap-2 transition-colors"
          >
            <span className="truncate">{t("dashboard.progressToT5")}</span>
            <ArrowRight className="w-4 h-4 shrink-0 text-slate-400 rtl:rotate-180" strokeWidth={1.75} />
          </Link>
        )}
      </section>

      {/* Quick Sector Navigation */}
      <nav aria-label="Sector Links" className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2.5">
        <Link
          href={`/governance?tier=${effectiveTier}`}
          className="min-h-11 min-w-0 px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-800 hover:border-cyan-700/70 flex items-center justify-between gap-2 transition-colors duration-150"
        >
          <span className="flex items-center gap-1.5 min-w-0 text-xs sm:text-sm text-cyan-300 font-semibold">
            <Shield className="w-4 h-4 shrink-0" strokeWidth={1.75} />
            <span className="truncate">{t("dashboard.governance")}</span>
          </span>
          <ArrowRight className="w-4 h-4 shrink-0 text-slate-500 rtl:rotate-180" strokeWidth={1.75} />
        </Link>

        <Link
          href={
            validatorSectionPerm.allowed
              ? `/mesh/node?tier=${effectiveTier}`
              : "#"
          }
          aria-disabled={!validatorSectionPerm.allowed}
          onClick={(e) => {
            if (!validatorSectionPerm.allowed) e.preventDefault();
          }}
          className={`min-h-11 min-w-0 px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-2 transition-colors duration-150 ${
            validatorSectionPerm.allowed
              ? "bg-slate-900 border-slate-800 hover:border-emerald-700/70 text-emerald-300"
              : "bg-slate-950 border-slate-800/80 text-slate-500 cursor-not-allowed"
          }`}
        >
          <span className="text-xs sm:text-sm font-semibold flex items-center gap-1.5 min-w-0">
            {!validatorSectionPerm.allowed && (
              <Lock className="w-4 h-4 shrink-0 text-amber-400" strokeWidth={1.75} />
            )}
            <span className="truncate">{t("dashboard.depinNode")}</span>
          </span>
          <ArrowRight className="w-4 h-4 shrink-0 text-slate-500 rtl:rotate-180" strokeWidth={1.75} />
        </Link>
      </nav>
    </div>
  );
}
