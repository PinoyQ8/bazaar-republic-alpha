// Location: app/api/ecosystem/palm-phase3/route.ts
// Phase 3 Stateless Zero-Biometric-Custody API:
//   - USB Dual-Modal (`850nm/940nm NIR` Vein + Polarized `RGB`) Flagship Merchant POS Checkout
//   - `PiVerify` Zero-PII Enterprise Identity & Face-Free Palm-Liveness Oracle Verification

import { NextRequest, NextResponse } from "next/server";
import {
  enforceRateLimitResponse,
  type RateLimitPolicy,
} from "@/lib/security/rateLimit";
import {
  formatStroopsToPi,
  piToStroopsExact,
  type PalmHandSide,
} from "@/lib/biometrics/palmHandshakeEngine";
import {
  PHASE3_MAX_LOCAL_STORE_COHORT_SIZE,
  PHASE3_NIR_DAILY_UTC_CAP_STROOPS,
  PHASE3_NIR_FAST_WAVE_NO_PIN_CAP_STROOPS,
  PHASE3_NIR_WITH_PIN_SINGLE_TX_CAP_STROOPS,
  PIVERIFY_ENTERPRISE_CHECK_FEE_STROOPS,
  PIVERIFY_MAX_ATTESTATION_TTL_SEC,
  enrollPhase3DualModalMember,
  executePhase3DualModalPosCheckout,
  issueSimulatedPiVerifyZeroPiiClaim,
  registerMerchantUsbPalmPuck,
  synthesizeUsbPuckVascularTelemetry,
  verifyPiVerifyZeroPiiClaim,
  type DualModalSpoofScenario,
  type PiVerifyUseCaseScope,
  type UsbPalmPuckModel,
} from "@/lib/biometrics/phase3DualModalPiVerifyEngine";
import type { AllowanceNetwork } from "@/lib/biometrics/sorobanPosAllowanceEngine";

export const dynamic = "force-dynamic";

const PALM_PHASE3_POLICY: RateLimitPolicy = {
  scope: "palm_phase3_nir_piverify",
  limit: 60,
  windowMs: 60_000,
};

const SANDBOX_PIVERIFY_DEMO_SECRET = "bazaar-sandbox-piverify-demo-hmac-key-v3";

