// Location: lib/protocol30.ts
import { StrKey } from "@stellar/stellar-sdk";

/**
 * Protocol 30 ("Bell") Compatibility Helpers:
 * - CAP-84: W... muxed contract addresses & M... muxed accounts alongside G... / C...
 * - CAP-88: Millisecond ledger timestamp normalization & sub-second monotonic ledger progression
 */

export const PROTOCOL_30_VERSION = 30;
export const CAP88_MS_THRESHOLD = 100_000_000_000n; // >= 10^11 indicates Unix milliseconds vs seconds
const MAX_U64 = (1n << 64n) - 1n;

export type SorobanAddressKind =
  | "ACCOUNT"
  | "MUXED_ACCOUNT"
  | "CONTRACT"
  | "MUXED_CONTRACT";

export type ParsedSorobanAddress =
  | {
      valid: true;
      kind: SorobanAddressKind;
      /** Trimmed canonical StrKey input */
      address: string;
      /** Unmuxed base G... account or C... contract address */
      baseAddress: string;
      /** Unsigned 64-bit muxed ID for M... / W... addresses, else null */
      muxedId: bigint | null;
    }
  | {
      valid: false;
      error: string;
    };

function cleanStr(raw: unknown): string {
  return typeof raw === "string" ? raw.trim() : "";
}

/** G... Ed25519 public key (56 chars, CRC16 verified). */
export function isValidEd25519AccountAddress(raw: unknown): raw is string {
  const s = cleanStr(raw);
  return Boolean(s) && StrKey.isValidEd25519PublicKey(s);
}

/** M... CAP-27 muxed Ed25519 account address (69 chars, CRC16 verified). */
export function isValidMuxedAccountAddress(raw: unknown): raw is string {
  const s = cleanStr(raw);
  return Boolean(s) && StrKey.isValidMed25519PublicKey(s);
}

/** C... Soroban contract address (56 chars, CRC16 verified). */
export function isValidContractAddress(raw: unknown): raw is string {
  const s = cleanStr(raw);
  return Boolean(s) && StrKey.isValidContract(s);
}

/** W... CAP-84 muxed Soroban contract address (69 chars, CRC16 verified). */
export function isValidMuxedContractAddress(raw: unknown): raw is string {
  const s = cleanStr(raw);
  return Boolean(s) && StrKey.isValidMuxedContract(s);
}

/**
 * Recognizes any valid Protocol 30 Soroban Address StrKey:
 * G... (Ed25519 account), M... (muxed account), C... (contract), or W... (CAP-84 muxed contract).
 */
export function isValidSorobanAddress(raw: unknown): raw is string {
  const s = cleanStr(raw);
  if (!s) return false;
  return (
    StrKey.isValidEd25519PublicKey(s) ||
    StrKey.isValidMed25519PublicKey(s) ||
    StrKey.isValidContract(s) ||
    StrKey.isValidMuxedContract(s)
  );
}

/**
 * Recognizes any Stellar/Soroban StrKey (G..., S..., C..., M..., W...) so machine/node
 * validators can strictly reject cryptographic/network strkeys as host nodeIds.
 */
export function isAnyStellarOrSorobanStrKey(raw: unknown): boolean {
  const s = cleanStr(raw);
  if (!s) return false;
  return (
    StrKey.isValidEd25519PublicKey(s) ||
    StrKey.isValidEd25519SecretSeed(s) ||
    StrKey.isValidMed25519PublicKey(s) ||
    StrKey.isValidContract(s) ||
    StrKey.isValidMuxedContract(s)
  );
}

/**
 * Parses any G..., M..., C..., or W... Soroban address, returning its kind,
 * unmuxed base address (G... or C...), and optional u64 muxedId.
 */
