// Location: app/academy/module-02/page.tsx
"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import PioneerAuthGate from "@/app/components/PioneerAuthGate";
import PiPaymentForge from "@/app/components/PiPaymentForge";
import {
  CANONICAL_TESTNET_PINET_ORIGIN,
  resolveIsMainnetClient,
} from "@/lib/pi/piClientEnv";
import {
  getLaymanRoleLabel,
  getLaymanTierMeta,
  normalizeCompletedModuleList,
} from "@/lib/governance/academyCurriculum";
import {
  Loader2,
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  ShieldCheck,
  Vote,
  CheckCircle2,
  AlertTriangle,
  Wrench,
  Coins,
  Repeat,
  RefreshCw,
  ArrowDownUp,
  Sparkles,
} from "lucide-react";

const COMMUNITY_GROUPS = [
  { name: "Getting Started (Lvl 1)", share: "20%" },
  { name: "Members (Lvl 2)", share: "20%" },
  { name: "Builders (Lvl 3)", share: "20%" },
  { name: "Network Stewards (Lvl 4)", share: "20%" },
  { name: "Founding Elders (Lvl 5)", share: "20%" },
];

const TEST_PI_AMOUNT = 1;
const TEST_MBZR_AMOUNT = 1000;

interface BalanceState {
  mbzrBalance: number;
  dormancyPiBalance: number;
  mintedPiTotal: number;
  tier: string;
  roleLabel: string;
}

