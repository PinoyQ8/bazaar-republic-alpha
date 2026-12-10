// Location: app/pos/shifts/page.tsx
"use client";

import React, { useState } from "react";
import { CheckCircle2, Clock, Printer } from "lucide-react";
import { usePos, type PosShiftRecord } from "@/components/pos/PosContext";
import { useMarketplaceMode } from "@/hooks/useMarketplaceMode";
import {
  formatFiatMinor,
  formatStroopsToPi,
  majorToFiatMinor,
} from "@/lib/pos/format";

export default function PosShiftsPage() {
  const { shift, shiftSummary, terminalId, setTerminalId, refreshShift } = usePos();
  const { currency } = useMarketplaceMode();

  const [openingCashInput, setOpeningCashInput] = useState("0");
  const [countedCashInput, setCountedCashInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [closedReport, setClosedReport] = useState<PosShiftRecord | null>(null);

  const isFiatEnabled = currency.toUpperCase() !== "PI";
  const displayCurrency = isFiatEnabled ? currency : "USD";

  const handleOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setClosedReport(null);
    try {
      const openingCashMinor = majorToFiatMinor(openingCashInput, displayCurrency);
      const res = await fetch("/api/pos/shifts/open", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ terminalId, openingCashMinor }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setError(data?.message || data?.error || "Failed to open shift.");
        return;
      }
      setOpeningCashInput("0");
      await refreshShift();
    } catch {
      setError("POS server unreachable.");
    } finally {
      setBusy(false);
    }
  };

  const handleCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shift) return;
    setBusy(true);
    setError(null);
    try {
      const countedCashMinor =
        countedCashInput.trim() === ""
          ? shift.expectedCashMinor
          : majorToFiatMinor(countedCashInput, displayCurrency);

      const res = await fetch("/api/pos/shifts/close", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shiftId: shift.id,
          terminalId: shift.terminalId,
          countedCashMinor,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setError(data?.message || data?.error || "Failed to close shift.");
        return;
      }
      setClosedReport(data.shift);
      setCountedCashInput("");
      await refreshShift();
    } catch {
      setError("POS server unreachable.");
    } finally {
      setBusy(false);
    }
  };

  const previewCountedMinor =
    countedCashInput.trim() === ""
      ? shift?.expectedCashMinor ?? 0
      : majorToFiatMinor(countedCashInput, displayCurrency);
  const previewVariance = shift
    ? previewCountedMinor - shift.expectedCashMinor
    : 0;

  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <h1 className="text-lg font-semibold text-slate-50">
          Shift Drawer &amp; Z-Report
        </h1>
        <p className="text-xs text-slate-400">
          Open cash drawers, monitor real-time Pi &amp; Cash totals, and close shifts with variance tracking.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-800/70 bg-rose-950/40 p-3 text-xs text-rose-200"
        >
          {error}
        </div>
      )}

      {closedReport && (
        <section className="rounded-2xl border border-emerald-700/70 bg-emerald-950/25 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-emerald-300 font-semibold text-sm">
              <CheckCircle2 className="h-5 w-5" />
              <span>Shift Closed · Z-Report ({closedReport.shiftNumber})</span>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-emerald-700/70 bg-slate-950 text-emerald-200 font-mono text-xs inline-flex items-center gap-1.5 cursor-pointer print:hidden"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print Z-Report</span>
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs tabular-nums">
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
              <div className="text-[10px] text-slate-400 uppercase">Orders</div>
              <div className="text-base font-bold text-slate-100 mt-1">
                {closedReport.orderCount}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
              <div className="text-[10px] text-slate-400 uppercase">Pi Sales</div>
              <div className="text-base font-bold text-amber-300 mt-1">
                {formatStroopsToPi(closedReport.totalPiStroops)} π
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
              <div className="text-[10px] text-slate-400 uppercase">Expected Cash</div>
              <div className="text-base font-bold text-slate-100 mt-1">
                {formatFiatMinor(closedReport.expectedCashMinor, displayCurrency)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
              <div className="text-[10px] text-slate-400 uppercase">Variance</div>
              <div
                className={`text-base font-bold mt-1 ${
                  (closedReport.varianceMinor ?? 0) === 0
                    ? "text-emerald-300"
                    : "text-amber-300"
                }`}
              >
                {(closedReport.varianceMinor ?? 0) >= 0 ? "+" : "-"}
                {formatFiatMinor(
                  Math.abs(closedReport.varianceMinor ?? 0),
                  displayCurrency
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {!shift ? (
        <form
          onSubmit={handleOpenShift}
          className="rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4"
        >
          <div className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-emerald-300">
            <Clock className="h-4 w-4" />
            <span>Open New Counter Shift</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="font-mono text-[11px] uppercase text-slate-400">
                Terminal ID
              </span>
              <input
                type="text"
                required
                value={terminalId}
                onChange={(e) => setTerminalId(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="font-mono text-[11px] uppercase text-slate-400">
                Opening Cash Float ({displayCurrency})
              </span>
              <input
                type="number"
                step="0.01"
                min="0"
                value={openingCashInput}
                onChange={(e) => setOpeningCashInput(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="min-h-[46px] px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm cursor-pointer disabled:opacity-50"
          >
            {busy ? "Opening Shift..." : "Open Shift"}
          </button>
        </form>
      ) : (
        <div className="space-y-4">
          <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <div className="font-mono text-xs text-emerald-300 font-semibold uppercase">
                  Active Shift · {shift.shiftNumber}
                </div>
                <div className="text-xs text-slate-400 mt-0.5">
                  Terminal {shift.terminalId} · Opened{" "}
                  {new Date(shift.openedAt).toLocaleString()}
                  {shift.openedBy?.displayName
                    ? ` by ${shift.openedBy.displayName}`
                    : ""}
                </div>
              </div>
              <span className="rounded-md border border-emerald-700/70 bg-emerald-950/60 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase text-emerald-300">
                OPEN
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                <div className="text-[10px] text-slate-400 uppercase">
                  Paid / Void / Pending
                </div>
                <div className="text-base font-bold text-slate-100 mt-1">
                  {shiftSummary?.paidOrders ?? shift.orderCount} /{" "}
                  {shiftSummary?.voidedOrders ?? 0} /{" "}
                  {shiftSummary?.pendingOrders ?? 0}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                <div className="text-[10px] text-slate-400 uppercase">
                  Pi Collected
                </div>
                <div className="text-base font-bold text-amber-300 mt-1">
                  {formatStroopsToPi(shift.totalPiStroops)} π
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                <div className="text-[10px] text-slate-400 uppercase">
                  Cash Sales
                </div>
                <div className="text-base font-bold text-emerald-300 mt-1">
                  {formatFiatMinor(shift.totalCashMinor, displayCurrency)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                <div className="text-[10px] text-slate-400 uppercase">
                  Expected Drawer
                </div>
                <div className="text-base font-bold text-slate-100 mt-1">
                  {formatFiatMinor(shift.expectedCashMinor, displayCurrency)}
                </div>
              </div>
            </div>
          </section>

          <form
            onSubmit={handleCloseShift}
            className="rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4"
          >
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-amber-300">
              Close Shift &amp; Count Cash Drawer
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
              <label className="block space-y-1">
                <span className="font-mono text-[11px] uppercase text-slate-400">
                  Counted Cash in Drawer ({displayCurrency})
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={countedCashInput}
                  onChange={(e) => setCountedCashInput(e.target.value)}
                  placeholder={(shift.expectedCashMinor / 100).toFixed(2)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-sm tabular-nums text-slate-100 focus:border-amber-500 focus:outline-none"
                />
              </label>

              <div className="rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 font-mono text-xs tabular-nums flex justify-between items-center">
                <span className="text-slate-400">Projected Variance</span>
                <span
                  className={
                    previewVariance === 0
                      ? "text-emerald-300 font-bold"
                      : previewVariance > 0
                      ? "text-cyan-300 font-bold"
                      : "text-rose-300 font-bold"
                  }
                >
                  {previewVariance >= 0 ? "+" : "-"}
                  {formatFiatMinor(Math.abs(previewVariance), displayCurrency)}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="min-h-[46px] px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm cursor-pointer disabled:opacity-50"
            >
              {busy ? "Closing Shift..." : "Close Shift & Generate Z-Report"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
