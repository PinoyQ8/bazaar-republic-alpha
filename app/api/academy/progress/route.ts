// Location: app/api/academy/progress/route.ts
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { normalizeTierLevel } from "@/app/lib/governance/tierRbac";
import {
  normalizeAcademyModuleId,
  normalizeCompletedModuleList,
  TOTAL_ACADEMY_PHASES,
} from "@/lib/governance/academyCurriculum";
import { evaluateGovernanceCycleTaskProgress } from "@/lib/governance/governanceCycleTask";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function normalizeModuleId(raw: unknown): string {
  const canonical = normalizeAcademyModuleId(raw);
  if (canonical) return canonical;
  if (typeof raw !== "string") return "";
  return raw.trim().toUpperCase().replace(/-/g, "_");
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const uid = (searchParams.get("uid") || "").trim();

  if (!uid) {
    return NextResponse.json(
      {
        success: false,
        error: "Missing uid parameter",
        completedModules: [],
        completedCount: 0,
        totalPhases: TOTAL_ACADEMY_PHASES,
      },
      { status: 400 }
    );
  }

  try {
    const db = prisma as any;
    if (!db || !db.academyLog) {
      return NextResponse.json(
        {
          success: false,
          error: "Prisma client uninitialized",
          completedModules: [],
          completedCount: 0,
          totalPhases: TOTAL_ACADEMY_PHASES,
        },
        { status: 503 }
      );
    }

    const node = db.pioneerNode
      ? await db.pioneerNode.findFirst({
          where: {
            OR: [{ uid }, { username: uid }, { walletAddress: uid }],
          },
          select: {
            uid: true,
            username: true,
            walletAddress: true,
            tier: true,
            assignedChamber: true,
            status: true,
            isFrozen: true,
            trustScore: true,
            stakedPi: true,
            uptimeShield: true,
            mbzrBalance: true,
            mbzrBalanceSubunits: true,
            mbzrBalanceFormatted: true,
            mintedPiTotal: true,
            dormancyPiBalance: true,
          },
        })
      : null;

    const candidateIds = Array.from(
      new Set(
        [uid, node?.uid, node?.username, node?.walletAddress].filter(
          (v): v is string => typeof v === "string" && v.trim().length > 0
        )
      )
    );

    const [logs, latestMintTx, latestRedeemTx] = await Promise.all([
      db.academyLog.findMany({
        where: {
          pioneerUid: { in: candidateIds },
        },
        select: {
          moduleKey: true,
          status: true,
        },
      }),
      db.meshLedger?.findFirst
        ? db.meshLedger
            .findFirst({
              where: {
                toUid: { in: candidateIds },
                txType: "GENESIS_MINT",
                status: "CONFIRMED",
                mbzrAmount: { gte: 1000 },
              },
              orderBy: { createdAt: "desc" },
              select: {
                txHash: true,
                piAmount: true,
                mbzrAmount: true,
                timestamp: true,
              },
            })
            .catch(() => null)
        : Promise.resolve(null),
      db.meshLedger?.findFirst
        ? db.meshLedger
            .findFirst({
              where: {
                fromUid: { in: candidateIds },
                txType: "EARLY_REDEEM",
                status: "CONFIRMED",
                mbzrAmount: { gte: 1000 },
              },
              orderBy: { createdAt: "desc" },
              select: {
                txHash: true,
                piAmount: true,
                mbzrAmount: true,
                timestamp: true,
              },
            })
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    const completedRawKeys = (logs || [])
      .filter((row: any) => {
        const st = String(row?.status || "COMPLETED").toUpperCase();
        return st === "COMPLETED";
      })
      .map((row: any) => row?.moduleKey);

    const canonicalPhases = normalizeCompletedModuleList(completedRawKeys);
    const completedModules = Array.from(
      new Set([
        ...canonicalPhases,
        ...completedRawKeys.map(normalizeModuleId).filter(Boolean),
      ])
    );

    const resolvedTier = node?.tier || null;
    const mbzrBalance = Number(Number(node?.mbzrBalance ?? 0).toFixed(7));
    const governanceCycleTask = evaluateGovernanceCycleTaskProgress({
      completedRawKeys,
      tier: resolvedTier,
    });

    return NextResponse.json({
      success: true,
      uid: node?.uid || uid,
      tier: resolvedTier,
      tierLevel: normalizeTierLevel(resolvedTier ?? 1),
      assignedChamber: node?.assignedChamber || "CITIZEN",
      status: node?.status || null,
      isFrozen: Boolean(node?.isFrozen),
      trustScore: Number(node?.trustScore ?? 0),
      stakedPi: Number(node?.stakedPi ?? 0),
      uptimeShield: Number(node?.uptimeShield ?? 0),
      mbzrBalance,
      mbzrBalanceSubunits: node?.mbzrBalanceSubunits || "0",
      mbzrBalanceFormatted: node?.mbzrBalanceFormatted || mbzrBalance.toFixed(7),
      mintedPiTotal: Number(Number(node?.mintedPiTotal ?? 0).toFixed(7)),
      dormancyPiBalance: Number(Number(node?.dormancyPiBalance ?? 0).toFixed(7)),
      swapRoundTrip: {
        hasMinted1Pi: Boolean(latestMintTx),
        hasRedeemed1000Mbzr: Boolean(latestRedeemTx),
        latestMintTxHash: latestMintTx?.txHash ?? null,
        latestRedeemTxHash: latestRedeemTx?.txHash ?? null,
      },
      completedModules,
      canonicalPhases,
      completedCount: canonicalPhases.length,
      totalPhases: TOTAL_ACADEMY_PHASES,
      governanceCycleTask,
    });
  } catch (error: any) {
    console.error("[ACADEMY_PROGRESS_GET_ERROR]:", error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || "Failed to load academy progress",
        completedModules: [],
        completedCount: 0,
        totalPhases: TOTAL_ACADEMY_PHASES,
      },
      { status: 500 }
    );
  }
}