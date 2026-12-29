// Location: lib/governance/lifecycle.ts
// 5-Chamber Constitutional Proposal Finalization Helper (Article II Parity-Aligned).
// Never terminates multi-chamber ballots early on simple headcount: requires either
// full ballot window expiry OR all 5 constitutional chambers meeting quorum, and
// enforces 20% per-chamber parity (>= 4 of 5 chambers / >= 80% cross-chamber weight).

import { Proposal } from "@/models/proposal";
import {
  evaluateChamberQuorumAndApproval,
  normalizeGovernanceChamber,
  type GovernanceChamberKey,
} from "@/lib/governance/quorumConfig";

const ALL_CHAMBERS: readonly GovernanceChamberKey[] = [
  "CITIZEN",
  "MERCHANT",
  "SERVICE_PROVIDER",
  "GENESIS",
  "FOUNDER",
];

const CHAMBER_WEIGHT_PCT = 20;
const CROSS_CHAMBER_RATIFICATION_PCT = 80;

export async function finalizeProposal(proposalId: string) {
  const proposal: any = await Proposal.findById(proposalId);

  if (!proposal || proposal.status !== "ACTIVE") {
    return { success: false, reason: "ALREADY_FINALIZED_OR_NOT_FOUND" };
  }

  const now = new Date();
  const durationDays = Number(proposal.durationDays || 7);
  const expiresAt = new Date(
    new Date(proposal.createdAt).getTime() + durationDays * 24 * 60 * 60 * 1000
  );
  const hasExpired = now >= expiresAt;

  // Aggregate per-chamber tallies under Article II 20%-per-chamber parity
  const bucket: Record<
    GovernanceChamberKey,
    { votesFor: number; votesAgainst: number; activePoolCount: number }
  > = {
    CITIZEN: { votesFor: 0, votesAgainst: 0, activePoolCount: 0 },
    MERCHANT: { votesFor: 0, votesAgainst: 0, activePoolCount: 0 },
    SERVICE_PROVIDER: { votesFor: 0, votesAgainst: 0, activePoolCount: 0 },
    GENESIS: { votesFor: 0, votesAgainst: 0, activePoolCount: 0 },
    FOUNDER: { votesFor: 0, votesAgainst: 0, activePoolCount: 0 },
  };

  const rawMetrics =
    proposal.tierMetrics && typeof proposal.tierMetrics === "object"
      ? (proposal.tierMetrics as Record<string, any>)
      : {};

  for (const [rawKey, metric] of Object.entries(rawMetrics)) {
    const chamber = normalizeGovernanceChamber(rawKey);
    const vFor = Math.max(0, Number(metric?.votesFor || 0));
    const vAgainst = Math.max(0, Number(metric?.votesAgainst || 0));
    const pool = Math.max(
      vFor + vAgainst,
      Number(metric?.activePoolCount || metric?.eligibleCount || vFor + vAgainst)
    );
    bucket[chamber].votesFor += vFor;
    bucket[chamber].votesAgainst += vAgainst;
    bucket[chamber].activePoolCount = Math.max(bucket[chamber].activePoolCount, pool);
  }

  const chamberResults = ALL_CHAMBERS.map((chamber) => {
    const b = bucket[chamber];
    const votesCast = b.votesFor + b.votesAgainst;
    return evaluateChamberQuorumAndApproval({
      chamber,
      votesCast,
      votesFor: b.votesFor,
      activePoolCount: b.activePoolCount,
    });
  });

  const allFiveChambersMetQuorum = chamberResults.every((r) => r.quorumMet);

  // Never cut off slower chambers before the ballot window closes unless all 5 chambers reached quorum
  if (!hasExpired && !allFiveChambersMetQuorum) {
    return { success: false, reason: "PENDING_BALLOT_WINDOW_OR_5_CHAMBER_QUORUM" };
  }

  const ratifiedWeightPct =
    chamberResults.filter((r) => r.passed).length * CHAMBER_WEIGHT_PCT;
  const newStatus =
    ratifiedWeightPct >= CROSS_CHAMBER_RATIFICATION_PCT ? "PASSED" : "REJECTED";

  await Proposal.updateOne(
    { _id: proposalId, status: "ACTIVE" },
    {
      $set: {
        status: newStatus,
        ratifiedWeightPct,
        finalizedAt: now,
      },
    }
  );

  return {
    success: true,
    status: newStatus,
    ratifiedWeightPct,
    chambersPassed: chamberResults.filter((r) => r.passed).map((r) => r.chamber),
  };
}
