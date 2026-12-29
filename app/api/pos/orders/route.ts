// Location: app/api/pos/orders/route.ts
import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaffSession } from "@/lib/pos/staff-auth";
import { isMainnetListingRequest } from "@/lib/mainnetListingGuard";
import {
  applyBpsBigInt,
  applyBpsInt,
  commitPosOrderPaidTx,
  computeReceiptHash,
  generateOrderNumber,
  generateReceiptToken,
  isValidObjectId,
  mulStroops,
  PosDomainError,
  stroopsToPiNumber,
  type PosOrderItemSnapshot,
} from "@/lib/pos/order-helpers";
import {
  checkWanReachableCached,
  parseSoloHostMode,
  resolveChallengeOriginDetails,
} from "@/lib/solohost-origin";
import {
  evaluateCountryAdaptiveTax,
  type MerchantTaxStatus,
} from "@/lib/fiscal/countryAdaptiveTaxEngine";

export const dynamic = "force-dynamic";

const ALLOWED_TENDERS = new Set([
  "PI_QR",
  "PI_SDK",
  "CASH",
  "MIXED",
  "ESCROW_48H",
]);

const ALLOWED_CHANNELS = new Set([
  "COUNTER_POS",
  "GUEST_QR_MENU",
  "ONLINE_MARKET",
]);

const QR_CHALLENGE_TTL_MS = 180_000;

