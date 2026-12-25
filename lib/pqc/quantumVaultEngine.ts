// Location: lib/pqc/quantumVaultEngine.ts
// Bazaar Quantum Vault (BQV) — Phase 0 R&D Engine (RFC-003)
// Uses already-installed NIST-standardized @noble/post-quantum primitives:
//   - FIPS 204 ML-DSA-65 (signatures + 32-byte SHA-256 on-chain hash commitment)
//   - FIPS 203 ML-KEM-768 (post-quantum key encapsulation for HNDL defense)
// Runs identically in Node.js (CI invariants) and modern browsers (Test-Lab).
//
// COMPLIANCE: Strictly separate from a Pioneer's 24-word Pi Wallet passphrase.

import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";

export const BQV_COMPLIANCE_NOTICE =
  "BAZAAR QUANTUM VAULT KEY — SEPARATE FROM YOUR PI WALLET PASSPHRASE";

export const BQV_SIZES = {
  mldsa65PublicKeyBytes: 1952,
  mldsa65SignatureBytes: 3309,
  mlkem768PublicKeyBytes: 1184,
  mlkem768CiphertextBytes: 1088,
  mlkem768SharedSecretBytes: 32,
  hashCommitBytes: 32,
} as const;

export type BqvDomain = "mldsa65/acct" | "slhdsa/rec" | "mlkem768/enc";

export interface BqvSigningKeypair {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
  publicKeyHashHex: string;
}

export interface BqvKemKeypair {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
}

export interface BqvKemRoundTripResult {
  encapsulatedBytes: number;
  sharedSecretBytes: number;
  sharedSecretsMatch: boolean;
  sharedSecretFingerprintHex: string;
}

/** Explicitly overwrites sensitive key material with zeros. */
export function zeroizeBytes(buf: Uint8Array | null | undefined): void {
  if (!buf) return;
  buf.fill(0);
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function sha256Bytes(data: Uint8Array): Promise<Uint8Array> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("WebCrypto SubtleCrypto is required for BQV SHA-256 hashing.");
  }
  const copied = new Uint8Array(data.length);
  copied.set(data);
  const digest = await subtle.digest("SHA-256", copied);
  return new Uint8Array(digest);
}

/**
 * Domain-separated deterministic seed derivation for RFC-003 PQ-HD hierarchy.
 * Derives a 32-byte subkey seed per domain + account index.
 */
export async function deriveBqvSubkeySeed(
  masterEntropy: Uint8Array,
  domain: BqvDomain,
  accountIndex = 0
): Promise<Uint8Array> {
  if (masterEntropy.length < 32) {
    throw new Error("BQV master entropy must be at least 32 bytes (256-bit).");
  }
  const safeIndex = Math.max(0, Math.trunc(accountIndex));
  const label = new TextEncoder().encode(`bzr-v1/${domain}/${safeIndex}`);
  const combined = new Uint8Array(label.length + 1 + masterEntropy.length);
  combined.set(label, 0);
  combined[label.length] = 0x00;
  combined.set(masterEntropy, label.length + 1);
  try {
    return await sha256Bytes(combined);
  } finally {
    zeroizeBytes(combined);
  }
}

/** Generates a FIPS 204 ML-DSA-65 keypair and its 32-byte Soroban rent-saving commitment. */
export async function generateBqvSigningKeypair(
  seed?: Uint8Array
): Promise<BqvSigningKeypair> {
  const kp = seed ? ml_dsa65.keygen(seed) : ml_dsa65.keygen();
  const hashBytes = await sha256Bytes(kp.publicKey);
  return {
    publicKey: kp.publicKey,
    secretKey: kp.secretKey,
    publicKeyHashHex: bytesToHex(hashBytes),
  };
}

export function signBqvMessage(
  message: string | Uint8Array,
  secretKey: Uint8Array
): Uint8Array {
  const msgBytes =
    typeof message === "string" ? new TextEncoder().encode(message) : message;
  return ml_dsa65.sign(msgBytes, secretKey);
}

export function verifyBqvSignature(
  message: string | Uint8Array,
  signature: Uint8Array,
  publicKey: Uint8Array
): boolean {
  const msgBytes =
    typeof message === "string" ? new TextEncoder().encode(message) : message;
  try {
    return ml_dsa65.verify(signature, msgBytes, publicKey);
  } catch {
    return false;
  }
}

/** Generates a FIPS 203 ML-KEM-768 keypair for HNDL-resistant backup/P2P envelopes. */
export function generateBqvKemKeypair(): BqvKemKeypair {
  const kp = ml_kem768.keygen();
  return { publicKey: kp.publicKey, secretKey: kp.secretKey };
}

/** Runs an ephemeral encapsulate -> decapsulate round-trip and zeroizes temporary secrets. */
export async function runBqvKemRoundTrip(
  keypair?: BqvKemKeypair
): Promise<BqvKemRoundTripResult> {
  const kp = keypair ?? generateBqvKemKeypair();
  const ownsKeypair = !keypair;
  const enc = ml_kem768.encapsulate(kp.publicKey);
  const dec = ml_kem768.decapsulate(enc.cipherText, kp.secretKey);
  try {
    const match = equalBytes(enc.sharedSecret, dec);
    const fpBytes = await sha256Bytes(enc.sharedSecret);
    return {
      encapsulatedBytes: enc.cipherText.length,
      sharedSecretBytes: enc.sharedSecret.length,
      sharedSecretsMatch: match,
      sharedSecretFingerprintHex: bytesToHex(fpBytes).slice(0, 24),
    };
  } finally {
    zeroizeBytes(enc.sharedSecret);
    zeroizeBytes(dec);
    if (ownsKeypair) zeroizeBytes(kp.secretKey);
  }
}
