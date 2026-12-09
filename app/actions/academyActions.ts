"use server";

import { prisma } from "@/lib/prisma";
import { computeBoostedTrustScore } from "@/lib/mesh/trustBooster";
import { normalizeMbzrBalanceFields } from "@/lib/economics/pioneerBalance";
import { revalidatePath } from "next/cache";
import { normalizeTierLevel } from "@/app/lib/governance/tierRbac";
import {
  getModuleStorageAliases,
  getPhaseByModuleKey,
  normalizeAcademyModuleId,
  normalizeCompletedModuleList,
  resolveUpgradedTierForProgress,
} from "@/lib/governance/academyCurriculum";

export interface SignatureResponse {
  success: boolean;
  message: string;
  signatureHash?: string;
  yieldAwarded?: number;
  newTrustScore?: number;
  newTier?: string;
  moduleKey?: string;
  completedModules?: string[];
  timestamp: number;
}

function revalidateAcademyPaths() {
  revalidatePath("/academy");
  revalidatePath("/academy/module-01");
  revalidatePath("/academy/module-02");
  revalidatePath("/academy/module-03");
  revalidatePath("/academy/module-04");
  revalidatePath("/dashboard");
}

function isNodeSanctioned(node: any): boolean {
  return Boolean(
    node?.isFrozen ||
      node?.status === "FROZEN" ||
      node?.quarantineStatus === "QUARANTINED"
  );
}

