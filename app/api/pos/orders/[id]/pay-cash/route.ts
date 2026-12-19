// Location: app/api/pos/orders/[id]/pay-cash/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaffSession } from "@/lib/pos/staff-auth";
import { rejectOnMainnetListingHost } from "@/lib/mainnetListingGuard";
import {
  commitPosOrderPaidTx,
  isValidObjectId,
  PosDomainError,
} from "@/lib/pos/order-helpers";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const mainnetBlock = rejectOnMainnetListingHost(
    req,
    "MAINNET_FIAT_CASH_DISABLED",
    "Fiat/cash POS checkout is disabled on Mainnet listing hosts. All Mainnet transactions must be conducted in Pi."
  );
  if (mainnetBlock) return mainnetBlock;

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

    const body = await req.json().catch(() => null);
    const cashTenderedMinor = Number.parseInt(
      String(body?.cashTenderedMinor ?? ""),
      10
    );

    if (!Number.isFinite(cashTenderedMinor) || cashTenderedMinor < 0) {
      return NextResponse.json(
        {
          success: false,
          error: "INVALID_CASH_TENDERED_MINOR",
          message: "cashTenderedMinor must be a non-negative integer.",
        },
        { status: 400 }
      );
    }

    const db = prisma as any;
    const result = await db.$transaction(async (tx: any) => {
      const target = await tx.posOrder.findFirst({
        where: isValidObjectId(cleanId)
          ? { id: cleanId }
          : { orderNumber: cleanId },
      });

      if (!target) {
        throw new PosDomainError("ORDER_NOT_FOUND", "POS order not found.", 404);
      }

      if (target.paymentStatus === "PAID") {
        return { order: target, alreadyPaid: true };
      }

      if (cashTenderedMinor < target.totalFiatMinor) {
        throw new PosDomainError(
          "INSUFFICIENT_CASH_TENDERED",
          `Cash tendered (${cashTenderedMinor}) is less than order total (${target.totalFiatMinor}).`,
          400
        );
      }

      const changeDueMinor = cashTenderedMinor - target.totalFiatMinor;

      // Cancel any pending QR payment challenge when cashier switches to Cash tender
      if (target.qrChallengeId) {
        await tx.qrAuthChallenge.updateMany({
          where: {
            challengeId: target.qrChallengeId,
            status: "PENDING",
          },
          data: {
            status: "REJECTED",
            errorMessage: "SETTLED_BY_CASH",
          },
        });
      }

      return commitPosOrderPaidTx(tx, {
        orderId: target.id,
        actorStaffId: auth.staff.staffId,
        tenderType: "CASH",
        cashTenderedMinor,
        changeDueMinor,
        onChainStatus: "PENDING_ONCHAIN",
      });
    });

    return NextResponse.json(
      {
        success: true,
        alreadyPaid: result.alreadyPaid,
        order: result.order,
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
    console.error("[POS_PAY_CASH_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "PAY_CASH_FAILED" },
      { status: 500 }
    );
  }
}
