// Location: models/SoloHostUserBinding.ts
import mongoose, { Schema, Document } from "mongoose";
import {
  isValidSoloHostNodeId,
  isValidSoloHostUserId,
} from "@/lib/solohost-identity";
import type {
  PayoutEnvironmentMode,
  SoloHostBindingStatus,
} from "@/types/solohost-payout";

export interface ISoloHostUserBinding extends Document {
  userId: string;
  pioneerUid: string;
  username?: string | null;
  soloHostId: string;
  nodeId: string;
  nodeLabel: string;
  runtime?: string | null;
  status: SoloHostBindingStatus;
  isPrimaryHost: boolean;
  isSandbox: boolean;
  environment: PayoutEnvironmentMode;
  verifiedAt?: Date | null;
  lastSeenAt?: Date | null;
  revokedAt?: Date | null;
  revokedReason?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const SoloHostUserBindingSchema = new Schema<ISoloHostUserBinding>(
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
    username: {
      type: String,
      default: null,
      trim: true,
    },
    soloHostId: {
      type: String,
      required: true,
      trim: true,
      validate: {
        validator: (value: string) => isValidSoloHostNodeId(value),
        message:
          "soloHostId must be a valid non-unassigned SoloHost node identifier.",
      },
    },
    nodeId: {
      type: String,
      required: true,
      trim: true,
      validate: {
        validator: (value: string) => isValidSoloHostNodeId(value),
        message:
          "nodeId must be a valid non-unassigned SoloHost node identifier.",
      },
    },
    nodeLabel: {
      type: String,
      required: true,
      trim: true,
    },
    runtime: {
      type: String,
      default: "SOLOHOST",
      trim: true,
    },
    status: {
      type: String,
      enum: ["PENDING_VERIFICATION", "ACTIVE", "SUSPENDED", "REVOKED"],
      default: "PENDING_VERIFICATION",
    },
    isPrimaryHost: {
      type: Boolean,
      default: false,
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
    verifiedAt: {
      type: Date,
      default: null,
    },
    lastSeenAt: {
      type: Date,
      default: Date.now,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    revokedReason: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: "soloHostUsers",
  }
);

SoloHostUserBindingSchema.pre("validate", function (this: any) {
  if (!this.nodeId && this.soloHostId) {
    this.nodeId = this.soloHostId;
  } else if (!this.soloHostId && this.nodeId) {
    this.soloHostId = this.nodeId;
  }
  const expectedEnv: PayoutEnvironmentMode = this.isSandbox ? "SANDBOX" : "LIVE";
  if (this.environment !== expectedEnv) {
    throw new Error(
      `SoloHostUserBinding environment "${this.environment}" does not match isSandbox=${String(
        this.isSandbox
      )}.`
    );
  }
});

SoloHostUserBindingSchema.index(
  { userId: 1, soloHostId: 1, isSandbox: 1 },
  { unique: true, name: "idx_solohost_user_host_sandbox_unique" }
);
SoloHostUserBindingSchema.index(
  { userId: 1, status: 1 },
  { name: "idx_solohost_user_status" }
);
SoloHostUserBindingSchema.index(
  { soloHostId: 1, status: 1 },
  { name: "idx_solohost_node_status" }
);
SoloHostUserBindingSchema.index(
  { pioneerUid: 1, isSandbox: 1 },
  { name: "idx_solohost_pioneer_sandbox" }
);

export const SoloHostUserBinding =
  mongoose.models.SoloHostUserBinding ||
  mongoose.model<ISoloHostUserBinding>(
    "SoloHostUserBinding",
    SoloHostUserBindingSchema
  );

export default SoloHostUserBinding;
