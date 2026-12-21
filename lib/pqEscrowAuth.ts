// Location: lib/pqEscrowAuth.ts
import { createHash } from "node:crypto";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { StrKey } from "@stellar/stellar-sdk";

const MAX_SOROBAN_SYMBOL_BYTES = 32;
const SOROBAN_SYMBOL_CHARSET_RE = /^[a-zA-Z0-9_]+$/;
const HEX_STRICT_RE = /^(?:0x)?[0-9a-fA-F]+$/;

const MIN_I128 = -(1n << 127n);
const MAX_I128 = (1n << 127n) - 1n;
const MAX_U64 = (1n << 64n) - 1n;

export const ML_DSA_65_PUBLIC_KEY_BYTES = 1952;
export const ML_DSA_65_SIGNATURE_BYTES = 3309;
export const ML_DSA_65_SEED_BYTES = 32;
export const FIPS_204_MAX_CONTEXT_BYTES = 255;

/**
 * C87-3 opt-in v2 domain-separation constants (OFF by default; v1 remains active
 * for deployed `CAQMHSA6M2LSDJIHDLPCFJMXC2DQNTNZHV6QMWD3IR6FW3FLR4J7EGEV`).
 */
export const PQ_ESCROW_AUTH_V2_DOMAIN_PREFIX = "PI-BAZAAR-ESCROW-AUTH-V2";
export const PQ_ESCROW_AUTH_V2_CTX_PREFIX = "PI-BAZAAR-CAP87-CTX-V2:";

export type PqEscrowPayloadVersion = "v1" | "v2";

function decodeContractId(contractAddress: string): Buffer {
  if (typeof contractAddress !== "string") {
    throw new Error("Contract address must be a string.");
  }
  const trimmed = contractAddress.trim();
  if (!trimmed) {
    throw new Error("Contract address cannot be empty.");
  }

  // CAP-84 explicit diagnostic: Soroban `env.current_contract_address()` is always unmuxed C...
  if (StrKey.isValidMuxedContract(trimmed)) {
    throw new Error(
      `Expected unmuxed contract ('C...') StrKey for XDR payload; received CAP-84 muxed contract ('W...'). Unwrap base contractId first.`
    );
  }

  if (!StrKey.isValidContract(trimmed)) {
    throw new Error(
      `Invalid Soroban contract ('C...') StrKey address: "${trimmed}".`
    );
  }

  const hash32 = Buffer.from(StrKey.decodeContract(trimmed));
  if (hash32.length !== 32) {
    throw new Error(`Expected 32-byte contract hash, got ${hash32.length}.`);
  }
  return hash32;
}

function parseExactIntegerBigInt(
  value: bigint | number | string,
  label: string
): bigint {
  if (typeof value === "bigint") {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || !Number.isSafeInteger(value)) {
      throw new Error(`${label} must be a finite safe integer, got ${value}.`);
    }
    return BigInt(value);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed || !/^-?\d+$/.test(trimmed)) {
      throw new Error(`${label} must be a valid base-10 integer string, got "${value}".`);
    }
    return BigInt(trimmed);
  }
  throw new Error(`${label} must be a bigint, safe integer, or integer string.`);
}

function isAllZeroBytes(bytes: Uint8Array): boolean {
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] !== 0) return false;
  }
  return true;
}

function parseFixedByteArray(
  input: Uint8Array | Buffer | string,
  expectedLength: number,
  label: string
): Uint8Array {
  let bytes: Uint8Array;

  if (typeof input === "string") {
    const trimmed = input.trim();
    if (!trimmed || !HEX_STRICT_RE.test(trimmed)) {
      throw new Error(`${label} hex string contains invalid characters or is empty.`);
    }
    const hex = trimmed.startsWith("0x") || trimmed.startsWith("0X")
      ? trimmed.slice(2)
      : trimmed;
    if (hex.length !== expectedLength * 2) {
      throw new Error(
        `${label} hex must be exactly ${expectedLength * 2} hex chars (${expectedLength} bytes), got ${hex.length} chars.`
      );
    }
    bytes = new Uint8Array(Buffer.from(hex, "hex"));
  } else if (input instanceof Uint8Array) {
    // Defensive copy so internal zeroization of derived local copies never mutates caller-owned buffers.
    bytes = new Uint8Array(input.byteLength);
    bytes.set(new Uint8Array(input.buffer, input.byteOffset, input.byteLength));
  } else {
    throw new Error(`${label} must be a Uint8Array, Buffer, or hex string.`);
  }

  if (bytes.length !== expectedLength) {
    throw new Error(
      `${label} must be exactly ${expectedLength} bytes, got ${bytes.length}.`
    );
  }

  if (isAllZeroBytes(bytes)) {
    throw new Error(`${label} cannot be all-zero bytes.`);
  }

  return bytes;
}