// ----------------------------------------------------------------------
// 1. THE CLAIM LOOP: Module Completion, Yield & Boosted TS Injection
// ----------------------------------------------------------------------
export async function commitModuleSignature(
  pioneerId: string,
  moduleId: string
): Promise<SignatureResponse> {
  const serverTimestamp = Date.now();
  const MODULE_YIELD = 15.0;
  const TS_REWARD = 10;

  try {
    if (!pioneerId || !moduleId) {
      console.error("[MESH-SCAN] FATAL: Missing node or module ID.");
      return {
        success: false,
        message: "ADJUDICATOR: PAYLOAD FRACTURED.",
        timestamp: serverTimestamp,
      };
    }

    const canonicalModuleKey =
      normalizeAcademyModuleId(moduleId) ||
      moduleId.trim().toUpperCase().replace(/[\s-]+/g, "_");
    const moduleAliases = getModuleStorageAliases(canonicalModuleKey);

    const node = await prisma.pioneerNode.findFirst({
      where: {
        OR: [
          { uid: pioneerId },
          { username: pioneerId },
          { walletAddress: pioneerId },
        ],
      },
    });

    if (!node) {
      return {
        success: false,
        message: `PIONEER_NODE_NOT_FOUND: No node matching "${pioneerId}".`,
        timestamp: serverTimestamp,
      };
    }

    if (isNodeSanctioned(node)) {
      return {
        success: false,
        message: `GOVERNANCE_LOCK: Node ${node.uid} is frozen or quarantined.`,
        timestamp: serverTimestamp,
      };
    }

    const canonicalUid = node.uid;
    const db = prisma as any;

    const candidateIds = Array.from(
      new Set(
        [pioneerId, canonicalUid, node.username, node.walletAddress].filter(
          (v): v is string => typeof v === "string" && v.trim().length > 0
        )
      )
    );

    const existingLogs = await db.academyLog.findMany({
      where: {
        pioneerUid: { in: candidateIds },
        status: "COMPLETED",
      },
      select: {
        moduleKey: true,
        status: true,
      },
    });

    const existingRecord = (existingLogs || []).find(
      (row: any) =>
        moduleAliases.includes(String(row?.moduleKey || "")) ||
        normalizeAcademyModuleId(row?.moduleKey) === canonicalModuleKey
    );

    if (existingRecord) {
      const completedModules = normalizeCompletedModuleList(
        (existingLogs || []).map((row: any) => row?.moduleKey)
      );
      const tierEval = resolveUpgradedTierForProgress({
        currentTier: node.tier,
        completedModules,
        trustScore: Number(node.trustScore ?? 0),
        stakedPi: Number(node.stakedPi ?? 0),
        isGenesisCohort:
          String(node.tier || "").toUpperCase().includes("GENESIS") ||
          String(node.assignedChamber || "").toUpperCase() === "GENESIS",
      });

      let resolvedTier = String(node.tier || "CITIZEN");
      if (tierEval.upgraded && tierEval.nextTier) {
        const syncedNode = await prisma.pioneerNode.update({
          where: { id: node.id },
          data: {
            status: "ACTIVE",
            tier: tierEval.nextTier as any,
            lastActivityTimestamp: new Date(serverTimestamp),
          },
        });
        resolvedTier = String(syncedNode.tier || tierEval.nextTier);
        revalidateAcademyPaths();
      }

      return {
        success: false,
        message: "MODULE_ALREADY_SIGNED_AND_CLAIMED",
        moduleKey: canonicalModuleKey,
        newTier: resolvedTier,
        completedModules,
        timestamp: serverTimestamp,
      };
    }

    const phaseMeta = getPhaseByModuleKey(canonicalModuleKey);
    const priorCanonical = normalizeCompletedModuleList(
      (existingLogs || []).map((row: any) => row?.moduleKey)
    );
    if (
      phaseMeta?.previousModuleKey &&
      !priorCanonical.includes(phaseMeta.previousModuleKey)
    ) {
      return {
        success: false,
        message: `PREREQUISITE_REQUIRED: Complete ${phaseMeta.previousModuleKey} before ${canonicalModuleKey}.`,
        moduleKey: canonicalModuleKey,
        completedModules: priorCanonical,
        timestamp: serverTimestamp,
      };
    }

    const { newTrustScore } = computeBoostedTrustScore({
      currentTrustScore: node.trustScore ?? 0,
      baseDelta: TS_REWARD,
      tier: node.tier,
      storedMultiplier: (node as any).tsActivityMultiplier,
      floor: 0,
      ceiling: 100,
    });

    const completedModules = normalizeCompletedModuleList([
      ...(existingLogs || []).map((row: any) => row?.moduleKey),
      canonicalModuleKey,
    ]);

    const tierEval = resolveUpgradedTierForProgress({
      currentTier: node.tier,
      completedModules,
      trustScore: newTrustScore,
      stakedPi: Number(node.stakedPi ?? 0),
      isGenesisCohort:
        String(node.tier || "").toUpperCase().includes("GENESIS") ||
        String(node.assignedChamber || "").toUpperCase() === "GENESIS",
    });

    const signatureHash = `MESH-SECURE-SIG-${canonicalUid
      .substring(0, 4)
      .toUpperCase()}-${serverTimestamp}`;

    const nextMbzr = normalizeMbzrBalanceFields(
      Number(node.mbzrBalance ?? 0) + MODULE_YIELD
    );

    const [, updatedNode] = await prisma.$transaction([
      db.academyLog.upsert({
        where: {
          pioneerUid_moduleKey: {
            pioneerUid: canonicalUid,
            moduleKey: canonicalModuleKey,
          },
        },
        update: {
          status: "COMPLETED",
        },
        create: {
          pioneerUid: canonicalUid,
          moduleKey: canonicalModuleKey,
          status: "COMPLETED",
        },
      }),
      prisma.pioneerNode.update({
        where: { id: node.id },
        data: {
          status: "ACTIVE",
          trustScore: newTrustScore,
          mbzrBalance: nextMbzr.mbzrBalance,
          mbzrBalanceSubunits: nextMbzr.mbzrBalanceSubunits,
          mbzrBalanceFormatted: nextMbzr.mbzrBalanceFormatted,
          ...(tierEval.upgraded && tierEval.nextTier
            ? { tier: tierEval.nextTier as any }
            : {}),
          lastActivityTimestamp: new Date(serverTimestamp),
        },
      }),
    ]);

    console.log(
      `[MESH-ACADEMY] Module ${canonicalModuleKey} signed for ${
        node.username || canonicalUid
      } (${signatureHash}).`
    );

    revalidateAcademyPaths();

    return {
      success: true,
      message: "MODULE_SIGNATURE_COMMITTED_SUCCESSFULLY",
      signatureHash,
      yieldAwarded: MODULE_YIELD,
      newTrustScore: updatedNode.trustScore,
      newTier: String(updatedNode.tier || node.tier),
      moduleKey: canonicalModuleKey,
      completedModules,
      timestamp: serverTimestamp,
    };
  } catch (error: any) {
    console.error("[FATAL] Academy Signature Commit Fault:", error);
    return {
      success: false,
      message: error?.message || "INTERNAL_ADJUDICATOR_FAULT",
      timestamp: serverTimestamp,
    };
  }
}

