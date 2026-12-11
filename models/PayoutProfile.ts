// Location: models/PayoutProfile.ts
import mongoose, { Schema, Document } from "mongoose";
import {
  isStellarSecretSeed,
  isValidSoloHostNodeId,
  isValidSoloHostUserId,
} from "@/lib/solohost-identity";
import type {
  PayoutAssetCode,
  PayoutAuditEntry,
  PayoutDestinationType,
  PayoutEnvironmentMode,
  PayoutVerificationStatus,
} from "@/types/solohost-payout";
import { isSandboxEnvironmentConsistent } from "@/types/solohost-payout";

export interface IPayoutProfile extends Document {
  userId: string;
  pioneerUid: string;
  soloHostId?: string | null;
  destinationType: PayoutDestinationType;
  payoutAddress: string;
  payoutMemo?: string | null;
  assetCode: PayoutAssetCode;
  isSandbox: boolean;
  environment: PayoutEnvironmentMode;
  verificationStatus: PayoutVerificationStatus;
  isPayoutEligible: boolean;
  verifiedByUserId?: string | null;
  verifiedAt?: Date | null;
  verificationProofHash?: string | null;
  minPayoutThresholdStroops: string;
  frozenReason?: string | null;
  auditTrail: PayoutAuditEntry[];
  createdAt: Date;
  updatedAt: Date;
}

const PayoutAuditEntrySchema = new Schema(
  {
    action: { type: String, required: true, trim: true },
    actorUserId: { type: String, required: true, trim: true },
    timestamp: { type: Date, required: true, default: Date.now },
    details: { type: String, default: null },
    proofHash: { type: String, default: null },
  },
  { _id: false }
);

const PayoutProfileSchema = new Schema<IPayoutProfile>(
  {
    userId: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      validate: {
        validator: (value: string) => isValidSoloHostUserId(value),
        message: "userId must be a valid canonical BZR-USR-* identifier.",
      },
    },
    pioneerUid: {
      type: String,
      required: true,
      trim: true,
    },
    soloHostId: {
      type: String,
      default: null,
      trim: true,
      validate: {
        validator: (value: string | null | undefined) =>
          !value || isValidSoloHostNodeId(value),
        message:
          "soloHostId must be null or a valid SoloHost node identifier (never a userId).",
      },
    },
    destinationType: {
      type: String,
      enum: ["PI_WALLET", "STELLAR_ADDRESS", "SOROBAN_VAULT"],
      default: "PI_WALLET",
      required: true,
    },
    payoutAddress: {
      type: String,
      required: true,
      trim: true,
      validate: {
        validator: (value: string) =>
          Boolean(value && value.trim().length >= 8 && !isStellarSecretSeed(value)),
        message:
          "payoutAddress must be a valid public destination address and never a secret seed.",
      },
    },
    payoutMemo: {
      type: String,
      default: null,
      trim: true,
    },
    assetCode: {
      type: String,
      enum: ["TEST_PI", "PI", "MBZR"],
      required: true,
      default: "TEST_PI",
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
    verificationStatus: {
      type: String,
      enum: ["UNVERIFIED", "PENDING", "VERIFIED", "SUSPENDED", "REVOKED"],
      default: "UNVERIFIED",
      required: true,
    },
    isPayoutEligible: {
      type: Boolean,
      default: false,
      required: true,
    },
    verifiedByUserId: {
      type: String,
      default: null,
      trim: true,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    verificationProofHash: {
      type: String,
      default: null,
      trim: true,
    },
    minPayoutThresholdStroops: {
      type: String,
      required: true,
      default: "10000000", // 1.0 Pi / Test-Pi in 10^7 stroops
      validate: {
        validator: (value: string) => /^\d+$/.test(value),
        message: "minPayoutThresholdStroops must be a non-negative integer string.",
      },
    },
    frozenReason: {
      type: String,
      default: null,
    },
    auditTrail: {
      type: [PayoutAuditEntrySchema],
      default: [],
    },
  },
  {
    timestamps: true,
    collection: "payoutProfiles",
  }
);

PayoutProfileSchema.pre("validate", function (this: any) {
  if (
    !isSandboxEnvironmentConsistent({
      isSandbox: Boolean(this.isSandbox),
      environment: this.environment,
      assetCode: this.assetCode,
    })
  ) {
    throw new Error(
      `PayoutProfile sandbox/live isolation error: isSandbox=${String(
        this.isSandbox
      )}, environment=${this.environment}, assetCode=${this.assetCode}.`
    );
  }
  // Never allow unverified/revoked/suspended profiles to remain payout-eligible
  if (this.verificationStatus !== "VERIFIED" && this.isPayoutEligible) {
    this.isPayoutEligible = false;
  }
});

PayoutProfileSchema.index(
  { userId: 1, isSandbox: 1 },
  { unique: true, name: "idx_payout_profile_user_sandbox_unique" }
);
PayoutProfileSchema.index(
  { pioneerUid: 1, isSandbox: 1 },
  { name: "idx_payout_profile_pioneer_sandbox" }
);
PayoutProfileSchema.index(
  { isSandbox: 1, environment: 1, verificationStatus: 1, isPayoutEligible: 1 },
  { name: "idx_payout_profile_eligibility_isolation" }
);

export const PayoutProfile =
  mongoose.models.PayoutProfile ||
  mongoose.model<IPayoutProfile>("PayoutProfile", PayoutProfileSchema);

export default PayoutProfile;
