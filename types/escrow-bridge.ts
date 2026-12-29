// Location: types/escrow-bridge.ts
// Lightweight, isomorphic TypeScript contracts for integrating external Pi utilities
// with Bazaar Republic's Pi U2A/A2U payment bridge and Protocol 30 Soroban escrow vault.

export type BridgeMeshNetwork = "testnet" | "mainnet";
export type BridgeAppRealm = "ACADEMY" | "REPUBLIC";

export type BridgeSettlementRail = "DUAL_OUSD_PI" | "NATIVE_PI_ONLY";

/** Canonical MongoDB `EscrowLock.status` values */
export type DbEscrowStatus =
  | "PENDING_ONCHAIN"
  | "SWEEPING"
  | "LOCKED"
  | "RELEASED"
  | "DISPUTED"
  | "REFUNDED"
  | "EXPIRED"
  | "NEEDS_REVIEW";

/** Canonical Soroban `BazaarVault` on-chain status enum values */
export type OnChainEscrowStatus =
  | "PendingOnChain"
  | "Locked"
  | "Released"
  | "Disputed"
  | "Refunded";

/** Canonical MongoDB `DisputeRecord.status` values */
export type DisputeRecordStatus =
  | "VOTING"
  | "RESOLVED_CONSUMER"
  | "RESOLVED_MERCHANT"
  | "SLASHED";

export type DisputeRuling = "FAVOR_CONSUMER" | "FAVOR_MERCHANT";

export type DisputeRulingInput =
  | DisputeRuling
  | "REFUND_CONSUMER"
  | "RELEASE_MERCHANT"
  | "CONSUMER"
  | "MERCHANT"
  | "REFUND"
  | "RELEASE";

export type EscrowSettlementMode =
  | "ON_CHAIN"
  | "ON_CHAIN_VERIFIED"
  | "LEDGER_ONLY";

export type VaultAction =
  | "LOCK"
  | "RELEASE"
  | "DISPUTE"
  | "REFUND"
  | "RESOLVE";

export type QrChallengePurpose = "LOGIN" | "ESCROW_ACTION" | "PAYMENT";
export type QrChallengeStatus =
  | "PENDING"
  | "APPROVED"
  | "CONSUMED"
  | "REJECTED"
  | "EXPIRED";

export interface RailEligibilityDecisionDto {
  allowOusdSettlement: boolean;
  rail: BridgeSettlementRail;
  isKycAnchored: boolean;
  normalizedCountryCode: string | null;
  reasons: string[];
}

// ============================================================================
// 1. Pi U2A Payment Bridge DTOs (/api/payments/*)
// ============================================================================

export interface PaymentEnvInfoResponse {
  ok: boolean;
  network: BridgeMeshNetwork;
  realm: BridgeAppRealm;
  networkLabel: string;
  sandbox: boolean;
  endpoints: {
    approve: string;
    complete: string;
    incomplete: string;
    legacyActionRouter: string;
  };
}

export interface PiPaymentApproveRequest {
  paymentId: string;
  network?: BridgeMeshNetwork;
}

export interface PiPaymentApproveResponse {
  success: true;
  network: BridgeMeshNetwork;
  realm: BridgeAppRealm;
  networkLabel: string;
  payment: Record<string, unknown>;
}

export interface PiPaymentCompleteRequest {
  paymentId: string;
  txid: string;
  escrowId?: string | null;
  pioneerUid?: string | null;
  merchantUid?: string | null;
  amount?: number | string | null;
  network?: BridgeMeshNetwork;
}

export interface PaymentSettlementReport {
  settledAt: string;
  paymentId: string;
  txid: string;
  network: BridgeMeshNetwork;
  realm: BridgeAppRealm;
  escrowId: string | null;
  nodeFrozen: boolean;
  partialFailure: boolean;
  warnings: string[];
  persistence: {
    paymentRecorded: boolean;
    escrowUpdated: boolean;
    ledgerRecorded: boolean;
    auditRecorded: boolean;
  };
}

