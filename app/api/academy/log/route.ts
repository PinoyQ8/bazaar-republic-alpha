import { NextResponse } from "next/server";
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { rejectOnMainnetListingHost } from "@/lib/mainnetListingGuard";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { normalizeTierLevel } from "@/app/lib/governance/tierRbac";
import {
  getModuleStorageAliases,
  getPhaseByModuleKey,
  normalizeAcademyModuleId,
  normalizeCompletedModuleList,
  resolveUpgradedTierForProgress,
  TOTAL_ACADEMY_PHASES,
} from "@/lib/governance/academyCurriculum";

export async function POST(req: Request) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  const mainnetAcademyBlock = rejectOnMainnetListingHost(
    req,
    "MAINNET_ACADEMY_READ_ONLY",
    "Interactive Academy module writes are disabled on Mainnet. Complete hands-on Academy labs at https://bazaarrepublic3496.pinet.com/academy."
  );
  if (mainnetAcademyBlock) return mainnetAcademyBlock;

  try {
    const body = await req.json();
    const identifier = String(body.uid || body.pioneerUid || "").trim();
    const rawModuleId = String(
      body.moduleId || body.moduleKey || body.moduleLocked || ""
    ).trim();

    if (!identifier || !rawModuleId) {
      return NextResponse.json(
        { success: false, message: "MISSING_PIONEER_OR_MODULE_ID" },
        { status: 400 }
      );
    }

    const canonicalModuleKey =
      normalizeAcademyModuleId(rawModuleId) ||
      rawModuleId.toUpperCase().replace(/[\s-]+/g, "_");
    const moduleAliases = getModuleStorageAliases(canonicalModuleKey);

    // Resolve canonical PioneerNode UID (supports wallet UID, username, or walletAddress)
    const node = await prisma.pioneerNode.findFirst({
      where: {
        OR: [
          { uid: identifier },
          { username: identifier },
          { walletAddress: identifier },
        ],
      },
    });

    if (!node) {
      return NextResponse.json(
        { success: false, message: `PIONEER_NODE_NOT_FOUND: ${identifier}` },
        { status: 404 }
      );
    }

    if (
      node.isFrozen ||
      node.status === "FROZEN" ||
      node.quarantineStatus === "QUARANTINED"
    ) {
      return NextResponse.json(
        { success: false, message: `GOVERNANCE_LOCK: Node ${node.uid} is frozen.` },
        { status: 403 }
      );
    }

    const db = prisma as any;

    const candidateIds = Array.from(
      new Set(
        [identifier, node.uid, node.username, node.walletAddress].filter(
          (v): v is string => typeof v === "string" && v.trim().length > 0
        )
      )
    );

    const existingLogs = await db.academyLog.findMany({
      where: {
        pioneerUid: { in: candidateIds },
      },
    });

    const existing = (existingLogs || []).find(
      (row: any) =>
        moduleAliases.includes(String(row?.moduleKey || "")) ||
        normalizeAcademyModuleId(row?.moduleKey) === canonicalModuleKey
    );

    const priorCanonical = normalizeCompletedModuleList(
      (existingLogs || [])
        .filter(
          (row: any) =>
            String(row?.status || "COMPLETED").toUpperCase() === "COMPLETED"
        )
        .map((row: any) => row?.moduleKey)
    );

    const phaseMeta = getPhaseByModuleKey(canonicalModuleKey);
    if (
      !existing &&
      phaseMeta?.previousModuleKey &&
      !priorCanonical.includes(phaseMeta.previousModuleKey)
    ) {
      return NextResponse.json(
        {
          success: false,
          message: `PREREQUISITE_REQUIRED: Complete ${phaseMeta.previousModuleKey} before ${canonicalModuleKey}.`,
          completedModules: priorCanonical,
        },
        { status: 409 }
      );
    }

    let log = existing;
    if (!existing) {
      log = await db.academyLog.create({
        data: {
          pioneerUid: node.uid,
          moduleKey: canonicalModuleKey,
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
      canonicalModuleKey,
    ]);

    const tierEval = resolveUpgradedTierForProgress({
      currentTier: node.tier,
      completedModules,
      trustScore: Number(node.trustScore ?? 0),
      stakedPi: Number(node.stakedPi ?? 0),
      isGenesisCohort:
        String(node.tier || "").toUpperCase().includes("GENESIS") ||
        String(node.assignedChamber || "").toUpperCase() === "GENESIS",
    });

    let updatedTier = node.tier;
    if (tierEval.upgraded && tierEval.nextTier) {
      const updated = await prisma.pioneerNode.update({
        where: { id: node.id },
        data: {
          status: "ACTIVE",
          tier: tierEval.nextTier as any,
          lastActivityTimestamp: new Date(),
        },
      });
      updatedTier = updated.tier;
    }

    revalidatePath("/academy");
    revalidatePath("/academy/module-01");
    revalidatePath("/academy/module-02");
    revalidatePath("/academy/module-03");
    revalidatePath("/academy/module-04");
    revalidatePath("/dashboard");

    return NextResponse.json({
      success: true,
      alreadyCompleted: Boolean(existing),
      uid: node.uid,
      tier: updatedTier,
      tierLevel: normalizeTierLevel(updatedTier),
      moduleKey: canonicalModuleKey,
      completedModules,
      completedCount: completedModules.length,
      totalPhases: TOTAL_ACADEMY_PHASES,
      log,
    });
  } catch (error: any) {
    console.error("[ACADEMY-LOG] Write Fault:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "INTERNAL_LOG_ERROR" },
      { status: 500 }
    );
  }
}