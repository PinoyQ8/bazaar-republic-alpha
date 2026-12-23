// Location: components/pos/DirectU2UQrModal.tsx
"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import {
  CheckCircle2,
  Copy,
  Check,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Wallet,
  X,
} from "lucide-react";

export interface DirectU2UOrderTarget {
  orderId: string;
  orderNumber: string;
  receiptToken: string;
  totalPiStroops: string;
  totalFiatMinor: number;
}

export interface DirectU2UVerifiedResult {
  orderId: string;
  orderNumber: string;
  receiptToken: string;
  totalPiStroops: string;
  totalFiatMinor: number;
  txHash: string;
  amountPi: number;
  network: string;
}

interface DirectU2UQrModalProps {
  open: boolean;
  order: DirectU2UOrderTarget | null;
  onClose: () => void;
  onVerified: (result: DirectU2UVerifiedResult) => void | Promise<void>;
}

interface U2UInstructions {
  network: "mainnet" | "testnet";
  horizonUrl: string;
  merchantWallet: string | null;
  memo: string;
  amountPi: number;
  orderNumber: string;
  paymentStatus: string;
  piTxid?: string | null;
}

export function DirectU2UQrModal({
  open,
  order,
  onClose,
  onVerified,
}: DirectU2UQrModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const [loadingInfo, setLoadingInfo] = useState(false);
  const [info, setInfo] = useState<U2UInstructions | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [verifying, setVerifying] = useState(false);
  const [autoPoll, setAutoPoll] = useState(true);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [txHashInput, setTxHashInput] = useState<string>("");
  const [showTxInput, setShowTxInput] = useState<boolean>(false);
  const [copiedField, setCopiedField] = useState<"wallet" | "memo" | "amount" | null>(
    null
  );
  const [verifiedTxHash, setVerifiedTxHash] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && order) {
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") {
          dialog.showModal();
        } else {
          dialog.setAttribute("open", "");
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, order]);

  useEffect(() => {
    if (!open || !order) {
      setInfo(null);
      setQrDataUrl("");
      setStatusMessage(null);
      setErrorMessage(null);
      setTxHashInput("");
      setShowTxInput(false);
      setVerifiedTxHash(null);
      return;
    }

    let cancelled = false;
    setLoadingInfo(true);
    setErrorMessage(null);
    setStatusMessage(null);
    setVerifiedTxHash(null);

    void fetch(`/api/pos/orders/${encodeURIComponent(order.orderId)}/verify-u2u`, {
      cache: "no-store",
      credentials: "include",
    })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        if (!res.ok || !data?.success) {
          setErrorMessage(
            data?.message || data?.error || "Failed to load Direct U2U instructions."
          );
          return;
        }
        setInfo({
          network: data.network === "mainnet" ? "mainnet" : "testnet",
          horizonUrl: String(data.horizonUrl || ""),
          merchantWallet:
            typeof data.merchantWallet === "string" && data.merchantWallet.trim()
              ? data.merchantWallet.trim()
              : null,
          memo: String(data.memo || order.orderNumber),
          amountPi: Number(data.amountPi || 0),
          orderNumber: String(data.orderNumber || order.orderNumber),
          paymentStatus: String(data.paymentStatus || "DRAFT"),
          piTxid: data.piTxid || null,
        });
      })
      .catch(() => {
        if (!cancelled) {
          setErrorMessage("Unable to reach POS server for Direct U2U info.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingInfo(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, order]);

  useEffect(() => {
    if (!info?.merchantWallet) {
      setQrDataUrl("");
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(info.merchantWallet, {
      width: 210,
      margin: 2,
      color: { dark: "#0f172a", light: "#ffffff" },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl("");
      });
    return () => {
      cancelled = true;
    };
  }, [info?.merchantWallet]);

  const handleCopy = async (
    field: "wallet" | "memo" | "amount",
    value: string
  ) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 1800);
    } catch {
      // Clipboard may be restricted in some webviews
    }
  };

  const runHorizonCheck = useCallback(
    async (manual = false) => {
      if (!order || !info?.merchantWallet || verifying || verifiedTxHash) return;
      setVerifying(true);
      if (manual) {
        setErrorMessage(null);
      }

      try {
        const res = await fetch(
          `/api/pos/orders/${encodeURIComponent(order.orderId)}/verify-u2u`,
          {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...(txHashInput.trim() ? { txHash: txHashInput.trim() } : {}),
            }),
          }
        );
        const data = await res.json().catch(() => ({}));

        if (!res.ok || !data?.success) {
          setErrorMessage(
            data?.message ||
              data?.error ||
              `Horizon verification error (HTTP ${res.status}).`
          );
          return;
        }

        if (data.verified) {
          const confirmedHash = String(
            data?.verification?.txHash || data?.order?.piTxid || ""
          ).trim();
          setVerifiedTxHash(confirmedHash || "CONFIRMED");
          setStatusMessage(
            `Direct U2U payment verified on Pi ${(
              data?.verification?.network || info.network
            ).toUpperCase()} Horizon!`
          );
          setAutoPoll(false);
          await onVerified({
            orderId: order.orderId,
            orderNumber: order.orderNumber,
            receiptToken: order.receiptToken,
            totalPiStroops: order.totalPiStroops,
            totalFiatMinor: order.totalFiatMinor,
            txHash: confirmedHash,
            amountPi: Number(data?.verification?.amountPi ?? info.amountPi),
            network: String(data?.verification?.network || info.network),
          });
          return;
        }

        setStatusMessage(
          data?.message ||
            `Waiting for incoming Pi transfer with memo ${info.memo}...`
        );
      } catch {
        if (manual) {
          setErrorMessage("Network error while checking Pi Horizon.");
        }
      } finally {
        setVerifying(false);
      }
    },
    [info, onVerified, order, txHashInput, verifiedTxHash, verifying]
  );

  // Automatic 6-second Pi Horizon watcher while modal is open
  useEffect(() => {
    if (!open || !order || !info?.merchantWallet || !autoPoll || verifiedTxHash) {
      return;
    }
    const timer = setInterval(() => {
      void runHorizonCheck(false);
    }, 6000);
    return () => clearInterval(timer);
  }, [autoPoll, info?.merchantWallet, open, order, runHorizonCheck, verifiedTxHash]);

  if (!open || !order) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="direct-u2u-modal-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
          onClose();
        }
      }}
      className="fixed inset-0 m-0 h-dvh w-full max-h-none max-w-none bg-transparent p-3 text-slate-100 backdrop:bg-slate-950/85 open:flex open:items-center open:justify-center"
    >
      <div
        ref={panelRef}
        className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3.5 max-h-[90dvh] overflow-y-auto overscroll-contain"
      >
        <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-md border border-cyan-700/80 bg-cyan-950/60 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-cyan-200">
                <Wallet className="h-3 w-3 shrink-0" />
                <span>In-Store Direct U2U</span>
              </span>
              {info && (
                <span
                  className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                    info.network === "mainnet"
                      ? "border-emerald-700/80 bg-emerald-950/60 text-emerald-300"
                      : "border-amber-700/80 bg-amber-950/60 text-amber-300"
                  }`}
                >
                  Pi {info.network}
                </span>
              )}
            </div>
            <h2
              id="direct-u2u-modal-title"
              className="text-sm sm:text-base font-semibold text-slate-50 truncate"
            >
              Direct Pi Wallet Transfer · {order.orderNumber}
            </h2>
            <p className="text-[11px] text-slate-400 leading-snug">
              Instant face-to-face Counter POS payment (no 48h escrow hold). Customer sends directly in Pi Wallet with the exact memo below.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Direct U2U modal"
            className="shrink-0 min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl border border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {loadingInfo ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs font-mono text-slate-300">
            <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
            <span>Loading Store Direct U2U details...</span>
          </div>
        ) : !info?.merchantWallet ? (
          <div className="rounded-xl border border-amber-800/70 bg-amber-950/30 p-3.5 space-y-2.5 text-xs text-amber-100">
            <div className="flex items-start gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold text-amber-200">
                  Store Receiving Pi Wallet Not Configured
                </div>
                <p className="text-slate-300 leading-relaxed">
                  An Owner or Manager must configure the store&apos;s public Pi Wallet address (<span className="font-mono text-amber-200">G...</span>) in Counter POS Settings before accepting Direct U2U transfers.
                </p>
              </div>
            </div>
            <Link
              href="/pos/settings"
              onClick={onClose}
              className="w-full min-h-11 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs flex items-center justify-center"
            >
              Open Counter POS Settings
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {/* QR Code + Exact Pi Amount */}
            <div className="rounded-2xl border border-slate-800 bg-slate-950 p-3.5 flex flex-col items-center gap-2.5 text-center">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="Merchant Pi Wallet QR Code"
                  className="w-44 h-44 rounded-xl border border-slate-700 bg-white p-1.5"
                />
              ) : (
                <div className="w-44 h-44 rounded-xl border border-slate-800 bg-slate-900 flex items-center justify-center text-slate-500">
                  <QrCode className="h-10 w-10" />
                </div>
              )}

              <div className="space-y-0.5">
                <div className="font-mono text-[10px] uppercase text-slate-400">
                  Exact Amount to Send
                </div>
                <div className="flex items-center justify-center gap-2">
                  <span className="font-mono text-xl font-bold text-amber-300 tabular-nums">
                    {info.amountPi.toFixed(4).replace(/\.?0+$/, "")} Pi
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy(
                        "amount",
                        info.amountPi.toFixed(7).replace(/\.?0+$/, "")
                      )
                    }
                    className="min-h-8 px-2 py-1 rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:text-slate-100 text-[11px] font-mono inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedField === "amount" ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedField === "amount" ? "Copied" : "Copy"}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Copyable Receiving Wallet & Required Memo */}
            <div className="space-y-2 text-xs font-mono">
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] uppercase text-slate-400">
                    Store Pi Wallet (To Address)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy("wallet", info.merchantWallet || "")
                    }
                    className="px-2 py-0.5 rounded border border-slate-700 bg-slate-900 text-cyan-300 text-[10px] inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedField === "wallet" ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedField === "wallet" ? "Copied" : "Copy"}</span>
                  </button>
                </div>
                <div className="text-[11px] text-slate-200 break-all">
                  {info.merchantWallet}
                </div>
              </div>

              <div className="rounded-xl border border-emerald-800/70 bg-emerald-950/20 p-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] uppercase font-semibold text-emerald-300">
                    Required Pi Wallet Memo
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy("memo", info.memo)}
                    className="px-2 py-0.5 rounded border border-emerald-700/80 bg-slate-950 text-emerald-300 text-[10px] inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedField === "memo" ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedField === "memo" ? "Copied" : "Copy Memo"}</span>
                  </button>
                </div>
                <div className="text-sm font-bold text-emerald-200 break-all">
                  {info.memo}
                </div>
              </div>
            </div>

            {verifiedTxHash && (
              <div className="rounded-xl border border-emerald-700/80 bg-emerald-950/40 p-3 space-y-1 text-xs text-emerald-200">
                <div className="font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                  <span>Direct U2U Payment Verified &amp; Order Paid</span>
                </div>
                <div className="font-mono text-[11px] text-emerald-300 break-all">
                  TX: {verifiedTxHash}
                </div>
              </div>
            )}

            {statusMessage && !verifiedTxHash && (
              <div
                role="status"
                className="rounded-xl border border-cyan-800/60 bg-cyan-950/25 p-2.5 text-[11px] text-cyan-200 leading-snug"
              >
                {statusMessage}
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="rounded-xl border border-rose-800/70 bg-rose-950/40 p-2.5 text-[11px] text-rose-200 leading-snug break-words"
              >
                {errorMessage}
              </div>
            )}

            {!verifiedTxHash && (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={verifying}
                  onClick={() => void runHorizonCheck(true)}
                  className="w-full min-h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw
                    className={`h-4 w-4 shrink-0 ${verifying ? "animate-spin" : ""}`}
                  />
                  <span>
                    {verifying
                      ? "Checking Pi Horizon..."
                      : "Verify Payment on Pi Horizon Now"}
                  </span>
                </button>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoPoll}
                      onChange={(e) => setAutoPoll(e.target.checked)}
                      className="rounded border-slate-700 bg-slate-950 text-emerald-500"
                    />
                    <span>Auto-watch Horizon (every 6s)</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowTxInput((prev) => !prev)}
                    className="font-mono text-cyan-300 hover:underline cursor-pointer"
                  >
                    {showTxInput ? "Hide TX Input" : "Paste TX Hash"}
                  </button>
                </div>

                {showTxInput && (
                  <input
                    type="text"
                    value={txHashInput}
                    onChange={(e) => setTxHashInput(e.target.value)}
                    placeholder="Optional 64-char Pi transaction hash..."
                    className="w-full min-h-10 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                  />
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </dialog>
  );
}