// ----------------------------------------------------------------------
// 2. FETCH PIONEER ACADEMY STATUS
// ----------------------------------------------------------------------
export async function getPioneerAcademyStatus(identifier: string) {
  try {
    if (!identifier) {
      return { success: false, message: "Missing node identifier." };
    }

    const node = await prisma.pioneerNode.findFirst({
      where: {
        OR: [{ uid: identifier }, { username: identifier }],
      },
    });

    if (!node) {
      return { success: false, message: "Node not found." };
    }

    return {
      success: true,
      uid: node.uid,
      trustScore: node.trustScore,
      status: node.status,
      stakedAmount: node.stakedPi,
    };
  } catch (error: any) {
    console.error("[MESH-FRACTURE] Status Fetch Error:", error);
    return { success: false, message: error?.message || "Failed to fetch status." };
  }
}

// ----------------------------------------------------------------------
// 3. THE PAYMENT LOOP: Academy Tier Upgrade
// ----------------------------------------------------------------------
export async function unlockPremiumTier(pioneerId: string) {
  const TIER_COST = 50.0;

  try {
    if (!pioneerId) {
      return { success: false, message: "MISSING_PIONEER_ID" };
    }

    const node = await prisma.pioneerNode.findFirst({
      where: {
        OR: [{ uid: pioneerId }, { username: pioneerId }],
      },
    });

    if (!node) {
      return { success: false, message: "PIONEER_NODE_NOT_FOUND" };
    }

    if (isNodeSanctioned(node)) {
      return {
        success: false,
        message: `GOVERNANCE_LOCK: Node ${node.uid} is frozen or quarantined.`,
      };
    }

    if ((node.stakedPi ?? 0) < TIER_COST) {
      return { success: false, message: "INSUFFICIENT_STAKE_FOR_UPGRADE" };
    }

    const currentTierLevel = normalizeTierLevel(node.tier ?? 1);
    const shouldUpgradeTier = currentTierLevel < 3;

    const updated = await prisma.pioneerNode.updateMany({
      where: {
        id: node.id,
        stakedPi: { gte: TIER_COST },
      },
      data: {
        stakedPi: { decrement: TIER_COST },
        ...(shouldUpgradeTier ? { tier: "ACADEMY_CORE" as any } : {}),
        lastActivityTimestamp: new Date(),
      },
    });

    if (updated.count === 0) {
      return { success: false, message: "INSUFFICIENT_STAKE_FOR_UPGRADE" };
    }

    console.log(
      `[MESH-BRIDGE] Node ${node.uid} upgraded to ACADEMY_CORE. -${TIER_COST} Pi deducted.`
    );

    revalidateAcademyPaths();

    return {
      success: true,
      message: "UPGRADE_SUCCESS: Academy Core Curriculum Unlocked",
    };
  } catch (error: any) {
    console.error("[MESH-SCAN] Payment Fracture:", error?.message || error);
    return {
      success: false,
      message: `TRANSACTION_FAILED: ${error?.message || "Unknown error"}`,
    };
  }
}