export interface PiPaymentCompleteResponse {
  success: true;
  network: BridgeMeshNetwork;
  realm: BridgeAppRealm;
  networkLabel: string;
  txid: string;
  settlement: PaymentSettlementReport;
  payment: Record<string, unknown>;
}

export interface PiIncompletePaymentRequest {
  paymentId: string;
  txid?: string;
  uid?: string;
  pioneerUid?: string;
  escrowId?: string;
  merchantUid?: string;
  network?: BridgeMeshNetwork;
}

export interface PiIncompletePaymentResponse {
  success: true;
  action: "NO_TXID_YET" | "ALREADY_COMPLETED_SYNCED" | "COMPLETED_AND_SETTLED";
  network: BridgeMeshNetwork;
  realm: BridgeAppRealm;
  txid?: string;
  settlement?: PaymentSettlementReport;
  payment?: Record<string, unknown>;
}

// ============================================================================
// 2. Pi A2U Payout DTOs (/api/payments/a2u, /api/payments/a2u/batch)
// ============================================================================

export interface A2UCreatePaymentRequest {
  step?: "create";
  targetUid: string;
  amount: number;
  memo?: string;
  vaultId?: string;
  escrowId?: string;
  network?: BridgeMeshNetwork;
}

export interface A2UCreatePaymentResponse {
  success: true;
  status: "CREATED";
  network: BridgeMeshNetwork;
  realm: BridgeAppRealm;
  paymentId?: string;
  payment: Record<string, unknown>;
}

export interface A2UCompletePaymentRequest {
  step: "complete";
  paymentId: string;
  /** 64-character hexadecimal blockchain transaction ID */
  txid: string;
  targetUid: string;
  amount: number;
  vaultId?: string;
  escrowId?: string;
  network?: BridgeMeshNetwork;
}

export interface A2UCompletePaymentResponse {
  success: true;
  status: "COMPLETED";
  network: BridgeMeshNetwork;
  realm: BridgeAppRealm;
  paymentId: string;
  txid: string;
  escrowUpdated: boolean;
  warnings: string[];
  payment: Record<string, unknown>;
}

export interface A2UBatchRecipientInput {
  uid: string;
  walletAddress?: string;
  amount: number;
  memo?: string;
  paymentId?: string;
  txid?: string;
  escrowId?: string;
}

export interface A2UBatchRequest {
  step?: "create" | "complete";
  batchId?: string;
  recipients: A2UBatchRecipientInput[];
  adminSecret?: string;
  signature?: string;
}

export interface A2UBatchRecipientResult {
  uid: string;
  walletAddress?: string;
  amount: number;
  status: "COMPLETED" | "CREATED" | "FAILED" | "SKIPPED_INVALID";
  paymentId?: string;
  txid?: string;
  error?: string;
}

export interface A2UBatchResponse {
  success: boolean;
  batchId: string;
  mode: "create" | "complete";
  totalRequested: number;
  totalProcessed: number;
  totalAmount: number;
  timestamp: string;
  results: A2UBatchRecipientResult[];
}

// ============================================================================
// 3. Escrow Lifecycle DTOs (/api/escrow/* & /api/vault)
// ============================================================================

export interface EscrowCreateRequest {
  consumerUid: string;
  /** Amount in Pi (persisted to 7 decimal places) */
  amount: number;
  providerId?: string;
  paymentId?: string;
  txid?: string;
  itemCategory?: string;
  merchantCountry?: string;
  settlementRail?: BridgeSettlementRail;
  kycAnchored?: boolean;
  kycCountryCode?: string;
  serviceDescription?: string;
  /** Defaults to 48 hours */
  timelockHours?: number;
}

export interface EscrowCreateResponse {
  success: true;
  escrowId: string;
  paymentId: string;
  txid: string | null;
  status: DbEscrowStatus;
  timelockExpiresAt: string;
  amount: number;
  token: string;
  settlementRail: BridgeSettlementRail;
  railGuard: RailEligibilityDecisionDto;
}

