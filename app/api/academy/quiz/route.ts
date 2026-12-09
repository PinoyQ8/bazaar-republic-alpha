// Location: app/api/academy/quiz/route.ts
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import {
  getQuizQuestionById,
  getQuizQuestionsForPhase,
} from "@/lib/governance/academyQuizBank";
import {
  CANONICAL_MODULE_ORDER,
  normalizeCompletedModuleList,
  resolveUpgradedTierForProgress,
  TOTAL_ACADEMY_PHASES,
  type AcademyModuleKey,
} from "@/lib/governance/academyCurriculum";
import { normalizeTierLevel } from "@/app/lib/governance/tierRbac";

export const dynamic = "force-dynamic";

function shuffleArray<T>(array: readonly T[]): T[] {
  const shuffled = [...array];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

// GET: Fetch randomized & shuffled quiz questions from the TypeScript curriculum bank
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const rawPhase = parseInt(searchParams.get("phase") || "1", 10);
    const phase = Number.isInteger(rawPhase) && rawPhase >= 1 && rawPhase <= 4 ? rawPhase : 1;

    const allQuestions = getQuizQuestionsForPhase(phase);
    if (allQuestions.length === 0) {
      return NextResponse.json(
        { error: `No questions found in pool for Step ${phase}` },
        { status: 404 }
      );
    }

    const selectedQuestions = shuffleArray(allQuestions).slice(0, 5);
    const sanitizedQuestions = selectedQuestions.map((q) => ({
      id: q.id,
      phase: q.phase,
      category: q.category,
      text: q.text,
      options: shuffleArray(q.options),
    }));

    return NextResponse.json({
      phase,
      totalQuestions: sanitizedQuestions.length,
      questions: sanitizedQuestions,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Server Error" },
      { status: 500 }
    );
  }
}

// POST: Grade quiz against the TypeScript bank and persist completion in existing AcademyLog
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const rawPhase = Number(body?.phase ?? 1);
    const phase =
      Number.isInteger(rawPhase) && rawPhase >= 1 && rawPhase <= 4 ? rawPhase : 1;
    const rawUid = String(body?.uid || body?.pioneerUid || body?.userPasskeyId || "").trim();
    const answers = Array.isArray(body?.answers)
      ? (body.answers as Array<{ questionId: string; selectedOptionId: string }>)
      : [];

    if (answers.length === 0) {
      return NextResponse.json(
        { error: "Invalid submission payload: answers array is required." },
        { status: 400 }
      );
    }

    let correctCount = 0;
    for (const ans of answers) {
      const q = getQuizQuestionById(String(ans?.questionId || ""));
      if (q && q.phase === phase && q.correctOptionId === ans?.selectedOptionId) {
        correctCount += 1;
      }
    }

    const totalCount = answers.length;
    const scorePercentage = Math.round((correctCount / totalCount) * 100);
    const passThresholdMap: Record<number, number> = { 1: 100, 2: 80, 3: 80, 4: 80 };
    const requiredScore = passThresholdMap[phase] ?? 100;
    const passed = scorePercentage >= requiredScore;

    const moduleKey: AcademyModuleKey = CANONICAL_MODULE_ORDER[phase - 1];
    let syncedTier: string | null = null;
    let persisted = false;

    if (passed && rawUid) {
      const node = await prisma.pioneerNode.findFirst({
        where: {
          OR: [{ uid: rawUid }, { username: rawUid }, { walletAddress: rawUid }],
        },
      });

      if (
        node &&
        !node.isFrozen &&
        node.status !== "FROZEN" &&
        node.status !== "SUSPENDED" &&
        node.quarantineStatus !== "QUARANTINED"
      ) {
        const quizKey = `QUIZ_PHASE_${phase}`;
        const existingLogs = await prisma.academyLog.findMany({
          where: { pioneerUid: node.uid, status: "COMPLETED" },
          select: { moduleKey: true },
        });
        const priorCanonical = normalizeCompletedModuleList(
          existingLogs.map((l) => l.moduleKey)
        );

        // Always record the quiz badge key; only record canonical MODULE_XX if prerequisites are satisfied
        const prevModule = phase > 1 ? CANONICAL_MODULE_ORDER[phase - 2] : null;
        const canCreditModule =
          phase === 1 || (prevModule !== null && priorCanonical.includes(prevModule));

        const ops: any[] = [
          prisma.academyLog.upsert({
            where: {
              pioneerUid_moduleKey: {
                pioneerUid: node.uid,
                moduleKey: quizKey,
              },
            },
            update: { status: "COMPLETED" },
            create: {
              pioneerUid: node.uid,
              moduleKey: quizKey,
              status: "COMPLETED",
            },
          }),
        ];

        const nextCanonical = canCreditModule
          ? normalizeCompletedModuleList([...priorCanonical, moduleKey])
          : priorCanonical;

        if (canCreditModule && phase !== 2) {
          ops.push(
            prisma.academyLog.upsert({
              where: {
                pioneerUid_moduleKey: {
                  pioneerUid: node.uid,
                  moduleKey,
                },
              },
              update: { status: "COMPLETED" },
              create: {
                pioneerUid: node.uid,
                moduleKey,
                status: "COMPLETED",
              },
            })
          );
        }

        const tierEval = resolveUpgradedTierForProgress({
          currentTier: node.tier,
          completedModules: nextCanonical,
          trustScore: Number(node.trustScore ?? 0),
          stakedPi: Number(node.stakedPi ?? 0),
          isGenesisCohort:
            String(node.tier || "").toUpperCase().includes("GENESIS") ||
            String(node.assignedChamber || "").toUpperCase() === "GENESIS",
        });

        ops.push(
          prisma.pioneerNode.update({
            where: { id: node.id },
            data: {
              status: "ACTIVE",
              ...(tierEval.upgraded && tierEval.nextTier
                ? { tier: tierEval.nextTier as any }
                : {}),
              lastActivityTimestamp: new Date(),
            },
          })
        );

        await prisma.$transaction(ops);
        syncedTier = String(
          tierEval.upgraded && tierEval.nextTier ? tierEval.nextTier : node.tier
        );
        persisted = true;

        revalidatePath("/academy");
        revalidatePath("/academy/module-01");
        revalidatePath("/academy/phase-1");
        revalidatePath("/dashboard");
      }
    }

    return NextResponse.json({
      phase,
      moduleKey,
      score: scorePercentage,
      correctAnswers: correctCount,
      totalQuestions: totalCount,
      passed,
      requiredScore,
      persisted,
      tier: syncedTier,
      tierLevel: syncedTier ? normalizeTierLevel(syncedTier) : undefined,
      totalPhases: TOTAL_ACADEMY_PHASES,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Evaluation Error" },
      { status: 500 }
    );
  }
}