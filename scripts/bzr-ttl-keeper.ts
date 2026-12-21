import * as dns from "node:dns";
try { dns.setDefaultResultOrder("ipv4first"); } catch {}
﻿import dotenv from "dotenv";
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
import { resolveBaseContractAddress } from "../lib/protocol30";

export const DEFAULT_EXPECTED_LEDGER_CADENCE_MS = 5_000;
export const DEFAULT_SAFETY_THRESHOLD_SECS = 50_000; // ~13.89h -> 10,000 ledgers @ 5s/ledger
export const DEFAULT_EXTEND_SECS = 500_000; // ~5.79d -> 100,000 ledgers @ 5s/ledger
export const MAX_CALIBRATED_EXTEND_LEDGERS = 3_110_400; // ~180d @ 5s/ledger cap for auto-scaled extend

export interface TtlKeeperConfig {
  rpcUrl: string;
  networkPassphrase: string;
  contractIds: string[];
  wasmHashFallback?: string;
  /** C88-4: Expected ledger close cadence in ms (supports sub-second CAP-0088 cadences, e.g. 500ms). */
  expectedLedgerCadenceMs: number;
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
  kind: "CONTRACT_INSTANCE" | "EXTERNAL_REF" | "CONTRACT_CODE";
  status: "HEALTHY" | "NEEDS_EXTEND" | "ARCHIVED";
  liveUntilLedgerSeq: number | null;
  remainingLedgers: number;
  ledgerKey: xdr.LedgerKey;
  wasmHashHex?: string;
  executableKind?: "wasm" | "stellar_asset" | "external_ref" | "unknown";
  externalRefOwner?: string;
  externalRefTag?: string;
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

function parseOptionalPositiveInt(raw: string | undefined): number | null {
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? Math.trunc(num) : null;
}

/**
 * C88-4: Converts a target safety/extension duration (seconds) into ledgers under the configured
 * CAP-0088 ledger cadence (milliseconds/ledger), preserving exact legacy defaults at 5,000 ms/ledger.
 */
export function calibrateLedgersForCadence(
  targetSeconds: number,
  cadenceMs: number = DEFAULT_EXPECTED_LEDGER_CADENCE_MS,
  maxLedgers: number = MAX_CALIBRATED_EXTEND_LEDGERS
): number {
  const safeCadenceMs = Math.max(50, Math.trunc(cadenceMs));
  const safeTargetSecs = Math.max(1, targetSeconds);
  const rawLedgers = Math.ceil((safeTargetSecs * 1000) / safeCadenceMs);
  return Math.max(1, Math.min(maxLedgers, rawLedgers));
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
    .map((c) => resolveBaseContractAddress(c.trim()))
    .filter((c): c is string => Boolean(c));
  for (const c of extraContracts) {
    if (!contractIds.includes(c)) contractIds.push(c);
  }

  const wasmHashRaw = String(env.BAZAAR_VAULT_WASM_HASH || "")
    .replace(/["'\r\n]/g, "")
    .trim();

  const expectedLedgerCadenceMs = Math.max(
    50,
    parsePositiveInt(
      env.TTL_EXPECTED_LEDGER_CADENCE_MS,
      DEFAULT_EXPECTED_LEDGER_CADENCE_MS
    )
  );

  // Explicit ledger overrides retain 100% precedence for existing CLI/PM2 setups.
  // Otherwise, calibrate from seconds (TTL_SAFETY_THRESHOLD_SECS / TTL_EXTEND_SECS) using CAP-0088 cadence.
  const explicitSafetyLedgers = parseOptionalPositiveInt(env.TTL_SAFETY_THRESHOLD_LEDGERS);
  const safetyThresholdSecs = parsePositiveInt(
    env.TTL_SAFETY_THRESHOLD_SECS,
    DEFAULT_SAFETY_THRESHOLD_SECS
  );
  const safetyThresholdLedgers =
    explicitSafetyLedgers ??
    calibrateLedgersForCadence(safetyThresholdSecs, expectedLedgerCadenceMs);

  const explicitExtendLedgers = parseOptionalPositiveInt(env.TTL_EXTEND_LEDGERS);
  const extendSecs = parsePositiveInt(env.TTL_EXTEND_SECS, DEFAULT_EXTEND_SECS);
  const extendLedgers =
    explicitExtendLedgers ??
    calibrateLedgersForCadence(extendSecs, expectedLedgerCadenceMs);

  return {
    rpcUrl: resolveSorobanRpcUrl(env),
    networkPassphrase: resolveNetworkPassphrase(env),
    contractIds,
    wasmHashFallback: /^[0-9a-fA-F]{64}$/.test(wasmHashRaw) ? wasmHashRaw : undefined,
    expectedLedgerCadenceMs,
    safetyThresholdLedgers,
    extendLedgers,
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
  const baseContractId = resolveBaseContractAddress(contractId);
  if (!baseContractId) {
    throw new Error(
      `[TTL-KEEPER] Invalid contract ID: ${contractId} (expected C... or CAP-84 W... StrKey)`
    );
  }
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: Address.fromString(baseContractId).toScAddress(),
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

export type ParsedContractExecutable =
  | { kind: "wasm"; wasmHash: Buffer }
  | { kind: "stellar_asset" }
  | {
      kind: "external_ref";
      ownerScAddress: xdr.ScAddress;
      ownerContractId: string;
      tag: Buffer;
    }
  | { kind: "unknown" };

function resolvePersistentDurability(): xdr.ContractDataDurability {
  const ns: any = xdr.ContractDataDurability;
  if (typeof ns?.persistent === "function") return ns.persistent();
  if (ns?.persistent !== undefined) return ns.persistent;
  if (typeof ns === "function") return ns(1);
  throw new Error("[TTL-KEEPER] Unable to construct persistent ContractDataDurability.");
}

function decodeLedgerEntryData(entryVal: unknown): xdr.LedgerEntryData | null {
  if (!entryVal) return null;
  try {
    return typeof entryVal === "string" || Buffer.isBuffer(entryVal)
      ? xdr.LedgerEntryData.fromXDR(entryVal as any, "base64")
      : (entryVal as xdr.LedgerEntryData);
  } catch {
    return null;
  }
}

export function buildExternalRefKey(
  ownerScAddress: xdr.ScAddress,
  tag: Buffer | Uint8Array | string
): xdr.LedgerKey {
  const tagBuf =
    typeof tag === "string" ? Buffer.from(tag, "utf8") : Buffer.from(tag);
  const scValNs: any = xdr.ScVal;
  if (typeof scValNs?.scvExecutableTag !== "function") {
    throw new Error(
      "[TTL-KEEPER] Installed @stellar/stellar-sdk does not expose xdr.ScVal.scvExecutableTag."
    );
  }
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: ownerScAddress,
      key: scValNs.scvExecutableTag(tagBuf),
      durability: resolvePersistentDurability(),
    })
  );
}

function unwrapXdrBytes(raw: unknown): Buffer | null {
  let cur: any = raw;
  for (let depth = 0; depth < 4 && cur !== null && cur !== undefined; depth++) {
    if (Buffer.isBuffer(cur)) return cur;
    if (cur instanceof Uint8Array) return Buffer.from(cur);
    if (typeof cur === "string") return Buffer.from(cur, "utf8");
    if (Array.isArray(cur)) return Buffer.from(cur);
    if (typeof cur === "object") {
      if (cur.value !== undefined) {
        cur = typeof cur.value === "function" ? cur.value() : cur.value;
        continue;
      }
      if (typeof cur.toXDR === "function") {
        return Buffer.from(cur.toXDR("raw"));
      }
    }
    break;
  }
  return null;
}
function readXdrField(obj: any, field: string): any {
  if (!obj || typeof obj !== "object") return undefined;
  const prop = obj[field];
  return typeof prop === "function" ? prop.call(obj) : prop;
}

function readXdrVariant(obj: any): string | undefined {
  if (!obj || typeof obj !== "object") return undefined;
  if (typeof obj.switch === "function") {
    const sw = obj.switch();
    if (typeof sw === "string") return sw;
    if (sw && typeof sw.name === "string") return sw.name;
  }
  const t = obj.type;
  if (typeof t === "string") return t;
  if (t && typeof t.name === "string") return t.name;
  return typeof obj.constructor?.name === "string" ? obj.constructor.name : undefined;
}

export function extractExecutableFromInstanceEntry(
  entryVal: unknown
): ParsedContractExecutable {
  const ledgerEntryData = decodeLedgerEntryData(entryVal);
  if (!ledgerEntryData) return { kind: "unknown" };

  try {
    const contractData = readXdrField(ledgerEntryData, "contractData");
    if (!contractData) return { kind: "unknown" };

    const scVal = readXdrField(contractData, "val");
    const instance = readXdrField(scVal, "instance");
    const executable = readXdrField(instance, "executable");
    if (!executable) return { kind: "unknown" };

    const variant = readXdrVariant(executable);
    const wasmHash = readXdrField(executable, "wasmHash");
    if (
      variant === "contractExecutableWasm" ||
      variant === "ContractExecutableWasm" ||
      wasmHash !== undefined
    ) {
      const buf = unwrapXdrBytes(wasmHash);
      return buf && buf.length === 32 ? { kind: "wasm", wasmHash: buf } : { kind: "unknown" };
    }

    if (
      variant === "contractExecutableStellarAsset" ||
      variant === "ContractExecutableStellarAsset"
    ) {
      return { kind: "stellar_asset" };
    }

    const ref = readXdrField(executable, "externalRef");
    if (
      variant === "contractExecutableExternalRef" ||
      variant === "ContractExecutableExternalRefArm" ||
      ref !== undefined
    ) {
      const ownerScAddress: xdr.ScAddress | undefined = readXdrField(ref, "executableOwner");
      const rawTag = readXdrField(ref, "tag");
      if (!ownerScAddress || rawTag === undefined || rawTag === null) {
        return { kind: "unknown" };
      }

      let ownerContractId = "UNKNOWN_OWNER";
      try {
        ownerContractId = Address.fromScAddress(ownerScAddress).toString();
      } catch {}

      const tag = unwrapXdrBytes(rawTag);
      if (!tag) return { kind: "unknown" };

      return {
        kind: "external_ref",
        ownerScAddress,
        ownerContractId,
        tag,
      };
    }

    return { kind: "unknown" };
  } catch {
    return { kind: "unknown" };
  }
}

export function extractWasmHashFromExternalRefEntry(entryVal: unknown): Buffer | null {
  const ledgerEntryData = decodeLedgerEntryData(entryVal);
  if (!ledgerEntryData) return null;

  try {
    const contractData = readXdrField(ledgerEntryData, "contractData");
    if (!contractData) return null;

    const val = readXdrField(contractData, "val");
    const variant = readXdrVariant(val);
    const rawBytes = readXdrField(val, "bytes");
    if (variant !== "scvBytes" && variant !== "ScValBytes" && rawBytes === undefined) {
      return null;
    }
    const buf = unwrapXdrBytes(rawBytes);
    return buf && buf.length === 32 ? buf : null;
  } catch {
    return null;
  }
}

export function extractWasmHashFromInstanceEntry(entryVal: unknown): Buffer | null {
  const parsed = extractExecutableFromInstanceEntry(entryVal);
  return parsed.kind === "wasm" ? parsed.wasmHash : null;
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
    `📊 [KEEPER] Current Ledger: ${currentLedger} | Cadence: ${config.expectedLedgerCadenceMs}ms/ledger | Threshold: <= ${config.safetyThresholdLedgers} | Relative Extend: +${config.extendLedgers} | Mode: ${config.dryRun ? "DRY-RUN (READ-ONLY)" : "LIVE"}`
  );

  const reports: MonitoredEntryReport[] = [];

  const seenLedgerKeys = new Set<string>();

  for (const contractId of config.contractIds) {
    const instanceKey = buildInstanceKey(contractId);
    const instanceRes = await rpcRetry(() => server.getLedgerEntries(instanceKey));
    const instanceEntry = instanceRes.entries?.[0];

    const instCheck = classifyEntryTtl(
      instanceEntry?.liveUntilLedgerSeq,
      currentLedger,
      config.safetyThresholdLedgers
    );

    const parsedExec = extractExecutableFromInstanceEntry(instanceEntry?.val);
    let wasmHashBuf: Buffer | null = null;
    let externalRefOwner: string | undefined;
    let externalRefTag: string | undefined;

    if (parsedExec.kind === "wasm") {
      wasmHashBuf = parsedExec.wasmHash;
      const liveHex = wasmHashBuf.toString("hex");
      if (
        config.wasmHashFallback &&
        contractId === config.contractIds[0] &&
        liveHex.toLowerCase() !== config.wasmHashFallback.toLowerCase()
      ) {
        console.warn(
          `[KEEPER] WARN: Live Wasm hash for ${contractId.slice(0, 8)}... (${liveHex.slice(0, 12)}...) differs from BAZAAR_VAULT_WASM_HASH fallback (${config.wasmHashFallback.slice(0, 12)}...). Using live on-chain hash.`
        );
      }
    } else if (parsedExec.kind === "external_ref") {
      externalRefOwner = parsedExec.ownerContractId;
      externalRefTag = parsedExec.tag.toString("utf8");

      const externalRefKey = buildExternalRefKey(
        parsedExec.ownerScAddress,
        parsedExec.tag
      );
      const externalRefKeyXdr = externalRefKey.toXDR("base64");
      const refRes = await rpcRetry(() => server.getLedgerEntries(externalRefKey));
      const refEntry = refRes.entries?.[0];
      const refCheck = classifyEntryTtl(
        refEntry?.liveUntilLedgerSeq,
        currentLedger,
        config.safetyThresholdLedgers
      );

      wasmHashBuf = extractWasmHashFromExternalRefEntry(refEntry?.val);
      if (!wasmHashBuf) {
        console.warn(
          `[KEEPER] WARN: CAP-85 ExternalRef (${externalRefOwner.slice(0, 8)}... tag="${externalRefTag}") for ${contractId.slice(0, 8)}... is archived or missing a 32-byte Wasm hash.`
        );
      }

      if (!seenLedgerKeys.has(externalRefKeyXdr)) {
        seenLedgerKeys.add(externalRefKeyXdr);
        reports.push({
          contractId: externalRefOwner,
          kind: "EXTERNAL_REF",
          status: refCheck.status,
          liveUntilLedgerSeq: refEntry?.liveUntilLedgerSeq ?? null,
          remainingLedgers: refCheck.remainingLedgers,
          ledgerKey: externalRefKey,
          wasmHashHex: wasmHashBuf ? wasmHashBuf.toString("hex") : undefined,
          executableKind: "external_ref",
          externalRefOwner,
          externalRefTag,
        });
      }
    } else if (parsedExec.kind === "stellar_asset") {
      wasmHashBuf = null;
    } else if (
      (!instanceEntry || instCheck.status === "ARCHIVED") &&
      config.wasmHashFallback &&
      contractId === config.contractIds[0]
    ) {
      wasmHashBuf = Buffer.from(config.wasmHashFallback, "hex");
    }

    const instanceKeyXdr = instanceKey.toXDR("base64");
    if (!seenLedgerKeys.has(instanceKeyXdr)) {
      seenLedgerKeys.add(instanceKeyXdr);
      reports.push({
        contractId,
        kind: "CONTRACT_INSTANCE",
        status: instCheck.status,
        liveUntilLedgerSeq: instanceEntry?.liveUntilLedgerSeq ?? null,
        remainingLedgers: instCheck.remainingLedgers,
        ledgerKey: instanceKey,
        wasmHashHex: wasmHashBuf ? wasmHashBuf.toString("hex") : undefined,
        executableKind: parsedExec.kind,
        externalRefOwner,
        externalRefTag,
      });
    }

    if (wasmHashBuf) {
      const codeKey = buildContractCodeKey(wasmHashBuf);
      const codeKeyXdr = codeKey.toXDR("base64");
      if (!seenLedgerKeys.has(codeKeyXdr)) {
        seenLedgerKeys.add(codeKeyXdr);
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
          executableKind: parsedExec.kind,
          externalRefOwner,
          externalRefTag,
        });
      }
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
  if (config.once) {
    await runTtlKeeperCycle(config, process.env);
    return;
  }

  try {
    await runTtlKeeperCycle(config, process.env);
  } catch (err: any) {
    console.error("❌ [KEEPER-FAULT]:", err?.message || err);
  }

  setInterval(() => {
    runTtlKeeperCycle(config, process.env).catch((err) => {
      console.error("❌ [KEEPER-FAULT]:", err?.message || err);
    });
  }, config.pollIntervalMs);
}

function isDirectExecution(): boolean {
  try {
    const currentFile = path.resolve(fileURLToPath(import.meta.url)).toLowerCase();
    const candidates = [process.argv[1], process.env.pm_exec_path].filter(
      (p): p is string => Boolean(p && p.trim())
    );
    return candidates.some((p) => path.resolve(p).toLowerCase() === currentFile);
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
