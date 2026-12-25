"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useLanguage } from "@/context/LanguageContext";

export interface PoolSnapshot {
  poolId: string;
  status: string;
  currentEpochNumber: number;
  vaultContractId?: string;
  pegRatioMbzrPerPi?: number;
  stakerNodeShareBps?: number;
  polTreasuryShareBps?: number;
  totalStakedPiFormatted?: string;
  totalUnbondingPiFormatted?: string;
  remainingGlobalCapPiFormatted?: string;
  activeMbzrIssuedFormatted?: string;
  polReserveMbzrFormatted?: string;
  polReservePiFormatted?: string;
  collateralRatioPct?: string;
}

export interface ActiveEpochSnapshot {
  epochNumber: number;
  status: string;
  activeStakerCount: number;
  totalPoolEffectiveWeight: string;
  grossFeePoolMbzrSubunits: string;
  swapFeesCollectedMbzrSubunits: string;
  marketplaceFeesCollectedMbzrSubunits: string;
  meltTariffsCollectedMbzrSubunits: string;
  slashedPenaltiesMbzrSubunits: string;
  stakerPool70MbzrSubunits: string;
  polTreasury30MbzrSubunits: string;
  dustRemainderMbzrSubunits?: string;
}

export interface StakePositionItem {
  stakeId: string;
  pioneerUid: string;
  stellarAddress: string;
  principalPiFormatted: string;
  equivalentMbzrFormatted: string;
  lockTierDays: number;
  uptimeShieldPct: number;
  effectiveWeightUnits: string;
  accruedMbzrSubunits: string;
  claimedMbzrSubunits: string;
  status: string;
  unlocksAt?: string;
}

interface PoolApiResponse {
  success?: boolean;
  pool?: PoolSnapshot;
  activeEpoch?: ActiveEpochSnapshot;
  stakes?: StakePositionItem[];
}

interface StakingPoolEpochLedgerProps {
  poolId?: string;
  pioneerUid?: string;
  pollIntervalMs?: number;
}

const SUBUNITS_PER_MBZR = 10_000_000n;

function formatSubunitsToMbzr(raw?: string | number | null): string {
  try {
    const val = BigInt(raw ?? "0");
    const negative = val < 0n;
    const abs = negative ? -val : val;
    const whole = abs / SUBUNITS_PER_MBZR;
    const frac = (abs % SUBUNITS_PER_MBZR).toString().padStart(7, "0");
    return `${negative ? "-" : ""}${whole.toString()}.${frac}`;
  } catch {
    return "0.0000000";
  }
}

