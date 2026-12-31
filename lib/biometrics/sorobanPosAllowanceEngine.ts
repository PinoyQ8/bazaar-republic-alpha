// Location: lib/biometrics/sorobanPosAllowanceEngine.ts
// Phase 2 Implementation: Cancelable BioHash + Salted 4-Digit POS PIN + Soroban Capped POS Allowance
//
// Builds directly atop Phase 1 (`lib/biometrics/palmHandshakeEngine.ts`) and Bazaar Republic's
// Soroban isolation layer (`lib/soroban-config.ts`) & Country-Adaptive Tax Engine:
//   1. Strict 1:1 Lookup (`@username` or 4-char Store Short-Code) — Zero global 1:N RGB biometric search.
//   2. Salted PBKDF2-HMAC-SHA256 4-Digit POS PIN + Constant-Time Check + 3-Strike 15-Minute Cooldown
//      (blocks weak PINs like `0000`/`1234`, prevents brute-force at POS terminals, preserves QR fallback).
//   3. User-Configurable Per-Tx (<= 15 Pi) & Daily UTC (<= 25 Pi) Soroban Allowance Ledger with
//      monotonic `spendNonce`, idempotent `orderIdempotencyKey` deduplication, and UTC-day auto-rollover.
//   4. Protocol 28 `0.49 Pi` Base-Reserve `footprintGuard` (aligned with `pi-apps/pi-nodejs#43`),
//      ensuring a POS charge never drops a Pioneer's wallet into the RPC reserve-mismatch trap zone.
//   5. Fail-Closed Mainnet Isolation (`ENABLE_MAINNET_PALM_POS_ALLOWANCE="true"` + Mainnet contract ID)
//      and instant 1-tap Pioneer revocation / epoch salt rotation.

import { evaluateCountryAdaptiveTax } from "@/lib/fiscal/countryAdaptiveTaxEngine";
import {
  constantTimeHexEqual,
  hmacSha256Hex,
  pbkdf2Sha256Hex,
  sha256Hex,
} from "@/lib/biometrics/isomorphicCrypto";
import {
  SOROBAN_SYMBOL_REGEX,
  isPiMainnetEnv,
  resolveNetworkPassphrase,
  resolveVaultContractId,
} from "@/lib/soroban-config";
import {
  PHASE1_MAINNET_PILOT_CAP_STROOPS,
  PHASE1_RGB_POS_DAILY_CAP_STROOPS,
  PHASE1_RGB_POS_SINGLE_TX_CAP_STROOPS,
  STROOPS_PER_PI,
  assertNoSecretOrPassphraseLeak,
  enrollCancelablePalmCommitment,
  formatStroopsToPi,
  reconstructPalmWitnessFromLiveScan,
  type EnrolledPalmCommitmentRecord,
  type EphemeralPalmarVectorInput,
  type PalmFlexionFrameSample,
} from "@/lib/biometrics/palmHandshakeEngine";

// Pi Mainnet Protocol 28 (`stellar-core 28.0.1`) reserve & fee constants
export const PI_PROTOCOL28_BASE_RESERVE_UNIT_STROOPS = 4_900_000n; // 0.4900000 Pi per reserve unit
export const PI_SOROBAN_FEE_HEADROOM_BUFFER_STROOPS = 200_000n; // 0.0200000 Pi fee + footprintGuard buffer

export const POS_PIN_MAX_FAILED_ATTEMPTS = 3;
export const POS_PIN_LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
export const POS_PIN_PBKDF2_ITERATIONS = 4_096; // Isomorphic mobile-fast key stretching paired with 3-strike 15m lockout
export const POS_ALLOWANCE_PROTOCOL_FEE_BPS = 50n; // 0.50% low-friction Soroban POS rail fee

const WEAK_FOUR_DIGIT_PINS = new Set([
  "0000",
  "1111",
  "2222",
  "3333",
  "4444",
  "5555",
  "6666",
  "7777",
  "8888",
  "9999",
  "1234",
  "4321",
  "1212",
  "2580",
]);

export type AllowanceNetwork = "mainnet" | "testnet";

export type AllowanceLifecycleStatus = "ACTIVE" | "REVOKED" | "EXPIRED";

