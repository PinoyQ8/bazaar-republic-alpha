// Location: types/solohost-payout.ts

export type PayoutEnvironmentMode = "SANDBOX" | "LIVE";

export type PayoutAssetCode = "TEST_PI" | "PI" | "MBZR";

export type SoloHostBindingStatus =
  | "PENDING_VERIFICATION"
  | "ACTIVE"
  | "SUSPENDED"
  | "REVOKED";

export type PayoutDestinationType =
  | "PI_WALLET"
  | "STELLAR_ADDRESS"
  | "SOROBAN_VAULT";

export type PayoutVerificationStatus =
  | "UNVERIFIED"
  | "PENDING"
  | "VERIFIED"
  | "SUSPENDED"
  | "REVOKED";

export type DistributionBatchStatus =
  | "DRAFT"
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "PROCESSING"
  | "PARTIALLY_SETTLED"
  | "SETTLED"
  | "FAILED"
  | "CANCELLED";

export type DistributionLineItemStatus =
  | "PENDING"
  | "QUEUED"
  | "SENT"
  | "CONFIRMED"
  | "FAILED"
  | "SKIPPED";

export interface PayoutAuditEntry {
  action: string;
  actorUserId: string;
  timestamp: Date | string;
  details?: string | null;
  proofHash?: string | null;
}

/**
 * MongoDB collection: `soloHostUsers`
 * Links a canonical SoloHost User ID (`BZR-USR-...`) to a distinct SoloHost runtime
 * identity (`soloHostId` / `nodeId` + `nodeLabel`) without conflating the two.
 */
