// Location: components/academy/AdvancedProtectionDrawer.tsx
"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ChevronDown,
  ChevronUp,
  Fingerprint,
  KeyRound,
  Shield,
  ShieldAlert,
  Clock,
  ArrowRight,
  Lock,
  Terminal,
  MessageSquare,
  BookOpen,
  RotateCcw,
} from "lucide-react";
import PasskeyEnrollmentCard from "@/components/PasskeyEnrollmentCard";
import HeirRegistryConsole from "@/components/HeirRegistryConsole";
import HeirSuccessionPanel from "@/app/components/dashboard/HeirSuccessionPanel";
import AssetFreezeLock from "@/app/components/AssetFreezeLock";
import GenesisTesterResetCard, {
  isGenesisTesterResetEnabledClient,
} from "@/components/academy/GenesisTesterResetCard";
import type { GovernanceTierLevel } from "@/app/lib/governance/tierRbac";

interface AdvancedProtectionDrawerProps {
  uid: string | null;
  accessToken: string | null;
  walletAddress?: string | null;
  tierLevel: GovernanceTierLevel;
  isFounder: boolean;
  onResetComplete?: () => Promise<void> | void;
}

type ActiveSubTool = "hardening" | "heirs" | "deadman" | "tools" | "testnet-reset" | null;

