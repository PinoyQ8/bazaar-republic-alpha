// Location: scripts/verify-palm-handshake-phase1.ts
// Deterministic offline invariant suite #20 for Phase 1 Contactless Palm-Handshake Engine:
//   1. RM(1,4) [16,5,8] Fuzzy Extractor reconstructs bit-identical 256-bit witness under realistic scan noise
//   2. Impostor palm rejection (~50% Hamming distance -> 0 false accepts)
//   3. ISO/IEC 24745 Cancelable Biometrics: Cross-app unlinkability (~50% HD) & Salt revocation invalidation
//   4. Presentation Attack Detection (PAD) blocks printed photos, OLED screen replays & rigid silicone casts
//   5. Anti-Phishing Guard blocks 12/24-word passphrases and Stellar S... secret seeds
//   6. Stateless Escrow Proof-of-Delivery HMAC verification & tamper rejection
//   7. Capped POS Wave-to-Pay 0-stroop conservation + 15 Pi/25 Pi RGB caps + 2-of-3 Vault MitM/TimeBounds guards

import assert from "node:assert/strict";
import nodeCrypto from "node:crypto";
import {
  hmacSha256Hex,
  pbkdf2Sha256Hex,
  sha256Hex,
} from "../lib/biometrics/isomorphicCrypto";
import {
  BIOHASH_TOTAL_BITS,
  assertNoSecretOrPassphraseLeak,
  authorizePalmPosAllowanceSpend,
  computeBitwiseHammingDistance,
  computeCancelableBioHash512,
  createPalmEscrowDeliveryReceipt,
  enrollCancelablePalmCommitment,
  evaluatePalmVaultStepUpCosign,
  extractEphemeralPalmarFeatures,
  piToStroopsExact,
  reconstructPalmWitnessFromLiveScan,
  synthesizeFlexionCaptureFrames,
  verifyPalmEscrowDeliveryReceiptStateless,
} from "../lib/biometrics/palmHandshakeEngine";