export function parseSorobanAddress(raw: unknown): ParsedSorobanAddress {
  const s = cleanStr(raw);
  if (!s) {
    return { valid: false, error: "Address cannot be empty." };
  }

  if (StrKey.isValidEd25519PublicKey(s)) {
    return {
      valid: true,
      kind: "ACCOUNT",
      address: s,
      baseAddress: s,
      muxedId: null,
    };
  }

  if (StrKey.isValidMed25519PublicKey(s)) {
    const decoded = Buffer.from(StrKey.decodeMed25519PublicKey(s));
    if (decoded.length !== 40) {
      return { valid: false, error: "Malformed M... muxed account payload length." };
    }
    const baseAddress = StrKey.encodeEd25519PublicKey(decoded.subarray(0, 32));
    const muxedId = decoded.readBigUInt64BE(32);
    return {
      valid: true,
      kind: "MUXED_ACCOUNT",
      address: s,
      baseAddress,
      muxedId,
    };
  }

  if (StrKey.isValidContract(s)) {
    return {
      valid: true,
      kind: "CONTRACT",
      address: s,
      baseAddress: s,
      muxedId: null,
    };
  }

  if (StrKey.isValidMuxedContract(s)) {
    const decoded = Buffer.from(StrKey.decodeMuxedContract(s));
    if (decoded.length !== 40) {
      return { valid: false, error: "Malformed W... muxed contract payload length." };
    }
    const baseAddress = StrKey.encodeContract(decoded.subarray(0, 32));
    const muxedId = decoded.readBigUInt64BE(32);
    return {
      valid: true,
      kind: "MUXED_CONTRACT",
      address: s,
      baseAddress,
      muxedId,
    };
  }

  return {
    valid: false,
    error: `Invalid Stellar/Soroban address "${s}" (expected G..., M..., C..., or W... StrKey).`,
  };
}

/**
 * Encodes a CAP-84 W... muxed contract address from an unmuxed C... contract ID and u64 muxed ID.
 */
export function encodeMuxedContractAddress(
  contractId: string,
  muxedId: bigint | number | string
): string {
  const cleanContract = cleanStr(contractId);
  if (!StrKey.isValidContract(cleanContract)) {
    throw new Error(
      `Invalid unmuxed contract ID for CAP-84 encoding: "${contractId}" (expected C... StrKey).`
    );
  }

  let parsedId: bigint;
  if (typeof muxedId === "bigint") {
    parsedId = muxedId;
  } else if (typeof muxedId === "number") {
    if (!Number.isSafeInteger(muxedId) || muxedId < 0) {
      throw new Error(`CAP-84 muxedId must be a non-negative safe integer, got ${muxedId}.`);
    }
    parsedId = BigInt(muxedId);
  } else if (typeof muxedId === "string" && /^\d+$/.test(muxedId.trim())) {
    parsedId = BigInt(muxedId.trim());
  } else {
    throw new Error(`Invalid CAP-84 muxedId: "${String(muxedId)}".`);
  }

  if (parsedId < 0n || parsedId > MAX_U64) {
    throw new Error(`CAP-84 muxedId out of u64 range [0, 2^64-1]: ${parsedId.toString()}.`);
  }

  const rawContract = Buffer.from(StrKey.decodeContract(cleanContract));
  const payload = Buffer.alloc(40);
  rawContract.copy(payload, 0);
  payload.writeBigUInt64BE(parsedId, 32);
  return StrKey.encodeMuxedContract(payload);
}

/**
 * Resolves an unmuxed G... L1 account address from G... or M... (returns null for C.../W.../invalid).
 * Safe for Horizon account lookups and `new Account(source, seq)` transaction sources.
 */
export function resolveBaseAccountAddress(raw: unknown): string | null {
  const parsed = parseSorobanAddress(raw);
  if (!parsed.valid) return null;
  if (parsed.kind === "ACCOUNT" || parsed.kind === "MUXED_ACCOUNT") {
    return parsed.baseAddress;
  }
  return null;
}

/**
 * Resolves an unmuxed C... contract ID from C... or W... (returns null for G.../M.../invalid).
 */
export function resolveBaseContractAddress(raw: unknown): string | null {
  const parsed = parseSorobanAddress(raw);
  if (!parsed.valid) return null;
  if (parsed.kind === "CONTRACT" || parsed.kind === "MUXED_CONTRACT") {
    return parsed.baseAddress;
  }
  return null;
}

/**
 * Resolves any G..., M..., C..., or W... Soroban address to its unmuxed base
 * Soroban `Address` (`G...` for accounts/muxed accounts, `C...` for contracts/muxed contracts).
 * Safe for Soroban contract parameters typed `Address` (not `MuxedAddress`).
 */
export function resolveUnmuxedSorobanAddress(raw: unknown): string | null {
  const parsed = parseSorobanAddress(raw);
  return parsed.valid ? parsed.baseAddress : null;
}

