// Location: models/DistributionBatch.ts
import mongoose, { Schema, Document } from "mongoose";
import {
  isStellarSecretSeed,
  isValidSoloHostNodeId,
  isValidSoloHostUserId,
} from "@/lib/solohost-identity";
import type {
  DistributionBatchStatus,
  DistributionLineItem,
  PayoutAssetCode,
  PayoutAuditEntry,
  PayoutEnvironmentMode,
} from "@/types/solohost-payout";
import { isSandboxEnvironmentConsistent } from "@/types/solohost-payout";

export interface IDistributionBatch extends Document {
  batchId: string;
  idempotencyKey: string;
  epochNumber?: number | null;
  isSandbox: boolean;
  environment: PayoutEnvironmentMode;
  networkPassphrase: string;
  assetCode: PayoutAssetCode;
  status: DistributionBatchStatus;
  totalRecipientCount: number;
  settledRecipientCount: number;
  failedRecipientCount: number;
  totalAmountStroops: string;
  settledAmountStroops: string;
  items: DistributionLineItem[];
  initiatedByUserId: string;
  approvedByUserId?: string | null;
  approvedAt?: Date | null;
  executedAt?: Date | null;
  settledAt?: Date | null;
  ledgerMerkleRoot?: string | null;
  treasurySourceAccount?: string | null;
  auditTrail: PayoutAuditEntry[];
  notes?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const DistributionAuditEntrySchema = new Schema(
  {
    action: { type: String, required: true, trim: true },
    actorUserId: { type: String, required: true, trim: true },
    timestamp: { type: Date, required: true, default: Date.now },
    details: { type: String, default: null },
    proofHash: { type: String, default: null },
  },
  { _id: false }
);

const DistributionLineItemSchema = new Schema(
  {
    lineId: { type: String, required: true, trim: true },
    userId: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      validate: {
        validator: (value: string) => isValidSoloHostUserId(value),
        message: "Line item userId must be a valid canonical BZR-USR-* identifier.",
      },
    },
    pioneerUid: { type: String, default: null, trim: true },
    soloHostId: {
      type: String,
      default: null,
      trim: true,
      validate: {
        validator: (value: string | null | undefined) =>
          !value || isValidSoloHostNodeId(value),
        message: "Line item soloHostId must be a valid SoloHost node identifier.",
      },
    },
    payoutProfileId: { type: String, default: null, trim: true },
    destinationAddress: {
      type: String,
      required: true,
      trim: true,
      validate: {
        validator: (value: string) =>
          Boolean(value && value.trim().length >= 8 && !isStellarSecretSeed(value)),
        message:
          "Line item destinationAddress must be a valid public address, never a secret seed.",
      },
    },
    destinationMemo: { type: String, default: null, trim: true },
    assetCode: {
      type: String,
      enum: ["TEST_PI", "PI", "MBZR"],
      required: true,
    },
    amountStroops: {
      type: String,
      required: true,
      validate: {
        validator: (value: string) => /^\d+$/.test(value),
        message: "amountStroops must be a non-negative integer string.",
      },
    },
    amountFormatted: { type: String, required: true, trim: true },
    isSandbox: { type: Boolean, required: true },
    status: {
      type: String,
      enum: ["PENDING", "QUEUED", "SENT", "CONFIRMED", "FAILED", "SKIPPED"],
      default: "PENDING",
      required: true,
    },
    txHash: { type: String, default: null, trim: true },
    piPaymentId: { type: String, default: null, trim: true },
    settledAt: { type: Date, default: null },
    failureReason: { type: String, default: null },
    idempotencyKey: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const DistributionBatchSchema = new Schema<IDistributionBatch>(
  {
    batchId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    idempotencyKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    epochNumber: {
      type: Number,
      default: null,
    },
    isSandbox: {
      type: Boolean,
      required: true,
      default: true,
    },
    environment: {
      type: String,
      enum: ["SANDBOX", "LIVE"],
      required: true,
      default: "SANDBOX",
    },
    networkPassphrase: {
      type: String,
      required: true,
      default: "Pi Testnet",
      trim: true,
    },
    assetCode: {
      type: String,
      enum: ["TEST_PI", "PI", "MBZR"],
      required: true,
      default: "TEST_PI",
    },
    status: {
      type: String,
      enum: [
        "DRAFT",
        "PENDING_APPROVAL",
        "APPROVED",
        "PROCESSING",
        "PARTIALLY_SETTLED",
        "SETTLED",
        "FAILED",
        "CANCELLED",
      ],
      default: "DRAFT",
      required: true,
    },
    totalRecipientCount: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    settledRecipientCount: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    failedRecipientCount: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    totalAmountStroops: {
      type: String,
      required: true,
      default: "0",
      validate: {
        validator: (value: string) => /^\d+$/.test(value),
        message: "totalAmountStroops must be a non-negative integer string.",
      },
    },
    settledAmountStroops: {
      type: String,
      required: true,
      default: "0",
      validate: {
        validator: (value: string) => /^\d+$/.test(value),
        message: "settledAmountStroops must be a non-negative integer string.",
      },
    },
    items: {
      type: [DistributionLineItemSchema],
      default: [],
    },
    initiatedByUserId: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      validate: {
        validator: (value: string) => isValidSoloHostUserId(value),
        message: "initiatedByUserId must be a valid canonical BZR-USR-* identifier.",
      },
    },
    approvedByUserId: {
      type: String,
      default: null,
      trim: true,
      uppercase: true,
      validate: {
        validator: (value: string | null | undefined) =>
          !value || isValidSoloHostUserId(value),
        message: "approvedByUserId must be null or a valid canonical BZR-USR-* identifier.",
      },
    },
    approvedAt: { type: Date, default: null },
    executedAt: { type: Date, default: null },
    settledAt: { type: Date, default: null },
    ledgerMerkleRoot: { type: String, default: null, trim: true },
    treasurySourceAccount: {
      type: String,
      default: null,
      trim: true,
      validate: {
        validator: (value: string | null | undefined) =>
          !value || !isStellarSecretSeed(value),
        message: "treasurySourceAccount must never store a secret seed.",
      },
    },
    auditTrail: {
      type: [DistributionAuditEntrySchema],
      default: [],
    },
    notes: { type: String, default: null },
  },
  {
    timestamps: true,
    collection: "distributionBatches",
  }
);

DistributionBatchSchema.pre("validate", function (this: any) {
  if (
    !isSandboxEnvironmentConsistent({
      isSandbox: Boolean(this.isSandbox),
      environment: this.environment,
      assetCode: this.assetCode,
    })
  ) {
    throw new Error(
      `DistributionBatch sandbox/live isolation error: isSandbox=${String(
        this.isSandbox
      )}, environment=${this.environment}, assetCode=${this.assetCode}.`
    );
  }

  // Hard isolation: Test-Pi sandbox batches must never mix with live line items or mainnet passphrases
  const passphraseLower = String(this.networkPassphrase || "").toLowerCase();
  if (this.isSandbox && passphraseLower.includes("mainnet")) {
    throw new Error(
      "Sandbox DistributionBatch cannot target a Mainnet networkPassphrase."
    );
  }
  if (!this.isSandbox && passphraseLower.includes("testnet")) {
    throw new Error(
      "Live DistributionBatch cannot target a Testnet networkPassphrase."
    );
  }

  if (Array.isArray(this.items)) {
    for (const item of this.items) {
      if (Boolean(item.isSandbox) !== Boolean(this.isSandbox)) {
        throw new Error(
          `Line item "${item.lineId}" violates sandbox/live isolation (item.isSandbox=${String(
            item.isSandbox
          )} vs batch.isSandbox=${String(this.isSandbox)}).`
        );
      }
      if (item.assetCode !== this.assetCode) {
        throw new Error(
          `Line item "${item.lineId}" assetCode "${item.assetCode}" does not match batch assetCode "${this.assetCode}".`
        );
      }
    }
  }
});

DistributionBatchSchema.index(
  { isSandbox: 1, environment: 1, status: 1, createdAt: -1 },
  { name: "idx_distribution_batch_env_status" }
);
DistributionBatchSchema.index(
  { "items.userId": 1, isSandbox: 1 },
  { name: "idx_distribution_batch_item_user_sandbox" }
);
DistributionBatchSchema.index(
  { epochNumber: 1, isSandbox: 1 },
  { name: "idx_distribution_batch_epoch_sandbox" }
);

export const DistributionBatch =
  mongoose.models.DistributionBatch ||
  mongoose.model<IDistributionBatch>(
    "DistributionBatch",
    DistributionBatchSchema
  );

export default DistributionBatch;
