import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { Account, Keypair, contract as StellarContract, xdr } from "@stellar/stellar-sdk";
import {
  CANONICAL_MESH_VAULTS_CONTRACT_ID,
  CANONICAL_PI_TESTNET_PASSPHRASE,
  CANONICAL_PI_TESTNET_RPC_URL,
  CANONICAL_PI_TOKEN_CONTRACT_ID,
  CANONICAL_VAULT_CONTRACT_ID,
  isValidEscrowSymbol,
  normalizeEscrowSymbol,
  resolveNetworkPassphrase,
  resolveSorobanRpcUrl,
  resolveStakeContractId,
  resolveTokenContractId,
  resolveVaultContractId,
  tryNormalizeEscrowSymbol,
} from "../lib/soroban-config";
import {
  encodeSymbolXdr,
  signEscrowAuthWithMlDsa65,
  verifyEscrowAuthWithMlDsa65,
} from "../lib/pqEscrowAuth";
import { BazaarVaultService } from "../services/bazaarVaultService";
import {
  buildContractCodeKey,
  buildExtendTtlTransaction,
  buildInstanceKey,
  buildRestoreFootprintTransaction,
  classifyEntryTtl,
  parseTtlConfig,
} from "./bzr-ttl-keeper";

let passed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    throw err;
  }
}

