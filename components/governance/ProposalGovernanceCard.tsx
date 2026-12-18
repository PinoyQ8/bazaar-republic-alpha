// Location: components/governance/ProposalGovernanceCard.tsx
"use client";

import React, { useCallback, useState } from "react";
import Link from "next/link";
import {
  BarChart3,
  CheckCircle2,
  Clock,
  FlaskConical,
  Gavel,
  Layers,
  PauseCircle,
  Play,
  ShieldAlert,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  MinusCircle,
} from "lucide-react";

export type GovernanceProposalStatus =
  | "PENDING"
  | "ELDER_REVIEW"
  | "ACTIVE"
  | "GLOBAL_ACTIVE"
  | "PASSED"
  | "HOLD_AND_MODIFY"
  | "EXECUTED"
  | "REJECTED"
  | "EXPIRED";

export interface GovernanceProposalRecord {
  id: string;
  title: string;
  description: string;
  status: GovernanceProposalStatus;
  authorUid: string | null;
  originTier?: string | null;
  assignedChamber: string;
  scope: string;
  targetParameter: string | null;
  proposedValue: number | null;
  votesFor: number;
  votesAgainst: number;
  primaryApprovalPct?: number | null;
  primaryQuorumMet?: boolean | null;
  primaryPassedAt?: string | null;
  adjudicatorSealHash: string | null;
  elderPanelUids: string[];
  elderVotesFor: number;
  elderVotesAgainst: number;
  elderReviewExpiresAt: string | null;
  visionAlignmentPct: number | null;
  executionSealHash: string | null;
  holdReason: string | null;
  holdExpiresAt: string | null;
  executedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface ConsensusTelemetry {
  passedChambers: string[];
  passedChamberCount: number;
  globalWeightPct: number;
  globalRatified: boolean;
  primaryApprovalPct?: number | null;
  primaryQuorumMet?: boolean | null;
  chambers?: Array<{
    chamber: string;
    roleInProposal: string;
    passed: boolean;
    ballotsCast: number;
    yesWeight?: number;
    noWeight?: number;
  }>;
}

interface ProposalGovernanceCardProps {
  proposal: GovernanceProposalRecord;
  currentUid?: string;
  isFounder?: boolean;
  showConsensusProgress?: boolean;
  onRefresh: () => Promise<void> | void;
}

const CHAMBER_ORDER = [
  "FOUNDER",
  "GENESIS",
  "MERCHANT",
  "SERVICE_PROVIDER",
  "CITIZEN",
] as const;

export function ProposalStatusBadge({ status }: { status: GovernanceProposalStatus }) {
  const styles: Record<GovernanceProposalStatus, string> = {
    PENDING: "bg-slate-900 text-slate-300 border-slate-700",
    ELDER_REVIEW: "bg-amber-950/70 text-amber-300 border-amber-800/70",
    ACTIVE: "bg-cyan-950/70 text-cyan-300 border-cyan-800/70",
    GLOBAL_ACTIVE: "bg-cyan-950/80 text-cyan-200 border-cyan-700/70",
    PASSED: "bg-emerald-950/60 text-emerald-300 border-emerald-800/70",
    HOLD_AND_MODIFY: "bg-amber-950/80 text-amber-200 border-amber-700/80",
    EXECUTED: "bg-emerald-950/70 text-emerald-300 border-emerald-800/70",
    REJECTED: "bg-rose-950/70 text-rose-300 border-rose-800/70",
    EXPIRED: "bg-slate-900 text-slate-400 border-slate-800",
  };

  return (
    <span
      className={`text-xs font-mono font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md border shrink-0 whitespace-nowrap ${
        styles[status] || styles.PENDING
      }`}
    >
      {status.replaceAll("_", " ")}
    </span>
  );
}

export default function ProposalGovernanceCard({
  proposal,
  currentUid = "",
  isFounder = false,
  showConsensusProgress = true,
  onRefresh,
}: ProposalGovernanceCardProps) {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [rationale, setRationale] = useState("");
  const [modifiedValue, setModifiedValue] = useState<string>(
    proposal.proposedValue !== null ? String(proposal.proposedValue) : ""
  );
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    message: string;
    statusCode?: number;
  } | null>(null);

