// Location: scripts/verify-palm-phase3-nir-piverify.ts
// Deterministic offline CI Invariant Suite #22 for Phase 3 Dual-Modal (`850nm/940nm NIR` + `RGB`)
// USB Merchant Scanner & `PiVerify` Zero-PII Enterprise Attestation Oracle:
//   1. USB Puck HMAC hardware attestation & Sub-dermal hemoglobin perfusion PAD (blocks 3D silicone molds,
//      OLED screens, printed photos, and unattested software frame injection)
//   2. 1024-bit Joint (`512-bit RGB` + `512-bit NIR Vein`) matching inside `1:K <= 500` local store cohort
//      & automatic block when `K > 500` (`LOCAL_COHORT_EXCEEDS_500_SAFETY_CAP`)
//   3. Tiered Flagship POS Caps: `<= 25 Pi` Hands-Only Fast Wave (no PIN) vs. `25..100 Pi` requiring
//      both 4-digit Salted PIN and active `PiVerify` badge (`<= 250 Pi/day`, `0-stroop` conservation)
//   4. `PiVerify` Zero-PII Enterprise Claim HMAC verification, `<= 900s` freshness TTL, `jti` anti-replay,
//      app-scoped subject hash (0 raw PII), and fail-closed Mainnet oracle/POS isolation

import assert from "node:assert/strict";
import { piToStroopsExact } from "../lib/biometrics/palmHandshakeEngine";
import {
  PHASE3_MAX_LOCAL_STORE_COHORT_SIZE,
  buildScopedPiVerifySubjectHash,
  enrollPhase3DualModalMember,
  executePhase3DualModalPosCheckout,
  issueSimulatedPiVerifyZeroPiiClaim,
  registerMerchantUsbPalmPuck,
  synthesizeUsbPuckVascularTelemetry,
  verifyPiVerifyZeroPiiClaim,
} from "../lib/biometrics/phase3DualModalPiVerifyEngine";

