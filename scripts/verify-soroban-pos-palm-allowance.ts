// Location: scripts/verify-soroban-pos-palm-allowance.ts
// Deterministic offline CI Invariant Suite #21 for Phase 2 Soroban POS Palm Allowance Engine:
//   1. 1:1 `@username` & 4-char `storeShortCode` lookup + Salted PBKDF2 4-digit PIN + RM(1,6) Palm Wave
//   2. Weak 4-digit PIN block (`0000`, `1234`, `9999`) & 3-strike 15-minute brute-force lockout
//   3. Monotonic Soroban `spendNonce` anti-replay & `orderIdempotencyKey` retry deduplication
//   4. Protocol 28 `0.49 Pi` Base-Reserve `footprintGuard` pre-check (blocks 1.98 Pi reserve traps)
//   5. Rolling UTC-day spend accumulation, automatic next-day UTC rollover, 1-tap revocation & epoch rotation
//   6. Fail-closed Mainnet isolation (`MAINNET_PALM_ALLOWANCE_GATED` & `MISSING_MAINNET_CONTRACT_OVERRIDE`)

import assert from "node:assert/strict";
import {
  piToStroopsExact,
  synthesizeFlexionCaptureFrames,
} from "../lib/biometrics/palmHandshakeEngine";
import {
  POS_PIN_LOCKOUT_DURATION_MS,
  computeProtocol28MinRequiredBalanceStroops,
  enrollSorobanPosPalmAllowance,
  executeSorobanPalmPosSpend,
  revokeSorobanPosPalmAllowance,
  rotateSorobanPosPalmEpoch,
  validateFourDigitPosPin,
} from "../lib/biometrics/sorobanPosAllowanceEngine";

