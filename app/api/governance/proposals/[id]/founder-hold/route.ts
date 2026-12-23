// Location: app/api/governance/proposals/[id]/founder-hold/route.ts
import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { prisma } from "@/lib/prisma";
import { resolveMeshNetwork } from "@/lib/pi/paymentEnv";
import {
  getGovernanceWindowDurations,
  normalizeGovernanceNetworkMode,
} from "@/lib/governance/meshAdjudicator";
import { recordGovernanceCycleMilestone } from "@/lib/governance/governanceCycleTask";

export const dynamic = "force-dynamic";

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
    const { id: rawId } = await context.params;
    const id = String(rawId || "").trim();
    if (!id) {
      return NextResponse.json(
        { success: false, error: "MISSING_PROPOSAL_ID" },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const {
      chamber1Mode = "FOUNDER_ACTIVE",
      signers = [],
      action,
      publicRationale,
      modifiedTitle,
      modifiedDescription,
      modifiedValue,
    } = body as {
      chamber1Mode?: "FOUNDER_ACTIVE" | "DESCENDANTS_ACTIVE";
      signers?: Array<{
        uid: string;
        role: "BAZAAR_FOUNDER" | "FOUNDER_DESCENDANT";
        weightPct: number;
      }>;
      action?: "APPROVE_OVERRIDE" | "MODIFY_AND_RESUBMIT" | "SOFT_VETO";
      publicRationale?: string;
      modifiedTitle?: string;
      modifiedDescription?: string;
      modifiedValue?: number;
    };

    const rationale = typeof publicRationale === "string" ? publicRationale.trim() : "";
    if (!action || rationale.length < 15) {
      return NextResponse.json(
        {
          success: false,
          error:
            "RATIONALE_REQUIRED: Action and public rationale (>= 15 chars) are mandatory.",
        },
        { status: 400 }
      );
    }

    if (
      action !== "APPROVE_OVERRIDE" &&
      action !== "MODIFY_AND_RESUBMIT" &&
      action !== "SOFT_VETO"
    ) {
      return NextResponse.json(
        { success: false, error: "INVALID_FOUNDER_HOLD_ACTION" },
        { status: 400 }
      );
    }

    const founderUidEnv = String(process.env.FOUNDER_PI_UID || "").trim();
    const signerUids = Array.from(
      new Set(
        signers
          .map((s) => String(s?.uid || "").trim())
          .filter((u) => u.length > 0)
      )
    );

    if (signerUids.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "CHAMBER_1_UNAUTHORIZED: At least one verified signer UID is required.",
        },
        { status: 403 }
      );
    }

    const signerNodes = await prisma.pioneerNode.findMany({
      where: { uid: { in: signerUids } },
      select: {
        uid: true,
        tier: true,
        assignedChamber: true,
        status: true,
        isFrozen: true,
        isUnderRemoteRescue: true,
        quarantineStatus: true,
      },
    });
    type SignerNodeRow = (typeof signerNodes)[number];
    const signerNodeMap = new Map<string, SignerNodeRow>(
      signerNodes.map((n): [string, SignerNodeRow] => [n.uid, n])
    );

    const isNodeBlocked = (node: SignerNodeRow | undefined): boolean => {
      if (!node) return true;
      const st = String(node.status || "").toUpperCase();
      const q = String(node.quarantineStatus || "").toUpperCase();
      return (
        Boolean(node.isFrozen) ||
        Boolean(node.isUnderRemoteRescue) ||
        ["FROZEN", "SUSPENDED", "REVOKED", "QUARANTINED"].includes(st) ||
        ["FROZEN", "SUSPENDED", "REVOKED", "QUARANTINED"].includes(q)
      );
    };

    const verifiedSignerUids: string[] = [];

    if (chamber1Mode === "FOUNDER_ACTIVE") {
      for (const uid of signerUids) {
        const node = signerNodeMap.get(uid);
        const matchesEnv = Boolean(founderUidEnv && uid === founderUidEnv);
        if (node && isNodeBlocked(node)) {
          return NextResponse.json(
            {
              success: false,
              error: `CHAMBER_1_SANCTIONED: Signer '${uid}' is frozen or quarantined.`,
            },
            { status: 403 }
          );
        }
        const isDbFounder = Boolean(
          node &&
            (String(node.tier || "").toUpperCase() === "BAZAAR_FOUNDER" ||
              String(node.assignedChamber || "").toUpperCase() === "FOUNDER")
        );
        if (isDbFounder || matchesEnv) {
          verifiedSignerUids.push(uid);
        }
      }

      if (verifiedSignerUids.length === 0) {
        return NextResponse.json(
          {
            success: false,
            error:
              "CHAMBER_1_UNAUTHORIZED: Active verified BAZAAR_FOUNDER signature required in bzr-db.",
          },
          { status: 403 }
        );
      }
    } else if (chamber1Mode === "DESCENDANTS_ACTIVE") {
      const successionLogs = await prisma.auditLog.findMany({
        where: {
          action: { in: ["FOUNDER_SUCCESSION_UPDATE", "HEIR_DECLARATION", "DESCENDANT_REGISTERED"] },
        },
        orderBy: { createdAt: "desc" },
        take: 25,
      });
      const authorizedHeirUids = new Set<string>();
      for (const entry of successionLogs) {
        try {
          const parsed = JSON.parse(entry.payload || "{}");
          if (typeof parsed?.heirUid === "string" && parsed.heirUid.trim()) {
            authorizedHeirUids.add(parsed.heirUid.trim());
          }
          if (Array.isArray(parsed?.descendants)) {
            for (const d of parsed.descendants) {
              const dUid = String(d?.uid || d || "").trim();
              if (dUid) authorizedHeirUids.add(dUid);
            }
          }
        } catch {
          // Ignore non-JSON audit entries
        }
      }

      const uniqueDescendants = new Map<string, number>();
      for (const s of signers) {
        const uid = String(s?.uid || "").trim();
        const node = signerNodeMap.get(uid);
        if (!uid || !node || isNodeBlocked(node)) continue;
        const isEligibleDescendant =
          authorizedHeirUids.has(uid) ||
          String(node.assignedChamber || "").toUpperCase() === "FOUNDER" ||
          String(node.tier || "").toUpperCase() === "BAZAAR_FOUNDER";
        if (isEligibleDescendant) {
          uniqueDescendants.set(uid, Math.max(0, Math.min(100, Number(s.weightPct) || 0)));
          verifiedSignerUids.push(uid);
        }
      }
      const descendantWeight = Array.from(uniqueDescendants.values()).reduce(
        (sum, w) => sum + w,
        0
      );
      if (descendantWeight < 80) {
        return NextResponse.json(
          {
            success: false,
            error: `DESCENDANT_QUORUM_INSUFFICIENT: Verified descendant weight ${descendantWeight}% < 80% required.`,
          },
          { status: 403 }
        );
      }
    } else {
      return NextResponse.json(
        { success: false, error: "INVALID_CHAMBER_1_MODE" },
        { status: 400 }
      );
    }

    const proposal = await prisma.internalProposal.findUnique({ where: { id } });
    if (!proposal) {
      return NextResponse.json(
        { success: false, error: "PROPOSAL_NOT_FOUND" },
        { status: 404 }
      );
    }

    if (proposal.status !== "HOLD_AND_MODIFY") {
      return NextResponse.json(
        {
          success: false,
          error: `INVALID_STATE: Expected HOLD_AND_MODIFY, got '${proposal.status}'.`,
        },
        { status: 409 }
      );
    }

    const now = new Date();
    if (proposal.holdExpiresAt && now > proposal.holdExpiresAt) {
      const expired = await prisma.internalProposal.update({
        where: { id },
        data: {
          status: "EXPIRED",
          holdReason:
            "HOLD_WINDOW_ELAPSED: 72-hour Chamber 1 decision window expired without action.",
        },
      });
      return NextResponse.json(
        { success: false, error: "HOLD_WINDOW_EXPIRED", proposal: expired },
        { status: 422 }
      );
    }

    const sealHash = crypto
      .createHash("sha256")
      .update(
        JSON.stringify({
          proposalId: id,
          action,
          chamber1Mode,
          signers: verifiedSignerUids.sort(),
          rationale,
          timestamp: now.toISOString(),
        })
      )
      .digest("hex");

    if (action === "APPROVE_OVERRIDE") {
      const updated = await prisma.internalProposal.update({
        where: { id },
        data: {
          status: "EXECUTED",
          visionAlignmentPct: 100,
          holdReason: `FOUNDER_OVERRIDE_APPROVED: ${rationale}`,
          executionSealHash: sealHash,
          executedAt: now,
          holdExpiresAt: null,
        },
      });
      await recordGovernanceCycleMilestone(proposal.authorUid, "GOV_CYCLE_APPROVE");
      return NextResponse.json(
        { success: true, status: "EXECUTED", networkMode, sealHash, proposal: updated },
        { status: 200 }
      );
    }

    if (action === "MODIFY_AND_RESUBMIT") {
      const hasNumericMod =
        typeof modifiedValue === "number" && Number.isFinite(modifiedValue);
      const updated = await prisma.internalProposal.update({
        where: { id },
        data: {
          title: modifiedTitle?.trim() || proposal.title,
          description: modifiedDescription?.trim() || proposal.description,
          proposedValue: hasNumericMod ? modifiedValue : proposal.proposedValue,
          status: "ACTIVE",
          votingStage: "PRIMARY_TIER",
          primaryVotesFor: 0,
          primaryVotesAgainst: 0,
          primaryApprovalPct: null,
          primaryQuorumMet: false,
          primaryPassedAt: null,
          globalVotingUnlockedAt: null,
          globalVotesFor: 0,
          globalVotesAgainst: 0,
          votesFor: 0,
          votesAgainst: 0,
          holdReason: `COLLABORATIVE_MODIFICATION: ${rationale}`,
          expiresAt: new Date(now.getTime() + windows.reballotWindowMs),
          holdExpiresAt: null,
        },
      });
      return NextResponse.json(
        {
          success: true,
          status:
            networkMode === "TESTNET"
              ? "ACTIVE_REBALLOT_TESTNET"
              : "ACTIVE_REBALLOT_48H",
          networkMode,
          sealHash,
          proposal: updated,
        },
        { status: 200 }
      );
    }

    const softVetoOps: Prisma.PrismaPromise<unknown>[] = [
      prisma.internalProposal.update({
        where: { id },
        data: {
          status: "REJECTED",
          holdReason: `FOUNDER_SOFT_VETO: ${rationale}`,
          executionSealHash: sealHash,
          holdExpiresAt: null,
        },
      }),
      prisma.auditLog.create({
        data: {
          action: "FOUNDER_SOFT_VETO",
          nodeId: verifiedSignerUids[0] || "FOUNDER",
          payload: JSON.stringify({
            proposalId: id,
            authorUid: proposal.authorUid ?? null,
            chamber1Mode,
            networkMode,
            signers: verifiedSignerUids,
            rationale,
            sealHash,
          }),
        },
      }),
    ];

    if (proposal.authorUid) {
      softVetoOps.push(
        prisma.pioneerNode.update({
          where: { uid: proposal.authorUid },
          data: {
            lastProposalOutcome: "SOFT_VETOED",
          },
        })
      );
    }

    const [vetoed] = await prisma.$transaction(softVetoOps);

    await Promise.all([
      recordGovernanceCycleMilestone(proposal.authorUid, "GOV_CYCLE_SOFT_VETO"),
      ...verifiedSignerUids.map((signerUid) =>
        recordGovernanceCycleMilestone(signerUid, "GOV_CYCLE_SOFT_VETO")
      ),
    ]);

    return NextResponse.json(
      {
        success: true,
        status: "REJECTED_SOFT_VETO",
        networkMode,
        sealHash,
        proposal: vetoed,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error("[MESH-FRACTURE] Founder Hold Route Fault:", error);
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "SERVER-LOGIC-FAULT") },
      { status: 500 }
    );
  }
}