// Location: models/VerifiedReview.ts
import mongoose, { Schema, Document, Model } from "mongoose";

export interface IVerifiedReview extends Document {
  escrowId: string;
  sellerUid: string;
  buyerUid: string;
  buyerUsername: string;
  rating: number; // 1..5 integer
  comment: string;
  amountPi: number;
  createdAt: Date;
}

const VerifiedReviewSchema = new Schema<IVerifiedReview>(
  {
    escrowId: { type: String, required: true, unique: true, index: true },
    sellerUid: { type: String, required: true, index: true },
    buyerUid: { type: String, required: true, index: true },
    buyerUsername: { type: String, default: "" },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, default: "", maxlength: 500 },
    amountPi: { type: Number, default: 0 },
  },
  { timestamps: true }
);

VerifiedReviewSchema.index({ sellerUid: 1, createdAt: -1 });

export const VerifiedReview: Model<IVerifiedReview> =
  mongoose.models.VerifiedReview ||
  mongoose.model<IVerifiedReview>("VerifiedReview", VerifiedReviewSchema);
