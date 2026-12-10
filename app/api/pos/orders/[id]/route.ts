// Location: app/api/pos/orders/[id]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaffSession } from "@/lib/pos/staff-auth";
import { isValidObjectId } from "@/lib/pos/order-helpers";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaffSession(req);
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

    const db = prisma as any;
    const order = await db.posOrder.findFirst({
      where: isValidObjectId(cleanId)
        ? { id: cleanId }
        : { orderNumber: cleanId },
      include: {
        cashier: {
          select: { id: true, displayName: true, staffRole: true },
        },
        shift: {
          select: { id: true, shiftNumber: true, terminalId: true, status: true },
        },
        stockMovements: {
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!order) {
      return NextResponse.json(
        { success: false, error: "ORDER_NOT_FOUND" },
        { status: 404 }
      );
    }

    const qrChallenge = order.qrChallengeId
      ? await db.qrAuthChallenge
          .findUnique({
            where: { challengeId: order.qrChallengeId },
            select: {
              challengeId: true,
              shortCode: true,
              status: true,
              expiresAt: true,
              paymentId: true,
              txHash: true,
              approvedAt: true,
            },
          })
          .catch(() => null)
      : null;

    return NextResponse.json(
      {
        success: true,
        order,
        qrChallenge,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error("[POS_ORDER_GET_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "ORDER_FETCH_FAILED" },
      { status: 500 }
    );
  }
}
