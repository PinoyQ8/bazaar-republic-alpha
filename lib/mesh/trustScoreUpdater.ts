// Location: lib/mesh/trustScoreUpdater.ts
import { prisma } from "@/lib/prisma";
import { computeBoostedTrustScore } from "@/lib/mesh/trustBooster";

export const TRUST_SCORE_QUARANTINE_THRESHOLD = 40.0;

export const ESCROW_TRUST_DELTAS = {
  RELEASE_REWARD: 1.0,
  DISPUTE_WINNER_RECOVERY: 2.0,
  DISPUTE_LOSER_PENALTY: -12.0,
} as const;

export interface TrustScoreUpdateInput {
  identifier: string | null | undefined;
  baseDelta: number;
  event: "ESCROW_RELEASED" | "DISPUTE_WON" | "DISPUTE_LOST";
  refId: string;
  /** Academy/Testnet-only guard: refuses mutations when explicitly set to "mainnet". */
  network?: "testnet" | "mainnet";
}

export interface TrustScoreUpdateResult {
  updated: boolean;
  uid?: string;
  previousTrustScore?: number;
  newTrustScore?: number;
  effectiveDelta?: number;
  quarantineThresholdBreached?: boolean;
}

/**
 * Canonical, fail-safe TrustScore mutation helper backed by `computeBoostedTrustScore`.
 * Never throws into settlement flows; records an AuditLog entry when TrustScore changes
 * or drops below the 40.0 maintenance/quarantine floor.
 */
export async function applyEscrowTrustScoreDelta(
  input: TrustScoreUpdateInput
): Promise<TrustScoreUpdateResult> {
  // Academy (Testnet) only — never mutate Mainnet TrustScore from escrow settlement paths.
  if (input.network !== "testnet") {
    return { updated: false };
  }

  const cleanId = String(input.identifier || "").trim();
  if (!cleanId || !Number.isFinite(input.baseDelta) || input.baseDelta === 0) {
    return { updated: false };
  }

  try {
    const node = await prisma.pioneerNode.findFirst({
      where: {
        OR: [{ uid: cleanId }, { username: cleanId }],
      },
      select: {
        id: true,
        uid: true,
        tier: true,
        trustScore: true,
        quarantineStatus: true,
      },
    });

    if (!node) {
      return { updated: false };
    }

    const previousTrustScore =
      typeof node.trustScore === "number" && Number.isFinite(node.trustScore)
        ? node.trustScore
        : 100.0;

    const computed = computeBoostedTrustScore({
      currentTrustScore: previousTrustScore,
      baseDelta: input.baseDelta,
      tier: node.tier,
      floor: 0,
      ceiling: 100,
    });

    const quarantineThresholdBreached =
      input.baseDelta < 0 &&
      computed.newTrustScore < TRUST_SCORE_QUARANTINE_THRESHOLD;

    if (computed.newTrustScore !== previousTrustScore) {
      await prisma.pioneerNode.update({
        where: { id: node.id },
        data: {
          trustScore: computed.newTrustScore,
        },
      });
    }

    await (prisma as any).auditLog
      ?.create({
        data: {
          action: quarantineThresholdBreached
            ? "TRUST_SCORE_QUARANTINE_THRESHOLD_BREACHED"
            : "TRUST_SCORE_UPDATED",
          nodeId: node.uid,
          payload: JSON.stringify({
            event: input.event,
            refId: input.refId,
            tier: node.tier,
            baseDelta: input.baseDelta,
            effectiveDelta: computed.effectiveDelta,
            previousTrustScore,
            newTrustScore: computed.newTrustScore,
            quarantineThresholdBreached,
            quarantineStatus: node.quarantineStatus ?? "NONE",
            recordedAt: new Date().toISOString(),
          }),
        },
      })
      .catch(() => null);

    return {
      updated: computed.newTrustScore !== previousTrustScore,
      uid: node.uid,
      previousTrustScore,
      newTrustScore: computed.newTrustScore,
      effectiveDelta: computed.effectiveDelta,
      quarantineThresholdBreached,
    };
  } catch (err: unknown) {
    console.warn(
      "[TRUST_SCORE_UPDATE_WARN]",
      err instanceof Error ? err.message : String(err)
    );
    return { updated: false };
  }
}
