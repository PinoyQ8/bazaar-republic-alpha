// Location: lib/governance/governanceCycleTask.ts
import { prisma } from "@/lib/prisma";

export const GOVERNANCE_CYCLE_MILESTONE_KEYS = [
  "GOV_CYCLE_PROPOSE",
  "GOV_CYCLE_APPROVE",
  "GOV_CYCLE_REJECT",
  "GOV_CYCLE_SOFT_VETO",
  "GOV_CYCLE_COOLDOWN",
] as const;

export type GovernanceCycleMilestoneKey =
  (typeof GOVERNANCE_CYCLE_MILESTONE_KEYS)[number];

export interface GovernanceCycleMilestoneDefinition {
  key: GovernanceCycleMilestoneKey;
  title: string;
  description: string;
  founderAutoSatisfied?: boolean;
}

export const GOVERNANCE_CYCLE_MILESTONES: readonly GovernanceCycleMilestoneDefinition[] =
  [
    {
      key: "GOV_CYCLE_PROPOSE",
      title: "Submit Tier Proposal",
      description:
        "Author a governance proposal for your tier/chamber through the constitutional adjudicator.",
    },
    {
      key: "GOV_CYCLE_APPROVE",
      title: "Approval & Execution",
      description:
        "Reach chamber consensus and ratify/execute an approved governance proposal.",
    },
    {
      key: "GOV_CYCLE_REJECT",
      title: "Rejection Path",
      description:
        "Observe a governance rejection (constitutional block, Elder ruling, or defeated ballot).",
    },
    {
      key: "GOV_CYCLE_SOFT_VETO",
      title: "Founder Soft Veto",
      description:
        "Complete a Chamber 1 HOLD_AND_MODIFY Soft Veto resolution with logged rationale.",
    },
    {
      key: "GOV_CYCLE_COOLDOWN",
      title: "Tier Cooldown Window",
      description:
        "Verify tier proposal cooldown enforcement (Testnet Academy: T1 5m → T5 1m; Mainnet: 28d → 3d; Founder exempt).",
      founderAutoSatisfied: true,
    },
  ] as const;

const MILESTONE_KEY_SET = new Set<string>(GOVERNANCE_CYCLE_MILESTONE_KEYS);

export function isGovernanceCycleMilestoneKey(
  raw: unknown
): raw is GovernanceCycleMilestoneKey {
  return (
    typeof raw === "string" &&
    MILESTONE_KEY_SET.has(raw.trim().toUpperCase())
  );
}

export function isFounderTier(tier?: unknown): boolean {
  const upper = String(tier || "").trim().toUpperCase();
  return upper === "BAZAAR_FOUNDER" || upper === "FOUNDER";
}

export function evaluateGovernanceCycleTaskProgress(params: {
  completedRawKeys: readonly unknown[];
  tier?: unknown;
}) {
  const founderExempt = isFounderTier(params.tier);
  const completedSet = new Set<GovernanceCycleMilestoneKey>();

  for (const raw of params.completedRawKeys || []) {
    if (typeof raw !== "string") continue;
    const normalized = raw.trim().toUpperCase();
    if (isGovernanceCycleMilestoneKey(normalized)) {
      completedSet.add(normalized);
    }
  }

  if (founderExempt) {
    completedSet.add("GOV_CYCLE_COOLDOWN");
  }

  const milestones = GOVERNANCE_CYCLE_MILESTONES.map((def) => {
    const exemptAutoSatisfied = Boolean(def.founderAutoSatisfied && founderExempt);
    const completed = completedSet.has(def.key);
    return {
      ...def,
      completed,
      status: exemptAutoSatisfied
        ? ("EXEMPT_AUTO_SATISFIED" as const)
        : completed
        ? ("COMPLETED" as const)
        : ("PENDING" as const),
    };
  });

  const completedKeys = GOVERNANCE_CYCLE_MILESTONE_KEYS.filter((k) =>
    completedSet.has(k)
  );

  return {
    milestones,
    completedKeys,
    completedCount: completedKeys.length,
    totalCount: GOVERNANCE_CYCLE_MILESTONE_KEYS.length,
    isFounderCooldownExempt: founderExempt,
    allCompleted: completedKeys.length >= GOVERNANCE_CYCLE_MILESTONE_KEYS.length,
  };
}

/**
 * Idempotently persists an additive AcademyLog milestone for the Pioneer Governance-Cycle Task.
 * Never throws so core governance state transitions are never disrupted by logging faults.
 */
export async function recordGovernanceCycleMilestone(
  pioneerUid: string | null | undefined,
  milestoneKey: GovernanceCycleMilestoneKey
): Promise<boolean> {
  const cleanUid = String(pioneerUid || "").trim();
  if (!cleanUid) return false;

  try {
    const db = prisma as any;
    if (!db?.academyLog?.upsert && !db?.academyLog?.create) {
      return false;
    }

    if (db.academyLog.upsert) {
      await db.academyLog.upsert({
        where: {
          pioneerUid_moduleKey: {
            pioneerUid: cleanUid,
            moduleKey: milestoneKey,
          },
        },
        update: {
          status: "COMPLETED",
        },
        create: {
          pioneerUid: cleanUid,
          moduleKey: milestoneKey,
          status: "COMPLETED",
        },
      });
      return true;
    }

    const existing = await db.academyLog.findFirst({
      where: { pioneerUid: cleanUid, moduleKey: milestoneKey },
      select: { id: true },
    });
    if (!existing) {
      await db.academyLog.create({
        data: {
          pioneerUid: cleanUid,
          moduleKey: milestoneKey,
          status: "COMPLETED",
        },
      });
    }
    return true;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === "P2002") return true;
    console.warn(
      `[GOV_CYCLE_MILESTONE_WARN] Failed recording ${milestoneKey} for ${cleanUid}:`,
      err
    );
    return false;
  }
}
