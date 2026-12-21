import {
  Account,
  Contract,
  Keypair,
  StrKey,
  TransactionBuilder,
  Transaction,
  FeeBumpTransaction,
  nativeToScVal,
  scValToNative,
  xdr,
  rpc as StellarRpc,
  Horizon,
  Address,
} from "@stellar/stellar-sdk";
import { VaultEscrowRecord, LockFundsParams, EscrowStatus } from "@/types/bazaar-vault";
import {
  signEscrowAuthWithMlDsa65,
  type PqEscrowPayloadVersion,
} from "@/lib/pqEscrowAuth";
import {
  isProtocol30HostCapable,
  isTimelockActive,
  isValidSorobanAddress,
  parseSorobanAddress,
  PROTOCOL_30_VERSION,
  resolveBaseAccountAddress,
  resolveBaseContractAddress,
  resolveUnmuxedSorobanAddress,
} from "@/lib/protocol30";
import {
  resolveVaultContractId,
  resolveTokenContractId,
  resolveSorobanRpcUrl,
  resolvePiHorizonUrl,
  resolveNetworkPassphrase,
  resolvePqAdminSeedHex,
  resolvePinnedPqPublicKeyHex,
  isPqEscrowAuthV2Enabled,
  normalizeEscrowSymbol,
} from "@/lib/soroban-config";

export type PqDisputeGuardErrorCode =
  | "CAP0087_PROTOCOL_UNSUPPORTED"
  | "PQ_SEED_MISSING"
  | "PQ_PUBKEY_PIN_MISSING"
  | "PQ_PUBKEY_MISMATCH"
  | "PQ_NONCE_REQUIRED"
  | "PQ_NONCE_NOT_MONOTONIC";

/**
 * C87-4: Monotonic nonce store abstraction so production relayers can plug in a
 * DB/Redis-persisted high-water mark while default instances still enforce strict
 * monotonic progression per `(contractId, escrowId)` in memory.
 */
export interface PqMonotonicNonceStore {
  getLastNonce(scopeKey: string): Promise<bigint> | bigint;
  commitNonce(scopeKey: string, nonce: bigint): Promise<void> | void;
}

export class InMemoryPqNonceStore implements PqMonotonicNonceStore {
  private readonly highWater = new Map<string, bigint>();

  getLastNonce(scopeKey: string): bigint {
    return this.highWater.get(scopeKey) ?? 0n;
  }

  commitNonce(scopeKey: string, nonce: bigint): void {
    const current = this.highWater.get(scopeKey) ?? 0n;
    if (nonce > current) {
      this.highWater.set(scopeKey, nonce);
    }
  }
}

export class PqDisputeGuardError extends Error {
  readonly code: PqDisputeGuardErrorCode;
  readonly hostProtocolVersion: number | null;
  readonly requiredProtocolVersion: number;

  constructor(
    code: PqDisputeGuardErrorCode,
    message: string,
    hostProtocolVersion: number | null = null
  ) {
    super(message);
    this.name = "PqDisputeGuardError";
    this.code = code;
    this.hostProtocolVersion = hostProtocolVersion;
    this.requiredProtocolVersion = PROTOCOL_30_VERSION;
  }
}

export type VaultTxResponse = StellarRpc.Api.GetTransactionResponse & {
  hash: string;
  settlementAuthMode?: "ON_CHAIN_PQ_ML_DSA_65" | "CLASSIC_ED25519_FALLBACK";
  hostProtocolVersion?: number | null;
};

export const BAZAAR_VAULT_CONTRACT_ID = resolveVaultContractId();

export const SAC_TOKEN_CONTRACT = resolveTokenContractId();

export const SOROBAN_RPC_URL = resolveSorobanRpcUrl();

export const PI_HORIZON_URL = resolvePiHorizonUrl();

export const NETWORK_PASSPHRASE = resolveNetworkPassphrase();

export const PI_BASE_FEE = "1000000"; // 0.1 Test-Pi inclusion buffer

const MAX_U64 = (1n << 64n) - 1n;

const SIMULATION_FALLBACK_ACCOUNT =
  "GAU5Y5UWUQ5ETIEI5HWVJR7VDMXUETTSKQ4UKOIIGIW6GVIMCR354UJ3";

