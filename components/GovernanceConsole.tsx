// Location: components/GovernanceConsole.tsx
"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Gavel,
  Landmark,
  Lock,
  RefreshCw,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import {
  canAccessSubSection,
  canPerformGovernanceAction,
  GOVERNANCE_TIER_META,
  GovernanceTierLevel,
  normalizeTierLevel,
} from "@/app/lib/governance/tierRbac";

export interface GovernanceConsoleProps {
  governanceTier?: GovernanceTierLevel | string;
  hasRole?: boolean;
  hasPassport?: boolean;
  isFrozen?: boolean;
}

interface LiveProposalItem {
  id: string;
  title: string;
  description: string;
  status: string;
  assignedChamber: string;
  votesFor: number;
  votesAgainst: number;
}

export default function GovernanceConsole({
  governanceTier,
  hasRole,
  hasPassport = true,
  isFrozen = false,
}: GovernanceConsoleProps) {
  const { pioneer, hasActiveRole: authHasRole, isFounder } = useAuth();
  const [proposals, setProposals] = useState<LiveProposalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const effectiveTier = normalizeTierLevel(governanceTier ?? pioneer?.tier ?? 1);
  const effectiveHasRole = hasRole ?? authHasRole;
  const effectiveFrozen = isFrozen || pioneer?.status === "FROZEN";

  const subject = useMemo(
    () => ({
      tier: effectiveTier,
      hasRole: effectiveHasRole,
      hasPassport,
      isFrozen: effectiveFrozen,
      isFounder,
      role: pioneer?.role,
    }),
    [
      effectiveTier,
      effectiveHasRole,
      hasPassport,
      effectiveFrozen,
      isFounder,
      pioneer?.role,
    ]
  );

  const viewAccess = useMemo(
    () => canAccessSubSection("GOVERNANCE_VIEW", subject),
    [subject]
  );

  const votePerm = useMemo(
    () =>
      canPerformGovernanceAction(effectiveTier, "VOTE_PROPOSAL", {
        hasPassport,
        isFrozen: effectiveFrozen,
        hasRole: effectiveHasRole,
      }),
    [effectiveTier, hasPassport, effectiveFrozen, effectiveHasRole]
  );

  const fetchLiveProposals = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/governance/proposals", {
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const rows = Array.isArray(data?.proposals) ? data.proposals : [];
      setProposals(
        rows.slice(0, 6).map((p: any) => ({
          id: String(p.id),
          title: String(p.title || "Untitled Proposal"),
          description: String(p.description || ""),
          status: String(p.status || "ACTIVE"),
          assignedChamber: String(p.assignedChamber || "CITIZEN"),
          votesFor: Number(p.votesFor ?? 0),
          votesAgainst: Number(p.votesAgainst ?? 0),
        }))
      );
    } catch {
      setProposals([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchLiveProposals();
  }, [fetchLiveProposals]);

  const handleVote = async (proposalId: string, decision: "YES" | "NO") => {
    if (!votePerm.allowed) return;
    const voterUid = String(pioneer?.uid || "").trim();
    if (!voterUid) {
      setFeedback({
        type: "err",
        text: "Sign in with your Pioneer account before casting a DAO vote.",
      });
      return;
    }

    setBusyId(proposalId);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/governance/proposals/${encodeURIComponent(proposalId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ voterUid, decision }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        throw new Error(data?.error || `Vote rejected (${res.status})`);
      }
      setFeedback({
        type: "ok",
        text: data?.message || `Recorded ${decision} ballot on ${proposalId}.`,
      });
      await fetchLiveProposals();
    } catch (err: any) {
      setFeedback({
        type: "err",
        text: err?.message || "Failed to record governance ballot.",
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="space-y-3 font-mono text-slate-100">
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Landmark className="h-4 w-4 shrink-0 text-cyan-400" />
          <div className="min-w-0">
            <h1 className="text-xs font-semibold uppercase tracking-wider text-slate-100 truncate">
              Web3 DAO Governance
            </h1>
            <p className="text-[10px] text-slate-400 truncate">
              {GOVERNANCE_TIER_META[effectiveTier].shortLabel} · View:{" "}
              {viewAccess.allowed ? "OPEN" : "LOCKED"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void fetchLiveProposals()}
            disabled={loading}
            aria-label="Refresh DAO proposals"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${
                loading ? "animate-spin motion-reduce:animate-none text-cyan-400" : ""
              }`}
            />
          </button>
          <Link
            href="/governance"
            className="min-h-[44px] inline-flex items-center gap-1 rounded-xl border border-cyan-800/70 bg-cyan-950/40 px-3 text-[11px] font-semibold text-cyan-200 hover:border-cyan-600"
          >
            <span>Full Hub</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {!votePerm.allowed && (
        <div className="rounded-xl border border-amber-800/70 bg-amber-950/30 p-3 text-[11px] text-amber-200 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 min-w-0">
            <Lock className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span className="min-w-0">
              {votePerm.reason ?? "Voting requires an active non-frozen passport."}
            </span>
          </span>
          <span className="rounded border border-amber-700/70 bg-amber-950/80 px-1.5 py-0.5 text-[10px] font-semibold shrink-0">
            Read-Only
          </span>
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-xl border px-3 py-2 text-xs ${
            feedback.type === "ok"
              ? "border-emerald-800/70 bg-emerald-950/40 text-emerald-200"
              : "border-rose-800/70 bg-rose-950/40 text-rose-200"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="space-y-2.5">
        {loading && proposals.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 text-center text-xs text-slate-400">
            Syncing live DAO proposals from bzr-db...
          </div>
        ) : proposals.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900 p-4 text-center text-xs text-slate-400 space-y-2">
            <p>No live governance proposals found yet.</p>
            <Link
              href="/governance"
              className="min-h-[44px] inline-flex items-center gap-1 rounded-xl border border-cyan-800/70 bg-cyan-950/40 px-3.5 py-2 text-xs font-semibold text-cyan-200 hover:border-cyan-600"
            >
              <span>Create First Proposal</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        ) : (
          proposals.map((prop) => {
            const isOpenForVote =
              prop.status === "ACTIVE" || prop.status === "GLOBAL_ACTIVE";
            const isElderReview = prop.status === "ELDER_REVIEW";
            const isBusy = busyId === prop.id;

            return (
              <div
                key={prop.id}
                className="rounded-xl border border-slate-800 bg-slate-900 p-3 space-y-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold text-cyan-300 truncate">
                    {prop.assignedChamber} · {prop.status.replaceAll("_", " ")}
                  </span>
                  <span className="text-[10px] text-slate-500 shrink-0">
                    {prop.id.slice(-8)}
                  </span>
                </div>

                <h2 className="text-xs font-semibold text-slate-50 leading-snug">
                  {prop.title}
                </h2>
                <p className="text-[11px] text-slate-300 font-sans leading-relaxed line-clamp-2">
                  {prop.description}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800 text-[11px]">
                  <span className="text-slate-400 tabular-nums">
                    Yes: <strong className="text-emerald-300">{prop.votesFor}</strong> · No:{" "}
                    <strong className="text-rose-300">{prop.votesAgainst}</strong>
                  </span>

                  {isElderReview ? (
                    <Link
                      href="/governance"
                      className="min-h-[44px] rounded-xl border border-amber-700/80 bg-amber-950/60 px-3 py-2 font-semibold text-amber-200 hover:bg-amber-900/60 inline-flex items-center gap-1.5"
                    >
                      <Gavel className="h-3.5 w-3.5" />
                      <span>Review in Hub</span>
                    </Link>
                  ) : isOpenForVote ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!votePerm.allowed || isBusy}
                        onClick={() => void handleVote(prop.id, "YES")}
                        title={votePerm.allowed ? "Vote Yes" : votePerm.reason}
                        className="min-h-[44px] rounded-xl border border-emerald-700 bg-emerald-950/60 px-3 py-2 font-semibold text-emerald-200 hover:bg-emerald-900/60 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer inline-flex items-center gap-1"
                      >
                        <ThumbsUp className="h-3.5 w-3.5" />
                        <span>Yes</span>
                      </button>
                      <button
                        type="button"
                        disabled={!votePerm.allowed || isBusy}
                        onClick={() => void handleVote(prop.id, "NO")}
                        title={votePerm.allowed ? "Vote No" : votePerm.reason}
                        className="min-h-[44px] rounded-xl border border-rose-800 bg-rose-950/50 px-3 py-2 font-semibold text-rose-200 hover:bg-rose-900/60 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer inline-flex items-center gap-1"
                      >
                        <ThumbsDown className="h-3.5 w-3.5" />
                        <span>No</span>
                      </button>
                    </div>
                  ) : (
                    <Link
                      href="/governance"
                      className="min-h-[44px] rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-semibold text-slate-300 hover:border-slate-600 inline-flex items-center gap-1"
                    >
                      <span>View Outcome</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
