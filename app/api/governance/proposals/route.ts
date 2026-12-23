// Location: app/api/governance/proposals/route.ts
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { NextRequest, NextResponse } from "next/server";
import type {
  GovernanceChamber,
  ProposalScope,
  ProposalStatus,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveMeshNetwork } from "@/lib/pi/paymentEnv";
import {
  adjudicateProposalTriState,
  drawRandomElderPanel,
  evaluateProposalCooldown,
  getGovernanceWindowDurations,
  normalizeGovernanceNetworkMode,
} from "@/lib/governance/meshAdjudicator";
import { recordGovernanceCycleMilestone } from "@/lib/governance/governanceCycleTask";

export const dynamic = "force-dynamic";

const VALID_STATUSES = new Set<ProposalStatus>([
  "PENDING",
  "ELDER_REVIEW",
  "ACTIVE",
  "TIER_PASSED",
  "GLOBAL_ACTIVE",
  "PASSED",
  "HOLD_AND_MODIFY",
  "EXECUTED",
  "REJECTED",
  "EXPIRED",
]);

const VALID_CHAMBERS = new Set<GovernanceChamber>([
  "FOUNDER",
  "GENESIS",
  "MERCHANT",
  "SERVICE_PROVIDER",
  "CITIZEN",
]);

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const statusParam = searchParams.get("status")?.toUpperCase() as
      | ProposalStatus
      | undefined;
    const chamberParam = searchParams.get("chamber")?.toUpperCase() as
      | GovernanceChamber
      | undefined;
    const originTierParam = searchParams.get("originTier")?.toUpperCase() as
      | GovernanceChamber
      | undefined;

    const where: {
      status?: ProposalStatus;
      assignedChamber?: GovernanceChamber;
      originTier?: GovernanceChamber;
    } = {};

    if (statusParam && VALID_STATUSES.has(statusParam)) {
      where.status = statusParam;
    }
    if (chamberParam && VALID_CHAMBERS.has(chamberParam)) {
      where.assignedChamber = chamberParam;
    }
    if (originTierParam && VALID_CHAMBERS.has(originTierParam)) {
      where.originTier = originTierParam;
    }

    const proposals = await prisma.internalProposal.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        votes: true,
      },
    });

    return NextResponse.json(
      { success: true, count: proposals.length, proposals },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error("[MESH-FRACTURE] GET Master Proposals Failed:", error);
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "SERVER-LOGIC-FAULT") },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  try {
    const body = await req.json();
    const {
      title,
      description,
      authorUid,
      proposerUid,
      scope,
      targetParameter,
      proposedValue,
      expiresAt,
      isEmergencyFreezeAction,
    } = body;

    const resolvedAuthorUid = String(proposerUid || authorUid || "").trim();

    if (!String(title || "").trim() || !String(description || "").trim() || !resolvedAuthorUid) {
      return NextResponse.json(
        {
          success: false,
          error:
            "MALFORMED_PAYLOAD: Missing title, description, or author/proposer UID.",
        },
        { status: 400 }
      );
    }

    let numericValue: number | null = null;
    if (
      proposedValue !== undefined &&
      proposedValue !== null &&
      String(proposedValue).trim() !== ""
    ) {
      const parsedValue = Number(proposedValue);
      if (!Number.isFinite(parsedValue)) {
        return NextResponse.json(
          {
            success: false,
            error:
              "INVALID_PROPOSED_VALUE: proposedValue must be a valid finite number.",
          },
          { status: 400 }
        );
      }
      numericValue = parsedValue;
    }

    // 1. Verify Proposer Identity in Prisma Ledger
    const proposer = await prisma.pioneerNode.findUnique({
      where: { uid: resolvedAuthorUid },
    });

    if (!proposer) {
      return NextResponse.json(
        {
          success: false,
          error: "UNAUTHORIZED: Ghost Node detected. Proposer not found in ledger.",
        },
        { status: 403 }
      );
    }

    const originTier: GovernanceChamber = proposer.assignedChamber;

    const normalizedScope: ProposalScope =
      scope === "CROSS_CHAMBER_CONSTITUTIONAL"
        ? "CROSS_CHAMBER_CONSTITUTIONAL"
        : "CHAMBER_LOCAL";

    const normalizedParam = targetParameter
      ? String(targetParameter).trim().toUpperCase()
      : null;

    const now = new Date();
    const networkMode = normalizeGovernanceNetworkMode(
      resolveMeshNetwork({ req })
    );
    const windows = getGovernanceWindowDurations(networkMode);

    // 2. Fetch Chamber Concurrency & Same-Parameter Lockout in Parallel
    const [activeBallotsInChamber, lastSameParamProposal] = await Promise.all([
      prisma.internalProposal.count({
        where: {
          assignedChamber: originTier,
          status: {
            in: [
              "ACTIVE",
              "TIER_PASSED",
              "GLOBAL_ACTIVE",
              "ELDER_REVIEW",
              "HOLD_AND_MODIFY",
            ],
          },
        },
      }),
      normalizedParam
        ? prisma.internalProposal.findFirst({
            where: {
              targetParameter: normalizedParam,
              status: { in: ["PASSED", "EXECUTED", "REJECTED", "EXPIRED"] },
            },
            orderBy: { updatedAt: "desc" },
            select: { updatedAt: true },
          })
        : Promise.resolve(null),
    ]);

    const proposerContext = {
      uid: proposer.uid,
      tier: proposer.tier,
      assignedChamber: originTier,
      status: proposer.status,
      isFrozen: proposer.isFrozen,
      trustScore: proposer.trustScore,
      uptimeShield: proposer.uptimeShield,
      lastProposalSubmittedAt: proposer.lastProposalSubmittedAt,
      lastProposalOutcome: proposer.lastProposalOutcome,
      consecutiveConstitutionalStrikes: proposer.consecutiveConstitutionalStrikes,
    };

    // 3. Gate 1: Dual-Layer Cooldown Check (network-aware: Mainnet days vs Testnet Academy minutes)
    const cooldown = evaluateProposalCooldown(
      proposerContext,
      {
        activeBallotsInChamber,
        lastSameParameterClosedAt: lastSameParamProposal?.updatedAt ?? null,
      },
      Boolean(isEmergencyFreezeAction),
      now,
      networkMode
    );

    if (!cooldown.allowed) {
      if (
        cooldown.code === "PIONEER_COOLDOWN_ACTIVE" ||
        cooldown.code === "PARAMETER_COOLDOWN_ACTIVE"
      ) {
        await recordGovernanceCycleMilestone(
          resolvedAuthorUid,
          "GOV_CYCLE_COOLDOWN"
        );
      }
      return NextResponse.json(
        {
          success: false,
          code: cooldown.code,
          networkMode,
          error: cooldown.reason,
          retryAfterSeconds: cooldown.retryAfterSeconds,
          nextEligibleAt: cooldown.nextEligibleAt ?? null,
        },
        {
          status: 429,
          headers: { "Retry-After": String(cooldown.retryAfterSeconds) },
        }
      );
    }

    // 4. Gate 2: Tri-State MESH Constitutional Adjudication
    const verdict = adjudicateProposalTriState(proposerContext, {
      title: String(title).trim(),
      description: String(description).trim(),
      authorUid: resolvedAuthorUid,
      scope: normalizedScope,
      targetParameter: normalizedParam,
      proposedValue: numericValue,
      isEmergencyFreezeAction: Boolean(isEmergencyFreezeAction),
    });

    // 5. If Borderline Escalated, Draw 5 Impartial Genesis Elders via VRF
    let elderPanelUids: string[] = [];
    let elderReviewExpiresAt: Date | null = null;

    if (verdict.outcome === "BORDERLINE_ESCALATED") {
      const eligibleElders = await prisma.pioneerNode.findMany({
        where: {
          uid: { not: resolvedAuthorUid },
          status: "ACTIVE",
          isFrozen: false,
          OR: [{ isElderEligible: true }, { assignedChamber: "GENESIS" }],
        },
        select: { uid: true },
      });

      elderPanelUids = drawRandomElderPanel(
        eligibleElders.map((e) => e.uid),
        5
      );
      elderReviewExpiresAt = new Date(
        now.getTime() + windows.elderReviewWindowMs
      );
    }

    const holdReason =
      verdict.outcome === "HARD_BLOCKED"
        ? verdict.violations
            .map((v) => `[${v.code}] ${v.article}: ${v.explanation}`)
            .join(" | ")
        : verdict.outcome === "BORDERLINE_ESCALATED"
        ? verdict.borderlineFlags
            .map((f) => `[${f.heuristic}] ${f.reason}`)
            .join(" | ")
        : null;

    // 6. Atomic Ledger Commit: Persist Proposal + Update Pioneer Cooldown / Strikes
    const [newProposal] = await prisma.$transaction([
      prisma.internalProposal.create({
        data: {
          title: String(title).trim(),
          description: String(description).trim(),
          authorUid: resolvedAuthorUid,
          originTier,
          assignedChamber: verdict.resolvedChamber,
          scope: verdict.resolvedScope,
          status: verdict.nextStatus,
          votingStage: verdict.votingStage,
          targetParameter: normalizedParam,
          proposedValue: numericValue,
          primaryVotesFor: 0,
          primaryVotesAgainst: 0,
          primaryQuorumMet: false,
          globalVotesFor: 0,
          globalVotesAgainst: 0,
          votesFor: 0,
          votesAgainst: 0,
          adjudicatorSealHash: verdict.adjudicatorSealHash ?? null,
          elderPanelUids,
          elderReviewExpiresAt,
          holdReason,
          expiresAt:
            verdict.outcome === "APPROVED"
              ? expiresAt
                ? new Date(expiresAt)
                : new Date(now.getTime() + windows.ballotWindowMs)
              : null,
        },
      }),
      prisma.pioneerNode.update({
        where: { uid: resolvedAuthorUid },
        data: {
          lastProposalSubmittedAt: now,
          ...(verdict.outcome === "HARD_BLOCKED"
            ? {
                lastProposalOutcome: "HARD_BLOCKED",
                consecutiveConstitutionalStrikes: { increment: 1 },
              }
            : {
                consecutiveConstitutionalStrikes: 0,
              }),
        },
      }),
    ]);

    await Promise.all([
      recordGovernanceCycleMilestone(resolvedAuthorUid, "GOV_CYCLE_PROPOSE"),
      ...(verdict.outcome === "HARD_BLOCKED"
        ? [recordGovernanceCycleMilestone(resolvedAuthorUid, "GOV_CYCLE_REJECT")]
        : []),
    ]);

    const httpStatus =
      verdict.outcome === "HARD_BLOCKED"
        ? 422
        : verdict.outcome === "BORDERLINE_ESCALATED"
        ? 202
        : 201;

    return NextResponse.json(
      {
        success: verdict.outcome !== "HARD_BLOCKED",
        networkMode,
        adjudication: {
          outcome: verdict.outcome,
          nextStatus: verdict.nextStatus,
          votingStage: verdict.votingStage,
          originTier,
          resolvedChamber: verdict.resolvedChamber,
          resolvedScope: verdict.resolvedScope,
          requiredChambers: verdict.requiredChambers,
          violations: verdict.violations,
          borderlineFlags: verdict.borderlineFlags,
          elderPanelUids,
          elderReviewExpiresAt,
          adjudicatorSealHash: verdict.adjudicatorSealHash ?? null,
        },
        proposal: newProposal,
      },
      { status: httpStatus }
    );
  } catch (error: unknown) {
    console.error("[MESH-FRACTURE] POST Proposal Logic Fault:", error);
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "SERVER-LOGIC-FAULT") },
      { status: 500 }
    );
  }
}