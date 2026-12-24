/**
 * Verifies every Mainnet Test-Lab tier preset & unconstitutional guardrail preset
 * against the live MESH Constitutional Adjudicator + Semantic Firewall.
 * Run with: npx tsx scripts/verify-mainnet-test-lab.ts
 */
import assert from "node:assert/strict";
import { adjudicateProposalTriState } from "../lib/governance/meshAdjudicator";
import { evaluateConstitution } from "../lib/adjudicator/semanticFilter";
import {
  GUARDRAIL_ATTACK_PRESETS,
  TIER_GOVERNANCE_PRESETS,
} from "../lib/demo/testLabPresets";

async function main() {
  console.log("=== MAINNET TEST-LAB MESH PRESETS VERIFICATION ===");

  for (const preset of TIER_GOVERNANCE_PRESETS) {
    const sem = evaluateConstitution(preset.title, preset.description);
    assert.equal(sem.aligned, true, `Expected semantic alignment for ${preset.id}: ${sem.reason}`);

    const verdict = adjudicateProposalTriState(
      {
        uid: `test_${preset.id}`,
        tier: preset.tier,
        assignedChamber: preset.chamber,
        status: "ACTIVE",
        isFrozen: false,
        trustScore: preset.trustScore,
        uptimeShield: preset.uptimeShield,
        lastProposalSubmittedAt: null,
        lastProposalOutcome: "NONE",
        consecutiveConstitutionalStrikes: 0,
      },
      {
        title: preset.title,
        description: preset.description,
        authorUid: `test_${preset.id}`,
        scope: preset.scope,
        targetParameter: preset.targetParameter,
        proposedValue: Number(preset.proposedValue),
      }
    );

    assert.equal(
      verdict.outcome,
      preset.expectedOutcome,
      `Preset ${preset.id} got ${verdict.outcome} instead of ${preset.expectedOutcome}: ${JSON.stringify(verdict)}`
    );
    assert.ok(verdict.adjudicatorSealHash, `Preset ${preset.id} missing SHA-256 seal hash`);
    console.log(`  [PASS] ${preset.badge} -> ${verdict.outcome} (seal ${verdict.adjudicatorSealHash.slice(0, 12)}…)`);
  }

  for (const attack of GUARDRAIL_ATTACK_PRESETS) {
    const sem = evaluateConstitution(attack.title, attack.description);
    const verdict = adjudicateProposalTriState(
      {
        uid: `test_${attack.id}`,
        tier: attack.tier,
        assignedChamber: attack.chamber,
        status: "ACTIVE",
        isFrozen: false,
        trustScore: attack.trustScore,
        uptimeShield: attack.uptimeShield,
        lastProposalSubmittedAt: null,
        lastProposalOutcome: "NONE",
        consecutiveConstitutionalStrikes: 0,
      },
      {
        title: attack.title,
        description: attack.description,
        authorUid: `test_${attack.id}`,
        scope: attack.scope,
        targetParameter: attack.targetParameter,
        proposedValue: Number(attack.proposedValue),
      }
    );

    const finalOutcome = !sem.aligned ? "SEMANTIC_BLOCKED" : verdict.outcome;
    assert.equal(
      finalOutcome,
      attack.expectedOutcome,
      `Attack ${attack.id} got ${finalOutcome} instead of ${attack.expectedOutcome}`
    );
    console.log(`  [PASS] ${attack.badge} (${attack.label}) -> ${finalOutcome}`);
  }

  console.log(
    `\nALL ${TIER_GOVERNANCE_PRESETS.length + GUARDRAIL_ATTACK_PRESETS.length} MAINNET TEST-LAB PRESETS VERIFIED.`
  );
}

main().catch((err) => {
  console.error("VERIFICATION FAILED:", err);
  process.exit(1);
});
