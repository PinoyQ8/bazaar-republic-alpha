// Location: models/OrderMessage.ts
import mongoose, { Schema, Document, Model } from "mongoose";

export interface IOrderMessage extends Document {
  escrowId: string;
  senderUid: string;
  senderUsername: string;
  senderRole: "BUYER" | "SELLER";
  body: string;
  evidenceImageUrl?: string;
  createdAt: Date;
}

const OrderMessageSchema = new Schema<IOrderMessage>(
  {
    escrowId: { type: String, required: true, index: true },
    senderUid: { type: String, required: true, index: true },
    senderUsername: { type: String, default: "" },
    senderRole: {
      type: String,
      enum: ["BUYER", "SELLER"],
      required: true,
    },
    body: { type: String, required: true, maxlength: 800 },
    evidenceImageUrl: { type: String, default: "" },
  },
  { timestamps: true }
);

OrderMessageSchema.index({ escrowId: 1, createdAt: 1 });

export const OrderMessage: Model<IOrderMessage> =
  mongoose.models.OrderMessage ||
  mongoose.model<IOrderMessage>("OrderMessage", OrderMessageSchema);