export interface SoloHostUserBinding {
  id?: string;
  /** Canonical SoloHost User ID (`BZR-USR-...`) */
  userId: string;
  /** Server-verified Pi Network UID */
  pioneerUid: string;
  username?: string | null;
  /** Canonical SoloHost runtime identifier (e.g., Node-001-X570-Taichi, BZR-SH-...) */
  soloHostId: string;
  /** Fleet nodeId alias matching soloHostId */
  nodeId: string;
  /** Human-readable node label (e.g., Command Center - X570) */
  nodeLabel: string;
  runtime?: string | null;
  status: SoloHostBindingStatus;
  isPrimaryHost: boolean;
  /** Explicit sandbox vs. live isolation flag */
  isSandbox: boolean;
  environment: PayoutEnvironmentMode;
  verifiedAt?: Date | string | null;
  lastSeenAt?: Date | string | null;
  revokedAt?: Date | string | null;
  revokedReason?: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

/**
 * MongoDB collection: `payoutProfiles`
 * Centralized payment-distribution profile keyed by canonical `userId` (`BZR-USR-...`)
 * and strictly isolated by `isSandbox` (`SANDBOX` vs. `LIVE`).
 */
export interface PayoutProfile {
  id?: string;
  /** Canonical SoloHost User ID (`BZR-USR-...`) */
  userId: string;
  /** Server-verified Pi Network UID */
  pioneerUid: string;
  /** Optional bound SoloHost runtime ID (tracked separately from userId) */
  soloHostId?: string | null;
  destinationType: PayoutDestinationType;
  /** Verified public payout destination address (never a secret seed) */
  payoutAddress: string;
  payoutMemo?: string | null;
  assetCode: PayoutAssetCode;
  /** Explicit sandbox vs. live flag — Test-Pi sandbox profiles never mix with live runs */
  isSandbox: boolean;
  environment: PayoutEnvironmentMode;
  verificationStatus: PayoutVerificationStatus;
  /** Must only be set true via server-verified binding/KYC/destination checks */
  isPayoutEligible: boolean;
  verifiedByUserId?: string | null;
  verifiedAt?: Date | string | null;
  verificationProofHash?: string | null;
  /** Minimum payout threshold in exact BigInt stroop decimal string (10^7 stroops = 1 Pi) */
  minPayoutThresholdStroops: string;
  frozenReason?: string | null;
  auditTrail: PayoutAuditEntry[];
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface DistributionLineItem {
  lineId: string;
  /** Canonical SoloHost User ID (`BZR-USR-...`) */
  userId: string;
  pioneerUid?: string | null;
  soloHostId?: string | null;
  payoutProfileId?: string | null;
  destinationAddress: string;
  destinationMemo?: string | null;
  assetCode: PayoutAssetCode;
  /** Exact BigInt stroop / subunit decimal string */
  amountStroops: string;
  amountFormatted: string;
  /** Must strictly match the parent DistributionBatch.isSandbox flag */
  isSandbox: boolean;
  status: DistributionLineItemStatus;
  txHash?: string | null;
  piPaymentId?: string | null;
  settledAt?: Date | string | null;
  failureReason?: string | null;
  idempotencyKey: string;
}

/**
 * MongoDB collection: `distributionBatches`
 * Centralized payout run ledger keyed by `batchId` / `idempotencyKey` with per-userId
 * line items, audit metadata, and hard sandbox-vs-live isolation.
 */
export interface DistributionBatch {
  id?: string;
  batchId: string;
  idempotencyKey: string;
  epochNumber?: number | null;
  /** Explicit sandbox vs. live isolation flag — prevents Test-Pi from mixing with live runs */
  isSandbox: boolean;
  environment: PayoutEnvironmentMode;
  networkPassphrase: string;
  assetCode: PayoutAssetCode;
  status: DistributionBatchStatus;
  totalRecipientCount: number;
  settledRecipientCount: number;
  failedRecipientCount: number;
  /** Exact BigInt stroop / subunit decimal string */
  totalAmountStroops: string;
  settledAmountStroops: string;
  items: DistributionLineItem[];
  initiatedByUserId: string;
  approvedByUserId?: string | null;
  approvedAt?: Date | string | null;
  executedAt?: Date | string | null;
  settledAt?: Date | string | null;
  ledgerMerkleRoot?: string | null;
  treasurySourceAccount?: string | null;
  auditTrail: PayoutAuditEntry[];
  notes?: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export function expectedEnvironmentForSandbox(
  isSandbox: boolean
): PayoutEnvironmentMode {
  return isSandbox ? "SANDBOX" : "LIVE";
}

export function isSandboxEnvironmentConsistent(record: {
  isSandbox: boolean;
  environment: PayoutEnvironmentMode;
  assetCode?: PayoutAssetCode;
}): boolean {
  if (record.environment !== expectedEnvironmentForSandbox(record.isSandbox)) {
    return false;
  }
  if (record.assetCode) {
    if (record.isSandbox && record.assetCode === "PI") {
      return false;
    }
    if (!record.isSandbox && record.assetCode === "TEST_PI") {
      return false;
    }
  }
  return true;
}

/**
 * Verifies that a payout profile is strictly eligible for inclusion in a distribution batch
 * with hard sandbox-vs-live isolation.
 */
export function isPayoutProfileEligibleForBatch(
  profile: Pick<
    PayoutProfile,
    | "userId"
    | "isSandbox"
    | "environment"
    | "assetCode"
    | "verificationStatus"
    | "isPayoutEligible"
    | "payoutAddress"
  >,
  batch: Pick<DistributionBatch, "isSandbox" | "environment" | "assetCode">
): { eligible: boolean; reason?: string } {
  if (!isSandboxEnvironmentConsistent(batch)) {
    return {
      eligible: false,
      reason: "BATCH_SANDBOX_ENVIRONMENT_MISMATCH",
    };
  }
  if (!isSandboxEnvironmentConsistent(profile)) {
    return {
      eligible: false,
      reason: "PROFILE_SANDBOX_ENVIRONMENT_MISMATCH",
    };
  }
  if (
    profile.isSandbox !== batch.isSandbox ||
    profile.environment !== batch.environment
  ) {
    return {
      eligible: false,
      reason: "SANDBOX_LIVE_ISOLATION_VIOLATION",
    };
  }
  if (profile.assetCode !== batch.assetCode) {
    return {
      eligible: false,
      reason: "PAYOUT_ASSET_MISMATCH",
    };
  }
  if (
    profile.verificationStatus !== "VERIFIED" ||
    !profile.isPayoutEligible
  ) {
    return {
      eligible: false,
      reason: "PAYOUT_PROFILE_NOT_VERIFIED_OR_INELIGIBLE",
    };
  }
  if (!profile.payoutAddress || !profile.payoutAddress.trim()) {
    return {
      eligible: false,
      reason: "MISSING_PAYOUT_DESTINATION",
    };
  }
  return { eligible: true };
}
