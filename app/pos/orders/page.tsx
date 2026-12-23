// Location: app/pos/orders/page.tsx
"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Banknote,
  ExternalLink,
  QrCode,
  RefreshCw,
  Search,
  XCircle,
} from "lucide-react";
import { usePos } from "@/components/pos/PosContext";
import { useMarketplaceMode } from "@/hooks/useMarketplaceMode";
import { formatFiatMinor, formatStroopsToPi } from "@/lib/pos/format";
import {
  DirectU2UQrModal,
  type DirectU2UOrderTarget,
  type DirectU2UVerifiedResult,
} from "@/components/pos/DirectU2UQrModal";

interface PosOrderRow {
  id: string;
  orderNumber: string;
  shiftId: string;
  channel: string;
  items: Array<{ sku: string; name: string; qty: number }>;
  totalPiStroops: string;
  totalFiatMinor: number;
  tenderType: string;
  paymentStatus: string;
  onChainStatus: string;
  receiptToken: string;
  createdAt: string;
}

const STATUS_FILTERS = [
  "ALL",
  "PAID",
  "AWAITING_PAYMENT",
  "DRAFT",
  "VOIDED",
] as const;

export default function PosOrdersPage() {
  const { staff, refreshShift } = usePos();
  const { currency } = useMarketplaceMode();

  const [orders, setOrders] = useState<PosOrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [search, setSearch] = useState<string>("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    tone: "ok" | "err";
    text: string;
  } | null>(null);

  // Void dialog state
  const [voidTarget, setVoidTarget] = useState<PosOrderRow | null>(null);
  const [voidReason, setVoidReason] = useState<string>("Customer cancelled");

  // Direct U2U Horizon watcher modal state
  const [u2uTarget, setU2uTarget] = useState<DirectU2UOrderTarget | null>(null);

  const canVoid = Boolean(
    staff?.canVoid ||
      staff?.staffRole === "OWNER" ||
      staff?.staffRole === "MANAGER"
  );
  const isFiatEnabled = currency.toUpperCase() !== "PI";

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    try {
      const qs =
        statusFilter !== "ALL" ? `?status=${encodeURIComponent(statusFilter)}` : "";
      const res = await fetch(`/api/pos/orders${qs}`, {
        cache: "no-store",
        credentials: "include",
      });
      const data = await res.json().catch(() => null);
      if (res.ok && Array.isArray(data?.orders)) {
        setOrders(data.orders);
      }
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void fetchOrders();
  }, [fetchOrders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter(
      (o) =>
        o.orderNumber.toLowerCase().includes(q) ||
        o.tenderType.toLowerCase().includes(q) ||
        o.items?.some(
          (i) =>
            i.name?.toLowerCase().includes(q) ||
            i.sku?.toLowerCase().includes(q)
        )
    );
  }, [orders, search]);

  const handleSettleCash = async (order: PosOrderRow) => {
    setBusyId(order.id);
    setNotice(null);
    try {
      const res = await fetch(`/api/pos/orders/${order.id}/pay-cash`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cashTenderedMinor: order.totalFiatMinor }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setNotice({
          tone: "err",
          text: data?.message || data?.error || "Failed to settle order.",
        });
        return;
      }
      setNotice({
        tone: "ok",
        text: `Order ${order.orderNumber} settled via Cash.`,
      });
      await Promise.all([fetchOrders(), refreshShift()]);
    } finally {
      setBusyId(null);
    }
  };

  const handleDirectU2UVerified = useCallback(
    async (result: DirectU2UVerifiedResult) => {
      setU2uTarget(null);
      setNotice({
        tone: "ok",
        text: `Order ${result.orderNumber} verified via Direct U2U on Pi ${result.network.toUpperCase()} Horizon (TX ${result.txHash.slice(0, 10)}...).`,
      });
      await Promise.all([fetchOrders(), refreshShift()]);
    },
    [fetchOrders, refreshShift]
  );

  const handleConfirmVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidTarget) return;
    setBusyId(voidTarget.id);
    setNotice(null);
    try {
      const res = await fetch(`/api/pos/orders/${voidTarget.id}/void`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: voidReason.trim() || "Voided at POS" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setNotice({
          tone: "err",
          text: data?.message || data?.error || "Void failed.",
        });
        return;
      }
      setNotice({
        tone: "ok",
        text: `Order ${voidTarget.orderNumber} voided and stock restored.`,
      });
      setVoidTarget(null);
      await Promise.all([fetchOrders(), refreshShift()]);
    } finally {
      setBusyId(null);
    }
  };

  const statusPillClass = (status: string) => {
    if (status === "PAID")
      return "border-emerald-800/70 bg-emerald-950/60 text-emerald-300";
    if (status === "VOIDED" || status === "REFUNDED")
      return "border-rose-800/70 bg-rose-950/60 text-rose-300";
    return "border-amber-800/70 bg-amber-950/60 text-amber-300";
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-50">
            Counter POS Orders &amp; Receipts
          </h1>
          <p className="text-xs text-slate-400">
            In-Store Counter POS · Inspect counter receipts, settle parked drafts, or void orders with stock restoration.{" "}
            <Link
              href="/mesh/node"
              className="text-cyan-300 hover:text-cyan-200 underline font-medium"
            >
              View Online Pi Escrow Fulfillment →
            </Link>
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchOrders()}
          className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-800 bg-slate-900 hover:border-slate-700 text-xs font-mono text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {notice && (
        <div
          role="status"
          className={`rounded-xl border px-3.5 py-2.5 text-xs ${
            notice.tone === "ok"
              ? "border-emerald-800/70 bg-emerald-950/40 text-emerald-200"
              : "border-rose-800/70 bg-rose-950/40 text-rose-200"
          }`}
        >
          {notice.text}
        </div>
      )}

      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by order #, item name, or SKU..."
            className="w-full min-h-[42px] rounded-xl border border-slate-800 bg-slate-950 pl-9 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`min-h-[36px] px-3 py-1 rounded-lg font-mono text-[11px] font-semibold uppercase cursor-pointer ${
                statusFilter === st
                  ? "bg-emerald-500/20 border border-emerald-600/80 text-emerald-200"
                  : "bg-slate-950 border border-slate-800 text-slate-400 hover:text-slate-200"
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950/70 font-mono text-[10px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Items</th>
                <th className="px-4 py-3">Tender</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-10 text-center font-mono text-slate-500"
                  >
                    {loading ? "Loading orders..." : "No orders found."}
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order) => (
                  <tr key={order.id} className="hover:bg-slate-950/40">
                    <td className="px-4 py-3 font-mono whitespace-nowrap">
                      <div className="font-semibold text-slate-100">
                        {order.orderNumber}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {new Date(order.createdAt).toLocaleString()}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-300 max-w-xs">
                      <div className="truncate">
                        {Array.isArray(order.items)
                          ? order.items
                              .map((i) => `${i.qty}× ${i.name}`)
                              .join(", ")
                          : "—"}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-300 whitespace-nowrap">
                      <div>{order.tenderType}</div>
                      <div className="text-[10px] text-slate-500">
                        {order.onChainStatus}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="font-semibold text-amber-300">
                        {formatStroopsToPi(order.totalPiStroops)} π
                      </div>
                      {isFiatEnabled && (
                        <div className="text-[11px] text-slate-400">
                          {formatFiatMinor(order.totalFiatMinor, currency)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-block rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${statusPillClass(
                          order.paymentStatus
                        )}`}
                      >
                        {order.paymentStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          href={`/receipt/${encodeURIComponent(order.receiptToken)}`}
                          target="_blank"
                          className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-700 bg-slate-950 hover:border-cyan-600 text-cyan-300 font-mono text-[11px] inline-flex items-center gap-1"
                        >
                          <span>Receipt</span>
                          <ExternalLink className="h-3 w-3" />
                        </Link>

                        {(order.paymentStatus === "DRAFT" ||
                          order.paymentStatus === "AWAITING_PAYMENT") && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === order.id}
                              onClick={() =>
                                setU2uTarget({
                                  orderId: order.id,
                                  orderNumber: order.orderNumber,
                                  receiptToken: order.receiptToken,
                                  totalPiStroops: order.totalPiStroops,
                                  totalFiatMinor: order.totalFiatMinor,
                                })
                              }
                              className="min-h-[34px] px-2.5 py-1 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-mono text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                            >
                              <QrCode className="h-3 w-3" />
                              <span>Direct U2U</span>
                            </button>

                            <button
                              type="button"
                              disabled={busyId === order.id}
                              onClick={() => void handleSettleCash(order)}
                              className="min-h-[34px] px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-mono text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                            >
                              <Banknote className="h-3 w-3" />
                              <span>Pay Cash</span>
                            </button>
                          </>
                        )}

                        {canVoid &&
                          order.paymentStatus !== "VOIDED" &&
                          order.paymentStatus !== "REFUNDED" && (
                            <button
                              type="button"
                              disabled={busyId === order.id}
                              onClick={() => {
                                setVoidTarget(order);
                                setVoidReason("Customer cancelled");
                              }}
                              className="min-h-[34px] px-2.5 py-1 rounded-lg border border-rose-800/70 bg-rose-950/40 hover:bg-rose-900/50 text-rose-200 font-mono text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                            >
                              <XCircle className="h-3 w-3" />
                              <span>Void</span>
                            </button>
                          )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <DirectU2UQrModal
        open={Boolean(u2uTarget)}
        order={u2uTarget}
        onClose={() => setU2uTarget(null)}
        onVerified={handleDirectU2UVerified}
      />

      {/* Void Confirmation Modal */}
      {voidTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="void-order-title"
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleConfirmVoid}
            className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4"
          >
            <h2
              id="void-order-title"
              className="text-base font-semibold text-rose-200"
            >
              Void Order {voidTarget.orderNumber}?
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              This marks the order VOIDED, restores tracked inventory via an append-only <span className="font-mono text-slate-200">VOID_RETURN</span> stock movement, and logs an audit entry.
            </p>
            <label className="block space-y-1">
              <span className="font-mono text-[11px] uppercase text-slate-300">
                Void Reason
              </span>
              <input
                type="text"
                required
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-rose-500 focus:outline-none"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVoidTarget(null)}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-700 bg-slate-950 text-xs text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === voidTarget.id}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs cursor-pointer disabled:opacity-50"
              >
                {busyId === voidTarget.id ? "Voiding..." : "Confirm Void"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
