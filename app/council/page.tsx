"use client";

import React, { useEffect, useState, useCallback } from "react";
import { RefreshCw } from "lucide-react";

interface EscrowLock {
  id: string;
  escrowId: string;
  consumerUid: string;
  providerId: string;
  amount: number;
  token: string;
  status: string;
  originNode: string;
  settledByNode?: string;
  releaseTxHash?: string;
}

interface DisputeRecord {
  id: string;
  escrowId: string;
  status: string;
  initiatorUid: string;
  reason: string;
  votesForConsumer: number;
  votesForMerchant: number;
  selectedElders: string[];
  createdAt: string;
  escrowLock?: EscrowLock;
}

interface CouncilFeed {
  totalRecords: number;
  counts: {
    tier1Automated: number;
    tier2PendingQuorum: number;
    tier2ResolvedQuorum: number;
  };
  automatedResolutions: DisputeRecord[];
  pendingCouncilQuorum: DisputeRecord[];
  resolvedCouncilQuorum: DisputeRecord[];
}

export default function CouncilDashboard() {
  const [feed, setFeed] = useState<CouncilFeed | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [votingOn, setVotingOn] = useState<string | null>(null);
  const [elderUid, setElderUid] = useState("usr_pioneer_elder_alpha");

  const fetchFeed = useCallback(async (isBackgroundRefresh = false) => {
    try {
      if (!isBackgroundRefresh) {
        setLoading(true);
      }
      setError(null);

      const res = await fetch("/api/council/decisions", { cache: "no-store" });
      const data = await res.json().catch(() => null);

      if (!res.ok) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }

      if (data?.success) {
        setFeed(data);
      } else {
        setError(data?.error || "Failed to load decisions");
      }
    } catch (err: any) {
      console.error("[COUNCIL_FEED_ERR]:", err);
      setError(err?.message || "Connection to Node-001 lost");
    } finally {
      setLoading(false);
    }
  }, []);

  async function castVote(escrowId: string, vote: "CONSUMER" | "MERCHANT") {
    try {
      setVotingOn(escrowId);
      setError(null);
      setNotice(null);

      const res = await fetch("/api/council/vote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          escrowId,
          elderUid,
          vote,
          justification: `Voted ${vote} via Council S23 Grid`,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (res.ok && data?.success) {
        setNotice(`Recorded ${vote} vote for ${escrowId}`);
        await fetchFeed(true);
      } else {
        setError(`Vote Rejected: ${data?.error || `HTTP ${res.status}`}`);
      }
    } catch (err: any) {
      setError(`Vote Failed: ${err?.message || "Network error"}`);
    } finally {
      setVotingOn(null);
    }
  }

  useEffect(() => {
    fetchFeed(false);
  }, [fetchFeed]);

  const pending = feed?.pendingCouncilQuorum ?? [];
  const autoResolved = feed?.automatedResolutions ?? [];
  const quorumResolved = feed?.resolvedCouncilQuorum ?? [];

  return (
    <div className="w-full min-w-0 space-y-4 text-slate-100">
      {/* Header */}
      <header className="border-b border-slate-800 pb-3 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-base font-semibold tracking-tight text-slate-50 flex items-center gap-2 min-w-0">
            <span
              aria-hidden="true"
              className="w-2 h-2 shrink-0 rounded-full bg-emerald-400"
            />
            <span className="truncate">Council Governance Grid</span>
          </h1>
          <button
            type="button"
            onClick={() => fetchFeed(false)}
            disabled={loading}
            className="shrink-0 whitespace-nowrap min-h-[36px] px-3 py-1.5 bg-slate-900 hover:border-slate-700 disabled:opacity-50 border border-slate-800 font-mono text-[11px] rounded-xl text-slate-200 inline-flex items-center gap-1.5 transition-colors duration-150 cursor-pointer"
          >
            <RefreshCw
              size={12}
              className={`shrink-0 ${
                loading ? "animate-spin motion-reduce:animate-none" : ""
              }`}
            />
            <span>{loading ? "Syncing" : "Refresh"}</span>
          </button>
        </div>
        <p className="text-xs text-slate-400">
          MESH Protocol Dual-Tier Dispute Arbiter
        </p>
      </header>

      {/* Elder UID Selector */}
      <section className="bg-slate-900 border border-slate-800 p-3.5 rounded-2xl space-y-2">
        <span className="font-mono text-[10px] text-slate-400 uppercase tracking-wider block">
          Active Node / Elder UID
        </span>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setElderUid("usr_pioneer_elder_alpha")}
            aria-pressed={elderUid === "usr_pioneer_elder_alpha"}
            className={`min-h-[42px] px-2.5 py-2 text-xs font-mono font-semibold rounded-xl border transition-colors duration-150 cursor-pointer whitespace-nowrap ${
              elderUid === "usr_pioneer_elder_alpha"
                ? "bg-cyan-950/70 border-cyan-700/80 text-cyan-200"
                : "bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200"
            }`}
          >
            Elder Alpha
          </button>
          <button
            type="button"
            onClick={() => setElderUid("usr_pioneer_elder_beta")}
            aria-pressed={elderUid === "usr_pioneer_elder_beta"}
            className={`min-h-[42px] px-2.5 py-2 text-xs font-mono font-semibold rounded-xl border transition-colors duration-150 cursor-pointer whitespace-nowrap ${
              elderUid === "usr_pioneer_elder_beta"
                ? "bg-cyan-950/70 border-cyan-700/80 text-cyan-200"
                : "bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200"
            }`}
          >
            Elder Beta
          </button>
        </div>
      </section>

      {/* Status & Error Banners */}
      {notice && (
        <div className="bg-emerald-950/40 border border-emerald-800/70 p-3 rounded-xl text-xs text-emerald-200 break-words">
          {notice}
        </div>
      )}
      {error && (
        <div className="bg-rose-950/40 border border-rose-800/70 p-3 rounded-xl text-xs text-rose-200 break-words">
          {error}
        </div>
      )}

      {/* Metrics Grid */}
      <div className="grid grid-cols-3 gap-2">
        <div className="min-w-0 bg-slate-900 border border-slate-800 p-2.5 rounded-xl text-center">
          <div className="font-mono text-[10px] text-slate-400 uppercase truncate">
            Tier 1 Auto
          </div>
          <div className="font-mono tabular-nums text-base font-semibold text-cyan-300 mt-0.5">
            {feed?.counts?.tier1Automated ?? 0}
          </div>
        </div>
        <div className="min-w-0 bg-slate-900 border border-slate-800 p-2.5 rounded-xl text-center">
          <div className="font-mono text-[10px] text-slate-400 uppercase truncate">
            Pending (N=2)
          </div>
          <div className="font-mono tabular-nums text-base font-semibold text-amber-300 mt-0.5">
            {feed?.counts?.tier2PendingQuorum ?? 0}
          </div>
        </div>
        <div className="min-w-0 bg-slate-900 border border-slate-800 p-2.5 rounded-xl text-center">
          <div className="font-mono text-[10px] text-slate-400 uppercase truncate">
            Settled
          </div>
          <div className="font-mono tabular-nums text-base font-semibold text-emerald-300 mt-0.5">
            {feed?.counts?.tier2ResolvedQuorum ?? 0}
          </div>
        </div>
      </div>

      {/* Section: Pending Quorum Queue */}
      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 space-y-3">
        <div className="font-mono text-xs font-semibold text-amber-300 flex items-center justify-between gap-2">
          <span className="truncate">TIER 2 ACTIVE QUORUM</span>
          <span className="shrink-0 whitespace-nowrap text-[11px] text-slate-400 font-normal tabular-nums">
            {pending.length} in queue
          </span>
        </div>

        {loading && !feed ? (
          <div className="text-xs text-slate-400 text-center py-4 font-mono">
            Syncing ledger feed...
          </div>
        ) : pending.length === 0 ? (
          <div className="text-xs text-slate-400 text-center py-4 border border-dashed border-slate-800 rounded-xl">
            Quorum queue clear. No pending votes.
          </div>
        ) : (
          <div className="space-y-2.5">
            {pending.map((item) => {
              const isSubmitting = votingOn === item.escrowId;
              return (
                <article
                  key={item.id}
                  className="bg-slate-950 border border-slate-800 p-3 rounded-xl space-y-2.5"
                >
                  <div className="flex justify-between items-start gap-2">
                    <div className="min-w-0">
                      <div
                        className="font-mono text-xs font-semibold text-cyan-300 break-all"
                        title={item.escrowId}
                      >
                        {item.escrowId}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400 tabular-nums mt-0.5">
                        {item.escrowLock?.amount ?? 0} {item.escrowLock?.token ?? "PI"}
                      </div>
                    </div>
                    <span className="shrink-0 whitespace-nowrap font-mono text-[10px] px-2 py-0.5 bg-amber-950/60 text-amber-300 border border-amber-800/70 rounded-md font-semibold">
                      {item.status}
                    </span>
                  </div>

                  <p className="text-xs text-slate-300 bg-slate-900 p-2.5 rounded-lg leading-relaxed break-words">
                    {item.reason}
                  </p>

                  <div className="font-mono text-[11px] text-slate-400 flex flex-wrap justify-between gap-1 tabular-nums">
                    <span>
                      Votes: C:{item.votesForConsumer} / M:{item.votesForMerchant}
                    </span>
                    <span>{item.selectedElders?.length ?? 0}/2 Quorum</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => castVote(item.escrowId, "CONSUMER")}
                      className="min-h-[42px] px-2 py-2 bg-rose-950/60 hover:bg-rose-900/60 disabled:opacity-50 disabled:cursor-not-allowed border border-rose-800/70 text-rose-200 font-mono text-xs font-semibold rounded-xl transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {isSubmitting ? "Voting..." : "Vote Refund"}
                    </button>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => castVote(item.escrowId, "MERCHANT")}
                      className="min-h-[42px] px-2 py-2 bg-emerald-950/60 hover:bg-emerald-900/60 disabled:opacity-50 disabled:cursor-not-allowed border border-emerald-800/70 text-emerald-200 font-mono text-xs font-semibold rounded-xl transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {isSubmitting ? "Voting..." : "Vote Release"}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Section: Settled Ledger */}
      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 space-y-2.5">
        <div className="font-mono text-xs font-semibold text-emerald-300">
          SETTLED DISPUTES
        </div>
        {quorumResolved.length === 0 && autoResolved.length === 0 ? (
          <div className="text-xs text-slate-400 text-center py-3">
            No settled records.
          </div>
        ) : (
          <div className="space-y-2 max-h-56 overflow-y-auto overscroll-contain pr-1">
            {quorumResolved.map((item) => (
              <div
                key={item.id}
                className="bg-slate-950 border border-slate-800 p-2.5 rounded-xl space-y-1 font-mono text-[11px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-cyan-300 min-w-0 truncate"
                    title={item.escrowId}
                  >
                    {item.escrowId}
                  </span>
                  <span className="shrink-0 whitespace-nowrap text-[10px] text-emerald-300">
                    {item.status}
                  </span>
                </div>
                <div className="text-[10px] text-slate-400 break-all">
                  Tx: {item.escrowLock?.releaseTxHash || "On-Chain Settled"}
                </div>
              </div>
            ))}
            {autoResolved.map((item) => (
              <div
                key={item.id}
                className="bg-slate-950 border border-slate-800 p-2.5 rounded-xl space-y-1 font-mono text-[11px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-cyan-300 min-w-0 truncate"
                    title={item.escrowId}
                  >
                    {item.escrowId}
                  </span>
                  <span className="shrink-0 whitespace-nowrap text-[10px] text-cyan-300">
                    TIER_1_AUTO
                  </span>
                </div>
                <div className="text-[10px] text-slate-400 break-all">
                  Tx: {item.escrowLock?.releaseTxHash || "Checksum Match"}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