export default function StakingPoolEpochLedger({
  poolId = "GENESIS_LP_1000_PI",
  pioneerUid,
  pollIntervalMs = 15000,
}: StakingPoolEpochLedgerProps) {
  const { t } = useLanguage();
  const [pool, setPool] = useState<PoolSnapshot | null>(null);
  const [epoch, setEpoch] = useState<ActiveEpochSnapshot | null>(null);
  const [stakes, setStakes] = useState<StakePositionItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const fetchPoolState = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setErrorMsg(null);
      try {
        const params = new URLSearchParams({ poolId });
        if (pioneerUid) params.set("pioneerUid", pioneerUid);

        const res = await fetch(`/api/staking/pool?${params.toString()}`, {
          cache: "no-store",
        });
        const data: PoolApiResponse = await res.json();

        if (!res.ok || data.success === false) {
          throw new Error(
            (data as { message?: string; error?: string })?.message ||
              (data as { error?: string })?.error ||
              `Failed to load pool (${res.status})`
          );
        }

        if (data.pool) setPool(data.pool);
        if (data.activeEpoch) setEpoch(data.activeEpoch);
        if (Array.isArray(data.stakes)) setStakes(data.stakes);
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error ? err.message : "Unable to load staking pool state."
        );
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [poolId, pioneerUid]
  );

  useEffect(() => {
    void fetchPoolState(false);
    if (!pollIntervalMs || pollIntervalMs <= 0) return;
    const id = window.setInterval(() => {
      void fetchPoolState(true);
    }, pollIntervalMs);
    return () => window.clearInterval(id);
  }, [fetchPoolState, pollIntervalMs]);

  const handleClaimRewards = async (stakeId?: string) => {
    const key = `claim:${stakeId ?? "all"}`;
    setBusyAction(key);
    setStatusBanner(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/staking/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          poolId,
          ...(stakeId ? { stakeId } : {}),
          ...(pioneerUid ? { pioneerUid } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok || data.success === false) {
        throw new Error(data?.message || data?.error || "Claim request failed.");
      }
      setStatusBanner(
        `Claimed ${data.totalClaimedMbzrFormatted ?? formatSubunitsToMbzr(data.totalClaimedMbzrSubunits)} mBZR`
      );
      await fetchPoolState(true);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to claim rewards.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleUnbondAction = async (
    stake: StakePositionItem,
    mode: "REQUEST_UNBOND" | "COMPLETE_UNBOND"
  ) => {
    const key = `unbond:${stake.stakeId}:${mode}`;
    setBusyAction(key);
    setStatusBanner(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/staking/unstake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          poolId,
          stakeId: stake.stakeId,
          action: mode,
        }),
      });
      const data = await res.json();
      if (!res.ok || data.success === false) {
        throw new Error(data?.message || data?.error || "Unbond action failed.");
      }
      setStatusBanner(`${mode} submitted for ${stake.stakeId}`);
      await fetchPoolState(true);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Unbond action failed.");
    } finally {
      setBusyAction(null);
    }
  };

  const totalClaimableSubunits = stakes.reduce((acc, s) => {
    try {
      return acc + BigInt(s.accruedMbzrSubunits || "0");
    } catch {
      return acc;
    }
  }, 0n);

  return (
    <section className="w-full min-w-0 rounded-2xl border border-slate-800 bg-slate-900 p-3.5 sm:p-4 text-slate-100 space-y-4">
      <div className="flex flex-col gap-3 border-b border-slate-800 pb-3.5">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span aria-hidden="true" className="inline-block h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
            <h2 className="text-sm font-semibold tracking-tight text-slate-100">
              {t("staking.ledgerTitle")}
            </h2>
            <span className="shrink-0 whitespace-nowrap rounded-md bg-slate-950 px-2 py-0.5 font-mono text-xs text-emerald-300 border border-slate-800">
              {pool?.poolId ?? poolId}
            </span>
          </div>
          <p className="text-xs text-slate-400 font-mono leading-relaxed tabular-nums">
            Peg: 1 Pi = {pool?.pegRatioMbzrPerPi ?? 1000} mBZR · Split:{" "}
            {((pool?.stakerNodeShareBps ?? 7000) / 100).toFixed(0)}% Stakers /{" "}
            {((pool?.polTreasuryShareBps ?? 3000) / 100).toFixed(0)}% POL
            {pool?.vaultContractId ? ` · Vault ${pool.vaultContractId.slice(0, 8)}…` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchPoolState(false)}
            disabled={loading || busyAction !== null}
            className="shrink-0 whitespace-nowrap min-h-10 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-600 disabled:opacity-50 transition-colors duration-150 cursor-pointer"
          >
            {loading ? t("staking.syncing") : t("staking.refresh")}
          </button>
          <button
            type="button"
            onClick={() => void handleClaimRewards()}
            disabled={totalClaimableSubunits <= 0n || busyAction !== null}
            className="shrink-0 whitespace-nowrap min-h-10 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 tabular-nums hover:bg-emerald-400 disabled:opacity-40 transition-colors duration-150 cursor-pointer"
          >
            {busyAction === "claim:all"
              ? t("staking.claiming")
              : `${t("staking.claimAll")} (${formatSubunitsToMbzr(totalClaimableSubunits.toString())} mBZR)`}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-800/70 bg-rose-950/40 px-3 py-2 text-xs text-rose-200 break-words">
          {errorMsg}
        </div>
      )}
      {statusBanner && (
        <div className="rounded-xl border border-emerald-800/70 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200 break-words">
          {statusBanner}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-950 p-2.5">
          <div className="font-mono text-xs uppercase tracking-wider text-slate-400 truncate">
            {t("staking.totalStaked")}
          </div>
          <div className="mt-1 font-mono text-sm font-semibold text-slate-100 tabular-nums truncate">
            {pool?.totalStakedPiFormatted ?? "0.0000000"} Pi
          </div>
          <div className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums truncate">
            {t("staking.remaining")}: {pool?.remainingGlobalCapPiFormatted ?? "1000.0000000"} Pi
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-950 p-2.5">
          <div className="font-mono text-xs uppercase tracking-wider text-slate-400 truncate">
            {t("staking.activeMbzr")}
          </div>
          <div className="mt-1 font-mono text-sm font-semibold text-slate-100 tabular-nums truncate">
            {pool?.activeMbzrIssuedFormatted ?? "0.0000000"}
          </div>
          <div className="mt-0.5 font-mono text-xs text-emerald-300 tabular-nums truncate">
            {t("staking.backing")}: {pool?.collateralRatioPct ?? "100.00"}%
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-950 p-2.5">
          <div className="font-mono text-xs uppercase tracking-wider text-slate-400 truncate">
            {t("staking.polTreasury")}
          </div>
          <div className="mt-1 font-mono text-sm font-semibold text-amber-300 tabular-nums truncate">
            {pool?.polReserveMbzrFormatted ?? "0.0000000"} mBZR
          </div>
          <div className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums truncate">
            {pool?.polReservePiFormatted ?? "0.0000000"} Pi eq.
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-950 p-2.5">
          <div className="font-mono text-xs uppercase tracking-wider text-slate-400 truncate">
            {t("staking.activeEpoch")}
          </div>
          <div className="mt-1 font-mono text-sm font-semibold text-slate-100 tabular-nums truncate">
            #{epoch?.epochNumber ?? pool?.currentEpochNumber ?? 1}{" "}
            <span className="text-xs font-normal text-emerald-300">
              ({epoch?.status ?? "OPEN"})
            </span>
          </div>
          <div className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums truncate">
            {t("staking.stakers")}: {epoch?.activeStakerCount ?? stakes.length} · W:{" "}
            {epoch?.totalPoolEffectiveWeight ?? "0"}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-300 tabular-nums">
            Epoch #{epoch?.epochNumber ?? pool?.currentEpochNumber ?? 1} · {t("staking.feeStreams")}
          </h3>
          <span className="font-mono text-xs text-slate-300 tabular-nums shrink-0 whitespace-nowrap">
            {t("staking.grossPool")}: {formatSubunitsToMbzr(epoch?.grossFeePoolMbzrSubunits)} mBZR
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono tabular-nums">
          <div className="min-w-0 rounded-lg border border-slate-800 bg-slate-900 p-2">
            <div className="text-xs text-slate-400 truncate">{t("staking.swapFees")}</div>
            <div className="mt-0.5 text-sm font-semibold text-slate-100 truncate">
              {formatSubunitsToMbzr(epoch?.swapFeesCollectedMbzrSubunits)}
            </div>
          </div>
          <div className="min-w-0 rounded-lg border border-slate-800 bg-slate-900 p-2">
            <div className="text-xs text-slate-400 truncate">{t("staking.escrowFees")}</div>
            <div className="mt-0.5 text-sm font-semibold text-slate-100 truncate">
              {formatSubunitsToMbzr(epoch?.marketplaceFeesCollectedMbzrSubunits)}
            </div>
          </div>
          <div className="min-w-0 rounded-lg border border-slate-800 bg-slate-900 p-2">
            <div className="text-xs text-slate-400 truncate">{t("staking.meltTariffs")}</div>
            <div className="mt-0.5 text-sm font-semibold text-slate-100 truncate">
              {formatSubunitsToMbzr(epoch?.meltTariffsCollectedMbzrSubunits)}
            </div>
          </div>
          <div className="min-w-0 rounded-lg border border-slate-800 bg-slate-900 p-2">
            <div className="text-xs text-slate-400 truncate">{t("staking.slashedSla")}</div>
            <div className="mt-0.5 text-sm font-semibold text-slate-100 truncate">
              {formatSubunitsToMbzr(epoch?.slashedPenaltiesMbzrSubunits)}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs font-mono tabular-nums border-t border-slate-800">
          <span className="text-emerald-300">
            {t("staking.stakerShare70")}: {formatSubunitsToMbzr(epoch?.stakerPool70MbzrSubunits)} mBZR
          </span>
          <span className="text-amber-300">
            {t("staking.polShare30")}: {formatSubunitsToMbzr(epoch?.polTreasury30MbzrSubunits)} mBZR
          </span>
        </div>
      </div>

      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-300 tabular-nums">
            {t("staking.positionsHeading")} ({stakes.length})
          </h3>
          {pool?.totalUnbondingPiFormatted && (
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              {t("staking.unbonding")}: {pool.totalUnbondingPiFormatted} Pi
            </span>
          )}
        </div>

        {stakes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 p-5 text-center text-xs text-slate-400">
            {t("staking.noFilteredPositions")}
          </div>
        ) : (
          <div className="space-y-2">
            {stakes.map((s) => {
              const hasAccrued = BigInt(s.accruedMbzrSubunits || "0") > 0n;
              return (
                <article
                  key={s.stakeId}
                  className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2 font-mono text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-100 truncate" title={s.stakeId}>
                        {s.stakeId}
                      </div>
                      <div className="text-xs text-slate-500 break-all">
                        {s.pioneerUid}
                      </div>
                    </div>
                    <span className="shrink-0 whitespace-nowrap rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-xs font-semibold text-slate-200">
                      {s.status}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs tabular-nums">
                    <div className="min-w-0">
                      <span className="text-slate-500 block">{t("staking.principal")}</span>
                      <span className="text-slate-100 font-semibold block truncate">
                        {s.principalPiFormatted} Pi
                      </span>
                      <span className="text-slate-400 block truncate">
                        {s.equivalentMbzrFormatted} mBZR
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-slate-500 block">{t("staking.tier")}</span>
                      <span className="text-slate-200 block truncate">
                        {s.lockTierDays}d · {s.uptimeShieldPct}%
                      </span>
                      <span className="text-slate-400 block truncate">
                        W: {s.effectiveWeightUnits}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
                    <div className="min-w-0 tabular-nums">
                      <div className="text-sm text-emerald-300 font-semibold">
                        +{formatSubunitsToMbzr(s.accruedMbzrSubunits)} mBZR
                      </div>
                      <div className="text-xs text-slate-500">
                        {t("staking.claimed")}: {formatSubunitsToMbzr(s.claimedMbzrSubunits)}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={!hasAccrued || busyAction !== null}
                        onClick={() => void handleClaimRewards(s.stakeId)}
                        className="shrink-0 whitespace-nowrap min-h-10 rounded-lg border border-emerald-700/70 bg-emerald-950/60 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-900/60 disabled:opacity-40 transition-colors duration-150 cursor-pointer"
                      >
                        {t("staking.claim")}
                      </button>
                      {s.status === "ACTIVE" ? (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleUnbondAction(s, "REQUEST_UNBOND")}
                          className="shrink-0 whitespace-nowrap min-h-10 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-slate-600 disabled:opacity-40 transition-colors duration-150 cursor-pointer"
                        >
                          {t("staking.unbond")}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleUnbondAction(s, "COMPLETE_UNBOND")}
                          className="shrink-0 whitespace-nowrap min-h-10 rounded-lg border border-amber-700/70 bg-amber-950/50 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-900/50 disabled:opacity-40 transition-colors duration-150 cursor-pointer"
                        >
                          {t("staking.completeUnbond")}
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
