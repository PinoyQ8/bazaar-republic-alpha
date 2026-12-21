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
import { signEscrowAuthWithMlDsa65 } from "@/lib/pqEscrowAuth";
import {
  isTimelockActive,
  isValidSorobanAddress,
  parseSorobanAddress,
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
  normalizeEscrowSymbol,
} from "@/lib/soroban-config";

export type VaultTxResponse = StellarRpc.Api.GetTransactionResponse & { hash: string };

export const BAZAAR_VAULT_CONTRACT_ID = resolveVaultContractId();

export const SAC_TOKEN_CONTRACT = resolveTokenContractId();

export const SOROBAN_RPC_URL = resolveSorobanRpcUrl();

export const PI_HORIZON_URL = resolvePiHorizonUrl();

export const NETWORK_PASSPHRASE = resolveNetworkPassphrase();

export const PI_BASE_FEE = "1000000"; // 0.1 Test-Pi inclusion buffer

const MAX_U64 = (1n << 64n) - 1n;

const VAULT_RPC_SIMULATE_TIMEOUT_MS = 6000;
const VAULT_HORIZON_TIMEOUT_MS = 5000;
const VAULT_RPC_PREPARE_TIMEOUT_MS = 8000;
const VAULT_RPC_SEND_TIMEOUT_MS = 8000;
const VAULT_RPC_POLL_CALL_TIMEOUT_MS = 4000;
const VAULT_TX_CONFIRM_BUDGET_MS = 20000;
const VAULT_TX_POLL_INTERVAL_MS = 1200;

async function withBoundedTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`RPC_TIMEOUT:${label} (${timeoutMs}ms)`)),
          timeoutMs
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Returns true when an active vault contract ID is configured for the current network.
 * On Pi Mainnet (`NEXT_PUBLIC_PI_SANDBOX="false"`), returns false until a Mainnet
 * vault contract is explicitly configured (`vaultContract: null`).
 */
export function hasConfiguredVaultContract(): boolean {
  return Boolean(resolveVaultContractId());
}

const SIMULATION_FALLBACK_ACCOUNT =
  "GAU5Y5UWUQ5ETIEI5HWVJR7VDMXUETTSKQ4UKOIIGIW6GVIMCR354UJ3";

