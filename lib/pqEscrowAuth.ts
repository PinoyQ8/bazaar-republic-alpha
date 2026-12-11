// Location: lib/pqEscrowAuth.ts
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
    bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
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
}

/**
 * Mirrors `build_escrow_auth_payload` in `bazaar-vault/src/lib.rs`:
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
}

/**
 * Strict ML-DSA-65 verification helper returning a structured result with explicit error reasons
 * and zero silent pass-through on malformed payloads, hex, lengths, all-zero keys/sigs, or crypto errors.
 */
export function verifyEscrowAuthWithMlDsa65Strict(
  params: EscrowAuthPayloadParams,
  signature: Uint8Array | Buffer | string,
  publicKey: Uint8Array | Buffer | string
): StrictPqVerificationResult {
  try {
    const payload = buildEscrowAuthPayload(params);
    const sigBytes = parseMlDsa65Signature(signature);
    const pubBytes = parseMlDsa65PublicKey(publicKey);
    const message = new Uint8Array(payload);

    const verified = ml_dsa65.verify(sigBytes, message, pubBytes);
    if (!verified) {
      return {
        valid: false,
        error: "ML-DSA-65 signature verification failed.",
        payloadHex: payload.toString("hex"),
      };
    }

    return {
      valid: true,
      payloadHex: payload.toString("hex"),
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
  pqPublicKey: Buffer;
  pqPublicKeyHex: string;
  pqSignature: Buffer;
  pqSignatureHex: string;
  pqSecretKey: Uint8Array;
  zeroizeSecretKey: () => void;
}

/**
 * Signs the escrow authorization payload with ML-DSA-65 (FIPS 204) and verifies locally.
 * Optionally accepts a 32-byte `seed` for deterministic/test key generation.
 */
export function signEscrowAuthWithMlDsa65(
  params: EscrowAuthPayloadParams,
  seed?: Uint8Array
): SignedPqDisputeAuth {
  if (seed !== undefined) {
    if (!(seed instanceof Uint8Array)) {
      throw new Error("ML-DSA-65 seed must be a Uint8Array.");
    }
    if (seed.length !== ML_DSA_65_SEED_BYTES) {
      throw new Error(
        `ML-DSA-65 seed must be exactly ${ML_DSA_65_SEED_BYTES} bytes, got ${seed.length}`
      );
    }
  }

  const payload = buildEscrowAuthPayload(params);
  const message = new Uint8Array(payload);

  const keys = seed ? ml_dsa65.keygen(seed) : ml_dsa65.keygen();
  const sig = ml_dsa65.sign(message, keys.secretKey);

  if (!ml_dsa65.verify(sig, message, keys.publicKey)) {
    throw new Error("ML-DSA-65 local signature self-verification failed");
  }

  const pqPublicKey = Buffer.from(keys.publicKey);
  const pqSignature = Buffer.from(sig);

  if (
    pqPublicKey.length !== ML_DSA_65_PUBLIC_KEY_BYTES ||
    pqSignature.length !== ML_DSA_65_SIGNATURE_BYTES
  ) {
    throw new Error(
      `Unexpected ML-DSA-65 lengths: pub=${pqPublicKey.length} (expected ${ML_DSA_65_PUBLIC_KEY_BYTES}), sig=${pqSignature.length} (expected ${ML_DSA_65_SIGNATURE_BYTES})`
    );
  }

  const pqSecretKey = new Uint8Array(keys.secretKey);

  return {
    payload,
    payloadHex: payload.toString("hex"),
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
