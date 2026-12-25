// Location: components/orders/OrderMessagingAndReviewPanel.tsx
"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Camera,
  CheckCircle2,
  Eye,
  MessageSquare,
  RefreshCw,
  Send,
  Star,
  X,
} from "lucide-react";
import { compressImageFileToDataUri } from "@/lib/marketplace/clientImageCompress";

interface OrderMessageItem {
  id: string;
  escrowId: string;
  senderUid: string;
  senderUsername: string;
  senderRole: "BUYER" | "SELLER";
  body: string;
  evidenceImageUrl: string;
  createdAt: string;
}

interface VerifiedReviewItem {
  id: string;
  escrowId: string;
  buyerUsername: string;
  rating: number;
  comment: string;
  amountPi: number;
  createdAt: string;
}

export interface OrderMessagingAndReviewPanelProps {
  orderId: string;
}

export default function OrderMessagingAndReviewPanel({
  orderId,
}: OrderMessagingAndReviewPanelProps) {
  const [messages, setMessages] = useState<OrderMessageItem[]>([]);
  const [escrowStatus, setEscrowStatus] = useState<string>("");
  const [accessRole, setAccessRole] = useState<string>("");
  const [canWrite, setCanWrite] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Composer state
  const [draftBody, setDraftBody] = useState("");
  const [evidenceImageUrl, setEvidenceImageUrl] = useState("");
  const [sending, setSending] = useState(false);

  // Verified Review state
  const [existingReview, setExistingReview] = useState<VerifiedReviewItem | null>(null);
  const [rating, setRating] = useState<number>(5);
  const [reviewComment, setReviewComment] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewMsg, setReviewMsg] = useState<string | null>(null);

  const loadOrderData = useCallback(async () => {
    if (!orderId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [msgRes, revRes] = await Promise.all([
        fetch(`/api/orders/${encodeURIComponent(orderId)}/messages`, {
          cache: "no-store",
          credentials: "include",
        }),
        fetch(
          `/api/marketplace/reviews?escrowId=${encodeURIComponent(orderId)}`,
          { cache: "no-store", credentials: "include" }
        ),
      ]);

      const msgData = await msgRes.json().catch(() => null);
      if (msgRes.ok && msgData?.success) {
        setMessages(Array.isArray(msgData.messages) ? msgData.messages : []);
        setEscrowStatus(String(msgData.escrowStatus || "").toUpperCase());
        setAccessRole(String(msgData.accessRole || ""));
        setCanWrite(Boolean(msgData.canWrite));
      } else if (msgRes.status === 401 || msgRes.status === 403) {
        setErrorMsg(
          msgData?.message ||
            "Sign in as the order buyer, seller, or assigned 5-Elder juror to access order messaging."
        );
      }

      const revData = await revRes.json().catch(() => null);
      if (revRes.ok && revData?.success && Array.isArray(revData.reviews) && revData.reviews.length > 0) {
        setExistingReview(revData.reviews[0]);
      }
    } catch {
      setErrorMsg("Unable to load order conversation right now.");
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    void loadOrderData();
  }, [loadOrderData]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    const compressed = await compressImageFileToDataUri(file);
    if (!compressed.ok) {
      setErrorMsg(compressed.error);
      return;
    }
    setEvidenceImageUrl(compressed.dataUri);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftBody.trim() || sending) return;
    setSending(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/orders/${encodeURIComponent(orderId)}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            body: draftBody.trim(),
            evidenceImageUrl: evidenceImageUrl.trim(),
          }),
        }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || data?.message || "Message failed to send.");
        return;
      }
      setMessages((prev) => [...prev, data.message]);
      setDraftBody("");
      setEvidenceImageUrl("");
    } catch {
      setErrorMsg("Network error sending order message.");
    } finally {
      setSending(false);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingReview) return;
    setSubmittingReview(true);
    setReviewMsg(null);
    try {
      const res = await fetch("/api/marketplace/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          escrowId: orderId,
          rating,
          comment: reviewComment.trim(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setReviewMsg(data?.error || "Could not submit review.");
        return;
      }
      setExistingReview(data.review);
      setReviewComment("");
      setReviewMsg("Verified post-escrow review recorded!");
    } catch {
      setReviewMsg("Network error submitting review.");
    } finally {
      setSubmittingReview(false);
    }
  };

  return (
    <section className="space-y-4">
      {/* 1. Order-Scoped Buyer <-> Seller Messaging & Evidence */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
          <div className="flex items-center gap-1.5 font-mono text-xs font-bold uppercase text-cyan-300">
            <MessageSquare className="w-4 h-4 shrink-0" />
            <span>Order Messaging &amp; Delivery Evidence</span>
          </div>
          <div className="flex items-center gap-1.5">
            {accessRole === "ELDER_READONLY" && (
              <span className="inline-flex items-center gap-1 rounded-md border border-amber-700/70 bg-amber-950/40 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                <Eye className="w-3 h-3" />
                <span>5-Elder Read-Only</span>
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadOrderData()}
              aria-label="Refresh order messages"
              className="min-h-8 min-w-8 inline-flex items-center justify-center rounded-lg border border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-100 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-amber-800/70 bg-amber-950/30 px-3 py-2 text-xs font-mono text-amber-200">
            {errorMsg}
          </div>
        )}

        <div className="space-y-2 max-h-80 overflow-y-auto">
          {messages.length === 0 && !loading && !errorMsg && (
            <p className="text-xs font-mono text-slate-500 text-center py-4">
              No messages yet. Coordinate delivery handoff or attach proof-of-delivery photos here.
            </p>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`rounded-xl border p-3 space-y-1.5 text-xs ${
                msg.senderRole === "SELLER"
                  ? "border-cyan-800/60 bg-cyan-950/20"
                  : "border-emerald-800/60 bg-emerald-950/20"
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                <span className="font-bold text-slate-200">
                  {msg.senderRole} · {msg.senderUsername}
                </span>
                <span className="text-slate-500">
                  {new Date(msg.createdAt).toLocaleString()}
                </span>
              </div>
              <p className="text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
                {msg.body}
              </p>
              {msg.evidenceImageUrl && (
                <img
                  src={msg.evidenceImageUrl}
                  alt="Order delivery evidence"
                  className="mt-1.5 max-h-48 w-auto rounded-lg border border-slate-700 object-contain"
                />
              )}
            </div>
          ))}
        </div>

        {canWrite && (
          <form onSubmit={handleSendMessage} className="space-y-2 pt-2 border-t border-slate-800">
            <textarea
              rows={2}
              value={draftBody}
              onChange={(e) => setDraftBody(e.target.value)}
              maxLength={800}
              placeholder="Write delivery instructions, receipt number, or dispute clarification..."
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />

            {evidenceImageUrl && (
              <div className="relative inline-block">
                <img
                  src={evidenceImageUrl}
                  alt="Attached evidence preview"
                  className="h-20 w-auto rounded-lg border border-cyan-700/70 object-cover"
                />
                <button
                  type="button"
                  onClick={() => setEvidenceImageUrl("")}
                  aria-label="Remove attached photo"
                  className="absolute -top-2 -end-2 h-6 w-6 rounded-full bg-rose-600 text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="min-h-10 px-3 rounded-xl border border-slate-700 bg-slate-950 text-slate-300 hover:border-cyan-600 text-xs font-mono inline-flex items-center gap-1.5 cursor-pointer">
                <Camera className="w-3.5 h-3.5 text-cyan-400" />
                <span>Attach Photo</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
              </label>

              <button
                type="submit"
                disabled={sending || !draftBody.trim()}
                className="min-h-10 px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-mono text-xs font-bold uppercase inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{sending ? "Sending..." : "Send Message"}</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* 2. Verified Post-Escrow Review (Unlocks ONLY once escrow is RELEASED) */}
      {(existingReview || (escrowStatus === "RELEASED" && accessRole === "BUYER")) && (
        <div className="rounded-2xl border border-emerald-900/60 bg-slate-900 p-4 space-y-3">
          <div className="flex items-center gap-1.5 font-mono text-xs font-bold uppercase text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Verified Post-Escrow Seller Review</span>
          </div>

          {existingReview ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1.5 text-xs">
              <div className="flex items-center gap-1 text-amber-400">
                {Array.from({ length: 5 }).map((_, idx) => (
                  <Star
                    key={idx}
                    className={`w-4 h-4 ${
                      idx < existingReview.rating
                        ? "fill-amber-400 text-amber-400"
                        : "text-slate-700"
                    }`}
                  />
                ))}
                <span className="ms-1.5 font-mono text-[11px] text-slate-300">
                  {existingReview.rating}/5 · Verified Escrow Buyer
                </span>
              </div>
              {existingReview.comment && (
                <p className="text-slate-300 leading-relaxed">
                  {existingReview.comment}
                </p>
              )}
            </div>
          ) : (
            <form onSubmit={handleSubmitReview} className="space-y-2.5">
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    aria-label={`Rate ${star} stars`}
                    aria-pressed={rating === star}
                    className="min-h-10 min-w-10 inline-flex items-center justify-center rounded-lg border border-slate-800 bg-slate-950 cursor-pointer"
                  >
                    <Star
                      className={`w-5 h-5 ${
                        star <= rating
                          ? "fill-amber-400 text-amber-400"
                          : "text-slate-600"
                      }`}
                    />
                  </button>
                ))}
              </div>

              <textarea
                rows={2}
                maxLength={500}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder="Share your fulfillment experience (unlocked only after verified Pi escrow release)..."
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />

              {reviewMsg && (
                <p className="text-xs font-mono text-emerald-300">{reviewMsg}</p>
              )}

              <button
                type="submit"
                disabled={submittingReview}
                className="w-full min-h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-mono text-xs font-bold uppercase cursor-pointer"
              >
                {submittingReview ? "Recording Review..." : "Submit Verified Review"}
              </button>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
