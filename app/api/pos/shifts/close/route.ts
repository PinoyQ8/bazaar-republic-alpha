// Location: app/api/pos/shifts/close/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaffSession } from "@/lib/pos/staff-auth";
import { isValidObjectId, PosDomainError } from "@/lib/pos/order-helpers";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const auth = await requireStaffSession(req);
  if (!auth.ok) {
    return NextResponse.json(
      { success: false, error: auth.error },
      { status: auth.status }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    const shiftId =
      typeof body?.shiftId === "string" && isValidObjectId(body.shiftId)
        ? body.shiftId.trim()
        : null;
    const terminalId =
      typeof body?.terminalId === "string" && body.terminalId.trim()
        ? body.terminalId.trim()
        : "COUNTER-1";
    const countedCashMinor = Number.parseInt(
      String(body?.countedCashMinor ?? ""),
      10
    );

    if (!Number.isFinite(countedCashMinor) || countedCashMinor < 0) {
      return NextResponse.json(
        {
          success: false,
          error: "INVALID_COUNTED_CASH_MINOR",
          message: "countedCashMinor must be a non-negative integer.",
        },
        { status: 400 }
      );
    }

    const db = prisma as any;
    const closedShift = await db.$transaction(async (tx: any) => {
      const target = shiftId
        ? await tx.posShift.findUnique({ where: { id: shiftId } })
        : await tx.posShift.findFirst({
            where: { terminalId, status: "OPEN" },
            orderBy: { openedAt: "desc" },
          });

      if (!target) {
        throw new PosDomainError("NO_OPEN_SHIFT", "No open shift found to close.", 404);
      }

      if (target.status !== "OPEN") {
        throw new PosDomainError("SHIFT_ALREADY_CLOSED", "Shift is already closed.", 409);
      }

      const isManagerOrOwner =
        auth.staff.staffRole === "OWNER" || auth.staff.staffRole === "MANAGER";
      if (!isManagerOrOwner && target.openedByStaffId !== auth.staff.staffId) {
        throw new PosDomainError(
          "UNAUTHORIZED_SHIFT_CLOSE",
          "Only the opening cashier or a Manager/Owner may close this shift.",
          403
        );
      }

      const varianceMinor = countedCashMinor - (target.expectedCashMinor ?? 0);
      const closedAt = new Date();

      const claim = await tx.posShift.updateMany({
        where: { id: target.id, status: "OPEN" },
        data: {
          status: "CLOSED",
          closedByStaffId: auth.staff.staffId,
          closedAt,
          countedCashMinor,
          varianceMinor,
        },
      });

      if (claim.count === 0) {
        throw new PosDomainError("SHIFT_ALREADY_CLOSED", "Shift was already closed.", 409);
      }

      return tx.posShift.findUnique({ where: { id: target.id } });
    });

    return NextResponse.json(
      { success: true, shift: closedShift },
      { status: 200 }
    );
  } catch (error: unknown) {
    if (error instanceof PosDomainError) {
      return NextResponse.json(
        { success: false, error: error.code, message: error.message },
        { status: error.httpStatus }
      );
    }
    console.error("[POS_SHIFT_CLOSE_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "SHIFT_CLOSE_FAILED" },
      { status: 500 }
    );
  }
}