export interface SorobanPosAllowanceEnvelope {
  version: "bzr-soroban-palm-pos-v2";
  network: AllowanceNetwork;
  networkPassphrase: string;
  contractId: string | null;
  method:
    | "grant_palm_allowance"
    | "spend_palm_allowance"
    | "revoke_palm_allowance"
    | "rotate_palm_epoch";
  allowanceId: string;
  merchantSymbol: string;
  spendNonce: number;
  buyerTotalStroops: string;
  taxJurisdictionCode: string;
  footprintGuardEnabled: boolean;
  minRequiredWalletBalanceStroops: string;
  witnessAuthTagHex: string;
  envelopeDigestHex: string;
}

export interface SorobanPalmAllowanceRecord {
  allowanceId: string;
  pioneerHandle: string;
  pioneerWalletPublicKey: string;
  /** 4-character alphanumeric store lookup code (e.g., "AM72") for fast 1:1 counter lookup. */
  storeShortCode: string;
  network: AllowanceNetwork;
  status: AllowanceLifecycleStatus;
  revocationEpoch: number;
  enrolledPalms: readonly EnrolledPalmCommitmentRecord[];
  pinSaltHex: string;
  pinPbkdf2HashHex: string;
  consecutiveFailedPinAttempts: number;
  pinLockedUntilMs: number | null;
  perTxCapStroops: bigint;
  dailyCapStroops: bigint;
  currentUtcDayKey: string;
  spentInCurrentUtcDayStroops: bigint;
  nextSpendNonce: number;
  /** Map of `orderIdempotencyKey -> spendReceiptId` preventing double-debits on POS retries. */
  settledIdempotencyReceipts: Record<string, SorobanPalmPosSpendReceipt>;
  createdAtMs: number;
  expiresAtMs: number;
  revokedAtMs: number | null;
}

export interface SorobanPalmPosSpendReceipt {
  receiptId: string;
  allowanceId: string;
  orderIdempotencyKey: string;
  merchantId: string;
  spendNonce: number;
  countryCode: string;
  taxAuthorityLabel: string;
  effectiveTaxBps: number;
  buyerTotalPayableStroops: bigint;
  merchantNetPayoutStroops: bigint;
  merchantTaxReserveStroops: bigint;
  protocolAllowanceFeeStroops: bigint;
  remainingDailyCapStroops: bigint;
  stroopConservationExact: boolean;
  footprintGuardPassed: boolean;
  sorobanDispatchMode: "SOROBAN_ENVELOPE_READY" | "TESTNET_SIM_SEAL" | "MAINNET_GATED";
  envelope: SorobanPosAllowanceEnvelope;
  settledAtMs: number;
}

export type PosAllowanceRejectionCode =
  | "NONE"
  | "PHISHING_SECRET_INPUT_BLOCKED"
  | "WEAK_OR_MALFORMED_4_DIGIT_PIN"
  | "ALLOWANCE_REVOKED_OR_EXPIRED"
  | "LOOKUP_1_TO_1_HANDLE_MISMATCH"
  | "PIN_LOCKOUT_ACTIVE_USE_QR_FALLBACK"
  | "INVALID_4_DIGIT_POS_PIN"
  | "REPLAYED_OR_OUT_OF_ORDER_NONCE"
  | "MAINNET_PALM_ALLOWANCE_GATED"
  | "MISSING_MAINNET_CONTRACT_OVERRIDE"
  | "MAINNET_PILOT_0_1_PI_CEILING"
  | "EXCEEDS_USER_PER_TX_ALLOWANCE_CAP"
  | "EXCEEDS_USER_DAILY_UTC_ALLOWANCE_CAP"
  | "FOOTPRINT_GUARD_RESERVE_FLOOR_TRAP"
  | "LIVENESS_OR_PALM_COMMITMENT_FAILED";

