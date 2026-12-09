// Location: app/api/academy/progress/route.ts
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { normalizeTierLevel } from "@/app/lib/governance/tierRbac";
import {
  normalizeAcademyModuleId,
  normalizeCompletedModuleList,
  TOTAL_ACADEMY_PHASES,
} from "@/lib/governance/academyCurriculum";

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

    const logs = await db.academyLog.findMany({
      where: {
        pioneerUid: { in: candidateIds },
      },
      select: {
        moduleKey: true,
        status: true,
      },
    });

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
      completedModules,
      canonicalPhases,
      completedCount: canonicalPhases.length,
      totalPhases: TOTAL_ACADEMY_PHASES,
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