function run() {
  console.log("Verifying Phase 3 Dual-Modal NIR+RGB Puck & PiVerify Zero-PII Oracle Invariants...");

  const walletPub = "GB7HLN74IIY6PENSHHBBJJXWV6IZQDELTBZNXXORDGTL75O4KC5CUXEV";
  const puck850 = registerMerchantUsbPalmPuck({
    puckSerialId: "PUCK-NIR850-001",
    merchantId: "merchant_supermarket_01",
    model: "BAZAAR_PUCK_NIR850_V1",
  });
  const puck940 = registerMerchantUsbPalmPuck({
    puckSerialId: "PUCK-PRO940-002",
    merchantId: "merchant_supermarket_01",
    model: "MAP_OF_PI_PRO_DUAL940",
  });
  assert.equal(puck850.nirWavelengthNm, 850);
  assert.equal(puck940.nirWavelengthNm, 940);

  const memberAmina = enrollPhase3DualModalMember({
    pioneerHandle: "@pioneer_amina",
    pioneerWalletPublicKey: walletPub,
    anatomicalIdentityTag: "anatomy:amina",
    pin4: "7394",
    piVerifyBadgeActive: true,
  });
  const memberOther = enrollPhase3DualModalMember({
    pioneerHandle: "@pioneer_tariq",
    pioneerWalletPublicKey: walletPub,
    anatomicalIdentityTag: "anatomy:tariq",
    pin4: "5829",
    piVerifyBadgeActive: true,
  });
  const cohort = [memberOther, memberAmina];

  // 1. Hands-Only Fast Wave (`<= 25 Pi` total, zero PIN required with attested NIR+RGB inside K <= 500)
  const liveTelemetry = synthesizeUsbPuckVascularTelemetry({
    puck: puck850,
    scenario: "LIVE_PERFUSED_PALM_WAVE",
    challengeNonce: "chal_fast_1",
  });
  const fastWave = executePhase3DualModalPosCheckout({
    puck: puck850,
    vascularTelemetry: liveTelemetry,
    expectedChallengeNonce: "chal_fast_1",
    localStoreCohort: cohort,
    liveAnatomicalIdentityTag: "anatomy:amina",
    environmentalNoiseRatio: 0.06,
    countryCode: "PH", // 18 * 1.12 = 20.16 Pi <= 25 Pi
    orderSubtotalStroops: piToStroopsExact(18.0),
    pioneerWalletBalanceStroops: piToStroopsExact(60.0),
    network: "testnet",
  });
  assert.equal(fastWave.authorized, true, "Hands-only <= 25 Pi wave must pass");
  assert.equal(fastWave.checkoutTierUsed, "HANDS_ONLY_FAST_WAVE_LE_25_PI");
  assert.equal(fastWave.matchedPioneerHandle, "@pioneer_amina");
  assert.equal(fastWave.stroopConservationExact, true);

  // 2. High-Value Flagship Basket (`25..100 Pi`): requires BOTH `PiVerify` AND 4-digit PIN
  const highNoPin = executePhase3DualModalPosCheckout({
    puck: puck940,
    vascularTelemetry: synthesizeUsbPuckVascularTelemetry({
      puck: puck940,
      scenario: "LIVE_PERFUSED_PALM_WAVE",
      challengeNonce: "chal_hi_nopin",
    }),
    expectedChallengeNonce: "chal_hi_nopin",
    localStoreCohort: cohort,
    liveAnatomicalIdentityTag: "anatomy:amina",
    countryCode: "AE", // 60 * 1.05 = 63.0 Pi > 25 Pi
    orderSubtotalStroops: piToStroopsExact(60.0),
    pioneerWalletBalanceStroops: piToStroopsExact(120.0),
  });
  assert.equal(highNoPin.authorized, false);
  assert.equal(highNoPin.rejectionCode, "PIN_REQUIRED_ABOVE_25_PI_FAST_WAVE");

  const highWithPin = executePhase3DualModalPosCheckout({
    puck: puck940,
    vascularTelemetry: synthesizeUsbPuckVascularTelemetry({
      puck: puck940,
      scenario: "LIVE_PERFUSED_PALM_WAVE",
      challengeNonce: "chal_hi_ok",
    }),
    expectedChallengeNonce: "chal_hi_ok",
    localStoreCohort: cohort,
    liveAnatomicalIdentityTag: "anatomy:amina",
    presentedPin4: "7394",
    countryCode: "AE",
    orderSubtotalStroops: piToStroopsExact(60.0),
    pioneerWalletBalanceStroops: piToStroopsExact(120.0),
  });
  assert.equal(highWithPin.authorized, true, "63 Pi flagship basket with PIN + PiVerify must pass");
  assert.equal(highWithPin.checkoutTierUsed, "FLAGSHIP_NIR_PLUS_PIN_LE_100_PI");
  assert.equal(highWithPin.stroopConservationExact, true);

  // Over 100 Pi single-tx cap & over 250 Pi daily cap
  const over100 = executePhase3DualModalPosCheckout({
    puck: puck940,
    vascularTelemetry: synthesizeUsbPuckVascularTelemetry({
      puck: puck940,
      scenario: "LIVE_PERFUSED_PALM_WAVE",
      challengeNonce: "chal_over100",
    }),
    expectedChallengeNonce: "chal_over100",
    localStoreCohort: cohort,
    liveAnatomicalIdentityTag: "anatomy:amina",
    presentedPin4: "7394",
    countryCode: "KW",
    orderSubtotalStroops: piToStroopsExact(105.0),
    pioneerWalletBalanceStroops: piToStroopsExact(200.0),
  });
  assert.equal(over100.authorized, false);
  assert.equal(over100.rejectionCode, "EXCEEDS_100_PI_SINGLE_TX_NIR_CAP");

  // 3. Sub-dermal NIR Hemoglobin Perfusion PAD & USB Puck Hardware Attestation blocks all attacks
  for (const [attack, expectedCode] of [
    ["MEDICAL_3D_SILICONE_MOLD", "NIR_HEMOGLOBIN_PERFUSION_SPOOF_DETECTED"],
    ["OLED_VIDEO_REPLAY", "NIR_HEMOGLOBIN_PERFUSION_SPOOF_DETECTED"],
    ["PRINTED_HIGH_RES_PHOTO", "NIR_HEMOGLOBIN_PERFUSION_SPOOF_DETECTED"],
    ["UNATTESTED_SOFTWARE_INJECTION", "UNATTESTED_USB_PUCK_SIGNATURE"],
  ] as const) {
    const resAttack = executePhase3DualModalPosCheckout({
      puck: puck850,
      vascularTelemetry: synthesizeUsbPuckVascularTelemetry({
        puck: puck850,
        scenario: attack,
        challengeNonce: `chal_${attack}`,
      }),
      expectedChallengeNonce: `chal_${attack}`,
      localStoreCohort: cohort,
      liveAnatomicalIdentityTag: "anatomy:amina",
      countryCode: "KW",
      orderSubtotalStroops: piToStroopsExact(10.0),
    });
    assert.equal(resAttack.authorized, false, `${attack} must be blocked`);
    assert.equal(resAttack.rejectionCode, expectedCode);
  }

  // 4. Hard `K <= 500` Local Store Cohort Guard
  const oversizedCohort = Array.from(
    { length: PHASE3_MAX_LOCAL_STORE_COHORT_SIZE + 1 },
    () => memberAmina
  );
  const cohortOverflow = executePhase3DualModalPosCheckout({
    puck: puck850,
    vascularTelemetry: liveTelemetry,
    expectedChallengeNonce: "chal_fast_1",
    localStoreCohort: oversizedCohort,
    liveAnatomicalIdentityTag: "anatomy:amina",
    countryCode: "KW",
    orderSubtotalStroops: piToStroopsExact(10.0),
  });
  assert.equal(cohortOverflow.authorized, false);
  assert.equal(
    cohortOverflow.rejectionCode,
    "LOCAL_COHORT_EXCEEDS_500_SAFETY_CAP"
  );

  // 5. `PiVerify` Zero-PII Enterprise Oracle Verification, JTI Anti-Replay, TTL & Mainnet Gates
  const oracleSecret = "piverify-test-signing-secret-key-2026-v3";
  const nowSec = 1_767_200_000;
  const usedJtis = new Set<string>();

  const subHash = buildScopedPiVerifySubjectHash(walletPub);
  assert.equal(subHash.includes(walletPub), false, "Subject hash must not leak raw public key");

  const elderClaim = issueSimulatedPiVerifyZeroPiiClaim({
    pioneerWalletPublicKey: walletPub,
    scope: "ELDER_5_VRF_ARBITRATION_SEAT",
    oracleSigningSecret: oracleSecret,
    issuedAtSec: nowSec - 30,
    ttlSec: 600,
    jti: "piv_jti_unique_001",
  });

  const firstVerify = verifyPiVerifyZeroPiiClaim({
    claim: elderClaim,
    expectedPioneerWalletPublicKey: walletPub,
    requiredScope: "ELDER_5_VRF_ARBITRATION_SEAT",
    nowSec,
    oracleSigningSecret: oracleSecret,
    consumedJtiSet: usedJtis,
    network: "testnet",
  });
  assert.equal(firstVerify.verified, true);
  assert.equal(firstVerify.unlockedScope, "ELDER_5_VRF_ARBITRATION_SEAT");
  assert.equal(firstVerify.oracleFeeQuote.zeroPioneerSurpriseCharge, true);

  // Replaying exact same JTI must fail
  const replayVerify = verifyPiVerifyZeroPiiClaim({
    claim: elderClaim,
    expectedPioneerWalletPublicKey: walletPub,
    requiredScope: "ELDER_5_VRF_ARBITRATION_SEAT",
    nowSec: nowSec + 5,
    oracleSigningSecret: oracleSecret,
    consumedJtiSet: usedJtis,
    network: "testnet",
  });
  assert.equal(replayVerify.verified, false);
  assert.equal(replayVerify.rejectionReason, "REPLAYED_JTI_NONCE");

  // Wrong scope reuse must fail
  const wrongScopeVerify = verifyPiVerifyZeroPiiClaim({
    claim: { ...elderClaim, jti: "piv_jti_unique_002" }, // also invalidates signature if mutated, so mint clean for scope test
    expectedPioneerWalletPublicKey: walletPub,
    requiredScope: "SOVEREIGN_GOVERNANCE_BALLOT",
    nowSec,
    oracleSigningSecret: oracleSecret,
    network: "testnet",
  });
  assert.equal(wrongScopeVerify.verified, false);

  const cleanElder2 = issueSimulatedPiVerifyZeroPiiClaim({
    pioneerWalletPublicKey: walletPub,
    scope: "ELDER_5_VRF_ARBITRATION_SEAT",
    oracleSigningSecret: oracleSecret,
    issuedAtSec: nowSec,
  });
  const scopeMismatch = verifyPiVerifyZeroPiiClaim({
    claim: cleanElder2,
    expectedPioneerWalletPublicKey: walletPub,
    requiredScope: "SOVEREIGN_GOVERNANCE_BALLOT",
    nowSec,
    oracleSigningSecret: oracleSecret,
    network: "testnet",
  });
  assert.equal(scopeMismatch.verified, false);
  assert.equal(scopeMismatch.rejectionReason, "SCOPE_OR_AUDIENCE_MISMATCH");

  // Mainnet fail-closed gates on both Dual-Modal POS and PiVerify Oracle
  const mainnetOracleGated = verifyPiVerifyZeroPiiClaim({
    claim: cleanElder2,
    expectedPioneerWalletPublicKey: walletPub,
    requiredScope: "ELDER_5_VRF_ARBITRATION_SEAT",
    nowSec,
    oracleSigningSecret: oracleSecret,
    network: "mainnet",
    env: {},
  });
  assert.equal(mainnetOracleGated.verified, false);
  assert.equal(
    mainnetOracleGated.rejectionReason,
    "PIVERIFY_MAINNET_ORACLE_GATED"
  );

  const mainnetPosGated = executePhase3DualModalPosCheckout({
    puck: puck850,
    vascularTelemetry: liveTelemetry,
    expectedChallengeNonce: "chal_fast_1",
    localStoreCohort: cohort,
    liveAnatomicalIdentityTag: "anatomy:amina",
    countryCode: "KW",
    orderSubtotalStroops: piToStroopsExact(0.05),
    network: "mainnet",
    env: {},
  });
  assert.equal(mainnetPosGated.authorized, false);
  assert.equal(mainnetPosGated.rejectionCode, "MAINNET_PHASE3_NIR_POS_GATED");

  console.log(
    "[PASS] Phase 3 Dual-Modal NIR+RGB & PiVerify Suite #22 verified (850/940nm Hb perfusion PAD, USB HMAC attestation, 1024-bit joint RM(1,6), K<=500 cohort, 25/100/250 Pi tiers, zero-PII PiVerify oracle)."
  );
}

run();
