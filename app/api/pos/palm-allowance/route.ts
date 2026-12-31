// Location: app/api/pos/palm-allowance/route.ts
// Phase 2 Stateless Zero-Biometric-Custody Soroban POS Allowance API:
//   - GET  /api/pos/palm-allowance -> Phase-2 Soroban allowance parameters, Protocol 28 footprintGuard & sample flow
//   - POST /api/pos/palm-allowance -> Deterministic 1:1 `@username / shortCode + Palm Wave + 4-digit PIN` evaluation

import { NextRequest, NextResponse } from "next/server";
import {
  enforceRateLimitResponse,
  type RateLimitPolicy,
} from "@/lib/security/rateLimit";
import {
  PHASE1_RGB_POS_DAILY_CAP_STROOPS,
  PHASE1_RGB_POS_SINGLE_TX_CAP_STROOPS,
  formatStroopsToPi,
  piToStroopsExact,
  synthesizeFlexionCaptureFrames,
  type PalmHandSide,
  type PresentationAttackScenario,
} from "@/lib/biometrics/palmHandshakeEngine";
import {
  PI_PROTOCOL28_BASE_RESERVE_UNIT_STROOPS,
  POS_PIN_LOCKOUT_DURATION_MS,
  POS_PIN_MAX_FAILED_ATTEMPTS,
  computeProtocol28MinRequiredBalanceStroops,
  enrollSorobanPosPalmAllowance,
  executeSorobanPalmPosSpend,
  revokeSorobanPosPalmAllowance,
  type AllowanceNetwork,
} from "@/lib/biometrics/sorobanPosAllowanceEngine";

export const dynamic = "force-dynamic";

const POS_PALM_ALLOWANCE_POLICY: RateLimitPolicy = {
  scope: "pos_palm_allowance_v2",
  limit: 60,
  windowMs: 60_000,
};

export async function GET(req: NextRequest) {
  const throttled = await enforceRateLimitResponse(req, POS_PALM_ALLOWANCE_POLICY);
  if (throttled) return throttled;

  const sampleAllowance = enrollSorobanPosPalmAllowance({
    pioneerHandle: "@pioneer_amina",
    pioneerWalletPublicKey:
      "GB7HLN74IIY6PENSHHBBJJXWV6IZQDELTBZNXXORDGTL75O4KC5CUXEV",
    anatomicalIdentityTag: "anatomy:@pioneer_amina",
    pin4: "7394",
    network: "testnet",
    nowMs: 1_767_170_000_000,
  });

  const sampleSpend = executeSorobanPalmPosSpend({
    allowance: sampleAllowance,
    presentedLookupToken: sampleAllowance.storeShortCode,
    presentedPin4: "7394",
    liveScan: {
      pioneerHandleOrPubKey: "@pioneer_amina",
      handSide: "LEFT_PALM",
      anatomicalIdentityTag: "anatomy:@pioneer_amina",
      environmentalNoiseRatio: 0.05,
      scanNonce: "pos-sample-1",
    },
    livenessFrames: synthesizeFlexionCaptureFrames("LIVE_FLEXION_GESTURE"),
    merchantId: "merchant_map_of_pi_01",
    countryCode: "PH",
    orderSubtotalStroops: piToStroopsExact(6.5),
    orderIdempotencyKey: "pos_idem_sample_01",
    pioneerWalletBalanceStroops: piToStroopsExact(25),
    pioneerWalletSubentryCount: 2,
    nowMs: 1_767_170_010_000,
  });

  return NextResponse.json({
    ok: true,
    phase: "PHASE_2_SOROBAN_CAPPED_POS_ALLOWANCE_AND_4DIGIT_PIN",
    zeroRawBiometricCustody: true,
    parameters: {
      lookupMode: "1_TO_1_HANDLE_OR_4CHAR_STORE_SHORTCODE",
      maxPerTxRgbCapPi: formatStroopsToPi(PHASE1_RGB_POS_SINGLE_TX_CAP_STROOPS),
      maxDailyUtcRgbCapPi: formatStroopsToPi(PHASE1_RGB_POS_DAILY_CAP_STROOPS),
      pinMaxFailedAttempts: POS_PIN_MAX_FAILED_ATTEMPTS,
      pinLockoutMinutes: POS_PIN_LOCKOUT_DURATION_MS / 60_000,
      protocol28ReserveUnitPi: formatStroopsToPi(
        PI_PROTOCOL28_BASE_RESERVE_UNIT_STROOPS
      ),
    },
    sampleFlow: {
      allowanceId: sampleAllowance.allowanceId,
      storeShortCode: sampleAllowance.storeShortCode,
      authorized: sampleSpend.authorized,
      spendNonce: sampleSpend.receipt?.spendNonce ?? null,
      envelopeDigestHex: sampleSpend.receipt?.envelope.envelopeDigestHex ?? null,
      amountsPi: sampleSpend.amountsPi,
    },
  });
}

