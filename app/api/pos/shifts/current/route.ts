// Location: app/api/pos/shifts/current/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaffSession } from "@/lib/pos/staff-auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireStaffSession(req);
  if (!auth.ok) {
    return NextResponse.json(
      { success: false, error: auth.error },
      { status: auth.status }
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const terminalId = searchParams.get("terminalId")?.trim() || "COUNTER-1";

    const db = prisma as any;
    const shift = await db.posShift.findFirst({
      where: { terminalId, status: "OPEN" },
      orderBy: { openedAt: "desc" },
      include: {
        openedBy: {
          select: { id: true, displayName: true, staffRole: true },
        },
      },
    });

    if (!shift) {
      return NextResponse.json(
        { success: true, shift: null, summary: null },
        { status: 200 }
      );
    }

    const [paidOrders, voidedOrders, pendingOrders] = await Promise.all([
      db.posOrder.count({
        where: { shiftId: shift.id, paymentStatus: "PAID" },
      }),
      db.posOrder.count({
        where: { shiftId: shift.id, paymentStatus: "VOIDED" },
      }),
      db.posOrder.count({
        where: {
          shiftId: shift.id,
          paymentStatus: { in: ["DRAFT", "AWAITING_PAYMENT"] },
        },
      }),
    ]);

    return NextResponse.json(
      {
        success: true,
        shift,
        summary: {
          paidOrders,
          voidedOrders,
          pendingOrders,
        },
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error("[POS_SHIFT_CURRENT_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "SHIFT_FETCH_FAILED" },
      { status: 500 }
    );
  }
}
