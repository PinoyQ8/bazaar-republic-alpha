// Location: app/api/mesh/wholesale/auto-restock/confirm/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authorizePosAdmin } from "@/lib/pos/staff-auth";
import { tryNormalizeEscrowSymbol } from "@/lib/soroban-config";
import { creditWholesaleRestockDeliveryTx } from "@/lib/pos/wholesale-restock";

export const dynamic = "force-dynamic";

/**
 * Confirms receipt of a B2B wholesale restock delivery, marks the EscrowLock RELEASED (if still LOCKED),
 * and atomically credits Product.stockQty + appends StockMovement(WHOLESALE_DELIVERY).
 */
export async function POST(req: NextRequest) {
  const admin = await authorizePosAdmin(req);
  if (!admin.ok) {
    return NextResponse.json(
      { success: false, error: admin.error },
      { status: admin.status }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    const rawEscrowId =
      typeof body?.escrowId === "string" ? body.escrowId.trim() : "";
    const note =
      typeof body?.note === "string" && body.note.trim()
        ? body.note.trim().slice(0, 240)
        : undefined;

    const escrowId = tryNormalizeEscrowSymbol(rawEscrowId);
    if (!escrowId) {
      return NextResponse.json(
        { success: false, error: "INVALID_ESCROW_ID" },
        { status: 400 }
      );
    }

    const db = prisma as any;
    const result = await db.$transaction(async (tx: any) => {
      const escrow = await tx.escrowLock.findUnique({
        where: { escrowId },
      });

      if (!escrow) {
        return { ok: false as const, status: 404, error: "ESCROW_NOT_FOUND" };
      }

      const currentStatus = String(escrow.status || "").toUpperCase();
      if (currentStatus === "REFUNDED" || currentStatus === "DISPUTED") {
        return {
          ok: false as const,
          status: 409,
          error: `ESCROW_STATE_BLOCKED:${currentStatus}`,
        };
      }

      if (currentStatus === "LOCKED") {
        await tx.escrowLock.update({
          where: { id: escrow.id },
          data: { status: "RELEASED", updatedAt: new Date() },
        });
      }

      const credit = await creditWholesaleRestockDeliveryTx(tx, {
        escrowId,
        actorStaffId: admin.staffId ?? null,
        note,
      });

      return { ok: true as const, escrowId, credit };
    });

    if (!result.ok) {
      return NextResponse.json(
        { success: false, error: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json(
      {
        success: true,
        escrowId: result.escrowId,
        wholesaleRestock: result.credit,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error("[WHOLESALE_CONFIRM_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "WHOLESALE_DELIVERY_CONFIRM_FAILED" },
      { status: 500 }
    );
  }
}
