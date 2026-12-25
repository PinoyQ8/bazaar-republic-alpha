// Location: app/api/governance/proposals/[id]/execute/route.ts
import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import type { GovernanceChamber, PioneerNode, Prisma } from "@prisma/client";
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { prisma } from "@/lib/prisma";
import { resolveMeshNetwork } from "@/lib/pi/paymentEnv";
import {
  getGovernanceWindowDurations,
  normalizeGovernanceNetworkMode,
} from "@/lib/governance/meshAdjudicator";
import { recordGovernanceCycleMilestone } from "@/lib/governance/governanceCycleTask";
import { computeEquitableVoteWeight } from "@/lib/governance/voterEligibility";
import {
  evaluateChamberQuorumAndApproval,
  normalizeGovernanceChamber,
} from "@/lib/governance/quorumConfig";
import { prepareSorobanDaoExecution } from "@/lib/governance/sorobanDaoExecutor";

export const dynamic = "force-dynamic";

const AUTONOMOUS_HANDLERS: Record<
  string,
  { configKey: string; min: number; max: number }
> = {
  MUTUAL_AID_ALLOCATION: {
    configKey: "republic.shield.mutualAidCapMbzr",
    min: 100,
    max: 10000,
  },
  ESCROW_TIMELOCK_HOURS: {
    configKey: "escrow.defaultTimelockHours",
    min: 48,
    max: 120,
  },
  MERCHANT_TRADE_LEVY_BPS: {
    configKey: "economy.merchantTradeLevyBps",
    min: 150,
    max: 250,
  },
  UPTIME_SHIELD_TARGET_PCT: {
    configKey: "mesh.uptimeShieldTargetPct",
    min: 92,
    max: 98,
  },
  NODE_YIELD_SPLIT_PCT: {
    configKey: "economy.soloHostYieldSplitPct",
    min: 70,
    max: 80,
  },
  DISPUTE_MIN_BOND_MBZR: {
    configKey: "justice.minDisputeBondMbzr",
    min: 50,
    max: 500,
  },
};

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