export interface SorobanPalmPosSpendResult {
  authorized: boolean;
  idempotentReplay: boolean;
  rejectionCode: PosAllowanceRejectionCode;
  fallbackToStandardQr: boolean;
  updatedAllowance: SorobanPalmAllowanceRecord;
  receipt: SorobanPalmPosSpendReceipt | null;
  amountsPi: {
    buyerTotalPayablePi: string;
    merchantNetPayoutPi: string;
    merchantTaxReservePi: string;
    protocolAllowanceFeePi: string;
    remainingDailyCapPi: string;
    minRequiredWalletBalancePi: string;
  };
}

// ---------------------------------------------------------------------------
// Helpers: PIN Validation, PBKDF2 Hashing, UTC Day Key, Footprint Reserve Math
// ---------------------------------------------------------------------------

export function validateFourDigitPosPin(
  pin: string,
  allowWeakPinForTest = false
): { valid: boolean; reason?: "MALFORMED_4_DIGIT_PIN" | "WEAK_SEQUENTIAL_OR_REPEATED_PIN" } {
  const clean = String(pin ?? "").trim();
  if (!/^\d{4}$/.test(clean)) {
    return { valid: false, reason: "MALFORMED_4_DIGIT_PIN" };
  }
  if (!allowWeakPinForTest && WEAK_FOUR_DIGIT_PINS.has(clean)) {
    return { valid: false, reason: "WEAK_SEQUENTIAL_OR_REPEATED_PIN" };
  }
  return { valid: true };
}

function derivePinPbkdf2Hex(
  pin4: string,
  allowanceId: string,
  pinSaltHex: string
): string {
  const salt = `bazaar:pos-palm-pin:v2|${allowanceId}|${pinSaltHex}`;
  return pbkdf2Sha256Hex(pin4, salt, POS_PIN_PBKDF2_ITERATIONS);
}

export function toUtcDayKey(timestampMs: number): string {
  return new Date(timestampMs).toISOString().slice(0, 10);
}

export function sanitizeSorobanSymbol(raw: string, fallback = "merchant_pos"): string {
  const cleaned = String(raw || "")
    .replace(/[^a-zA-Z0-9_]/g, "_")
    .slice(0, 32);
  return SOROBAN_SYMBOL_REGEX.test(cleaned) ? cleaned : fallback;
}

/**
 * Computes the exact Pi Mainnet Protocol 28 minimum wallet balance required
 * to execute a Soroban `spend_palm_allowance` transfer without triggering an
 * RPC base-reserve mismatch trap (`(2 + subentries) * 0.49 Pi + fee_buffer + spend`).
 */
export function computeProtocol28MinRequiredBalanceStroops(params: {
  subentryCount: number;
  spendAmountStroops: bigint;
}): {
  reserveFloorStroops: bigint;
  minRequiredTotalBalanceStroops: bigint;
} {
  const subentries = BigInt(Math.max(0, Math.trunc(params.subentryCount)));
  const reserveUnits = 2n + subentries;
  const reserveFloorStroops =
    reserveUnits * PI_PROTOCOL28_BASE_RESERVE_UNIT_STROOPS;
  const minRequiredTotalBalanceStroops =
    reserveFloorStroops +
    PI_SOROBAN_FEE_HEADROOM_BUFFER_STROOPS +
    params.spendAmountStroops;
  return { reserveFloorStroops, minRequiredTotalBalanceStroops };
}

// ---------------------------------------------------------------------------
// 1. Grant / Enroll Phase-2 Soroban Capped POS Palm Allowance
// ---------------------------------------------------------------------------