export async function GET(req: NextRequest) {
  const throttled = await enforceRateLimitResponse(req, PALM_PHASE3_POLICY);
  if (throttled) return throttled;

  const puck = registerMerchantUsbPalmPuck({
    puckSerialId: "PUCK-NIR850-MNL-01",
    merchantId: "merchant_flagship_hub_01",
    model: "BAZAAR_PUCK_NIR850_V1",
  });

  const member = enrollPhase3DualModalMember({
    pioneerHandle: "@pioneer_amina",
    pioneerWalletPublicKey:
      "GB7HLN74IIY6PENSHHBBJJXWV6IZQDELTBZNXXORDGTL75O4KC5CUXEV",
    anatomicalIdentityTag: "anatomy:@pioneer_amina",
    pin4: "7394",
    piVerifyBadgeActive: true,
  });

  const telemetry = synthesizeUsbPuckVascularTelemetry({
    puck,
    scenario: "LIVE_PERFUSED_PALM_WAVE",
    challengeNonce: "nonce_sample_p3_01",
  });

  const sampleFastWave = executePhase3DualModalPosCheckout({
    puck,
    vascularTelemetry: telemetry,
    expectedChallengeNonce: "nonce_sample_p3_01",
    localStoreCohort: [member],
    liveAnatomicalIdentityTag: "anatomy:@pioneer_amina",
    countryCode: "PH",
    orderSubtotalStroops: piToStroopsExact(18.0), // 18 * 1.12 = 20.16 Pi <= 25 Pi Hands-Only Fast Wave!
    pioneerWalletBalanceStroops: piToStroopsExact(90.0),
    network: "testnet",
  });

  const nowSec = 1_767_175_000;
  const sampleClaim = issueSimulatedPiVerifyZeroPiiClaim({
    pioneerWalletPublicKey: member.pioneerWalletPublicKey,
    scope: "ELDER_5_VRF_ARBITRATION_SEAT",
    oracleSigningSecret: SANDBOX_PIVERIFY_DEMO_SECRET,
    issuedAtSec: nowSec,
  });
  const sampleClaimVerify = verifyPiVerifyZeroPiiClaim({
    claim: sampleClaim,
    expectedPioneerWalletPublicKey: member.pioneerWalletPublicKey,
    requiredScope: "ELDER_5_VRF_ARBITRATION_SEAT",
    nowSec: nowSec + 15,
    oracleSigningSecret: SANDBOX_PIVERIFY_DEMO_SECRET,
    network: "testnet",
  });

  return NextResponse.json({
    ok: true,
    phase: "PHASE_3_DUAL_MODAL_NIR_USB_PUCK_AND_PIVERIFY_ORACLE",
    zeroRawBiometricCustody: true,
    hardwareProfile: {
      model: puck.model,
      nirWavelengthNm: puck.nirWavelengthNm,
      estimatedHardwareCostUsd: puck.estimatedHardwareCostUsd,
      targetFarCeiling: puck.targetFarCeiling,
      typicalScanLatencyMs: puck.typicalScanLatencyMs,
      maxLocalStoreCohortSize: PHASE3_MAX_LOCAL_STORE_COHORT_SIZE,
    },
    tiers: {
      handsOnlyFastWaveCapPi: formatStroopsToPi(
        PHASE3_NIR_FAST_WAVE_NO_PIN_CAP_STROOPS
      ),
      flagshipWithPinSingleTxCapPi: formatStroopsToPi(
        PHASE3_NIR_WITH_PIN_SINGLE_TX_CAP_STROOPS
      ),
      flagshipDailyUtcCapPi: formatStroopsToPi(PHASE3_NIR_DAILY_UTC_CAP_STROOPS),
      piVerifyCheckFeePi: formatStroopsToPi(
        PIVERIFY_ENTERPRISE_CHECK_FEE_STROOPS
      ),
      piVerifyMaxTtlSec: PIVERIFY_MAX_ATTESTATION_TTL_SEC,
    },
    sampleFastWave: {
      authorized: sampleFastWave.authorized,
      checkoutTierUsed: sampleFastWave.checkoutTierUsed,
      scanLatencyMs: sampleFastWave.scanLatencyMs,
      combined1024HammingBits: sampleFastWave.combined1024HammingBits,
      amountsPi: sampleFastWave.amountsPi,
    },
    samplePiVerifyOracle: sampleClaimVerify,
  });
}