// ============================================================================
// CAP-88: Millisecond Ledger Timestamps & Sub-Second Monotonic Progression
// ============================================================================

export interface LedgerProgressPoint {
  sequence?: number | bigint | null;
  closeTime?: Date | string | number | bigint | null;
}

export interface LedgerProgressionCheck {
  valid: boolean;
  isRegression: boolean;
  status: "ADVANCED" | "UNCHANGED" | "SEQUENCE_REGRESSION" | "TIMESTAMP_REGRESSION";
  /** True when sequence advanced while whole-second timestamps matched (valid under CAP-88) */
  sameSecondSubsecondAdvance: boolean;
  prevSequence: bigint | null;
  nextSequence: bigint | null;
  prevCloseTimeMs: bigint | null;
  nextCloseTimeMs: bigint | null;
  deltaMs: bigint | null;
  reason: string | null;
}

/**
 * Normalizes a ledger timestamp (Date, ISO-8601 with/without milliseconds, Unix seconds, or
 * CAP-88 Unix milliseconds) into canonical Unix milliseconds (BigInt).
 */
export function normalizeLedgerTimestampMs(
  raw: Date | string | number | bigint | null | undefined
): bigint | null {
  if (raw === null || raw === undefined) return null;

  if (raw instanceof Date) {
    const ms = raw.getTime();
    return Number.isFinite(ms) && ms >= 0 ? BigInt(Math.trunc(ms)) : null;
  }

  if (typeof raw === "bigint") {
    if (raw < 0n) return null;
    return raw >= CAP88_MS_THRESHOLD ? raw : raw * 1000n;
  }

  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0) return null;
    const asBig = BigInt(Math.trunc(raw));
    return asBig >= CAP88_MS_THRESHOLD ? asBig : BigInt(Math.round(raw * 1000));
  }

  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (/^\d+$/.test(trimmed)) {
      const asBig = BigInt(trimmed);
      return asBig >= CAP88_MS_THRESHOLD ? asBig : asBig * 1000n;
    }
    if (/^\d+\.\d+$/.test(trimmed)) {
      const [sec, frac] = trimmed.split(".");
      const whole = BigInt(sec);
      if (whole >= CAP88_MS_THRESHOLD) {
        return whole;
      }
      const paddedMs = (frac + "000").slice(0, 3);
      return whole * 1000n + BigInt(paddedMs);
    }
    const parsedMs = Date.parse(trimmed);
    return Number.isFinite(parsedMs) && parsedMs >= 0
      ? BigInt(Math.trunc(parsedMs))
      : null;
  }

  return null;
}

export function normalizeLedgerTimestampSeconds(
  raw: Date | string | number | bigint | null | undefined
): bigint | null {
  const ms = normalizeLedgerTimestampMs(raw);
  return ms === null ? null : ms / 1000n;
}

function toOptionalBigInt(val: number | bigint | null | undefined): bigint | null {
  if (val === null || val === undefined) return null;
  if (typeof val === "bigint") return val;
  if (typeof val === "number" && Number.isFinite(val) && Number.isInteger(val)) {
    return BigInt(val);
  }
  return null;
}

/**
 * Evaluates ledger progression safely under CAP-88 millisecond close times:
 * - Consecutive ledgers (next.sequence > prev.sequence) sharing the same whole second
 *   (e.g. closeTime 1796983205.120s -> 1796983205.680s OR integer 1796983205 -> 1796983205)
 *   are treated as valid forward progression, NEVER false regressions.
 * - True regressions (next.sequence < prev.sequence, or strictly backwards ms timestamp)
 *   are flagged with `isRegression: true`.
 */