export interface EscrowLockRequest {
  /** Valid Soroban Symbol (1..32 chars matching [a-zA-Z0-9_]+). Auto-generated if omitted. */
  escrowId?: string;
  /** G... wallet address or registered Pioneer UID/username with bound walletAddress */
  consumerAddress?: string;
  consumerUid?: string;
  /** G... wallet address, ServiceProvider ObjectId, or registered providerUid */
  providerAddress?: string;
  providerId?: string;
  providerUid?: string;
  /** Exact integer stroops (preferred; 1 Pi = 10,000,000 stroops). */
  amountStroops?: string | number;
  /** Explicit Pi amount (always interpreted as Pi unless `amountUnit: "STROOPS"` is set). */
  amount?: number;
  amountPi?: number;
  amountUnit?: "PI" | "STROOPS";
  /** Optional verified Pi Payment.paymentId to link against the EscrowLock record. */
  paymentId?: string;
  timelockHours?: number;
  testDurationSecs?: number;
  isTest?: boolean;
  tokenContract?: string;
  description?: string;
  /** Optional fallback if not sending Authorization: Bearer header */
  accessToken?: string;
}

export interface EscrowLockResponse {
  success: true;
  message: string;
  escrowId: string;
  txHash: string;
  consumerAddress: string;
  providerAddress: string;
  amountStroops: string;
  amountPi: string;
  paymentId: string | null;
  paymentVerified: boolean;
  expiresAt: string;
  durationSecs: number;
  dbSynced: boolean;
}

export interface EscrowListItem {
  id: string;
  escrowId: string;
  consumer: string;
  consumerUid: string;
  provider: string;
  providerId: string;
  amount: number;
  amountPi: number;
  amountMbzr: number;
  token: string;
  status: DbEscrowStatus | string;
  expiresAt: string;
  timelockRemainingSeconds: number;
  createdAt: string;
  serviceDescription: string;
  disputeId?: string;
  disputeStatus?: DisputeRecordStatus | string;
  selectedElders?: string[];
  votesForConsumer?: number;
  votesForMerchant?: number;
  bondAmount?: number;
  consumerClaim?: string;
}

export interface EscrowListResponse {
  success: true;
  count: number;
  escrows: EscrowListItem[];
}

export interface EscrowReleaseRequest {
  escrowId: string;
  callerAddress?: string;
  consumerAddress?: string;
  reason?: string;
  /** Optional fallback if not sending Authorization: Bearer header */
  accessToken?: string;
}

export interface EscrowReleaseResponse {
  success: true;
  escrowId: string;
  asset: "PI";
  txHash: string;
  status: "RELEASED";
  alreadyReleased?: boolean;
  settlementMode?: "ON_CHAIN" | "LEDGER_ONLY";
  dbSynced?: boolean;
  wholesaleRestock?: Record<string, unknown>;
}

export interface EscrowRefundRequest {
  escrowId: string;
  initiatorAddress?: string;
  consumerAddress?: string;
  reason?: string;
  /** Optional fallback if not sending Authorization: Bearer header */
  accessToken?: string;
}

export interface EscrowRefundResponse {
  success: true;
  escrowId: string;
  asset: "PI";
  txHash: string;
  status: "REFUNDED";
  alreadyRefunded?: boolean;
  settlementMode?: "ON_CHAIN" | "LEDGER_ONLY";
  dbSynced?: boolean;
}

export interface EscrowDisputeOpenRequest {
  escrowId?: string;
  disputeId?: string;
  reason?: string;
  evidenceHash?: string;
  bondAmount?: number;
  /** Optional fallback if not sending Authorization: Bearer header */
  accessToken?: string;
}

export interface EscrowDisputeOpenResponse {
  success: true;
  escrowId: string;
  disputeId: string;
  txHash: string | null;
  status: "DISPUTED";
  disputeStatus: DisputeRecordStatus | string;
  initiatorUid: string;
  selectedElders: string[];
  bondAmount: number;
  reason: string;
}

