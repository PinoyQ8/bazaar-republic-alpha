// Location: lib/pos/order-helpers.ts
import crypto from "crypto";

export const STROOPS_PER_PI = 10_000_000n;

export interface PosOrderItemSnapshot {
  productId: string;
  sku: string;
  name: string;
  qty: number;
  trackInventory: boolean;
  unitPiStroops: string;
  unitFiatMinor: number;
  lineTotalPiStroops: string;
  lineTotalFiatMinor: number;
}

export class PosDomainError extends Error {
  public readonly code: string;
  public readonly httpStatus: number;

  constructor(code: string, message: string, httpStatus = 400) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export function parseStroops(raw: string | number | bigint | null | undefined): bigint {
  if (typeof raw === "bigint") return raw;
  const s = String(raw ?? "0").trim();
  if (!/^-?\d+$/.test(s)) {
    throw new PosDomainError("INVALID_STROOPS", `Invalid stroops integer string: ${s}`);
  }
  return BigInt(s);
}

export function addStroops(a: string | bigint, b: string | bigint): string {
  return (parseStroops(a) + parseStroops(b)).toString();
}

export function subStroopsClampZero(a: string | bigint, b: string | bigint): string {
  const diff = parseStroops(a) - parseStroops(b);
  return (diff > 0n ? diff : 0n).toString();
}

export function mulStroops(unitStroops: string | bigint, qty: number): bigint {
  return parseStroops(unitStroops) * BigInt(qty);
}

export function applyBpsBigInt(amount: bigint, bps: number): bigint {
  if (bps <= 0 || amount <= 0n) return 0n;
  return (amount * BigInt(bps)) / 10_000n;
}

export function applyBpsInt(amountMinor: number, bps: number): number {
  if (bps <= 0 || amountMinor <= 0) return 0;
  return Math.round((amountMinor * bps) / 10_000);
}

export function stroopsToPiNumber(stroops: string | bigint): number {
  const bi = parseStroops(stroops);
  const whole = bi / STROOPS_PER_PI;
  const frac = (bi % STROOPS_PER_PI).toString().padStart(7, "0");
  return Number(`${whole}.${frac}`);
}

export function isValidObjectId(id: string | null | undefined): id is string {
  return typeof id === "string" && /^[0-9a-fA-F]{24}$/.test(id.trim());
}

export function generateShiftNumber(): string {
  const d = new Date();
  const stamp = [
    d.getUTCFullYear(),
    String(d.getUTCMonth() + 1).padStart(2, "0"),
    String(d.getUTCDate()).padStart(2, "0"),
  ].join("");
  const rand = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `SHF-${stamp}-${rand}`;
}

export function generateOrderNumber(): string {
  const d = new Date();
  const stamp = [
    d.getUTCFullYear(),
    String(d.getUTCMonth() + 1).padStart(2, "0"),
    String(d.getUTCDate()).padStart(2, "0"),
  ].join("");
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `POS-${stamp}-${rand}`;
}

export function generateReceiptToken(): string {
  return `rcpt_${crypto.randomBytes(16).toString("hex")}`;
}

export function computeReceiptHash(payload: {
  orderNumber: string;
  shiftId: string;
  cashierStaffId: string;
  items: PosOrderItemSnapshot[];
  subtotalPiStroops: string;
  taxPiStroops: string;
  discountPiStroops: string;
  totalPiStroops: string;
  totalFiatMinor: number;
  tenderType: string;
  createdAtIso: string;
}): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(payload))
    .digest("hex");
}

export function parseOrderItems(rawItems: unknown): PosOrderItemSnapshot[] {
  if (!Array.isArray(rawItems)) return [];
  return rawItems.map((item: any) => ({
    productId: String(item.productId || ""),
    sku: String(item.sku || ""),
    name: String(item.name || ""),
    qty: Number(item.qty || 0),
    trackInventory: item.trackInventory !== false,
    unitPiStroops: String(item.unitPiStroops || "0"),
    unitFiatMinor: Number(item.unitFiatMinor || 0),
    lineTotalPiStroops: String(item.lineTotalPiStroops || "0"),
    lineTotalFiatMinor: Number(item.lineTotalFiatMinor || 0),
  }));
}

/**
 * Atomically transitions a DRAFT or AWAITING_PAYMENT PosOrder to PAID inside an active Prisma $transaction:
 * - Claims status transition with `updateMany` so concurrent requests cannot double-settle or double-deduct stock.
 * - Decrements Product.stockQty (and Product.reservedQty if order was AWAITING_PAYMENT) conditionally.
 * - Appends StockMovement(SALE) records with exact balanceAfter.
 * - Updates PosShift counters (orderCount, cash/expectedCash or totalPiStroops).
 */