export function compareLedgerProgress(
  prev: LedgerProgressPoint,
  next: LedgerProgressPoint
): LedgerProgressionCheck {
  const prevSeq = toOptionalBigInt(prev.sequence);
  const nextSeq = toOptionalBigInt(next.sequence);
  const prevMs = normalizeLedgerTimestampMs(prev.closeTime);
  const nextMs = normalizeLedgerTimestampMs(next.closeTime);
  const deltaMs = prevMs !== null && nextMs !== null ? nextMs - prevMs : null;

  if (prevSeq !== null && nextSeq !== null && nextSeq < prevSeq) {
    return {
      valid: false,
      isRegression: true,
      status: "SEQUENCE_REGRESSION",
      sameSecondSubsecondAdvance: false,
      prevSequence: prevSeq,
      nextSequence: nextSeq,
      prevCloseTimeMs: prevMs,
      nextCloseTimeMs: nextMs,
      deltaMs,
      reason: `Ledger sequence regressed from ${prevSeq.toString()} to ${nextSeq.toString()}.`,
    };
  }

  if (prevMs !== null && nextMs !== null && nextMs < prevMs) {
    return {
      valid: false,
      isRegression: true,
      status: "TIMESTAMP_REGRESSION",
      sameSecondSubsecondAdvance: false,
      prevSequence: prevSeq,
      nextSequence: nextSeq,
      prevCloseTimeMs: prevMs,
      nextCloseTimeMs: nextMs,
      deltaMs,
      reason: `Ledger close time regressed by ${(prevMs - nextMs).toString()}ms.`,
    };
  }

  const sameWholeSecond =
    prevMs !== null && nextMs !== null && prevMs / 1000n === nextMs / 1000n;
  const seqAdvanced =
    prevSeq !== null && nextSeq !== null && nextSeq > prevSeq;
  const timeAdvanced = deltaMs !== null && deltaMs > 0n;

  if (seqAdvanced || timeAdvanced) {
    return {
      valid: true,
      isRegression: false,
      status: "ADVANCED",
      sameSecondSubsecondAdvance: Boolean(sameWholeSecond && (seqAdvanced || timeAdvanced)),
      prevSequence: prevSeq,
      nextSequence: nextSeq,
      prevCloseTimeMs: prevMs,
      nextCloseTimeMs: nextMs,
      deltaMs,
      reason: null,
    };
  }

  return {
    valid: true,
    isRegression: false,
    status: "UNCHANGED",
    sameSecondSubsecondAdvance: false,
    prevSequence: prevSeq,
    nextSequence: nextSeq,
    prevCloseTimeMs: prevMs,
    nextCloseTimeMs: nextMs,
    deltaMs,
    reason: null,
  };
}

/**
 * CAP-88-safe timelock check supporting both whole-second Soroban `env.ledger().timestamp()`
 * values and millisecond timestamps without `Number(ts) * 1000` overflow.
 */
export function isTimelockActive(
  expiresAt: bigint | number | string | null | undefined,
  nowMs: number | bigint = Date.now()
): { active: boolean; expiresAtMs: bigint; expiresAtIso: string | null } {
  const expiresMs = normalizeLedgerTimestampMs(expiresAt);
  if (expiresMs === null || expiresMs <= 0n) {
    return { active: false, expiresAtMs: 0n, expiresAtIso: null };
  }

  const currentMs =
    normalizeLedgerTimestampMs(nowMs) ?? BigInt(Date.now());
  const active = currentMs < expiresMs;

  let expiresAtIso: string | null = null;
  const asNum = Number(expiresMs);
  if (Number.isSafeInteger(asNum)) {
    const d = new Date(asNum);
    if (!Number.isNaN(d.getTime())) {
      expiresAtIso = d.toISOString();
    }
  }

  return { active, expiresAtMs: expiresMs, expiresAtIso };
}

/**
 * Returns true when two Soroban addresses resolve to the same unmuxed base G... or C... address.
 * Safe for preventing CAP-84 W.../M... muxed alias bypasses in distinct-party or ownership checks.
 */
export function areSameBaseSorobanAddress(a: unknown, b: unknown): boolean {
  const baseA = resolveUnmuxedSorobanAddress(a);
  const baseB = resolveUnmuxedSorobanAddress(b);
  return Boolean(baseA && baseB && baseA === baseB);
}

/**
 * Runtime capability helper for CAP-0084 / CAP-0087 / CAP-0088 host features.
 * Callers targeting Pi Testnet or Pi Mainnet must NOT assume Protocol 30 host functions
 * (e.g. `verify_sig_ml_dsa_65`) exist unless `getLatestLedger().protocolVersion >= 30`.
 */
export function isProtocol30HostCapable(
  protocolVersion: number | string | null | undefined
): boolean {
  if (protocolVersion === null || protocolVersion === undefined) return false;
  const parsed =
    typeof protocolVersion === "number"
      ? protocolVersion
      : Number(String(protocolVersion).trim());
  return Number.isFinite(parsed) && parsed >= PROTOCOL_30_VERSION;
}