function scoreFounderVision(proposal: {
  targetParameter: string | null;
  proposedValue: number | null;
}) {
  const holdReasons: string[] = [];
  const param = proposal.targetParameter?.trim().toUpperCase();
  const handler = param ? AUTONOMOUS_HANDLERS[param] : undefined;

  let score = 100;

  if (
    param === "UPTIME_SHIELD_TARGET_PCT" &&
    (proposal.proposedValue ?? 0) < 92
  ) {
    score -= 20;
    holdReasons.push(
      "Pillar 1 (Compute Sovereignty): Uptime target below 92% Shield baseline."
    );
  }
  if (
    param === "NODE_YIELD_SPLIT_PCT" &&
    (proposal.proposedValue ?? 0) < 70
  ) {
    score -= 20;
    holdReasons.push(
      "Pillar 1 (Compute Sovereignty): SoloHost yield share below 70% floor."
    );
  }

  if (
    param === "ESCROW_TIMELOCK_HOURS" &&
    (proposal.proposedValue ?? 0) < 48
  ) {
    score -= 20;
    holdReasons.push(
      "Pillar 2 (Non-Custodial Trust): Escrow timelock below 48h buyer shield."
    );
  }

  if (handler && typeof proposal.proposedValue === "number") {
    if (
      proposal.proposedValue < handler.min ||
      proposal.proposedValue > handler.max
    ) {
      score -= 20;
      holdReasons.push(
        `Pillar 3 (Monetary Parity): Value ${proposal.proposedValue} outside autonomous range [${handler.min}, ${handler.max}].`
      );
    }
  }

  if (
    !param ||
    !handler ||
    typeof proposal.proposedValue !== "number" ||
    !Number.isFinite(proposal.proposedValue)
  ) {
    score -= 20;
    holdReasons.push(
      !param
        ? "Pillar 5 (Continuity): Qualitative policy text requires Founder Hold & Modify review."
        : `Pillar 5 (Continuity): Parameter '${param}' requires Founder signature prior to execution.`
    );
  }

  return { score: Math.max(0, score), handler, holdReasons };
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  try {
    const { id: rawId } = await context.params;
    const id = String(rawId || "").trim();
    if (!id) {
      return NextResponse.json(
        { success: false, error: "MISSING_PROPOSAL_ID" },
        { status: 400 }
      );
    }

    const networkMode = normalizeGovernanceNetworkMode(
      resolveMeshNetwork({ req })
    );
    const windows = getGovernanceWindowDurations(networkMode);

    const body = await req.json().catch(() => ({}));
    const forceCloseForTest =
      (networkMode === "TESTNET" || process.env.NODE_ENV !== "production") &&
      Boolean(body?.forceCloseForTest);

    const proposal = await prisma.internalProposal.findUnique({
      where: { id },
      include: { votes: true },
    });

    if (!proposal) {
      return NextResponse.json(
        { success: false, error: "PROPOSAL_NOT_FOUND" },
        { status: 404 }
      );
    }

    if (
      proposal.status !== "ACTIVE" &&
      proposal.status !== "GLOBAL_ACTIVE" &&
      proposal.status !== "PASSED"
    ) {
      return NextResponse.json(
        {
          success: false,
          error: `INVALID_STATE: Proposal is '${proposal.status}', expected ACTIVE, GLOBAL_ACTIVE, or PASSED.`,
        },
        { status: 409 }
      );
    }

    const now = new Date();
    const isExpired = Boolean(proposal.expiresAt && now >= proposal.expiresAt);

    // 1. Evaluate Canonical Two-Stage Chamber Consensus (Quorum + >=80% Weighted Approval)
    const voterUids = Array.from(
      new Set(
        proposal.votes
          .map((v) => v.voterUid || v.voterId)
          .filter((uid): uid is string => Boolean(uid))
      )
    );
    const voters = await prisma.pioneerNode.findMany({
      where: { uid: { in: voterUids } },
    });
    const voterMap = new Map<string, PioneerNode>(
      voters.map((n): [string, PioneerNode] => [n.uid, n])
    );

    const primaryChamber = normalizeGovernanceChamber(
      proposal.originTier || proposal.assignedChamber
    ) as GovernanceChamber;

    const targetChambers: GovernanceChamber[] =
      proposal.scope === "CHAMBER_LOCAL"
        ? [primaryChamber]
        : ["FOUNDER", "GENESIS", "MERCHANT", "SERVICE_PROVIDER", "CITIZEN"];

    const chamberResults = await Promise.all(
      targetChambers.map(async (chamber) => {
        const isOrigin = chamber === primaryChamber;
        const activePoolCount = await prisma.pioneerNode.count({
          where: {
            assignedChamber: chamber,
            status: "ACTIVE",
            isFrozen: false,
          },
        });

        const stageVotes = proposal.votes.filter((vote) => {
          const uid = vote.voterUid || vote.voterId;
          const node = uid ? voterMap.get(uid) : undefined;
          const voteChamber = normalizeGovernanceChamber(
            vote.voterTier || node?.assignedChamber
          );
          if (voteChamber !== chamber) return false;
          return vote.voteStage === (isOrigin ? "PRIMARY_TIER" : "GLOBAL_OTHER_TIERS");
        });

        const votesFor = stageVotes.filter((v) => v.decision === "YES").length;
        const votesAgainst = stageVotes.filter((v) => v.decision === "NO").length;
        const decisiveVotes = votesFor + votesAgainst;

        const evaluation = evaluateChamberQuorumAndApproval({
          chamber,
          votesCast: decisiveVotes,
          votesFor,
          activePoolCount,
        });

        let yesWeight = 0;
        let totalWeight = 0;
        for (const vote of stageVotes) {
          if (vote.decision === "ABSTAIN") continue;
          const uid = vote.voterUid || vote.voterId;
          const node = uid ? voterMap.get(uid) : undefined;
          const weight = node
            ? computeEquitableVoteWeight({
                tier: String(node.tier),
                status: String(node.status),
                isFrozen: node.isFrozen,
                trustScore: node.trustScore,
                uptimeShield: node.uptimeShield,
              })
            : typeof vote.weight === "number" && Number.isFinite(vote.weight)
            ? vote.weight
            : 0;
          if (weight <= 0) continue;
          totalWeight += weight;
          if (vote.decision === "YES") yesWeight += weight;
        }

        const weightedApprovalMet = totalWeight > 0 && yesWeight / totalWeight >= 0.8;
        const passed = isOrigin
          ? Boolean(proposal.primaryPassedAt) ||
            (evaluation.passed && weightedApprovalMet)
          : evaluation.passed && weightedApprovalMet;

        return { chamber, passed };
      })
    );

    const passedChambers = chamberResults
      .filter((c) => c.passed)
      .map((c) => c.chamber);
    const passingChambers = passedChambers.length;
    const requiredPasses = proposal.scope === "CHAMBER_LOCAL" ? 1 : 4;
    const ballotPassed =
      proposal.status === "PASSED" || passingChambers >= requiredPasses;

    if (!ballotPassed) {
      // Do not prematurely reject an open Stage 1 / Stage 2 ballot; guard execution with 409 until consensus or expiry.
      if (!isExpired && !forceCloseForTest) {
        const globalWeightPct =
          proposal.scope === "CHAMBER_LOCAL"
            ? passingChambers >= 1
              ? 100
              : 0
            : passingChambers * 20;

        return NextResponse.json(
          {
            success: false,
            code:
              proposal.status === "ACTIVE"
                ? "AWAITING_STAGE_1_CONSENSUS"
                : "AWAITING_STAGE_2_CONSENSUS",
            status: proposal.status,
            error:
              proposal.status === "ACTIVE"
                ? `CONSENSUS_NOT_MET: Waiting on Stage 1 (${primaryChamber} primary quorum & >=80% approval). Passed ${passingChambers}/${requiredPasses} required chambers.`
                : `CONSENSUS_NOT_MET: Waiting on Stage 2 cross-chamber ratification (PASSED) before execution. Passed ${passingChambers}/${requiredPasses} required chambers (${globalWeightPct}% / 80% threshold).`,
            consensus: {
              passedChambers,
              passedChamberCount: passingChambers,
              requiredChambers: requiredPasses,
              globalWeightPct,
              globalRatified: false,
              primaryApprovalPct: proposal.primaryApprovalPct,
              primaryQuorumMet: proposal.primaryQuorumMet,
            },
            expiresAt: proposal.expiresAt,
          },
          { status: 409 }
        );
      }

      const rejected = await prisma.internalProposal.update({
        where: { id },
        data: {
          status: "REJECTED",
          holdReason: `BALLOT_DEFEATED: Passed ${passingChambers}/${requiredPasses} required chambers.`,
        },
      });
      if (proposal.authorUid) {
        await prisma.pioneerNode.update({
          where: { uid: proposal.authorUid },
          data: { lastProposalOutcome: "DEFEATED" },
        });
        await recordGovernanceCycleMilestone(proposal.authorUid, "GOV_CYCLE_REJECT");
      }
      return NextResponse.json(
        { success: false, finalStatus: "REJECTED", networkMode, proposal: rejected },
        { status: 200 }
      );
    }

    // 2. Score 100% Alignment with Founder Executive Mandate & Vision
    const vision = scoreFounderVision(proposal);

    if (
      vision.score < 100 ||
      !vision.handler ||
      typeof proposal.proposedValue !== "number" ||
      !Number.isFinite(proposal.proposedValue)
    ) {
      const holdExpiresAt = new Date(now.getTime() + windows.founderHoldWindowMs);
      const held = await prisma.internalProposal.update({
        where: { id },
        data: {
          status: "HOLD_AND_MODIFY",
          visionAlignmentPct: vision.score,
          holdReason: vision.holdReasons.join(" | "),
          holdExpiresAt,
        },
      });

      return NextResponse.json(
        {
          success: true,
          finalStatus: "HOLD_AND_MODIFY",
          networkMode,
          visionAlignmentPct: vision.score,
          holdExpiresAt,
          holdReasons: vision.holdReasons,
          proposal: held,
        },
        { status: 202 }
      );
    }

    // 3. 100% Vision Aligned -> Autonomous Implementation via Atomic $transaction
    const executionSealHash = crypto
      .createHash("sha256")
      .update(
        JSON.stringify({
          proposalId: id,
          configKey: vision.handler.configKey,
          value: proposal.proposedValue,
          executedAt: now.toISOString(),
        })
      )
      .digest("hex");

    const ops: Prisma.PrismaPromise<unknown>[] = [
      prisma.protocolConfig.upsert({
        where: { key: vision.handler.configKey },
        update: {
          value: proposal.proposedValue,
          lastProposalId: id,
          sealHash: executionSealHash,
        },
        create: {
          key: vision.handler.configKey,
          value: proposal.proposedValue,
          lastProposalId: id,
          sealHash: executionSealHash,
        },
      }),
      prisma.internalProposal.update({
        where: { id },
        data: {
          status: "EXECUTED",
          visionAlignmentPct: 100,
          executionSealHash,
          executedAt: now,
          holdReason: null,
        },
      }),
    ];

    if (proposal.authorUid) {
      ops.push(
        prisma.pioneerNode.update({
          where: { uid: proposal.authorUid },
          data: {
            lastProposalOutcome: "RATIFIED",
            consecutiveConstitutionalStrikes: 0,
          },
        })
      );
    }

    const [configRecord, executedProposal] = await prisma.$transaction(ops);

    await recordGovernanceCycleMilestone(proposal.authorUid, "GOV_CYCLE_APPROVE");

    const sorobanExecution = prepareSorobanDaoExecution({
      proposalId: id,
      targetParameter: proposal.targetParameter || vision.handler.configKey,
      configKey: vision.handler.configKey,
      proposedValue: proposal.proposedValue,
      executionSealHash,
      executedAtIso: now.toISOString(),
      network: networkMode === "MAINNET" ? "mainnet" : "testnet",
    });

    return NextResponse.json(
      {
        success: true,
        finalStatus: "EXECUTED",
        networkMode,
        visionAlignmentPct: 100,
        executionSealHash,
        sorobanExecution,
        protocolConfig: configRecord,
        proposal: executedProposal,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error("[MESH-FRACTURE] Autonomous Execution Fault:", error);
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "SERVER-LOGIC-FAULT") },
      { status: 500 }
    );
  }
}