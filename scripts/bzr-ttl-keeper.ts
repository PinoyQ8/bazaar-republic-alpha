import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });

import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  Address,
  Keypair,
  Operation,
  rpc as StellarRpc,
  SorobanDataBuilder,
  StrKey,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import {
  resolveSorobanRpcUrl,
  resolveNetworkPassphrase,
  resolveVaultContractId,
  resolveTokenContractId,
  resolveServerSignerSecret,
} from "../lib/soroban-config";

export interface TtlKeeperConfig {
  rpcUrl: string;
  networkPassphrase: string;
  contractIds: string[];
  wasmHashFallback?: string;
  safetyThresholdLedgers: number;
  extendLedgers: number;
  baseFee: string;
  pollIntervalMs: number;
  maxConfirmAttempts: number;
  dryRun: boolean;
  once: boolean;
}

export interface MonitoredEntryReport {
  contractId: string;
  kind: "CONTRACT_INSTANCE" | "CONTRACT_CODE";
  status: "HEALTHY" | "NEEDS_EXTEND" | "ARCHIVED";
  liveUntilLedgerSeq: number | null;
  remainingLedgers: number;
  ledgerKey: xdr.LedgerKey;
  wasmHashHex?: string;
}

export interface TtlCycleSummary {
  currentLedger: number;
  dryRun: boolean;
  reports: MonitoredEntryReport[];
  archivedCount: number;
  extendCount: number;
  restoreTxHash?: string;
  extendTxHash?: string;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? Math.trunc(num) : fallback;
}

export function parseTtlConfig(
  env: Record<string, string | undefined> = process.env,
  argv: string[] = process.argv.slice(2)
): TtlKeeperConfig {
  const argSet = new Set(argv);
  const dryRun =
    argSet.has("--dry-run") ||
    String(env.TTL_DRY_RUN || "").trim().toLowerCase() === "true";
  const once =
    argSet.has("--once") ||
    String(env.TTL_RUN_ONCE || "").trim().toLowerCase() === "true";

  const primaryVault = resolveVaultContractId(env);
  const contractIds: string[] = [primaryVault];

  if (String(env.TTL_INCLUDE_TOKEN_CONTRACT || "").trim().toLowerCase() === "true") {
    const tokenId = resolveTokenContractId(env);
    if (tokenId && !contractIds.includes(tokenId)) {
      contractIds.push(tokenId);
    }
  }

  const extraContracts = String(env.TTL_MONITORED_CONTRACTS || "")
    .split(",")
    .map((c) => c.trim())
    .filter((c) => c && StrKey.isValidContract(c));
  for (const c of extraContracts) {
    if (!contractIds.includes(c)) contractIds.push(c);
  }

  const wasmHashRaw = String(env.BAZAAR_VAULT_WASM_HASH || "")
    .replace(/["'\r\n]/g, "")
    .trim();

  return {
    rpcUrl: resolveSorobanRpcUrl(env),
    networkPassphrase: resolveNetworkPassphrase(env),
    contractIds,
    wasmHashFallback: /^[0-9a-fA-F]{64}$/.test(wasmHashRaw) ? wasmHashRaw : undefined,
    safetyThresholdLedgers: parsePositiveInt(env.TTL_SAFETY_THRESHOLD_LEDGERS, 10_000),
    extendLedgers: parsePositiveInt(env.TTL_EXTEND_LEDGERS, 100_000),
    baseFee: String(parsePositiveInt(env.TTL_BASE_FEE, 1_000_000)),
    pollIntervalMs: parsePositiveInt(env.TTL_POLL_INTERVAL_MS, 30 * 60 * 1000),
    maxConfirmAttempts: parsePositiveInt(env.TTL_MAX_CONFIRM_ATTEMPTS, 20),
    dryRun,
    once,
  };
}

export function getPersistentDurability(): xdr.ContractDataDurability {
  const Ctor: any = xdr.ContractDataDurability;
  if (typeof Ctor?.persistent === "function") {
    try {
      return Ctor.persistent();
    } catch {
      // Fallback below
    }
  }
  if (Ctor?.persistent instanceof Ctor) {
    return Ctor.persistent;
  }
  if (typeof Ctor?.persistent === "number") {
    return new Ctor(Ctor.persistent);
  }
  return new Ctor(1);
}

export function buildInstanceKey(contractId: string): xdr.LedgerKey {
  if (!StrKey.isValidContract(contractId)) {
    throw new Error(`[TTL-KEEPER] Invalid contract ID: ${contractId}`);
  }
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: Address.fromString(contractId).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: getPersistentDurability(),
    })
  );
}

