// Location: app/api/pos/shifts/open/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaffSession } from "@/lib/pos/staff-auth";
import { generateShiftNumber, PosDomainError } from "@/lib/pos/order-helpers";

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
    const body = await req.json().catch(() => ({}));
    const terminalId =
      typeof body?.terminalId === "string" && body.terminalId.trim()
        ? body.terminalId.trim().slice(0, 32)
        : "COUNTER-1";
    const openingCashMinor = Number.parseInt(
      String(body?.openingCashMinor ?? 0),
      10
    );

    if (!Number.isFinite(openingCashMinor) || openingCashMinor < 0) {
      return NextResponse.json(
        { success: false, error: "INVALID_OPENING_CASH_MINOR" },
        { status: 400 }
      );
    }

    const db = prisma as any;
    const shift = await db.$transaction(async (tx: any) => {
      const existingOpen = await tx.posShift.findFirst({
        where: { terminalId, status: "OPEN" },
      });

      if (existingOpen) {
        throw new PosDomainError(
          "SHIFT_ALREADY_OPEN",
          `Terminal ${terminalId} already has open shift ${existingOpen.shiftNumber}.`,
          409
        );
      }

      return tx.posShift.create({
        data: {
          shiftNumber: generateShiftNumber(),
          terminalId,
          openedByStaffId: auth.staff.staffId,
          openingCashMinor,
          expectedCashMinor: openingCashMinor,
          totalPiStroops: "0",
          totalCashMinor: 0,
          orderCount: 0,
          status: "OPEN",
        },
      });
    });

    return NextResponse.json({ success: true, shift }, { status: 201 });
  } catch (error: unknown) {
    if (error instanceof PosDomainError) {
      return NextResponse.json(
        { success: false, error: error.code, message: error.message },
        { status: error.httpStatus }
      );
    }
    console.error("[POS_SHIFT_OPEN_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "SHIFT_OPEN_FAILED" },
      { status: 500 }
    );
  }
}
