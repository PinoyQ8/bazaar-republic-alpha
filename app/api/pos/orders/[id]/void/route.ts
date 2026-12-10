// Location: app/api/pos/orders/[id]/void/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaffSession } from "@/lib/pos/staff-auth";
import {
  isValidObjectId,
  parseOrderItems,
  PosDomainError,
  subStroopsClampZero,
} from "@/lib/pos/order-helpers";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaffSession(req, { requireCanVoid: true });
  if (!auth.ok) {
    return NextResponse.json(
      { success: false, error: auth.error },
      { status: auth.status }
    );
  }

  try {
    const { id } = await context.params;
    const cleanId = (id || "").trim();
    if (!cleanId) {
      return NextResponse.json(
        { success: false, error: "MISSING_ORDER_ID" },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const reason =
      typeof body?.reason === "string" && body.reason.trim()
        ? body.reason.trim().slice(0, 240)
        : "Voided by store manager/cashier";

    const db = prisma as any;
    const voidedOrder = await db.$transaction(async (tx: any) => {
      const order = await tx.posOrder.findFirst({
        where: isValidObjectId(cleanId)
          ? { id: cleanId }
          : { orderNumber: cleanId },
      });

      if (!order) {
        throw new PosDomainError("ORDER_NOT_FOUND", "POS order not found.", 404);
      }

      if (order.paymentStatus === "VOIDED" || order.paymentStatus === "REFUNDED") {
        throw new PosDomainError(
          "ORDER_ALREADY_VOIDED",
          `Order is already in status ${order.paymentStatus}.`,
          409
        );
      }

      const prevStatus = order.paymentStatus;
      const claim = await tx.posOrder.updateMany({
        where: {
          id: order.id,
          paymentStatus: prevStatus,
        },
        data: {
          paymentStatus: "VOIDED",
          updatedAt: new Date(),
        },
      });

      if (claim.count === 0) {
        throw new PosDomainError(
          "ORDER_CONCURRENT_CONFLICT",
          "Order state changed concurrently; retry.",
          409
        );
      }

      const items = parseOrderItems(order.items);

      if (prevStatus === "PAID") {
        // Restore deducted stock and append VOID_RETURN stock movements
        for (const item of items) {
          if (!item.trackInventory || !item.productId || item.qty <= 0) continue;

          const updatedProd = await tx.product
            .update({
              where: { id: item.productId },
              data: { stockQty: { increment: item.qty } },
              select: { stockQty: true },
            })
            .catch(() => null);

          if (updatedProd) {
            await tx.stockMovement.create({
              data: {
                productId: item.productId,
                deltaQty: item.qty,
                balanceAfter: updatedProd.stockQty,
                reason: "VOID_RETURN",
                orderId: order.id,
                shiftId: order.shiftId,
                actorStaffId: auth.staff.staffId,
                note: `Void ${order.orderNumber}: ${reason}`,
              },
            });
          }
        }

        // Reverse shift totals cleanly
        const shift = await tx.posShift.findUnique({
          where: { id: order.shiftId },
        });
        if (shift) {
          const isCash = order.tenderType === "CASH";
          const isPi =
            order.tenderType === "PI_QR" ||
            order.tenderType === "PI_SDK" ||
            order.tenderType === "ESCROW_48H";

          await tx.posShift.update({
            where: { id: shift.id },
            data: {
              orderCount: Math.max(0, (shift.orderCount || 0) - 1),
              ...(isCash
                ? {
                    totalCashMinor: Math.max(
                      0,
                      (shift.totalCashMinor || 0) - (order.totalFiatMinor || 0)
                    ),
                    expectedCashMinor: Math.max(
                      0,
                      (shift.expectedCashMinor || 0) - (order.totalFiatMinor || 0)
                    ),
                  }
                : {}),
              ...(isPi
                ? {
                    totalPiStroops: subStroopsClampZero(
                      shift.totalPiStroops || "0",
                      order.totalPiStroops || "0"
                    ),
                  }
                : {}),
            },
          });
        }
      } else if (prevStatus === "AWAITING_PAYMENT") {
        // Release reserved stock without touching stockQty
        for (const item of items) {
          if (!item.trackInventory || !item.productId || item.qty <= 0) continue;
          await tx.product.updateMany({
            where: {
              id: item.productId,
              reservedQty: { gte: item.qty },
            },
            data: {
              reservedQty: { decrement: item.qty },
            },
          });
        }
      }

      if (order.qrChallengeId) {
        await tx.qrAuthChallenge.updateMany({
          where: {
            challengeId: order.qrChallengeId,
            status: "PENDING",
          },
          data: {
            status: "REJECTED",
            errorMessage: "ORDER_VOIDED",
          },
        });
      }

      await tx.auditLog.create({
        data: {
          action: "POS_ORDER_VOIDED",
          nodeId: auth.staff.staffId,
          payload: JSON.stringify({
            orderId: order.id,
            orderNumber: order.orderNumber,
            previousStatus: prevStatus,
            tenderType: order.tenderType,
            totalFiatMinor: order.totalFiatMinor,
            totalPiStroops: order.totalPiStroops,
            voidedBy: auth.staff.displayName,
            staffRole: auth.staff.staffRole,
            reason,
          }),
        },
      });

      return tx.posOrder.findUnique({ where: { id: order.id } });
    });

    return NextResponse.json(
      { success: true, order: voidedOrder },
      { status: 200 }
    );
  } catch (error: unknown) {
    if (error instanceof PosDomainError) {
      return NextResponse.json(
        { success: false, error: error.code, message: error.message },
        { status: error.httpStatus }
      );
    }
    console.error("[POS_ORDER_VOID_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "ORDER_VOID_FAILED" },
      { status: 500 }
    );
  }
}