export async function POST(req: NextRequest) {
  const throttled = await enforceRateLimitResponse(req, POS_PALM_ALLOWANCE_POLICY);
  if (throttled) return throttled;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  if (
    "rawImageBase64" in body ||
    "rawPalmPixels" in body ||
    "rawFeatureFloats" in body
  ) {
    return NextResponse.json(
      {
        ok: false,
        error: "RAW_BIOMETRIC_UPLOAD_FORBIDDEN",
        message:
          "Zero-Biometric-Custody Policy: Raw palm images or unprojected feature vectors are strictly forbidden.",
      },
      { status: 400 }
    );
  }

  const network: AllowanceNetwork =
    body.network === "mainnet" ? "mainnet" : "testnet";
  const enrolledPin4 = String(body.enrolledPin4 || "7394");
  const presentedPin4 = String(body.presentedPin4 ?? enrolledPin4);
  const handle = String(body.pioneerHandle || "@pioneer_amina");
  const walletPubKey = String(
    body.pioneerWalletPublicKey ||
      "GB7HLN74IIY6PENSHHBBJJXWV6IZQDELTBZNXXORDGTL75O4KC5CUXEV"
  );

  let allowance;
  try {
    allowance = enrollSorobanPosPalmAllowance({
      pioneerHandle: handle,
      pioneerWalletPublicKey: walletPubKey,
      anatomicalIdentityTag: `anatomy:${handle.trim().toLowerCase()}`,
      pin4: enrolledPin4,
      network,
      perTxCapStroops:
        body.perTxCapPi !== undefined
          ? piToStroopsExact(Number(body.perTxCapPi))
          : undefined,
      dailyCapStroops:
        body.dailyCapPi !== undefined
          ? piToStroopsExact(Number(body.dailyCapPi))
          : undefined,
      revocationEpoch: Math.max(1, Number(body.revocationEpoch ?? 1) || 1),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : "ALLOWANCE_ENROLLMENT_REJECTED",
      },
      { status: 400 }
    );
  }

  if (body.revoked === true) {
    allowance = revokeSorobanPosPalmAllowance(allowance);
  }

  if (Number(body.priorFailedPinAttempts ?? 0) > 0) {
    const failedCount = Math.min(
      5,
      Math.max(0, Math.trunc(Number(body.priorFailedPinAttempts)))
    );
    allowance = {
      ...allowance,
      consecutiveFailedPinAttempts: failedCount,
      pinLockedUntilMs:
        failedCount >= POS_PIN_MAX_FAILED_ATTEMPTS
          ? Date.now() + POS_PIN_LOCKOUT_DURATION_MS
          : null,
    };
  }

  if (Number(body.priorSpentTodayPi ?? 0) > 0) {
    allowance = {
      ...allowance,
      spentInCurrentUtcDayStroops: piToStroopsExact(
        Number(body.priorSpentTodayPi)
      ),
    };
  }

  const handSide: PalmHandSide =
    body.handSide === "RIGHT_PALM" ? "RIGHT_PALM" : "LEFT_PALM";
  const scenario = (body.scenario ||
    "LIVE_FLEXION_GESTURE") as PresentationAttackScenario;
  const noiseRatio = Math.max(
    0,
    Math.min(0.45, Number(body.noiseRatio ?? 0.05) || 0)
  );
  const amountPi = Math.max(0.01, Number(body.amountPi ?? 7.5) || 7.5);
  const subentryCount = Math.max(
    0,
    Math.trunc(Number(body.subentryCount ?? 2))
  );
  const walletBalanceStroops = piToStroopsExact(
    Number(body.walletBalancePi ?? 30)
  );

  const spend = executeSorobanPalmPosSpend({
    allowance,
    presentedLookupToken: String(
      body.presentedLookupToken || allowance.pioneerHandle
    ),
    presentedPin4,
    liveScan: {
      pioneerHandleOrPubKey: allowance.pioneerHandle,
      handSide,
      anatomicalIdentityTag:
        body.impostorAttempt === true
          ? `impostor:${allowance.pioneerHandle}`
          : `anatomy:${allowance.pioneerHandle}`,
      environmentalNoiseRatio: noiseRatio,
      scanNonce: String(body.scanNonce || "pos-api-1"),
    },
    livenessFrames: synthesizeFlexionCaptureFrames(scenario),
    merchantId: String(body.merchantId || "merchant_pos_terminal_01"),
    countryCode: typeof body.countryCode === "string" ? body.countryCode : "PH",
    orderSubtotalStroops: piToStroopsExact(amountPi),
    orderIdempotencyKey: String(
      body.orderIdempotencyKey || "pos_api_idem_01"
    ),
    pioneerWalletBalanceStroops: walletBalanceStroops,
    pioneerWalletSubentryCount: subentryCount,
  });

  const reserveDetails = computeProtocol28MinRequiredBalanceStroops({
    subentryCount,
    spendAmountStroops: spend.receipt?.buyerTotalPayableStroops ?? piToStroopsExact(amountPi),
  });

  return NextResponse.json({
    ok: true,
    allowanceSummary: {
      allowanceId: spend.updatedAllowance.allowanceId,
      storeShortCode: spend.updatedAllowance.storeShortCode,
      status: spend.updatedAllowance.status,
      revocationEpoch: spend.updatedAllowance.revocationEpoch,
      consecutiveFailedPinAttempts:
        spend.updatedAllowance.consecutiveFailedPinAttempts,
      pinLocked: spend.updatedAllowance.pinLockedUntilMs !== null,
      nextSpendNonce: spend.updatedAllowance.nextSpendNonce,
    },
    spendVerdict: {
      authorized: spend.authorized,
      rejectionCode: spend.rejectionCode,
      fallbackToStandardQr: spend.fallbackToStandardQr,
      amountsPi: spend.amountsPi,
      reserveFloorPi: formatStroopsToPi(reserveDetails.reserveFloorStroops),
      sorobanEnvelope: spend.receipt?.envelope ?? null,
    },
  });
}