export function buildContractCodeKey(wasmHash: Buffer | Uint8Array | string): xdr.LedgerKey {
  const hashBuf =
    typeof wasmHash === "string"
      ? Buffer.from(wasmHash.trim(), "hex")
      : Buffer.from(wasmHash);
  if (hashBuf.length !== 32) {
    throw new Error(`[TTL-KEEPER] Expected 32-byte WASM hash, got ${hashBuf.length} bytes.`);
  }
  return xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: hashBuf }));
}

export function extractWasmHashFromInstanceEntry(entryVal: unknown): Buffer | null {
  if (!entryVal) return null;
  try {
    const ledgerEntryData: unknown =
      typeof entryVal === "string" || Buffer.isBuffer(entryVal)
        ? xdr.LedgerEntryData.fromXDR(entryVal as any, "base64")
        : entryVal;

    const contractDataFn = (ledgerEntryData as any)?.contractData;
    if (typeof contractDataFn !== "function") return null;

    const instance = contractDataFn.call(ledgerEntryData)?.val?.()?.instance?.();
    const executable = instance?.executable?.();
    if (executable?.switch?.()?.name !== "contractExecutableWasm") return null;

    const wasmHash = executable.wasmHash?.();
    if (!wasmHash) return null;
    const buf = Buffer.from(wasmHash);
    return buf.length === 32 ? buf : null;
  } catch {
    return null;
  }
}

export function classifyEntryTtl(
  liveUntilLedgerSeq: number | undefined | null,
  currentLedger: number,
  safetyThresholdLedgers: number
): { status: "HEALTHY" | "NEEDS_EXTEND" | "ARCHIVED"; remainingLedgers: number } {
  if (
    liveUntilLedgerSeq === undefined ||
    liveUntilLedgerSeq === null ||
    liveUntilLedgerSeq <= currentLedger
  ) {
    return { status: "ARCHIVED", remainingLedgers: 0 };
  }
  const remainingLedgers = liveUntilLedgerSeq - currentLedger;
  if (remainingLedgers <= safetyThresholdLedgers) {
    return { status: "NEEDS_EXTEND", remainingLedgers };
  }
  return { status: "HEALTHY", remainingLedgers };
}

/**
 * Builds an ExtendFootprintTTL transaction using a RELATIVE `extendTo` delta
 * (Soroban XDR semantics: new_live_until = current_ledger + extendLedgers)
 * and a readOnly footprint containing the entries to extend.
 */
export function buildExtendTtlTransaction(params: {
  sourceAccount: any;
  footprintKeys: xdr.LedgerKey[];
  extendLedgers: number;
  fee: string;
  networkPassphrase: string;
}) {
  if (!Number.isInteger(params.extendLedgers) || params.extendLedgers <= 0) {
    throw new Error(`[TTL-KEEPER] extendLedgers must be a positive integer, got ${params.extendLedgers}`);
  }
  if (params.footprintKeys.length === 0) {
    throw new Error("[TTL-KEEPER] At least one readOnly footprint key is required for ExtendFootprintTTLOp.");
  }

  const sorobanData = new SorobanDataBuilder()
    .setReadOnly(params.footprintKeys)
    .build();

  return new TransactionBuilder(params.sourceAccount, {
    fee: params.fee,
    networkPassphrase: params.networkPassphrase,
  })
    .setSorobanData(sorobanData)
    .addOperation(
      Operation.extendFootprintTtl({
        extendTo: params.extendLedgers,
      })
    )
    .setTimeout(30)
    .build();
}

/**
 * Builds a RestoreFootprint transaction with archived keys placed in `readWrite`
 * footprint (required by Soroban CAP-46 / RestoreFootprintOp).
 */
export function buildRestoreFootprintTransaction(params: {
  sourceAccount: any;
  archivedKeys: xdr.LedgerKey[];
  fee: string;
  networkPassphrase: string;
}) {
  if (params.archivedKeys.length === 0) {
    throw new Error("[TTL-KEEPER] At least one readWrite footprint key is required for RestoreFootprintOp.");
  }

  const sorobanData = new SorobanDataBuilder()
    .setReadWrite(params.archivedKeys)
    .build();

  return new TransactionBuilder(params.sourceAccount, {
    fee: params.fee,
    networkPassphrase: params.networkPassphrase,
  })
    .setSorobanData(sorobanData)
    .addOperation(Operation.restoreFootprint({}))
    .setTimeout(30)
    .build();
}

async function rpcRetry<T>(fn: () => Promise<T>, retries = 3, delayMs = 2000): Promise<T> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      if (attempt === retries) throw err;
      console.warn(
        `⚠️ [TTL-KEEPER] RPC transient error (${err?.message || err}); retry ${attempt + 1}/${retries}...`
      );
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw new Error("RPC request timed out after retries.");
}