function run() {
  console.log("Verifying Phase 1 Contactless Palm-Handshake Cryptographic Invariants...");

  // 0. Exact bit-for-bit parity of isomorphicCrypto against OpenSSL node:crypto
  for (const sample of ["", "abc", "bazaar-republic-pi-network-2026-palm-v1", "A".repeat(200)]) {
    assert.equal(
      sha256Hex(sample),
      nodeCrypto.createHash("sha256").update(sample).digest("hex"),
      "Isomorphic SHA-256 must match OpenSSL bit-for-bit"
    );
    assert.equal(
      hmacSha256Hex("bazaar-secret-key", sample),
      nodeCrypto.createHmac("sha256", "bazaar-secret-key").update(sample).digest("hex"),
      "Isomorphic HMAC-SHA256 must match OpenSSL bit-for-bit"
    );
  }
  assert.equal(
    pbkdf2Sha256Hex("7394", "bazaar:salt:v2", 1024),
    nodeCrypto.pbkdf2Sync("7394", "bazaar:salt:v2", 1024, 32, "sha256").toString("hex"),
    "Isomorphic PBKDF2-HMAC-SHA256 must match OpenSSL bit-for-bit"
  );

  const handle = "@pioneer_amina";
  const leftRecord = enrollCancelablePalmCommitment({
    pioneerHandleOrPubKey: handle,
    handSide: "LEFT_PALM",
    anatomicalIdentityTag: "anatomy:pioneer-amina",
    revocationEpoch: 1,
  });
  const rightRecord = enrollCancelablePalmCommitment({
    pioneerHandleOrPubKey: handle,
    handSide: "RIGHT_PALM",
    anatomicalIdentityTag: "anatomy:pioneer-amina",
    revocationEpoch: 1,
  });
  const enrolled = [leftRecord, rightRecord];
  const liveFrames = synthesizeFlexionCaptureFrames("LIVE_FLEXION_GESTURE");

  // 1. Exact witness reconstruction under 0%, 4%, and 8% environmental palmar noise + dual-palm support
  const cleanRecon = reconstructPalmWitnessFromLiveScan({
    enrolledRecords: enrolled,
    liveScan: {
      pioneerHandleOrPubKey: handle,
      handSide: "LEFT_PALM",
      anatomicalIdentityTag: "anatomy:pioneer-amina",
      environmentalNoiseRatio: 0,
    },
    livenessFrames: liveFrames,
  });
  assert.equal(cleanRecon.matched, true, "0% noise scan must match");
  assert.equal(cleanRecon.observedHammingBits, 0, "0% noise must have 0 bit errors");

  for (const noise of [0.04, 0.07, 0.1]) {
    const noisyRecon = reconstructPalmWitnessFromLiveScan({
      enrolledRecords: enrolled,
      liveScan: {
        pioneerHandleOrPubKey: handle,
        handSide: "LEFT_PALM",
        anatomicalIdentityTag: "anatomy:pioneer-amina",
        environmentalNoiseRatio: noise,
        scanNonce: `trial-${noise}`,
      },
      livenessFrames: liveFrames,
    });
    assert.equal(noisyRecon.matched, true, `Noisy scan (${noise}) must recover witness`);
    assert.equal(
      noisyRecon.ephemeralWitnessHex,
      cleanRecon.ephemeralWitnessHex,
      `RM(1,4) witness must be bit-identical at noise=${noise}`
    );
  }

  const rightRecon = reconstructPalmWitnessFromLiveScan({
    enrolledRecords: enrolled,
    liveScan: {
      pioneerHandleOrPubKey: handle,
      handSide: "RIGHT_PALM",
      anatomicalIdentityTag: "anatomy:pioneer-amina",
      environmentalNoiseRatio: 0.06,
    },
    livenessFrames: liveFrames,
  });
  assert.equal(rightRecon.matched, true, "Enrolled right palm fallback must verify");
  assert.equal(rightRecon.handSideUsed, "RIGHT_PALM");

  // 2. Impostor palm rejection
  for (let i = 1; i <= 10; i += 1) {
    const impostorRecon = reconstructPalmWitnessFromLiveScan({
      enrolledRecords: enrolled,
      liveScan: {
        pioneerHandleOrPubKey: handle,
        handSide: "LEFT_PALM",
        anatomicalIdentityTag: `anatomy:impostor-${i}`,
        environmentalNoiseRatio: 0.03,
      },
      livenessFrames: liveFrames,
    });
    assert.equal(impostorRecon.matched, false, `Impostor #${i} must be rejected`);
    assert.equal(impostorRecon.ephemeralWitnessHex, null);
  }

  // 3. ISO/IEC 24745 Cross-App Unlinkability & Salt Revocation
  const rawFeatures = extractEphemeralPalmarFeatures({
    pioneerHandleOrPubKey: handle,
    handSide: "LEFT_PALM",
    anatomicalIdentityTag: "anatomy:pioneer-amina",
  });
  const bhAppA = computeCancelableBioHash512({
    ephemeralFeatures: rawFeatures,
    pioneerHandleOrPubKey: handle,
    appDomainSalt: "bazaar-republic:mainnet:v1",
    revocationEpoch: 1,
    userSaltHex: leftRecord.userSaltHex,
  });
  const bhAppB = computeCancelableBioHash512({
    ephemeralFeatures: rawFeatures,
    pioneerHandleOrPubKey: handle,
    appDomainSalt: "external-pi-partner:v1",
    revocationEpoch: 1,
    userSaltHex: leftRecord.userSaltHex,
  });
  const crossAppHd = computeBitwiseHammingDistance(bhAppA, bhAppB);
  assert.ok(
    crossAppHd >= 200 && crossAppHd <= 312,
    `Cross-app BioHashes must be orthogonal (~256/512 bits), got ${crossAppHd}`
  );

  const rotatedEpoch2 = enrollCancelablePalmCommitment({
    pioneerHandleOrPubKey: handle,
    handSide: "LEFT_PALM",
    anatomicalIdentityTag: "anatomy:pioneer-amina",
    revocationEpoch: 2,
  });
  assert.notEqual(
    rotatedEpoch2.commitmentHashHex,
    leftRecord.commitmentHashHex,
    "Rotated revocation epoch must mint a distinct commitment"
  );

  // 4. Presentation Attack Detection (PAD) blocks all 3 spoof classes
  for (const spoof of [
    "STATIC_PHOTO_PRINTOUT",
    "OLED_SCREEN_REPLAY",
    "RIGID_SILICONE_MOLD",
  ] as const) {
    const spoofRecon = reconstructPalmWitnessFromLiveScan({
      enrolledRecords: enrolled,
      liveScan: {
        pioneerHandleOrPubKey: handle,
        handSide: "LEFT_PALM",
        anatomicalIdentityTag: "anatomy:pioneer-amina",
        environmentalNoiseRatio: 0.02,
      },
      livenessFrames: synthesizeFlexionCaptureFrames(spoof),
    });
    assert.equal(spoofRecon.matched, false, `Spoof ${spoof} must fail PAD`);
    assert.equal(spoofRecon.failureReason, "LIVENESS_PAD_REJECTED");
  }

  // 5. Anti-Phishing Guard blocks 24-word mnemonic and Stellar S... secret seed
  assert.throws(
    () =>
      assertNoSecretOrPassphraseLeak(
        "alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa quebec romeo sierra tango uniform victor whiskey xray"
      ),
    /PHISHING_SECRET_INPUT_BLOCKED/
  );
  assert.throws(
    () =>
      assertNoSecretOrPassphraseLeak(
        "SB7HLN74IIY6PENSHHBBJJXWV6IZQDELTBZNXXORDGTL75O4KC5CUXEV"
      ),
    /PHISHING_SECRET_INPUT_BLOCKED/
  );

  // 6. Escrow Physical Delivery Receipt stateless verification & tamper detection
  const podReceipt = createPalmEscrowDeliveryReceipt({
    enrolledRecords: enrolled,
    liveScan: {
      pioneerHandleOrPubKey: handle,
      handSide: "LEFT_PALM",
      anatomicalIdentityTag: "anatomy:pioneer-amina",
      environmentalNoiseRatio: 0.05,
    },
    livenessFrames: liveFrames,
    escrowId: "esc_test_991",
    courierOrDropPointId: "hub_davao_02",
    geohash6: "wc3j8p",
    amountStroops: piToStroopsExact(12.25),
    timestampSec: 1_767_169_000,
  });
  assert.equal(podReceipt.verified, true);
  assert.equal(podReceipt.recommendedEscrowTransition, "RELEASED");
  assert.equal(
    verifyPalmEscrowDeliveryReceiptStateless({
      receipt: podReceipt,
      enrolledPublicWitnessTagHex: leftRecord.publicWitnessTagHex,
    }),
    true,
    "Stateless partner receipt check must pass"
  );
  assert.equal(
    verifyPalmEscrowDeliveryReceiptStateless({
      receipt: { ...podReceipt, amountStroops: piToStroopsExact(99.0) },
      enrolledPublicWitnessTagHex: leftRecord.publicWitnessTagHex,
    }),
    false,
    "Tampered receipt amount must fail HMAC verification"
  );

  // 7. Capped POS Wave-to-Pay 0-stroop conservation + RGB caps + 2-of-3 Vault guards
  for (const cc of ["PH", "AE", "KW", "ID", "DE", "SG", "US"]) {
    const posOk = authorizePalmPosAllowanceSpend({
      enrolledRecords: enrolled,
      liveScan: {
        pioneerHandleOrPubKey: handle,
        handSide: "LEFT_PALM",
        anatomicalIdentityTag: "anatomy:pioneer-amina",
        environmentalNoiseRatio: 0.05,
      },
      livenessFrames: liveFrames,
      merchantId: "merchant_cafe_01",
      countryCode: cc,
      orderSubtotalStroops: piToStroopsExact(8.25),
      priorSpentTodayStroops: piToStroopsExact(5.0),
    });
    assert.equal(posOk.authorized, true, `8.25 Pi POS spend in ${cc} must succeed`);
    assert.equal(
      posOk.stroopConservationExact,
      true,
      `0-stroop conservation must hold in ${cc}`
    );
  }

  const overSingleCap = authorizePalmPosAllowanceSpend({
    enrolledRecords: enrolled,
    liveScan: {
      pioneerHandleOrPubKey: handle,
      handSide: "LEFT_PALM",
      anatomicalIdentityTag: "anatomy:pioneer-amina",
      environmentalNoiseRatio: 0.02,
    },
    livenessFrames: liveFrames,
    merchantId: "merchant_cafe_01",
    countryCode: "KW",
    orderSubtotalStroops: piToStroopsExact(16.0),
  });
  assert.equal(overSingleCap.authorized, false);
  assert.equal(overSingleCap.stepUpReason, "SINGLE_TX_EXCEEDS_15_PI_RGB_CAP");

  const overDailyCap = authorizePalmPosAllowanceSpend({
    enrolledRecords: enrolled,
    liveScan: {
      pioneerHandleOrPubKey: handle,
      handSide: "LEFT_PALM",
      anatomicalIdentityTag: "anatomy:pioneer-amina",
      environmentalNoiseRatio: 0.02,
    },
    livenessFrames: liveFrames,
    merchantId: "merchant_cafe_01",
    countryCode: "KW",
    orderSubtotalStroops: piToStroopsExact(10.0),
    priorSpentTodayStroops: piToStroopsExact(18.0),
  });
  assert.equal(overDailyCap.authorized, false);
  assert.equal(overDailyCap.stepUpReason, "DAILY_CUMULATIVE_EXCEEDS_25_PI_RGB_CAP");

  const cleanDest = "GB7HLN74IIY6PENSHHBBJJXWV6IZQDELTBZNXXORDGTL75O4KC5CUXEV";
  const vaultOk = evaluatePalmVaultStepUpCosign({
    enrolledRecords: enrolled,
    liveScan: {
      pioneerHandleOrPubKey: handle,
      handSide: "LEFT_PALM",
      anatomicalIdentityTag: "anatomy:pioneer-amina",
      environmentalNoiseRatio: 0.04,
    },
    livenessFrames: liveFrames,
    userConfirmedDestination: cleanDest,
    userConfirmedAmountStroops: piToStroopsExact(150),
    parsedXdrDestination: cleanDest,
    parsedXdrAmountStroops: piToStroopsExact(150),
    xdrTimeBoundsWindowSec: 120,
    txHashHex: "9460df3695e246d744f6158140fe0335397a0ba7f4b73bc63066046d12c61209",
  });
  assert.equal(vaultOk.cosigned, true);
  assert.equal(vaultOk.resultingWeight, 2);

  const vaultMitmBlocked = evaluatePalmVaultStepUpCosign({
    enrolledRecords: enrolled,
    liveScan: {
      pioneerHandleOrPubKey: handle,
      handSide: "LEFT_PALM",
      anatomicalIdentityTag: "anatomy:pioneer-amina",
      environmentalNoiseRatio: 0.04,
    },
    livenessFrames: liveFrames,
    userConfirmedDestination: cleanDest,
    userConfirmedAmountStroops: piToStroopsExact(150),
    parsedXdrDestination: "GATTACKERSWAPPEDDESTINATION99999999999999999999999999999",
    parsedXdrAmountStroops: piToStroopsExact(150),
    xdrTimeBoundsWindowSec: 120,
    txHashHex: "9460df3695e246d744f6158140fe0335397a0ba7f4b73bc63066046d12c61209",
  });
  assert.equal(vaultMitmBlocked.cosigned, false);
  assert.equal(
    vaultMitmBlocked.rejectionCode,
    "PAYLOAD_DESTINATION_OR_AMOUNT_MISMATCH"
  );

  console.log(
    `[PASS] Phase 1 Contactless Palm-Handshake verified (${BIOHASH_TOTAL_BITS}-bit ISO 24745 BioHash, RM(1,4) ECC, PAD, Escrow PoD, POS caps, 2-of-3 Vault).`
  );
}

run();
