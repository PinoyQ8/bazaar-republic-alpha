// Location: scripts/verify-p4-sovereign-v2.ts
// Deterministic offline CI invariant suite #13 for P4 (Sovereign V2 Foundation):
//   1. Soroban DAO execution envelope determinism & fail-closed Mainnet isolation
//   2. BQV Phase 0 FIPS 204 ML-DSA-65 keygen -> sign -> verify, tamper rejection, 32-byte commit, zeroization
//   3. BQV Phase 0 FIPS 203 ML-KEM-768 encapsulate/decapsulate round-trip
//   4. Domain-separated PQ-HD subkey derivation determinism & isolation
//   5. Governance execute route & 384px Global 6 Playwright spec wiring checks

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildSorobanDaoExecutionEnvelope,
  prepareSorobanDaoExecution,
} from "../lib/governance/sorobanDaoExecutor";
import {
  BQV_COMPLIANCE_NOTICE,
  BQV_SIZES,
  deriveBqvSubkeySeed,
  generateBqvSigningKeypair,
  runBqvKemRoundTrip,
  signBqvMessage,
  verifyBqvSignature,
  zeroizeBytes,
} from "../lib/pqc/quantumVaultEngine";
import { CANONICAL_VAULT_CONTRACT_ID } from "../lib/soroban-config";

const SYNTHETIC_SEED = "S" + "B".repeat(55);

function testSorobanDaoExecutor() {
  const input = {
    proposalId: "prop_001",
    targetParameter: "ESCROW_TIMELOCK_HOURS",
    configKey: "escrow.defaultTimelockHours",
    proposedValue: 72,
    executionSealHash: "a".repeat(64),
    executedAtIso: "2026-12-25T12:00:00.000Z",
    network: "mainnet" as const,
  };

  // Deterministic digest
  const e1 = buildSorobanDaoExecutionEnvelope(input, {
    NEXT_PUBLIC_PI_SANDBOX: "false",
    BAZAAR_VAULT_MAINNET_CONTRACT_ID: "C" + "N".repeat(55),
  });
  const e2 = buildSorobanDaoExecutionEnvelope(input, {
    NEXT_PUBLIC_PI_SANDBOX: "false",
    BAZAAR_VAULT_MAINNET_CONTRACT_ID: "C" + "N".repeat(55),
  });
  assert.equal(e1.proposalDigestHex, e2.proposalDigestHex);
  assert.equal(e1.proposalDigestHex.length, 64);

  // Disabled by default -> DB_SEAL_ONLY
  const disabled = prepareSorobanDaoExecution(input, {
    NEXT_PUBLIC_PI_SANDBOX: "false",
  });
  assert.equal(disabled.dispatched, false);
  assert.equal(disabled.mode, "DB_SEAL_ONLY");

  // Enabled on Mainnet with Testnet contract bleed-through -> blocked fail-closed
  const bleed = prepareSorobanDaoExecution(input, {
    NEXT_PUBLIC_PI_SANDBOX: "false",
    ENABLE_SOROBAN_DAO_EXECUTION: "true",
    BAZAAR_VAULT_MAINNET_CONTRACT_ID: CANONICAL_VAULT_CONTRACT_ID,
    STELLAR_DEPLOYER_SECRET: SYNTHETIC_SEED,
  });
  assert.equal(bleed.dispatched, false);
  assert.equal(bleed.skippedReason, "MISSING_MAINNET_CONTRACT_OVERRIDE");

  // Enabled with explicit Mainnet contract + valid seed format -> envelope ready & zero secret leak
  const ready = prepareSorobanDaoExecution(input, {
    NEXT_PUBLIC_PI_SANDBOX: "false",
    ENABLE_SOROBAN_DAO_EXECUTION: "true",
    BAZAAR_VAULT_MAINNET_CONTRACT_ID: "C" + "N".repeat(55),
    STELLAR_DEPLOYER_SECRET: SYNTHETIC_SEED,
  });
  assert.equal(ready.dispatched, true);
  assert.equal(ready.mode, "SOROBAN_ENVELOPE_READY");
  assert.equal(JSON.stringify(ready).includes(SYNTHETIC_SEED), false);
}

