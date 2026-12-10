// Location: app/api/pos/inventory/adjust/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaffSession } from "@/lib/pos/staff-auth";
import { isValidObjectId, PosDomainError } from "@/lib/pos/order-helpers";

export const dynamic = "force-dynamic";

const ALLOWED_ADJUST_REASONS = new Set([
  "RESTOCK",
  "ADJUSTMENT",
  "SPOILAGE",
  "WHOLESALE_DELIVERY",
]);

export async function POST(req: NextRequest) {
  const auth = await requireStaffSession(req, { requireCanAdjustStock: true });
  if (!auth.ok) {
    return NextResponse.json(
      { success: false, error: auth.error },
      { status: auth.status }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    const productId =
      typeof body?.productId === "string" ? body.productId.trim() : "";
    const deltaQty = Number.parseInt(String(body?.deltaQty ?? 0), 10);
    const rawReason = String(body?.reason || "ADJUSTMENT")
      .trim()
      .toUpperCase();
    const note =
      typeof body?.note === "string" && body.note.trim()
        ? body.note.trim().slice(0, 240)
        : null;
    const shiftId =
      typeof body?.shiftId === "string" && isValidObjectId(body.shiftId)
        ? body.shiftId.trim()
        : null;

    if (!isValidObjectId(productId)) {
      return NextResponse.json(
        { success: false, error: "INVALID_PRODUCT_ID" },
        { status: 400 }
      );
    }

    if (!Number.isFinite(deltaQty) || deltaQty === 0) {
      return NextResponse.json(
        { success: false, error: "NON_ZERO_INTEGER_DELTA_REQUIRED" },
        { status: 400 }
      );
    }

    if (!ALLOWED_ADJUST_REASONS.has(rawReason)) {
      return NextResponse.json(
        {
          success: false,
          error: "INVALID_STOCK_MOVEMENT_REASON",
          allowedReasons: Array.from(ALLOWED_ADJUST_REASONS),
        },
        { status: 400 }
      );
    }

    const db = prisma as any;
    const result = await db.$transaction(async (tx: any) => {
      const product = await tx.product.findUnique({
        where: { id: productId },
      });

      if (!product) {
        throw new PosDomainError("PRODUCT_NOT_FOUND", "Product not found.", 404);
      }

      if (deltaQty < 0) {
        const needed = Math.abs(deltaQty);
        const minStock = needed + (product.reservedQty || 0);
        const updated = await tx.product.updateMany({
          where: {
            id: productId,
            stockQty: { gte: minStock },
          },
          data: {
            stockQty: { decrement: needed },
          },
        });

        if (updated.count === 0) {
          throw new PosDomainError(
            "INSUFFICIENT_AVAILABLE_STOCK",
            `Cannot decrement ${needed} units without dropping below reserved stock.`,
            409
          );
        }
      } else {
        await tx.product.update({
          where: { id: productId },
          data: {
            stockQty: { increment: deltaQty },
          },
        });
      }

      const refreshed = await tx.product.findUnique({
        where: { id: productId },
      });

      const movement = await tx.stockMovement.create({
        data: {
          productId,
          deltaQty,
          balanceAfter: refreshed.stockQty,
          reason: rawReason,
          shiftId,
          actorStaffId: auth.staff.staffId,
          note,
        },
      });

      return { product: refreshed, movement };
    });

    return NextResponse.json(
      {
        success: true,
        product: result.product,
        movement: result.movement,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    if (error instanceof PosDomainError) {
      return NextResponse.json(
        { success: false, error: error.code, message: error.message },
        { status: error.httpStatus }
      );
    }
    console.error("[POS_INVENTORY_ADJUST_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "INVENTORY_ADJUST_FAILED" },
      { status: 500 }
    );
  }
}
