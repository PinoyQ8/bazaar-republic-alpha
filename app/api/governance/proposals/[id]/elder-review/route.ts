// Location: app/api/governance/proposals/[id]/elder-review/route.ts
import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import type { Prisma, ProposalScope } from "@prisma/client";
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { prisma } from "@/lib/prisma";
import { resolveMeshNetwork } from "@/lib/pi/paymentEnv";
import {
  getGovernanceWindowDurations,
  normalizeGovernanceNetworkMode,
} from "@/lib/governance/meshAdjudicator";
import { recordGovernanceCycleMilestone } from "@/lib/governance/governanceCycleTask";

export const dynamic = "force-dynamic";

type ElderRuling = "CONSTITUTIONAL_CLEAR" | "CONSTITUTIONAL_VIOLATION";

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  try {
    const networkMode = normalizeGovernanceNetworkMode(
      resolveMeshNetwork({ req })
    );
    const windows = getGovernanceWindowDurations(networkMode);
    const { id } = await context.params;
    const proposalId = String(id || "").trim();
    const body = await req.json().catch(() => ({}));

    const elderUid = String(body?.elderUid || "").trim();
    const ruling = String(body?.ruling || "")
      .trim()
      .toUpperCase() as ElderRuling;
    const recommendedScope = body?.recommendedScope as
      | ProposalScope
      | undefined;
    const rationale =
      typeof body?.rationale === "string" ? body.rationale.trim() : "";

    if (!proposalId) {
      return NextResponse.json(
        { success: false, error: "MISSING_PROPOSAL_ID" },
        { status: 400 }
      );
    }

    if (!elderUid || !ruling) {
      return NextResponse.json(
        {
          success: false,
          error: "MALFORMED_PAYLOAD: elderUid and ruling are required.",
        },
        { status: 400 }
      );
    }

    if (
      ruling !== "CONSTITUTIONAL_CLEAR" &&
      ruling !== "CONSTITUTIONAL_VIOLATION"
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            "INVALID_RULING: Use CONSTITUTIONAL_CLEAR or CONSTITUTIONAL_VIOLATION.",
        },
        { status: 400 }
      );
    }

    const proposal = await prisma.internalProposal.findUnique({
      where: { id: proposalId },
    });

    if (!proposal) {
      return NextResponse.json(
        { success: false, error: "PROPOSAL_NOT_FOUND" },
        { status: 404 }
      );
    }

    if (proposal.status !== "ELDER_REVIEW") {
      return NextResponse.json(
        {
          success: false,
          error: `INVALID_STATE: Proposal is '${proposal.status}', expected 'ELDER_REVIEW'.`,
        },
        { status: 409 }
      );
    }

    const now = new Date();
    if (proposal.elderReviewExpiresAt && now > proposal.elderReviewExpiresAt) {
      await prisma.internalProposal.update({
        where: { id: proposalId },
        data: {
          status: "EXPIRED",
          holdReason:
            "ELDER_REVIEW_TIMEOUT: 24-hour clarification window elapsed.",
        },
      });
      return NextResponse.json(
        {
          success: false,
          error: "ELDER_REVIEW_EXPIRED: 24-hour panel window closed.",
        },
        { status: 422 }
      );
    }

    if (!proposal.elderPanelUids.includes(elderUid)) {
      return NextResponse.json(
        {
          success: false,
          error:
            "UNAUTHORIZED_ELDER: Node is not seated on this VRF clarification panel.",
        },
        { status: 403 }
      );
    }

    const elderNode = await prisma.pioneerNode.findUnique({
      where: { uid: elderUid },
      select: {
        uid: true,
        status: true,
        isFrozen: true,
        isUnderRemoteRescue: true,
        quarantineStatus: true,
      },
    });

    if (!elderNode) {
      return NextResponse.json(
        {
          success: false,
          error: "UNAUTHORIZED_ELDER: Elder node not found in bzr-db.",
        },
        { status: 403 }
      );
    }

    const elderStatus = String(elderNode.status || "").toUpperCase();
    const elderQuarantine = String(elderNode.quarantineStatus || "").toUpperCase();
    if (
      elderNode.isFrozen ||
      elderNode.isUnderRemoteRescue ||
      elderStatus !== "ACTIVE" ||
      ["FROZEN", "SUSPENDED", "REVOKED", "QUARANTINED"].includes(elderQuarantine)
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            "ELDER_SANCTIONED: Frozen, suspended, or quarantined nodes cannot cast clarification votes.",
        },
        { status: 403 }
      );
    }

    const priorVote = await prisma.auditLog.findFirst({
      where: {
        action: "ELDER_CLARIFICATION_VOTE",
        nodeId: elderUid,
        payload: { contains: `"proposalId":"${proposalId}"` },
      },
    });

    if (priorVote) {
      return NextResponse.json(
        {
          success: false,
          error:
            "DUPLICATE_ELDER_VOTE: Elder already cast a clarification ruling.",
        },
        { status: 409 }
      );
    }

    const nextFor =
      (proposal.elderVotesFor ?? 0) +
      (ruling === "CONSTITUTIONAL_CLEAR" ? 1 : 0);
    const nextAgainst =
      (proposal.elderVotesAgainst ?? 0) +
      (ruling === "CONSTITUTIONAL_VIOLATION" ? 1 : 0);

    const panelSize = Math.max(1, proposal.elderPanelUids.length);
    const quorumMajority = Math.floor(panelSize / 2) + 1;

    const cleared = nextFor >= quorumMajority;
    const violated = nextAgainst >= quorumMajority;

    const nextScope: ProposalScope =
      recommendedScope === "CROSS_CHAMBER_CONSTITUTIONAL"
        ? "CROSS_CHAMBER_CONSTITUTIONAL"
        : (proposal.scope as ProposalScope);

    const sealHash = cleared
      ? crypto
          .createHash("sha256")
          .update(
            JSON.stringify({
              id: proposalId,
              elderPanelUids: proposal.elderPanelUids,
              nextFor,
              nextScope,
            })
          )
          .digest("hex")
      : null;

    const ops: Prisma.PrismaPromise<unknown>[] = [
      prisma.auditLog.create({
        data: {
          action: "ELDER_CLARIFICATION_VOTE",
          nodeId: elderUid,
          payload: JSON.stringify({
            proposalId,
            ruling,
            rationale,
          }),
        },
      }),
      prisma.internalProposal.update({
        where: { id: proposalId },
        data: {
          elderVotesFor: nextFor,
          elderVotesAgainst: nextAgainst,
          ...(cleared
            ? {
                status: "ACTIVE",
                votingStage: "PRIMARY_TIER",
                scope: nextScope,
                adjudicatorSealHash: sealHash,
                holdReason: null,
                expiresAt: new Date(now.getTime() + windows.ballotWindowMs),
              }
            : violated
            ? {
                status: "REJECTED",
                holdReason: `ELDER_COUNCIL_REJECTED: ${
                  rationale || "Violates constitutional intent."
                }`,
              }
            : {}),
        },
      }),
    ];

    if ((cleared || violated) && proposal.authorUid) {
      ops.push(
        prisma.pioneerNode.update({
          where: { uid: proposal.authorUid },
          data: {
            lastProposalOutcome: cleared ? "ELDER_CLEARED" : "ELDER_REJECTED",
          },
        })
      );
    }

    const txResult = await prisma.$transaction(ops);
    const updatedProposal = txResult[1];

    if (violated) {
      await recordGovernanceCycleMilestone(proposal.authorUid, "GOV_CYCLE_REJECT");
    }

    return NextResponse.json(
      {
        success: true,
        networkMode,
        quorumMajority,
        quorumReached: cleared || violated,
        proposal: updatedProposal,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error("[MESH-FRACTURE] Elder Review Route Fault:", error);
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "SERVER-LOGIC-FAULT") },
      { status: 500 }
    );
  }
}