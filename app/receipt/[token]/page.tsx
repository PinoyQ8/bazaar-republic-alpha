// Location: app/receipt/[token]/page.tsx
"use client";

import React, { use, useEffect, useState } from "react";
import QRCode from "qrcode";
import { CheckCircle2, Printer, ShieldCheck } from "lucide-react";
import { formatFiatMinor, formatStroopsToPi } from "@/lib/pos/format";

interface ReceiptItem {
  sku: string;
  name: string;
  qty: number;
  unitPiStroops: string;
  unitFiatMinor: number;
  lineTotalPiStroops: string;
  lineTotalFiatMinor: number;
}

interface ReceiptData {
  orderNumber: string;
  channel: string;
  items: ReceiptItem[];
  subtotalPiStroops: string;
  taxPiStroops: string;
  discountPiStroops: string;
  totalPiStroops: string;
  totalFiatMinor: number;
  tenderType: string;
  cashTenderedMinor: number | null;
  changeDueMinor: number | null;
  paymentStatus: string;
  onChainStatus: string;
  piTxid: string | null;
  receiptToken: string;
  receiptHash: string;
  createdAt: string;
  receiptUrl: string;
  originKind: "PUBLIC" | "LAN" | "FALLBACK";
}

interface StoreMeta {
  storeName: string;
  currency: string;
  receiptHeader: string | null;
  receiptFooter: string | null;
}

