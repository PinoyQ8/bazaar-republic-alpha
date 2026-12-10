// Location: app/api/pos/products/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaffSession } from "@/lib/pos/staff-auth";

export const dynamic = "force-dynamic";

const ALLOWED_CATEGORIES = new Set([
  "BEVERAGE",
  "FOOD",
  "RETAIL",
  "SERVICE",
  "CUSTOM",
]);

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
    const category = searchParams.get("category")?.trim().toUpperCase() || "";
    const search = searchParams.get("search")?.trim() || "";
    const includeInactive =
      searchParams.get("includeInactive") === "1" ||
      searchParams.get("includeInactive") === "true";

    const where: Record<string, unknown> = {};
    if (!includeInactive) {
      where.isActive = true;
    }
    if (category && ALLOWED_CATEGORIES.has(category)) {
      where.category = category;
    }
    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { sku: { contains: search, mode: "insensitive" } },
        { barcode: { contains: search, mode: "insensitive" } },
      ];
    }

    const db = prisma as any;
    const products = await db.product.findMany({
      where,
      orderBy: [{ category: "asc" }, { name: "asc" }],
      take: 250,
    });

    return NextResponse.json(
      {
        success: true,
        count: products.length,
        products: products.map((p: any) => ({
          ...p,
          availableQty: Math.max(0, (p.stockQty ?? 0) - (p.reservedQty ?? 0)),
          isLowStock:
            Boolean(p.trackInventory) &&
            (p.stockQty ?? 0) - (p.reservedQty ?? 0) <= (p.lowStockThreshold ?? 5),
        })),
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error("[POS_PRODUCTS_GET_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "PRODUCTS_FETCH_FAILED" },
      { status: 500 }
    );
  }
}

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
    const sku = typeof body?.sku === "string" ? body.sku.trim().toUpperCase() : "";
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const barcode =
      typeof body?.barcode === "string" && body.barcode.trim()
        ? body.barcode.trim()
        : null;
    const rawCategory = String(body?.category || "RETAIL")
      .trim()
      .toUpperCase();
    const category = ALLOWED_CATEGORIES.has(rawCategory) ? rawCategory : "RETAIL";

    const pricePiStroops = String(body?.pricePiStroops ?? "0").trim();
    const priceFiatMinor = Number.parseInt(String(body?.priceFiatMinor ?? 0), 10);
    const costFiatMinor =
      body?.costFiatMinor !== undefined && body?.costFiatMinor !== null
        ? Number.parseInt(String(body.costFiatMinor), 10)
        : null;
    const trackInventory = body?.trackInventory !== false;
    const initialStockQty = Number.parseInt(String(body?.stockQty ?? 0), 10);
    const lowStockThreshold = Number.parseInt(
      String(body?.lowStockThreshold ?? 5),
      10
    );
    const isGuestVisible = body?.isGuestVisible !== false;

    if (!sku || sku.length > 48 || !name || name.length > 120) {
      return NextResponse.json(
        {
          success: false,
          error: "INVALID_PRODUCT_IDENTITY",
          message: "sku (1-48 chars) and name (1-120 chars) are required.",
        },
        { status: 400 }
      );
    }

    if (!/^\d+$/.test(pricePiStroops)) {
      return NextResponse.json(
        {
          success: false,
          error: "INVALID_PRICE_PI_STROOPS",
          message: "pricePiStroops must be a non-negative integer string.",
        },
        { status: 400 }
      );
    }

    if (!Number.isFinite(priceFiatMinor) || priceFiatMinor < 0) {
      return NextResponse.json(
        { success: false, error: "INVALID_PRICE_FIAT_MINOR" },
        { status: 400 }
      );
    }

    if (
      !Number.isFinite(initialStockQty) ||
      initialStockQty < 0 ||
      !Number.isFinite(lowStockThreshold) ||
      lowStockThreshold < 0
    ) {
      return NextResponse.json(
        { success: false, error: "INVALID_STOCK_PARAMETERS" },
        { status: 400 }
      );
    }

    const db = prisma as any;
    const created = await db.$transaction(async (tx: any) => {
      const product = await tx.product.create({
        data: {
          sku,
          barcode,
          name,
          category,
          pricePiStroops,
          priceFiatMinor,
          costFiatMinor:
            costFiatMinor !== null && Number.isFinite(costFiatMinor) && costFiatMinor >= 0
              ? costFiatMinor
              : null,
          trackInventory,
          stockQty: trackInventory ? initialStockQty : 0,
          reservedQty: 0,
          lowStockThreshold,
          isActive: true,
          isGuestVisible,
        },
      });

      if (trackInventory && initialStockQty > 0) {
        await tx.stockMovement.create({
          data: {
            productId: product.id,
            deltaQty: initialStockQty,
            balanceAfter: initialStockQty,
            reason: "RESTOCK",
            actorStaffId: auth.staff.staffId,
            note: "Initial opening stock",
          },
        });
      }

      return product;
    });

    return NextResponse.json(
      { success: true, product: created },
      { status: 201 }
    );
  } catch (error: any) {
    if (error?.code === "P2002") {
      return NextResponse.json(
        { success: false, error: "SKU_ALREADY_EXISTS" },
        { status: 409 }
      );
    }
    console.error("[POS_PRODUCTS_CREATE_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "PRODUCT_CREATE_FAILED" },
      { status: 500 }
    );
  }
}