async function submitAndConfirm(
  server: StellarRpc.Server,
  rawTx: any,
  signer: Keypair,
  networkPassphrase: string,
  maxConfirmAttempts: number
): Promise<string> {
  const preparedTx = await rpcRetry(() => server.prepareTransaction(rawTx));
  const txToSign = TransactionBuilder.fromXDR(preparedTx.toXDR(), networkPassphrase);
  txToSign.sign(signer);

  const sendRes = await rpcRetry(() => server.sendTransaction(txToSign));
  if (sendRes.status === "ERROR") {
    throw new Error(`Consensus rejection: ${JSON.stringify(sendRes.errorResult)}`);
  }

  let attempts = 0;
  let txStatus = await rpcRetry(() => server.getTransaction(sendRes.hash));
  while (
    txStatus.status === StellarRpc.Api.GetTransactionStatus.NOT_FOUND &&
    attempts < maxConfirmAttempts
  ) {
    attempts++;
    await new Promise((r) => setTimeout(r, 2000));
    txStatus = await rpcRetry(() => server.getTransaction(sendRes.hash));
  }

  if (txStatus.status === StellarRpc.Api.GetTransactionStatus.NOT_FOUND) {
    throw new Error(
      `Transaction ${sendRes.hash} confirmation timed out after ${maxConfirmAttempts} polls.`
    );
  }
  if (txStatus.status !== StellarRpc.Api.GetTransactionStatus.SUCCESS) {
    throw new Error(`Ledger inclusion failed (${txStatus.status}): ${JSON.stringify(txStatus)}`);
  }

  return sendRes.hash;
}

