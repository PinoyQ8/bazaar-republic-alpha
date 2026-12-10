// Location: app/api/receipt/[token]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  parseSoloHostMode,
  resolveChallengeOriginDetails,
} from "@/lib/solohost-origin";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * Unauthenticated digital receipt lookup by unguessable `receiptToken`.
 * Projects only customer-safe receipt fields and computes LAN/public QR origin via DIGITAL_RECEIPT.
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const cleanToken = (token || "").trim();
    if (!cleanToken || cleanToken.length < 12 || cleanToken.length > 128) {
      return NextResponse.json(
        { success: false, error: "INVALID_RECEIPT_TOKEN" },
        { status: 400 }
      );
    }

    const db = prisma as any;
    const [order, storeConfig] = await Promise.all([
      db.posOrder.findUnique({
        where: { receiptToken: cleanToken },
        select: {
          orderNumber: true,
          channel: true,
          items: true,
          subtotalPiStroops: true,
          taxPiStroops: true,
          discountPiStroops: true,
          totalPiStroops: true,
          totalFiatMinor: true,
          tenderType: true,
          cashTenderedMinor: true,
          changeDueMinor: true,
          paymentStatus: true,
          onChainStatus: true,
          piTxid: true,
          receiptToken: true,
          receiptHash: true,
          createdAt: true,
        },
      }),
      db.storeConfig
        .findUnique({
          where: { storeSlug: "default" },
          select: {
            storeName: true,
            fiatCurrency: true,
            receiptHeader: true,
            receiptFooter: true,
          },
        })
        .catch(() => null),
    ]);

    if (!order) {
      return NextResponse.json(
        { success: false, error: "RECEIPT_NOT_FOUND" },
        { status: 404 }
      );
    }

    const mode = parseSoloHostMode(process.env.SOLOHOST_MODE);
    const originMeta = resolveChallengeOriginDetails(req, {
      purpose: "DIGITAL_RECEIPT",
      mode,
    });
    const receiptUrl = `${originMeta.origin}/receipt/${encodeURIComponent(
      order.receiptToken
    )}`;

    const safeItems = Array.isArray(order.items)
      ? order.items.map((item: any) => ({
          sku: String(item.sku || ""),
          name: String(item.name || ""),
          qty: Number(item.qty || 0),
          unitPiStroops: String(item.unitPiStroops || "0"),
          unitFiatMinor: Number(item.unitFiatMinor || 0),
          lineTotalPiStroops: String(item.lineTotalPiStroops || "0"),
          lineTotalFiatMinor: Number(item.lineTotalFiatMinor || 0),
        }))
      : [];

    return NextResponse.json(
      {
        success: true,
        store: {
          storeName:
            storeConfig?.storeName ||
            process.env.STORE_NAME?.trim() ||
            "My Bazaar Store",
          currency:
            storeConfig?.fiatCurrency ||
            (process.env.STORE_CURRENCY || "PI").trim().toUpperCase(),
          receiptHeader: storeConfig?.receiptHeader || null,
          receiptFooter:
            storeConfig?.receiptFooter ||
            "Thank you for supporting local SoloHost commerce!",
        },
        receipt: {
          ...order,
          items: safeItems,
          receiptUrl,
          originKind: originMeta.originKind,
        },
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store, max-age=0" },
      }
    );
  } catch (error: unknown) {
    console.error("[RECEIPT_LOOKUP_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "RECEIPT_LOOKUP_FAILED" },
      { status: 500 }
    );
  }
}
