// Location: app/api/sorting-hat/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  evaluatePioneerSortingHat,
  type PioneerSortingInput,
  type SortingHatResult,
} from "@/lib/governance/sortingHat";
import {
  normalizeCompletedModuleList,
  TOTAL_ACADEMY_PHASES,
  type AcademyModuleKey,
} from "@/lib/governance/academyCurriculum";

export const dynamic = "force-dynamic";

interface EvaluatedPioneer extends SortingHatResult {
  username: string;
  trustScore: number;
  completedModules: number;
  completedModuleKeys: AcademyModuleKey[];
  totalPhases: number;
  stakedPi: number;
  uptimeShield: number;
  storedTier: string;
  storedChamber: string;
}

async function evaluateSinglePioneer(uid: string): Promise<EvaluatedPioneer> {
  const db = prisma as any;

  const node = db?.pioneerNode?.findFirst
    ? await db.pioneerNode
        .findFirst({
          where: {
            OR: [{ uid }, { username: uid }, { walletAddress: uid }],
          },
        })
        .catch(() => null)
    : db?.pioneerNode?.findUnique
    ? await db.pioneerNode.findUnique({ where: { uid } }).catch(() => null)
    : null;

  const candidateIds = Array.from(
    new Set(
      [uid, node?.uid, node?.username, node?.walletAddress].filter(
        (v): v is string => typeof v === "string" && v.trim().length > 0
      )
    )
  );

  const completedLogs: any[] = db?.academyLog?.findMany
    ? await db.academyLog
        .findMany({
          where: {
            pioneerUid: { in: candidateIds },
            status: "COMPLETED",
          },
        })
        .catch(() => [])
    : [];

  const completedModuleKeys = normalizeCompletedModuleList(
    completedLogs.map((row: any) => row?.moduleKey)
  );
  const completedModules = completedModuleKeys.length;

  if (!node) {
    const hat = evaluatePioneerSortingHat({
      uid,
      isAuthenticated: false,
      isFrozen: false,
      completedModules,
      trustScore: 0,
      stakedPi: 0,
      uptimeShield: 0,
      hasActiveTelemetry: completedModules > 0,
      isGenesisCohort: false,
    });

    return {
      ...hat,
      username: uid,
      trustScore: 0,
      completedModules,
      completedModuleKeys,
      totalPhases: TOTAL_ACADEMY_PHASES,
      stakedPi: 0,
      uptimeShield: 0,
      storedTier: "CITIZEN",
      storedChamber: "CITIZEN",
    };
  }

  const trustScore = Number(node.trustScore ?? 0);
  const stakedPi = Number(node.stakedPi ?? node.stakedAmount ?? 0);
  const uptimeShield = Number(node.uptimeShield ?? 0);
  const hasActiveTelemetry = Boolean(
    node.lastHeartbeat || node.lastHeartbeatAt || node.lastActivityTimestamp || uptimeShield > 0
  );
  const isGenesisCohort =
    String(node.tier || "").toUpperCase().includes("GENESIS") ||
    String(node.assignedChamber || "").toUpperCase() === "GENESIS";

  const input: PioneerSortingInput = {
    uid: String(node.uid || uid),
    isAuthenticated: true,
    isFrozen: Boolean(node.isFrozen),
    completedModules,
    trustScore,
    stakedPi,
    uptimeShield,
    hasActiveTelemetry,
    isGenesisCohort,
  };

  const hat = evaluatePioneerSortingHat(input);

  return {
    ...hat,
    username: String(node.username || node.uid || uid),
    trustScore,
    completedModules,
    completedModuleKeys,
    totalPhases: TOTAL_ACADEMY_PHASES,
    stakedPi,
    uptimeShield,
    storedTier: String(node.tier || "CITIZEN"),
    storedChamber: String(node.assignedChamber || "CITIZEN"),
  };
}

export async function GET(req: NextRequest) {
  try {
    const uid = req.nextUrl.searchParams.get("uid")?.trim();

    if (uid) {
      const evaluation = await evaluateSinglePioneer(uid);
      return NextResponse.json({
        success: true,
        evaluation,
        timestamp: Date.now(),
      });
    }

    const db = prisma as any;
    const nodes: any[] = db?.pioneerNode?.findMany
      ? await db.pioneerNode.findMany().catch(() => [])
      : [];

    const evaluations = await Promise.all(
      nodes.slice(0, 50).map((n: any) => evaluateSinglePioneer(String(n.uid || "")))
    );

    return NextResponse.json({
      success: true,
      count: evaluations.length,
      evaluations,
      timestamp: Date.now(),
    });
  } catch (error: any) {
    console.error("[API_SORTING_HAT_GET_ERR]:", error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || "FAILED_TO_EVALUATE_SORTING_HAT",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const uid = typeof body?.uid === "string" ? body.uid.trim() : "";

    if (!uid) {
      return NextResponse.json(
        { success: false, error: "MISSING_PIONEER_UID" },
        { status: 400 }
      );
    }

    const evaluation = await evaluateSinglePioneer(uid);

    const db = prisma as any;
    if (db?.pioneerNode?.update && evaluation.sortingStatus !== "UNSORTED") {
      await db.pioneerNode
        .update({
          where: { uid },
          data: {
            updatedAt: new Date(),
          },
        })
        .catch(() => null);
    }

    return NextResponse.json({
      success: true,
      evaluation,
      timestamp: Date.now(),
    });
  } catch (error: any) {
    console.error("[API_SORTING_HAT_POST_ERR]:", error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || "FAILED_TO_RUN_SORTING_HAT",
      },
      { status: 500 }
    );
  }
}