function run() {
  console.log("Verifying Phase 2 Soroban Capped POS Allowance & 4-Digit PIN Invariants...");

  const baseTs = Date.UTC(2026, 11, 31, 10, 0, 0);
  const walletPub = "GB7HLN74IIY6PENSHHBBJJXWV6IZQDELTBZNXXORDGTL75O4KC5CUXEV";
  const liveFrames = synthesizeFlexionCaptureFrames("LIVE_FLEXION_GESTURE");

  // 1. Weak & malformed 4-digit PIN rejection
  assert.equal(validateFourDigitPosPin("0000").valid, false);
  assert.equal(validateFourDigitPosPin("1234").valid, false);
  assert.equal(validateFourDigitPosPin("9999").valid, false);
  assert.equal(validateFourDigitPosPin("73a4").valid, false);
  assert.equal(validateFourDigitPosPin("7394").valid, true);

  assert.throws(
    () =>
      enrollSorobanPosPalmAllowance({
        pioneerHandle: "@pioneer_amina",
        pioneerWalletPublicKey: walletPub,
        anatomicalIdentityTag: "anatomy:amina",
        pin4: "1234",
      }),
    /WEAK_OR_MALFORMED_4_DIGIT_PIN/
  );

  // 2. Enrollment + 1:1 @username & 4-char storeShortCode checkout + 0-stroop conservation
  let allowance = enrollSorobanPosPalmAllowance({
    pioneerHandle: "@Pioneer_Amina",
    pioneerWalletPublicKey: walletPub,
    anatomicalIdentityTag: "anatomy:amina",
    pin4: "7394",
    network: "testnet",
    nowMs: baseTs,
  });
  assert.equal(allowance.storeShortCode.length, 4);
  assert.equal(allowance.nextSpendNonce, 1);

  // Wrong 1:1 handle must fail without burning PIN strikes
  const badLookup = executeSorobanPalmPosSpend({
    allowance,
    presentedLookupToken: "@wrong_pioneer",
    presentedPin4: "7394",
    liveScan: {
      pioneerHandleOrPubKey: "@pioneer_amina",
      handSide: "LEFT_PALM",
      anatomicalIdentityTag: "anatomy:amina",
      environmentalNoiseRatio: 0.05,
    },
    livenessFrames: liveFrames,
    merchantId: "merchant_cafe_01",
    countryCode: "PH",
    orderSubtotalStroops: piToStroopsExact(5.0),
    orderIdempotencyKey: "idem_bad_lookup",
    nowMs: baseTs + 1000,
  });
  assert.equal(badLookup.authorized, false);
  assert.equal(badLookup.rejectionCode, "LOOKUP_1_TO_1_HANDLE_MISMATCH");

  // Valid spend using 4-char storeShortCode + Right Palm + noisy scan
  const spend1 = executeSorobanPalmPosSpend({
    allowance,
    presentedLookupToken: allowance.storeShortCode,
    presentedPin4: "7394",
    liveScan: {
      pioneerHandleOrPubKey: "@pioneer_amina",
      handSide: "RIGHT_PALM",
      anatomicalIdentityTag: "anatomy:amina",
      environmentalNoiseRatio: 0.06,
      scanNonce: "pos-1",
    },
    livenessFrames: liveFrames,
    merchantId: "merchant_cafe_01",
    countryCode: "PH", // 12% VAT -> 6.0 * 1.12 = 6.72 Pi
    orderSubtotalStroops: piToStroopsExact(6.0),
    orderIdempotencyKey: "idem_order_1",
    pioneerWalletBalanceStroops: piToStroopsExact(20.0),
    pioneerWalletSubentryCount: 2,
    expectedSpendNonce: 1,
    nowMs: baseTs + 2000,
  });
  assert.equal(spend1.authorized, true, "ShortCode + PIN + Right Palm must authorize");
  assert.equal(spend1.receipt?.stroopConservationExact, true);
  assert.equal(spend1.receipt?.spendNonce, 1);
  assert.equal(spend1.updatedAllowance.nextSpendNonce, 2);
  allowance = spend1.updatedAllowance;

  // 3. Idempotent POS retry (zero double-charge) & Monotonic Nonce Anti-Replay
  const retrySpend1 = executeSorobanPalmPosSpend({
    allowance,
    presentedLookupToken: "@pioneer_amina",
    presentedPin4: "7394",
    liveScan: {
      pioneerHandleOrPubKey: "@pioneer_amina",
      handSide: "LEFT_PALM",
      anatomicalIdentityTag: "anatomy:amina",
    },
    livenessFrames: liveFrames,
    merchantId: "merchant_cafe_01",
    countryCode: "PH",
    orderSubtotalStroops: piToStroopsExact(6.0),
    orderIdempotencyKey: "idem_order_1",
    nowMs: baseTs + 3000,
  });
  assert.equal(retrySpend1.authorized, true);
  assert.equal(retrySpend1.idempotentReplay, true);
  assert.equal(
    retrySpend1.updatedAllowance.spentInCurrentUtcDayStroops,
    allowance.spentInCurrentUtcDayStroops,
    "Idempotent retry must not double-debit daily allowance"
  );

  const replayedNonce = executeSorobanPalmPosSpend({
    allowance,
    presentedLookupToken: "@pioneer_amina",
    presentedPin4: "7394",
    liveScan: {
      pioneerHandleOrPubKey: "@pioneer_amina",
      handSide: "LEFT_PALM",
      anatomicalIdentityTag: "anatomy:amina",
    },
    livenessFrames: liveFrames,
    merchantId: "merchant_cafe_01",
    countryCode: "PH",
    orderSubtotalStroops: piToStroopsExact(2.0),
    orderIdempotencyKey: "idem_order_stale_nonce",
    expectedSpendNonce: 1, // Stale nonce! Current is 2
    nowMs: baseTs + 4000,
  });
  assert.equal(replayedNonce.authorized, false);
  assert.equal(replayedNonce.rejectionCode, "REPLAYED_OR_OUT_OF_ORDER_NONCE");

  // 4. Protocol 28 `0.49 Pi` Base-Reserve `footprintGuard` check
  const reserveCalc = computeProtocol28MinRequiredBalanceStroops({
    subentryCount: 2, // (2 + 2) * 0.49 Pi = 1.96 Pi reserve floor + 0.02 Pi fee = 1.98 Pi
    spendAmountStroops: piToStroopsExact(5.0),
  });
  assert.equal(reserveCalc.reserveFloorStroops, piToStroopsExact(1.96));
  assert.equal(reserveCalc.minRequiredTotalBalanceStroops, piToStroopsExact(6.98));

  const trappedReserve = executeSorobanPalmPosSpend({
    allowance,
    presentedLookupToken: "@pioneer_amina",
    presentedPin4: "7394",
    liveScan: {
      pioneerHandleOrPubKey: "@pioneer_amina",
      handSide: "LEFT_PALM",
      anatomicalIdentityTag: "anatomy:amina",
    },
    livenessFrames: liveFrames,
    merchantId: "merchant_cafe_01",
    countryCode: "KW", // 0% indirect tax -> 5.0 Pi total
    orderSubtotalStroops: piToStroopsExact(5.0),
    orderIdempotencyKey: "idem_reserve_trap",
    pioneerWalletBalanceStroops: piToStroopsExact(6.95), // Leaves < 1.98 Pi floor!
    pioneerWalletSubentryCount: 2,
    nowMs: baseTs + 5000,
  });
  assert.equal(trappedReserve.authorized, false);
  assert.equal(
    trappedReserve.rejectionCode,
    "FOOTPRINT_GUARD_RESERVE_FLOOR_TRAP"
  );

  // 5. 3-Strike PIN Brute-Force Lockout (15-minute cooldown) & Recovery after cooldown
  let strikeState = allowance;
  for (let s = 1; s <= 3; s += 1) {
    const wrongPin = executeSorobanPalmPosSpend({
      allowance: strikeState,
      presentedLookupToken: "@pioneer_amina",
      presentedPin4: "8182",
      liveScan: {
        pioneerHandleOrPubKey: "@pioneer_amina",
        handSide: "LEFT_PALM",
        anatomicalIdentityTag: "anatomy:amina",
      },
      livenessFrames: liveFrames,
      merchantId: "merchant_cafe_01",
      countryCode: "KW",
      orderSubtotalStroops: piToStroopsExact(2.0),
      orderIdempotencyKey: `idem_bad_pin_${s}`,
      nowMs: baseTs + 10_000 + s * 100,
    });
    assert.equal(wrongPin.authorized, false);
    assert.equal(
      wrongPin.rejectionCode,
      s < 3 ? "INVALID_4_DIGIT_POS_PIN" : "PIN_LOCKOUT_ACTIVE_USE_QR_FALLBACK"
    );
    strikeState = wrongPin.updatedAllowance;
  }

  // Even the CORRECT PIN + valid palm is blocked during the 15-minute lockout window
  const duringLockout = executeSorobanPalmPosSpend({
    allowance: strikeState,
    presentedLookupToken: "@pioneer_amina",
    presentedPin4: "7394",
    liveScan: {
      pioneerHandleOrPubKey: "@pioneer_amina",
      handSide: "LEFT_PALM",
      anatomicalIdentityTag: "anatomy:amina",
    },
    livenessFrames: liveFrames,
    merchantId: "merchant_cafe_01",
    countryCode: "KW",
    orderSubtotalStroops: piToStroopsExact(2.0),
    orderIdempotencyKey: "idem_during_lockout",
    nowMs: baseTs + 60_000,
  });
  assert.equal(duringLockout.authorized, false);
  assert.equal(
    duringLockout.rejectionCode,
    "PIN_LOCKOUT_ACTIVE_USE_QR_FALLBACK"
  );

  // After 15m + 1s cooldown AND on the next UTC day, daily spend resets to 0 and PIN works again
  const nextUtcDayMs = baseTs + POS_PIN_LOCKOUT_DURATION_MS + 24 * 60 * 60 * 1000;
  const afterCooldownNextDay = executeSorobanPalmPosSpend({
    allowance: strikeState,
    presentedLookupToken: "@pioneer_amina",
    presentedPin4: "7394",
    liveScan: {
      pioneerHandleOrPubKey: "@pioneer_amina",
      handSide: "LEFT_PALM",
      anatomicalIdentityTag: "anatomy:amina",
    },
    livenessFrames: liveFrames,
    merchantId: "merchant_cafe_01",
    countryCode: "KW",
    orderSubtotalStroops: piToStroopsExact(14.5),
    orderIdempotencyKey: "idem_next_utc_day",
    pioneerWalletBalanceStroops: piToStroopsExact(30.0),
    nowMs: nextUtcDayMs,
  });
  assert.equal(afterCooldownNextDay.authorized, true);
  assert.equal(
    afterCooldownNextDay.updatedAllowance.spentInCurrentUtcDayStroops,
    piToStroopsExact(14.5),
    "Next UTC day must reset prior day's cumulative spend"
  );

  // 6. Epoch Salt Rotation + 1-Tap Revocation + Fail-Closed Mainnet Isolation
  const rotated = rotateSorobanPosPalmEpoch({
    record: afterCooldownNextDay.updatedAllowance,
    anatomicalIdentityTag: "anatomy:amina",
    newPin4: "5927",
    nowMs: nextUtcDayMs + 1000,
  });
  assert.equal(rotated.revocationEpoch, 2);

  const revoked = revokeSorobanPosPalmAllowance(rotated, nextUtcDayMs + 2000);
  const spendAfterRevoke = executeSorobanPalmPosSpend({
    allowance: revoked,
    presentedLookupToken: "@pioneer_amina",
    presentedPin4: "5927",
    liveScan: {
      pioneerHandleOrPubKey: "@pioneer_amina",
      handSide: "LEFT_PALM",
      anatomicalIdentityTag: "anatomy:amina",
    },
    livenessFrames: liveFrames,
    merchantId: "merchant_cafe_01",
    countryCode: "KW",
    orderSubtotalStroops: piToStroopsExact(2.0),
    orderIdempotencyKey: "idem_revoked",
    nowMs: nextUtcDayMs + 3000,
  });
  assert.equal(spendAfterRevoke.authorized, false);
  assert.equal(
    spendAfterRevoke.rejectionCode,
    "ALLOWANCE_REVOKED_OR_EXPIRED"
  );

  // Mainnet fail-closed checks
  const mainnetAllowance = enrollSorobanPosPalmAllowance({
    pioneerHandle: "@pioneer_amina",
    pioneerWalletPublicKey: walletPub,
    anatomicalIdentityTag: "anatomy:amina",
    pin4: "7394",
    network: "mainnet",
    nowMs: baseTs,
  });
  const mainnetGated = executeSorobanPalmPosSpend({
    allowance: mainnetAllowance,
    presentedLookupToken: "@pioneer_amina",
    presentedPin4: "7394",
    liveScan: {
      pioneerHandleOrPubKey: "@pioneer_amina",
      handSide: "LEFT_PALM",
      anatomicalIdentityTag: "anatomy:amina",
    },
    livenessFrames: liveFrames,
    merchantId: "merchant_cafe_01",
    countryCode: "KW",
    orderSubtotalStroops: piToStroopsExact(0.05),
    orderIdempotencyKey: "idem_mainnet_1",
    env: {},
  });
  assert.equal(mainnetGated.authorized, false);
  assert.equal(mainnetGated.rejectionCode, "MAINNET_PALM_ALLOWANCE_GATED");

  const mainnetMissingContract = executeSorobanPalmPosSpend({
    allowance: mainnetAllowance,
    presentedLookupToken: "@pioneer_amina",
    presentedPin4: "7394",
    liveScan: {
      pioneerHandleOrPubKey: "@pioneer_amina",
      handSide: "LEFT_PALM",
      anatomicalIdentityTag: "anatomy:amina",
    },
    livenessFrames: liveFrames,
    merchantId: "merchant_cafe_01",
    countryCode: "KW",
    orderSubtotalStroops: piToStroopsExact(0.05),
    orderIdempotencyKey: "idem_mainnet_2",
    env: { ENABLE_MAINNET_PALM_POS_ALLOWANCE: "true" },
  });
  assert.equal(mainnetMissingContract.authorized, false);
  assert.equal(
    mainnetMissingContract.rejectionCode,
    "MISSING_MAINNET_CONTRACT_OVERRIDE"
  );

  console.log(
    "[PASS] Phase 2 Soroban POS Allowance Suite #21 verified (1:1 ShortCode/Handle, PBKDF2 PIN 3-strike lock, monotonic nonces, Protocol 28 footprintGuard, UTC rollover, Mainnet fail-closed)."
  );
}

run();