function generateShortCode(): string {
  return crypto.randomBytes(3).toString("hex").toUpperCase();
}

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
    const shiftId = searchParams.get("shiftId")?.trim() || "";
    const status = searchParams.get("status")?.trim().toUpperCase() || "";
    const limit = Math.min(
      Math.max(Number.parseInt(searchParams.get("limit") || "50", 10) || 50, 1),
      200
    );

    const where: Record<string, unknown> = {};
    if (shiftId && isValidObjectId(shiftId)) {
      where.shiftId = shiftId;
    }
    if (status) {
      where.paymentStatus = status;
    }

    const db = prisma as any;
    const orders = await db.posOrder.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit,
    });

    return NextResponse.json(
      { success: true, count: orders.length, orders },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error("[POS_ORDERS_LIST_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "ORDERS_FETCH_FAILED" },
      { status: 500 }
    );
  }
}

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
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { success: false, error: "INVALID_JSON_PAYLOAD" },
        { status: 400 }
      );
    }

    const idempotencyKey =
      typeof body.idempotencyKey === "string" && body.idempotencyKey.trim()
        ? body.idempotencyKey.trim().slice(0, 128)
        : (req.headers.get("x-idempotency-key") || "").trim().slice(0, 128);

    if (!idempotencyKey) {
      return NextResponse.json(
        {
          success: false,
          error: "MISSING_IDEMPOTENCY_KEY",
          message: "Provide idempotencyKey in request body or X-Idempotency-Key header.",
        },
        { status: 400 }
      );
    }

    const db = prisma as any;

    // 1. Idempotent replay protection
    const existingOrder = await db.posOrder.findUnique({
      where: { idempotencyKey },
    });
    if (existingOrder) {
      return NextResponse.json(
        {
          success: true,
          idempotentReplay: true,
          order: existingOrder,
        },
        { status: 200 }
      );
    }

    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > 100) {
      return NextResponse.json(
        { success: false, error: "ORDER_ITEMS_REQUIRED" },
        { status: 400 }
      );
    }

    // Aggregate duplicate productIds cleanly
    const qtyByProductId = new Map<string, number>();
    for (const entry of rawItems) {
      const pid = typeof entry?.productId === "string" ? entry.productId.trim() : "";
      const qty = Number.parseInt(String(entry?.qty ?? 0), 10);
      if (!isValidObjectId(pid) || !Number.isFinite(qty) || qty <= 0) {
        return NextResponse.json(
          {
            success: false,
            error: "INVALID_ORDER_ITEM",
            message: "Each item requires a valid productId and positive integer qty.",
          },
          { status: 400 }
        );
      }
      qtyByProductId.set(pid, (qtyByProductId.get(pid) || 0) + qty);
    }

    const rawTender = String(body.tenderType || "CASH")
      .trim()
      .toUpperCase();
    const tenderType = ALLOWED_TENDERS.has(rawTender)
      ? (rawTender as "PI_QR" | "PI_SDK" | "CASH" | "MIXED" | "ESCROW_48H")
      : "CASH";

    // On Mainnet listing hosts, strictly reject fiat/cash or mixed POS checkout
    // while keeping Pi-only tenders (PI_QR, PI_SDK, ESCROW_48H) and SoloHost/LAN POS intact.
    if (
      isMainnetListingRequest(req) &&
      (tenderType === "CASH" ||
        tenderType === "MIXED" ||
        (body.cashTenderedMinor !== undefined && body.cashTenderedMinor !== null))
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "MAINNET_FIAT_CASH_DISABLED",
          mainnetPolicyEnforced: true,
          message:
            "Fiat/cash POS checkout is disabled on Mainnet listing hosts. Use PI_QR, PI_SDK, or ESCROW_48H.",
        },
        { status: 403 }
      );
    }

    const rawChannel = String(body.channel || "COUNTER_POS")
      .trim()
      .toUpperCase();
    const channel = ALLOWED_CHANNELS.has(rawChannel)
      ? rawChannel
      : "COUNTER_POS";

    const discountBps = Math.max(
      0,
      Number.parseInt(String(body.discountBps ?? 0), 10) || 0
    );
    if (discountBps > auth.staff.maxDiscountBps) {
      return NextResponse.json(
        {
          success: false,
          error: "DISCOUNT_EXCEEDS_STAFF_LIMIT",
          maxDiscountBps: auth.staff.maxDiscountBps,
        },
        { status: 403 }
      );
    }

    const terminalId =
      typeof body.terminalId === "string" && body.terminalId.trim()
        ? body.terminalId.trim()
        : "COUNTER-1";
    const requestedShiftId =
      typeof body.shiftId === "string" && isValidObjectId(body.shiftId)
        ? body.shiftId.trim()
        : null;
    const customerUid =
      typeof body.customerUid === "string" && body.customerUid.trim()
        ? body.customerUid.trim()
        : null;
    const settleCashNow =
      tenderType === "CASH" &&
      body.cashTenderedMinor !== undefined &&
      body.cashTenderedMinor !== null;
    const cashTenderedMinor = settleCashNow
      ? Number.parseInt(String(body.cashTenderedMinor), 10)
      : null;

    if (
      settleCashNow &&
      (cashTenderedMinor === null ||
        !Number.isFinite(cashTenderedMinor) ||
        cashTenderedMinor < 0)
    ) {
      return NextResponse.json(
        { success: false, error: "INVALID_CASH_TENDERED_MINOR" },
        { status: 400 }
      );
    }

    // Load store config (or runtime env defaults)
    const storeConfig = await db.storeConfig
      .findUnique({ where: { storeSlug: "default" } })
      .catch(() => null);
    const taxRateBps =
      typeof storeConfig?.taxRateBps === "number"
        ? storeConfig.taxRateBps
        : Math.max(
            0,
            Math.min(Number.parseInt(process.env.POS_TAX_BPS || "0", 10) || 0, 5000)
          );
    const allowOfflineCash =
      typeof storeConfig?.allowOfflineCash === "boolean"
        ? storeConfig.allowOfflineCash
        : process.env.POS_ALLOW_OFFLINE_CASH !== "false";

    // Pre-check WAN availability for PI_QR challenges outside transaction
    const mode = parseSoloHostMode(process.env.SOLOHOST_MODE);
    const wanProbe =
      tenderType === "PI_QR" ? await checkWanReachableCached(mode) : null;

    if (tenderType === "CASH" && !allowOfflineCash && wanProbe === null) {
      const cashWanProbe = await checkWanReachableCached(mode);
      if (!cashWanProbe.reachable) {
        return NextResponse.json(
          { success: false, error: "OFFLINE_CASH_DISABLED" },
          { status: 403 }
        );
      }
    }

    const productIds = Array.from(qtyByProductId.keys());

    const txResult = await db.$transaction(async (tx: any) => {
      const shift = requestedShiftId
        ? await tx.posShift.findFirst({
            where: { id: requestedShiftId, status: "OPEN" },
          })
        : await tx.posShift.findFirst({
            where: { terminalId, status: "OPEN" },
            orderBy: { openedAt: "desc" },
          });

      if (!shift) {
        throw new PosDomainError(
          "OPEN_SHIFT_REQUIRED",
          `Open a shift on ${terminalId} before creating POS orders.`,
          409
        );
      }

      const products = await tx.product.findMany({
        where: { id: { in: productIds }, isActive: true },
      });

      const productMap = new Map<string, any>(
        products.map((p: any) => [p.id, p])
      );

      let subtotalPi = 0n;
      let subtotalFiat = 0;
      const itemSnapshots: PosOrderItemSnapshot[] = [];

      for (const [pid, qty] of qtyByProductId.entries()) {
        const prod = productMap.get(pid);
        if (!prod) {
          throw new PosDomainError(
            "PRODUCT_NOT_FOUND_OR_INACTIVE",
            `Product ${pid} not found or inactive.`,
            404
          );
        }

        const linePi = mulStroops(prod.pricePiStroops, qty);
        const lineFiat = (prod.priceFiatMinor || 0) * qty;
        subtotalPi += linePi;
        subtotalFiat += lineFiat;

        itemSnapshots.push({
          productId: prod.id,
          sku: prod.sku,
          name: prod.name,
          qty,
          trackInventory: Boolean(prod.trackInventory),
          unitPiStroops: prod.pricePiStroops,
          unitFiatMinor: prod.priceFiatMinor || 0,
          lineTotalPiStroops: linePi.toString(),
          lineTotalFiatMinor: lineFiat,
        });
      }

      const discountPi = applyBpsBigInt(subtotalPi, discountBps);
      const discountedPi = subtotalPi - discountPi;
      const taxPi = applyBpsBigInt(discountedPi, taxRateBps);
      const totalPi = discountedPi + taxPi;

      const discountFiat = applyBpsInt(subtotalFiat, discountBps);
      const discountedFiat = Math.max(0, subtotalFiat - discountFiat);
      const taxFiat = applyBpsInt(discountedFiat, taxRateBps);
      const totalFiatMinor = discountedFiat + taxFiat;

      if (settleCashNow && cashTenderedMinor! < totalFiatMinor) {
        throw new PosDomainError(
          "INSUFFICIENT_CASH_TENDERED",
          `Cash tendered (${cashTenderedMinor}) is less than order total (${totalFiatMinor}).`,
          400
        );
      }

      const orderNumber = generateOrderNumber();
      const receiptToken = generateReceiptToken();
      const createdAtIso = new Date().toISOString();
      const receiptHash = computeReceiptHash({
        orderNumber,
        shiftId: shift.id,
        cashierStaffId: auth.staff.staffId,
        items: itemSnapshots,
        subtotalPiStroops: subtotalPi.toString(),
        taxPiStroops: taxPi.toString(),
        discountPiStroops: discountPi.toString(),
        totalPiStroops: totalPi.toString(),
        totalFiatMinor,
        tenderType,
        createdAtIso,
      });

      // For PI_QR, atomically reserve stock and mint a linked PAYMENT QrAuthChallenge
      let qrChallenge: any = null;
      let paymentStatus: "DRAFT" | "AWAITING_PAYMENT" = "DRAFT";
      let onChainStatus: "NOT_REQUIRED" | "PENDING_ONCHAIN" =
        tenderType === "CASH" ? "PENDING_ONCHAIN" : "NOT_REQUIRED";

      if (tenderType === "PI_QR") {
        if (totalPi <= 0n) {
          throw new PosDomainError(
            "ZERO_PI_TOTAL",
            "PI_QR tender requires a positive Pi total.",
            400
          );
        }

        for (const item of itemSnapshots) {
          if (!item.trackInventory) continue;
          const prod = productMap.get(item.productId);
          const minRequiredStock = item.qty + (prod.reservedQty || 0);
          const reserved = await tx.product.updateMany({
            where: {
              id: item.productId,
              stockQty: { gte: minRequiredStock },
            },
            data: {
              reservedQty: { increment: item.qty },
            },
          });
          if (reserved.count === 0) {
            throw new PosDomainError(
              "INSUFFICIENT_STOCK",
              `Insufficient available stock to reserve ${item.sku} (${item.name}).`,
              409
            );
          }
        }

        const challengeId = `chl_${crypto.randomBytes(16).toString("hex")}`;
        const shortCode = generateShortCode();
        const expiresAt = new Date(Date.now() + QR_CHALLENGE_TTL_MS);
        const amountPi = stroopsToPiNumber(totalPi);
        const storeLabel =
          storeConfig?.storeName ||
          process.env.STORE_NAME?.trim() ||
          "Bazaar POS";

        qrChallenge = await tx.qrAuthChallenge.create({
          data: {
            challengeId,
            shortCode,
            purpose: "PAYMENT",
            status: "PENDING",
            expiresAt,
            nodeId: process.env.NODE_ID?.trim() || null,
            paymentAmountPi: amountPi,
            paymentMemo: `${storeLabel} · ${orderNumber}`.slice(0, 120),
            paymentOrderId: orderNumber,
            paymentMetadata: JSON.stringify({
              posOrderNumber: orderNumber,
              shiftId: shift.id,
              channel,
            }),
          },
        });

        paymentStatus = "AWAITING_PAYMENT";
        onChainStatus = "PENDING_ONCHAIN";
      }

      const storeCountryCode =
        typeof storeConfig?.storeCountryCode === "string"
          ? storeConfig.storeCountryCode
          : process.env.STORE_COUNTRY_CODE || "UNSPECIFIED";
      const storeTaxStatus: MerchantTaxStatus =
        storeConfig?.merchantTaxStatus === "SME_EXEMPT" ||
        storeConfig?.merchantTaxStatus === "CUSTOM_OVERRIDE"
          ? storeConfig.merchantTaxStatus
          : storeCountryCode === "UNSPECIFIED" && taxRateBps > 0
          ? "CUSTOM_OVERRIDE"
          : "REGISTERED";

      const fiscalQuote = evaluateCountryAdaptiveTax({
        subtotalPiStroops: subtotalPi,
        subtotalFiatMinor: subtotalFiat,
        discountBps,
        merchantCountry: storeCountryCode,
        supplyChannel: "COUNTER_POS",
        merchantTaxStatus: storeTaxStatus,
        customTaxRateBps:
          storeTaxStatus === "CUSTOM_OVERRIDE" ? taxRateBps : undefined,
        pricingMode: "TAX_EXCLUSIVE",
      });

      const createdOrder = await tx.posOrder.create({
        data: {
          orderNumber,
          idempotencyKey,
          shiftId: shift.id,
          cashierStaffId: auth.staff.staffId,
          customerUid,
          channel,
          items: itemSnapshots,
          subtotalPiStroops: subtotalPi.toString(),
          taxPiStroops: taxPi.toString(),
          discountPiStroops: discountPi.toString(),
          totalPiStroops: totalPi.toString(),
          totalFiatMinor,
          tenderType,
          paymentStatus,
          onChainStatus,
          qrChallengeId: qrChallenge?.challengeId ?? null,
          taxJurisdictionCode: fiscalQuote.taxingJurisdictionCode,
          taxNexusRule: fiscalQuote.nexusRule,
          fiscalSealHash: fiscalQuote.receipt.fiscalSealHash,
          receiptToken,
          receiptHash,
        },
      });

      if (qrChallenge) {
        await tx.qrAuthChallenge.update({
          where: { id: qrChallenge.id },
          data: {
            paymentMetadata: JSON.stringify({
              posOrderId: createdOrder.id,
              posOrderNumber: orderNumber,
              shiftId: shift.id,
              channel,
            }),
          },
        });
      }

      if (settleCashNow) {
        const changeDueMinor = cashTenderedMinor! - totalFiatMinor;
        const settled = await commitPosOrderPaidTx(tx, {
          orderId: createdOrder.id,
          actorStaffId: auth.staff.staffId,
          tenderType: "CASH",
          cashTenderedMinor: cashTenderedMinor!,
          changeDueMinor,
          onChainStatus: "PENDING_ONCHAIN",
        });
        return { order: settled.order, qrChallenge: null };
      }

      return { order: createdOrder, qrChallenge };
    });

    let qrMeta: Record<string, unknown> | null = null;
    if (txResult.qrChallenge) {
      const originMeta = resolveChallengeOriginDetails(req, {
        purpose: "PAYMENT",
        mode,
        wanReachable: wanProbe?.reachable ?? false,
      });
      qrMeta = {
        challengeId: txResult.qrChallenge.challengeId,
        shortCode: txResult.qrChallenge.shortCode,
        expiresAt: txResult.qrChallenge.expiresAt.toISOString(),
        amountPi: txResult.qrChallenge.paymentAmountPi,
        memo: txResult.qrChallenge.paymentMemo,
        origin: originMeta.origin,
        originKind: originMeta.originKind,
        lanOrigin: originMeta.lanOrigin,
        publicOrigin: originMeta.publicOrigin,
        wanAvailable: originMeta.wanAvailable,
        wanRequired: originMeta.wanRequired,
        warningCode: originMeta.warningCode,
        warningMessage: originMeta.warningMessage,
        qrPayload: `${originMeta.origin}/scan?c=${encodeURIComponent(
          txResult.qrChallenge.challengeId
        )}`,
      };
    }

    return NextResponse.json(
      {
        success: true,
        order: txResult.order,
        ...(qrMeta ? { qrChallenge: qrMeta } : {}),
      },
      { status: 201 }
    );
  } catch (error: any) {
    if (error instanceof PosDomainError) {
      return NextResponse.json(
        { success: false, error: error.code, message: error.message },
        { status: error.httpStatus }
      );
    }
    if (error?.code === "P2002") {
      return NextResponse.json(
        { success: false, error: "DUPLICATE_ORDER_OR_IDEMPOTENCY_KEY" },
        { status: 409 }
      );
    }
    console.error("[POS_ORDER_CREATE_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "POS_ORDER_CREATE_FAILED" },
      { status: 500 }
    );
  }
}
