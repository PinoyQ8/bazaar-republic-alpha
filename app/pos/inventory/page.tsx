// Location: app/pos/inventory/page.tsx
"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  Edit3,
  Plus,
  RefreshCw,
} from "lucide-react";
import { usePos } from "@/components/pos/PosContext";
import { useMarketplaceMode } from "@/hooks/useMarketplaceMode";
import {
  fiatMinorToMajorInput,
  formatFiatMinor,
  formatStroopsToPi,
  majorToFiatMinor,
  piStringToStroops,
} from "@/lib/pos/format";

interface InventoryProduct {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  category: "BEVERAGE" | "FOOD" | "RETAIL" | "SERVICE" | "CUSTOM";
  pricePiStroops: string;
  priceFiatMinor: number;
  costFiatMinor: number | null;
  trackInventory: boolean;
  stockQty: number;
  reservedQty: number;
  availableQty: number;
  lowStockThreshold: number;
  isActive: boolean;
  isGuestVisible: boolean;
  isLowStock: boolean;
}

const CATEGORIES = ["BEVERAGE", "FOOD", "RETAIL", "SERVICE", "CUSTOM"] as const;
const ADJUST_REASONS = [
  "RESTOCK",
  "ADJUSTMENT",
  "SPOILAGE",
  "WHOLESALE_DELIVERY",
] as const;

