// Location: models/InAppNotification.ts
import mongoose, { Schema, Document, Model } from "mongoose";

export type NotificationEventType =
  | "ORDER_LOCKED"
  | "SELLER_DELIVERED"
  | "INSPECTION_WINDOW_CLOSING"
  | "DISPUTE_OPENED"
  | "SELLER_DISPUTE_RESPONSE"
  | "DISPUTE_QUORUM_READY"
  | "ESCROW_RELEASED"
  | "ESCROW_REFUNDED"
  | "ORDER_MESSAGE"
  | "VERIFIED_REVIEW"
  | "GOVERNANCE_ALERT"
  | "SYSTEM";

export interface IInAppNotification extends Document {
  recipientUid: string;
  type: NotificationEventType;
  title: string;
  body: string;
  subroute: string;
  escrowId?: string;
  readAt?: Date | null;
  createdAt: Date;
}

const InAppNotificationSchema = new Schema<IInAppNotification>(
  {
    recipientUid: { type: String, required: true, index: true },
    type: {
      type: String,
      enum: [
        "ORDER_LOCKED",
        "SELLER_DELIVERED",
        "INSPECTION_WINDOW_CLOSING",
        "DISPUTE_OPENED",
        "SELLER_DISPUTE_RESPONSE",
        "DISPUTE_QUORUM_READY",
        "ESCROW_RELEASED",
        "ESCROW_REFUNDED",
        "ORDER_MESSAGE",
        "VERIFIED_REVIEW",
        "GOVERNANCE_ALERT",
        "SYSTEM",
      ],
      default: "SYSTEM",
    },
    title: { type: String, required: true, maxlength: 140 },
    body: { type: String, required: true, maxlength: 360 },
    subroute: { type: String, default: "/dashboard" },
    escrowId: { type: String, default: "" },
    readAt: { type: Date, default: null },
  },
  { timestamps: true }
);

InAppNotificationSchema.index({ recipientUid: 1, createdAt: -1 });

export const InAppNotification: Model<IInAppNotification> =
  mongoose.models.InAppNotification ||
  mongoose.model<IInAppNotification>(
    "InAppNotification",
    InAppNotificationSchema
  );