/**
 * Strictly parses & validates a persistent 32-byte ML-DSA-65 (FIPS 204) seed (64 hex chars or 32B).
 */
export function parseMlDsa65Seed(
  input: Uint8Array | Buffer | string
): Uint8Array {
  return parseFixedByteArray(
    input,
    ML_DSA_65_SEED_BYTES,
    "ML-DSA-65 seed"
  );
}

/**
 * Deterministically derives the 1,952-byte FIPS 204 ML-DSA-65 public key from a persistent 32-byte seed
 * and immediately zeroizes the expanded secret key.
 */
export function deriveMlDsa65PublicKeyFromSeed(
  seed: Uint8Array | Buffer | string
): Buffer {
  const seedBytes = parseMlDsa65Seed(seed);
  const keys = ml_dsa65.keygen(seedBytes);
  try {
    const pub = Buffer.from(keys.publicKey);
    if (pub.length !== ML_DSA_65_PUBLIC_KEY_BYTES) {
      throw new Error(
        `Unexpected ML-DSA-65 public key length: ${pub.length} (expected ${ML_DSA_65_PUBLIC_KEY_BYTES})`
      );
    }
    return pub;
  } finally {
    keys.secretKey.fill(0);
    seedBytes.fill(0);
  }
}

/**
 * Strictly parses & validates an ML-DSA-65 (FIPS 204) public key (1952 bytes / 3904 hex chars).
 */
export function parseMlDsa65PublicKey(
  input: Uint8Array | Buffer | string
): Uint8Array {
  return parseFixedByteArray(
    input,
    ML_DSA_65_PUBLIC_KEY_BYTES,
    "ML-DSA-65 public key"
  );
}

/**
 * Strictly parses & validates an ML-DSA-65 (FIPS 204) signature (3309 bytes / 6618 hex chars).
 */
export function parseMlDsa65Signature(
  input: Uint8Array | Buffer | string
): Uint8Array {
  return parseFixedByteArray(
    input,
    ML_DSA_65_SIGNATURE_BYTES,
    "ML-DSA-65 signature"
  );
}

/**
 * XDR encoding for Soroban `Address::Contract(hash32)` -> `ScVal::Address(ScAddress::Contract(hash32))`
 * 4B SCV_ADDRESS (18) + 4B SC_ADDRESS_TYPE_CONTRACT (1) + 32B contract hash = 40 bytes.
 */
export function encodeContractAddressXdr(contractAddress: string): Buffer {
  const hash32 = decodeContractId(contractAddress);
  const buf = Buffer.alloc(4 + 4 + 32);
  buf.writeUInt32BE(18, 0);
  buf.writeUInt32BE(1, 4);
  hash32.copy(buf, 8);
  return buf;
}

/**
 * XDR encoding for Soroban `Symbol` -> `ScVal::Symbol(ScSymbol(bytes))`
 * 4B SCV_SYMBOL (15) + 4B byte length + UTF-8 bytes + zero-padding to 4-byte boundary.
 */
export function encodeSymbolXdr(symbolText: string): Buffer {
  if (typeof symbolText !== "string") {
    throw new Error("Soroban Symbol must be a string.");
  }
  const trimmed = symbolText.trim();
  if (!trimmed) {
    throw new Error("Soroban Symbol cannot be empty");
  }
  if (!SOROBAN_SYMBOL_CHARSET_RE.test(trimmed)) {
    throw new Error(
      `Soroban Symbol "${trimmed}" contains invalid characters (allowed: [a-zA-Z0-9_]+)`
    );
  }
  const strBuf = Buffer.from(trimmed, "utf8");
  if (strBuf.length > MAX_SOROBAN_SYMBOL_BYTES) {
    throw new Error(
      `Soroban Symbol "${trimmed}" exceeds ${MAX_SOROBAN_SYMBOL_BYTES} bytes (${strBuf.length})`
    );
  }
  const padLen = (4 - (strBuf.length % 4)) % 4;
  const buf = Buffer.alloc(4 + 4 + strBuf.length + padLen);
  buf.writeUInt32BE(15, 0);
  buf.writeUInt32BE(strBuf.length, 4);
  strBuf.copy(buf, 8);
  return buf;
}