export interface EscrowDisputeResolveRequest {
  disputeId?: string;
  escrowId?: string;
  ruling?: DisputeRulingInput;
  elderUid?: string;
  adminAddress?: string;
  payoutToAddress?: string;
  nonce?: string | number;
  contractId?: string;
  amountStroops?: string | number;
}

export interface EscrowDisputePendingQuorumResponse {
  success: true;
  pendingQuorum: true;
  code: "VOTE_RECORDED_PENDING_QUORUM";
  escrowId: string;
  disputeId: string;
  ruling: DisputeRuling;
  votesForConsumer: number;
  votesForMerchant: number;
  quorumRequired: 3;
  message: string;
}

export interface EscrowDisputeSettlementLedger {
  principalEscrowPi: number;
  principalMbzr: number;
  totalLoserBondMbzr: number;
  winnerCompensationMbzr: number;
  totalWinnerCreditMbzr: number;
  elderPoolTotalMbzr: number;
  participatingMajorityElders: number;
  rewardPerElderMbzr: number;
}

export interface EscrowDisputeFinalizedResponse {
  success: true;
  pendingQuorum?: false;
  txHash: string;
  settlementMode: "ON_CHAIN_VERIFIED" | "LEDGER_ONLY";
  escrowId: string;
  disputeId: string;
  ruling: DisputeRuling;
  winningOutcome: "RESOLVED_CONSUMER" | "RESOLVED_MERCHANT";
  escrowStatus: "REFUNDED" | "RELEASED";
  votesForConsumer: number;
  votesForMerchant: number;
  winnerUid: string;
  eligibleVrfElders: string[];
  majorityElderUids: string[];
  settlementLedger: EscrowDisputeSettlementLedger;
}

export type EscrowDisputeResolveResponse =
  | EscrowDisputePendingQuorumResponse
  | EscrowDisputeFinalizedResponse;

// ============================================================================
// 4. Vault Readback & Mutation DTOs (/api/vault)
// ============================================================================

export interface VaultStateRecordDto {
  escrow_id?: string;
  consumer: string;
  provider: string;
  /** Integer stroop string (1 Pi = 10,000,000 stroops) */
  amount: string;
  status: OnChainEscrowStatus | string;
  protocol_version: number;
  token_contract?: string;
  /** Unix timestamp (seconds or CAP-88 ms) string, or null */
  expires_at: string | null;
}

export interface VaultLookupResponse {
  found: true;
  source: "ON_CHAIN" | "DATABASE_PENDING";
  escrowId: string;
  contractId: string;
  vault: VaultStateRecordDto;
}

export interface VaultLockRequest {
  action: "LOCK";
  escrowId: string;
  consumerAddress: string;
  providerAddress: string;
  /** Positive stroop integer string (preferred) or positive number */
  amount: string | number;
  durationSecs?: string | number;
  timelockHours?: number;
  pioneerUid?: string;
  description?: string;
  itemCategory?: string;
  merchantCountry?: string;
  settlementRail?: BridgeSettlementRail;
  kycAnchored?: boolean;
  kycCountryCode?: string;
}

export interface VaultMutationResponse {
  success: true;
  txHash: string;
  status: "LOCKED" | "RELEASED" | "REFUNDED" | "DISPUTED";
  dbSynced: boolean;
  dbSyncWarning?: string;
  settlementRail?: BridgeSettlementRail;
  railGuard?: RailEligibilityDecisionDto;
  result?: Record<string, unknown>;
}

// ============================================================================
// 5. QR Handoff Challenge DTOs (/api/auth/challenge*)
// ============================================================================

export interface QrPaymentChallengeRequest {
  purpose: "PAYMENT";
  amountPi: number;
  memo: string;
  orderId?: string;
  escrowId?: string;
  metadata?: Record<string, unknown>;
  soloHostId?: string;
  nodeId?: string;
}

export interface QrEscrowChallengeRequest {
  purpose: "ESCROW_ACTION";
  escrowId: string;
  action: "LOCK" | "RELEASE" | "REFUND" | "DISPUTE";
  /** Integer stroop decimal string (e.g. "10000000" for 1 Pi) */
  amountStroops: string;
  nonce?: string;
  counterpartyAddress?: string;
  soloHostId?: string;
  nodeId?: string;
}