async function run() {
  console.log("=== SOROBAN VAULT, ESCROW & TTL AUDIT TEST SUITE (ZERO TESTNET SPEND) ===\n");

  // 1. Contract pointer & env parity
  await test("Env resolvers ignore Stellar SDF Testnet bleed-through and default to Pi Testnet", () => {
    const leakyEnv = {
      NEXT_PUBLIC_SOROBAN_RPC_URL: "https://soroban-testnet.stellar.org",
      NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE: "Test SDF Network ; September 2015",
    };
    assert.equal(resolveSorobanRpcUrl(leakyEnv), CANONICAL_PI_TESTNET_RPC_URL);
    assert.equal(resolveNetworkPassphrase(leakyEnv), CANONICAL_PI_TESTNET_PASSPHRASE);
    assert.equal(resolveVaultContractId({}), CANONICAL_VAULT_CONTRACT_ID);
    assert.equal(resolveTokenContractId({}), CANONICAL_PI_TOKEN_CONTRACT_ID);
  });

  await test("Stake contract pointer remains isolated from buyer escrow vault contract", () => {
    const stakeId = resolveStakeContractId({});
    assert.equal(stakeId, CANONICAL_MESH_VAULTS_CONTRACT_ID);
    assert.notEqual(stakeId, CANONICAL_VAULT_CONTRACT_ID);
  });

  await test(".env.local parity check (active P30 vault, Pi SAC token, Pi Testnet RPC & TTL thresholds)", () => {
    const envPath = path.resolve(process.cwd(), ".env.local");
    if (!fs.existsSync(envPath)) return;
    const parsed = dotenv.parse(fs.readFileSync(envPath, "utf8"));
    assert.equal(resolveVaultContractId(parsed), CANONICAL_VAULT_CONTRACT_ID);
    assert.equal(resolveTokenContractId(parsed), CANONICAL_PI_TOKEN_CONTRACT_ID);
    assert.equal(resolveSorobanRpcUrl(parsed), CANONICAL_PI_TESTNET_RPC_URL);
    assert.equal(resolveNetworkPassphrase(parsed), CANONICAL_PI_TESTNET_PASSPHRASE);
    assert.notEqual(resolveStakeContractId(parsed), resolveVaultContractId(parsed));
    assert.equal(parsed.NEXT_PUBLIC_SOROBAN_RPC_URL, CANONICAL_PI_TESTNET_RPC_URL);
    assert.equal(parsed.NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE, CANONICAL_PI_TESTNET_PASSPHRASE);
  });

  // 2. Symbol vs String serialization
  await test("Compiled BazaarVault ContractSpec requires Symbol (17) for all escrow_id parameters", () => {
    const bindingPath = path.resolve(
      process.cwd(),
      "lib/mesh/contracts/bazaar-vault/src/index.ts"
    );
    const src = fs.readFileSync(bindingPath, "utf8");
    const matches = [...src.matchAll(/"(AAAA[A-Za-z0-9+/=]+)"/g)].map((m) => m[1]);
    assert.ok(matches.length > 0, "Expected ContractSpec XDR entries");
    const spec = new StellarContract.Spec(matches);
    const escrowFuncs = spec.funcs().filter((fn: any) =>
      (typeof fn.inputs === "function" ? fn.inputs() : fn.inputs).some(
        (i: any) => String(typeof i.name === "function" ? i.name() : i.name) === "escrow_id"
      )
    );
    assert.equal(escrowFuncs.length, 8);
    for (const fn of escrowFuncs as any[]) {
      const inputs = typeof fn.inputs === "function" ? fn.inputs() : fn.inputs;
      const escrowArg = inputs.find(
        (i: any) => String(typeof i.name === "function" ? i.name() : i.name) === "escrow_id"
      );
      const rawTypeB64 = String(escrowArg.type);
      const typeCode = Buffer.from(rawTypeB64, "base64").readUInt32BE(0);
      assert.equal(typeCode, 17, `Expected SC_SPEC_TYPE_SYMBOL (17), got ${typeCode}`);
    }
  });

  await test("normalizeEscrowSymbol enforces <=32 chars and [a-zA-Z0-9_]+ with hyphen normalization", () => {
    assert.equal(normalizeEscrowSymbol("esc-2026-01"), "esc_2026_01");
    assert.equal(normalizeEscrowSymbol("A".repeat(32)), "A".repeat(32));
    assert.equal(isValidEscrowSymbol("PQ30_06"), true);
    assert.equal(isValidEscrowSymbol("A".repeat(33)), false);
    assert.equal(tryNormalizeEscrowSymbol("bad.id"), null);
    assert.equal(tryNormalizeEscrowSymbol("bad id"), null);
    assert.equal(tryNormalizeEscrowSymbol("esc:01"), null);
    assert.equal(tryNormalizeEscrowSymbol(""), null);
    assert.throws(() => normalizeEscrowSymbol("A".repeat(33)), /exceeds Soroban Symbol max length/);
    assert.throws(() => normalizeEscrowSymbol("bad/char"), /invalid Soroban Symbol characters/);
  });

  await test("PQ ML-DSA-65 Symbol encoding rejects invalid charset and verifies deterministic payload/nonce", () => {
    assert.throws(() => encodeSymbolXdr("bad.symbol"), /invalid characters/);
    assert.throws(() => encodeSymbolXdr("A".repeat(33)), /exceeds 32 bytes/);
    const seed = new Uint8Array(32).fill(7);
    const params = {
      contractId: CANONICAL_VAULT_CONTRACT_ID,
      action: "RESOLVE",
      escrowId: "PQ30_AUDIT_01",
      amount: 10_000_000n,
      nonce: 42n,
    };
    const signed = signEscrowAuthWithMlDsa65(params, seed);
    try {
      assert.equal(verifyEscrowAuthWithMlDsa65(params, signed.pqSignature, signed.pqPublicKey), true);
      assert.equal(
        verifyEscrowAuthWithMlDsa65({ ...params, nonce: 43n }, signed.pqSignature, signed.pqPublicKey),
        false
      );
    } finally {
      signed.zeroizeSecretKey();
    }
  });

  // 3. Escrow lifecycle service guards (mocked RPC, zero funds spent)
  await test("BazaarVaultService.refundFunds blocks active on-chain timelock before broadcasting", async () => {
    const svc = new BazaarVaultService(CANONICAL_VAULT_CONTRACT_ID);
    const consumer = Keypair.random();
    const provider = Keypair.random();
    let executeCalled = false;

    (svc as any).getVault = async () => ({
      consumer: consumer.publicKey(),
      provider: provider.publicKey(),
      amount: 10_000_000n,
      status: "Locked",
      protocol_version: 30,
      token_contract: CANONICAL_PI_TOKEN_CONTRACT_ID,
      expires_at: BigInt(Math.floor(Date.now() / 1000) + 3600),
    });
    (svc as any).executeContractCall = async () => {
      executeCalled = true;
      return { hash: "SHOULD_NOT_SEND" };
    };

    await assert.rejects(
      () => svc.refundFunds("ESC_TIMELOCK_01", consumer.publicKey(), consumer),
      /TIMELOCK_ACTIVE/
    );
    assert.equal(executeCalled, false);
  });

  await test("BazaarVaultService.refundFunds proceeds once on-chain timelock expires", async () => {
    const svc = new BazaarVaultService(CANONICAL_VAULT_CONTRACT_ID);
    const consumer = Keypair.random();
    const provider = Keypair.random();
    let executeCalled = false;

    (svc as any).getVault = async () => ({
      consumer: consumer.publicKey(),
      provider: provider.publicKey(),
      amount: 10_000_000n,
      status: "Locked",
      protocol_version: 30,
      token_contract: CANONICAL_PI_TOKEN_CONTRACT_ID,
      expires_at: BigInt(Math.floor(Date.now() / 1000) - 60),
    });
    (svc as any).executeContractCall = async () => {
      executeCalled = true;
      return { hash: "MOCK_REFUND_HASH", status: "SUCCESS" };
    };

    const res = await svc.refundFunds("ESC_EXPIRED_01", consumer.publicKey(), consumer);
    assert.equal(executeCalled, true);
    assert.equal(res.hash, "MOCK_REFUND_HASH");
  });

  await test("BazaarVaultService.resolveDispute avoids hardcoded nonce=1n and forwards explicit nonce", async () => {
    const svc = new BazaarVaultService(CANONICAL_VAULT_CONTRACT_ID);
    const admin = Keypair.random();
    const consumer = Keypair.random();
    const provider = Keypair.random();
    const capturedNonces: bigint[] = [];

    (svc as any).getVault = async () => ({
      consumer: consumer.publicKey(),
      provider: provider.publicKey(),
      amount: 10_000_000n,
      status: "Disputed",
      protocol_version: 30,
      token_contract: CANONICAL_PI_TOKEN_CONTRACT_ID,
      expires_at: BigInt(Math.floor(Date.now() / 1000) + 3600),
    });
    (svc as any).executeContractCall = async (_src: string, op: any) => {
      const args = op?.body?.value?.hostFunction?.value?.args || [];
      const nonceScVal = args[5];
      const nonceVal = BigInt(nonceScVal?.value ?? nonceScVal?.u64?.()?.toString?.() ?? 0);
      capturedNonces.push(nonceVal);
      return { hash: `MOCK_RESOLVE_${nonceVal}`, status: "SUCCESS" };
    };

    await svc.resolveDispute(
      {
        escrowId: "PQ30_NONCE_TEST",
        adminAddress: admin.publicKey(),
        payoutToAddress: provider.publicKey(),
        nonce: 99n,
      },
      admin
    );
    await svc.resolveDispute(
      {
        escrowId: "PQ30_NONCE_TEST",
        adminAddress: admin.publicKey(),
        payoutToAddress: provider.publicKey(),
      },
      admin
    );

    assert.equal(capturedNonces[0], 99n);
    assert.ok(capturedNonces[1] > 1_000_000_000n, "Default nonce should be epoch-derived, not hardcoded 1n");
  });

  // 4. TTL Keeper footprints, relative extendTo & RestoreFootprintOp
  await test("TTL Keeper parseTtlConfig reads env thresholds and dry-run/once flags", () => {
    const cfg = parseTtlConfig(
      {
        TTL_SAFETY_THRESHOLD_LEDGERS: "15000",
        TTL_EXTEND_LEDGERS: "250000",
        TTL_BASE_FEE: "500000",
        TTL_POLL_INTERVAL_MS: "60000",
        TTL_INCLUDE_TOKEN_CONTRACT: "true",
      },
      ["--once", "--dry-run"]
    );
    assert.equal(cfg.safetyThresholdLedgers, 15000);
    assert.equal(cfg.extendLedgers, 250000);
    assert.equal(cfg.baseFee, "500000");
    assert.equal(cfg.pollIntervalMs, 60000);
    assert.equal(cfg.dryRun, true);
    assert.equal(cfg.once, true);
    assert.deepEqual(cfg.contractIds, [
      CANONICAL_VAULT_CONTRACT_ID,
      CANONICAL_PI_TOKEN_CONTRACT_ID,
    ]);
  });

  await test("classifyEntryTtl distinguishes ARCHIVED, NEEDS_EXTEND, and HEALTHY", () => {
    assert.equal(classifyEntryTtl(null, 28_000_000, 10_000).status, "ARCHIVED");
    assert.equal(classifyEntryTtl(27_999_999, 28_000_000, 10_000).status, "ARCHIVED");
    assert.equal(classifyEntryTtl(28_005_000, 28_000_000, 10_000).status, "NEEDS_EXTEND");
    assert.equal(classifyEntryTtl(28_050_000, 28_000_000, 10_000).status, "HEALTHY");
  });

  await test("buildExtendTtlTransaction uses RELATIVE extendTo and readOnly instance+WASM footprint", () => {
    const dummy = new Account(Keypair.random().publicKey(), "100");
    const instKey = buildInstanceKey(CANONICAL_VAULT_CONTRACT_ID);
    const codeKey = buildContractCodeKey("f4daec0bc8f362502e470a2842479fdbb34659fba81527392282a31f84bc8c6c");
    const tx = buildExtendTtlTransaction({
      sourceAccount: dummy,
      footprintKeys: [instKey, codeKey],
      extendLedgers: 100_000,
      fee: "1000000",
      networkPassphrase: CANONICAL_PI_TESTNET_PASSPHRASE,
    });

    const op0: any = tx.operations[0];
    assert.equal(op0.type, "extendFootprintTtl");
    assert.equal(op0.extendTo, 100_000);

    const envTx: any = (tx.toEnvelope() as any).value.tx;
    const footprint = envTx.ext.value.resources.footprint;
    assert.equal(footprint.readOnly.length, 2);
    assert.equal(footprint.readWrite.length, 0);
  });

  await test("buildRestoreFootprintTransaction places archived keys in readWrite footprint", () => {
    const dummy = new Account(Keypair.random().publicKey(), "100");
    const instKey = buildInstanceKey(CANONICAL_VAULT_CONTRACT_ID);
    const tx = buildRestoreFootprintTransaction({
      sourceAccount: dummy,
      archivedKeys: [instKey],
      fee: "1000000",
      networkPassphrase: CANONICAL_PI_TESTNET_PASSPHRASE,
    });

    const op0: any = tx.operations[0];
    assert.equal(op0.type, "restoreFootprint");

    const envTx: any = (tx.toEnvelope() as any).value.tx;
    const footprint = envTx.ext.value.resources.footprint;
    assert.equal(footprint.readOnly.length, 0);
    assert.equal(footprint.readWrite.length, 1);
  });

  console.log(`\n✅ All ${passed} audit verification tests passed.`);
}

run().catch((err) => {
  console.error("\n❌ Audit test suite failed:", err);
  process.exit(1);
});