  const [consensusOpen, setConsensusOpen] = useState(false);
  const [consensusLoading, setConsensusLoading] = useState(false);
  const [consensus, setConsensus] = useState<ConsensusTelemetry | null>(null);

  const canElderVote =
    proposal.status === "ELDER_REVIEW" &&
    currentUid.length > 0 &&
    proposal.elderPanelUids.includes(currentUid);

  const isTwoStageStatus =
    proposal.status === "ACTIVE" ||
    proposal.status === "GLOBAL_ACTIVE" ||
    proposal.status === "PASSED";

  const isLocalScope = proposal.scope === "CHAMBER_LOCAL";
  const isBallotExpired = Boolean(
    proposal.expiresAt && Date.now() >= new Date(proposal.expiresAt).getTime()
  );
  const isReadyForExecution =
    proposal.status === "PASSED" ||
    Boolean(consensus?.globalRatified) ||
    (isLocalScope && proposal.status === "GLOBAL_ACTIVE");

  const loadConsensus = useCallback(async () => {
    setConsensusLoading(true);
    try {
      const res = await fetch(
        `/api/governance/consensus/${encodeURIComponent(proposal.id)}`,
        { cache: "no-store" }
      );
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success && data?.consensus) {
        setConsensus({
          passedChambers: Array.isArray(data.consensus.passedChambers)
            ? data.consensus.passedChambers
            : [],
          passedChamberCount: Number(data.consensus.passedChamberCount ?? 0),
          globalWeightPct: Number(data.consensus.globalWeightPct ?? 0),
          globalRatified: Boolean(data.consensus.globalRatified),
          primaryApprovalPct: data.consensus.primaryApprovalPct ?? null,
          primaryQuorumMet: data.consensus.primaryQuorumMet ?? null,
          chambers: Array.isArray(data.chambers) ? data.chambers : undefined,
        });
      }
    } catch (err) {
      console.error("[CONSENSUS_TELEMETRY_FETCH_ERROR]:", err);
    } finally {
      setConsensusLoading(false);
    }
  }, [proposal.id]);

  const handleToggleConsensus = async () => {
    const nextOpen = !consensusOpen;
    setConsensusOpen(nextOpen);
    if (nextOpen && !consensus && !consensusLoading) {
      await loadConsensus();
    }
  };

  const runAction = async (
    actionKey: string,
    url: string,
    payload: Record<string, unknown>
  ) => {
    setBusyAction(actionKey);
    setFeedback(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));

      if (data?.consensus) {
        setConsensus((prev) => ({
          passedChambers: Array.isArray(data.consensus.passedChambers)
            ? data.consensus.passedChambers
            : prev?.passedChambers ?? [],
          passedChamberCount: Number(
            data.consensus.passedChamberCount ?? prev?.passedChamberCount ?? 0
          ),
          globalWeightPct: Number(
            data.consensus.globalWeightPct ?? prev?.globalWeightPct ?? 0
          ),
          globalRatified: Boolean(
            data.consensus.globalRatified ?? prev?.globalRatified ?? false
          ),
          primaryApprovalPct:
            data.consensus.primaryApprovalPct ?? prev?.primaryApprovalPct ?? null,
          primaryQuorumMet:
            data.consensus.primaryQuorumMet ?? prev?.primaryQuorumMet ?? null,
          chambers: prev?.chambers,
        }));
      }

      if (!res.ok || data.success === false) {
        const statusPrefix =
          res.status === 403
            ? "403 Forbidden"
            : res.status === 409
            ? "409 Conflict"
            : `HTTP ${res.status}`;
        const serverMsg =
          typeof data?.error === "string" && data.error.trim().length > 0
            ? data.error
            : `Request failed (${statusPrefix})`;
        setFeedback({
          type: "err",
          statusCode: res.status,
          message: serverMsg,
        });
        if (showConsensusProgress && (res.status === 409 || consensusOpen)) {
          await loadConsensus();
        }
        return;
      }

      setRationale("");
      const successMessage =
        data.globalRatified
          ? `Ballot recorded (${data.voterChamber || "Chamber"}) · 4/5 global consensus ratified (PASSED).`
          : data.unlockedGlobalVoting
          ? `Ballot recorded (${data.voterChamber || "Chamber"}) · Stage 1 passed — Stage 2 (GLOBAL_ACTIVE) unlocked.`
          : data.vote?.decision
          ? `Ballot ${data.vote.decision} sealed (${data.voterChamber || "Chamber"}${
              typeof data.effectiveWeight === "number"
                ? `, weight ${data.effectiveWeight}`
                : ""
            }).`
          : data.message ||
            data.status ||
            data.finalStatus ||
            "Action sealed on ledger.";

      setFeedback({
        type: "ok",
        statusCode: res.status,
        message: successMessage,
      });
      if (showConsensusProgress) {
        await loadConsensus();
      }
      await onRefresh();
    } catch (err: unknown) {
      setFeedback({
        type: "err",
        message:
          err instanceof Error ? err.message : "Governance action failed.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const totalDirectVotes = proposal.votesFor + proposal.votesAgainst;
  const directApprovalPct =
    totalDirectVotes > 0
      ? Math.round((proposal.votesFor / totalDirectVotes) * 100)
      : 0;
  const globalPct = Math.min(100, Math.max(0, consensus?.globalWeightPct ?? 0));

  const simulatorQuery = new URLSearchParams();
  simulatorQuery.set("proposalId", proposal.id);
  if (proposal.targetParameter) {
    simulatorQuery.set("targetParameter", proposal.targetParameter);
  }
  if (proposal.proposedValue !== null && proposal.proposedValue !== undefined) {
    simulatorQuery.set("proposedValue", String(proposal.proposedValue));
  }
  if (proposal.title) {
    simulatorQuery.set("title", proposal.title);
  }
  if (proposal.assignedChamber) {
    simulatorQuery.set("chamber", proposal.assignedChamber);
  }
  const simulatorHref = `/academy/simulators?${simulatorQuery.toString()}`;

  return (
    <article className="w-full min-w-0 bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2.5 text-xs overflow-hidden">
      {/* Header Row */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-mono text-xs text-slate-400 truncate">
            {proposal.assignedChamber} ·{" "}
            {proposal.scope === "CHAMBER_LOCAL" ? "Local" : "4/5 Global"}
          </div>
          <h3 className="text-sm font-semibold text-slate-100 leading-snug break-words mt-0.5">
            {proposal.title}
          </h3>
        </div>
        <ProposalStatusBadge status={proposal.status} />
      </div>

      {/* Two-Stage Governance Indicator */}
      {isTwoStageStatus && (
        <div
          className={`px-2.5 py-2 rounded-lg border font-mono text-xs flex flex-wrap items-center justify-between gap-1.5 ${
            proposal.status === "PASSED"
              ? "bg-emerald-950/35 border-emerald-800/60 text-emerald-200"
              : "bg-cyan-950/35 border-cyan-800/60 text-cyan-200"
          }`}
        >
          <span className="flex items-center gap-1.5 font-semibold uppercase tracking-wide min-w-0">
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {proposal.status === "GLOBAL_ACTIVE"
                ? "Stage 2: Global Ratification"
                : proposal.status === "PASSED"
                ? "Ratified (4/5 Chambers)"
                : `Stage 1: ${proposal.assignedChamber} Primary`}
            </span>
          </span>
          <span className="text-xs text-slate-300 shrink-0 whitespace-nowrap tabular-nums">
            {proposal.votesFor}Y / {proposal.votesAgainst}N ({directApprovalPct}%)
          </span>
        </div>
      )}

      {/* Description */}
      <p className="text-sm text-slate-300 leading-relaxed break-words">
        {proposal.description}
      </p>

      {/* Parameter & Vision Telemetry */}
      {(proposal.targetParameter || proposal.visionAlignmentPct !== null) && (
        <div className="grid grid-cols-2 gap-2 p-2.5 bg-slate-900 rounded-lg border border-slate-800 font-mono text-xs">
          <div className="min-w-0">
            <span className="text-slate-400 block uppercase">Target</span>
            <span className="text-cyan-300 font-semibold break-all tabular-nums">
              {proposal.targetParameter
                ? `${proposal.targetParameter}${
                    proposal.proposedValue !== null
                      ? ` (${proposal.proposedValue})`
                      : ""
                  }`
                : "POLICY_TEXT"}
            </span>
          </div>
          <div className="min-w-0 text-right tabular-nums">
            <span className="text-slate-400 block uppercase">Vision Align</span>
            <span className="text-emerald-300 font-semibold">
              {proposal.visionAlignmentPct !== null
                ? `${proposal.visionAlignmentPct}%`
                : "Pending"}
            </span>
          </div>
        </div>
      )}

      {/* Read-Only Proposal Dry-Run Link */}
      <Link
        href={simulatorHref}
        className="w-full min-h-11 px-3 py-2 rounded-xl border border-slate-800 bg-slate-900 hover:border-cyan-700/80 text-cyan-300 font-mono text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors duration-150 shrink-0 whitespace-nowrap"
      >
        <FlaskConical className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
        <span>Simulate in Lab</span>
      </Link>

      {/* Optional 5-Chamber Consensus Progress Drawer */}
      {showConsensusProgress && (
        <div className="rounded-lg border border-slate-800 bg-slate-900 p-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => void handleToggleConsensus()}
              aria-expanded={consensusOpen}
              className="min-h-11 font-mono text-xs font-semibold uppercase tracking-wider text-slate-300 hover:text-cyan-300 inline-flex items-center gap-1.5 transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <BarChart3 className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
              <span>
                {consensusOpen
                  ? "Hide Chamber Consensus"
                  : "View Chamber Consensus"}
              </span>
            </button>
            {consensus && (
              <span
                className={`shrink-0 whitespace-nowrap font-mono text-xs font-semibold px-2 py-0.5 rounded-md border tabular-nums ${
                  consensus.globalRatified
                    ? "bg-emerald-950/60 text-emerald-300 border-emerald-800/70"
                    : "bg-slate-950 text-slate-300 border-slate-800"
                }`}
              >
                {consensus.passedChamberCount}/5 Chambers ({globalPct}%)
              </span>
            )}
          </div>

          {consensusOpen && (
            <div className="space-y-2 pt-2 border-t border-slate-800">
              {consensusLoading && !consensus ? (
                <div className="font-mono text-xs text-slate-400">
                  Syncing 5-chamber quorum telemetry…
                </div>
              ) : consensus ? (
                <>
                  <div className="space-y-1 font-mono">
                    <div className="flex justify-between gap-2 text-xs text-slate-400 tabular-nums">
                      <span className="truncate">Global Ratification (80% / 4 Chambers)</span>
                      <span className="shrink-0 text-slate-200 font-semibold">
                        {globalPct}%
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                      <div
                        className={`h-full transition-[width] duration-200 ${
                          consensus.globalRatified
                            ? "bg-emerald-400"
                            : "bg-cyan-400"
                        }`}
                        style={{ width: `${globalPct}%` }}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 min-[380px]:grid-cols-5 gap-1.5 font-mono">
                    {CHAMBER_ORDER.map((ch) => {
                      const passed = consensus.passedChambers.includes(ch);
                      const isOrigin =
                        proposal.assignedChamber.toUpperCase() === ch;
                      return (
                        <div
                          key={ch}
                          title={`${ch}${isOrigin ? " (Origin)" : ""}: ${
                            passed ? "Passed" : "Pending"
                          }`}
                          className={`min-w-0 px-1 py-1 rounded border text-center text-xs font-semibold uppercase truncate ${
                            passed
                              ? "bg-emerald-950/70 border-emerald-700/70 text-emerald-300"
                              : isOrigin
                              ? "bg-cyan-950/50 border-cyan-800/70 text-cyan-300"
                              : "bg-slate-950 border-slate-800 text-slate-500"
                          }`}
                        >
                          {ch === "SERVICE_PROVIDER" ? "PROV" : ch.slice(0, 5)}
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="font-mono text-xs text-slate-500">
                  Consensus telemetry unavailable for this proposal.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Diagnostic / Hold / Seal Notes */}
      {proposal.holdReason && (
        <div className="p-2.5 rounded-lg bg-amber-950/30 border border-amber-800/60 text-xs text-amber-200 break-words">
          <span className="font-mono text-xs font-semibold uppercase mb-0.5 flex items-center gap-1">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>Adjudicator / Hold Note</span>
          </span>
          {proposal.holdReason}
        </div>
      )}

      {proposal.executionSealHash && proposal.status === "EXECUTED" && (
        <div className="p-2.5 rounded-lg bg-emerald-950/30 border border-emerald-800/60 font-mono text-xs text-emerald-300 break-all flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>Executed Seal: {proposal.executionSealHash.slice(0, 18)}…</span>
        </div>
      )}

      {/* ELDER_REVIEW Panel (24h 5-Elder VRF Clarification) */}
      {proposal.status === "ELDER_REVIEW" && (
        <div className="p-2.5 rounded-xl bg-amber-950/25 border border-amber-800/60 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1.5 font-mono text-xs">
            <span className="text-amber-300 font-semibold flex items-center gap-1">
              <Gavel className="w-3.5 h-3.5 shrink-0" />
              <span>5-Elder VRF Clarification</span>
            </span>
            <span className="text-slate-300 tabular-nums shrink-0 whitespace-nowrap">
              Clear:{" "}
              <strong className="text-emerald-300">
                {proposal.elderVotesFor}
              </strong>{" "}
              / Reject:{" "}
              <strong className="text-rose-300">
                {proposal.elderVotesAgainst}
              </strong>
            </span>
          </div>

          {proposal.elderReviewExpiresAt && (
            <div className="font-mono text-xs text-slate-400 flex items-center gap-1 tabular-nums">
              <Clock className="w-3.5 h-3.5 shrink-0 text-amber-400" />
              <span className="truncate">
                Window closes:{" "}
                {new Date(proposal.elderReviewExpiresAt).toLocaleString()}
              </span>
            </div>
          )}

          {canElderVote ? (
            <div className="space-y-2 pt-1">
              <input
                type="text"
                value={rationale}
                onChange={(e) => setRationale(e.target.value)}
                placeholder="Clarification rationale..."
                className="w-full min-w-0 min-h-11 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    runAction(
                      "elder-clear",
                      `/api/governance/proposals/${proposal.id}/elder-review`,
                      {
                        elderUid: currentUid,
                        ruling: "CONSTITUTIONAL_CLEAR",
                        rationale,
                      }
                    )
                  }
                  className="min-h-11 px-2.5 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-mono font-semibold rounded-lg text-xs uppercase disabled:opacity-50 transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
                >
                  {busyAction === "elder-clear" ? "Sealing..." : "Clear Ballot"}
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    runAction(
                      "elder-reject",
                      `/api/governance/proposals/${proposal.id}/elder-review`,
                      {
                        elderUid: currentUid,
                        ruling: "CONSTITUTIONAL_VIOLATION",
                        rationale,
                      }
                    )
                  }
                  className="min-h-11 px-2.5 py-2 bg-rose-950/70 hover:bg-rose-900/70 text-rose-200 border border-rose-800/70 font-mono font-semibold rounded-lg text-xs uppercase disabled:opacity-50 transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
                >
                  {busyAction === "elder-reject"
                    ? "Sealing..."
                    : "Rule Violation"}
                </button>
              </div>
            </div>
          ) : (
            <div className="font-mono text-xs text-slate-400 break-all tabular-nums">
              Panel ({proposal.elderPanelUids.length || 0} seated):{" "}
              {proposal.elderPanelUids.join(", ") || "Awaiting VRF draw"}
            </div>
          )}
        </div>
      )}

      {/* HOLD_AND_MODIFY Panel (72h Founder / Descendant Soft Veto SLA) */}
      {proposal.status === "HOLD_AND_MODIFY" && (
        <div className="p-2.5 rounded-xl bg-amber-950/30 border border-amber-800/60 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1.5 font-mono text-xs">
            <span className="text-amber-300 font-semibold flex items-center gap-1">
              <PauseCircle className="w-3.5 h-3.5 shrink-0" />
              <span>Hold &amp; Modify (72h SLA)</span>
            </span>
            <span className="text-amber-200 tabular-nums">
              {proposal.holdExpiresAt
                ? `Due ${new Date(proposal.holdExpiresAt).toLocaleString()}`
                : "72h Window"}
            </span>
          </div>

          {isFounder && currentUid ? (
            <div className="space-y-2 pt-1">
              <input
                type="text"
                value={rationale}
                onChange={(e) => setRationale(e.target.value)}
                placeholder="Public rationale (min 15 chars)..."
                className="w-full min-w-0 min-h-11 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              {proposal.proposedValue !== null && (
                <input
                  type="number"
                  value={modifiedValue}
                  onChange={(e) => setModifiedValue(e.target.value)}
                  placeholder="Adjusted value for 48h re-ballot"
                  className="w-full min-w-0 min-h-11 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 font-mono text-xs tabular-nums text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                />
              )}
              <div className="grid grid-cols-1 min-[380px]:grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    runAction(
                      "hold-approve",
                      `/api/governance/proposals/${proposal.id}/founder-hold`,
                      {
                        chamber1Mode: "FOUNDER_ACTIVE",
                        signers: [
                          {
                            uid: currentUid,
                            role: "BAZAAR_FOUNDER",
                            weightPct: 100,
                          },
                        ],
                        action: "APPROVE_OVERRIDE",
                        publicRationale: rationale,
                      }
                    )
                  }
                  className="min-h-11 px-2 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-mono font-semibold rounded-lg text-xs uppercase disabled:opacity-50 transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
                >
                  Approve
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    runAction(
                      "hold-modify",
                      `/api/governance/proposals/${proposal.id}/founder-hold`,
                      {
                        chamber1Mode: "FOUNDER_ACTIVE",
                        signers: [
                          {
                            uid: currentUid,
                            role: "BAZAAR_FOUNDER",
                            weightPct: 100,
                          },
                        ],
                        action: "MODIFY_AND_RESUBMIT",
                        publicRationale: rationale,
                        modifiedValue:
                          modifiedValue.trim() !== ""
                            ? Number(modifiedValue)
                            : undefined,
                      }
                    )
                  }
                  className="min-h-11 px-2 py-2 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-mono font-semibold rounded-lg text-xs uppercase disabled:opacity-50 transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
                >
                  Modify 48h
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    runAction(
                      "hold-veto",
                      `/api/governance/proposals/${proposal.id}/founder-hold`,
                      {
                        chamber1Mode: "FOUNDER_ACTIVE",
                        signers: [
                          {
                            uid: currentUid,
                            role: "BAZAAR_FOUNDER",
                            weightPct: 100,
                          },
                        ],
                        action: "SOFT_VETO",
                        publicRationale: rationale,
                      }
                    )
                  }
                  className="min-h-11 px-2 py-2 bg-rose-950/70 hover:bg-rose-900/70 text-rose-200 border border-rose-800/70 font-mono font-semibold rounded-lg text-xs uppercase disabled:opacity-50 transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
                >
                  Soft Veto
                </button>
              </div>
            </div>
          ) : (
            <div className="text-xs text-amber-200/90 leading-snug">
              Awaiting Chamber 1 decision (Approve, 48h Modify re-ballot, or Soft Veto); unreviewed holds auto-expire after 72h.
            </div>
          )}
        </div>
      )}

      {/* Stage 1 (PRIMARY_TIER) & Stage 2 (GLOBAL_ACTIVE) Live Ballot */}
      {(proposal.status === "ACTIVE" || proposal.status === "GLOBAL_ACTIVE") && (
        <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
            <span className="font-mono font-semibold text-cyan-300 uppercase tracking-wide">
              {proposal.status === "GLOBAL_ACTIVE"
                ? "Stage 2 (GLOBAL_ACTIVE) · Cross-Chamber Vote"
                : `Stage 1 (PRIMARY_TIER) · ${proposal.assignedChamber} Chamber`}
            </span>
            <span className="font-mono text-xs text-slate-400">
              {proposal.status === "GLOBAL_ACTIVE"
                ? "Open to the other 4 chambers"
                : "Origin chamber votes first"}
            </span>
          </div>

          {currentUid ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              <button
                type="button"
                disabled={busyAction !== null}
                aria-busy={busyAction === "vote-yes"}
                onClick={() =>
                  runAction("vote-yes", `/api/governance/proposals/${proposal.id}`, {
                    voterUid: currentUid,
                    decision: "YES",
                  })
                }
                className="min-h-11 px-2.5 py-2 bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-200 border border-emerald-800/70 rounded-xl font-mono text-xs font-semibold uppercase inline-flex items-center justify-center gap-1 transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0 whitespace-nowrap"
              >
                <ThumbsUp className="w-3.5 h-3.5 shrink-0" />
                <span>{busyAction === "vote-yes" ? "Voting YES..." : "Vote Yes"}</span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                aria-busy={busyAction === "vote-no"}
                onClick={() =>
                  runAction("vote-no", `/api/governance/proposals/${proposal.id}`, {
                    voterUid: currentUid,
                    decision: "NO",
                  })
                }
                className="min-h-11 px-2.5 py-2 bg-rose-950/60 hover:bg-rose-900/60 text-rose-200 border border-rose-800/70 rounded-xl font-mono text-xs font-semibold uppercase inline-flex items-center justify-center gap-1 transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0 whitespace-nowrap"
              >
                <ThumbsDown className="w-3.5 h-3.5 shrink-0" />
                <span>{busyAction === "vote-no" ? "Voting NO..." : "Vote No"}</span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                aria-busy={busyAction === "vote-abstain"}
                onClick={() =>
                  runAction(
                    "vote-abstain",
                    `/api/governance/proposals/${proposal.id}`,
                    {
                      voterUid: currentUid,
                      decision: "ABSTAIN",
                    }
                  )
                }
                className="col-span-2 sm:col-span-1 min-h-11 px-2.5 py-2 bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-700 rounded-xl font-mono text-xs font-semibold uppercase inline-flex items-center justify-center gap-1 transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0 whitespace-nowrap"
              >
                <MinusCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{busyAction === "vote-abstain" ? "Abstaining..." : "Abstain"}</span>
              </button>
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              Sign in with your Pioneer account to cast a chamber ballot on this proposal.
            </p>
          )}
        </div>
      )}

      {/* Consensus-Gated Post-Passage Vision Audit & Execution */}
      {isTwoStageStatus && (
        <div className="space-y-1.5">
          {!isReadyForExecution && (
            <div className="px-2.5 py-2 rounded-lg bg-slate-900/90 border border-slate-800 font-mono text-xs text-slate-300 leading-snug">
              {proposal.status === "GLOBAL_ACTIVE"
                ? `Waiting on Stage 2 ratification (${
                    consensus ? `${consensus.passedChamberCount}/4` : "requires 4/5"
                  } chambers · 80% global threshold) for PASSED status before execution.`
                : `Waiting on Stage 1 (${proposal.assignedChamber} primary quorum & ≥80% approval) before Stage 2 / execution.`}
            </div>
          )}

          <button
            type="button"
            disabled={busyAction !== null || (!isReadyForExecution && !isBallotExpired)}
            aria-busy={busyAction === "execute"}
            onClick={() =>
              runAction(
                "execute",
                `/api/governance/proposals/${proposal.id}/execute`,
                {}
              )
            }
            className={`w-full min-h-11 px-3 py-2 rounded-xl font-mono text-xs font-semibold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0 whitespace-nowrap border ${
              isReadyForExecution
                ? "bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-200 border-emerald-700/80"
                : "bg-slate-900 hover:border-cyan-700/70 text-cyan-300 border-cyan-800/60"
            }`}
          >
            {busyAction === "execute" ? (
              <>
                <Sparkles className="w-3.5 h-3.5 shrink-0 animate-spin motion-reduce:animate-none" />
                <span>Auditing Vision…</span>
              </>
            ) : isReadyForExecution ? (
              <>
                <Play className="w-3.5 h-3.5 shrink-0" />
                <span>Execute &amp; Audit Vision</span>
              </>
            ) : isBallotExpired ? (
              <>
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>Close Expired Ballot &amp; Tally</span>
              </>
            ) : (
              <>
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {proposal.status === "GLOBAL_ACTIVE"
                    ? "Awaiting Stage 2 / PASSED"
                    : "Awaiting Stage 1 Quorum"}
                </span>
              </>
            )}
          </button>
        </div>
      )}

      {feedback && (
        <div
          role={feedback.type === "err" ? "alert" : "status"}
          aria-live={feedback.type === "err" ? "assertive" : "polite"}
          className={`font-mono text-xs px-2.5 py-2 rounded-lg break-words border flex items-start gap-2 ${
            feedback.type === "ok"
              ? "bg-emerald-950/50 text-emerald-200 border-emerald-800/70"
              : feedback.statusCode === 403 || feedback.statusCode === 409
              ? "bg-amber-950/50 text-amber-200 border-amber-700/80"
              : "bg-rose-950/50 text-rose-200 border-rose-800/70"
          }`}
        >
          {feedback.type === "err" && feedback.statusCode && (
            <span className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold bg-slate-950/80 border border-current">
              {feedback.statusCode}
            </span>
          )}
          <span className="min-w-0 leading-snug">{feedback.message}</span>
        </div>
      )}
    </article>
  );
}