export interface QrChallengeCreateResponse {
  success: true;
  challengeId: string;
  shortCode: string;
  purpose: QrChallengePurpose;
  status: QrChallengeStatus;
  soloHostId: string | null;
  nodeId: string | null;
  expiresAt: string;
  qrPayload: string;
  payment: {
    orderId: string | null;
    escrowId: string | null;
    amountPi: number | null;
    memo: string | null;
    metadata: Record<string, unknown> | null;
  } | null;
}

export interface QrChallengePollResponse {
  success: true;
  challengeId: string;
  shortCode: string;
  purpose: QrChallengePurpose;
  status: QrChallengeStatus;
  consumed?: boolean;
  alreadyConsumed?: boolean;
  userId?: string | null;
  errorMessage?: string | null;
  expiresAt?: string;
  consumedAt?: string | null;
  escrow?: {
    escrowId: string | null;
    action: string | null;
    amountStroops: string | null;
    nonce: string | null;
    txHash: string | null;
  } | null;
  payment?: {
    amountPi: number | null;
    memo: string | null;
    orderId: string | null;
    escrowId: string | null;
    metadata: Record<string, unknown> | null;
    paymentId: string | null;
    txid: string | null;
  } | null;
  pioneer?: Record<string, unknown> | null;
}

// ============================================================================
// 6. Composite Bridge Inspection & Client Config Types
// ============================================================================

export interface EscrowInspectionSnapshot {
  escrowId: string;
  foundOnVault: boolean;
  vaultSource: "ON_CHAIN" | "DATABASE_PENDING" | "NOT_FOUND";
  contractId: string | null;
  vault: VaultStateRecordDto | null;
  listRecord: EscrowListItem | null;
  effectiveStatus: string;
  isDisputed: boolean;
  dispute: {
    disputeId: string | null;
    disputeStatus: string | null;
    selectedElders: string[];
    votesForConsumer: number;
    votesForMerchant: number;
    bondAmount: number | null;
    consumerClaim: string | null;
  } | null;
}

export interface VerifiedPaymentEscrowResult {
  payment: PiPaymentCompleteResponse;
  escrowDraft: EscrowCreateResponse | null;
  escrowLock: EscrowLockResponse | null;
  escrowId: string;
}

export interface BazaarEscrowBridgeClientConfig {
  /** Base origin of the Bazaar Republic deployment (e.g. "https://bazaarrepublic3496.pinet.com" or "" for same-origin). */
  baseUrl?: string;
  /** Optional Pi OAuth Bearer token (`Pi.authenticate(...).accessToken`) for buyer/party/elder escrow actions. */
  accessToken?: string;
  /** Optional Pioneer UID forwarded via `x-pioneer-uid` (only honored alongside verified auth). */
  pioneerUid?: string;
  /** Optional explicit network hint (`"testnet"` | `"mainnet"`) for `/api/payments/*` routes. */
  network?: BridgeMeshNetwork;
  /** Optional server-only `SYNC_WORKER_SECRET` for server-to-server escrow/vault/A2U & sweep calls. */
  syncWorkerSecret?: string;
  /** Optional server-only `x-mesh-signature` HMAC-SHA256 header for signed server-to-server calls. */
  meshSignature?: string;
  /** Optional server-only `ADMIN_SECRET` forwarded via `x-admin-secret` for A2U dispatch. */
  adminSecret?: string;
  /** Optional multi-tenant B2B Partner credentials for `/api/b2b/v1/escrow*` server-to-server calls. */
  b2bPartner?: B2bPartnerCredentials;
  /** Optional extra headers (for example, `Cookie: bzr_passport=...` on Mainnet server-to-server calls). */
  defaultHeaders?: Record<string, string>;
  /** Custom `fetch` implementation (defaults to global `fetch`). */
  fetchImpl?: typeof fetch;
  /** Request credentials mode (defaults to `"same-origin"` in browsers, omitted on server). */
  credentials?: RequestCredentials;
}