const MISSING_VAULT_ERROR_RE =
  /not found|missing|uninitialized|does not exist|Error\(Storage,\s*MissingValue\)|Error\(Contract,\s*#1\)/i;

export class BazaarVaultService {
  private rpcServer: StellarRpc.Server;
  private horizonServer: Horizon.Server;
  private contract: Contract;
  private networkPassphrase: string;

  constructor(
    contractId: string = resolveVaultContractId(),
    rpcUrl: string = resolveSorobanRpcUrl(),
    horizonUrl: string = resolvePiHorizonUrl(),
    networkPassphrase: string = resolveNetworkPassphrase()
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
    return withBoundedTimeout(
      this.horizonServer.loadAccount(baseAccount),
      VAULT_HORIZON_TIMEOUT_MS,
      "horizon_loadAccount"
    );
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
      simRes = await withBoundedTimeout(
        this.rpcServer.simulateTransaction(tx),
        VAULT_RPC_SIMULATE_TIMEOUT_MS,
        "soroban_getVault"
      );
    } catch (err: any) {
      const msg = String(err?.message || err || "");
      if (
        /fetch failed|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|network|abort|timeout|RPC_TIMEOUT/i.test(
          msg
        )
      ) {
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

    if (consumerAddress === providerAddress) {
      throw new Error("[VAULT-GUARD] consumerAddress and providerAddress must be distinct.");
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

  async resolveDispute(
    params: {
      escrowId: string;
      adminAddress: string;
      payoutToAddress: string;
      amountStroops?: bigint | number | string;
      nonce?: bigint | number | string;
      contractId?: string;
      pqSeed?: Uint8Array;
    },
    signer: Keypair | ((txXdr: string) => Promise<string>)
  ): Promise<VaultTxResponse> {
    const resolvedNonce =
      params.nonce !== undefined &&
      params.nonce !== null &&
      String(params.nonce).trim() !== ""
        ? params.nonce
        : BigInt(Date.now());
    return this.resolveDisputeWithPq(
      {
        ...params,
        nonce: resolvedNonce,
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
      pqSeed?: Uint8Array;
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

    if (
      params.nonce === undefined ||
      params.nonce === null ||
      String(params.nonce).trim() === ""
    ) {
      throw new Error(
        "[VAULT-GUARD] Explicit non-zero nonce is required for resolveDisputeWithPq."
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

    const pqAuth = signEscrowAuthWithMlDsa65(
      {
        contractId: targetContractId,
        action: "RESOLVE",
        escrowId: sanitizedId,
        amount: resolvedAmount,
        nonce: nonceVal,
      },
      params.pqSeed
    );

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

      return await this.executeContractCall(adminAddress, callOp, signer);
    } finally {
      pqAuth.zeroizeSecretKey();
    }
  }

  private async getAccountSequence(sourceAddress: string): Promise<string> {
    const trimmedAddress = sourceAddress.trim();
    const horizonBase = resolvePiHorizonUrl().replace(/\/$/, "");

    // 1. Direct REST fetch to active network Pi Horizon (Mainnet-isolated, bounded timeout)
    try {
      const res = await fetch(`${horizonBase}/accounts/${trimmedAddress}`, {
        signal: AbortSignal.timeout(VAULT_HORIZON_TIMEOUT_MS),
      });
      if (res.ok) {
        const data = (await res.json()) as any;
        if (data?.sequence) return String(data.sequence);
      }
    } catch {}

    // 2. Fallback to Horizon SDK (bounded timeout)
    try {
      const horizonAcc = await withBoundedTimeout(
        this.horizonServer.loadAccount(trimmedAddress),
        VAULT_HORIZON_TIMEOUT_MS,
        "horizon_getAccountSequence"
      );
      return horizonAcc.sequenceNumber();
    } catch {}

    // 3. Fallback to Soroban RPC (bounded timeout)
    try {
      const rpcAcc = await withBoundedTimeout(
        this.rpcServer.getAccount(trimmedAddress),
        VAULT_HORIZON_TIMEOUT_MS,
        "rpc_getAccountSequence"
      );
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

    const preparedTx = await withBoundedTimeout(
      this.rpcServer.prepareTransaction(tx),
      VAULT_RPC_PREPARE_TIMEOUT_MS,
      "soroban_prepareTransaction"
    );
    let signedTx: Transaction | FeeBumpTransaction;

    if (signer instanceof Keypair) {
      (preparedTx as Transaction).sign(signer);
      signedTx = preparedTx;
    } else {
      const signedXdr = await signer(preparedTx.toXDR());
      signedTx = TransactionBuilder.fromXDR(signedXdr, this.networkPassphrase);
      this.assertSignedTxMatchesPrepared(preparedTx, signedTx);
    }

    const sendRes = await withBoundedTimeout(
      this.rpcServer.sendTransaction(signedTx),
      VAULT_RPC_SEND_TIMEOUT_MS,
      "soroban_sendTransaction"
    );
    if (sendRes.status === "ERROR") {
      throw new Error(
        `Transaction submission error: ${JSON.stringify(sendRes.errorResult)}`
      );
    }

    const deadlineMs = Date.now() + VAULT_TX_CONFIRM_BUDGET_MS;
    let txStatus = await withBoundedTimeout(
      this.rpcServer.getTransaction(sendRes.hash),
      VAULT_RPC_POLL_CALL_TIMEOUT_MS,
      "soroban_getTransaction"
    );

    while (
      txStatus.status === StellarRpc.Api.GetTransactionStatus.NOT_FOUND &&
      Date.now() < deadlineMs
    ) {
      const remainingMs = deadlineMs - Date.now();
      if (remainingMs <= 0) break;
      await new Promise((r) =>
        setTimeout(r, Math.min(VAULT_TX_POLL_INTERVAL_MS, remainingMs))
      );
      const pollTimeout = Math.max(
        500,
        Math.min(VAULT_RPC_POLL_CALL_TIMEOUT_MS, deadlineMs - Date.now())
      );
      txStatus = await withBoundedTimeout(
        this.rpcServer.getTransaction(sendRes.hash),
        pollTimeout,
        "soroban_getTransaction"
      );
    }

    if (txStatus.status === StellarRpc.Api.GetTransactionStatus.NOT_FOUND) {
      throw new Error(
        `Transaction ${sendRes.hash} confirmation timed out after ${Math.round(
          VAULT_TX_CONFIRM_BUDGET_MS / 1000
        )}s.`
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