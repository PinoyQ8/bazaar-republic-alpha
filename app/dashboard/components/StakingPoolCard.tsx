// Location: app/dashboard/components/StakingPoolCard.tsx
"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  Clock,
  Coins,
  Layers,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Unlock,
} from "lucide-react";
import {
  canPerformGovernanceAction,
  GOVERNANCE_TIER_META,
  GovernanceTierLevel,
  normalizeTierLevel,
} from "@/app/lib/governance/tierRbac";
import { resolveIsMainnetClient } from "@/lib/pi/piClientEnv";
import { useLanguage } from "@/context/LanguageContext";

interface PoolPayload {
  poolId: string;
  status: string;
  currentEpochNumber: number;
  globalCapPiStroops: string;
  totalStakedPiStroops: string;
  totalUnbondingPiStroops: string;
  remainingGlobalCapPiStroops: string;
  remainingGlobalCapPiFormatted: string;
  totalStakedPiFormatted: string;
  totalUnbondingPiFormatted: string;
  activeMbzrIssuedFormatted: string;
  polReserveMbzrFormatted: string;
  polReservePiFormatted: string;
  collateralRatioPct: string;
  pegRatioMbzrPerPi: number;
  minUptimeShieldPct: number;
  unbondingCooldownSeconds: number;
}

interface ActiveEpochPayload {
  epochNumber: number;
  status: string;
  activeStakerCount: number;
  swapFeesCollectedMbzrSubunits: string;
  marketplaceFeesCollectedMbzrSubunits: string;
  meltTariffsCollectedMbzrSubunits: string;
  slashedPenaltiesMbzrSubunits: string;
  grossFeePoolMbzrSubunits: string;
  stakerPool70MbzrSubunits: string;
  polTreasury30MbzrSubunits: string;
  totalPoolEffectiveWeight: string;
}

interface StakePositionItem {
  stakeId: string;
  pioneerUid: string;
  principalPiStroops: string;
  equivalentMbzrSubunits: string;
  lockTierDays: number;
  lockMultiplierBps: number;
  uptimeShieldPct: number;
  effectiveWeightUnits: string;
  accruedMbzrSubunits: string;
  claimedMbzrSubunits: string;
  status: "ACTIVE" | "UNBONDING" | "WITHDRAWN" | string;
  stakedAt: string;
  unlocksAt: string;
  unbondCompletesAt?: string;
}

interface PoolApiResponse {
  success: boolean;
  pool: PoolPayload;
  activeEpoch: ActiveEpochPayload | null;
  stakes: StakePositionItem[];
  error?: string;
}

export interface StakingPoolCardProps {
  pioneerUid?: string;
  stellarAddress?: string;
  refreshIntervalMs?: number;
  defaultUptimeShieldPct?: number;
  governanceTier?: GovernanceTierLevel | string;
  hasPassport?: boolean;
  isFrozen?: boolean;
  onExecuteStake?: (amountPi: number) => Promise<void> | void;
}

function format7DecimalsFromSubunits(raw: string | undefined | null): string {
  if (!raw) return "0.0000000";
  try {
    const val = BigInt(raw);
    const sign = val < 0n ? "-" : "";
    const abs = val < 0n ? -val : val;
    const whole = abs / 10_000_000n;
    const frac = (abs % 10_000_000n).toString().padStart(7, "0");
    return `${sign}${whole.toString()}.${frac}`;
  } catch {
    return "0.0000000";
  }
}

function safeBigInt(raw: string | undefined | null): bigint {
  if (!raw) return 0n;
  try {
    return BigInt(raw);
  } catch {
    return 0n;
  }
}

function formatShortDate(iso?: string): string {
  if (!iso) return "--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--";
  return d.toISOString().slice(0, 10);
}

