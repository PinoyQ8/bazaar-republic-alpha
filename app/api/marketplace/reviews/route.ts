// Location: app/api/marketplace/reviews/route.ts
// Verified Post-Escrow Reviews API:
//  - GET  ?sellerUid=... or ?escrowId=... -> public verified seller rating summary & reviews
//  - POST { escrowId, rating, comment }   -> strictly unlocked ONLY for the buyer of a RELEASED escrow (1 per order)

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import dbConnect from "@/lib/dbConnect";
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { verifyEscrowCaller, isBuyerOrSteward } from "@/lib/escrow/escrowAuth";
import { tryNormalizeEscrowSymbol } from "@/lib/soroban-config";
import {
  computeSellerRatingSummary,
  validateVerifiedReviewInput,
} from "@/lib/marketplace/commerceGuards";
import { VerifiedReview } from "@/models/VerifiedReview";
import { InAppNotification } from "@/models/InAppNotification";
import {
  enforceRateLimitResponse,
  RATE_LIMIT_POLICIES,
} from "@/lib/security/rateLimit";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const sellerUid = (searchParams.get("sellerUid") || "").trim();
    const escrowId = (searchParams.get("escrowId") || "").trim();

    if (!sellerUid && !escrowId) {
      return NextResponse.json(
        {
          success: false,
          error: "MISSING_FILTER: Provide sellerUid or escrowId.",
        },
        { status: 400 }
      );
    }

    await dbConnect();
    const query = escrowId ? { escrowId } : { sellerUid };
    const docs = await VerifiedReview.find(query)
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    const summary = computeSellerRatingSummary(
      docs.map((d: any) => Number(d.rating))
    );

    return NextResponse.json({
      success: true,
      summary,
      reviews: docs.map((d: any) => ({
        id: String(d._id),
        escrowId: d.escrowId,
        sellerUid: d.sellerUid,
        buyerUsername: d.buyerUsername || "Verified Pioneer",
        rating: d.rating,
        comment: d.comment || "",
        amountPi: d.amountPi || 0,
        createdAt: d.createdAt,
      })),
    });
  } catch (err: unknown) {
    console.error("[GET /api/marketplace/reviews]:", err);
    return NextResponse.json(
      {
        success: false,
        error: "REVIEWS_FETCH_ERROR",
        message: err instanceof Error ? err.message : "Failed to load reviews.",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  const rateLimited = await enforceRateLimitResponse(
    req,
    RATE_LIMIT_POLICIES.verifiedReview
  );
  if (rateLimited) return rateLimited;

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const rawEscrowId = String(body?.escrowId || "").trim();
    if (!rawEscrowId) {
      return NextResponse.json(
        { success: false, error: "MISSING_ESCROW_ID" },
        { status: 400 }
      );
    }

    const authRes = await verifyEscrowCaller(req, body);
    if (!authRes.ok) {
      return NextResponse.json(
        { success: false, error: authRes.error },
        { status: authRes.status }
      );
    }
    const { caller } = authRes;

    const db = prisma as any;
    const normalized = tryNormalizeEscrowSymbol(rawEscrowId);
    const matchIds = Array.from(
      new Set([rawEscrowId, ...(normalized ? [normalized] : [])])
    );

    const escrow = db?.escrowLock
      ? await db.escrowLock
          .findFirst({
            where: { escrowId: { in: matchIds } },
            include: { provider: true },
          })
          .catch(() => null)
      : null;

    if (!escrow) {
      return NextResponse.json(
        { success: false, error: "ESCROW_NOT_FOUND" },
        { status: 404 }
      );
    }

    const isBuyer = isBuyerOrSteward(
      { ...caller, isSteward: false },
      { dbConsumerUid: escrow.consumerUid }
    );

    await dbConnect();
    const existingReview = await VerifiedReview.findOne({
      escrowId: escrow.escrowId,
    }).lean();

    const check = validateVerifiedReviewInput({
      escrowStatus: escrow.status,
      isBuyer,
      alreadyReviewed: Boolean(existingReview),
      rating: body?.rating,
      comment: body?.comment,
    });

    if (!check.ok) {
      return NextResponse.json(
        { success: false, error: check.error },
        { status: check.status }
      );
    }

    const sellerUid = String(
      escrow.provider?.providerUid || escrow.providerId || "UNKNOWN_SELLER"
    ).trim();

    const created = await VerifiedReview.create({
      escrowId: escrow.escrowId,
      sellerUid,
      buyerUid: caller.uid,
      buyerUsername: caller.username || caller.uid,
      rating: check.rating,
      comment: check.comment,
      amountPi: Number(escrow.amount || 0),
    });

    if (sellerUid && sellerUid !== "UNKNOWN_SELLER" && sellerUid !== caller.uid) {
      await InAppNotification.create({
        recipientUid: sellerUid,
        type: "VERIFIED_REVIEW",
        title: `New ${check.rating}★ Verified Review on ${escrow.escrowId}`,
        body: check.comment
          ? `"${check.comment.slice(0, 140)}"`
          : `Buyer left a ${check.rating}-star verified post-escrow rating.`,
        subroute: `/orders/${encodeURIComponent(escrow.escrowId)}`,
        escrowId: escrow.escrowId,
      }).catch(() => null);
    }

    return NextResponse.json(
      {
        success: true,
        review: {
          id: String(created._id),
          escrowId: created.escrowId,
          sellerUid: created.sellerUid,
          buyerUsername: created.buyerUsername,
          rating: created.rating,
          comment: created.comment,
          amountPi: created.amountPi,
          createdAt: created.createdAt,
        },
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    console.error("[POST /api/marketplace/reviews]:", err);
    return NextResponse.json(
      {
        success: false,
        error: "REVIEW_CREATE_ERROR",
        message: err instanceof Error ? err.message : "Failed to submit review.",
      },
      { status: 500 }
    );
  }
}