export async function runTtlKeeperCycle(
  config: TtlKeeperConfig,
  env: Record<string, string | undefined> = process.env
): Promise<TtlCycleSummary> {
  const server = new StellarRpc.Server(config.rpcUrl, {
    allowHttp: config.rpcUrl.startsWith("http://"),
  });

  const latestLedger = await rpcRetry(() => server.getLatestLedger());
  const currentLedger = latestLedger.sequence;

  console.log(
    `\n🛡️ [BZR TTL KEEPER] Polling ${config.contractIds.length} contract(s) on ${config.networkPassphrase} (${config.rpcUrl})`
  );
  console.log(
    `📊 [KEEPER] Current Ledger: ${currentLedger} | Threshold: <= ${config.safetyThresholdLedgers} | Relative Extend: +${config.extendLedgers} | Mode: ${config.dryRun ? "DRY-RUN (READ-ONLY)" : "LIVE"}`
  );

  const reports: MonitoredEntryReport[] = [];

  for (const contractId of config.contractIds) {
    const instanceKey = buildInstanceKey(contractId);
    const instanceRes = await rpcRetry(() => server.getLedgerEntries(instanceKey));
    const instanceEntry = instanceRes.entries?.[0];

    const instCheck = classifyEntryTtl(
      instanceEntry?.liveUntilLedgerSeq,
      currentLedger,
      config.safetyThresholdLedgers
    );
    const wasmHashBuf =
      extractWasmHashFromInstanceEntry(instanceEntry?.val) ??
      (config.wasmHashFallback && contractId === config.contractIds[0]
        ? Buffer.from(config.wasmHashFallback, "hex")
        : null);

    reports.push({
      contractId,
      kind: "CONTRACT_INSTANCE",
      status: instCheck.status,
      liveUntilLedgerSeq: instanceEntry?.liveUntilLedgerSeq ?? null,
      remainingLedgers: instCheck.remainingLedgers,
      ledgerKey: instanceKey,
      wasmHashHex: wasmHashBuf ? wasmHashBuf.toString("hex") : undefined,
    });

    if (wasmHashBuf) {
      const codeKey = buildContractCodeKey(wasmHashBuf);
      const codeRes = await rpcRetry(() => server.getLedgerEntries(codeKey));
      const codeEntry = codeRes.entries?.[0];
      const codeCheck = classifyEntryTtl(
        codeEntry?.liveUntilLedgerSeq,
        currentLedger,
        config.safetyThresholdLedgers
      );
      reports.push({
        contractId,
        kind: "CONTRACT_CODE",
        status: codeCheck.status,
        liveUntilLedgerSeq: codeEntry?.liveUntilLedgerSeq ?? null,
        remainingLedgers: codeCheck.remainingLedgers,
        ledgerKey: codeKey,
        wasmHashHex: wasmHashBuf.toString("hex"),
      });
    }
  }

  for (const r of reports) {
    console.log(
      `🔍 [KEEPER] ${r.kind.padEnd(17)} ${r.contractId.slice(0, 8)}... -> ${r.status} (liveUntil=${r.liveUntilLedgerSeq ?? "ARCHIVED"}, remaining=${r.remainingLedgers} ledgers)`
    );
  }

  const archivedKeys = reports
    .filter((r) => r.status === "ARCHIVED")
    .map((r) => r.ledgerKey);
  const extendKeys = reports
    .filter((r) => r.status === "NEEDS_EXTEND")
    .map((r) => r.ledgerKey);

  const summary: TtlCycleSummary = {
    currentLedger,
    dryRun: config.dryRun,
    reports,
    archivedCount: archivedKeys.length,
    extendCount: extendKeys.length,
  };

  if (archivedKeys.length === 0 && extendKeys.length === 0) {
    console.log("✨ [KEEPER] All monitored contract instance & WASM entries are within safe TTL limits (0 transactions submitted).");
    return summary;
  }

  if (config.dryRun) {
    if (archivedKeys.length > 0) {
      console.log(
        `🧪 [DRY-RUN] Would submit RestoreFootprintOp for ${archivedKeys.length} archived key(s) via SorobanDataBuilder.setReadWrite().`
      );
    }
    if (extendKeys.length > 0 || archivedKeys.length > 0) {
      console.log(
        `🧪 [DRY-RUN] Would submit ExtendFootprintTTLOp (relative extendTo=${config.extendLedgers}) for ${extendKeys.length + archivedKeys.length} key(s) via SorobanDataBuilder.setReadOnly() with baseFee=${config.baseFee}.`
      );
    }
    return summary;
  }

  const secret = resolveServerSignerSecret(env);
  if (!secret || !StrKey.isValidEd25519SecretSeed(secret)) {
    throw new Error(
      "Missing or invalid keeper secret key. Set KEEPER_SIGNER_SECRET / STELLAR_VAULT_SEED / STELLAR_DEPLOYER_SECRET."
    );
  }
  const keeperKey = Keypair.fromSecret(secret);
  console.log(`🔑 [KEEPER] Signer Account: ${keeperKey.publicKey()}`);

  if (archivedKeys.length > 0) {
    console.log(`♻️ [KEEPER] Restoring ${archivedKeys.length} archived footprint key(s)...`);
    const account = await rpcRetry(() => server.getAccount(keeperKey.publicKey()));
    const restoreTx = buildRestoreFootprintTransaction({
      sourceAccount: account,
      archivedKeys,
      fee: config.baseFee,
      networkPassphrase: config.networkPassphrase,
    });
    summary.restoreTxHash = await submitAndConfirm(
      server,
      restoreTx,
      keeperKey,
      config.networkPassphrase,
      config.maxConfirmAttempts
    );
    console.log(`✅ [KEEPER] RestoreFootprintOp confirmed: ${summary.restoreTxHash}`);
  }

  const keysToExtend = [...extendKeys, ...archivedKeys];
  if (keysToExtend.length > 0) {
    console.log(
      `⚡ [KEEPER] Extending ${keysToExtend.length} footprint key(s) by relative +${config.extendLedgers} ledgers...`
    );
    const account = await rpcRetry(() => server.getAccount(keeperKey.publicKey()));
    const extendTx = buildExtendTtlTransaction({
      sourceAccount: account,
      footprintKeys: keysToExtend,
      extendLedgers: config.extendLedgers,
      fee: config.baseFee,
      networkPassphrase: config.networkPassphrase,
    });
    summary.extendTxHash = await submitAndConfirm(
      server,
      extendTx,
      keeperKey,
      config.networkPassphrase,
      config.maxConfirmAttempts
    );
    console.log(`✅ [KEEPER] ExtendFootprintTTLOp confirmed: ${summary.extendTxHash}`);
  }

  return summary;
}

export async function runTtlKeeperMain(argv: string[] = process.argv.slice(2)): Promise<void> {
  const config = parseTtlConfig(process.env, argv);
  await runTtlKeeperCycle(config, process.env);

  if (config.once) {
    return;
  }

  setInterval(() => {
    runTtlKeeperCycle(config, process.env).catch((err) => {
      console.error("❌ [KEEPER-FAULT]:", err?.message || err);
    });
  }, config.pollIntervalMs);
}

function isDirectExecution(): boolean {
  if (!process.argv[1]) return false;
  try {
    const currentFile = path.resolve(fileURLToPath(import.meta.url));
    const entryFile = path.resolve(process.argv[1]);
    return currentFile.toLowerCase() === entryFile.toLowerCase();
  } catch {
    return false;
  }
}

if (isDirectExecution()) {
  runTtlKeeperMain().catch((err) => {
    console.error("❌ [KEEPER-FATAL]:", err?.message || err);
    process.exit(1);
  });
}
