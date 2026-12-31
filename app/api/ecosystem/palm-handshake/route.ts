// Location: app/api/ecosystem/palm-handshake/route.ts
// Stateless, zero-biometric-custody API for Phase 1 Contactless Palm-Handshake R&D:
//   - Never accepts raw palm images or raw float feature arrays over the network.
//   - GET  /api/ecosystem/palm-handshake -> Phase-1 ISO/IEC 24745 spec, RGB spending caps & baseline check
//   - POST /api/ecosystem/palm-handshake -> Deterministic simulation & stateless proof verification

import { NextRequest, NextResponse } from "next/server";
import {
  enforceRateLimitResponse,
  type RateLimitPolicy,
} from "@/lib/security/rateLimit";
import {
  BIOHASH_TOTAL_BITS,
  PHASE1_MAINNET_PILOT_CAP_STROOPS,
  PHASE1_RGB_POS_DAILY_CAP_STROOPS,
  PHASE1_RGB_POS_SINGLE_TX_CAP_STROOPS,
  RM14_MAX_GLOBAL_HAMMING_BITS,
  assertNoSecretOrPassphraseLeak,
  authorizePalmPosAllowanceSpend,
  createPalmEscrowDeliveryReceipt,
  enrollCancelablePalmCommitment,
  evaluatePalmVaultStepUpCosign,
  formatStroopsToPi,
  piToStroopsExact,
  synthesizeFlexionCaptureFrames,
  verifyPalmEscrowDeliveryReceiptStateless,
  type PalmHandSide,
  type PresentationAttackScenario,
} from "@/lib/biometrics/palmHandshakeEngine";

export const dynamic = "force-dynamic";

const PALM_HANDSHAKE_POLICY: RateLimitPolicy = {
  scope: "palm_handshake_phase1",
  limit: 60,
  windowMs: 60_000,
};

export async function GET(req: NextRequest) {
  const throttled = await enforceRateLimitResponse(req, PALM_HANDSHAKE_POLICY);
  if (throttled) return throttled;

  const sampleLeft = enrollCancelablePalmCommitment({
    pioneerHandleOrPubKey: "@pioneer_amina",
    handSide: "LEFT_PALM",
    anatomicalIdentityTag: "demo-pioneer-amina-v1",
    revocationEpoch: 1,
  });

  const sampleReceipt = createPalmEscrowDeliveryReceipt({
    enrolledRecords: [sampleLeft],
    liveScan: {
      pioneerHandleOrPubKey: "@pioneer_amina",
      handSide: "LEFT_PALM",
      anatomicalIdentityTag: "demo-pioneer-amina-v1",
      environmentalNoiseRatio: 0.06,
      scanNonce: "drop-1",
    },
    livenessFrames: synthesizeFlexionCaptureFrames("LIVE_FLEXION_GESTURE"),
    escrowId: "esc_bazaar_drop_9042",
    courierOrDropPointId: "hub_manila_makati_07",
    geohash6: "wdw4b9",
    amountStroops: piToStroopsExact(8.5),
    timestampSec: 1_767_168_120,
  });

  return NextResponse.json({
    ok: true,
    phase: "PHASE_1_SOFTWARE_RGB_CANCELABLE_BIOHASH",
    standard: "ISO/IEC 24745 + RM(1,4) [16,5,8] Code-Offset Fuzzy Extractor",
    zeroRawBiometricCustody: true,
    parameters: {
      bioHashBits: BIOHASH_TOTAL_BITS,
      maxAllowedHammingBits: RM14_MAX_GLOBAL_HAMMING_BITS,
      rgbSingleTxCapPi: formatStroopsToPi(PHASE1_RGB_POS_SINGLE_TX_CAP_STROOPS),
      rgbDailyCapPi: formatStroopsToPi(PHASE1_RGB_POS_DAILY_CAP_STROOPS),
      mainnetPilotCapPi: formatStroopsToPi(PHASE1_MAINNET_PILOT_CAP_STROOPS),
    },
    sampleVerification: {
      enrollmentId: sampleLeft.enrollmentId,
      commitmentHashHex: sampleLeft.commitmentHashHex,
      escrowVerified: sampleReceipt.verified,
      statelessCheckPassed: verifyPalmEscrowDeliveryReceiptStateless({
        receipt: sampleReceipt,
        enrolledPublicWitnessTagHex: sampleLeft.publicWitnessTagHex,
      }),
      observedHammingBits: sampleReceipt.observedHammingBits,
      livenessScore: sampleReceipt.livenessScore,
    },
  });
}

