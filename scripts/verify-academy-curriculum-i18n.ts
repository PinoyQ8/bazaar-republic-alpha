/**
 * Verifies full Global 6 localization parity across the Bazaar Republic Academy
 * 4-Step Curriculum, New & Non-Pioneer module, and all 6 Pi Network lessons.
 * Run with: npx tsx scripts/verify-academy-curriculum-i18n.ts
 */
import assert from "node:assert/strict";
import { SUPPORTED_LOCALES } from "../lib/i18n/translations";
import { getLocalizedAcademyCurriculum } from "../lib/i18n/academyCurriculumI18n";
import {
  CANONICAL_MODULE_ORDER,
  TOTAL_ACADEMY_PHASES,
} from "../lib/governance/academyCurriculum";

const EXPECTED_TOPIC_IDS = [
  "mining",
  "security-circles",
  "kyc-mainnet-migration",
  "pi-node",
  "fireside",
  "datalab",
] as const;

async function main() {
  console.log("=== GLOBAL 6 ACADEMY CURRICULUM PARITY VERIFICATION ===");
  assert.equal(TOTAL_ACADEMY_PHASES, 4);

  for (const locale of SUPPORTED_LOCALES) {
    const pack = getLocalizedAcademyCurriculum(locale.code);

    // 1. All 4 canonical Academy steps
    assert.equal(pack.phases.length, 4, `${locale.code}: expected 4 phases`);
    assert.deepEqual(
      pack.phases.map((p) => p.moduleKey),
      [...CANONICAL_MODULE_ORDER],
      `${locale.code}: phase moduleKey order mismatch`
    );
    for (const p of pack.phases) {
      assert.ok(p.title.trim().length > 0, `${locale.code}.${p.moduleKey}: empty title`);
      assert.ok(p.taskSummary.trim().length > 0, `${locale.code}.${p.moduleKey}: empty taskSummary`);
      assert.ok(p.unlocksBenefit.trim().length > 0, `${locale.code}.${p.moduleKey}: empty unlocksBenefit`);
    }

    // 2. New & Non-Pioneer Module
    assert.equal(pack.newPioneerModule.onboardingSteps.length, 4, `${locale.code}: expected 4 onboarding steps`);
    assert.equal(
      pack.newPioneerModule.kycMigrationSummary.highlights.length,
      4,
      `${locale.code}: expected 4 KYC highlights`
    );
    assert.ok(pack.newPioneerModule.kycMigrationSummary.antiScamNote.trim().length > 0);

    // 3. All 6 Pi Network Curriculum lessons
    assert.equal(pack.curriculumLessons.length, 6, `${locale.code}: expected 6 curriculum lessons`);
    assert.deepEqual(
      pack.curriculumLessons.map((l) => l.id),
      [...EXPECTED_TOPIC_IDS],
      `${locale.code}: lesson IDs mismatch`
    );

    const kyc = pack.curriculumLessons.find((l) => l.id === "kyc-mainnet-migration");
    assert.ok(kyc, `${locale.code}: missing kyc-mainnet-migration lesson`);
    assert.equal(kyc.balanceComparison?.offChainPoints.length, 3);
    assert.equal(kyc.balanceComparison?.mainnetPoints.length, 3);
    assert.equal(kyc.kycPathways?.length, 2);
    assert.equal(kyc.kycStatuses?.length, 3);
    assert.equal(kyc.mainnetChecklist?.length, 7);
    assert.equal(kyc.antiScamWarning?.points.length, 2);

    // 4. All UI chrome labels non-empty
    for (const [k, v] of Object.entries(pack.ui)) {
      assert.ok(typeof v === "string" && v.trim().length > 0, `${locale.code}.ui.${k} empty`);
    }

    // 5. Gate guidance + layman helpers
    assert.ok(pack.getRoleLabel("GENESIS_ELDER").trim().length > 0);
    assert.ok(pack.getChamberLabel("MERCHANT").trim().length > 0);
    assert.ok(pack.getStepStatusLabel("CURRENT").trim().length > 0);
    assert.ok(
      pack.getGateGuidance({ completedCount: 1, isAuthenticated: true }).nextAction.trim().length > 0
    );

    console.log(
      `  [PASS] ${locale.shortLabel} (${locale.nativeName}) · 4 Steps · 4 Onboarding · 6 Lessons · 7-Step KYC Checklist`
    );
  }

  console.log("\nALL 6 GLOBAL LOCALES ACADEMY CURRICULUM VERIFIED.");
}

main().catch((err) => {
  console.error("VERIFICATION FAILED:", err);
  process.exit(1);
});
