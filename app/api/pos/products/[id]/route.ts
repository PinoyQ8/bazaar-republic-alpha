// Location: app/api/pos/products/[id]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaffSession } from "@/lib/pos/staff-auth";
import { isValidObjectId } from "@/lib/pos/order-helpers";

export const dynamic = "force-dynamic";

const ALLOWED_CATEGORIES = new Set([
  "BEVERAGE",
  "FOOD",
  "RETAIL",
  "SERVICE",
  "CUSTOM",
]);

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaffSession(req, { requireCanAdjustStock: true });
  if (!auth.ok) {
    return NextResponse.json(
      { success: false, error: auth.error },
      { status: auth.status }
    );
  }

  try {
    const { id } = await context.params;
    if (!isValidObjectId(id)) {
      return NextResponse.json(
        { success: false, error: "INVALID_PRODUCT_ID" },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { success: false, error: "INVALID_JSON_PAYLOAD" },
        { status: 400 }
      );
    }

    if (body.stockQty !== undefined || body.reservedQty !== undefined) {
      return NextResponse.json(
        {
          success: false,
          error: "USE_INVENTORY_ADJUST_ENDPOINT",
          message:
            "Direct stockQty/reservedQty edits are blocked. Use POST /api/pos/inventory/adjust for audited stock movements.",
        },
        { status: 400 }
      );
    }

    const updateData: Record<string, unknown> = {};

    if (typeof body.sku === "string" && body.sku.trim()) {
      updateData.sku = body.sku.trim().toUpperCase();
    }
    if (body.barcode !== undefined) {
      updateData.barcode =
        typeof body.barcode === "string" && body.barcode.trim()
          ? body.barcode.trim()
          : null;
    }
    if (typeof body.name === "string" && body.name.trim()) {
      updateData.name = body.name.trim();
    }
    if (typeof body.category === "string") {
      const cat = body.category.trim().toUpperCase();
      if (!ALLOWED_CATEGORIES.has(cat)) {
        return NextResponse.json(
          { success: false, error: "INVALID_CATEGORY" },
          { status: 400 }
        );
      }
      updateData.category = cat;
    }
    if (body.pricePiStroops !== undefined) {
      const stroops = String(body.pricePiStroops).trim();
      if (!/^\d+$/.test(stroops)) {
        return NextResponse.json(
          { success: false, error: "INVALID_PRICE_PI_STROOPS" },
          { status: 400 }
        );
      }
      updateData.pricePiStroops = stroops;
    }
    if (body.priceFiatMinor !== undefined) {
      const parsed = Number.parseInt(String(body.priceFiatMinor), 10);
      if (!Number.isFinite(parsed) || parsed < 0) {
        return NextResponse.json(
          { success: false, error: "INVALID_PRICE_FIAT_MINOR" },
          { status: 400 }
        );
      }
      updateData.priceFiatMinor = parsed;
    }
    if (body.costFiatMinor !== undefined) {
      if (body.costFiatMinor === null) {
        updateData.costFiatMinor = null;
      } else {
        const parsed = Number.parseInt(String(body.costFiatMinor), 10);
        if (!Number.isFinite(parsed) || parsed < 0) {
          return NextResponse.json(
            { success: false, error: "INVALID_COST_FIAT_MINOR" },
            { status: 400 }
          );
        }
        updateData.costFiatMinor = parsed;
      }
    }
    if (typeof body.trackInventory === "boolean") {
      updateData.trackInventory = body.trackInventory;
    }
    if (body.lowStockThreshold !== undefined) {
      const parsed = Number.parseInt(String(body.lowStockThreshold), 10);
      if (!Number.isFinite(parsed) || parsed < 0) {
        return NextResponse.json(
          { success: false, error: "INVALID_LOW_STOCK_THRESHOLD" },
          { status: 400 }
        );
      }
      updateData.lowStockThreshold = parsed;
    }
    if (typeof body.isActive === "boolean") {
      updateData.isActive = body.isActive;
    }
    if (typeof body.isGuestVisible === "boolean") {
      updateData.isGuestVisible = body.isGuestVisible;
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json(
        { success: false, error: "NO_UPDATABLE_FIELDS" },
        { status: 400 }
      );
    }

    const db = prisma as any;
    const updated = await db.product.update({
      where: { id },
      data: updateData,
    });

    return NextResponse.json(
      { success: true, product: updated },
      { status: 200 }
    );
  } catch (error: any) {
    if (error?.code === "P2025") {
      return NextResponse.json(
        { success: false, error: "PRODUCT_NOT_FOUND" },
        { status: 404 }
      );
    }
    if (error?.code === "P2002") {
      return NextResponse.json(
        { success: false, error: "SKU_ALREADY_EXISTS" },
        { status: 409 }
      );
    }
    console.error("[POS_PRODUCT_PATCH_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "PRODUCT_UPDATE_FAILED" },
      { status: 500 }
    );
  }
}