export async function POST(req: NextRequest) {
  const throttled = await enforceRateLimitResponse(req, PALM_PHASE3_POLICY);
  if (throttled) return throttled;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  if (
    "rawImageBase64" in body ||
    "rawPalmPixels" in body ||
    "rawVeinMap" in body ||
    "rawFeatureFloats" in body
  ) {
    return NextResponse.json(
      {
        ok: false,
        error: "RAW_BIOMETRIC_UPLOAD_FORBIDDEN",
        message:
          "Zero-Biometric-Custody Policy: Raw RGB/NIR palm or vascular images are strictly rejected.",
      },
      { status: 400 }
    );
  }

  const network: AllowanceNetwork =
    body.network === "mainnet" ? "mainnet" : "testnet";
  const puckModel: UsbPalmPuckModel =
    body.puckModel === "MAP_OF_PI_PRO_DUAL940"
      ? "MAP_OF_PI_PRO_DUAL940"
      : "BAZAAR_PUCK_NIR850_V1";
  const scenario = (body.scenario ||
    "LIVE_PERFUSED_PALM_WAVE") as DualModalSpoofScenario;
  const scope = (body.piVerifyScope ||
    "FLAGSHIP_MERCHANT_NIR_POS_ENROLLMENT") as PiVerifyUseCaseScope;
  const handle = String(body.pioneerHandle || "@pioneer_amina");
  const walletPub = String(
    body.pioneerWalletPublicKey ||
      "GB7HLN74IIY6PENSHHBBJJXWV6IZQDELTBZNXXORDGTL75O4KC5CUXEV"
  );

  let member;
  try {
    member = enrollPhase3DualModalMember({
      pioneerHandle: handle,
      pioneerWalletPublicKey: walletPub,
      anatomicalIdentityTag: `anatomy:${handle.trim().toLowerCase()}`,
      pin4: String(body.enrolledPin4 || "7394"),
      handSide: body.handSide === "RIGHT_PALM" ? "RIGHT_PALM" : "LEFT_PALM",
      piVerifyBadgeActive: body.piVerifyBadgeActive !== false,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "PHASE3_ENROLLMENT_FAILED",
      },
      { status: 400 }
    );
  }

  const puck = registerMerchantUsbPalmPuck({
    puckSerialId: "PUCK-NIR-POS-01",
    merchantId: String(body.merchantId || "merchant_flagship_01"),
    model: puckModel,
  });
  const challengeNonce = String(body.challengeNonce || "p3_api_challenge_01");
  const telemetry = synthesizeUsbPuckVascularTelemetry({
    puck,
    scenario,
    challengeNonce,
  });

  const cohortSize = Math.max(1, Math.trunc(Number(body.cohortSize ?? 12)));
  const cohort = Array.from({ length: cohortSize }, (_, idx) =>
    idx === 0
      ? member
      : enrollPhase3DualModalMember({
          pioneerHandle: `@regular_${idx}`,
          pioneerWalletPublicKey: walletPub,
          anatomicalIdentityTag: `anatomy:regular_${idx}`,
          pin4: "7394",
        })
  );

  const posDecision = executePhase3DualModalPosCheckout({
    puck,
    vascularTelemetry: telemetry,
    expectedChallengeNonce: challengeNonce,
    localStoreCohort: cohort,
    liveAnatomicalIdentityTag:
      body.impostorAttempt === true
        ? `impostor:${handle.trim().toLowerCase()}`
        : `anatomy:${handle.trim().toLowerCase()}`,
    handSide: (body.handSide === "RIGHT_PALM"
      ? "RIGHT_PALM"
      : "LEFT_PALM") as PalmHandSide,
    environmentalNoiseRatio: Math.max(
      0,
      Math.min(0.35, Number(body.noiseRatio ?? 0.04) || 0)
    ),
    presentedPin4:
      body.presentedPin4 !== undefined ? String(body.presentedPin4) : undefined,
    countryCode: typeof body.countryCode === "string" ? body.countryCode : "PH",
    orderSubtotalStroops: piToStroopsExact(Number(body.amountPi ?? 42.0) || 42.0),
    priorSpentTodayStroops: piToStroopsExact(
      Number(body.priorSpentTodayPi ?? 0) || 0
    ),
    pioneerWalletBalanceStroops: piToStroopsExact(
      Number(body.walletBalancePi ?? 140) || 140
    ),
    network,
  });

  const nowSec = Math.floor(Date.now() / 1000);
  const claim = issueSimulatedPiVerifyZeroPiiClaim({
    pioneerWalletPublicKey: walletPub,
    scope,
    oracleSigningSecret: SANDBOX_PIVERIFY_DEMO_SECRET,
    issuedAtSec: nowSec - 10,
    palmLivenessVerified: body.piVerifyBadgeActive !== false,
  });
  const piVerifyResult = verifyPiVerifyZeroPiiClaim({
    claim,
    expectedPioneerWalletPublicKey: walletPub,
    requiredScope: scope,
    nowSec,
    oracleSigningSecret: SANDBOX_PIVERIFY_DEMO_SECRET,
    network,
  });

  return NextResponse.json({
    ok: true,
    dualModalPos: posDecision,
    piVerifyOracle: piVerifyResult,
  });
}