// ============================================================================
// 7. Multi-Tenant B2B Partner Escrow-as-a-Service DTOs (/api/b2b/v1/escrow*)
// ============================================================================

export type B2bPartnerCustodyMode = "HOSTED_HANDOFF" | "ARBITRATION_ONLY";

export type B2bPartnerTransitionAction =
  | "MARK_DELIVERED"
  | "BUYER_RELEASE"
  | "OPEN_DISPUTE"
  | "REFUND_EXPIRED_UNDELIVERED";

export interface B2bPartnerCredentials {
  partnerId: string;
  hmacSecret: string;
}

export interface B2bPartnerPartyDto {
  /** 56-character Pi Mainnet/Testnet Ed25519 public key (`G...`). */
  walletAddress?: string | null;
  /** Verified Pi `@username` handle. */
  piUsername?: string | null;
  /** Optional Partner App local user_uid for correlation. */
  partnerScopedUid?: string | null;
}

export interface B2bPartnerEscrowCreateRequest {
  partnerOrderId: string;
  custodyMode?: B2bPartnerCustodyMode;
  amountPi: number;
  buyer: B2bPartnerPartyDto;
  seller: B2bPartnerPartyDto;
  /** Required in `ARBITRATION_ONLY` mode: 64-hex Pi Horizon TXID proving U2A lock in Partner App Wallet. */
  txid?: string | null;
  timelockHours?: number;
  description?: string;
  merchantCountry?: string;
  buyerCountry?: string;
  itemCategory?: string;
  webhookUrl?: string | null;
}

export interface B2bPartnerEscrowCreateResponse {
  success: true;
  idempotentReplay: boolean;
  network?: BridgeMeshNetwork;
  partnerId: string;
  escrowId: string;
  partnerOrderId: string;
  custodyMode: B2bPartnerCustodyMode;
  status: DbEscrowStatus;
  amountPi: number;
  amountStroops?: string;
  timelockExpiresAt: string;
  hostedHandoffUrl?: string | null;
  fiscalQuote?: {
    jurisdictionCode: string;
    taxLabel: string;
    effectiveTaxRateBps: number;
    merchantTaxReservePi: number;
    effectiveProtocolFeeBps: number;
  } | null;
  webhook?: {
    dispatched: boolean;
    webhookId: string;
  };
}

export interface B2bPartnerEscrowStatusResponse {
  success: true;
  partnerId: string;
  escrow: {
    escrowId: string;
    partnerOrderId: string | null;
    custodyMode: B2bPartnerCustodyMode;
    status: DbEscrowStatus;
    amountPi: number;
    token: string;
    txid: string | null;
    buyerWalletAddress: string | null;
    sellerWalletAddress: string | null;
    timelockExpiresAt: string;
    sellerDeliveredAt: string | null;
    timelockDecision: string;
    remainingInspectionMs: number;
    dispute: {
      status: DisputeRecordStatus;
      votesForConsumer: number;
      votesForMerchant: number;
      reason: string;
    } | null;
  };
}

export interface B2bPartnerEscrowTransitionRequest {
  escrowId?: string;
  partnerOrderId?: string;
  action: B2bPartnerTransitionAction;
  deliveryProof?: string;
  reason?: string;
}

export interface B2bPartnerSettlementVerdictDto {
  escrowId: string;
  partnerId: string;
  partnerOrderId: string | null;
  verdict: "RELEASE_TO_SELLER" | "REFUND_TO_BUYER";
  amountPi: number;
  recipientWalletAddress: string | null;
  issuedAtIso: string;
  signatureHex: string;
}

export interface B2bPartnerEscrowTransitionResponse {
  success: true;
  escrowId: string;
  action: B2bPartnerTransitionAction;
  status: DbEscrowStatus;
  deliveredAt?: string;
  autoReleaseEligibleAt?: string;
  disputeStatus?: DisputeRecordStatus;
  selectedElders?: string[];
  settlementVerdict?: B2bPartnerSettlementVerdictDto;
}
