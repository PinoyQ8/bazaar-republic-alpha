// Location: app/pos/page.tsx
"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Banknote,
  Barcode,
  CheckCircle2,
  Clock,
  Hand,
  Minus,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  ShoppingCart,
  Trash2,
  WifiOff,
} from "lucide-react";
import { usePos } from "@/components/pos/PosContext";
import { useMarketplaceMode } from "@/hooks/useMarketplaceMode";
import {
  SoloHostQrModal,
  type ApprovedChallengeResult,
  type ExistingQrChallengeInput,
} from "@/components/auth/SoloHostQrModal";
import {
  DirectU2UQrModal,
  type DirectU2UOrderTarget,
  type DirectU2UVerifiedResult,
} from "@/components/pos/DirectU2UQrModal";
import { PalmWavePosModal } from "@/components/pos/PalmWavePosModal";
import {
  formatFiatMinor,
  formatStroopsToPi,
  majorToFiatMinor,
} from "@/lib/pos/format";

interface PosProduct {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  category: "BEVERAGE" | "FOOD" | "RETAIL" | "SERVICE" | "CUSTOM";
  pricePiStroops: string;
  priceFiatMinor: number;
  trackInventory: boolean;
  stockQty: number;
  reservedQty: number;
  availableQty: number;
  lowStockThreshold: number;
  isLowStock: boolean;
}

interface CartLine {
  product: PosProduct;
  qty: number;
}

interface CompletedReceiptBanner {
  orderId: string;
  orderNumber: string;
  receiptToken: string;
  tenderType: string;
  totalPiStroops: string;
  totalFiatMinor: number;
  changeDueMinor?: number | null;
}

const CATEGORIES = ["ALL", "BEVERAGE", "FOOD", "RETAIL", "SERVICE", "CUSTOM"] as const;