const MISSING_VAULT_ERROR_RE =
  /not found|missing|uninitialized|does not exist|Error\(Storage,\s*MissingValue\)|Error\(Contract,\s*#1\)/i;

export class BazaarVaultService {
  private rpcServer: StellarRpc.Server;
  private horizonServer: Horizon.Server;
  private contract: Contract;
  private networkPassphrase: string;
  private pqNonceStore: PqMonotonicNonceStore;

  constructor(
    contractId: string = resolveVaultContractId(),
    rpcUrl: string = resolveSorobanRpcUrl(),
    horizonUrl: string = resolvePiHorizonUrl(),
    networkPassphrase: string = resolveNetworkPassphrase(),
    pqNonceStore: PqMonotonicNonceStore = new InMemoryPqNonceStore()
  ) {
    const baseContractId = resolveBaseContractAddress(contractId);
    if (!baseContractId) {
      throw new Error(
        `[VAULT-GUARD] Invalid vault contract address: ${contractId} (expected C... or CAP-84 W... contract StrKey)`
      );
    }
    this.rpcServer = new StellarRpc.Server(rpcUrl, {
      allowHttp: rpcUrl.startsWith("http://"),
    });
    this.horizonServer = new Horizon.Server(horizonUrl);
    this.contract = new Contract(baseContractId);
    this.networkPassphrase = networkPassphrase;
    this.pqNonceStore = pqNonceStore;
  }

  private normalizeAndValidateId(escrowId: string): string {
    return normalizeEscrowSymbol(escrowId, "escrowId");
  }

  private assertPositiveBigInt(value: bigint, label: string): void {
    if (value <= 0n) {
      throw new Error(`[VAULT-GUARD] ${label} must be greater than 0.`);
    }
  }

  private parsePositiveBigInt(raw: bigint | number | string, label: string): bigint {
    if (typeof raw === "number" && (!Number.isFinite(raw) || !Number.isInteger(raw))) {
      throw new Error(`[VAULT-GUARD] ${label} must be a finite integer.`);
    }
    const parsed = BigInt(raw);
    this.assertPositiveBigInt(parsed, label);
    return parsed;
  }

  private parsePositiveU64(raw: bigint | number | string, label: string): bigint {
    const parsed = this.parsePositiveBigInt(raw, label);
    if (parsed > MAX_U64) {
      throw new Error(
        `[VAULT-GUARD] ${label} exceeds u64 max (${MAX_U64.toString()}): ${parsed.toString()}.`
      );
    }
    return parsed;
  }

  private assertValidStellarAddress(address: string, label: string): void {
    const trimmed = String(address || "").trim();
    if (!isValidSorobanAddress(trimmed)) {
      throw new Error(
        `[VAULT-GUARD] Invalid ${label} address: ${address} (expected G..., M..., C..., or W... StrKey)`
      );
    }
  }

  private async assertEscrowInStatus(
    sanitizedId: string,
    callerAddress: string,
    allowedStatuses: string[],
    actionLabel: string
  ): Promise<VaultEscrowRecord> {
    const vault = await this.getVault(sanitizedId, callerAddress);
    if (!vault) {
      throw new Error(
        `[VAULT-GUARD] Cannot ${actionLabel}: escrow '${sanitizedId}' not found on-chain.`
      );
    }
    const normalized = String(vault.status || "").toUpperCase();
    const allowedUpper = allowedStatuses.map((s) => s.toUpperCase());
    if (!allowedUpper.includes(normalized)) {
      throw new Error(
        `[VAULT-GUARD] Cannot ${actionLabel}: escrow '${sanitizedId}' has status '${vault.status}' (expected ${allowedStatuses.join(" or ")}).`
      );
    }
    return vault;
  }

  async getPiAccount(accountId: string): Promise<Horizon.AccountResponse> {
    const baseAccount = resolveBaseAccountAddress(accountId);
    if (!baseAccount) {
      throw new Error(
        `[VAULT-GUARD] Invalid Horizon L1 account address: ${accountId} (expected G... or M... account StrKey)`
      );
    }
    return this.horizonServer.loadAccount(baseAccount);
  }

  private parseEscrowRecord(raw: any): VaultEscrowRecord {
    const getField = (f: string) => (raw instanceof Map ? raw.get(f) : raw[f]);

    const consumer = getField("consumer");
    const provider = getField("provider");
    const amount = getField("amount");
    const rawStatus = getField("status");
    const protocolVersion = getField("protocol_version") ?? 30;
    const tokenContract = getField("token_contract") || resolveTokenContractId();
    const expiresAt = getField("expires_at") || BigInt(0);
    const rawMuxedId = getField("muxed_id");
    const muxedId =
      rawMuxedId !== undefined && rawMuxedId !== null && rawMuxedId !== ""
        ? BigInt(rawMuxedId)
        : null;

    let normalizedStatus: EscrowStatus = "Locked";
    if (Array.isArray(rawStatus) && rawStatus.length > 0) {
      normalizedStatus = String(rawStatus[0]) as EscrowStatus;
    } else if (typeof rawStatus === "object" && rawStatus !== null) {
      normalizedStatus = String(
        rawStatus.name || Object.keys(rawStatus)[0] || "Locked"
      ) as EscrowStatus;
    } else if (typeof rawStatus === "string") {
      normalizedStatus = rawStatus as EscrowStatus;
    }

    return {
      consumer:
        typeof consumer === "string" ? consumer : consumer?.toString?.() || "",
      provider:
        typeof provider === "string" ? provider : provider?.toString?.() || "",
      amount: BigInt(amount || 0),
      status: normalizedStatus,
      protocol_version: Number(protocolVersion),
      token_contract:
        typeof tokenContract === "string"
          ? tokenContract
          : tokenContract?.toString?.() || "",
      expires_at: BigInt(expiresAt),
      muxed_id: muxedId,
    };
  }

  async getVault(
    escrowId: string,
    callerAddress?: string
  ): Promise<VaultEscrowRecord | null> {
    const sanitizedId = this.normalizeAndValidateId(escrowId);
    const address = (callerAddress || SIMULATION_FALLBACK_ACCOUNT).trim();
    this.assertValidStellarAddress(address, "caller");

    // Simulation source Account requires an unmuxed G... L1 account (unwrap M... or fall back if C.../W...)
    const simSourceAccount =
      resolveBaseAccountAddress(address) || SIMULATION_FALLBACK_ACCOUNT;
    const dummyAccount = new Account(simSourceAccount, "0");
    const tx = new TransactionBuilder(dummyAccount, {
      fee: PI_BASE_FEE,
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(
        this.contract.call(
          "get_vault",
          nativeToScVal(sanitizedId, { type: "symbol" })
        )
      )
      .setTimeout(30)
      .build();

    let simRes: StellarRpc.Api.SimulateTransactionResponse;
    try {
      simRes = await this.rpcServer.simulateTransaction(tx);
    } catch (err: any) {
      const msg = String(err?.message || err || "");
      if (/fetch failed|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|network|abort/i.test(msg)) {
        return null;
      }
      throw new Error(`[VAULT-RPC] Failed to query vault '${sanitizedId}': ${msg}`);
    }

    if (StellarRpc.Api.isSimulationError(simRes)) {
      const errMsg = String((simRes as any).error || "");
      if (MISSING_VAULT_ERROR_RE.test(errMsg) || !errMsg) {
        return null;
      }
      throw new Error(
        `[VAULT-RPC] Simulation error for vault '${sanitizedId}': ${errMsg}`
      );
    }

    if (!simRes.result?.retval) {
      return null;
    }

    const raw = scValToNative(simRes.result.retval);
    if (!raw) return null;
    return this.parseEscrowRecord(raw);
  }

  async lockFunds(
    params: LockFundsParams,
    signer: Keypair | ((txXdr: string) => Promise<string>),
    sourceAccountOverride?: string
  ): Promise<VaultTxResponse> {
    const sanitizedId = this.normalizeAndValidateId(params.escrowId);
    const amountVal = this.parsePositiveBigInt(params.amount, "amount");
    const durationVal = this.parsePositiveU64(
      params.durationSecs ?? 172800,
      "durationSecs"
    );
    const rawTokenContract = String(
      params.tokenContract || resolveTokenContractId()
    ).trim();
    const consumerAddress = String(params.consumerAddress || "").trim();
    const providerAddress = String(params.providerAddress || "").trim();

    const baseTokenContract = resolveBaseContractAddress(rawTokenContract);
    if (!baseTokenContract) {
      throw new Error(
        `[VAULT-GUARD] Invalid tokenContract address: ${rawTokenContract} (expected C... or CAP-84 W... contract StrKey)`
      );
    }
    const baseConsumerAddress = resolveUnmuxedSorobanAddress(consumerAddress);
    if (!baseConsumerAddress) {
      throw new Error(
        `[VAULT-GUARD] Invalid consumerAddress: ${consumerAddress} (expected G..., M..., C..., or W... StrKey)`
      );
    }
    const parsedProvider = parseSorobanAddress(providerAddress);
    if (!parsedProvider.valid) {
      throw new Error(
        `[VAULT-GUARD] Invalid providerAddress: ${providerAddress} (expected G..., M..., C..., or W... StrKey)`
      );
    }

    // CAP-84: Compare unmuxed base addresses so M.../W... muxed aliases cannot bypass self-escrow checks.
    if (
      consumerAddress === providerAddress ||
      baseConsumerAddress === parsedProvider.baseAddress
    ) {
      throw new Error(
        "[VAULT-GUARD] consumerAddress and providerAddress must resolve to distinct base addresses."
      );
    }

    const existing = await this.getVault(sanitizedId, consumerAddress);
    if (existing) {
      throw new Error(
        `[VAULT-GUARD] Escrow '${sanitizedId}' already exists on-chain with status '${existing.status}'.`
      );
    }

    // CAP-84: Route muxed providers (W... muxed contract or M... muxed account) to lock_funds_muxed
    // so Soroban receives a valid MuxedAddress and preserves muxed_id attribution on-chain.
    const isMuxedProvider =
      parsedProvider.kind === "MUXED_CONTRACT" ||
      parsedProvider.kind === "MUXED_ACCOUNT";

    const callOp = this.contract.call(
      isMuxedProvider ? "lock_funds_muxed" : "lock_funds",
      nativeToScVal(sanitizedId, { type: "symbol" }),
      Address.fromString(baseTokenContract).toScVal(),
      Address.fromString(baseConsumerAddress).toScVal(),
      Address.fromString(
        isMuxedProvider ? parsedProvider.address : parsedProvider.baseAddress
      ).toScVal(),
      nativeToScVal(amountVal, { type: "i128" }),
      nativeToScVal(durationVal, { type: "u64" })
    );

    const txSource = String(
      sourceAccountOverride ||
        (signer instanceof Keypair ? signer.publicKey() : consumerAddress)
    ).trim();
    this.assertValidStellarAddress(txSource, "transaction source");

    return this.executeContractCall(txSource, callOp, signer);
  }

  async releaseFunds(
    escrowId: string,
    callerAddress: string,
    signer: Keypair | ((txXdr: string) => Promise<string>)
  ): Promise<VaultTxResponse> {
    const sanitizedId = this.normalizeAndValidateId(escrowId);
    const trimmedCaller = String(callerAddress || "").trim();
    const baseCaller = resolveUnmuxedSorobanAddress(trimmedCaller);
    if (!baseCaller) {
      throw new Error(
        `[VAULT-GUARD] Invalid callerAddress: ${callerAddress} (expected G..., M..., C..., or W... StrKey)`
      );
    }
    await this.assertEscrowInStatus(sanitizedId, trimmedCaller, ["Locked"], "releaseFunds");

    const callOp = this.contract.call(
      "release_funds",
      nativeToScVal(sanitizedId, { type: "symbol" }),
      Address.fromString(baseCaller).toScVal()
    );

    return this.executeContractCall(trimmedCaller, callOp, signer);
  }

  async refundFunds(
    escrowId: string,
    initiatorAddress: string,
    signer: Keypair | ((txXdr: string) => Promise<string>)
  ): Promise<VaultTxResponse> {
    const sanitizedId = this.normalizeAndValidateId(escrowId);
    const trimmedInitiator = String(initiatorAddress || "").trim();
    const baseInitiator = resolveUnmuxedSorobanAddress(trimmedInitiator);
    if (!baseInitiator) {
      throw new Error(
        `[VAULT-GUARD] Invalid initiatorAddress: ${initiatorAddress} (expected G..., M..., C..., or W... StrKey)`
      );
    }
    const vault = await this.assertEscrowInStatus(
      sanitizedId,
      trimmedInitiator,
      ["Locked"],
      "refundFunds"
    );

    const timelock = isTimelockActive(vault.expires_at);
    if (timelock.active) {
      const expiresIso = timelock.expiresAtIso || vault.expires_at?.toString() || "";
      throw new Error(
        `[VAULT-GUARD] TIMELOCK_ACTIVE: Cannot refund escrow '${sanitizedId}' before on-chain expiry ${expiresIso} (expires_at=${vault.expires_at?.toString()}).`
      );
    }

    const callOp = this.contract.call(
      "refund_funds",
      nativeToScVal(sanitizedId, { type: "symbol" }),
      Address.fromString(baseInitiator).toScVal()
    );

    return this.executeContractCall(trimmedInitiator, callOp, signer);
  }

  async disputeEscrow(
    escrowId: string,
    claimantAddress: string,
    signer: Keypair | ((txXdr: string) => Promise<string>)
  ): Promise<VaultTxResponse> {
    const sanitizedId = this.normalizeAndValidateId(escrowId);
    const trimmedClaimant = String(claimantAddress || "").trim();
    const baseClaimant = resolveUnmuxedSorobanAddress(trimmedClaimant);
    if (!baseClaimant) {
      throw new Error(
        `[VAULT-GUARD] Invalid claimantAddress: ${claimantAddress} (expected G..., M..., C..., or W... StrKey)`
      );
    }
    await this.assertEscrowInStatus(sanitizedId, trimmedClaimant, ["Locked"], "disputeEscrow");

    const callOp = this.contract.call(
      "dispute_escrow",
      nativeToScVal(sanitizedId, { type: "symbol" }),
      Address.fromString(baseClaimant).toScVal()
    );

    return this.executeContractCall(trimmedClaimant, callOp, signer);
  }

  /**
   * C87-1: Probes the live Soroban RPC for `latestLedger.protocolVersion`.
   * Returns `null` if the RPC is unreachable or omits `protocolVersion`.
   */
  async getHostProtocolVersion(): Promise<number | null> {
    try {
      const latest = await this.rpcServer.getLatestLedger();
      const parsed = Number((latest as any)?.protocolVersion);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    } catch {
      return null;
    }
  }

  /**
   * Classic Ed25519 dispute resolution (`resolve_dispute`) used only as an explicit non-PQ fallback
   * when the connected RPC reports `protocolVersion < 30` (CAP-0087 host functions unavailable).
   */
  async resolveDisputeClassic(
    params: {
      escrowId: string;
      adminAddress: string;
      payoutToAddress: string;
      protocolVersion?: number | null;
    },
    signer: Keypair | ((txXdr: string) => Promise<string>)
  ): Promise<VaultTxResponse> {
    const sanitizedId = this.normalizeAndValidateId(params.escrowId);
    const adminAddress = String(params.adminAddress || "").trim();
    const payoutToAddress = String(params.payoutToAddress || "").trim();

    const baseAdminAddress = resolveUnmuxedSorobanAddress(adminAddress);
    if (!baseAdminAddress) {
      throw new Error(
        `[VAULT-GUARD] Invalid adminAddress: ${adminAddress} (expected G..., M..., C..., or W... StrKey)`
      );
    }
    const basePayoutToAddress = resolveUnmuxedSorobanAddress(payoutToAddress);
    if (!basePayoutToAddress) {
      throw new Error(
        `[VAULT-GUARD] Invalid payoutToAddress: ${payoutToAddress} (expected G..., M..., C..., or W... StrKey)`
      );
    }

    await this.assertEscrowInStatus(
      sanitizedId,
      adminAddress,
      ["Disputed", "Locked"],
      "resolveDisputeClassic"
    );

    const callOp = this.contract.call(
      "resolve_dispute",
      nativeToScVal(sanitizedId, { type: "symbol" }),
      Address.fromString(baseAdminAddress).toScVal(),
      Address.fromString(basePayoutToAddress).toScVal()
    );

    const txRes = await this.executeContractCall(adminAddress, callOp, signer);
    return Object.assign(txRes, {
      settlementAuthMode: "CLASSIC_ED25519_FALLBACK" as const,
      hostProtocolVersion: params.protocolVersion ?? null,
    });
  }

  async resolveDispute(
    params: {
      escrowId: string;
      adminAddress: string;
      payoutToAddress: string;
      amountStroops?: bigint | number | string;
      nonce?: bigint | number | string;
      contractId?: string;
      pqSeed?: Uint8Array | Buffer | string;
      expectedPqPublicKey?: Uint8Array | Buffer | string;
      protocolVersionOverride?: number | null;
      allowClassicFallback?: boolean;
      pqPayloadVersion?: PqEscrowPayloadVersion;
      pqNonceStore?: PqMonotonicNonceStore;
    },
    signer: Keypair | ((txXdr: string) => Promise<string>)
  ): Promise<VaultTxResponse> {
    // C87-1: Gate CAP-0087 `resolve_dispute_with_pq` on live ledger protocolVersion >= 30.
    const hostProtocolVersion =
      params.protocolVersionOverride !== undefined
        ? params.protocolVersionOverride
        : await this.getHostProtocolVersion();

    if (!isProtocol30HostCapable(hostProtocolVersion)) {
      if (params.allowClassicFallback) {
        return this.resolveDisputeClassic(
          {
            escrowId: params.escrowId,
            adminAddress: params.adminAddress,
            payoutToAddress: params.payoutToAddress,
            protocolVersion: hostProtocolVersion,
          },
          signer
        );
      }
      throw new PqDisputeGuardError(
        "CAP0087_PROTOCOL_UNSUPPORTED",
        `[VAULT-GUARD] CAP-0087 ML-DSA-65 host verification requires Protocol >= ${PROTOCOL_30_VERSION} (connected RPC reports protocolVersion=${hostProtocolVersion ?? "unknown"}). Pass allowClassicFallback=true for classic Ed25519 resolve_dispute or upgrade RPC to Protocol 30.`,
        hostProtocolVersion
      );
    }

    // C87-4: Reject omitted nonces instead of silently falling back to wall-clock `BigInt(Date.now())`.
    if (
      params.nonce === undefined ||
      params.nonce === null ||
      String(params.nonce).trim() === ""
    ) {
      throw new PqDisputeGuardError(
        "PQ_NONCE_REQUIRED",
        "[VAULT-GUARD] Explicit strictly monotonic positive u64 nonce is required for PQ dispute resolution; silent Date.now() fallback is disabled (C87-4).",
        hostProtocolVersion
      );
    }

    return this.resolveDisputeWithPq(
      {
        ...params,
        nonce: params.nonce,
        protocolVersionOverride: hostProtocolVersion,
      },
      signer
    );
  }

  async resolveDisputeWithPq(
    params: {
      escrowId: string;
      adminAddress: string;
      payoutToAddress: string;
      amountStroops?: bigint | number | string;
      nonce: bigint | number | string;
      contractId?: string;
      pqSeed?: Uint8Array | Buffer | string;
      expectedPqPublicKey?: Uint8Array | Buffer | string;
      protocolVersionOverride?: number | null;
      pqPayloadVersion?: PqEscrowPayloadVersion;
      pqNonceStore?: PqMonotonicNonceStore;
    },
    signer: Keypair | ((txXdr: string) => Promise<string>)
  ): Promise<VaultTxResponse> {
    // C87-1: Enforce Protocol 30 host capability before invoking CAP-0087 verify_sig_ml_dsa_65.
    const hostProtocolVersion =
      params.protocolVersionOverride !== undefined
        ? params.protocolVersionOverride
        : await this.getHostProtocolVersion();

    if (!isProtocol30HostCapable(hostProtocolVersion)) {
      throw new PqDisputeGuardError(
        "CAP0087_PROTOCOL_UNSUPPORTED",
        `[VAULT-GUARD] CAP-0087 resolve_dispute_with_pq blocked: host protocolVersion=${hostProtocolVersion ?? "unknown"} (< ${PROTOCOL_30_VERSION}).`,
        hostProtocolVersion
      );
    }

    // C87-2: Require persistent Track C pqSeed and pinned PqPubKey (no ephemeral keygen).
    const resolvedPqSeed =
      params.pqSeed !== undefined &&
      params.pqSeed !== null &&
      !(typeof params.pqSeed === "string" && !params.pqSeed.trim())
        ? params.pqSeed
        : resolvePqAdminSeedHex();

    if (
      !resolvedPqSeed ||
      (typeof resolvedPqSeed === "string" && !resolvedPqSeed.trim())
    ) {
      throw new PqDisputeGuardError(
        "PQ_SEED_MISSING",
        "[VAULT-GUARD] Persistent 32-byte ML-DSA-65 pqSeed is required (configure server PQ admin seed or pass pqSeed). Ephemeral keypair generation is disabled (C87-2).",
        hostProtocolVersion
      );
    }

    const resolvedPinnedPubKey =
      params.expectedPqPublicKey !== undefined &&
      params.expectedPqPublicKey !== null &&
      !(typeof params.expectedPqPublicKey === "string" && !params.expectedPqPublicKey.trim())
        ? params.expectedPqPublicKey
        : resolvePinnedPqPublicKeyHex();

    if (
      !resolvedPinnedPubKey ||
      (typeof resolvedPinnedPubKey === "string" && !resolvedPinnedPubKey.trim())
    ) {
      throw new PqDisputeGuardError(
        "PQ_PUBKEY_PIN_MISSING",
        "[VAULT-GUARD] Pinned 1,952-byte ML-DSA-65 PqPubKey is required (configure server pinned PQ public key or pass expectedPqPublicKey) to anchor PQ admin identity (C87-2).",
        hostProtocolVersion
      );
    }

    const sanitizedId = this.normalizeAndValidateId(params.escrowId);
    const adminAddress = String(params.adminAddress || "").trim();
    const payoutToAddress = String(params.payoutToAddress || "").trim();

    const baseAdminAddress = resolveUnmuxedSorobanAddress(adminAddress);
    if (!baseAdminAddress) {
      throw new Error(
        `[VAULT-GUARD] Invalid adminAddress: ${adminAddress} (expected G..., M..., C..., or W... StrKey)`
      );
    }
    const basePayoutToAddress = resolveUnmuxedSorobanAddress(payoutToAddress);
    if (!basePayoutToAddress) {
      throw new Error(
        `[VAULT-GUARD] Invalid payoutToAddress: ${payoutToAddress} (expected G..., M..., C..., or W... StrKey)`
      );
    }

    if (
      params.nonce === undefined ||
      params.nonce === null ||
      String(params.nonce).trim() === ""
    ) {
      throw new PqDisputeGuardError(
        "PQ_NONCE_REQUIRED",
        "[VAULT-GUARD] Explicit non-zero monotonic u64 nonce is required for resolveDisputeWithPq (C87-4).",
        hostProtocolVersion
      );
    }
    const nonceVal = this.parsePositiveU64(params.nonce, "nonce");

    const rawContractId = String(
      params.contractId || this.contract.contractId() || resolveVaultContractId()
    ).trim();
    this.assertValidStellarAddress(rawContractId, "targetContractId");
    const targetContractId = resolveBaseContractAddress(rawContractId);
    if (!targetContractId) {
      throw new Error(
        `[VAULT-GUARD] targetContractId (${rawContractId}) must be a valid C... or W... contract address.`
      );
    }

    if (targetContractId !== this.contract.contractId()) {
      throw new Error(
        `[VAULT-GUARD] targetContractId (${targetContractId}) does not match service contract (${this.contract.contractId()}).`
      );
    }

    // C87-4: Enforce strict monotonic nonce progression against persisted/in-process high-water mark.
    const nonceStore = params.pqNonceStore ?? this.pqNonceStore;
    const nonceScopeKey = `${targetContractId}:${sanitizedId}`;
    const lastRecordedNonce = await nonceStore.getLastNonce(nonceScopeKey);
    if (nonceVal <= lastRecordedNonce) {
      throw new PqDisputeGuardError(
        "PQ_NONCE_NOT_MONOTONIC",
        `[VAULT-GUARD] PQ dispute nonce (${nonceVal.toString()}) must be strictly greater than last recorded nonce (${lastRecordedNonce.toString()}) for escrow '${sanitizedId}' (C87-4).`,
        hostProtocolVersion
      );
    }

    const vaultRecord = await this.assertEscrowInStatus(
      sanitizedId,
      adminAddress,
      ["Disputed", "Locked"],
      "resolveDisputeWithPq"
    );

    let resolvedAmount: bigint;
    if (params.amountStroops !== undefined && params.amountStroops !== null) {
      resolvedAmount = this.parsePositiveBigInt(params.amountStroops, "amountStroops");
      if (vaultRecord.amount > 0n && resolvedAmount !== BigInt(vaultRecord.amount)) {
        throw new Error(
          `[VAULT-GUARD] amountStroops (${resolvedAmount}) does not match on-chain vault amount (${vaultRecord.amount}).`
        );
      }
    } else {
      resolvedAmount = this.parsePositiveBigInt(
        BigInt(vaultRecord.amount),
        "on-chain vault amount"
      );
    }

    // C87-3: Keep v1 payload active by default; v2 (network_id + FIPS 204 ctx) is strictly opt-in.
    const payloadVersion: PqEscrowPayloadVersion =
      params.pqPayloadVersion ?? (isPqEscrowAuthV2Enabled() ? "v2" : "v1");

    let pqAuth: ReturnType<typeof signEscrowAuthWithMlDsa65>;
    try {
      pqAuth = signEscrowAuthWithMlDsa65(
        {
          contractId: targetContractId,
          action: "RESOLVE",
          escrowId: sanitizedId,
          amount: resolvedAmount,
          nonce: nonceVal,
          payloadVersion,
          ...(payloadVersion === "v2"
            ? { networkPassphrase: this.networkPassphrase }
            : {}),
        },
        resolvedPqSeed,
        resolvedPinnedPubKey
      );
    } catch (err: any) {
      const msg = String(err?.message || err || "");
      if (msg.includes("PQ_PUBKEY_MISMATCH")) {
        throw new PqDisputeGuardError("PQ_PUBKEY_MISMATCH", msg, hostProtocolVersion);
      }
      if (msg.includes("PQ_SEED_MISSING")) {
        throw new PqDisputeGuardError("PQ_SEED_MISSING", msg, hostProtocolVersion);
      }
      throw err;
    }

    try {
      const callOp = this.contract.call(
        "resolve_dispute_with_pq",
        nativeToScVal(sanitizedId, { type: "symbol" }),
        Address.fromString(baseAdminAddress).toScVal(),
        Address.fromString(basePayoutToAddress).toScVal(),
        nativeToScVal(pqAuth.pqPublicKey, { type: "bytes" }),
        nativeToScVal(pqAuth.pqSignature, { type: "bytes" }),
        nativeToScVal(nonceVal, { type: "u64" })
      );

      const txRes = await this.executeContractCall(adminAddress, callOp, signer);
      await nonceStore.commitNonce(nonceScopeKey, nonceVal);
      return Object.assign(txRes, {
        settlementAuthMode: "ON_CHAIN_PQ_ML_DSA_65" as const,
        hostProtocolVersion,
      });
    } finally {
      pqAuth.zeroizeSecretKey();
    }
  }

  private async getAccountSequence(sourceAddress: string): Promise<string> {
    const trimmedAddress = sourceAddress.trim();
    const horizonBase = (
      process.env.PI_HORIZON_URL ||
      process.env.NEXT_PUBLIC_PI_HORIZON_URL ||
      PI_HORIZON_URL
    ).replace(/\/$/, "");

    // 1. Direct REST fetch to Pi Horizon
    try {
      const res = await fetch(`${horizonBase}/accounts/${trimmedAddress}`);
      if (res.ok) {
        const data = (await res.json()) as any;
        if (data?.sequence) return String(data.sequence);
      }
    } catch {}

    // 2. Fallback to Horizon SDK
    try {
      const horizonAcc = await this.horizonServer.loadAccount(trimmedAddress);
      return horizonAcc.sequenceNumber();
    } catch {}

    // 3. Fallback to Soroban RPC
    try {
      const rpcAcc = await this.rpcServer.getAccount(trimmedAddress);
      return rpcAcc.sequenceNumber();
    } catch (err: any) {
      throw new Error(
        `Failed to load account sequence for ${trimmedAddress}: ${err?.message || err}`
      );
    }
  }

  private assertSignedTxMatchesPrepared(
    preparedTx: Transaction | FeeBumpTransaction,
    signedTx: Transaction | FeeBumpTransaction
  ): void {
    const preparedInner =
      preparedTx instanceof FeeBumpTransaction ? preparedTx.innerTransaction : preparedTx;
    const signedInner =
      signedTx instanceof FeeBumpTransaction ? signedTx.innerTransaction : signedTx;

    if (signedInner.source !== preparedInner.source) {
      throw new Error("[VAULT-GUARD] Signed transaction source does not match prepared source.");
    }
    if (signedInner.sequence !== preparedInner.sequence) {
      throw new Error("[VAULT-GUARD] Signed transaction sequence does not match prepared sequence.");
    }
    if (signedInner.operations.length !== preparedInner.operations.length) {
      throw new Error("[VAULT-GUARD] Signed transaction operation count mismatch.");
    }
  }

  private async executeContractCall(
    sourceAddress: string,
    operation: xdr.Operation,
    signer: Keypair | ((txXdr: string) => Promise<string>)
  ): Promise<VaultTxResponse> {
    const trimmedSource = resolveBaseAccountAddress(sourceAddress);
    if (!trimmedSource) {
      throw new Error(
        `[VAULT-GUARD] Transaction source must resolve to an L1 G... account (got "${sourceAddress}").`
      );
    }
    const sequence = await this.getAccountSequence(trimmedSource);
    const account = new Account(trimmedSource, sequence);

    const tx = new TransactionBuilder(account, {
      fee: PI_BASE_FEE,
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(operation)
      .setTimeout(60)
      .build();

    const preparedTx = await this.rpcServer.prepareTransaction(tx);
    let signedTx: Transaction | FeeBumpTransaction;

    if (signer instanceof Keypair) {
      (preparedTx as Transaction).sign(signer);
      signedTx = preparedTx;
    } else {
      const signedXdr = await signer(preparedTx.toXDR());
      signedTx = TransactionBuilder.fromXDR(signedXdr, this.networkPassphrase);
      this.assertSignedTxMatchesPrepared(preparedTx, signedTx);
    }

    const sendRes = await this.rpcServer.sendTransaction(signedTx);
    if (sendRes.status === "ERROR") {
      throw new Error(
        `Transaction submission error: ${JSON.stringify(sendRes.errorResult)}`
      );
    }

    const maxAttempts = 20;
    let attempts = 0;
    let txStatus = await this.rpcServer.getTransaction(sendRes.hash);

    while (
      txStatus.status === StellarRpc.Api.GetTransactionStatus.NOT_FOUND &&
      attempts < maxAttempts
    ) {
      attempts++;
      await new Promise((r) => setTimeout(r, 1500));
      txStatus = await this.rpcServer.getTransaction(sendRes.hash);
    }

    if (txStatus.status === StellarRpc.Api.GetTransactionStatus.NOT_FOUND) {
      throw new Error(
        `Transaction ${sendRes.hash} confirmation timed out after 30s.`
      );
    }

    if (txStatus.status === StellarRpc.Api.GetTransactionStatus.FAILED) {
      const errorDetail = (txStatus as any).resultXdr || JSON.stringify(txStatus);
      throw new Error(
        `Transaction ${sendRes.hash} execution failed on-chain: ${errorDetail}`
      );
    }

    return Object.assign(txStatus, { hash: sendRes.hash });
  }
}

let cachedVaultService: BazaarVaultService | null = null;
let cachedVaultContractKey = "";

/**
 * Lazy singleton accessor so importing `@/services/bazaarVaultService` under
 * Mainnet isolation (`NEXT_PUBLIC_PI_SANDBOX=false`) without a configured
 * Mainnet vault contract never crashes module initialization.
 */
export function getBazaarVaultService(): BazaarVaultService {
  const activeContractId = resolveVaultContractId();
  if (!cachedVaultService || cachedVaultContractKey !== activeContractId) {
    cachedVaultService = new BazaarVaultService(
      activeContractId,
      resolveSorobanRpcUrl(),
      resolvePiHorizonUrl(),
      resolveNetworkPassphrase()
    );
    cachedVaultContractKey = activeContractId;
  }
  return cachedVaultService;
}

export const bazaarVaultService: BazaarVaultService = new Proxy(
  {} as BazaarVaultService,
  {
    get(_target, prop, receiver) {
      const instance = getBazaarVaultService();
      const value = Reflect.get(instance, prop, receiver);
      return typeof value === "function" ? value.bind(instance) : value;
    },
  }
);
export default bazaarVaultService;