export default function AdvancedProtectionDrawer({
  uid,
  accessToken,
  walletAddress,
  tierLevel,
  isFounder,
  onResetComplete,
}: AdvancedProtectionDrawerProps) {
  // Hidden / collapsed by default to keep initial Academy onboarding clean
  const [isExpanded, setIsExpanded] = useState(false);
  const [activeTool, setActiveTool] = useState<ActiveSubTool>(null);
  const showGenesisTestnetReset =
    isGenesisTesterResetEnabledClient() && (isFounder || tierLevel >= 5);

  const toggleSubTool = (tool: Exclude<ActiveSubTool, null>) => {
    setActiveTool((prev) => (prev === tool ? null : tool));
  };

  return (
    <section
      aria-label="Advanced Account Protection"
      className="rounded-2xl border border-slate-800 bg-slate-900 overflow-hidden"
    >
      <button
        type="button"
        onClick={() => setIsExpanded((prev) => !prev)}
        aria-expanded={isExpanded}
        className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-800/40 transition-colors duration-150 cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-xl border border-slate-800 bg-slate-950 flex items-center justify-center shrink-0 text-cyan-400">
            <Shield className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-100 truncate">
              Advanced Account Protection (Optional)
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              Passkey enclave, heirs, inactivity timer &amp; steward tools
            </div>
          </div>
        </div>
        <span className="shrink-0 inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-950 px-2 py-1 text-[10px] font-mono text-slate-300">
          <span>{isExpanded ? "Hide" : "Show"}</span>
          {isExpanded ? (
            <ChevronUp className="w-3.5 h-3.5" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" />
          )}
        </span>
      </button>

      {isExpanded && (
        <div className="border-t border-slate-800 p-3.5 space-y-3 bg-slate-950/60">
          <p className="text-xs text-slate-400 leading-relaxed">
            These safeguards are completely optional and stay tucked away during initial onboarding. Enable them whenever you are ready.
          </p>

          {/* 1. Wallet Hardening & Passkey Enclave */}
          <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSubTool("hardening")}
              aria-expanded={activeTool === "hardening"}
              className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-800/40 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2 text-xs font-semibold text-emerald-300 min-w-0">
                <Fingerprint className="w-4 h-4 shrink-0 text-emerald-400" />
                <span className="truncate">Wallet Hardening &amp; Passkey Enclave</span>
              </span>
              <span className="shrink-0 font-mono text-[10px] text-slate-400">
                {activeTool === "hardening" ? "Close" : "Open"}
              </span>
            </button>

            {activeTool === "hardening" && (
              <div className="border-t border-slate-800 p-3 space-y-2.5">
                <PasskeyEnrollmentCard />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Link
                    href="/academy/vault"
                    className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-800 bg-slate-950 hover:border-slate-700 text-xs font-medium text-cyan-300 flex items-center justify-between gap-2 transition-colors"
                  >
                    <span>Inspect Vault &amp; Shield</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </Link>
                  <Link
                    href="/academy/security"
                    className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-800 bg-slate-950 hover:border-slate-700 text-xs font-medium text-emerald-300 flex items-center justify-between gap-2 transition-colors"
                  >
                    <span>Safety Checklist Drill</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </Link>
                </div>
              </div>
            )}
          </div>

          {/* 2. Heir Declaration & Succession */}
          <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSubTool("heirs")}
              aria-expanded={activeTool === "heirs"}
              className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-800/40 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2 text-xs font-semibold text-cyan-300 min-w-0">
                <KeyRound className="w-4 h-4 shrink-0 text-cyan-400" />
                <span className="truncate">Heir Declaration &amp; Succession</span>
              </span>
              <span className="shrink-0 font-mono text-[10px] text-slate-400">
                {activeTool === "heirs" ? "Close" : "Open"}
              </span>
            </button>

            {activeTool === "heirs" && (
              <div className="border-t border-slate-800 p-3 space-y-3">
                {!uid ? (
                  <div className="rounded-xl border border-amber-800/70 bg-amber-950/30 p-3 text-xs text-amber-200">
                    Sign in with Pi first to seal your designated heir addresses.
                  </div>
                ) : tierLevel < 2 && !isFounder ? (
                  <div className="rounded-xl border border-amber-800/70 bg-amber-950/30 p-3 text-xs text-amber-200 flex items-start gap-2">
                    <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      Complete Step 1 (Member level) before registering heir allocations.
                    </span>
                  </div>
                ) : (
                  <HeirRegistryConsole
                    citizenUID={uid}
                    liveAccessToken={accessToken || ""}
                  />
                )}
              </div>
            )}
          </div>

          {/* 3. Dead-Man's Switch / Inactivity Timer & Emergency Freeze */}
          <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSubTool("deadman")}
              aria-expanded={activeTool === "deadman"}
              className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-800/40 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2 text-xs font-semibold text-amber-300 min-w-0">
                <Clock className="w-4 h-4 shrink-0 text-amber-400" />
                <span className="truncate">Dead-Man&apos;s Switch &amp; Safety Freeze</span>
              </span>
              <span className="shrink-0 font-mono text-[10px] text-slate-400">
                {activeTool === "deadman" ? "Close" : "Open"}
              </span>
            </button>

            {activeTool === "deadman" && (
              <div className="border-t border-slate-800 p-3 space-y-3">
                {isFounder || tierLevel >= 5 ? (
                  <HeirSuccessionPanel
                    founderAddress={walletAddress || uid || ""}
                    isFounder={isFounder}
                  />
                ) : (
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs text-slate-300 leading-relaxed">
                    Standard Pioneer accounts use a 90-day inactivity check-in policy paired with your sealed Heir Allocation Registry. Founding Council succession timers unlock at Level 5.
                  </div>
                )}

                <div className="rounded-xl border border-rose-800/60 bg-rose-950/20 p-3 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-300">
                    <ShieldAlert className="w-4 h-4 shrink-0 text-rose-400" />
                    <span>Emergency Account Safety Lock</span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    If you ever suspect unauthorized access, hold below for 3 seconds to pause write actions on your account.
                  </p>
                  <AssetFreezeLock />
                  <Link
                    href="/recovery"
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-800 bg-slate-950 hover:border-slate-700 text-xs font-medium text-cyan-300 flex items-center justify-between gap-2 transition-colors"
                  >
                    <span>Open Non-Custodial Recovery Page</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </Link>
                </div>
              </div>
            )}
          </div>

          {/* 4. Advanced Academy Modules & Steward Tools */}
          <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSubTool("tools")}
              aria-expanded={activeTool === "tools"}
              className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-800/40 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2 text-xs font-semibold text-slate-200 min-w-0">
                <Terminal className="w-4 h-4 shrink-0 text-cyan-400" />
                <span className="truncate">Advanced Labs &amp; Reference Guides</span>
              </span>
              <span className="shrink-0 font-mono text-[10px] text-slate-400">
                {activeTool === "tools" ? "Close" : "Open"}
              </span>
            </button>

            {activeTool === "tools" && (
              <div className="border-t border-slate-800 p-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Link
                  href="/academy/dao-architecture"
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-800 bg-slate-950 hover:border-slate-700 text-xs text-slate-200 flex items-center justify-between gap-2"
                >
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <BookOpen className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="truncate">DAO Rules Guide</span>
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                </Link>
                <Link
                  href="/academy/elders-chat"
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-800 bg-slate-950 hover:border-slate-700 text-xs text-slate-200 flex items-center justify-between gap-2"
                >
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <MessageSquare className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="truncate">Elders Help Chat</span>
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                </Link>
                <Link
                  href="/academy/protocol-forge"
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-800 bg-slate-950 hover:border-slate-700 text-xs text-slate-200 flex items-center justify-between gap-2"
                >
                  <span className="truncate">Protocol Rule Sandbox</span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                </Link>
                <Link
                  href="/academy/remote-tunnel"
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-800 bg-slate-950 hover:border-slate-700 text-xs text-slate-200 flex items-center justify-between gap-2"
                >
                  <span className="truncate">SoloHost Steward Manual</span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                </Link>
                <Link
                  href="/academy/senior-chat"
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-800 bg-slate-950 hover:border-slate-700 text-xs text-slate-200 flex items-center justify-between gap-2 sm:col-span-2"
                >
                  <span className="truncate">Steward &amp; Elder Coordination Channel</span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                </Link>
              </div>
            )}
          </div>

          {/* 5. Testnet-Only Genesis Tester Reset (Hidden by Default) */}
          {showGenesisTestnetReset && (
            <div className="rounded-xl border border-amber-800/60 bg-slate-900 overflow-hidden">
              <button
                type="button"
                onClick={() => toggleSubTool("testnet-reset")}
                aria-expanded={activeTool === "testnet-reset"}
                className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-800/40 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 text-xs font-semibold text-amber-300 min-w-0">
                  <RotateCcw className="w-4 h-4 shrink-0 text-amber-400" />
                  <span className="truncate">Genesis Tester Reset (Testnet Only)</span>
                </span>
                <span className="shrink-0 font-mono text-[10px] text-slate-400">
                  {activeTool === "testnet-reset" ? "Close" : "Open"}
                </span>
              </button>

              {activeTool === "testnet-reset" && (
                <div className="border-t border-slate-800 p-3">
                  <GenesisTesterResetCard
                    tierLevel={tierLevel}
                    isFounder={isFounder}
                    onResetComplete={onResetComplete}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