function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `pos_${crypto.randomUUID()}`;
  }
  return `pos_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export default function PosRegisterPage() {
  const { staff, shift, terminalId, refreshShift } = usePos();
  const {
    currency,
    taxRateBps,
    allowOfflineCash,
    solohostMode,
    wanAvailable,
    runtimeLoaded,
  } = useMarketplaceMode();

  const [products, setProducts] = useState<PosProduct[]>([]);
  const [loadingProducts, setLoadingProducts] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [discountPctInput, setDiscountPctInput] = useState<string>("0");

  // Cash tender state
  const [cashTenderInput, setCashTenderInput] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{
    tone: "info" | "error" | "success";
    text: string;
  } | null>(null);
  const [lastReceipt, setLastReceipt] = useState<CompletedReceiptBanner | null>(
    null
  );

  // Quick open shift state
  const [openingShiftBusy, setOpeningShiftBusy] = useState<boolean>(false);

  // Active Pi QR modal challenge state
  const [activeQrOrder, setActiveQrOrder] = useState<{
    orderId: string;
    orderNumber: string;
    receiptToken: string;
    totalPiStroops: string;
    totalFiatMinor: number;
    amountPi: number;
    memo: string;
    challenge: ExistingQrChallengeInput;
  } | null>(null);

  // Active Direct U2U Horizon Watcher modal state
  const [activeU2UOrder, setActiveU2UOrder] =
    useState<DirectU2UOrderTarget | null>(null);
  const [palmModalOpen, setPalmModalOpen] = useState<boolean>(false);

  const scanInputRef = useRef<HTMLInputElement | null>(null);

  const isWanOffline =
    runtimeLoaded && (!wanAvailable || solohostMode === "lan_only");
  const isFiatEnabled = currency.toUpperCase() !== "PI";

  const loadProducts = useCallback(async () => {
    setLoadingProducts(true);
    try {
      const res = await fetch("/api/pos/products", {
        cache: "no-store",
        credentials: "include",
      });
      const data = await res.json().catch(() => null);
      if (res.ok && Array.isArray(data?.products)) {
        setProducts(data.products);
      }
    } finally {
      setLoadingProducts(false);
    }
  }, []);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  const addProductToCart = useCallback((product: PosProduct) => {
    setFeedback(null);
    setCart((prev) => {
      const existing = prev.find((l) => l.product.id === product.id);
      const nextQty = (existing?.qty || 0) + 1;
      if (product.trackInventory && nextQty > product.availableQty) {
        setFeedback({
          tone: "error",
          text: `Only ${product.availableQty} available in stock for ${product.name}.`,
        });
        return prev;
      }
      if (existing) {
        return prev.map((l) =>
          l.product.id === product.id ? { ...l, qty: nextQty } : l
        );
      }
      return [...prev, { product, qty: 1 }];
    });
  }, []);

  const updateCartQty = useCallback((productId: string, delta: number) => {
    setFeedback(null);
    setCart((prev) => {
      const target = prev.find((l) => l.product.id === productId);
      if (!target) return prev;
      const nextQty = target.qty + delta;
      if (nextQty <= 0) {
        return prev.filter((l) => l.product.id !== productId);
      }
      if (target.product.trackInventory && nextQty > target.product.availableQty) {
        setFeedback({
          tone: "error",
          text: `Max available stock (${target.product.availableQty}) reached for ${target.product.name}.`,
        });
        return prev;
      }
      return prev.map((l) =>
        l.product.id === productId ? { ...l, qty: nextQty } : l
      );
    });
  }, []);

  const handleScannerKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    const raw = searchQuery.trim();
    if (!raw) return;
    const lower = raw.toLowerCase();

    const exactMatch = products.find(
      (p) =>
        (p.barcode && p.barcode.toLowerCase() === lower) ||
        p.sku.toLowerCase() === lower
    );

    if (exactMatch) {
      e.preventDefault();
      addProductToCart(exactMatch);
      setSearchQuery("");
      setFeedback({
        tone: "info",
        text: `Scanned +1 ${exactMatch.name} (${exactMatch.sku})`,
      });
    }
  };

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const matchCat =
        selectedCategory === "ALL" || p.category === selectedCategory;
      const matchSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode && p.barcode.toLowerCase().includes(q));
      return matchCat && matchSearch;
    });
  }, [products, selectedCategory, searchQuery]);

  // Exact BigInt stroop + integer fiat minor calculations
  const totals = useMemo(() => {
    let subtotalPi = 0n;
    let subtotalFiat = 0;

    for (const line of cart) {
      subtotalPi += BigInt(line.product.pricePiStroops || "0") * BigInt(line.qty);
      subtotalFiat += (line.product.priceFiatMinor || 0) * line.qty;
    }

    const maxPct = (staff?.maxDiscountBps ?? 0) / 100;
    const parsedPct = Math.max(
      0,
      Math.min(Number.parseFloat(discountPctInput) || 0, maxPct)
    );
    const discountBps = Math.round(parsedPct * 100);

    const discountPi = (subtotalPi * BigInt(discountBps)) / 10_000n;
    const afterDiscountPi = subtotalPi - discountPi;
    const taxPi = (afterDiscountPi * BigInt(taxRateBps || 0)) / 10_000n;
    const totalPi = afterDiscountPi + taxPi;

    const discountFiat = Math.round((subtotalFiat * discountBps) / 10_000);
    const afterDiscountFiat = Math.max(0, subtotalFiat - discountFiat);
    const taxFiat = Math.round((afterDiscountFiat * (taxRateBps || 0)) / 10_000);
    const totalFiatMinor = afterDiscountFiat + taxFiat;

    const tenderedMinor = isFiatEnabled
      ? majorToFiatMinor(cashTenderInput, currency)
      : totalFiatMinor;
    const changeDueMinor =
      cashTenderInput.trim() !== ""
        ? tenderedMinor - totalFiatMinor
        : 0;

    return {
      discountBps,
      subtotalPi,
      discountPi,
      taxPi,
      totalPi,
      subtotalFiat,
      discountFiat,
      taxFiat,
      totalFiatMinor,
      tenderedMinor,
      changeDueMinor,
    };
  }, [
    cart,
    discountPctInput,
    staff?.maxDiscountBps,
    taxRateBps,
    cashTenderInput,
    currency,
    isFiatEnabled,
  ]);

  const handleQuickOpenShift = async () => {
    setOpeningShiftBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/pos/shifts/open", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ terminalId, openingCashMinor: 0 }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setFeedback({
          tone: "error",
          text: data?.message || data?.error || "Failed to open shift.",
        });
        return;
      }
      await refreshShift();
      setFeedback({
        tone: "success",
        text: `Shift ${data.shift?.shiftNumber} opened on ${terminalId}.`,
      });
    } catch {
      setFeedback({ tone: "error", text: "Unable to open shift." });
    } finally {
      setOpeningShiftBusy(false);
    }
  };

  const handleCashCheckout = async (parkAsDraft = false) => {
    if (cart.length === 0 || submitting) return;
    if (!shift) {
      setFeedback({ tone: "error", text: "Open a shift before ringing sales." });
      return;
    }
    if (!parkAsDraft && !allowOfflineCash && isWanOffline) {
      setFeedback({
        tone: "error",
        text: "Offline cash sales are disabled in store settings.",
      });
      return;
    }

    const effectiveCashMinor = isFiatEnabled
      ? cashTenderInput.trim() === ""
        ? totals.totalFiatMinor
        : totals.tenderedMinor
      : totals.totalFiatMinor;

    if (!parkAsDraft && effectiveCashMinor < totals.totalFiatMinor) {
      setFeedback({
        tone: "error",
        text: "Cash tendered is less than the order total.",
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    setLastReceipt(null);

    try {
      const res = await fetch("/api/pos/orders", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: createIdempotencyKey(),
          shiftId: shift.id,
          terminalId,
          tenderType: "CASH",
          discountBps: totals.discountBps,
          items: cart.map((l) => ({ productId: l.product.id, qty: l.qty })),
          ...(!parkAsDraft ? { cashTenderedMinor: effectiveCashMinor } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success || !data?.order) {
        setFeedback({
          tone: "error",
          text: data?.message || data?.error || "Cash checkout failed.",
        });
        return;
      }

      const ord = data.order;
      setCart([]);
      setCashTenderInput("");
      setDiscountPctInput("0");

      if (parkAsDraft) {
        setFeedback({
          tone: "info",
          text: `Order ${ord.orderNumber} parked as DRAFT. Settle anytime in Orders.`,
        });
      } else {
        setLastReceipt({
          orderId: ord.id,
          orderNumber: ord.orderNumber,
          receiptToken: ord.receiptToken,
          tenderType: ord.tenderType,
          totalPiStroops: ord.totalPiStroops,
          totalFiatMinor: ord.totalFiatMinor,
          changeDueMinor: ord.changeDueMinor,
        });
        setFeedback({
          tone: "success",
          text: `Sale ${ord.orderNumber} settled in Cash.`,
        });
      }

      await Promise.all([loadProducts(), refreshShift()]);
      scanInputRef.current?.focus();
    } catch {
      setFeedback({ tone: "error", text: "POS server unreachable." });
    } finally {
      setSubmitting(false);
    }
  };

  const handlePiQrCheckout = async () => {
    if (cart.length === 0 || submitting) return;
    if (!shift) {
      setFeedback({ tone: "error", text: "Open a shift before ringing sales." });
      return;
    }
    if (isWanOffline) {
      setFeedback({
        tone: "error",
        text: "WAN_REQUIRED: Pi Wallet QR requires internet/HTTPS. Use Cash or Park Order while offline.",
      });
      return;
    }
    if (totals.totalPi <= 0n) {
      setFeedback({
        tone: "error",
        text: "Order Pi total must be greater than 0 for Pi QR checkout.",
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    setLastReceipt(null);

    try {
      const res = await fetch("/api/pos/orders", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: createIdempotencyKey(),
          shiftId: shift.id,
          terminalId,
          tenderType: "PI_QR",
          discountBps: totals.discountBps,
          items: cart.map((l) => ({ productId: l.product.id, qty: l.qty })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success || !data?.order || !data?.qrChallenge) {
        setFeedback({
          tone: "error",
          text: data?.message || data?.error || "Failed to start Pi QR checkout.",
        });
        return;
      }

      const ord = data.order;
      const qr = data.qrChallenge;
      setActiveQrOrder({
        orderId: ord.id,
        orderNumber: ord.orderNumber,
        receiptToken: ord.receiptToken,
        totalPiStroops: ord.totalPiStroops,
        totalFiatMinor: ord.totalFiatMinor,
        amountPi: qr.amountPi,
        memo: qr.memo,
        challenge: {
          challengeId: qr.challengeId,
          shortCode: qr.shortCode,
          qrPayload: qr.qrPayload,
          mode: qr.mode,
          originKind: qr.originKind,
          lanOrigin: qr.lanOrigin,
          publicOrigin: qr.publicOrigin,
          wanAvailable: qr.wanAvailable,
          warningCode: qr.warningCode,
          warningMessage: qr.warningMessage,
        },
      });
      await loadProducts();
    } catch {
      setFeedback({ tone: "error", text: "POS server unreachable." });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDirectU2UCheckout = async () => {
    if (cart.length === 0 || submitting) return;
    if (!shift) {
      setFeedback({ tone: "error", text: "Open a shift before ringing sales." });
      return;
    }
    if (totals.totalPi <= 0n) {
      setFeedback({
        tone: "error",
        text: "Order Pi total must be greater than 0 for Direct U2U Pi transfer.",
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    setLastReceipt(null);

    try {
      const res = await fetch("/api/pos/orders", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: createIdempotencyKey(),
          shiftId: shift.id,
          terminalId,
          tenderType: "PI_SDK",
          discountBps: totals.discountBps,
          items: cart.map((l) => ({ productId: l.product.id, qty: l.qty })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success || !data?.order) {
        setFeedback({
          tone: "error",
          text:
            data?.message ||
            data?.error ||
            "Failed to create Direct U2U POS order.",
        });
        return;
      }

      const ord = data.order;
      setActiveU2UOrder({
        orderId: ord.id,
        orderNumber: ord.orderNumber,
        receiptToken: ord.receiptToken,
        totalPiStroops: ord.totalPiStroops,
        totalFiatMinor: ord.totalFiatMinor,
      });
      await loadProducts();
    } catch {
      setFeedback({ tone: "error", text: "POS server unreachable." });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDirectU2UVerified = useCallback(
    async (result: DirectU2UVerifiedResult) => {
      setActiveU2UOrder(null);
      setCart([]);
      setDiscountPctInput("0");
      setLastReceipt({
        orderId: result.orderId,
        orderNumber: result.orderNumber,
        receiptToken: result.receiptToken,
        tenderType: "PI_U2U",
        totalPiStroops: result.totalPiStroops,
        totalFiatMinor: result.totalFiatMinor,
      });
      setFeedback({
        tone: "success",
        text: `Direct U2U transfer verified on Pi ${result.network.toUpperCase()} Horizon for ${result.orderNumber}!`,
      });
      await Promise.all([loadProducts(), refreshShift()]);
    },
    [loadProducts, refreshShift]
  );

  const handleQrPaymentApproved = useCallback(
    async (_result: ApprovedChallengeResult) => {
      if (!activeQrOrder) return;
      const finished = activeQrOrder;
      setActiveQrOrder(null);
      setCart([]);
      setDiscountPctInput("0");
      setLastReceipt({
        orderId: finished.orderId,
        orderNumber: finished.orderNumber,
        receiptToken: finished.receiptToken,
        tenderType: "PI_QR",
        totalPiStroops: finished.totalPiStroops,
        totalFiatMinor: finished.totalFiatMinor,
      });
      setFeedback({
        tone: "success",
        text: `Pi Wallet payment confirmed for ${finished.orderNumber}!`,
      });
      await Promise.all([loadProducts(), refreshShift()]);
    },
    [activeQrOrder, loadProducts, refreshShift]
  );

  return (
    <div className="space-y-4">
      {!shift && (
        <div className="rounded-2xl border border-amber-700/70 bg-amber-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-amber-100">
            <Clock className="h-4 w-4 text-amber-400 shrink-0" />
            <span>
              No open shift on <strong className="font-mono">{terminalId}</strong>. Open a shift before completing counter sales.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={openingShiftBusy}
              onClick={() => void handleQuickOpenShift()}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-mono text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {openingShiftBusy ? "Opening..." : "Quick Open Shift (0 Float)"}
            </button>
            <Link
              href="/pos/shifts"
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-700 bg-slate-900 hover:border-slate-600 text-slate-200 font-mono text-xs inline-flex items-center"
            >
              Set Opening Float
            </Link>
          </div>
        </div>
      )}

      {lastReceipt && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl border border-emerald-700/70 bg-emerald-950/35 p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
            <div className="text-xs space-y-0.5">
              <div className="font-semibold text-emerald-200">
                Order {lastReceipt.orderNumber} Paid ({lastReceipt.tenderType})
              </div>
              <div className="font-mono text-slate-300 tabular-nums">
                Total: {formatStroopsToPi(lastReceipt.totalPiStroops)} π
                {isFiatEnabled
                  ? ` · ${formatFiatMinor(lastReceipt.totalFiatMinor, currency)}`
                  : ""}
                {typeof lastReceipt.changeDueMinor === "number" &&
                lastReceipt.changeDueMinor > 0 &&
                isFiatEnabled
                  ? ` · Change Due: ${formatFiatMinor(lastReceipt.changeDueMinor, currency)}`
                  : ""}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href={`/receipt/${encodeURIComponent(lastReceipt.receiptToken)}`}
              target="_blank"
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-mono text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print / Digital Receipt</span>
            </Link>
            <button
              type="button"
              onClick={() => setLastReceipt(null)}
              className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-700 bg-slate-900 text-xs text-slate-300 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-xl border px-3.5 py-2.5 text-xs ${
            feedback.tone === "error"
              ? "border-rose-800/70 bg-rose-950/40 text-rose-200"
              : feedback.tone === "success"
              ? "border-emerald-800/70 bg-emerald-950/40 text-emerald-200"
              : "border-cyan-800/70 bg-cyan-950/35 text-cyan-200"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_400px] xl:grid-cols-[1fr_430px] gap-5 items-start">
        {/* LEFT: Scanner, Filters & Product Grid */}
        <section className="space-y-4 min-w-0">
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 space-y-3">
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                <input
                  ref={scanInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={handleScannerKeyDown}
                  placeholder="Scan barcode / SKU (press Enter to add) or search product..."
                  className="w-full min-h-[46px] rounded-xl border border-slate-800 bg-slate-950 pl-9 pr-10 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                <Barcode className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-emerald-500/70" />
              </div>
              <button
                type="button"
                onClick={() => void loadProducts()}
                aria-label="Refresh product catalog"
                className="min-h-[46px] min-w-[46px] rounded-xl border border-slate-800 bg-slate-950 hover:border-slate-700 text-slate-300 inline-flex items-center justify-center cursor-pointer"
              >
                <RefreshCw
                  className={`h-4 w-4 ${loadingProducts ? "animate-spin" : ""}`}
                />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`min-h-[36px] px-3 py-1 rounded-lg font-mono text-[11px] font-semibold uppercase transition-colors cursor-pointer ${
                    selectedCategory === cat
                      ? "bg-emerald-500/20 border border-emerald-600/80 text-emerald-200"
                      : "bg-slate-950 border border-slate-800 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {loadingProducts && products.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-10 text-center font-mono text-xs text-slate-400">
              Loading store catalog...
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/50 p-10 text-center space-y-2">
              <p className="font-mono text-sm font-semibold text-slate-200">
                {products.length === 0
                  ? "No products in inventory yet."
                  : "No products match your search."}
              </p>
              <p className="text-xs text-slate-400">
                {products.length === 0 ? (
                  <>
                    Add SKUs in{" "}
                    <Link
                      href="/pos/inventory"
                      className="text-emerald-400 underline"
                    >
                      Inventory
                    </Link>{" "}
                    to begin ringing sales.
                  </>
                ) : (
                  "Clear your search or select another category."
                )}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
              {filteredProducts.map((product) => {
                const soldOut = product.trackInventory && product.availableQty <= 0;
                const inCartQty =
                  cart.find((l) => l.product.id === product.id)?.qty || 0;
                return (
                  <button
                    key={product.id}
                    type="button"
                    disabled={soldOut}
                    onClick={() => addProductToCart(product)}
                    className={`text-left rounded-2xl border p-3.5 flex flex-col justify-between gap-3 transition-colors ${
                      soldOut
                        ? "border-slate-800/70 bg-slate-900/40 opacity-50 cursor-not-allowed"
                        : inCartQty > 0
                        ? "border-emerald-600/80 bg-emerald-950/20 hover:bg-emerald-950/35 cursor-pointer"
                        : "border-slate-800 bg-slate-900 hover:border-slate-600 cursor-pointer"
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-mono text-[10px] text-slate-400 uppercase truncate">
                          {product.sku}
                        </span>
                        {inCartQty > 0 && (
                          <span className="shrink-0 rounded-full bg-emerald-500 text-slate-950 font-mono text-[10px] font-bold px-1.5 py-0.5 tabular-nums">
                            ×{inCartQty}
                          </span>
                        )}
                      </div>
                      <h2 className="text-sm font-semibold text-slate-100 leading-snug line-clamp-2">
                        {product.name}
                      </h2>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-slate-800/80">
                      <div className="font-mono text-sm font-bold text-amber-300 tabular-nums">
                        {formatStroopsToPi(product.pricePiStroops)} π
                      </div>
                      {isFiatEnabled && (
                        <div className="font-mono text-xs text-slate-300 tabular-nums">
                          {formatFiatMinor(product.priceFiatMinor, currency)}
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-1 pt-0.5">
                        <span className="font-mono text-[10px] text-slate-500">
                          {product.category}
                        </span>
                        {product.trackInventory ? (
                          <span
                            className={`font-mono text-[10px] font-semibold tabular-nums ${
                              soldOut
                                ? "text-rose-400"
                                : product.isLowStock
                                ? "text-amber-400"
                                : "text-emerald-400"
                            }`}
                          >
                            {soldOut
                              ? "Sold Out"
                              : `${product.availableQty} left`}
                          </span>
                        ) : (
                          <span className="font-mono text-[10px] text-cyan-400">
                            Open
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* RIGHT: Cart & Tender Panel */}
        <aside className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-4 lg:sticky lg:top-[72px]">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200 flex items-center gap-2">
              <ShoppingCart className="h-4 w-4 text-emerald-400" />
              <span>
                Active Cart ({cart.reduce((s, l) => s + l.qty, 0)} items)
              </span>
            </h2>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => setCart([])}
                className="font-mono text-[11px] text-rose-300 hover:text-rose-200 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          {cart.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 font-mono">
              Tap products or scan a barcode to build an order.
            </div>
          ) : (
            <div className="max-h-[300px] overflow-y-auto space-y-2 pr-1">
              {cart.map((line) => {
                const linePi =
                  BigInt(line.product.pricePiStroops || "0") * BigInt(line.qty);
                const lineFiat = (line.product.priceFiatMinor || 0) * line.qty;
                return (
                  <div
                    key={line.product.id}
                    className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-slate-100 truncate">
                        {line.product.name}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {formatStroopsToPi(linePi)} π
                        {isFiatEnabled
                          ? ` · ${formatFiatMinor(lineFiat, currency)}`
                          : ""}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Decrease ${line.product.name}`}
                        onClick={() => updateCartQty(line.product.id, -1)}
                        className="h-8 w-8 rounded-lg border border-slate-800 bg-slate-900 hover:bg-slate-800 inline-flex items-center justify-center text-slate-200 cursor-pointer"
                      >
                        {line.qty === 1 ? (
                          <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                        ) : (
                          <Minus className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <span className="w-7 text-center font-mono text-xs font-bold tabular-nums">
                        {line.qty}
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase ${line.product.name}`}
                        onClick={() => updateCartQty(line.product.id, 1)}
                        className="h-8 w-8 rounded-lg border border-slate-800 bg-slate-900 hover:bg-slate-800 inline-flex items-center justify-center text-slate-200 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Discount & Totals */}
          <div className="border-t border-slate-800 pt-3 space-y-2 text-xs">
            {(staff?.maxDiscountBps ?? 0) > 0 && (
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="pos-discount-pct"
                  className="text-slate-400 font-mono text-[11px]"
                >
                  Discount % (max {(staff?.maxDiscountBps ?? 0) / 100}%)
                </label>
                <input
                  id="pos-discount-pct"
                  type="number"
                  min={0}
                  max={(staff?.maxDiscountBps ?? 0) / 100}
                  step="0.5"
                  value={discountPctInput}
                  onChange={(e) => setDiscountPctInput(e.target.value)}
                  className="w-20 rounded-lg border border-slate-800 bg-slate-950 px-2 py-1 text-right font-mono text-xs tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            )}

            <div className="flex justify-between text-slate-400 font-mono tabular-nums">
              <span>Subtotal</span>
              <span>
                {formatStroopsToPi(totals.subtotalPi)} π
                {isFiatEnabled
                  ? ` · ${formatFiatMinor(totals.subtotalFiat, currency)}`
                  : ""}
              </span>
            </div>

            {totals.discountBps > 0 && (
              <div className="flex justify-between text-emerald-400 font-mono tabular-nums">
                <span>Discount ({(totals.discountBps / 100).toFixed(1)}%)</span>
                <span>
                  -{formatStroopsToPi(totals.discountPi)} π
                  {isFiatEnabled
                    ? ` · -${formatFiatMinor(totals.discountFiat, currency)}`
                    : ""}
                </span>
              </div>
            )}

            {taxRateBps > 0 && (
              <div className="flex justify-between text-slate-400 font-mono tabular-nums">
                <span>Tax ({(taxRateBps / 100).toFixed(2)}%)</span>
                <span>
                  {formatStroopsToPi(totals.taxPi)} π
                  {isFiatEnabled
                    ? ` · ${formatFiatMinor(totals.taxFiat, currency)}`
                    : ""}
                </span>
              </div>
            )}

            <div className="flex justify-between items-baseline pt-2 border-t border-slate-800 font-mono">
              <span className="text-xs uppercase font-semibold text-slate-300">
                Total Due
              </span>
              <div className="text-right tabular-nums">
                <div className="text-lg font-bold text-amber-300">
                  {formatStroopsToPi(totals.totalPi)} π
                </div>
                {isFiatEnabled && (
                  <div className="text-xs font-semibold text-slate-200">
                    {formatFiatMinor(totals.totalFiatMinor, currency)}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Cash Tender Input */}
          {isFiatEnabled && cart.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="pos-cash-tendered"
                  className="font-mono text-[11px] text-slate-400"
                >
                  Cash Received ({currency})
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setCashTenderInput(
                      (totals.totalFiatMinor / 100).toFixed(2)
                    )
                  }
                  className="font-mono text-[10px] text-emerald-400 hover:underline cursor-pointer"
                >
                  Exact
                </button>
              </div>
              <input
                id="pos-cash-tendered"
                type="number"
                step="0.01"
                min="0"
                value={cashTenderInput}
                onChange={(e) => setCashTenderInput(e.target.value)}
                placeholder={formatFiatMinor(totals.totalFiatMinor, currency)}
                className="w-full min-h-[42px] rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 font-mono text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
              {cashTenderInput.trim() !== "" && (
                <div
                  className={`flex justify-between font-mono text-xs font-semibold tabular-nums ${
                    totals.changeDueMinor >= 0
                      ? "text-emerald-300"
                      : "text-rose-300"
                  }`}
                >
                  <span>
                    {totals.changeDueMinor >= 0 ? "Change Due" : "Short By"}
                  </span>
                  <span>
                    {formatFiatMinor(Math.abs(totals.changeDueMinor), currency)}
                  </span>
                </div>
              )}
            </div>
          )}

          {isWanOffline && (
            <div className="rounded-xl border border-amber-800/70 bg-amber-950/30 p-3 flex items-start gap-2 text-[11px] text-amber-200">
              <WifiOff className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
              <span>
                <strong>WAN_REQUIRED:</strong> Pi Wallet QR is paused while offline/LAN-only. Cash sales and Draft orders remain 100% operational.
              </span>
            </div>
          )}

          {/* Checkout Action Buttons */}
          <div className="space-y-2">
            <button
              type="button"
              disabled={cart.length === 0 || submitting || !shift}
              onClick={() => void handleCashCheckout(false)}
              className="w-full min-h-[48px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Banknote className="h-4 w-4" />
              <span>{submitting ? "Processing..." : "Complete Cash Sale"}</span>
            </button>

            <button
              type="button"
              disabled={cart.length === 0 || submitting || !shift}
              onClick={() => void handleDirectU2UCheckout()}
              className="w-full min-h-[48px] rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-mono text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <QrCode className="h-4 w-4 shrink-0" />
              <span>Direct U2U Pi QR (Instant · Horizon)</span>
            </button>

            <button
              type="button"
              disabled={cart.length === 0 || submitting}
              onClick={() => setPalmModalOpen(true)}
              className="w-full min-h-[44px] rounded-xl border border-teal-700/80 bg-teal-950/50 hover:border-teal-500 disabled:opacity-40 text-teal-200 font-mono text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Hand className="h-4 w-4 shrink-0 text-teal-400" />
              <span>Palm Wave + 4-Digit PIN (≤15 π · Phase 2 Lab)</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={
                  cart.length === 0 || submitting || !shift || isWanOffline
                }
                onClick={() => void handlePiQrCheckout()}
                className="min-h-[46px] rounded-xl bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-mono text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                {isWanOffline ? (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>WAN_REQUIRED</span>
                  </>
                ) : (
                  <>
                    <QrCode className="h-4 w-4" />
                    <span>Pi Wallet QR</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={cart.length === 0 || submitting || !shift}
                onClick={() => void handleCashCheckout(true)}
                className="min-h-[46px] rounded-xl border border-slate-700 bg-slate-950 hover:border-slate-600 disabled:opacity-40 text-slate-200 font-mono text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                Park Draft
              </button>
            </div>
          </div>
        </aside>
      </div>

      <DirectU2UQrModal
        open={Boolean(activeU2UOrder)}
        order={activeU2UOrder}
        onClose={() => setActiveU2UOrder(null)}
        onVerified={handleDirectU2UVerified}
      />

      <PalmWavePosModal
        open={palmModalOpen}
        cartSubtotalStroops={totals.subtotalPi - totals.discountPi}
        terminalId={terminalId}
        onClose={() => setPalmModalOpen(false)}
        onSwitchToDirectU2U={() => void handleDirectU2UCheckout()}
      />

      <SoloHostQrModal
        open={Boolean(activeQrOrder)}
        purpose="PAYMENT"
        payment={
          activeQrOrder
            ? {
                amountPi: activeQrOrder.amountPi,
                memo: activeQrOrder.memo,
                orderId: activeQrOrder.orderNumber,
              }
            : undefined
        }
        existingChallenge={activeQrOrder?.challenge ?? null}
        onClose={() => setActiveQrOrder(null)}
        onApproved={handleQrPaymentApproved}
      />
    </div>
  );
}