async function testBqvPhase0Engine() {
  assert.ok(BQV_COMPLIANCE_NOTICE.includes("SEPARATE"));

  // Deterministic domain-separated derivation
  const master = new Uint8Array(32).fill(7);
  const dsaSeedA = await deriveBqvSubkeySeed(master, "mldsa65/acct", 0);
  const dsaSeedB = await deriveBqvSubkeySeed(master, "mldsa65/acct", 0);
  const kemSeed = await deriveBqvSubkeySeed(master, "mlkem768/enc", 0);
  const slhSeed = await deriveBqvSubkeySeed(master, "slhdsa/rec", 0);

  assert.equal(Buffer.from(dsaSeedA).equals(Buffer.from(dsaSeedB)), true);
  assert.equal(Buffer.from(dsaSeedA).equals(Buffer.from(kemSeed)), false);
  assert.equal(Buffer.from(dsaSeedA).equals(Buffer.from(slhSeed)), false);

  // Real FIPS 204 ML-DSA-65 sign/verify + tamper rejection + zeroization
  const kp = await generateBqvSigningKeypair(dsaSeedA);
  assert.equal(kp.publicKey.length, BQV_SIZES.mldsa65PublicKeyBytes);
  assert.equal(kp.publicKeyHashHex.length, 64);

  const msg = "BZR_ESCROW_RELEASE:ESC_001:0.1PI";
  const sig = signBqvMessage(msg, kp.secretKey);
  assert.equal(sig.length, BQV_SIZES.mldsa65SignatureBytes);
  assert.equal(verifyBqvSignature(msg, sig, kp.publicKey), true);
  assert.equal(verifyBqvSignature(`${msg}_TAMPER`, sig, kp.publicKey), false);

  zeroizeBytes(kp.secretKey);
  assert.equal(kp.secretKey.every((b) => b === 0), true);

  // Real FIPS 203 ML-KEM-768 encapsulate/decapsulate round-trip
  const kemRes = await runBqvKemRoundTrip();
  assert.equal(kemRes.encapsulatedBytes, BQV_SIZES.mlkem768CiphertextBytes);
  assert.equal(kemRes.sharedSecretBytes, BQV_SIZES.mlkem768SharedSecretBytes);
  assert.equal(kemRes.sharedSecretsMatch, true);
  assert.equal(kemRes.sharedSecretFingerprintHex.length, 24);
}

function testWiringAndE2eSpec() {
  const execRoute = fs.readFileSync(
    path.join(process.cwd(), "app/api/governance/proposals/[id]/execute/route.ts"),
    "utf8"
  );
  assert.ok(execRoute.includes("prepareSorobanDaoExecution"));

  const testLab = fs.readFileSync(
    path.join(process.cwd(), "app/demo/test-lab/page.tsx"),
    "utf8"
  );
  assert.ok(testLab.includes("QuantumVaultLabPanel"));

  const spec = fs.readFileSync(
    path.join(process.cwd(), "tests/e2e/mobile-384-global6.spec.ts"),
    "utf8"
  );
  assert.ok(spec.includes("width: 384"));
  for (const loc of ['"en"', '"tl"', '"ar"', '"es"', '"id"', '"zh"']) {
    assert.ok(spec.includes(loc), `Missing locale ${loc} in mobile 384px E2E spec`);
  }
  assert.ok(spec.includes('"rtl"'));
}

async function main() {
  testSorobanDaoExecutor();
  console.log("[PASS] Soroban DAO execution envelope & fail-closed Mainnet isolation");
  await testBqvPhase0Engine();
  console.log("[PASS] BQV Phase 0 ML-DSA-65 + ML-KEM-768 + PQ-HD derivation + zeroization");
  testWiringAndE2eSpec();
  console.log("[PASS] Execute route, Test-Lab BQV tab & 384px Global 6 Playwright spec wired");
  console.log("P4 Sovereign V2 foundation verification passed.");
}

main().catch((err) => {
  console.error("[FAIL] P4 verification:", err);
  process.exit(1);
});