export async function commitPosOrderPaidTx(
  tx: any,
  params: {
    orderId: string;
    actorStaffId?: string;
    tenderType?: "CASH" | "PI_QR" | "PI_SDK" | "MIXED" | "ESCROW_48H";
    cashTenderedMinor?: number | null;
    changeDueMinor?: number | null;
    piPaymentId?: string | null;
    piTxid?: string | null;
    customerUid?: string | null;
    onChainStatus?: "NOT_REQUIRED" | "PENDING_ONCHAIN" | "ANCHORED";
  }
) {
  const order = await tx.posOrder.findUnique({
    where: { id: params.orderId },
  });

  if (!order) {
    throw new PosDomainError("ORDER_NOT_FOUND", "POS order not found.", 404);
  }

  if (order.paymentStatus === "PAID") {
    return { order, alreadyPaid: true };
  }

  if (order.paymentStatus === "VOIDED" || order.paymentStatus === "REFUNDED") {
    throw new PosDomainError(
      "ORDER_TERMINAL_STATE",
      `Cannot settle order in status ${order.paymentStatus}.`,
      409
    );
  }

  const wasReserved = order.paymentStatus === "AWAITING_PAYMENT";
  const effectiveTender = params.tenderType || order.tenderType;
  const effectiveActorStaffId = params.actorStaffId || order.cashierStaffId;

  const claim = await tx.posOrder.updateMany({
    where: {
      id: order.id,
      paymentStatus: { in: ["DRAFT", "AWAITING_PAYMENT"] },
    },
    data: {
      paymentStatus: "PAID",
      tenderType: effectiveTender,
      ...(params.onChainStatus ? { onChainStatus: params.onChainStatus } : {}),
      ...(params.cashTenderedMinor !== undefined
        ? { cashTenderedMinor: params.cashTenderedMinor }
        : {}),
      ...(params.changeDueMinor !== undefined
        ? { changeDueMinor: params.changeDueMinor }
        : {}),
      ...(params.piPaymentId ? { piPaymentId: params.piPaymentId } : {}),
      ...(params.piTxid ? { piTxid: params.piTxid } : {}),
      ...(params.customerUid ? { customerUid: params.customerUid } : {}),
      updatedAt: new Date(),
    },
  });

  if (claim.count === 0) {
    const latest = await tx.posOrder.findUnique({ where: { id: order.id } });
    if (latest?.paymentStatus === "PAID") {
      return { order: latest, alreadyPaid: true };
    }
    throw new PosDomainError(
      "ORDER_CONCURRENT_CONFLICT",
      "Order state changed concurrently; retry.",
      409
    );
  }

  const items = parseOrderItems(order.items);
  for (const item of items) {
    if (!item.trackInventory || !item.productId || item.qty <= 0) continue;

    const currentProd = await tx.product.findUnique({
      where: { id: item.productId },
      select: { id: true, sku: true, stockQty: true, reservedQty: true, trackInventory: true },
    });

    if (!currentProd || !currentProd.trackInventory) continue;

    if (!wasReserved && currentProd.stockQty - currentProd.reservedQty < item.qty) {
      throw new PosDomainError(
        "INSUFFICIENT_STOCK",
        `Insufficient available stock for ${item.sku} (${item.name}).`,
        409
      );
    }

    const decrementReserved =
      wasReserved && currentProd.reservedQty >= item.qty ? item.qty : 0;

    const updated = await tx.product.updateMany({
      where: {
        id: item.productId,
        stockQty: { gte: item.qty },
        ...(decrementReserved > 0 ? { reservedQty: { gte: decrementReserved } } : {}),
      },
      data: {
        stockQty: { decrement: item.qty },
        ...(decrementReserved > 0
          ? { reservedQty: { decrement: decrementReserved } }
          : {}),
      },
    });

    if (updated.count === 0) {
      throw new PosDomainError(
        "INSUFFICIENT_STOCK",
        `Concurrent stock depletion for ${item.sku} (${item.name}).`,
        409
      );
    }

    const afterProd = await tx.product.findUnique({
      where: { id: item.productId },
      select: { stockQty: true },
    });

    await tx.stockMovement.create({
      data: {
        productId: item.productId,
        deltaQty: -item.qty,
        balanceAfter: afterProd?.stockQty ?? 0,
        reason: "SALE",
        orderId: order.id,
        shiftId: order.shiftId,
        actorStaffId: effectiveActorStaffId,
        note: `Order ${order.orderNumber} (${effectiveTender})`,
      },
    });
  }

  // Update shift aggregates
  const shift = await tx.posShift.findUnique({
    where: { id: order.shiftId },
  });

  if (shift) {
    const isCash = effectiveTender === "CASH";
    const isPi =
      effectiveTender === "PI_QR" ||
      effectiveTender === "PI_SDK" ||
      effectiveTender === "ESCROW_48H";

    const nextTotalPiStroops = isPi
      ? addStroops(shift.totalPiStroops || "0", order.totalPiStroops || "0")
      : shift.totalPiStroops || "0";

    await tx.posShift.update({
      where: { id: shift.id },
      data: {
        orderCount: { increment: 1 },
        ...(isCash
          ? {
              totalCashMinor: { increment: order.totalFiatMinor },
              expectedCashMinor: { increment: order.totalFiatMinor },
            }
          : {}),
        ...(isPi ? { totalPiStroops: nextTotalPiStroops } : {}),
      },
    });
  }

  const finalized = await tx.posOrder.findUnique({ where: { id: order.id } });
  return { order: finalized, alreadyPaid: false };
}
