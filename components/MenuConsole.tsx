// Location: components/MenuConsole.tsx
"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PasskeyEnrollmentCard from "@/components/PasskeyEnrollmentCard";
import LanguageSwitcher from "@/components/i18n/LanguageSwitcher";
import PioneerThemeSwitcher from "@/components/theme/PioneerThemeSwitcher";
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Coins,
  Crown,
  Globe,
  Landmark,
  LogOut,
  Menu,
  RefreshCw,
  Shield,
  ShieldCheck,
  User,
} from "lucide-react";
import { useAuth } from "@/app/context/AuthContext";
import { useIsMainnet } from "@/context/RealmContext";
import { useLanguage } from "@/context/LanguageContext";
import {
  GOVERNANCE_TIER_META,
  normalizeTierLevel,
} from "@/app/lib/governance/tierRbac";

export type MenuToolPanel = "tier-role" | "deadman" | null;

interface MenuConsoleProps {
  activePanel?: MenuToolPanel;
  onSelectPanel?: (panel: MenuToolPanel) => void;
}

export default function MenuConsole({
  activePanel = null,
  onSelectPanel,
}: MenuConsoleProps) {
  const router = useRouter();
  const { pioneer, logout, isFounder, switchFounderRole } = useAuth();
  const [localPanel, setLocalPanel] = useState<MenuToolPanel>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const isMainnet = useIsMainnet();
  const { t } = useLanguage();

  const currentPanel = onSelectPanel ? activePanel : localPanel;

  const tierLevel = normalizeTierLevel(pioneer?.tier ?? 1);
  const tierMeta = GOVERNANCE_TIER_META[tierLevel];

  const configuredFounderUid = (
    process.env.NEXT_PUBLIC_FOUNDER_PI_UID || ""
  ).trim();
  const canRestoreFounder =
    isFounder ||
    String(pioneer?.tier || "").toUpperCase() === "BAZAAR_FOUNDER" ||
    String(pioneer?.role || "").toUpperCase() === "BAZAAR_FOUNDER" ||
    String(pioneer?.role || "").toUpperCase() === "FOUNDER" ||
    Boolean(
      configuredFounderUid &&
        pioneer?.uid &&
        pioneer.uid.trim() === configuredFounderUid
    );

  const toggleToolPanel = (panel: Exclude<MenuToolPanel, null>) => {
    const nextPanel: MenuToolPanel = currentPanel === panel ? null : panel;
    if (onSelectPanel) {
      onSelectPanel(nextPanel);
    } else {
      setLocalPanel(nextPanel);
    }
    if (nextPanel) {
      requestAnimationFrame(() => {
        const targetId =
          nextPanel === "tier-role"
            ? "founder-account-tier"
            : "deadman-registry";
        document
          .getElementById(targetId)
          ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    }
  };

  const handleLogout = () => {
    logout();
    router.replace("/scan");
  };

  const handleQuickRestoreFounder = async () => {
    setRestoring(true);
    setRestoreError(null);
    try {
      await switchFounderRole({
        targetTier: "BAZAAR_FOUNDER",
        requestedRole: "FOUNDER",
        allowDevOverride: process.env.NODE_ENV !== "production",
      });
      router.push("/founder");
    } catch (err: any) {
      setRestoreError(err?.message || "RESTORE_FOUNDER_FAILED");
    } finally {
      setRestoring(false);
    }
  };

  return (
    <section className="space-y-3 text-slate-100">
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Menu className="h-4 w-4 shrink-0 text-cyan-400" />
          <h1 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-100 truncate">
            {t("menu.title")}
          </h1>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`whitespace-nowrap inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
              isMainnet
                ? "border-emerald-700/80 bg-emerald-950/70 text-emerald-300"
                : "border-amber-700/80 bg-amber-950/70 text-amber-300"
            }`}
          >
            <Coins className="h-3 w-3 shrink-0" />
            <span>{isMainnet ? t("menu.realmMainnetPill") : t("menu.realmTestnetPill")}</span>
          </span>
          <span
            className={`whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${tierMeta.badgeClass}`}
          >
            {tierMeta.shortLabel}
          </span>
        </div>
      </div>

      {/* Host-Aware Realm Indicator */}
      <div
        className={`rounded-xl border px-3 py-2 font-mono text-[11px] leading-snug ${
          isMainnet
            ? "border-emerald-800/60 bg-emerald-950/25 text-emerald-200"
            : "border-amber-800/60 bg-amber-950/25 text-amber-200"
        }`}
      >
        {isMainnet ? t("menu.realmMainnetNote") : t("menu.realmTestnetNote")}
      </div>

      {/* Session & Role Card */}
      <div className="rounded-xl border border-slate-800 bg-slate-900 p-3.5 space-y-1.5 text-xs">
        <div className="flex items-center gap-1.5 font-mono font-semibold text-cyan-300">
          <User className="h-3.5 w-3.5 shrink-0" />
          <span>{t("menu.pioneerAccount")}</span>
        </div>
        <div className="text-xs text-slate-200">
          {t("menu.account")}: <strong className="text-slate-50">{pioneer?.username || t("menu.guestUnsynced")}</strong>
        </div>
        <div className="font-mono text-[11px] text-slate-400">
          {t("menu.status")}:{" "}
          <span className="text-emerald-300">
            {pioneer?.status || "SYNCING"}
          </span>{" "}
          · {t("menu.role")}: <span className="text-cyan-300">{pioneer?.role || "CITIZEN"}</span>
        </div>
        {pioneer?.uid && (
          <div className="font-mono text-[10px] text-slate-500 truncate">
            UID: {pioneer.uid}
          </div>
        )}
      </div>

      {/* Global 6 Language & Region Settings */}
      <div className="rounded-xl border border-slate-800 bg-slate-900 p-3.5 space-y-2.5 text-xs">
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5 font-mono font-semibold text-slate-200">
            <Globe className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <span>{t("menu.languageCardTitle")}</span>
          </div>
          <p className="text-[11px] text-slate-400 leading-snug">
            {t("menu.languageCardDesc")}
          </p>
        </div>
        <LanguageSwitcher variant="grid" />
      </div>

      {/* Pioneer 4-Mode Appearance & Custom Theme Studio */}
      <PioneerThemeSwitcher variant="studio" />

      {/* Primary Services & Web3 DAO Hub */}
      <div className="rounded-xl border border-slate-800 bg-slate-900 p-3.5 space-y-2.5 text-xs">
        <div className="flex items-center gap-1.5 font-mono font-semibold text-slate-200">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
          <span>{t("menu.servicesHub")}</span>
        </div>

        <Link
          href="/governance"
          className="min-h-[48px] rounded-xl border border-cyan-800/70 bg-cyan-950/30 px-3 py-2.5 flex items-center justify-between gap-2 hover:border-cyan-600/80 transition-colors"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Landmark className="h-4 w-4 shrink-0 text-cyan-400" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-cyan-200 truncate">
                {t("menu.daoHubTitle")}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {t("menu.daoHubDesc")}
              </div>
            </div>
          </div>
          <ArrowUpRight className="h-4 w-4 shrink-0 text-cyan-400" />
        </Link>

        <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
          <Link
            href="/dashboard/marketplace"
            className="min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 flex items-center justify-between gap-1 hover:border-cyan-700/70 text-slate-200 transition-colors"
          >
            <span className="truncate">{t("menu.marketplace")}</span>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          </Link>
          <Link
            href="/mesh/escrow"
            className="min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 flex items-center justify-between gap-1 hover:border-cyan-700/70 text-slate-200 transition-colors"
          >
            <span className="truncate">{t("menu.escrowVault")}</span>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          </Link>
          <Link
            href="/dashboard"
            className="min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 flex items-center justify-between gap-1 hover:border-emerald-700/70 text-slate-200 transition-colors"
          >
            <span className="truncate">{t("menu.vaultStake")}</span>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          </Link>
          <Link
            href="/academy"
            className="min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 flex items-center justify-between gap-1 hover:border-emerald-700/70 text-slate-200 transition-colors"
          >
            <span className="truncate">
              {isMainnet ? t("menu.academyReadOnly") : t("menu.academy")}
            </span>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          </Link>
          <Link
            href="/council"
            className="min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 flex items-center justify-between gap-1 hover:border-cyan-700/70 text-slate-200 transition-colors"
          >
            <span className="truncate">{t("menu.councilHall")}</span>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          </Link>
          {canRestoreFounder && (
            <Link
              href="/mesh/guardian"
              className="min-h-11 rounded-xl border border-cyan-800/70 bg-cyan-950/25 px-3 py-2 text-cyan-200 flex items-center justify-between gap-1 hover:border-cyan-600/70 transition-colors min-w-0"
            >
              <span className="truncate">{t("menu.guardianMesh")}</span>
              <ArrowUpRight className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
            </Link>
          )}
          {isFounder && (
            <Link
              href="/founder"
              className="min-h-11 rounded-xl border border-amber-700/70 bg-amber-950/30 px-3 py-2 text-amber-300 flex items-center justify-between gap-1 hover:bg-amber-950/50 transition-colors"
            >
              <span className="flex items-center gap-1 truncate">
                <Crown className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span className="truncate">{t("menu.founder")}</span>
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            </Link>
          )}
          {canRestoreFounder && (
            <button
              type="button"
              aria-expanded={currentPanel === "tier-role"}
              onClick={() => toggleToolPanel("tier-role")}
              className={`min-h-11 rounded-xl border px-3 py-2 flex items-center justify-between min-w-0 cursor-pointer text-left transition-colors ${
                currentPanel === "tier-role"
                  ? "border-amber-500 bg-amber-950/50 text-amber-100"
                  : "border-amber-800/60 bg-amber-950/20 text-amber-200 hover:border-amber-600/60"
              }`}
            >
              <span className="truncate">{t("menu.founderTierTool")}</span>
              <span className="text-[10px] text-amber-400 shrink-0 ml-1">
                {currentPanel === "tier-role" ? "OPEN" : "TOOL"}
              </span>
            </button>
          )}
        </div>

        {/* One-tap Founder Recovery when testing downgraded T1-T4 tiers */}
        {canRestoreFounder && !isFounder && (
          <div className="pt-1 space-y-1.5">
            <button
              type="button"
              disabled={restoring}
              onClick={handleQuickRestoreFounder}
              className="w-full min-h-11 rounded-xl border border-amber-700/80 bg-amber-950/50 px-3 py-2 font-mono text-xs font-semibold text-amber-200 hover:bg-amber-900/50 flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {restoring ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
              ) : (
                <Crown className="h-3.5 w-3.5 text-amber-400" />
              )}
              <span>{t("menu.restoreFounder")}</span>
            </button>
            {restoreError && (
              <p className="font-mono text-[11px] text-rose-300">{restoreError}</p>
            )}
          </div>
        )}
      </div>

      {/* Optional Advanced Security Drawer (Collapsed by Default) */}
      <div className="rounded-xl border border-slate-800 bg-slate-900 p-3.5 space-y-2.5 text-xs">
        <button
          type="button"
          onClick={() => setAdvancedOpen((prev) => !prev)}
          aria-expanded={advancedOpen}
          className="w-full min-h-11 flex items-center justify-between gap-2 text-left cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Shield className="h-4 w-4 shrink-0 text-amber-400" />
            <div className="min-w-0">
              <div className="font-mono text-xs font-semibold text-slate-100 truncate">
                {t("menu.advancedSecurity")}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {t("menu.advancedSecurityDesc")}
              </div>
            </div>
          </div>
          {advancedOpen ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
          )}
        </button>

        {advancedOpen && (
          <div className="space-y-3 pt-2 border-t border-slate-800">
            <button
              type="button"
              aria-expanded={currentPanel === "deadman"}
              onClick={() => toggleToolPanel("deadman")}
              className={`w-full min-h-11 rounded-xl border px-3 py-2 flex items-center justify-between min-w-0 cursor-pointer text-left font-mono text-xs transition-colors ${
                currentPanel === "deadman"
                  ? "border-cyan-500 bg-cyan-950/50 text-cyan-100"
                  : "border-slate-700 bg-slate-950 text-slate-200 hover:border-cyan-700/70"
              }`}
            >
              <span className="truncate">{t("menu.heirRegistry")}</span>
              <span className="text-[10px] text-cyan-300 shrink-0 ml-1">
                {currentPanel === "deadman" ? "OPEN" : "CONFIGURE"}
              </span>
            </button>

            <PasskeyEnrollmentCard />
          </div>
        )}
      </div>

      {/* Log Out Action */}
      <button
        type="button"
        onClick={handleLogout}
        className="w-full min-h-11 rounded-xl border border-rose-800/80 bg-rose-950/40 px-3 py-2.5 font-mono text-xs font-semibold text-rose-200 hover:bg-rose-900/50 flex items-center justify-center gap-2 cursor-pointer transition-colors"
      >
        <LogOut className="h-3.5 w-3.5 shrink-0" />
        <span>{t("menu.logOut")}</span>
      </button>
    </section>
  );
}