export default function PosInventoryPage() {
  const { staff, shift } = usePos();
  const { currency } = useMarketplaceMode();

  const [products, setProducts] = useState<InventoryProduct[]>([]);
  const [lowStockItems, setLowStockItems] = useState<InventoryProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{
    tone: "ok" | "err";
    text: string;
  } | null>(null);

  // Create/Edit Product form modal state
  const [editingProduct, setEditingProduct] = useState<InventoryProduct | null>(
    null
  );
  const [showProductForm, setShowProductForm] = useState(false);
  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [name, setName] = useState("");
  const [category, setCategory] =
    useState<(typeof CATEGORIES)[number]>("RETAIL");
  const [pricePiInput, setPricePiInput] = useState("1");
  const [priceFiatInput, setPriceFiatInput] = useState("0");
  const [costFiatInput, setCostFiatInput] = useState("");
  const [trackInventory, setTrackInventory] = useState(true);
  const [initialStockQty, setInitialStockQty] = useState("10");
  const [lowStockThreshold, setLowStockThreshold] = useState("5");
  const [isGuestVisible, setIsGuestVisible] = useState(true);
  const [isActive, setIsActive] = useState(true);
  const [savingProduct, setSavingProduct] = useState(false);

  // Stock adjustment modal state
  const [adjustTarget, setAdjustTarget] = useState<InventoryProduct | null>(null);
  const [adjustDelta, setAdjustDelta] = useState("10");
  const [adjustReason, setAdjustReason] =
    useState<(typeof ADJUST_REASONS)[number]>("RESTOCK");
  const [adjustNote, setAdjustNote] = useState("");
  const [adjusting, setAdjusting] = useState(false);

  const canManage = Boolean(
    staff?.canAdjustStock ||
      staff?.staffRole === "OWNER" ||
      staff?.staffRole === "MANAGER"
  );
  const displayCurrency = currency.toUpperCase() === "PI" ? "USD" : currency;

  const fetchInventory = useCallback(async () => {
    setLoading(true);
    try {
      const [prodRes, lowRes] = await Promise.all([
        fetch("/api/pos/products?includeInactive=1", {
          cache: "no-store",
          credentials: "include",
        }),
        fetch("/api/pos/inventory/low-stock", {
          cache: "no-store",
          credentials: "include",
        }),
      ]);
      const prodData = await prodRes.json().catch(() => null);
      const lowData = await lowRes.json().catch(() => null);
      if (prodRes.ok && Array.isArray(prodData?.products)) {
        setProducts(prodData.products);
      }
      if (lowRes.ok && Array.isArray(lowData?.items)) {
        setLowStockItems(lowData.items);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchInventory();
  }, [fetchInventory]);

  const openCreateModal = () => {
    setEditingProduct(null);
    setSku("");
    setBarcode("");
    setName("");
    setCategory("RETAIL");
    setPricePiInput("1");
    setPriceFiatInput("0");
    setCostFiatInput("");
    setTrackInventory(true);
    setInitialStockQty("10");
    setLowStockThreshold("5");
    setIsGuestVisible(true);
    setIsActive(true);
    setShowProductForm(true);
  };

  const openEditModal = (prod: InventoryProduct) => {
    setEditingProduct(prod);
    setSku(prod.sku);
    setBarcode(prod.barcode || "");
    setName(prod.name);
    setCategory(prod.category);
    setPricePiInput(formatStroopsToPi(prod.pricePiStroops, 7));
    setPriceFiatInput(fiatMinorToMajorInput(prod.priceFiatMinor, displayCurrency));
    setCostFiatInput(
      prod.costFiatMinor !== null
        ? fiatMinorToMajorInput(prod.costFiatMinor, displayCurrency)
        : ""
    );
    setTrackInventory(prod.trackInventory);
    setLowStockThreshold(String(prod.lowStockThreshold));
    setIsGuestVisible(prod.isGuestVisible);
    setIsActive(prod.isActive);
    setShowProductForm(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    setSavingProduct(true);
    setNotice(null);

    try {
      const payload: Record<string, unknown> = {
        sku: sku.trim().toUpperCase(),
        barcode: barcode.trim() || null,
        name: name.trim(),
        category,
        pricePiStroops: piStringToStroops(pricePiInput),
        priceFiatMinor: majorToFiatMinor(priceFiatInput, displayCurrency),
        costFiatMinor:
          costFiatInput.trim() !== ""
            ? majorToFiatMinor(costFiatInput, displayCurrency)
            : null,
        trackInventory,
        lowStockThreshold: Number.parseInt(lowStockThreshold, 10) || 5,
        isGuestVisible,
        ...(editingProduct
          ? { isActive }
          : { stockQty: Number.parseInt(initialStockQty, 10) || 0 }),
      };

      const url = editingProduct
        ? `/api/pos/products/${editingProduct.id}`
        : "/api/pos/products";
      const method = editingProduct ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setNotice({
          tone: "err",
          text: data?.message || data?.error || "Failed to save product.",
        });
        return;
      }

      setShowProductForm(false);
      setNotice({
        tone: "ok",
        text: editingProduct
          ? `Updated product ${payload.sku}.`
          : `Created product ${payload.sku}.`,
      });
      await fetchInventory();
    } finally {
      setSavingProduct(false);
    }
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget || !canManage) return;
    const parsedDelta = Number.parseInt(adjustDelta, 10);
    if (!Number.isFinite(parsedDelta) || parsedDelta === 0) {
      setNotice({ tone: "err", text: "Enter a non-zero integer quantity delta." });
      return;
    }

    setAdjusting(true);
    setNotice(null);
    try {
      const res = await fetch("/api/pos/inventory/adjust", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: adjustTarget.id,
          deltaQty: parsedDelta,
          reason: adjustReason,
          note: adjustNote.trim() || undefined,
          ...(shift?.id ? { shiftId: shift.id } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setNotice({
          tone: "err",
          text: data?.message || data?.error || "Stock adjustment failed.",
        });
        return;
      }
      setAdjustTarget(null);
      setAdjustNote("");
      setNotice({
        tone: "ok",
        text: `Adjusted ${adjustTarget.sku} by ${parsedDelta > 0 ? `+${parsedDelta}` : parsedDelta} (${adjustReason}).`,
      });
      await fetchInventory();
    } finally {
      setAdjusting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold text-slate-50">
            Store Inventory &amp; Low-Stock Tracking
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Manage SKUs, pricing, guest menu visibility, and audited stock movements.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void fetchInventory()}
            className="shrink-0 whitespace-nowrap min-h-10 px-3 py-2 rounded-xl border border-slate-800 bg-slate-900 text-xs font-mono text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>

          {canManage && (
            <button
              type="button"
              onClick={openCreateModal}
              className="shrink-0 whitespace-nowrap min-h-10 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-mono text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>Add Product</span>
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className={`rounded-xl border px-3.5 py-2.5 text-xs wrap-break-word ${
            notice.tone === "ok"
              ? "border-emerald-800/70 bg-emerald-950/40 text-emerald-200"
              : "border-rose-800/70 bg-rose-950/40 text-rose-200"
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Low Stock Alert Strip */}
      {lowStockItems.length > 0 && (
        <section className="rounded-2xl border border-amber-700/70 bg-amber-950/25 p-4 space-y-2.5">
          <div className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-amber-300 tabular-nums">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Low Stock Alerts ({lowStockItems.length})</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {lowStockItems.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-amber-800/70 bg-slate-950/80 px-3 py-2 flex items-center justify-between gap-3 text-xs min-w-0 max-w-full"
              >
                <div className="min-w-0">
                  <span className="font-semibold text-slate-100 wrap-break-word">{item.name}</span>{" "}
                  <span className="font-mono text-xs text-amber-300 tabular-nums whitespace-nowrap">
                    ({item.availableQty}/{item.lowStockThreshold} min)
                  </span>
                </div>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => {
                      setAdjustTarget(item);
                      setAdjustDelta("10");
                      setAdjustReason("RESTOCK");
                    }}
                    className="shrink-0 whitespace-nowrap min-h-10 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-mono text-xs font-semibold px-3 py-1.5 cursor-pointer"
                  >
                    Restock
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Inventory Table */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950/70 font-mono text-xs uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3 whitespace-nowrap">SKU / Product</th>
                <th className="px-4 py-3 whitespace-nowrap">Category</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Price</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">On Hand / Rsv</th>
                <th className="px-4 py-3 whitespace-nowrap">Visibility</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {products.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-10 text-center font-mono text-slate-500"
                  >
                    {loading ? "Loading inventory..." : "No products created yet."}
                  </td>
                </tr>
              ) : (
                products.map((prod) => (
                  <tr
                    key={prod.id}
                    className={!prod.isActive ? "opacity-50" : "hover:bg-slate-950/40"}
                  >
                    <td className="px-4 py-3">
                      <div className="text-sm font-semibold text-slate-100">{prod.name}</div>
                      <div className="font-mono text-xs text-slate-400 break-all">
                        {prod.sku}
                        {prod.barcode ? ` · Barcode: ${prod.barcode}` : ""}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-300 whitespace-nowrap">
                      {prod.category}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="text-sm font-semibold text-amber-300">
                        {formatStroopsToPi(prod.pricePiStroops)} π
                      </div>
                      <div className="text-xs text-slate-400">
                        {formatFiatMinor(prod.priceFiatMinor, displayCurrency)}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {prod.trackInventory ? (
                        <>
                          <span
                            className={`text-sm font-semibold ${
                              prod.availableQty <= 0
                                ? "text-rose-400"
                                : prod.isLowStock
                                ? "text-amber-300"
                                : "text-emerald-300"
                            }`}
                          >
                            {prod.stockQty}
                          </span>
                          {prod.reservedQty > 0 && (
                            <span className="text-slate-500">
                              {" "}
                              ({prod.reservedQty} rsv)
                            </span>
                          )}
                          <div className="text-xs text-slate-500">
                            min {prod.lowStockThreshold}
                          </div>
                        </>
                      ) : (
                        <span className="text-cyan-400">Untracked</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">
                      <span
                        className={`inline-block shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 ${
                          prod.isGuestVisible && prod.isActive
                            ? "border-emerald-800/70 bg-emerald-950/50 text-emerald-300"
                            : "border-slate-700 bg-slate-950 text-slate-400"
                        }`}
                      >
                        {!prod.isActive
                          ? "INACTIVE"
                          : prod.isGuestVisible
                          ? "GUEST MENU"
                          : "POS ONLY"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {canManage ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(prod)}
                            className="shrink-0 whitespace-nowrap min-h-10 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-950 hover:border-slate-500 text-slate-200 font-mono text-xs inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5 shrink-0" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAdjustTarget(prod);
                              setAdjustDelta("10");
                              setAdjustReason("RESTOCK");
                            }}
                            className="shrink-0 whitespace-nowrap min-h-10 px-3 py-1.5 rounded-lg border border-emerald-800/70 bg-emerald-950/40 hover:bg-emerald-900/40 text-emerald-200 font-mono text-xs inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ArrowUpDown className="h-3.5 w-3.5 shrink-0" />
                            <span>Stock</span>
                          </button>
                        </div>
                      ) : (
                        <span className="font-mono text-xs text-slate-500">
                          Read-only
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Product Modal */}
      {showProductForm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="product-modal-title"
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4 overflow-y-auto"
        >
          <form
            onSubmit={handleSaveProduct}
            className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4 my-auto"
          >
            <h2
              id="product-modal-title"
              className="text-base font-semibold text-slate-50 break-all"
            >
              {editingProduct
                ? `Edit Product (${editingProduct.sku})`
                : "Create New Product"}
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1 min-w-0">
                <span className="block font-mono text-xs uppercase text-slate-400">
                  SKU *
                </span>
                <input
                  type="text"
                  required
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  placeholder="CAFE-LATTE-01"
                  className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
                />
              </label>

              <label className="space-y-1 min-w-0">
                <span className="block font-mono text-xs uppercase text-slate-400">
                  Barcode (Optional)
                </span>
                <input
                  type="text"
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder="EAN / UPC"
                  className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
                />
              </label>

              <label className="space-y-1 sm:col-span-2 min-w-0">
                <span className="block font-mono text-xs uppercase text-slate-400">
                  Product Name *
                </span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Iced Spanish Latte"
                  className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100"
                />
              </label>

              <label className="space-y-1 min-w-0">
                <span className="block font-mono text-xs uppercase text-slate-400">
                  Category
                </span>
                <select
                  value={category}
                  onChange={(e) =>
                    setCategory(e.target.value as (typeof CATEGORIES)[number])
                  }
                  className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 min-w-0">
                <span className="block font-mono text-xs uppercase text-slate-400">
                  Price in Pi (π) *
                </span>
                <input
                  type="number"
                  step="0.0001"
                  min="0"
                  required
                  value={pricePiInput}
                  onChange={(e) => setPricePiInput(e.target.value)}
                  className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs tabular-nums text-slate-100"
                />
              </label>

              <label className="space-y-1 min-w-0">
                <span className="block font-mono text-xs uppercase text-slate-400">
                  Price ({displayCurrency})
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={priceFiatInput}
                  onChange={(e) => setPriceFiatInput(e.target.value)}
                  className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs tabular-nums text-slate-100"
                />
              </label>

              <label className="space-y-1 min-w-0">
                <span className="block font-mono text-xs uppercase text-slate-400">
                  Unit Cost ({displayCurrency}, Private)
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={costFiatInput}
                  onChange={(e) => setCostFiatInput(e.target.value)}
                  placeholder="Optional"
                  className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs tabular-nums text-slate-100"
                />
              </label>

              {!editingProduct && (
                <label className="space-y-1 min-w-0">
                  <span className="block font-mono text-xs uppercase text-slate-400">
                    Opening Stock Qty
                  </span>
                  <input
                    type="number"
                    min="0"
                    value={initialStockQty}
                    onChange={(e) => setInitialStockQty(e.target.value)}
                    className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs tabular-nums text-slate-100"
                  />
                </label>
              )}

              <label className="space-y-1 min-w-0">
                <span className="block font-mono text-xs uppercase text-slate-400">
                  Low-Stock Threshold
                </span>
                <input
                  type="number"
                  min="0"
                  value={lowStockThreshold}
                  onChange={(e) => setLowStockThreshold(e.target.value)}
                  className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs tabular-nums text-slate-100"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs pt-1">
              <label className="min-h-10 inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={trackInventory}
                  onChange={(e) => setTrackInventory(e.target.checked)}
                  className="accent-emerald-500 h-4 w-4 shrink-0"
                />
                <span>Track Inventory</span>
              </label>
              <label className="min-h-10 inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isGuestVisible}
                  onChange={(e) => setIsGuestVisible(e.target.checked)}
                  className="accent-emerald-500 h-4 w-4 shrink-0"
                />
                <span>Show on Guest LAN Menu (/store)</span>
              </label>
              {editingProduct && (
                <label className="min-h-10 inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="accent-emerald-500 h-4 w-4 shrink-0"
                  />
                  <span>Active</span>
                </label>
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowProductForm(false)}
                className="shrink-0 whitespace-nowrap min-h-11 px-4 py-2 rounded-xl border border-slate-700 bg-slate-950 text-xs sm:text-sm text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingProduct}
                className="shrink-0 whitespace-nowrap min-h-11 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs sm:text-sm cursor-pointer disabled:opacity-50"
              >
                {savingProduct
                  ? "Saving..."
                  : editingProduct
                  ? "Save Changes"
                  : "Create Product"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Audited Stock Adjustment Modal */}
      {adjustTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="adjust-stock-title"
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4 overflow-y-auto"
        >
          <form
            onSubmit={handleAdjustStock}
            className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4 my-auto"
          >
            <div className="min-w-0">
              <h2
                id="adjust-stock-title"
                className="text-base font-semibold text-slate-50 wrap-break-word"
              >
                Adjust Stock · {adjustTarget.name}
              </h2>
              <p className="font-mono text-xs text-slate-400 mt-0.5 tabular-nums">
                Current on hand: {adjustTarget.stockQty} (available:{" "}
                {adjustTarget.availableQty})
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1 min-w-0">
                <span className="block font-mono text-xs uppercase text-slate-400">
                  Quantity Delta (+ / -)
                </span>
                <input
                  type="number"
                  required
                  value={adjustDelta}
                  onChange={(e) => setAdjustDelta(e.target.value)}
                  className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-sm tabular-nums text-slate-100"
                />
              </label>

              <label className="space-y-1 min-w-0">
                <span className="block font-mono text-xs uppercase text-slate-400">
                  Reason
                </span>
                <select
                  value={adjustReason}
                  onChange={(e) =>
                    setAdjustReason(
                      e.target.value as (typeof ADJUST_REASONS)[number]
                    )
                  }
                  className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
                >
                  {ADJUST_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block space-y-1 text-xs min-w-0">
              <span className="block font-mono text-xs uppercase text-slate-400">
                Audit Note (Optional)
              </span>
              <input
                type="text"
                value={adjustNote}
                onChange={(e) => setAdjustNote(e.target.value)}
                placeholder="Supplier delivery # or count variance note"
                className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100"
              />
            </label>

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="shrink-0 whitespace-nowrap min-h-11 px-4 py-2 rounded-xl border border-slate-700 bg-slate-950 text-xs sm:text-sm text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={adjusting}
                className="shrink-0 whitespace-nowrap min-h-11 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs sm:text-sm cursor-pointer disabled:opacity-50"
              >
                {adjusting ? "Recording..." : "Record Stock Movement"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
