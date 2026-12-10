// Location: app/store/page.tsx
"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Minus,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Store,
  Wifi,
} from "lucide-react";
import { formatFiatMinor, formatStroopsToPi } from "@/lib/pos/format";

interface PublicStoreItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  pricePiStroops: string;
  priceFiatMinor: number;
  inStock: boolean;
}

interface PublicStoreInfo {
  storeName: string;
  currency: string;
  taxRateBps: number;
  receiptHeader: string | null;
  originKind: "PUBLIC" | "LAN" | "FALLBACK";
  menuUrl: string;
}

export default function GuestStorePage() {
  const [store, setStore] = useState<PublicStoreInfo | null>(null);
  const [items, setItems] = useState<PublicStoreItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<string>("ALL");
  const [search, setSearch] = useState<string>("");
  const [basket, setBasket] = useState<Record<string, number>>({});
  const [showBasket, setShowBasket] = useState(false);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/store/catalog", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setError("Store menu is temporarily unavailable.");
        return;
      }
      setStore(data.store ?? null);
      setItems(Array.isArray(data.items) ? data.items : []);
    } catch {
      setError("Could not connect to store Wi-Fi server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const currency = store?.currency || "PI";
  const isFiatEnabled = currency.toUpperCase() !== "PI";

  const categories = useMemo(() => {
    const set = new Set<string>(items.map((i) => i.category).filter(Boolean));
    return ["ALL", ...Array.from(set)];
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      const matchCat = category === "ALL" || item.category === category;
      const matchQuery =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q);
      return matchCat && matchQuery;
    });
  }, [items, category, search]);

  const updateBasket = (id: string, delta: number) => {
    setBasket((prev) => {
      const next = (prev[id] || 0) + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      }
      return { ...prev, [id]: next };
    });
  };

  const basketSummary = useMemo(() => {
    const lines: Array<{ item: PublicStoreItem; qty: number }> = [];
    let totalPi = 0n;
    let totalFiat = 0;
    let count = 0;

    for (const [id, qty] of Object.entries(basket)) {
      const item = items.find((i) => i.id === id);
      if (!item || qty <= 0) continue;
      lines.push({ item, qty });
      totalPi += BigInt(item.pricePiStroops || "0") * BigInt(qty);
      totalFiat += (item.priceFiatMinor || 0) * qty;
      count += qty;
    }

    return { lines, totalPi, totalFiat, count };
  }, [basket, items]);

  return (
    <div className="space-y-4 pb-24">
      <header className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-emerald-400">
              <Store className="h-3.5 w-3.5 shrink-0" />
              <span>SoloHost Local Storefront</span>
            </div>
            <h1 className="text-lg font-semibold text-slate-50 truncate mt-0.5">
              {store?.storeName || "Store Menu"}
            </h1>
            {store?.receiptHeader && (
              <p className="text-xs text-slate-400">{store.receiptHeader}</p>
            )}
          </div>
          <span className="shrink-0 inline-flex items-center gap-1 rounded-md border border-emerald-800/70 bg-emerald-950/60 px-2 py-0.5 font-mono text-[10px] uppercase text-emerald-300">
            <Wifi className="h-3 w-3" />
            <span>{store?.originKind === "PUBLIC" ? "ONLINE" : "STORE WI-FI"}</span>
          </span>
        </div>
        <p className="text-[11px] text-slate-400">
          Browse live availability below—no login required. Show your basket to the cashier to pay with Pi or Cash.
        </p>
      </header>

      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search menu items..."
              className="w-full min-h-[44px] rounded-xl border border-slate-800 bg-slate-900 pl-9 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => void loadCatalog()}
            aria-label="Refresh store menu"
            className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-800 bg-slate-900 text-slate-300 inline-flex items-center justify-center cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`min-h-[36px] px-3 py-1 rounded-xl font-mono text-[11px] font-semibold uppercase whitespace-nowrap cursor-pointer ${
                category === cat
                  ? "bg-emerald-500/20 border border-emerald-600/80 text-emerald-200"
                  : "bg-slate-900 border border-slate-800 text-slate-400"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-800/70 bg-rose-950/40 p-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center font-mono text-xs text-slate-400">
          Loading menu...
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/50 p-8 text-center font-mono text-xs text-slate-400">
          No menu items available right now.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredItems.map((item) => {
            const qty = basket[item.id] || 0;
            return (
              <article
                key={item.id}
                className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 ${
                  item.inStock
                    ? "border-slate-800 bg-slate-900"
                    : "border-slate-800/60 bg-slate-900/40 opacity-60"
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] text-slate-500 uppercase">
                      {item.category}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase ${
                        item.inStock
                          ? "bg-emerald-950/70 text-emerald-300 border border-emerald-800/70"
                          : "bg-rose-950/70 text-rose-300 border border-rose-800/70"
                      }`}
                    >
                      {item.inStock ? "In Stock" : "Sold Out"}
                    </span>
                  </div>
                  <h2 className="text-sm font-semibold text-slate-100 leading-snug">
                    {item.name}
                  </h2>
                  <div className="font-mono text-xs tabular-nums">
                    <span className="font-bold text-amber-300">
                      {formatStroopsToPi(item.pricePiStroops)} π
                    </span>
                    {isFiatEnabled && (
                      <span className="text-slate-400">
                        {" "}
                        · {formatFiatMinor(item.priceFiatMinor, currency)}
                      </span>
                    )}
                  </div>
                </div>

                {item.inStock && (
                  <div className="shrink-0 flex items-center gap-1.5">
                    {qty > 0 ? (
                      <>
                        <button
                          type="button"
                          aria-label={`Remove one ${item.name}`}
                          onClick={() => updateBasket(item.id, -1)}
                          className="h-9 w-9 rounded-xl border border-slate-700 bg-slate-950 inline-flex items-center justify-center text-slate-200 cursor-pointer"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-6 text-center font-mono text-xs font-bold tabular-nums">
                          {qty}
                        </span>
                        <button
                          type="button"
                          aria-label={`Add one ${item.name}`}
                          onClick={() => updateBasket(item.id, 1)}
                          className="h-9 w-9 rounded-xl bg-emerald-500 text-slate-950 inline-flex items-center justify-center cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => updateBasket(item.id, 1)}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl border border-emerald-700/70 bg-emerald-950/50 hover:bg-emerald-900/50 text-emerald-200 font-mono text-xs font-semibold cursor-pointer"
                      >
                        + Add
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Floating Basket Bar */}
      {basketSummary.count > 0 && (
        <div className="fixed bottom-4 inset-x-0 z-30 px-4 pointer-events-none">
          <div className="max-w-lg mx-auto pointer-events-auto">
            <button
              type="button"
              onClick={() => setShowBasket(true)}
              className="w-full min-h-[52px] rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-4 py-3 font-mono text-xs font-bold shadow-xl flex items-center justify-between gap-2 cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <ShoppingBag className="h-4 w-4" />
                <span>Show Order at Counter ({basketSummary.count})</span>
              </span>
              <span className="tabular-nums">
                {formatStroopsToPi(basketSummary.totalPi)} π
                {isFiatEnabled
                  ? ` · ${formatFiatMinor(basketSummary.totalFiat, currency)}`
                  : ""}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Counter Order Summary Modal */}
      {showBasket && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="guest-basket-title"
          className="fixed inset-0 z-50 bg-slate-950/85 flex items-end sm:items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2
                id="guest-basket-title"
                className="text-sm font-semibold text-slate-50"
              >
                Counter Order List · {store?.storeName}
              </h2>
              <button
                type="button"
                onClick={() => setShowBasket(false)}
                className="font-mono text-xs text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
              {basketSummary.lines.map(({ item, qty }) => (
                <div
                  key={item.id}
                  className="flex justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-100">
                      {qty}× {item.name}
                    </div>
                    <div className="font-mono text-[10px] text-slate-500">
                      SKU: {item.sku}
                    </div>
                  </div>
                  <div className="font-mono text-right tabular-nums shrink-0 text-amber-300">
                    {formatStroopsToPi(
                      BigInt(item.pricePiStroops || "0") * BigInt(qty)
                    )}{" "}
                    π
                  </div>
                </div>
              ))}
            </div>

            <div className="border-t border-slate-800 pt-3 flex justify-between font-mono text-sm font-bold tabular-nums">
              <span className="text-slate-300">Estimated Total</span>
              <div className="text-right">
                <div className="text-amber-300">
                  {formatStroopsToPi(basketSummary.totalPi)} π
                </div>
                {isFiatEnabled && (
                  <div className="text-xs text-slate-300">
                    {formatFiatMinor(basketSummary.totalFiat, currency)}
                  </div>
                )}
              </div>
            </div>

            <p className="text-[11px] text-slate-400">
              Show this screen to the cashier at the counter to ring up your order and receive a digital receipt.
            </p>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setBasket({});
                  setShowBasket(false);
                }}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-700 bg-slate-950 text-xs text-slate-300 cursor-pointer"
              >
                Clear Basket
              </button>
              <button
                type="button"
                onClick={() => setShowBasket(false)}
                className="flex-1 min-h-[44px] rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