export function enrollSorobanPosPalmAllowance(params: {
  pioneerHandle: string;
  pioneerWalletPublicKey: string;
  anatomicalIdentityTag: string;
  pin4: string;
  network?: AllowanceNetwork;
  perTxCapStroops?: bigint;
  dailyCapStroops?: bigint;
  durationDays?: number;
  revocationEpoch?: number;
  nowMs?: number;
  allowWeakPinForTest?: boolean;
}): SorobanPalmAllowanceRecord {
  assertNoSecretOrPassphraseLeak(params.pioneerHandle);
  assertNoSecretOrPassphraseLeak(params.pioneerWalletPublicKey);
  assertNoSecretOrPassphraseLeak(params.anatomicalIdentityTag);

  const pinCheck = validateFourDigitPosPin(
    params.pin4,
    params.allowWeakPinForTest === true
  );
  if (!pinCheck.valid) {
    throw new Error(`WEAK_OR_MALFORMED_4_DIGIT_PIN: ${pinCheck.reason}`);
  }

  const nowMs = params.nowMs ?? Date.now();
  const network: AllowanceNetwork =
    params.network === "mainnet" ? "mainnet" : "testnet";
  const revocationEpoch = Math.max(1, Math.trunc(params.revocationEpoch ?? 1));
  const cleanHandle = params.pioneerHandle.trim().toLowerCase();

  // Clamp user-requested caps strictly within Phase-2 RGB hardware safety limits (15 Pi/tx, 25 Pi/day)
  const requestedPerTx =
    params.perTxCapStroops ?? PHASE1_RGB_POS_SINGLE_TX_CAP_STROOPS;
  const perTxCapStroops =
    requestedPerTx > 0n && requestedPerTx <= PHASE1_RGB_POS_SINGLE_TX_CAP_STROOPS
      ? requestedPerTx
      : PHASE1_RGB_POS_SINGLE_TX_CAP_STROOPS;

  const requestedDaily =
    params.dailyCapStroops ?? PHASE1_RGB_POS_DAILY_CAP_STROOPS;
  const dailyCapStroops =
    requestedDaily >= perTxCapStroops &&
    requestedDaily <= PHASE1_RGB_POS_DAILY_CAP_STROOPS
      ? requestedDaily
      : PHASE1_RGB_POS_DAILY_CAP_STROOPS;

  const appDomainSalt = `bazaar-pos-allowance:${network}:v2`;
  const leftPalm = enrollCancelablePalmCommitment({
    pioneerHandleOrPubKey: cleanHandle,
    handSide: "LEFT_PALM",
    anatomicalIdentityTag: params.anatomicalIdentityTag,
    appDomainSalt,
    revocationEpoch,
  });
  const rightPalm = enrollCancelablePalmCommitment({
    pioneerHandleOrPubKey: cleanHandle,
    handSide: "RIGHT_PALM",
    anatomicalIdentityTag: params.anatomicalIdentityTag,
    appDomainSalt,
    revocationEpoch,
  });

  const allowanceSeedHash = sha256Hex(
    `allowance|${cleanHandle}|${params.pioneerWalletPublicKey}|epoch:${revocationEpoch}`
  );

  const allowanceId = `allow_palm_${allowanceSeedHash.slice(0, 16)}`;
  const storeShortCode = allowanceSeedHash
    .slice(16, 20)
    .toUpperCase();
  const pinSaltHex = allowanceSeedHash.slice(20, 52);
  const pinPbkdf2HashHex = derivePinPbkdf2Hex(
    params.pin4.trim(),
    allowanceId,
    pinSaltHex
  );

  const durationDays = Math.max(1, Math.min(365, Math.trunc(params.durationDays ?? 30)));

  return {
    allowanceId,
    pioneerHandle: cleanHandle,
    pioneerWalletPublicKey: params.pioneerWalletPublicKey.trim(),
    storeShortCode,
    network,
    status: "ACTIVE",
    revocationEpoch,
    enrolledPalms: [leftPalm, rightPalm],
    pinSaltHex,
    pinPbkdf2HashHex,
    consecutiveFailedPinAttempts: 0,
    pinLockedUntilMs: null,
    perTxCapStroops,
    dailyCapStroops,
    currentUtcDayKey: toUtcDayKey(nowMs),
    spentInCurrentUtcDayStroops: 0n,
    nextSpendNonce: 1,
    settledIdempotencyReceipts: {},
    createdAtMs: nowMs,
    expiresAtMs: nowMs + durationDays * 24 * 60 * 60 * 1000,
    revokedAtMs: null,
  };
}

// ---------------------------------------------------------------------------
// 2. Instant 1-Tap Pioneer Revocation & Epoch Salt Rotation
// ---------------------------------------------------------------------------

export function revokeSorobanPosPalmAllowance(
  record: SorobanPalmAllowanceRecord,
  nowMs = Date.now()
): SorobanPalmAllowanceRecord {
  return {
    ...record,
    status: "REVOKED",
    revokedAtMs: nowMs,
  };
}

