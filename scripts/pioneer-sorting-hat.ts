// Location: scripts/pioneer-sorting-hat.ts
import { prisma } from "@/lib/prisma";
import {
  evaluatePioneerSortingHat,
  type PioneerSortingInput,
  type SortingStatus,
} from "@/lib/governance/sortingHat";

export type DaoRole =
  | "UNSORTED_GUEST"
  | "GENESIS_ELDER"
  | "MESH_VALIDATOR"
  | "DEFI_ARBITRAGEUR"
  | "ECO_DEVELOPER"
  | "CADET_INITIATE";

export interface SortingDecision {
  uid: string;
  sortingStatus: SortingStatus;
  assignedRole: DaoRole;
  trustScore: number;
  completedModules: number;
  tier: string;
  recommendation: string;
}

const ROLE_RECOMMENDATIONS: Record<DaoRole, string> = {
  UNSORTED_GUEST:
    "Complete Module 01 in MESH Academy or record active node/session telemetry to unlock sorting.",
  GENESIS_ELDER: "Deploy to 5-Elder VRF Adjudication & Governance Council.",
  MESH_VALIDATOR: "Assign to SoloHost RPC Relay & TTL Keeper node cluster.",
  DEFI_ARBITRAGEUR: "Deploy to Mesh Vaults & AMM Liquidity pools.",
  ECO_DEVELOPER: "Deploy to E-Network Merchant Escrows & ZK Attestation bridges.",
  CADET_INITIATE: "Complete Module 01 & 02 in Academy.",
};

export async function sortPioneerRoster(): Promise<SortingDecision[]> {
  console.log("🎩 [MESH-SORTING-HAT] Initializing Pioneer Talent Evaluation...");

  const db = prisma as any;
  const pioneers: any[] = await db.pioneerNode.findMany();
  const academyLogs: any[] = db?.academyLog?.findMany
    ? await db.academyLog
        .findMany({
          where: { status: "COMPLETED" },
        })
        .catch(() => [])
    : [];

  const decisions: SortingDecision[] = [];

  for (const node of pioneers) {
    const uid = String(node.uid || "");
    const completedModules = academyLogs.filter(
      (log: any) => String(log.pioneerUid || "") === uid
    ).length;

    const ts = Number(node.trustScore ?? 0);
    const stakedPi = Number(node.stakedPi ?? node.stakedAmount ?? 0);
    const uptimeShield = Number(node.uptimeShield ?? 0);
    const hasActiveTelemetry = Boolean(
      node.lastHeartbeatAt || node.lastHeartbeat || node.lastActiveAt || uptimeShield > 0
    );
    const isGenesisCohort =
      String(node.tier || "").toUpperCase().includes("GENESIS") ||
      String(node.role || "").toUpperCase() === "GENESIS_ELDER";

    const input: PioneerSortingInput = {
      uid,
      isAuthenticated: true,
      isFrozen: Boolean(node.isFrozen),
      completedModules,
      trustScore: ts,
      stakedPi,
      uptimeShield,
      hasActiveTelemetry,
      isGenesisCohort,
    };

    const hat = evaluatePioneerSortingHat(input);
    const assignedRole: DaoRole = hat.assignedRole;
    const currentTier = String(node.tier || "CITIZEN");

    if (db?.pioneerNode?.update && uid) {
      await db.pioneerNode
        .update({
          where: { uid },
          data: {
            updatedAt: new Date(),
          },
        })
        .catch(() => null);
    }

    decisions.push({
      uid,
      sortingStatus: hat.sortingStatus,
      assignedRole,
      trustScore: ts,
      completedModules,
      tier: currentTier,
      recommendation: ROLE_RECOMMENDATIONS[assignedRole],
    });
  }

  return decisions;
}

const isCliEntry =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv.some((arg) => arg.endsWith("pioneer-sorting-hat.ts"));

if (isCliEntry) {
  sortPioneerRoster()
    .then((results) => {
      console.table(results);
      console.log(
        `✅ [SORTING COMPLETE] ${results.length} Pioneers evaluated into DAO roles.`
      );
      process.exit(0);
    })
    .catch((err) => {
      console.error("❌ [SORTING FAULT]:", err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect().catch(() => null);
    });
}