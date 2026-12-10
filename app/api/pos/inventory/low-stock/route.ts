// Location: app/api/pos/inventory/low-stock/route.ts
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
    const db = prisma as any;
    const trackedProducts = await db.product.findMany({
      where: {
        isActive: true,
        trackInventory: true,
      },
      orderBy: [{ stockQty: "asc" }, { name: "asc" }],
      take: 500,
    });

    const lowStock = trackedProducts
      .map((p: any) => {
        const availableQty = Math.max(0, (p.stockQty ?? 0) - (p.reservedQty ?? 0));
        return {
          ...p,
          availableQty,
          deficitQty: Math.max(0, (p.lowStockThreshold ?? 5) - availableQty),
        };
      })
      .filter((p: any) => p.availableQty <= (p.lowStockThreshold ?? 5));

    return NextResponse.json(
      {
        success: true,
        count: lowStock.length,
        items: lowStock,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error("[POS_LOW_STOCK_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "LOW_STOCK_FETCH_FAILED" },
      { status: 500 }
    );
  }
}