export function rotateSorobanPosPalmEpoch(params: {
  record: SorobanPalmAllowanceRecord;
  anatomicalIdentityTag: string;
  newPin4?: string;
  nowMs?: number;
  allowWeakPinForTest?: boolean;
}): SorobanPalmAllowanceRecord {
  const nextEpoch = params.record.revocationEpoch + 1;
  const nowMs = params.nowMs ?? Date.now();
  const appDomainSalt = `bazaar-pos-allowance:${params.record.network}:v2`;

  const leftPalm = enrollCancelablePalmCommitment({
    pioneerHandleOrPubKey: params.record.pioneerHandle,
    handSide: "LEFT_PALM",
    anatomicalIdentityTag: params.anatomicalIdentityTag,
    appDomainSalt,
    revocationEpoch: nextEpoch,
  });
  const rightPalm = enrollCancelablePalmCommitment({
    pioneerHandleOrPubKey: params.record.pioneerHandle,
    handSide: "RIGHT_PALM",
    anatomicalIdentityTag: params.anatomicalIdentityTag,
    appDomainSalt,
    revocationEpoch: nextEpoch,
  });

  let pinPbkdf2HashHex = params.record.pinPbkdf2HashHex;
  let pinSaltHex = params.record.pinSaltHex;
  if (params.newPin4 !== undefined) {
    const check = validateFourDigitPosPin(
      params.newPin4,
      params.allowWeakPinForTest === true
    );
    if (!check.valid) {
      throw new Error(`WEAK_OR_MALFORMED_4_DIGIT_PIN: ${check.reason}`);
    }
    pinSaltHex = sha256Hex(
      `rotated-pin-salt|${params.record.allowanceId}|epoch:${nextEpoch}`
    ).slice(0, 32);
    pinPbkdf2HashHex = derivePinPbkdf2Hex(
      params.newPin4.trim(),
      params.record.allowanceId,
      pinSaltHex
    );
  }

  return {
    ...params.record,
    status: "ACTIVE",
    revocationEpoch: nextEpoch,
    enrolledPalms: [leftPalm, rightPalm],
    pinSaltHex,
    pinPbkdf2HashHex,
    consecutiveFailedPinAttempts: 0,
    pinLockedUntilMs: null,
    revokedAtMs: null,
    createdAtMs: nowMs,
  };
}

// ---------------------------------------------------------------------------
// 3. Execute 1:1 `@username / ShortCode + Palm Wave + 4-Digit PIN` POS Charge
// ---------------------------------------------------------------------------