export async function POST(req: NextRequest) {
  const throttled = await enforceRateLimitResponse(req, PALM_HANDSHAKE_POLICY);
  if (throttled) return throttled;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  // Hard rejection if any client mistakenly submits raw image bytes or raw float templates
  if ("rawImageBase64" in body || "rawPalmPixels" in body || "rawFeatureFloats" in body) {
    return NextResponse.json(
      {
        ok: false,
        error: "RAW_BIOMETRIC_UPLOAD_FORBIDDEN",
        message:
          "Zero-Biometric-Custody Policy: Raw palm images or unprojected feature vectors are strictly rejected.",
      },
      { status: 400 }
    );
  }

  const handle = String(body.pioneerHandleOrPubKey || "@pioneer_amina");
  try {
    assertNoSecretOrPassphraseLeak(handle);
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: "PHISHING_SECRET_INPUT_BLOCKED",
        message: err instanceof Error ? err.message : "Secret input blocked.",
      },
      { status: 400 }
    );
  }

  const handSide: PalmHandSide =
    body.handSide === "RIGHT_PALM" ? "RIGHT_PALM" : "LEFT_PALM";
  const revocationEpoch = Math.max(1, Number(body.revocationEpoch ?? 1) || 1);
  const noiseRatio = Math.max(0, Math.min(0.45, Number(body.noiseRatio ?? 0.06) || 0));
  const scenario = (body.scenario ||
    "LIVE_FLEXION_GESTURE") as PresentationAttackScenario;
  const countryCode = typeof body.countryCode === "string" ? body.countryCode : "PH";
  const amountPi = Math.max(0.01, Number(body.amountPi ?? 9.5) || 9.5);

  const enrolled = [
    enrollCancelablePalmCommitment({
      pioneerHandleOrPubKey: handle,
      handSide: "LEFT_PALM",
      anatomicalIdentityTag: `anatomy:${handle}`,
      revocationEpoch,
    }),
    enrollCancelablePalmCommitment({
      pioneerHandleOrPubKey: handle,
      handSide: "RIGHT_PALM",
      anatomicalIdentityTag: `anatomy:${handle}`,
      revocationEpoch,
    }),
  ];

  const liveScan = {
    pioneerHandleOrPubKey: handle,
    handSide,
    anatomicalIdentityTag:
      body.impostorAttempt === true
        ? `impostor-anatomy:${handle}`
        : `anatomy:${handle}`,
    environmentalNoiseRatio: noiseRatio,
    scanNonce: String(body.scanNonce || "api-sim-1"),
  };
  const frames = synthesizeFlexionCaptureFrames(scenario);

  const posDecision = authorizePalmPosAllowanceSpend({
    enrolledRecords: enrolled,
    liveScan,
    livenessFrames: frames,
    merchantId: "merchant_map_of_pi_01",
    countryCode,
    orderSubtotalStroops: piToStroopsExact(amountPi),
    priorSpentTodayStroops: piToStroopsExact(Number(body.priorSpentTodayPi ?? 0) || 0),
    enforceMainnetPilotCap: body.enforceMainnetPilotCap === true,
  });

  const vaultDecision = evaluatePalmVaultStepUpCosign({
    enrolledRecords: enrolled,
    liveScan,
    livenessFrames: frames,
    userConfirmedDestination: "GB7HLN74IIY6PENSHHBBJJXWV6IZQDELTBZNXXORDGTL75O4KC5CUXEV",
    userConfirmedAmountStroops: piToStroopsExact(amountPi),
    parsedXdrDestination:
      body.simulateMitmSwap === true
        ? "GATTACKERROGUEWALLET777777777777777777777777777777777777"
        : "GB7HLN74IIY6PENSHHBBJJXWV6IZQDELTBZNXXORDGTL75O4KC5CUXEV",
    parsedXdrAmountStroops: piToStroopsExact(amountPi),
    xdrTimeBoundsWindowSec: Number(body.xdrTimeBoundsWindowSec ?? 120),
    txHashHex: "9460df3695e246d744f6158140fe0335397a0ba7f4b73bc63066046d12c61209",
  });

  return NextResponse.json({
    ok: true,
    enrolledCommitments: enrolled.map((r) => ({
      enrollmentId: r.enrollmentId,
      handSide: r.handSide,
      revocationEpoch: r.revocationEpoch,
      commitmentHashHex: r.commitmentHashHex,
      zeroRawBiometricStored: r.zeroRawBiometricStored,
    })),
    posAllowance: {
      authorized: posDecision.authorized,
      requiresStepUpAuth: posDecision.requiresStepUpAuth,
      stepUpReason: posDecision.stepUpReason,
      countryCode: posDecision.countryCode,
      taxAuthorityLabel: posDecision.taxAuthorityLabel,
      effectiveTaxBps: posDecision.effectiveTaxBps,
      stroopConservationExact: posDecision.stroopConservationExact,
      amountsPi: posDecision.amountsPi,
      sorobanAllowanceAuthHex: posDecision.sorobanAllowanceAuthHex,
    },
    vaultCosign: vaultDecision,
  });
}
