// Location: app/api/academy/genesis-upgrade/route.ts
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { rejectOnMainnetListingHost } from "@/lib/mainnetListingGuard";
import { prisma } from "@/lib/prisma";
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
    "Interactive Academy module upgrades and Testnet swap verifications are disabled on Mainnet. Complete hands-on labs at https://bazaarrepublic3496.pinet.com/academy."
  );
  if (mainnetAcademyBlock) return mainnetAcademyBlock;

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

    const priorCanonical = normalizeCompletedModuleList(
      (existingLogs || [])
        .filter(
          (row: any) =>
            String(row?.status || "COMPLETED").toUpperCase() === "COMPLETED"
        )
        .map((row: any) => row?.moduleKey)
    );

    const phaseMeta = getPhaseByModuleKey(targetModuleKey);
    if (
      !alreadyLogged &&
      phaseMeta?.previousModuleKey &&
      !priorCanonical.includes(phaseMeta.previousModuleKey)
    ) {
      return NextResponse.json(
        {
          success: false,
          error: `PREREQUISITE_REQUIRED: Complete ${phaseMeta.previousModuleKey} before ${targetModuleKey}.`,
          completedModules: priorCanonical,
        },
        { status: 409 }
      );
    }

    // For MODULE_02, verify live 1 Test-Pi -> 1,000 mBZR -> 1 Test-Pi round-trip in MeshLedger
    if (!alreadyLogged && targetModuleKey === "MODULE_02" && db.meshLedger?.findFirst) {
      const [mintTx, redeemTx] = await Promise.all([
        db.meshLedger
          .findFirst({
            where: {
              toUid: { in: candidateIds },
              txType: "GENESIS_MINT",
              status: "CONFIRMED",
              mbzrAmount: { gte: 1000 },
            },
            select: { id: true },
          })
          .catch(() => null),
        db.meshLedger
          .findFirst({
            where: {
              fromUid: { in: candidateIds },
              txType: "EARLY_REDEEM",
              status: "CONFIRMED",
              mbzrAmount: { gte: 1000 },
            },
            select: { id: true },
          })
          .catch(() => null),
      ]);

      if (!mintTx || !redeemTx) {
        return NextResponse.json(
          {
            success: false,
            error:
              "ROUND_TRIP_SWAP_REQUIRED: Complete the 1 Test-Pi → 1,000 mBZR → 1 Test-Pi swap test before clearing Step 2.",
          },
          { status: 409 }
        );
      }
    }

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