export function executeSorobanPalmPosSpend(params: {
  allowance: SorobanPalmAllowanceRecord;
  /** 1:1 identifier entered at POS counter (`@username` or 4-char `storeShortCode`). */
  presentedLookupToken: string;
  presentedPin4: string;
  liveScan: EphemeralPalmarVectorInput;
  livenessFrames: readonly PalmFlexionFrameSample[];
  merchantId: string;
  countryCode: string;
  orderSubtotalStroops: bigint;
  orderIdempotencyKey: string;
  expectedSpendNonce?: number;
  /** Wallet balance & subentries for Protocol 28 `footprintGuard` check. */
  pioneerWalletBalanceStroops?: bigint;
  pioneerWalletSubentryCount?: number;
  nowMs?: number;
  env?: Record<string, string | undefined>;
}): SorobanPalmPosSpendResult {
  const nowMs = params.nowMs ?? Date.now();
  const env = params.env ?? process.env;

  // Compute exact 10^7-stroop country-adaptive tax quote up front so UI always receives transparent numbers
  const taxQuote = evaluateCountryAdaptiveTax({
    merchantCountry: params.countryCode,
    buyerCountry: params.countryCode,
    category: "LOCAL_RETAIL",
    supplyChannel: "COUNTER_POS",
    pricingMode: "TAX_EXCLUSIVE",
    subtotalPiStroops: params.orderSubtotalStroops,
  });

  const subtotalStroops = taxQuote.netTaxablePiStroops;
  const merchantTaxReserveStroops = taxQuote.countryTaxPiStroops;
  const buyerTotalPayableStroops = subtotalStroops + merchantTaxReserveStroops;
  const protocolAllowanceFeeStroops =
    (subtotalStroops * POS_ALLOWANCE_PROTOCOL_FEE_BPS) / 10_000n;
  const merchantNetPayoutStroops = subtotalStroops - protocolAllowanceFeeStroops;

  const stroopConservationExact =
    merchantNetPayoutStroops +
      merchantTaxReserveStroops +
      protocolAllowanceFeeStroops ===
    buyerTotalPayableStroops;

  const subentryCount = params.pioneerWalletSubentryCount ?? 2; // e.g., 2 extra multisig signers = 1.96 Pi floor
  const { minRequiredTotalBalanceStroops } =
    computeProtocol28MinRequiredBalanceStroops({
      subentryCount,
      spendAmountStroops: buyerTotalPayableStroops,
    });

  // Roll UTC daily spend bucket automatically when date changes
  const todayUtc = toUtcDayKey(nowMs);
  let working: SorobanPalmAllowanceRecord =
    params.allowance.currentUtcDayKey === todayUtc
      ? { ...params.allowance }
      : {
          ...params.allowance,
          currentUtcDayKey: todayUtc,
          spentInCurrentUtcDayStroops: 0n,
        };

  const makeAmounts = (remStroops: bigint) => ({
    buyerTotalPayablePi: formatStroopsToPi(buyerTotalPayableStroops),
    merchantNetPayoutPi: formatStroopsToPi(merchantNetPayoutStroops),
    merchantTaxReservePi: formatStroopsToPi(merchantTaxReserveStroops),
    protocolAllowanceFeePi: formatStroopsToPi(protocolAllowanceFeeStroops),
    remainingDailyCapPi: formatStroopsToPi(remStroops),
    minRequiredWalletBalancePi: formatStroopsToPi(
      minRequiredTotalBalanceStroops
    ),
  });

  const reject = (
    code: PosAllowanceRejectionCode,
    updated = working
  ): SorobanPalmPosSpendResult => {
    const rem =
      updated.dailyCapStroops > updated.spentInCurrentUtcDayStroops
        ? updated.dailyCapStroops - updated.spentInCurrentUtcDayStroops
        : 0n;
    return {
      authorized: false,
      idempotentReplay: false,
      rejectionCode: code,
      fallbackToStandardQr: true,
      updatedAllowance: updated,
      receipt: null,
      amountsPi: makeAmounts(rem),
    };
  };

  // 0. Anti-phishing secret-input guard
  try {
    assertNoSecretOrPassphraseLeak(params.presentedLookupToken);
    assertNoSecretOrPassphraseLeak(params.liveScan.pioneerHandleOrPubKey);
  } catch {
    return reject("PHISHING_SECRET_INPUT_BLOCKED");
  }

  // 1. Idempotency replay check (safe retry on flaky merchant Wi-Fi without double-charging)
  const cleanIdemKey = String(params.orderIdempotencyKey || "").trim();
  if (cleanIdemKey && working.settledIdempotencyReceipts[cleanIdemKey]) {
    const existing = working.settledIdempotencyReceipts[cleanIdemKey];
    return {
      authorized: true,
      idempotentReplay: true,
      rejectionCode: "NONE",
      fallbackToStandardQr: false,
      updatedAllowance: working,
      receipt: existing,
      amountsPi: makeAmounts(existing.remainingDailyCapStroops),
    };
  }

  // 2. Allowance lifecycle & expiry check
  if (working.status !== "ACTIVE" || nowMs >= working.expiresAtMs) {
    const expiredState: SorobanPalmAllowanceRecord =
      working.status === "ACTIVE" && nowMs >= working.expiresAtMs
        ? { ...working, status: "EXPIRED" }
        : working;
    return reject("ALLOWANCE_REVOKED_OR_EXPIRED", expiredState);
  }

  // 3. Strict 1:1 Lookup (`@username` or 4-char `storeShortCode`) — never 1:N global search
  const lookup = params.presentedLookupToken.trim();
  const matchesHandle = lookup.toLowerCase() === working.pioneerHandle;
  const matchesShortCode = lookup.toUpperCase() === working.storeShortCode;
  if (!matchesHandle && !matchesShortCode) {
    return reject("LOOKUP_1_TO_1_HANDLE_MISMATCH");
  }

  // 4. Active 3-strike PIN brute-force lockout window check
  if (working.pinLockedUntilMs !== null && nowMs < working.pinLockedUntilMs) {
    return reject("PIN_LOCKOUT_ACTIVE_USE_QR_FALLBACK");
  }
  if (working.pinLockedUntilMs !== null && nowMs >= working.pinLockedUntilMs) {
    working = {
      ...working,
      consecutiveFailedPinAttempts: 0,
      pinLockedUntilMs: null,
    };
  }

  // 5. Constant-time 4-digit Salted PBKDF2 PIN check + 3-strike counter
  const rawPin = String(params.presentedPin4 ?? "").trim();
  const candidatePinHash = /^\d{4}$/.test(rawPin)
    ? derivePinPbkdf2Hex(rawPin, working.allowanceId, working.pinSaltHex)
    : "";
  if (
    !candidatePinHash ||
    !constantTimeHexEqual(candidatePinHash, working.pinPbkdf2HashHex)
  ) {
    const strikes = working.consecutiveFailedPinAttempts + 1;
    const locked = strikes >= POS_PIN_MAX_FAILED_ATTEMPTS;
    const penalized: SorobanPalmAllowanceRecord = {
      ...working,
      consecutiveFailedPinAttempts: strikes,
      pinLockedUntilMs: locked ? nowMs + POS_PIN_LOCKOUT_DURATION_MS : null,
    };
    return reject(
      locked ? "PIN_LOCKOUT_ACTIVE_USE_QR_FALLBACK" : "INVALID_4_DIGIT_POS_PIN",
      penalized
    );
  }

  // Valid PIN resets consecutive failure counter
  if (working.consecutiveFailedPinAttempts > 0) {
    working = {
      ...working,
      consecutiveFailedPinAttempts: 0,
      pinLockedUntilMs: null,
    };
  }

  // 6. Monotonic Soroban allowance nonce anti-replay guard
  if (
    params.expectedSpendNonce !== undefined &&
    params.expectedSpendNonce !== working.nextSpendNonce
  ) {
    return reject("REPLAYED_OR_OUT_OF_ORDER_NONCE");
  }

  // 7. Fail-closed Mainnet isolation & contract check (`lib/soroban-config.ts`)
  const effectiveEnv: Record<string, string | undefined> = {
    ...env,
    NEXT_PUBLIC_PI_SANDBOX: working.network === "mainnet" ? "false" : "true",
  };
  const contractId = resolveVaultContractId(effectiveEnv) || null;
  const networkPassphrase = resolveNetworkPassphrase(effectiveEnv);

  if (isPiMainnetEnv(effectiveEnv)) {
    const mainnetEnabled =
      String(env.ENABLE_MAINNET_PALM_POS_ALLOWANCE || "")
        .trim()
        .toLowerCase() === "true";
    if (!mainnetEnabled) {
      return reject("MAINNET_PALM_ALLOWANCE_GATED");
    }
    if (!contractId) {
      return reject("MISSING_MAINNET_CONTRACT_OVERRIDE");
    }
    if (
      String(env.ENFORCE_MAINNET_PILOT_CAP || "true")
        .trim()
        .toLowerCase() !== "false" &&
      buyerTotalPayableStroops > PHASE1_MAINNET_PILOT_CAP_STROOPS
    ) {
      return reject("MAINNET_PILOT_0_1_PI_CEILING");
    }
  }

  // 8. Per-Tx & Rolling UTC-Day Allowance Caps
  if (buyerTotalPayableStroops > working.perTxCapStroops) {
    return reject("EXCEEDS_USER_PER_TX_ALLOWANCE_CAP");
  }
  if (
    working.spentInCurrentUtcDayStroops + buyerTotalPayableStroops >
    working.dailyCapStroops
  ) {
    return reject("EXCEEDS_USER_DAILY_UTC_ALLOWANCE_CAP");
  }

  // 9. Protocol 28 `0.49 Pi` Base-Reserve `footprintGuard` pre-check (`pi-apps/pi-nodejs#43`)
  if (
    params.pioneerWalletBalanceStroops !== undefined &&
    params.pioneerWalletBalanceStroops < minRequiredTotalBalanceStroops
  ) {
    return reject("FOOTPRINT_GUARD_RESERVE_FLOOR_TRAP");
  }

  // 10. Client-derived Cancelable BioHash + RM(1,6) Fuzzy Extractor + Flexion PAD check
  const recon = reconstructPalmWitnessFromLiveScan({
    enrolledRecords: working.enrolledPalms,
    liveScan: {
      ...params.liveScan,
      pioneerHandleOrPubKey: working.pioneerHandle,
    },
    livenessFrames: params.livenessFrames,
  });

  if (!recon.matched || !recon.ephemeralWitnessHex) {
    return reject("LIVENESS_OR_PALM_COMMITMENT_FAILED");
  }

  // 11. Build deterministic Soroban `spend_palm_allowance` invocation envelope
  const spendNonce = working.nextSpendNonce;
  const merchantSymbol = sanitizeSorobanSymbol(params.merchantId);
  const witnessAuthTagHex = hmacSha256Hex(
    recon.ephemeralWitnessHex,
    `bazaar:soroban-palm-pos:v2|${working.allowanceId}|nonce:${spendNonce}|${merchantSymbol}|${buyerTotalPayableStroops.toString()}`
  );

  const unsignedEnvelope = {
    version: "bzr-soroban-palm-pos-v2" as const,
    network: working.network,
    networkPassphrase,
    contractId,
    method: "spend_palm_allowance" as const,
    allowanceId: working.allowanceId,
    merchantSymbol,
    spendNonce,
    buyerTotalStroops: buyerTotalPayableStroops.toString(),
    taxJurisdictionCode: taxQuote.taxingJurisdictionCode,
    footprintGuardEnabled: true,
    minRequiredWalletBalanceStroops: minRequiredTotalBalanceStroops.toString(),
    witnessAuthTagHex,
  };
  const envelopeDigestHex = sha256Hex(JSON.stringify(unsignedEnvelope));

  const envelope: SorobanPosAllowanceEnvelope = {
    ...unsignedEnvelope,
    envelopeDigestHex,
  };

  const newSpentToday =
    working.spentInCurrentUtcDayStroops + buyerTotalPayableStroops;
  const remainingDailyCapStroops = working.dailyCapStroops - newSpentToday;

  const receipt: SorobanPalmPosSpendReceipt = {
    receiptId: `pos_palm_rcpt_${envelopeDigestHex.slice(0, 16)}`,
    allowanceId: working.allowanceId,
    orderIdempotencyKey: cleanIdemKey || `idem_nonce_${spendNonce}`,
    merchantId: params.merchantId,
    spendNonce,
    countryCode: taxQuote.taxingJurisdictionCode,
    taxAuthorityLabel: taxQuote.profile.taxAuthorityLabel,
    effectiveTaxBps: taxQuote.effectiveCountryTaxBps,
    buyerTotalPayableStroops,
    merchantNetPayoutStroops,
    merchantTaxReserveStroops,
    protocolAllowanceFeeStroops,
    remainingDailyCapStroops,
    stroopConservationExact,
    footprintGuardPassed: true,
    sorobanDispatchMode: contractId
      ? "SOROBAN_ENVELOPE_READY"
      : "TESTNET_SIM_SEAL",
    envelope,
    settledAtMs: nowMs,
  };

  const nextReceipts = cleanIdemKey
    ? { ...working.settledIdempotencyReceipts, [cleanIdemKey]: receipt }
    : working.settledIdempotencyReceipts;

  const updatedAllowance: SorobanPalmAllowanceRecord = {
    ...working,
    spentInCurrentUtcDayStroops: newSpentToday,
    nextSpendNonce: spendNonce + 1,
    settledIdempotencyReceipts: nextReceipts,
  };

  return {
    authorized: true,
    idempotentReplay: false,
    rejectionCode: "NONE",
    fallbackToStandardQr: false,
    updatedAllowance,
    receipt,
    amountsPi: makeAmounts(remainingDailyCapStroops),
  };
}
