"use client";

import React, { useCallback, useMemo, useState } from "react";
import { Lock, RefreshCw } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import {
  canAccessSubSection,
  canPerformGovernanceAction,
  GOVERNANCE_TIER_META,
  GovernanceTierLevel,
  normalizeTierLevel,
} from "@/app/lib/governance/tierRbac";
import ProposalGovernanceCard, {
  GovernanceProposalRecord,
} from "@/components/governance/ProposalGovernanceCard";

export interface GovernanceProposalFeedProps {
  initialProposals: GovernanceProposalRecord[];
  currentUid?: string;
  isFounder?: boolean;
  governanceTier?: GovernanceTierLevel | string;
}

type FeedFilter = "ALL" | "ACTIVE" | "GLOBAL_ACTIVE" | "ELDER_REVIEW";

export default function GovernanceProposalFeed({
  initialProposals,
  currentUid,
  isFounder: isFounderProp,
  governanceTier,
}: GovernanceProposalFeedProps) {
  const {
    pioneer,
    hasActiveRole: authHasRole,
    isFounder: authIsFounder,
  } = useAuth();

  const [proposals, setProposals] =
    useState<GovernanceProposalRecord[]>(initialProposals);
  const [filter, setFilter] = useState<FeedFilter>("ALL");
  const [refreshing, setRefreshing] = useState<boolean>(false);

  const effectiveTier = normalizeTierLevel(governanceTier ?? pioneer?.tier ?? 1);
  const effectiveHasRole = authHasRole;
  const effectiveHasPassport = Boolean(pioneer?.isAuthenticated);
  const effectiveFrozen = pioneer?.status === "FROZEN";
  const effectiveIsFounder = isFounderProp ?? authIsFounder;
  const resolvedUid = currentUid ?? pioneer?.uid ?? "";

  const rbacSubject = useMemo(
    () => ({
      tier: effectiveTier,
      hasRole: effectiveHasRole,
      hasPassport: effectiveHasPassport,
      isFrozen: effectiveFrozen,
      isFounder: effectiveIsFounder,
      role: pioneer?.role,
    }),
    [
      effectiveTier,
      effectiveHasRole,
      effectiveHasPassport,
      effectiveFrozen,
      effectiveIsFounder,
      pioneer?.role,
    ]
  );

  const votePerm = useMemo(
    () =>
      canPerformGovernanceAction(effectiveTier, "VOTE_PROPOSAL", {
        hasPassport: effectiveHasPassport,
        isFrozen: effectiveFrozen,
        hasRole: effectiveHasRole,
      }),
    [effectiveTier, effectiveHasPassport, effectiveFrozen, effectiveHasRole]
  );

  const elderAccess = useMemo(
    () => canAccessSubSection("GOVERNANCE_ELDER_ACTIONS", rbacSubject),
    [rbacSubject]
  );

  const refreshProposals = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/governance/proposals", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.proposals)) {
          setProposals(data.proposals);
        }
      }
    } catch (err) {
      console.error("[GOVERNANCE_FEED_REFRESH_FAULT]:", err);
    } finally {
      setRefreshing(false);
    }
  }, []);

  const visibleProposals = useMemo(() => {
    if (filter === "ALL") return proposals;
    return proposals.filter((p) => p.status === filter);
  }, [proposals, filter]);

  return (
    <section className="space-y-3 font-mono text-slate-100">
      {/* RBAC Capability Summary Bar */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3 space-y-2 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-slate-300 min-w-0 truncate tabular-nums">
            Proposal Queue ({visibleProposals.length})
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={`shrink-0 whitespace-nowrap rounded border px-2 py-0.5 text-xs font-bold ${
                GOVERNANCE_TIER_META[effectiveTier].badgeClass
              }`}
            >
              {GOVERNANCE_TIER_META[effectiveTier].shortLabel}
            </span>
            <button
              type="button"
              onClick={refreshProposals}
              disabled={refreshing}
              aria-label="Refresh proposals"
              className="shrink-0 min-h-10 min-w-10 inline-flex items-center justify-center rounded-lg border border-slate-800 bg-slate-950 text-cyan-400 hover:text-cyan-300 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs text-slate-400">
          <span className="flex items-center gap-1 shrink-0 whitespace-nowrap">
            {votePerm.allowed ? (
              <span className="text-emerald-400 font-bold">● Voting Enabled</span>
            ) : (
              <span className="text-amber-400 font-bold flex items-center gap-1">
                <Lock className="h-3.5 w-3.5 shrink-0" /> Vote Locked
              </span>
            )}
          </span>
          <span className="flex items-center gap-1 min-w-0">
            {elderAccess.allowed ? (
              <span className="text-amber-300 font-bold whitespace-nowrap">● Elder Adjudication</span>
            ) : (
              <span className="text-slate-500 flex items-center gap-1 truncate">
                <Lock className="h-3.5 w-3.5 shrink-0" /> Elder: {elderAccess.requiredTierLabel}
              </span>
            )}
          </span>
        </div>

        {/* Filter Chips */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
          {(
            [
              { key: "ALL", label: "All" },
              { key: "ACTIVE", label: "Stage 1" },
              { key: "GLOBAL_ACTIVE", label: "Stage 2" },
              { key: "ELDER_REVIEW", label: "Elders" },
            ] as const
          ).map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() => setFilter(chip.key)}
              className={`min-h-10 shrink-0 whitespace-nowrap rounded-lg border px-2 py-1.5 text-xs font-bold cursor-pointer transition-colors duration-150 ${
                filter === chip.key
                  ? "border-cyan-500 bg-cyan-950/70 text-cyan-300"
                  : "border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200"
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {visibleProposals.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 p-5 text-center text-xs text-slate-500">
          No proposals in {filter} queue.
        </div>
      ) : (
        <div className="space-y-2.5">
          {visibleProposals.map((proposal) => {
            const cardProps: React.ComponentProps<typeof ProposalGovernanceCard> = {
              proposal,
              currentUid: resolvedUid,
              isFounder: effectiveIsFounder,
              showConsensusProgress: true,
              onRefresh: refreshProposals,
            };
            return <ProposalGovernanceCard key={proposal.id} {...cardProps} />;
          })}
        </div>
      )}
    </section>
  );
}