export default function Module02Governance() {
  const { pioneer, login, syncSessionFromServer } = useAuth();
  const router = useRouter();

  const [isLoadingState, setIsLoadingState] = useState(true);
  const [isMinting, setIsMinting] = useState(false);
  const [isRedeeming, setIsRedeeming] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [showPiWalletOption, setShowPiWalletOption] = useState(false);

  const [isCompleted, setIsCompleted] = useState(false);
  const [mintTxHash, setMintTxHash] = useState<string | null>(null);
  const [redeemTxHash, setRedeemTxHash] = useState<string | null>(null);
  const [hasMinted1Pi, setHasMinted1Pi] = useState(false);
  const [hasRedeemed1000Mbzr, setHasRedeemed1000Mbzr] = useState(false);

  const [balances, setBalances] = useState<BalanceState>({
    mbzrBalance: 0,
    dormancyPiBalance: 0,
    mintedPiTotal: 0,
    tier: pioneer?.tier || "CITIZEN",
    roleLabel: "Community Pioneer",
  });

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isMainnet, setIsMainnet] = useState<boolean>(
    () => process.env.NEXT_PUBLIC_PI_SANDBOX === "false"
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    setIsMainnet(resolveIsMainnetClient(window.location.hostname));
  }, []);

  const piLabel = isMainnet ? "Pi" : "Test-Pi";
  const piLabelUpper = isMainnet ? "PI" : "TEST-PI";
  const walletStakeAmount = isMainnet ? 0.1 : 1;

  const identifier = (pioneer?.uid || pioneer?.username || "").trim();

  const loadProgressAndBalances = useCallback(async () => {
    if (!identifier) {
      setIsLoadingState(false);
      return;
    }

    setIsLoadingState(true);
    try {
      const [progressRes, sortingRes] = await Promise.all([
        fetch(`/api/academy/progress?uid=${encodeURIComponent(identifier)}`, {
          cache: "no-store",
        }),
        fetch(`/api/sorting-hat?uid=${encodeURIComponent(identifier)}`, {
          cache: "no-store",
        }),
      ]);

      let nextTier = String(pioneer?.tier || "CITIZEN");
      let nextRoleLabel = "Community Pioneer";
      let nextMbzr = 0;
      let nextDormancyPi = 0;
      let nextMintedPi = 0;

      if (progressRes.ok) {
        const data = await progressRes.json();
        const canonical = normalizeCompletedModuleList(
          data?.canonicalPhases ?? data?.completedModules
        );
        setIsCompleted(canonical.includes("MODULE_02"));

        if (typeof data?.mbzrBalance === "number") {
          nextMbzr = data.mbzrBalance;
        }
        if (typeof data?.dormancyPiBalance === "number") {
          nextDormancyPi = data.dormancyPiBalance;
        }
        if (typeof data?.mintedPiTotal === "number") {
          nextMintedPi = data.mintedPiTotal;
        }
        if (data?.tier) {
          nextTier = String(data.tier);
        }

        if (data?.swapRoundTrip?.hasMinted1Pi) {
          setHasMinted1Pi(true);
          if (data.swapRoundTrip.latestMintTxHash) {
            setMintTxHash((prev) => prev || data.swapRoundTrip.latestMintTxHash);
          }
        }
        if (data?.swapRoundTrip?.hasRedeemed1000Mbzr) {
          setHasRedeemed1000Mbzr(true);
          if (data.swapRoundTrip.latestRedeemTxHash) {
            setRedeemTxHash(
              (prev) => prev || data.swapRoundTrip.latestRedeemTxHash
            );
          }
        }
      }

      if (sortingRes.ok) {
        const sData = await sortingRes.json();
        const evaluation = sData?.evaluation;
        if (evaluation?.assignedRole) {
          nextRoleLabel = getLaymanRoleLabel(evaluation.assignedRole);
        }
        if (evaluation?.storedTier) {
          nextTier = String(evaluation.storedTier);
        }
      }

      setBalances({
        mbzrBalance: nextMbzr,
        dormancyPiBalance: nextDormancyPi,
        mintedPiTotal: nextMintedPi,
        tier: nextTier,
        roleLabel: nextRoleLabel,
      });
    } catch (err) {
      console.error("[MODULE_02] Failed to load progress & balances:", err);
    } finally {
      setIsLoadingState(false);
    }
  }, [identifier, pioneer?.tier]);

  useEffect(() => {
    void loadProgressAndBalances();
  }, [loadProgressAndBalances]);

  const recordModule02Completion = useCallback(async () => {
    if (!identifier) {
      setErrorMessage("Please sign in with Pi before saving your progress.");
      return false;
    }

    setIsSyncing(true);
    setErrorMessage(null);

    try {
      const res = await fetch("/api/academy/genesis-upgrade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid: identifier,
          moduleId: "MODULE_02",
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        setErrorMessage(
          data?.error || "Could not save Step 2 right now. Please try again."
        );
        return false;
      }

      const nextTier = data?.tier || balances.tier || "ACADEMY_CORE";
      const nextStatus = data?.status || "ACTIVE";

      setIsCompleted(true);
      if (pioneer?.uid) {
        login({
          uid: pioneer.uid,
          username: pioneer.username,
          tier: nextTier as any,
          status: nextStatus as any,
        });
      }

      await Promise.all([
        syncSessionFromServer(pioneer?.uid),
        loadProgressAndBalances(),
      ]);

      const tierLabel = getLaymanTierMeta(nextTier).badgeLabel;
      setStatusMessage(
        `Round-trip swap verified & Step 2 cleared! Your level is synced (${tierLabel}).`
      );
      return true;
    } catch (err: any) {
      console.error("[MODULE_02] Completion Sync Fault:", err);
      setErrorMessage("Network error while saving Step 2. Please try again.");
      return false;
    } finally {
      setIsSyncing(false);
    }
  }, [
    balances.tier,
    identifier,
    loadProgressAndBalances,
    login,
    pioneer?.uid,
    pioneer?.username,
    syncSessionFromServer,
  ]);

  // Sub-step 1: Lock/convert 1 Test-Pi -> 1,000 mBZR via POST /api/mint
  const handleConvert1PiTo1000Mbzr = async (externalTxId?: string) => {
    if (!identifier) {
      setErrorMessage("Please sign in with Pi before starting the swap test.");
      return;
    }

    setIsMinting(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const res = await fetch("/api/mint", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid: identifier,
          amount: TEST_PI_AMOUNT,
          piAmount: TEST_PI_AMOUNT,
          lockedPiAmount: TEST_PI_AMOUNT,
          l1TxSignature:
            externalTxId || `step2_test_pi_lock_${identifier}_${Date.now()}`,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setErrorMessage(
          data?.error || `Could not convert 1 ${piLabel} to 1,000 mBZR right now.`
        );
        return;
      }

      setHasMinted1Pi(true);
      setMintTxHash(data.txHash || data.txSignature || "CONFIRMED");

      if (data?.pioneerBalances) {
        setBalances((prev) => ({
          ...prev,
          mbzrBalance: Number(data.pioneerBalances.mbzrBalance ?? prev.mbzrBalance),
          dormancyPiBalance: Number(
            data.pioneerBalances.dormancyPiBalance ?? prev.dormancyPiBalance
          ),
          mintedPiTotal: Number(
            data.pioneerBalances.mintedPiTotal ?? prev.mintedPiTotal
          ),
        }));
      }

      if (hasRedeemed1000Mbzr && !isCompleted) {
        await recordModule02Completion();
      } else {
        await loadProgressAndBalances();
        setStatusMessage(
          `Stage 1 complete! 1 ${piLabel} locked and +1,000 mBZR added to your balance. Now swap 1,000 mBZR back to 1 ${piLabel}.`
        );
      }
    } catch (err: any) {
      console.error("[MODULE_02] Mint Fault:", err);
      setErrorMessage(`Network error while converting 1 ${piLabel} to 1,000 mBZR.`);
    } finally {
      setIsMinting(false);
    }
  };

  // Sub-step 2: Swap/redeem 1,000 mBZR -> 1 Test-Pi via POST /api/redeem
  const handleSwap1000MbzrTo1Pi = async () => {
    if (!identifier) {
      setErrorMessage("Please sign in with Pi first.");
      return;
    }

    if (balances.mbzrBalance < TEST_MBZR_AMOUNT) {
      setErrorMessage(
        `You need at least 1,000 mBZR available (current balance: ${balances.mbzrBalance.toLocaleString()} mBZR). Complete Stage 1 first.`
      );
      return;
    }

    setIsRedeeming(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const res = await fetch("/api/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid: identifier,
          amountMbzr: TEST_MBZR_AMOUNT,
          tierBasePenalty: 0,
          monthsElapsed: 0,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setErrorMessage(
          data?.error || `Could not swap 1,000 mBZR back into 1 ${piLabel}.`
        );
        return;
      }

      setHasRedeemed1000Mbzr(true);
      setRedeemTxHash(data.txHash || data.txSignature || "CONFIRMED");

      if (data?.pioneerBalances) {
        setBalances((prev) => ({
          ...prev,
          mbzrBalance: Number(data.pioneerBalances.mbzrBalance ?? prev.mbzrBalance),
          dormancyPiBalance: Number(
            data.pioneerBalances.dormancyPiBalance ?? prev.dormancyPiBalance
          ),
          mintedPiTotal: Number(
            data.pioneerBalances.mintedPiTotal ?? prev.mintedPiTotal
          ),
        }));
      }

      // Automatically record MODULE_02 once the full 1 Test-Pi -> 1,000 mBZR -> 1 Test-Pi loop succeeds
      if (hasMinted1Pi) {
        await recordModule02Completion();
      } else {
        await loadProgressAndBalances();
        setStatusMessage(
          `Stage 2 complete! 1,000 mBZR swapped back into +1 ${piLabel}. Complete Stage 1 if you have not yet locked 1 ${piLabel}.`
        );
      }
    } catch (err: any) {
      console.error("[MODULE_02] Redeem Fault:", err);
      setErrorMessage(`Network error while swapping 1,000 mBZR back to 1 ${piLabel}.`);
    } finally {
      setIsRedeeming(false);
    }
  };

  const hasEnoughMbzrToRedeem = balances.mbzrBalance >= TEST_MBZR_AMOUNT;
  const roundTripComplete = hasMinted1Pi && hasRedeemed1000Mbzr;
  const tierMeta = getLaymanTierMeta(balances.tier);

  if (isMainnet) {
    return (
      <div className="w-full min-w-0 text-slate-100 flex flex-col gap-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <Link
            href="/academy"
            className="min-h-11 px-3 rounded-xl border border-slate-800 bg-slate-900 text-xs font-mono text-slate-300 hover:border-slate-700 hover:text-cyan-300 inline-flex items-center gap-1.5 transition-colors duration-150 shrink-0 whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>Academy</span>
          </Link>
          <span className="shrink-0 whitespace-nowrap text-[11px] font-mono px-2.5 py-1 rounded-md bg-emerald-950/60 border border-emerald-800/70 text-emerald-300 font-semibold">
            Mainnet · Read-Only
          </span>
        </div>

        <section className="rounded-2xl border border-emerald-800/70 bg-slate-900 p-4 space-y-3">
          <div className="flex items-center gap-2 text-emerald-300 font-mono text-xs font-semibold uppercase tracking-wider">
            <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>Step 2 · Community Rules &amp; Swaps (Overview)</span>
          </div>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            On Production Mainnet (0.1 Pi native microtransactions), interactive 1 Test-Pi ↔ 1,000 mBZR mint/redeem swaps are disabled. Review the 5 equal-weight voting groups below or open Academy Sandbox (Testnet) for hands-on swap labs.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {COMMUNITY_GROUPS.map((group) => (
              <div
                key={group.name}
                className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 flex items-center justify-between gap-2 text-xs"
              >
                <span className="text-slate-200 truncate">{group.name}</span>
                <span className="font-mono font-semibold text-cyan-300 shrink-0">
                  {group.share}
                </span>
              </div>
            ))}
          </div>
          <a
            href={`${CANONICAL_TESTNET_PINET_ORIGIN}/academy/module-02`}
            className="w-full min-h-11 px-4 py-2.5 rounded-xl border border-amber-700/70 bg-amber-950/40 hover:bg-amber-900/40 text-amber-200 font-mono text-xs font-semibold flex items-center justify-between gap-2 transition-colors duration-150"
          >
            <span className="truncate">Open Module 02 Lab in Academy Sandbox (1 Test-Pi)</span>
            <ExternalLink className="w-4 h-4 shrink-0 text-amber-300" />
          </a>
        </section>
      </div>
    );
  }

  return (
    <PioneerAuthGate>
      <div className="w-full min-w-0 text-slate-100 flex flex-col gap-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <Link
            href="/academy"
            className="min-h-11 px-3 rounded-xl border border-slate-800 bg-slate-900 text-xs font-mono text-slate-300 hover:border-slate-700 hover:text-cyan-300 inline-flex items-center gap-1.5 transition-colors duration-150 shrink-0 whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>Academy</span>
          </Link>
          <span className="shrink-0 whitespace-nowrap text-[11px] font-mono px-2.5 py-1 rounded-md bg-indigo-950/60 border border-indigo-800/70 text-indigo-300 font-semibold">
            Step 2 of 4
          </span>
        </div>

        {/* Header Card */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-mono font-semibold uppercase tracking-wider text-indigo-300">
                Step 2 · Community Rules &amp; Swaps
              </div>
              <h1 className="mt-1 text-base font-semibold text-slate-50">
                Fair Community Voting &amp; mBZR Swaps
              </h1>
            </div>
            <span
              className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 text-[10px] font-mono font-semibold ${
                isCompleted
                  ? "border-emerald-800/70 bg-emerald-950/60 text-emerald-300"
                  : "border-cyan-800/70 bg-cyan-950/60 text-cyan-300"
              }`}
            >
              {isCompleted ? "Completed" : "Current Step"}
            </span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            Voting power is split evenly across 5 community levels, and everyday swaps follow a fixed 1 {piLabel} = 1,000 mBZR rate. Complete the live round-trip test below to unlock Builder access.
          </p>
        </section>

        {/* Live Pioneer Balances Card */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                <Coins className="w-4 h-4 shrink-0" />
                <span>Your Live Balances</span>
              </h2>
              <p className="text-[11px] text-slate-400 truncate mt-0.5">
                {tierMeta.badgeLabel} · {balances.roleLabel}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadProgressAndBalances()}
              disabled={isLoadingState}
              aria-label="Refresh balances"
              className="min-h-11 min-w-11 px-2.5 rounded-xl border border-slate-800 bg-slate-950 hover:border-slate-700 text-slate-300 text-xs font-mono inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${
                  isLoadingState ? "animate-spin motion-reduce:animate-none" : ""
                }`}
              />
              <span className="hidden sm:inline">Sync</span>
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
              <span className="block text-[10px] font-mono text-slate-400 truncate">
                AVAILABLE mBZR
              </span>
              <span className="mt-0.5 block text-sm font-semibold text-cyan-300 tabular-nums truncate">
                {balances.mbzrBalance.toLocaleString(undefined, {
                  maximumFractionDigits: 2,
                })}
              </span>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
              <span className="block text-[10px] font-mono text-slate-400 truncate">
                RETURNED PI
              </span>
              <span className="mt-0.5 block text-sm font-semibold text-amber-300 tabular-nums truncate">
                {balances.dormancyPiBalance.toLocaleString(undefined, {
                  maximumFractionDigits: 4,
                })}{" "}
                π
              </span>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
              <span className="block text-[10px] font-mono text-slate-400 truncate">
                LOCKED {piLabelUpper}
              </span>
              <span className="mt-0.5 block text-sm font-semibold text-emerald-300 tabular-nums truncate">
                {balances.mintedPiTotal.toLocaleString(undefined, {
                  maximumFractionDigits: 4,
                })}{" "}
                π
              </span>
            </div>
          </div>
        </section>

        {/* E2E 1 Test-Pi <-> 1,000 mBZR Round-Trip Test Card */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3.5">
          <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-2.5">
            <div className="min-w-0">
              <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                <Repeat className="w-4 h-4 shrink-0" />
                <span>Hands-On Swap Test</span>
              </h2>
              <p className="mt-0.5 text-sm font-mono font-semibold text-slate-100 tabular-nums">
                1 {piLabel} → 1,000 mBZR → 1 {piLabel}
              </p>
            </div>
            <span
              className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 text-[10px] font-mono font-semibold ${
                roundTripComplete || isCompleted
                  ? "border-emerald-800/70 bg-emerald-950/60 text-emerald-300"
                  : "border-amber-800/70 bg-amber-950/60 text-amber-300"
              }`}
            >
              {roundTripComplete || isCompleted
                ? "2 / 2 Verified"
                : `${(hasMinted1Pi ? 1 : 0) + (hasRedeemed1000Mbzr ? 1 : 0)} / 2 Done`}
            </span>
          </div>

          {/* Stage 1: Lock 1 Test-Pi -> 1,000 mBZR */}
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-100">
                1. Convert 1 {piLabel} into 1,000 mBZR
              </span>
              <span
                className={`shrink-0 whitespace-nowrap text-[10px] font-mono px-2 py-0.5 rounded border font-semibold ${
                  hasMinted1Pi
                    ? "border-emerald-800/70 bg-emerald-950/60 text-emerald-300"
                    : "border-slate-700 bg-slate-900 text-slate-300"
                }`}
              >
                {hasMinted1Pi ? "Done" : "Step A"}
              </span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Locks 1 {piLabel} at the fixed 1:1,000 rate and credits 1,000 mBZR directly to your account balance.
            </p>

            <button
              type="button"
              onClick={() => void handleConvert1PiTo1000Mbzr()}
              disabled={isMinting || isRedeeming || isSyncing}
              className="w-full min-h-11 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors duration-150 cursor-pointer"
            >
              {isMinting ? (
                <>
                  <Loader2 className="w-4 h-4 shrink-0 animate-spin motion-reduce:animate-none" />
                  <span>Converting 1 {piLabel}...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>
                    {hasMinted1Pi
                      ? `Convert Another 1 ${piLabel} → 1,000 mBZR`
                      : `Convert 1 ${piLabel} → 1,000 mBZR`}
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowPiWalletOption((prev) => !prev)}
              className="w-full min-h-11 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-[11px] font-mono text-slate-300 hover:border-slate-700 hover:text-cyan-300 transition-colors cursor-pointer"
            >
              {showPiWalletOption
                ? "Hide Pi Browser Wallet Checkout"
                : `In Pi Browser? Use Native ${piLabel} Wallet (${walletStakeAmount} ${piLabel} Optional)`}
            </button>

            {showPiWalletOption && (
              <div className="pt-1 border-t border-slate-800/80">
                <PiPaymentForge
                  memo={`Step 2 Swap Test: ${walletStakeAmount} ${piLabel} -> ${walletStakeAmount * 1000} mBZR`}
                  metadata={{ module: "MODULE_02", peg: "1_PI_TO_1000_MBZR" }}
                  onSuccess={(txid) => void handleConvert1PiTo1000Mbzr(txid)}
                />
              </div>
            )}

            {mintTxHash && (
              <p className="text-[11px] font-mono text-emerald-300/90 break-all">
                Mint Receipt: {mintTxHash}
              </p>
            )}
          </div>

          {/* Stage 2: Swap 1,000 mBZR -> 1 Test-Pi */}
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-100">
                2. Swap 1,000 mBZR back into 1 {piLabel}
              </span>
              <span
                className={`shrink-0 whitespace-nowrap text-[10px] font-mono px-2 py-0.5 rounded border font-semibold ${
                  hasRedeemed1000Mbzr
                    ? "border-emerald-800/70 bg-emerald-950/60 text-emerald-300"
                    : "border-slate-700 bg-slate-900 text-slate-300"
                }`}
              >
                {hasRedeemed1000Mbzr ? "Done" : "Step B"}
              </span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Checks your available mBZR balance so swaps never overdraw, deducts 1,000 mBZR, and returns 1 {piLabel} cleanly.
            </p>

            <button
              type="button"
              onClick={() => void handleSwap1000MbzrTo1Pi()}
              disabled={
                !hasEnoughMbzrToRedeem || isRedeeming || isMinting || isSyncing
              }
              className="w-full min-h-11 px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors duration-150 cursor-pointer"
            >
              {isRedeeming ? (
                <>
                  <Loader2 className="w-4 h-4 shrink-0 animate-spin motion-reduce:animate-none" />
                  <span>Swapping 1,000 mBZR...</span>
                </>
              ) : !hasEnoughMbzrToRedeem ? (
                <span>Need 1,000 mBZR Available (Run Step A First)</span>
              ) : (
                <>
                  <ArrowDownUp className="w-4 h-4 shrink-0" />
                  <span>Swap 1,000 mBZR → 1 {piLabel}</span>
                </>
              )}
            </button>

            {redeemTxHash && (
              <p className="text-[11px] font-mono text-emerald-300/90 break-all">
                Return Receipt: {redeemTxHash}
              </p>
            )}
          </div>
        </section>

        {/* 5 Equal Groups Card */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
          <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
            <Vote className="w-4 h-4 shrink-0" />
            <span>5 Equal Community Groups</span>
          </h2>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2 text-xs">
            {COMMUNITY_GROUPS.map((group) => (
              <div
                key={group.name}
                className="flex items-center justify-between gap-2"
              >
                <span className="text-slate-300 truncate">{group.name}</span>
                <span className="font-mono font-semibold text-cyan-300 tabular-nums shrink-0 whitespace-nowrap">
                  {group.share}
                </span>
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Major rule changes pass only when at least 4 of the 5 groups agree (80% support).
          </p>
        </section>

        {/* Feedback */}
        {statusMessage && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-2xl border border-emerald-800/70 bg-emerald-950/40 p-3 text-xs text-emerald-200 flex items-start gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span className="min-w-0 wrap-break-word">{statusMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="rounded-2xl border border-rose-800/70 bg-rose-950/40 p-3 text-xs text-rose-200 flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span className="min-w-0 wrap-break-word">{errorMessage}</span>
          </div>
        )}

        {/* Primary Action + Practice Tools */}
        <div className="space-y-2 pt-1">
          {isCompleted ? (
            <button
              type="button"
              onClick={() => router.push("/academy/module-03")}
              className="w-full min-h-11 px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Completed — Continue to Step 3</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void recordModule02Completion()}
              disabled={isSyncing || !roundTripComplete}
              className="w-full min-h-11 px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap cursor-pointer"
            >
              {isSyncing ? (
                <>
                  <Loader2 className="w-4 h-4 shrink-0 animate-spin motion-reduce:animate-none" />
                  <span>Saving Progress...</span>
                </>
              ) : roundTripComplete ? (
                <>
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Save Step 2 &amp; Level Up</span>
                </>
              ) : (
                <span>Finish 1 {piLabel} ↔ 1,000 mBZR Test Above</span>
              )}
            </button>
          )}

          <div className="grid grid-cols-2 gap-2">
            <Link
              href="/mesh/swap"
              className="min-h-11 px-3 py-2.5 rounded-xl border border-slate-800 bg-slate-900 hover:border-slate-700 text-cyan-300 font-medium text-xs flex items-center justify-center gap-1.5 transition-colors duration-150 shrink-0 whitespace-nowrap"
            >
              <Repeat className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
              <span>mBZR Swap Desk</span>
            </Link>
            <Link
              href="/governance"
              className="min-h-11 px-3 py-2.5 rounded-xl border border-slate-800 bg-slate-900 hover:border-slate-700 text-slate-200 font-medium text-xs flex items-center justify-center gap-1.5 transition-colors duration-150 shrink-0 whitespace-nowrap"
            >
              <Wrench className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
              <span>Community Votes</span>
            </Link>
          </div>
        </div>
      </div>
    </PioneerAuthGate>
  );
}
