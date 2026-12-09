// Location: app/api/academy/genesis-upgrade/route.ts
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { normalizeTierLevel } from "@/app/lib/governance/tierRbac";
import {
  getModuleStorageAliases,
  normalizeAcademyModuleId,
  normalizeCompletedModuleList,
  resolveUpgradedTierForProgress,
  TOTAL_ACADEMY_PHASES,
} from "@/lib/governance/academyCurriculum";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const rawUid = typeof body?.uid === "string" ? body.uid.trim() : "";

    if (!rawUid) {
      return NextResponse.json(
        { success: false, error: "MESH_ERROR: Node Identity Missing." },
        { status: 400 }
      );
    }

    const targetModuleKey =
      normalizeAcademyModuleId(body?.moduleId ?? body?.moduleKey ?? body?.phase) ||
      "MODULE_01";

    const db = prisma as any;

    const existingNode = await db.pioneerNode.findFirst({
      where: {
        OR: [{ uid: rawUid }, { username: rawUid }, { walletAddress: rawUid }],
      },
    });

    if (
      existingNode &&
      (existingNode.isFrozen ||
        existingNode.status === "FROZEN" ||
        existingNode.quarantineStatus === "QUARANTINED")
    ) {
      return NextResponse.json(
        {
          success: false,
          error: `GOVERNANCE_LOCK: Node ${existingNode.uid} is frozen or quarantined.`,
        },
        { status: 403 }
      );
    }

    const canonicalUid = existingNode?.uid || rawUid;
    const candidateIds = Array.from(
      new Set(
        [
          rawUid,
          existingNode?.uid,
          existingNode?.username,
          existingNode?.walletAddress,
        ].filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      )
    );

    const existingLogs = await db.academyLog.findMany({
      where: {
        pioneerUid: { in: candidateIds },
      },
      select: {
        id: true,
        moduleKey: true,
        status: true,
      },
    });

    const aliases = new Set(getModuleStorageAliases(targetModuleKey));
    const alreadyLogged = (existingLogs || []).some(
      (row: any) =>
        String(row?.status || "COMPLETED").toUpperCase() === "COMPLETED" &&
        (aliases.has(String(row?.moduleKey || "")) ||
          normalizeAcademyModuleId(row?.moduleKey) === targetModuleKey)
    );

    if (!alreadyLogged) {
      await db.academyLog.upsert({
        where: {
          pioneerUid_moduleKey: {
            pioneerUid: canonicalUid,
            moduleKey: targetModuleKey,
          },
        },
        update: {
          status: "COMPLETED",
        },
        create: {
          pioneerUid: canonicalUid,
          moduleKey: targetModuleKey,
          status: "COMPLETED",
        },
      });
    }

    const completedModules = normalizeCompletedModuleList([
      ...(existingLogs || [])
        .filter(
          (row: any) =>
            String(row?.status || "COMPLETED").toUpperCase() === "COMPLETED"
        )
        .map((row: any) => row?.moduleKey),
      targetModuleKey,
    ]);

    const tierEval = resolveUpgradedTierForProgress({
      currentTier: existingNode?.tier,
      completedModules,
      trustScore: Number(existingNode?.trustScore ?? 100),
      stakedPi: Number(existingNode?.stakedPi ?? 0),
      isGenesisCohort:
        String(existingNode?.tier || "").toUpperCase().includes("GENESIS") ||
        String(existingNode?.assignedChamber || "").toUpperCase() === "GENESIS",
    });

    const resolvedNextTier = tierEval.nextTier || existingNode?.tier || "NOVICE";

    // Atomic Node Status & Non-Downgrading Tier Upgrade
    const updatedNode = existingNode
      ? await db.pioneerNode.update({
          where: { id: existingNode.id },
          data: {
            status: "ACTIVE",
            ...(tierEval.upgraded && tierEval.nextTier
              ? { tier: tierEval.nextTier }
              : {}),
            lastActivityTimestamp: new Date(),
          },
        })
      : await db.pioneerNode.create({
          data: {
            uid: canonicalUid,
            status: "ACTIVE",
            tier: resolvedNextTier,
            uptimeShield: 100.0,
            trustScore: 100.0,
            lastActivityTimestamp: new Date(),
          },
        });

    revalidatePath("/academy");
    revalidatePath("/academy/module-01");
    revalidatePath("/academy/module-02");
    revalidatePath("/academy/module-03");
    revalidatePath("/academy/module-04");
    revalidatePath("/dashboard");

    return NextResponse.json({
      success: true,
      uid: updatedNode.uid,
      status: updatedNode.status,
      tier: updatedNode.tier,
      tierLevel: normalizeTierLevel(updatedNode.tier),
      moduleKey: targetModuleKey,
      completedModules,
      completedCount: completedModules.length,
      totalPhases: TOTAL_ACADEMY_PHASES,
    });
  } catch (error: any) {
    console.error("[GENESIS UPGRADE ERROR]:", error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Failed to synchronize Genesis upgrade.",
      },
      { status: 500 }
    );
  }
}