export default function StakingPoolCard({
  pioneerUid = "",
  stellarAddress,
  refreshIntervalMs = 20000,
  defaultUptimeShieldPct = 95,
  governanceTier = 1,
  hasPassport = true,
  isFrozen = false,
  onExecuteStake,
}: StakingPoolCardProps) {
  const { t } = useLanguage();
  const [data, setData] = useState<PoolApiResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [unstakingId, setUnstakingId] = useState<string | null>(null);

  const [stakeAmountPi, setStakeAmountPi] = useState<string>("0.1");
  const [lockTierDays, setLockTierDays] = useState<30 | 60 | 90>(90);
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    if (!resolveIsMainnetClient()) {
      setStakeAmountPi((prev) => (prev === "0.1" ? "1" : prev));
    }
  }, []);

  const resolvedTier = normalizeTierLevel(governanceTier);
  const vaultPermission = useMemo(
    () =>
      canPerformGovernanceAction(resolvedTier, "MANAGE_STAKING_VAULT", {
        hasPassport,
        isFrozen,
      }),
    [resolvedTier, hasPassport, isFrozen]
  );

  const effectiveUid = useMemo(
    () => (pioneerUid && pioneerUid.trim().length > 0 ? pioneerUid.trim() : ""),
    [pioneerUid]
  );

  const fetchPoolState = useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        const query = effectiveUid
          ? `?pioneerUid=${encodeURIComponent(effectiveUid)}`
          : "";
        const res = await fetch(`/api/staking/pool${query}`, {
          cache: "no-store",
          credentials: "include",
        });
        const json = (await res.json().catch(() => ({}))) as PoolApiResponse;

        if (!res.ok || !json.success) {
          throw new Error(json.error || "Failed to load staking pool.");
        }

        setData(json);
      } catch (err: unknown) {
        const msg =
          err instanceof Error ? err.message : "Network error loading pool.";
        setBanner({ type: "err", text: msg });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [effectiveUid]
  );

  useEffect(() => {
    fetchPoolState(false);
    if (refreshIntervalMs > 0) {
      const id = setInterval(() => fetchPoolState(true), refreshIntervalMs);
      return () => clearInterval(id);
    }
  }, [fetchPoolState, refreshIntervalMs]);

  const capProgressPct = useMemo(() => {
    if (!data?.pool) return 0;
    const staked = safeBigInt(data.pool.totalStakedPiStroops);
    const cap = safeBigInt(data.pool.globalCapPiStroops);
    if (cap <= 0n) return 0;
    const bps = (staked * 10_000n) / cap;
    return Math.min(100, Math.max(0, Number(bps) / 100));
  }, [data]);

  const totalAccruedSubunits = useMemo(() => {
    if (!data?.stakes?.length) return 0n;
    return data.stakes.reduce((acc, s) => acc + safeBigInt(s.accruedMbzrSubunits), 0n);
  }, [data]);

  const previewMbzr = useMemo(() => {
    const num = Number.parseFloat(stakeAmountPi);
    if (!Number.isFinite(num) || num <= 0) return "0.0000000";
    return (num * 1000).toFixed(7);
  }, [stakeAmountPi]);

  const handleDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vaultPermission.allowed) {
      setBanner({
        type: "err",
        text: vaultPermission.reason ?? "Insufficient tier clearance for staking.",
      });
      return;
    }
    if (!effectiveUid) {
      setBanner({
        type: "err",
        text: "Active Pioneer passport session required before locking liquidity.",
      });
      return;
    }
    setBanner(null);
    setSubmitting(true);
    try {
      const numericAmount = Number.parseFloat(stakeAmountPi);
      if (onExecuteStake && Number.isFinite(numericAmount) && numericAmount > 0) {
        await onExecuteStake(numericAmount);
      }
      const res = await fetch("/api/staking/deposit", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "x-pioneer-uid": effectiveUid,
        },
        body: JSON.stringify({
          pioneerUid: effectiveUid,
          stellarAddress: stellarAddress || effectiveUid,
          amountPi: stakeAmountPi,
          lockTierDays,
          uptimeShieldPct: defaultUptimeShieldPct,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Stake deposit failed.");
      }
      setBanner({
        type: "ok",
        text: `Locked ${json.stake?.principalPiFormatted ?? stakeAmountPi} Pi (${lockTierDays}d tier) -> ${json.stake?.stakeId}`,
      });
      await fetchPoolState(true);
    } catch (err: unknown) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to deposit stake.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleClaim = async (stakeId?: string) => {
    if (!vaultPermission.allowed) {
      setBanner({
        type: "err",
        text: vaultPermission.reason ?? "Insufficient tier clearance to claim rewards.",
      });
      return;
    }
    if (!effectiveUid) {
      setBanner({
        type: "err",
        text: "Active Pioneer passport session required to claim rewards.",
      });
      return;
    }
    setBanner(null);
    setClaimingId(stakeId ?? "ALL");
    try {
      const res = await fetch("/api/staking/claim", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "x-pioneer-uid": effectiveUid,
        },
        body: JSON.stringify({
          pioneerUid: effectiveUid,
          ...(stakeId ? { stakeId } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Claim failed.");
      }
      setBanner({
        type: "ok",
        text: `Claimed ${json.totalClaimedMbzrFormatted} mBZR (${json.piEquivalentFormatted} Pi eq.)`,
      });
      await fetchPoolState(true);
    } catch (err: unknown) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to claim accrued rewards.",
      });
    } finally {
      setClaimingId(null);
    }
  };

  const handleUnstake = async (stake: StakePositionItem) => {
    if (!vaultPermission.allowed) {
      setBanner({
        type: "err",
        text: vaultPermission.reason ?? "Insufficient tier clearance to unbond stake.",
      });
      return;
    }
    if (!effectiveUid) {
      setBanner({
        type: "err",
        text: "Active Pioneer passport session required to unbond stake.",
      });
      return;
    }
    setBanner(null);
    setUnstakingId(stake.stakeId);
    const action =
      stake.status === "UNBONDING" ? "COMPLETE_UNBOND" : "REQUEST_UNBOND";
    try {
      const res = await fetch("/api/staking/unstake", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "x-pioneer-uid": effectiveUid,
        },
        body: JSON.stringify({
          stakeId: stake.stakeId,
          pioneerUid: effectiveUid,
          action,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        if (json.error === "STAKE_LOCK_ACTIVE") {
          throw new Error(`Lock active until ${formatShortDate(json.unlocksAt)}`);
        }
        if (json.error === "UNBONDING_COOLDOWN_IN_PROGRESS") {
          throw new Error(
            `Cooldown active until ${formatShortDate(json.unbondCompletesAt)}`
          );
        }
        throw new Error(json.error || "Unstake request failed.");
      }
      setBanner({
        type: "ok",
        text:
          json.stage === "UNBONDING"
            ? `Unbonding started for ${stake.stakeId}; completes ${formatShortDate(json.unbondCompletesAt)}`
            : `Withdrawn ${json.releasedPrincipalPiFormatted} Pi from ${stake.stakeId}`,
      });
      await fetchPoolState(true);
    } catch (err: unknown) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to process unstake.",
      });
    } finally {
      setUnstakingId(null);
    }
  };

  const pool = data?.pool;
  const epoch = data?.activeEpoch;
  const stakes = data?.stakes ?? [];
  const requiredMeta = GOVERNANCE_TIER_META[vaultPermission.requiredTier];
  const poolStatusLabel = pool?.status ?? (loading ? "SYNCING" : "OFFLINE");
  const isPoolActive = pool?.status === "ACTIVE";
  const stakeDisabledReason = !vaultPermission.allowed
    ? vaultPermission.reason ?? `Requires ${requiredMeta.label}`
    : !effectiveUid
      ? "Sign in with your Pi Passport to enable staking."
      : !pool
        ? loading
          ? "Synchronizing pool state..."
          : "Staking pool could not load — tap Refresh to retry."
        : !isPoolActive
          ? `Pool is currently ${pool.status}.`
          : null;

  return (
    <section className="w-full min-w-0 rounded-2xl border border-slate-800 bg-slate-900 p-3.5 sm:p-4 text-slate-100 space-y-3.5">
      <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="h-4 w-4 shrink-0 text-cyan-400" />
          <div className="min-w-0">
            <h2 className="font-mono text-xs sm:text-sm font-semibold uppercase tracking-wider text-slate-100 truncate">
              {t("staking.vaultTitle")}
            </h2>
            <p className="font-mono text-xs text-slate-400 truncate mt-0.5 tabular-nums">
              {pool?.poolId ?? "GENESIS_LP_1000_PI"} · Epoch #{pool?.currentEpochNumber ?? "--"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 font-mono text-xs font-semibold uppercase border ${
              vaultPermission.allowed && isPoolActive
                ? "bg-emerald-950/60 text-emerald-300 border-emerald-800/70"
                : !pool && !loading
                  ? "bg-rose-950/60 text-rose-300 border-rose-800/70"
                  : "bg-amber-950/60 text-amber-300 border-amber-800/70"
            }`}
          >
            {vaultPermission.allowed ? poolStatusLabel : "READ-ONLY"}
          </span>
          <button
            type="button"
            onClick={() => fetchPoolState(false)}
            disabled={refreshing}
            aria-label="Refresh staking pool"
            className="shrink-0 min-h-10 min-w-10 inline-flex items-center justify-center rounded-lg border border-slate-800 bg-slate-950 text-cyan-300 hover:border-slate-700 hover:text-cyan-200 disabled:opacity-50 transition-colors duration-150 cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${
                refreshing ? "animate-spin motion-reduce:animate-none" : ""
              }`}
            />
          </button>
        </div>
      </div>

      {!vaultPermission.allowed && (
        <div className="rounded-xl border border-amber-800/70 bg-amber-950/30 px-3 py-2.5 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-start gap-1.5 min-w-0 flex-1">
            <Lock className="h-3.5 w-3.5 shrink-0 text-amber-400 mt-0.5" />
            <span className="min-w-0 leading-snug">
              Vault actions locked ({vaultPermission.reason}). Pool & epoch metrics remain viewable.
            </span>
          </span>
          <span
            className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-xs font-semibold ${requiredMeta.badgeClass}`}
          >
            {requiredMeta.shortLabel}
          </span>
        </div>
      )}

      {banner && (
        <div
          className={`rounded-xl border px-3 py-2 text-xs break-all ${
            banner.type === "ok"
              ? "border-emerald-800/70 bg-emerald-950/40 text-emerald-200"
              : "border-rose-800/70 bg-rose-950/40 text-rose-200"
          }`}
        >
          {banner.text}
        </div>
      )}

      {loading && !pool ? (
        <div className="py-6 text-center text-xs text-slate-400 font-mono">
          {t("staking.syncingPool")}
        </div>
      ) : (
        <>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-mono">
              <span className="text-slate-400">{t("staking.globalCap")}</span>
              <span className="font-semibold text-cyan-300 tabular-nums">
                {pool?.totalStakedPiFormatted ?? "0.0000000"} / 1,000 Pi
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-cyan-400 transition-[width] duration-200"
                style={{ width: `${capProgressPct}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-mono text-slate-400 tabular-nums">
              <span>{t("staking.capUsed")}: {capProgressPct.toFixed(2)}%</span>
              <span>{t("staking.remaining")}: {pool?.remainingGlobalCapPiFormatted ?? "0.0000000"} Pi</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-950 p-2.5">
              <div className="flex items-center gap-1 text-xs font-mono text-slate-400">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span className="truncate">{t("staking.backing")}</span>
              </div>
              <div className="mt-1 font-mono text-sm font-semibold text-emerald-300 tabular-nums truncate">
                {pool?.collateralRatioPct ?? "100.00"}% CR
              </div>
              <div className="font-mono text-xs text-slate-500 tabular-nums truncate">
                {pool?.activeMbzrIssuedFormatted ?? "0.0000000"} mBZR
              </div>
            </div>

            <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-950 p-2.5">
              <div className="flex items-center gap-1 text-xs font-mono text-slate-400">
                <Coins className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span className="truncate">{t("staking.polReserve")}</span>
              </div>
              <div className="mt-1 font-mono text-sm font-semibold text-amber-300 tabular-nums truncate">
                {pool?.polReserveMbzrFormatted ?? "0.0000000"} mBZR
              </div>
              <div className="font-mono text-xs text-slate-500 tabular-nums truncate">
                {pool?.polReservePiFormatted ?? "0.0000000"} Pi eq.
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="flex items-center gap-1.5 min-w-0 font-mono text-xs font-semibold uppercase text-cyan-300 tabular-nums">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                <span className="truncate">
                  Epoch #{epoch?.epochNumber ?? pool?.currentEpochNumber ?? 1} · {t("staking.feeLedger")}
                </span>
              </span>
              <span className="shrink-0 whitespace-nowrap font-mono text-xs text-slate-400 tabular-nums">
                {epoch?.status ?? "OPEN"} · {epoch?.activeStakerCount ?? 0} {t("staking.stakers")}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1 text-xs font-mono tabular-nums">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="text-slate-400 truncate">{t("staking.swapFees")}:</span>
                <span className="text-slate-200 shrink-0">
                  {format7DecimalsFromSubunits(epoch?.swapFeesCollectedMbzrSubunits)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="text-slate-400 truncate">{t("staking.escrowFees")}:</span>
                <span className="text-slate-200 shrink-0">
                  {format7DecimalsFromSubunits(epoch?.marketplaceFeesCollectedMbzrSubunits)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="text-slate-400 truncate">{t("staking.meltTariffs")}:</span>
                <span className="text-slate-200 shrink-0">
                  {format7DecimalsFromSubunits(epoch?.meltTariffsCollectedMbzrSubunits)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="text-slate-400 truncate">{t("staking.slashedSla")}:</span>
                <span className="text-slate-200 shrink-0">
                  {format7DecimalsFromSubunits(epoch?.slashedPenaltiesMbzrSubunits)}
                </span>
              </div>
            </div>

            <div className="border-t border-slate-800 pt-2 flex flex-wrap items-center justify-between gap-1.5 text-xs font-mono tabular-nums">
              <span className="text-slate-400">
                {t("staking.grossPool")}:{" "}
                <strong className="text-slate-100">
                  {format7DecimalsFromSubunits(epoch?.grossFeePoolMbzrSubunits)} mBZR
                </strong>
              </span>
              <span className="text-emerald-300">
                {t("staking.stakerShare70")}:{" "}
                <strong>{format7DecimalsFromSubunits(epoch?.stakerPool70MbzrSubunits)}</strong>
              </span>
            </div>
          </div>

          <form
            onSubmit={handleDeposit}
            className={`rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2.5 ${
              !vaultPermission.allowed ? "opacity-65" : ""
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
              <span className="font-semibold text-sm text-slate-200">{t("staking.lockLiquidity")}</span>
              <span className="font-mono text-xs text-cyan-300 tabular-nums">
                Mint: {previewMbzr} mBZR
              </span>
            </div>

            <div className="flex items-center gap-2 min-w-0">
              <input
                type="number"
                step="0.0000001"
                min="0.1"
                max="250"
                disabled={!vaultPermission.allowed}
                value={stakeAmountPi}
                onChange={(e) => setStakeAmountPi(e.target.value)}
                placeholder={t("staking.amountPlaceholder")}
                className="min-w-0 flex-1 min-h-11 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 tabular-nums placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none disabled:cursor-not-allowed"
              />
              <button
                type="submit"
                disabled={!vaultPermission.allowed || !effectiveUid || submitting || !isPoolActive}
                title={
                  stakeDisabledReason ?? t("staking.lockLiquidity")
                }
                className="shrink-0 whitespace-nowrap min-h-11 rounded-xl bg-cyan-500 px-3.5 py-2 font-mono text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors duration-150 cursor-pointer inline-flex items-center gap-1.5"
              >
                <Lock className="h-3.5 w-3.5 shrink-0" />
                <span>{!vaultPermission.allowed ? "T3 Lock" : submitting ? t("staking.locking") : t("staking.stakeAction")}</span>
              </button>
            </div>

            {stakeDisabledReason && vaultPermission.allowed && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-800/60 bg-amber-950/30 px-2.5 py-1.5 text-[11px] font-mono text-amber-200">
                <span className="min-w-0">{stakeDisabledReason}</span>
                {!pool && !loading && (
                  <button
                    type="button"
                    onClick={() => void fetchPoolState(false)}
                    className="shrink-0 underline text-amber-300 hover:text-amber-100 cursor-pointer"
                  >
                    {t("staking.retrySync")}
                  </button>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 min-[360px]:grid-cols-3 gap-1.5">
              {(
                [
                  { days: 30, mult: "1.0x" },
                  { days: 60, mult: "1.25x" },
                  { days: 90, mult: "1.5x" },
                ] as const
              ).map((tier) => (
                <button
                  key={tier.days}
                  type="button"
                  disabled={!vaultPermission.allowed}
                  onClick={() => setLockTierDays(tier.days)}
                  aria-pressed={lockTierDays === tier.days}
                  className={`min-h-10 px-1.5 rounded-lg border font-mono text-xs font-semibold tabular-nums shrink-0 whitespace-nowrap disabled:cursor-not-allowed transition-colors duration-150 cursor-pointer ${
                    lockTierDays === tier.days
                      ? "border-cyan-600/80 bg-cyan-950/70 text-cyan-200"
                      : "border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                  }`}
                >
                  {tier.days}d ({tier.mult})
                </button>
              ))}
            </div>
          </form>

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-300 tabular-nums">
                {t("staking.yourPositions")} ({stakes.length})
              </span>
              {totalAccruedSubunits > 0n && (
                <button
                  type="button"
                  onClick={() => handleClaim()}
                  disabled={!vaultPermission.allowed || claimingId !== null}
                  title={vaultPermission.allowed ? t("staking.claimAll") : vaultPermission.reason}
                  className="shrink-0 whitespace-nowrap min-h-10 rounded-lg bg-emerald-500 px-3 py-1.5 font-mono text-xs font-semibold text-slate-950 tabular-nums hover:bg-emerald-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors duration-150 cursor-pointer inline-flex items-center gap-1"
                >
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {claimingId === "ALL"
                      ? t("staking.claiming")
                      : `${t("staking.claim")} ${format7DecimalsFromSubunits(totalAccruedSubunits.toString())} mBZR`}
                  </span>
                </button>
              )}
            </div>

            {stakes.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 p-3.5 text-center text-xs text-slate-400 font-mono break-all">
                {effectiveUid
                  ? `${t("staking.noPositions")} (${effectiveUid.slice(0, 8)}...)`
                  : t("staking.signInToView")}
              </div>
            ) : (
              <div className="space-y-2">
                {stakes.map((st) => {
                  const accrued = safeBigInt(st.accruedMbzrSubunits);
                  const unlocked = new Date() >= new Date(st.unlocksAt);
                  const unbondReady =
                    st.status === "UNBONDING" &&
                    (!st.unbondCompletesAt || new Date() >= new Date(st.unbondCompletesAt));

                  return (
                    <div
                      key={st.stakeId}
                      className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2 font-mono text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-200 min-w-0 truncate" title={st.stakeId}>
                          {st.stakeId}
                        </span>
                        <span
                          className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-semibold ${
                            st.status === "ACTIVE"
                              ? "border-cyan-800/70 bg-cyan-950/60 text-cyan-300"
                              : st.status === "UNBONDING"
                                ? "border-amber-800/70 bg-amber-950/60 text-amber-300"
                                : "border-slate-700 bg-slate-900 text-slate-400"
                          }`}
                        >
                          {st.status}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-1 text-slate-400 tabular-nums">
                        <span>
                          {t("staking.principal")}:{" "}
                          <strong className="text-slate-100">
                            {format7DecimalsFromSubunits(st.principalPiStroops)} Pi
                          </strong>
                        </span>
                        <span>
                          {t("staking.tier")}: <strong className="text-cyan-300">{st.lockTierDays}d</strong> (
                          {(st.lockMultiplierBps / 10000).toFixed(2)}x)
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-1 text-slate-400 tabular-nums">
                        <span>
                          {t("staking.accrued")}:{" "}
                          <strong className="text-emerald-300">
                            {format7DecimalsFromSubunits(st.accruedMbzrSubunits)} mBZR
                          </strong>
                        </span>
                        <span>
                          {t("staking.claimed")}:{" "}
                          <strong className="text-slate-300">
                            {format7DecimalsFromSubunits(st.claimedMbzrSubunits)} mBZR
                          </strong>
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
                        <span className="flex items-center gap-1 text-xs text-slate-400 tabular-nums">
                          <Clock className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            {st.status === "UNBONDING"
                              ? `${t("staking.ready")}: ${formatShortDate(st.unbondCompletesAt)}`
                              : `${t("staking.unlocks")}: ${formatShortDate(st.unlocksAt)}`}
                          </span>
                        </span>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {accrued > 0n && (
                            <button
                              type="button"
                              onClick={() => handleClaim(st.stakeId)}
                              disabled={!vaultPermission.allowed || claimingId !== null}
                              className="shrink-0 whitespace-nowrap min-h-10 rounded-lg border border-emerald-700/80 bg-emerald-950/60 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-900/60 disabled:opacity-50 disabled:cursor-not-allowed transition-colors duration-150 cursor-pointer"
                            >
                              {claimingId === st.stakeId ? "..." : t("staking.claim")}
                            </button>
                          )}

                          {st.status === "ACTIVE" && (
                            <button
                              type="button"
                              onClick={() => handleUnstake(st)}
                              disabled={
                                !vaultPermission.allowed || !unlocked || unstakingId === st.stakeId
                              }
                              title={
                                !vaultPermission.allowed
                                  ? vaultPermission.reason
                                  : unlocked
                                    ? t("staking.unbond")
                                    : `${t("staking.locked")}: ${formatShortDate(st.unlocksAt)}`
                              }
                              className="shrink-0 whitespace-nowrap min-h-10 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-amber-600 hover:text-amber-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors duration-150 cursor-pointer inline-flex items-center gap-1"
                            >
                              <Unlock className="h-3.5 w-3.5 shrink-0" />
                              <span>
                                {unstakingId === st.stakeId
                                  ? "..."
                                  : !vaultPermission.allowed
                                    ? "T3 Lock"
                                    : unlocked
                                      ? t("staking.unbond")
                                      : t("staking.locked")}
                              </span>
                            </button>
                          )}

                          {st.status === "UNBONDING" && (
                            <button
                              type="button"
                              onClick={() => handleUnstake(st)}
                              disabled={
                                !vaultPermission.allowed ||
                                !unbondReady ||
                                unstakingId === st.stakeId
                              }
                              className="shrink-0 whitespace-nowrap min-h-10 rounded-lg border border-amber-700/80 bg-amber-950/60 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-900/60 disabled:opacity-40 disabled:cursor-not-allowed transition-colors duration-150 cursor-pointer"
                            >
                              {unstakingId === st.stakeId
                                ? "..."
                                : !vaultPermission.allowed
                                  ? "T3 Lock"
                                  : unbondReady
                                    ? t("staking.withdrawPi")
                                    : t("staking.cooldown")}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
