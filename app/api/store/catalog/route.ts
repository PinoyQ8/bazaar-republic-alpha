// Location: app/api/store/catalog/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  parseSoloHostMode,
  resolveChallengeOriginDetails,
} from "@/lib/solohost-origin";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * Public / LAN-safe store catalog endpoint for unauthenticated walk-in customers (/store).
 * Strictly projects only public product fields (never exposes costFiatMinor, margins,
 * exact inventory counts, or staff/internal records).
 */
export async function GET(req: NextRequest) {
  try {
    const db = prisma as any;
    const [storeConfig, rawProducts] = await Promise.all([
      db.storeConfig
        .findUnique({
          where: { storeSlug: "default" },
          select: {
            storeName: true,
            fiatCurrency: true,
            taxRateBps: true,
            receiptHeader: true,
          },
        })
        .catch(() => null),
      db.product.findMany({
        where: {
          isActive: true,
          isGuestVisible: true,
        },
        orderBy: [{ category: "asc" }, { name: "asc" }],
        take: 250,
        select: {
          id: true,
          sku: true,
          name: true,
          category: true,
          pricePiStroops: true,
          priceFiatMinor: true,
          trackInventory: true,
          stockQty: true,
          reservedQty: true,
        },
      }),
    ]);

    const items = rawProducts.map((p: any) => {
      const available = (p.stockQty ?? 0) - (p.reservedQty ?? 0);
      return {
        id: p.id,
        sku: p.sku,
        name: p.name,
        category: p.category,
        pricePiStroops: p.pricePiStroops,
        priceFiatMinor: p.priceFiatMinor,
        inStock: !p.trackInventory || available > 0,
      };
    });

    const mode = parseSoloHostMode(process.env.SOLOHOST_MODE);
    const originMeta = resolveChallengeOriginDetails(req, {
      purpose: "GUEST_MENU",
      mode,
    });

    const store = {
      storeName:
        storeConfig?.storeName ||
        process.env.STORE_NAME?.trim() ||
        "My Bazaar Store",
      currency:
        storeConfig?.fiatCurrency ||
        (process.env.STORE_CURRENCY || "PI").trim().toUpperCase(),
      taxRateBps:
        typeof storeConfig?.taxRateBps === "number"
          ? storeConfig.taxRateBps
          : Math.max(
              0,
              Math.min(Number.parseInt(process.env.POS_TAX_BPS || "0", 10) || 0, 5000)
            ),
      receiptHeader: storeConfig?.receiptHeader || null,
      originKind: originMeta.originKind,
      menuUrl: `${originMeta.origin}/store`,
    };

    return NextResponse.json(
      {
        success: true,
        store,
        count: items.length,
        items,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store, max-age=0" },
      }
    );
  } catch (error: unknown) {
    console.error("[STORE_CATALOG_GET_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "STORE_CATALOG_UNAVAILABLE" },
      { status: 500 }
    );
  }
}