export default function DigitalReceiptPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const [store, setStore] = useState<StoreMeta | null>(null);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [paperWidth, setPaperWidth] = useState<"58mm" | "80mm">("80mm");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    void fetch(`/api/receipt/${encodeURIComponent(token)}`, {
      cache: "no-store",
    })
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (!active) return;
        if (!ok || !data?.success || !data?.receipt) {
          setError(data?.error || "Receipt not found.");
          return;
        }
        setStore(data.store);
        setReceipt(data.receipt);
      })
      .catch(() => {
        if (active) setError("Unable to load receipt from SoloHost.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    if (!receipt?.receiptUrl) return;
    void QRCode.toDataURL(receipt.receiptUrl, { width: 160, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [receipt?.receiptUrl]);

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center font-mono text-xs text-slate-400">
        Loading digital receipt...
      </div>
    );
  }

  if (error || !receipt || !store) {
    return (
      <div className="rounded-2xl border border-rose-800/70 bg-rose-950/30 p-6 text-center space-y-2">
        <h1 className="text-sm font-semibold text-rose-200">
          Receipt Unavailable
        </h1>
        <p className="font-mono text-xs text-slate-400">
          {error || "Receipt record not found."}
        </p>
      </div>
    );
  }

  const isFiatEnabled = store.currency.toUpperCase() !== "PI";

  return (
    <div className="space-y-4">
      {/* Screen-only Print Controls */}
      <div className="flex items-center justify-between gap-2 print:hidden">
        <div className="inline-flex rounded-xl border border-slate-800 bg-slate-900 p-1 font-mono text-[11px]">
          <button
            type="button"
            onClick={() => setPaperWidth("58mm")}
            className={`px-2.5 py-1 rounded-lg cursor-pointer ${
              paperWidth === "58mm"
                ? "bg-emerald-500 text-slate-950 font-semibold"
                : "text-slate-400"
            }`}
          >
            58mm
          </button>
          <button
            type="button"
            onClick={() => setPaperWidth("80mm")}
            className={`px-2.5 py-1 rounded-lg cursor-pointer ${
              paperWidth === "80mm"
                ? "bg-emerald-500 text-slate-950 font-semibold"
                : "text-slate-400"
            }`}
          >
            80mm
          </button>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-mono text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Printer className="h-4 w-4" />
          <span>Print Receipt</span>
        </button>
      </div>

      {/* Printable Thermal Receipt Sheet */}
      <article
        data-paper={paperWidth}
        className="pos-receipt-sheet rounded-2xl border border-slate-800 bg-slate-900 p-5 font-mono text-xs text-slate-100 space-y-4 print:rounded-none print:border-0 print:bg-white print:text-black print:p-0"
      >
        <header className="text-center border-b border-dashed border-slate-700 print:border-black pb-3 space-y-1">
          <h1 className="text-base font-bold uppercase tracking-wide">
            {store.storeName}
          </h1>
          {store.receiptHeader && (
            <p className="text-[11px] text-slate-400 print:text-black">
              {store.receiptHeader}
            </p>
          )}
          <div className="text-[11px] text-slate-300 print:text-black pt-1">
            <div>Order: {receipt.orderNumber}</div>
            <div>{new Date(receipt.createdAt).toLocaleString()}</div>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1 text-[10px]">
            <span className="inline-flex items-center gap-1 rounded border border-emerald-700/70 bg-emerald-950/60 px-2 py-0.5 text-emerald-300 print:border-black print:bg-transparent print:text-black">
              <CheckCircle2 className="h-3 w-3 print:hidden" />
              <span>{receipt.paymentStatus}</span>
            </span>
            <span className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-slate-300 print:border-black print:bg-transparent print:text-black">
              {receipt.tenderType} · {receipt.onChainStatus}
            </span>
          </div>
        </header>

        {/* Line Items */}
        <section className="space-y-2 border-b border-dashed border-slate-700 print:border-black pb-3">
          {receipt.items.map((item, idx) => (
            <div key={`${item.sku}-${idx}`} className="flex justify-between gap-2">
              <div className="min-w-0">
                <div className="font-semibold">
                  {item.qty}× {item.name}
                </div>
                <div className="text-[10px] text-slate-400 print:text-black">
                  {item.sku} @ {formatStroopsToPi(item.unitPiStroops)} π
                </div>
              </div>
              <div className="text-right tabular-nums shrink-0">
                <div>{formatStroopsToPi(item.lineTotalPiStroops)} π</div>
                {isFiatEnabled && (
                  <div className="text-[10px] text-slate-400 print:text-black">
                    {formatFiatMinor(item.lineTotalFiatMinor, store.currency)}
                  </div>
                )}
              </div>
            </div>
          ))}
        </section>

        {/* Totals */}
        <section className="space-y-1.5 border-b border-dashed border-slate-700 print:border-black pb-3 tabular-nums">
          <div className="flex justify-between text-slate-400 print:text-black">
            <span>Subtotal</span>
            <span>{formatStroopsToPi(receipt.subtotalPiStroops)} π</span>
          </div>
          {receipt.discountPiStroops !== "0" && (
            <div className="flex justify-between text-emerald-300 print:text-black">
              <span>Discount</span>
              <span>-{formatStroopsToPi(receipt.discountPiStroops)} π</span>
            </div>
          )}
          {receipt.taxPiStroops !== "0" && (
            <div className="flex justify-between text-slate-400 print:text-black">
              <span>Tax</span>
              <span>{formatStroopsToPi(receipt.taxPiStroops)} π</span>
            </div>
          )}
          <div className="flex justify-between text-sm font-bold pt-1">
            <span>TOTAL</span>
            <div className="text-right">
              <div>{formatStroopsToPi(receipt.totalPiStroops)} π</div>
              {isFiatEnabled && (
                <div className="text-xs font-semibold">
                  {formatFiatMinor(receipt.totalFiatMinor, store.currency)}
                </div>
              )}
            </div>
          </div>

          {receipt.tenderType === "CASH" &&
            typeof receipt.cashTenderedMinor === "number" &&
            isFiatEnabled && (
              <div className="pt-1.5 space-y-1 text-[11px] text-slate-300 print:text-black">
                <div className="flex justify-between">
                  <span>Cash Tendered</span>
                  <span>
                    {formatFiatMinor(receipt.cashTenderedMinor, store.currency)}
                  </span>
                </div>
                <div className="flex justify-between font-semibold">
                  <span>Change Due</span>
                  <span>
                    {formatFiatMinor(receipt.changeDueMinor ?? 0, store.currency)}
                  </span>
                </div>
              </div>
            )}

          {receipt.piTxid && (
            <div className="pt-1.5 text-[10px] text-slate-400 print:text-black break-all">
              Pi TXID: {receipt.piTxid}
            </div>
          )}
        </section>

        {/* Verification Hash & Digital Receipt QR */}
        <footer className="text-center space-y-2.5">
          {qrDataUrl && (
            <div className="inline-block rounded-lg bg-white p-2">
              <img
                src={qrDataUrl}
                alt="Digital Receipt QR"
                className="w-28 h-28 object-contain"
              />
            </div>
          )}
          <div className="text-[9px] text-slate-400 print:text-black break-all">
            <div className="inline-flex items-center gap-1 font-semibold uppercase">
              <ShieldCheck className="h-3 w-3 print:hidden" />
              <span>SHA-256 Receipt Hash</span>
            </div>
            <div>{receipt.receiptHash}</div>
          </div>
          <div className="text-[9px] text-slate-500 print:text-black break-all">
            {receipt.originKind === "LAN" ? "Store LAN Receipt: " : "Receipt URL: "}
            {receipt.receiptUrl}
          </div>
          {store.receiptFooter && (
            <p className="text-[11px] text-slate-300 print:text-black pt-1">
              {store.receiptFooter}
            </p>
          )}
        </footer>
      </article>
    </div>
  );
}
