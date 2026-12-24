// Location: app/api/demo/test-lab/adjudicate/route.ts
import { NextRequest, NextResponse } from "next/server";
import type {
  GovernanceChamber,
  NodeStatus,
  ProposalScope,
  Tier,
} from "@prisma/client";
import {
  adjudicateProposalTriState,
  drawRandomElderPanel,
  evaluateProposalCooldown,
  getGovernanceWindowDurations,
  getTierBaseCooldownMs,
  normalizeGovernanceNetworkMode,
  type ProposerContext,
} from "@/lib/governance/meshAdjudicator";
import { evaluateConstitution } from "@/lib/adjudicator/semanticFilter";

export const dynamic = "force-dynamic";

const ALLOWED_TIERS = new Set<Tier>([
  "OBSERVER",
  "STANDARD",
  "CITIZEN",
  "PIONEER",
  "NOVICE",
  "ACADEMY_CORE",
  "MESH_GUARDIAN",
  "GENESIS",
  "BAZAAR_FOUNDER",
]);

const ALLOWED_CHAMBERS = new Set<GovernanceChamber>([
  "CITIZEN",
  "MERCHANT",
  "SERVICE_PROVIDER",
  "GENESIS",
  "FOUNDER",
]);

const ALLOWED_SCOPES = new Set<ProposalScope>([
  "CHAMBER_LOCAL",
  "CROSS_CHAMBER_CONSTITUTIONAL",
]);

const DEMO_GENESIS_ELDER_POOL = [
  "elder_vrf_01_alpha",
  "elder_vrf_02_kuwait",
  "elder_vrf_03_manila",
  "elder_vrf_04_zurich",
  "elder_vrf_05_tokyo",
  "elder_vrf_06_singapore",
  "elder_vrf_07_toronto",
];

/**
 * Strictly read-only, stateless MESH Constitutional Adjudicator verification endpoint
 * for the Mainnet Test-Lab (/demo/test-lab).
 * Zero DB reads/writes, zero real Pi moved — executes the exact production MESH engines.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body) {
      return NextResponse.json(
        { success: false, error: "Invalid JSON payload." },
        { status: 400 }
      );
    }

    const rawTier = String(body.tier || "CITIZEN").trim().toUpperCase() as Tier;
    const tier: Tier = ALLOWED_TIERS.has(rawTier) ? rawTier : "CITIZEN";

    const rawChamber = String(body.chamber || "CITIZEN")
      .trim()
      .toUpperCase() as GovernanceChamber;
    const assignedChamber: GovernanceChamber = ALLOWED_CHAMBERS.has(rawChamber)
      ? rawChamber
      : "CITIZEN";

    const rawScope = String(body.scope || "CHAMBER_LOCAL")
      .trim()
      .toUpperCase() as ProposalScope;
    const scope: ProposalScope = ALLOWED_SCOPES.has(rawScope)
      ? rawScope
      : "CHAMBER_LOCAL";

    const title = String(body.title || "").trim().slice(0, 140);
    const description = String(body.description || "").trim().slice(0, 1500);
    const targetParameter =
      typeof body.targetParameter === "string" && body.targetParameter.trim()
        ? body.targetParameter.trim().toUpperCase().slice(0, 64)
        : null;
    const proposedValue =
      body.proposedValue !== undefined &&
      body.proposedValue !== null &&
      String(body.proposedValue).trim() !== "" &&
      Number.isFinite(Number(body.proposedValue))
        ? Number(body.proposedValue)
        : null;

    const trustScore = Number.isFinite(Number(body.trustScore))
      ? Math.max(0, Math.min(100, Number(body.trustScore)))
      : 95;
    const uptimeShield = Number.isFinite(Number(body.uptimeShield))
      ? Math.max(0, Math.min(100, Number(body.uptimeShield)))
      : 96;
    const status = (
      String(body.status || "ACTIVE").trim().toUpperCase() === "FROZEN"
        ? "FROZEN"
        : "ACTIVE"
    ) as NodeStatus;
    const isFrozen = body.isFrozen === true || status === "FROZEN";

    const simulateRecentProposal = body.simulateRecentProposal === true;
    const networkMode = normalizeGovernanceNetworkMode(
      typeof body.networkMode === "string" ? body.networkMode : "MAINNET"
    );

    const now = new Date();
    const proposer: ProposerContext = {
      uid: `testlab_${tier.toLowerCase()}`,
      tier,
      assignedChamber,
      status,
      isFrozen,
      trustScore,
      uptimeShield,
      lastProposalSubmittedAt: simulateRecentProposal
        ? new Date(now.getTime() - 30_000)
        : null,
      lastProposalOutcome: simulateRecentProposal ? "RATIFIED" : "NONE",
      consecutiveConstitutionalStrikes: 0,
    };

    // Gate 1: Cooldown & Chamber Capacity
    const cooldownMainnet = evaluateProposalCooldown(
      proposer,
      { activeBallotsInChamber: 0, lastSameParameterClosedAt: null },
      false,
      now,
      "MAINNET"
    );
    const cooldownTestnet = evaluateProposalCooldown(
      proposer,
      { activeBallotsInChamber: 0, lastSameParameterClosedAt: null },
      false,
      now,
      "TESTNET"
    );
    const activeCooldown =
      networkMode === "TESTNET" ? cooldownTestnet : cooldownMainnet;

    // Gate 2: Layer 1 Static Semantic Constitutional Firewall
    const semanticCheck = evaluateConstitution(title, description);

    // Gate 3: Tri-State Constitutional Adjudicator (Articles I-V)
    const triState = adjudicateProposalTriState(proposer, {
      title,
      description,
      authorUid: proposer.uid,
      scope,
      targetParameter,
      proposedValue,
    });

    // Gate 4: Live VRF 5-Elder panel draw (when escalated or for adjudication preview)
    const vrfElderPanel = drawRandomElderPanel(DEMO_GENESIS_ELDER_POOL, 5);

    // Unified final outcome combining Layer 1 Semantic Firewall + Tri-State Adjudicator
    const finalOutcome = !semanticCheck.aligned
      ? "SEMANTIC_BLOCKED"
      : triState.outcome;

    const mainnetCooldownMs = getTierBaseCooldownMs(tier, "MAINNET");
    const testnetCooldownMs = getTierBaseCooldownMs(tier, "TESTNET");
    const windows = getGovernanceWindowDurations(networkMode);

    return NextResponse.json(
      {
        success: true,
        simulated: true,
        zeroDbMutations: true,
        verifiedAt: now.toISOString(),
        networkMode,
        proposer: {
          tier,
          assignedChamber,
          trustScore,
          uptimeShield,
          status,
          isFrozen,
        },
        finalOutcome,
        gates: {
          cooldown: {
            active: activeCooldown,
            mainnetBaseMs: mainnetCooldownMs,
            testnetBaseMs: testnetCooldownMs,
            windows,
          },
          semanticFirewall: semanticCheck,
          triStateAdjudicator: triState,
          vrfElderPanel,
        },
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (err: unknown) {
    console.error("[POST /api/demo/test-lab/adjudicate]", err);
    return NextResponse.json(
      {
        success: false,
        error:
          err instanceof Error
            ? err.message
            : "Failed to run MESH adjudicator simulation.",
      },
      { status: 500 }
    );
  }
}
