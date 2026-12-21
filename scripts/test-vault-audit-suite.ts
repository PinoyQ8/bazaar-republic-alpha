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
  isPqEscrowAuthV2Enabled,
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
  buildEscrowAuthPayload,
  buildEscrowAuthPayloadV2,
  buildEscrowMlDsaContextV2,
  deriveMlDsa65PublicKeyFromSeed,
  encodeSymbolXdr,
  signEscrowAuthWithMlDsa65,
  verifyEscrowAuthWithMlDsa65,
} from "../lib/pqEscrowAuth";
import { BazaarVaultService, PqDisputeGuardError } from "../services/bazaarVaultService";
import {
  buildContractCodeKey,
  buildExtendTtlTransaction,
  buildInstanceKey,
  buildRestoreFootprintTransaction,
  calibrateLedgersForCadence,
  classifyEntryTtl,
  parseTtlConfig,
} from "./bzr-ttl-keeper";
import { compareLedgerProgress, encodeMuxedContractAddress } from "../lib/protocol30";
import { isValidPiPublicKey } from "../lib/pi/horizonClient";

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

  await test("C87-3: Opt-in v2 PQ payload binds network_id + FIPS 204 ctx while v1 remains default", () => {
    assert.equal(isPqEscrowAuthV2Enabled({}), false);
    assert.equal(isPqEscrowAuthV2Enabled({ PQ_ESCROW_AUTH_V2_ENABLED: "true" }), true);

    const seed = new Uint8Array(32).fill(19);
    const v1Params = {
      contractId: CANONICAL_VAULT_CONTRACT_ID,
      action: "RESOLVE",
      escrowId: "PQ30_V2_TEST",
      amount: 10_000_000n,
      nonce: 7n,
    };
    const v2TestnetParams = {
      ...v1Params,
      payloadVersion: "v2" as const,
      networkPassphrase: "Pi Testnet",
    };
    const v2MainnetParams = {
      ...v1Params,
      payloadVersion: "v2" as const,
      networkPassphrase: "Pi Mainnet",
    };

    const v1Buf = buildEscrowAuthPayload(v1Params);
    const v2TestnetBuf = buildEscrowAuthPayloadV2(v2TestnetParams);
    const v2MainnetBuf = buildEscrowAuthPayloadV2(v2MainnetParams);
    const ctx = buildEscrowMlDsaContextV2(CANONICAL_VAULT_CONTRACT_ID);

    assert.equal(ctx.length, 63);
    assert.notEqual(v1Buf.toString("hex"), v2TestnetBuf.toString("hex"));
    assert.notEqual(v2TestnetBuf.toString("hex"), v2MainnetBuf.toString("hex"));

    const signedV2 = signEscrowAuthWithMlDsa65(v2TestnetParams, seed);
    try {
      assert.equal(signedV2.payloadVersion, "v2");
      assert.ok(signedV2.contextHex && signedV2.contextHex.length === 126);
      assert.equal(verifyEscrowAuthWithMlDsa65(v2TestnetParams, signedV2.pqSignature, signedV2.pqPublicKey), true);
      // Cross-network replay MUST fail under v2
      assert.equal(verifyEscrowAuthWithMlDsa65(v2MainnetParams, signedV2.pqSignature, signedV2.pqPublicKey), false);
      // Cross-version verification (v1 vs v2) MUST fail
      assert.equal(verifyEscrowAuthWithMlDsa65(v1Params, signedV2.pqSignature, signedV2.pqPublicKey), false);
    } finally {
      signedV2.zeroizeSecretKey();
    }
  });

  await test("C87-4: BazaarVaultService.resolveDispute rejects omitted/replayed nonces and enforces strict monotonicity", async () => {
    const svc = new BazaarVaultService(CANONICAL_VAULT_CONTRACT_ID);
    const admin = Keypair.random();
    const consumer = Keypair.random();
    const provider = Keypair.random();
    const pqSeed = new Uint8Array(32).fill(9);
    const pinnedPk = deriveMlDsa65PublicKeyFromSeed(pqSeed);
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

    // Omitting nonce MUST fail with PQ_NONCE_REQUIRED (no silent Date.now() fallback)
    await assert.rejects(
      () =>
        svc.resolveDispute(
          {
            escrowId: "PQ30_NONCE_TEST",
            adminAddress: admin.publicKey(),
            payoutToAddress: provider.publicKey(),
            pqSeed,
            expectedPqPublicKey: pinnedPk,
            protocolVersionOverride: 30,
          },
          admin
        ),
      (err: any) => err instanceof PqDisputeGuardError && err.code === "PQ_NONCE_REQUIRED"
    );

    const res1 = await svc.resolveDispute(
      {
        escrowId: "PQ30_NONCE_TEST",
        adminAddress: admin.publicKey(),
        payoutToAddress: provider.publicKey(),
        nonce: 99n,
        pqSeed,
        expectedPqPublicKey: pinnedPk,
        protocolVersionOverride: 30,
      },
      admin
    );

    // Replaying same or lower nonce (<= 99n) MUST fail with PQ_NONCE_NOT_MONOTONIC
    await assert.rejects(
      () =>
        svc.resolveDispute(
          {
            escrowId: "PQ30_NONCE_TEST",
            adminAddress: admin.publicKey(),
            payoutToAddress: provider.publicKey(),
            nonce: 99n,
            pqSeed,
            expectedPqPublicKey: pinnedPk,
            protocolVersionOverride: 30,
          },
          admin
        ),
      (err: any) => err instanceof PqDisputeGuardError && err.code === "PQ_NONCE_NOT_MONOTONIC"
    );

    await svc.resolveDispute(
      {
        escrowId: "PQ30_NONCE_TEST",
        adminAddress: admin.publicKey(),
        payoutToAddress: provider.publicKey(),
        nonce: 100n,
        pqSeed,
        expectedPqPublicKey: pinnedPk,
        protocolVersionOverride: 30,
      },
      admin
    );

    assert.equal(res1.settlementAuthMode, "ON_CHAIN_PQ_ML_DSA_65");
    assert.deepEqual(capturedNonces, [99n, 100n]);
  });

  await test("C87-1: resolveDispute gates CAP-0087 when protocolVersion < 30 and supports explicit classic fallback", async () => {
    const svc = new BazaarVaultService(CANONICAL_VAULT_CONTRACT_ID);
    const admin = Keypair.random();
    const consumer = Keypair.random();
    const provider = Keypair.random();
    const calledFunctions: string[] = [];

    (svc as any).getVault = async () => ({
      consumer: consumer.publicKey(),
      provider: provider.publicKey(),
      amount: 10_000_000n,
      status: "Disputed",
      protocol_version: 28,
      token_contract: CANONICAL_PI_TOKEN_CONTRACT_ID,
      expires_at: BigInt(Math.floor(Date.now() / 1000) + 3600),
    });
    (svc as any).executeContractCall = async (_src: string, op: any) => {
      const fnName = String(op?.body?.value?.hostFunction?.value?.functionName || "");
      calledFunctions.push(fnName);
      return { hash: `MOCK_CLASSIC_${fnName}`, status: "SUCCESS" };
    };

    // Default fail-closed on Pi Protocol v28 (< 30)
    await assert.rejects(
      () =>
        svc.resolveDispute(
          {
            escrowId: "PQ28_GATE_TEST",
            adminAddress: admin.publicKey(),
            payoutToAddress: provider.publicKey(),
            protocolVersionOverride: 28,
          },
          admin
        ),
      (err: any) =>
        err instanceof PqDisputeGuardError &&
        err.code === "CAP0087_PROTOCOL_UNSUPPORTED" &&
        err.hostProtocolVersion === 28
    );
    assert.equal(calledFunctions.length, 0);

    // Explicit classic fallback routes cleanly to `resolve_dispute` without trapping on CAP-0087
    const fallbackRes = await svc.resolveDispute(
      {
        escrowId: "PQ28_GATE_TEST",
        adminAddress: admin.publicKey(),
        payoutToAddress: provider.publicKey(),
        protocolVersionOverride: 28,
        allowClassicFallback: true,
      },
      admin
    );
    assert.equal(fallbackRes.settlementAuthMode, "CLASSIC_ED25519_FALLBACK");
    assert.equal(fallbackRes.hostProtocolVersion, 28);
    assert.deepEqual(calledFunctions, ["resolve_dispute"]);
  });

  await test("C87-2: resolveDisputeWithPq enforces persistent pqSeed & pinned PqPubKey (blocks ephemeral keygen)", async () => {
    const svc = new BazaarVaultService(CANONICAL_VAULT_CONTRACT_ID);
    const admin = Keypair.random();
    const consumer = Keypair.random();
    const provider = Keypair.random();
    const seedA = new Uint8Array(32).fill(11);
    const seedB = new Uint8Array(32).fill(22);
    const pkB = deriveMlDsa65PublicKeyFromSeed(seedB);

    (svc as any).getVault = async () => ({
      consumer: consumer.publicKey(),
      provider: provider.publicKey(),
      amount: 10_000_000n,
      status: "Disputed",
      protocol_version: 30,
      token_contract: CANONICAL_PI_TOKEN_CONTRACT_ID,
      expires_at: BigInt(Math.floor(Date.now() / 1000) + 3600),
    });

    // Ensure env does not mask missing-seed / missing-pin tests
    const prevSeed = process.env.PQ_ADMIN_SEED_HEX;
    const prevPin = process.env.PQ_ADMIN_PUBLIC_KEY_HEX;
    delete process.env.PQ_ADMIN_SEED_HEX;
    delete process.env.PQ_ADMIN_PUBLIC_KEY_HEX;

    try {
      await assert.rejects(
        () =>
          svc.resolveDisputeWithPq(
            {
              escrowId: "PQ30_SEED_REQ",
              adminAddress: admin.publicKey(),
              payoutToAddress: provider.publicKey(),
              nonce: 1n,
              protocolVersionOverride: 30,
            },
            admin
          ),
        (err: any) => err instanceof PqDisputeGuardError && err.code === "PQ_SEED_MISSING"
      );

      await assert.rejects(
        () =>
          svc.resolveDisputeWithPq(
            {
              escrowId: "PQ30_PIN_REQ",
              adminAddress: admin.publicKey(),
              payoutToAddress: provider.publicKey(),
              nonce: 1n,
              pqSeed: seedA,
              protocolVersionOverride: 30,
            },
            admin
          ),
        (err: any) => err instanceof PqDisputeGuardError && err.code === "PQ_PUBKEY_PIN_MISSING"
      );

      await assert.rejects(
        () =>
          svc.resolveDisputeWithPq(
            {
              escrowId: "PQ30_PIN_MISMATCH",
              adminAddress: admin.publicKey(),
              payoutToAddress: provider.publicKey(),
              nonce: 1n,
              pqSeed: seedA,
              expectedPqPublicKey: pkB,
              protocolVersionOverride: 30,
            },
            admin
          ),
        (err: any) => err instanceof PqDisputeGuardError && err.code === "PQ_PUBKEY_MISMATCH"
      );
    } finally {
      if (prevSeed !== undefined) process.env.PQ_ADMIN_SEED_HEX = prevSeed;
      if (prevPin !== undefined) process.env.PQ_ADMIN_PUBLIC_KEY_HEX = prevPin;
    }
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

  await test("C88-4: TTL Keeper cadence calibration scales ledgers for sub-second CAP-0088 cadences without breaking legacy defaults", () => {
    // Legacy 5,000 ms/ledger defaults remain exact
    const defaultCfg = parseTtlConfig({}, ["--once"]);
    assert.equal(defaultCfg.expectedLedgerCadenceMs, 5_000);
    assert.equal(defaultCfg.safetyThresholdLedgers, 10_000);
    assert.equal(defaultCfg.extendLedgers, 100_000);

    // Sub-second CAP-0088 cadence (500 ms/ledger -> 10x ledger count for same time window)
    const fastCfg = parseTtlConfig(
      { TTL_EXPECTED_LEDGER_CADENCE_MS: "500" },
      ["--once"]
    );
    assert.equal(fastCfg.expectedLedgerCadenceMs, 500);
    assert.equal(fastCfg.safetyThresholdLedgers, 100_000);
    assert.equal(fastCfg.extendLedgers, 1_000_000);
    assert.equal(calibrateLedgersForCadence(50_000, 1_000), 50_000);

    // Explicit ledger overrides still win over cadence scaling
    const overrideCfg = parseTtlConfig(
      {
        TTL_EXPECTED_LEDGER_CADENCE_MS: "500",
        TTL_SAFETY_THRESHOLD_LEDGERS: "12345",
      },
      ["--once"]
    );
    assert.equal(overrideCfg.safetyThresholdLedgers, 12345);
  });

  await test("C84-7 & C88-3: Horizon key validator enforces CRC16 and compareLedgerProgress allows same-second CAP-0088 advance", () => {
    const gKey = Keypair.random().publicKey();
    const wKey = encodeMuxedContractAddress(CANONICAL_VAULT_CONTRACT_ID, 42n);
    assert.equal(isValidPiPublicKey(gKey), true);
    assert.equal(isValidPiPublicKey(wKey), false); // W... is a contract, not L1 account
    assert.equal(isValidPiPublicKey("G" + "A".repeat(55)), false); // Bad CRC16 rejected

    const subsec = compareLedgerProgress(
      { sequence: 100, closeTime: 1_796_983_205_120n },
      { sequence: 101, closeTime: 1_796_983_205_680n }
    );
    assert.equal(subsec.valid, true);
    assert.equal(subsec.isRegression, false);
    assert.equal(subsec.status, "ADVANCED");
    assert.equal(subsec.sameSecondSubsecondAdvance, true);
    assert.equal(subsec.deltaMs, 560n);

    const regressed = compareLedgerProgress(
      { sequence: 101, closeTime: 1_796_983_205_680n },
      { sequence: 100, closeTime: 1_796_983_205_900n }
    );
    assert.equal(regressed.isRegression, true);
    assert.equal(regressed.status, "SEQUENCE_REGRESSION");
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