/**
 * Strict signed 128-bit big-endian encoding without silent overflow/truncation.
 */
export function i128ToBigEndianBytes(value: bigint | number | string): Buffer {
  const parsed = parseExactIntegerBigInt(value, "i128 value");
  if (parsed < MIN_I128 || parsed > MAX_I128) {
    throw new Error(
      `i128 value out of signed 128-bit range: ${parsed.toString()}.`
    );
  }

  const buf = Buffer.alloc(16);
  let v = parsed;
  if (v < 0n) {
    v += 1n << 128n;
  }
  for (let i = 15; i >= 0; i--) {
    buf[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return buf;
}

/**
 * Strict unsigned 64-bit big-endian encoding without silent wraparound on negative/overflow inputs.
 */
export function u64ToBigEndianBytes(value: bigint | number | string): Buffer {
  const parsed = parseExactIntegerBigInt(value, "u64 value");
  if (parsed < 0n || parsed > MAX_U64) {
    throw new Error(
      `u64 value out of unsigned 64-bit range [0, 2^64-1]: ${parsed.toString()}.`
    );
  }
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(parsed, 0);
  return buf;
}

export interface EscrowAuthPayloadParams {
  contractId: string;
  action?: string;
  escrowId: string;
  amount: bigint | number | string;
  nonce: bigint | number | string;
  /**
   * C87-3 opt-in payload version. Defaults to `"v1"` (deployed contract parity).
   * Setting `"v2"` requires `networkPassphrase` and binds `network_id` + FIPS 204 `ctx`.
   */
  payloadVersion?: PqEscrowPayloadVersion;
  /** Required only when `payloadVersion === "v2"` (hashed via SHA-256 to 32-byte network_id). */
  networkPassphrase?: string;
}

/**
 * Computes the 32-byte Stellar/Pi `network_id = SHA-256(networkPassphrase)` for C87-3 v2 payloads.
 */
export function computeNetworkIdHash(networkPassphrase: string): Buffer {
  if (typeof networkPassphrase !== "string" || !networkPassphrase.trim()) {
    throw new Error("C87-3 v2 payload requires a non-empty networkPassphrase.");
  }
  return createHash("sha256").update(networkPassphrase.trim(), "utf8").digest();
}

/**
 * Builds the non-empty 63-byte FIPS 204 ML-DSA context string for C87-3 v2:
 *   ASCII("PI-BAZAAR-CAP87-CTX-V2:") (23B) || ScVal::Address(ScAddress::Contract(hash32)) (40B)
 */
export function buildEscrowMlDsaContextV2(contractAddress: string): Uint8Array {
  const prefix = Buffer.from(PQ_ESCROW_AUTH_V2_CTX_PREFIX, "utf8");
  const contractXdr = encodeContractAddressXdr(contractAddress);
  const ctx = Buffer.concat([prefix, contractXdr]);
  if (ctx.length > FIPS_204_MAX_CONTEXT_BYTES) {
    throw new Error(
      `FIPS 204 context exceeds ${FIPS_204_MAX_CONTEXT_BYTES} bytes (got ${ctx.length}).`
    );
  }
  return new Uint8Array(ctx);
}

/**
 * C87-3 opt-in v2 escrow payload with network_id and versioned domain prefix:
 *   ASCII("PI-BAZAAR-ESCROW-AUTH-V2") (24B) || SHA256(networkPassphrase) (32B) || v1_payload
 */
export function buildEscrowAuthPayloadV2(
  params: EscrowAuthPayloadParams & { networkPassphrase: string }
): Buffer {
  const networkId = computeNetworkIdHash(params.networkPassphrase);
  const v1Payload = buildEscrowAuthPayload({
    ...params,
    payloadVersion: "v1",
  });
  return Buffer.concat([
    Buffer.from(PQ_ESCROW_AUTH_V2_DOMAIN_PREFIX, "utf8"),
    networkId,
    v1Payload,
  ]);
}

function resolvePayloadAndContext(params: EscrowAuthPayloadParams): {
  payload: Buffer;
  context?: Uint8Array;
  payloadVersion: PqEscrowPayloadVersion;
} {
  const version: PqEscrowPayloadVersion = params.payloadVersion ?? "v1";
  if (version === "v2") {
    if (!params.networkPassphrase || !params.networkPassphrase.trim()) {
      throw new Error(
        "C87-3 v2 escrow auth requires networkPassphrase for network_id domain binding."
      );
    }
    return {
      payload: buildEscrowAuthPayloadV2({
        ...params,
        networkPassphrase: params.networkPassphrase,
      }),
      context: buildEscrowMlDsaContextV2(params.contractId),
      payloadVersion: "v2",
    };
  }
  return {
    payload: buildEscrowAuthPayload(params),
    context: undefined,
    payloadVersion: "v1",
  };
}

/**
 * Mirrors `build_escrow_auth_payload` in `bazaar-vault/src/lib.rs` (v1 wire format):
 * contract_xdr (40B) || action_symbol_xdr || escrow_id_symbol_xdr || amount_i128_be (16B) || nonce_u64_be (8B)
 */
export function buildEscrowAuthPayload(params: EscrowAuthPayloadParams): Buffer {
  if (!params || typeof params !== "object") {
    throw new Error("EscrowAuthPayloadParams object is required.");
  }

  const {
    contractId,
    action = "RESOLVE",
    escrowId,
    amount,
    nonce,
  } = params;

  const parsedAmount = parseExactIntegerBigInt(amount, "amount");
  if (parsedAmount <= 0n) {
    throw new Error(`Escrow auth amount must be positive (> 0), got ${parsedAmount.toString()}.`);
  }

  const parsedNonce = parseExactIntegerBigInt(nonce, "nonce");
  if (parsedNonce <= 0n || parsedNonce > MAX_U64) {
    throw new Error(
      `Escrow auth nonce must be in [1, 2^64-1], got ${parsedNonce.toString()}.`
    );
  }

  return Buffer.concat([
    encodeContractAddressXdr(contractId),
    encodeSymbolXdr(action),
    encodeSymbolXdr(escrowId),
    i128ToBigEndianBytes(parsedAmount),
    u64ToBigEndianBytes(parsedNonce),
  ]);
}

export interface StrictPqVerificationResult {
  valid: boolean;
  error?: string;
  payloadHex?: string;
  payloadVersion?: PqEscrowPayloadVersion;
}

/**
 * Strict ML-DSA-65 verification helper returning a structured result with explicit error reasons
 * and zero silent pass-through on malformed payloads, hex, lengths, all-zero keys/sigs, or crypto errors.
 * Defaults to v1 wire parity; pass `payloadVersion: "v2"` + `networkPassphrase` for opt-in C87-3 v2.
 */
export function verifyEscrowAuthWithMlDsa65Strict(
  params: EscrowAuthPayloadParams,
  signature: Uint8Array | Buffer | string,
  publicKey: Uint8Array | Buffer | string
): StrictPqVerificationResult {
  try {
    const { payload, context, payloadVersion } = resolvePayloadAndContext(params);
    const sigBytes = parseMlDsa65Signature(signature);
    const pubBytes = parseMlDsa65PublicKey(publicKey);
    const message = new Uint8Array(payload);

    const verified = context
      ? ml_dsa65.verify(sigBytes, message, pubBytes, { context })
      : ml_dsa65.verify(sigBytes, message, pubBytes);
    if (!verified) {
      return {
        valid: false,
        error: "ML-DSA-65 signature verification failed.",
        payloadHex: payload.toString("hex"),
        payloadVersion,
      };
    }

    return {
      valid: true,
      payloadHex: payload.toString("hex"),
      payloadVersion,
    };
  } catch (err: unknown) {
    return {
      valid: false,
      error:
        err instanceof Error
          ? err.message
          : "Malformed ML-DSA-65 escrow authorization input.",
    };
  }
}

/**
 * Boolean ML-DSA-65 verifier (backwards-compatible wrapper around strict verifier;
 * returns false cleanly on malformed keys, signatures, or payload parameters).
 */
export function verifyEscrowAuthWithMlDsa65(
  params: EscrowAuthPayloadParams,
  signature: Uint8Array | Buffer | string,
  publicKey: Uint8Array | Buffer | string
): boolean {
  return verifyEscrowAuthWithMlDsa65Strict(params, signature, publicKey).valid;
}

export interface SignedPqDisputeAuth {
  payload: Buffer;
  payloadHex: string;
  payloadVersion: PqEscrowPayloadVersion;
  contextHex: string | null;
  pqPublicKey: Buffer;
  pqPublicKeyHex: string;
  pqSignature: Buffer;
  pqSignatureHex: string;
  pqSecretKey: Uint8Array;
  zeroizeSecretKey: () => void;
}

/**
 * Signs the escrow authorization payload with ML-DSA-65 (FIPS 204) using a persistent 32-byte `seed`
 * and verifies locally.
 *
 * C87-2: Unconditional ephemeral `ml_dsa65.keygen()` is intentionally disabled. A persistent 32-byte
 * `seed` is strictly required, and when `expectedPublicKey` is provided, the derived public key MUST
 * match the pinned `PqPubKey` byte-for-byte before signing proceeds.
 * C87-3: Defaults to v1 wire parity; opt in to v2 via `params.payloadVersion = "v2"` + `networkPassphrase`.
 */
export function signEscrowAuthWithMlDsa65(
  params: EscrowAuthPayloadParams,
  seed: Uint8Array | Buffer | string,
  expectedPublicKey?: Uint8Array | Buffer | string
): SignedPqDisputeAuth {
  if (seed === undefined || seed === null || (typeof seed === "string" && !seed.trim())) {
    throw new Error(
      "PQ_SEED_MISSING: Persistent 32-byte ML-DSA-65 pqSeed is required; ephemeral keypair generation is disabled (C87-2)."
    );
  }

  const seedBytes = parseMlDsa65Seed(seed);
  const { payload, context, payloadVersion } = resolvePayloadAndContext(params);
  const message = new Uint8Array(payload);

  const keys = ml_dsa65.keygen(seedBytes);
  seedBytes.fill(0);

  const pqPublicKey = Buffer.from(keys.publicKey);
  if (pqPublicKey.length !== ML_DSA_65_PUBLIC_KEY_BYTES) {
    keys.secretKey.fill(0);
    throw new Error(
      `Unexpected ML-DSA-65 public key length: pub=${pqPublicKey.length} (expected ${ML_DSA_65_PUBLIC_KEY_BYTES})`
    );
  }

  if (expectedPublicKey !== undefined && expectedPublicKey !== null) {
    let pinnedBytes: Uint8Array;
    try {
      pinnedBytes = parseMlDsa65PublicKey(expectedPublicKey);
    } catch (err) {
      keys.secretKey.fill(0);
      throw err;
    }
    if (!Buffer.from(pinnedBytes).equals(pqPublicKey)) {
      keys.secretKey.fill(0);
      throw new Error(
        "PQ_PUBKEY_MISMATCH: Derived ML-DSA-65 public key does not match pinned PqPubKey (C87-2)."
      );
    }
  }

  const sig = context
    ? ml_dsa65.sign(message, keys.secretKey, { context })
    : ml_dsa65.sign(message, keys.secretKey);

  const selfOk = context
    ? ml_dsa65.verify(sig, message, keys.publicKey, { context })
    : ml_dsa65.verify(sig, message, keys.publicKey);
  if (!selfOk) {
    keys.secretKey.fill(0);
    throw new Error("ML-DSA-65 local signature self-verification failed");
  }

  const pqSignature = Buffer.from(sig);
  if (pqSignature.length !== ML_DSA_65_SIGNATURE_BYTES) {
    keys.secretKey.fill(0);
    throw new Error(
      `Unexpected ML-DSA-65 signature length: sig=${pqSignature.length} (expected ${ML_DSA_65_SIGNATURE_BYTES})`
    );
  }

  const pqSecretKey = new Uint8Array(keys.secretKey);

  return {
    payload,
    payloadHex: payload.toString("hex"),
    payloadVersion,
    contextHex: context ? Buffer.from(context).toString("hex") : null,
    pqPublicKey,
    pqPublicKeyHex: pqPublicKey.toString("hex"),
    pqSignature,
    pqSignatureHex: pqSignature.toString("hex"),
    pqSecretKey,
    zeroizeSecretKey: () => {
      pqSecretKey.fill(0);
      keys.secretKey.fill(0);
    },
  };
}
