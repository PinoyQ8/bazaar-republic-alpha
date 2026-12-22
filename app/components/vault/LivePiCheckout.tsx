"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  Loader2,
  Coins,
  CheckCircle2,
  RotateCcw,
  ShieldCheck,
  ArrowRight,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import {
  recoverIncompletePaymentOnServer,
  safePiAuthenticate,
} from "@/app/utils/safePi";
import {
  ensurePiSdkInitialized,
  isMainnetHost,
  isTestnetHost,
} from "@/lib/pi/piClientEnv";

interface LivePiCheckoutProps {
  uid?: string;
  amount?: number; // Optional override; defaults to 0.1 on Mainnet, 1.0 on Testnet
  memo?: string;
  escrowId?: string;
  merchantUid?: string;
  merchantLabel?: string;
  itemTitle?: string;
  onSuccess?: (
    paymentId?: string,
    txid?: string,
    escrowId?: string
  ) => void | Promise<void>;
}

export default function LivePiCheckout({
  amount,
  memo = "Bazaar Republic Buyer Escrow Settlement",
  uid,
  escrowId,
  merchantUid,
  merchantLabel,
  itemTitle,
  onSuccess,
}: LivePiCheckoutProps) {
  const { pioneer } = useAuth() as any;
  const [status, setStatus] = useState<string>("READY");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [txDetails, setTxDetails] = useState<{
    txid?: string;
    paymentId?: string;
    escrowId?: string | null;
    escrowStatus?: string | null;
  } | null>(null);
  const [isMainnet, setIsMainnet] = useState<boolean>(
    () => process.env.NEXT_PUBLIC_PI_SANDBOX === "false"
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const host = window.location.hostname;
    if (isMainnetHost(host)) {
      setIsMainnet(true);
    } else if (isTestnetHost(host)) {
      setIsMainnet(false);
    }
  }, []);

  const resolvedAmount =
    typeof amount === "number" && Number.isFinite(amount) && amount > 0
      ? amount
      : isMainnet
      ? 0.1
      : 1.0;

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (ensurePiSdkInitialized()) return;

    const interval = setInterval(() => {
      if (ensurePiSdkInitialized()) clearInterval(interval);
    }, 150);
    return () => clearInterval(interval);
  }, []);

  const handleReset = () => {
    setStatus("READY");
    setErrorMsg(null);
    setTxDetails(null);
  };

  const handleCheckout = async () => {
    if (status !== "READY" && status !== "ERROR") return;

    const numericAmount = Number(resolvedAmount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setErrorMsg("Payment amount must be greater than 0 Pi.");
      setStatus("ERROR");
      return;
    }

    const Pi = typeof window !== "undefined" ? (window as any).Pi : null;
    if (!Pi || typeof Pi.createPayment !== "function") {
      setErrorMsg("Pi SDK unavailable. Open this Buyer checkout inside Pi Browser.");
      setStatus("ERROR");
      return;
    }

    setErrorMsg(null);
    setStatus("AUTHENTICATING");

    try {
      const authResult = await Promise.race([
        safePiAuthenticate(
          ["username", "payments", "wallet_address"],
          async (incompletePayment) => {
            setStatus("RESOLVING_INCOMPLETE");
            await recoverIncompletePaymentOnServer(incompletePayment);
          }
        ),
        new Promise<never>((_, reject) =>
          setTimeout(
            () =>
              reject(
                new Error(
                  "Pi SDK auth timed out. Verify your app URL in Developer Portal and reload Pi Browser."
                )
              ),
            10000
          )
        ),
      ]);

      const resolvedUid = authResult?.user?.uid || uid || pioneer?.uid || "pioneer";
      const accessToken =
        typeof authResult?.accessToken === "string"
          ? authResult.accessToken.trim()
          : "";
      const targetEscrowId =
        typeof escrowId === "string" && escrowId.trim()
          ? escrowId.trim()
          : `ESC_${Date.now().toString(36).toUpperCase()}`;

      setStatus("CREATING_PAYMENT");

      Pi.createPayment(
        {
          amount: numericAmount,
          memo: String(memo),
          metadata: {
            escrowId: targetEscrowId,
            type: "ESCROW_LOCK",
            asset: "PI",
            currency: "PI",
            pioneer_uid: resolvedUid,
            ...(merchantUid ? { merchantUid } : {}),
            ...(itemTitle ? { itemTitle } : {}),
          },
        },
        {
          onReadyForServerApproval: async (paymentId: string) => {
            setStatus("SERVER_APPROVING");
            const res = await fetch("/api/payments/approve", {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ paymentId }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data?.success) {
              const message = data?.error || `Server approval failed (HTTP ${res.status}).`;
              setErrorMsg(message);
              setStatus("ERROR");
              throw new Error(message);
            }
            setStatus("AWAITING_PIONEER_SIGN");
          },
          onReadyForServerCompletion: async (paymentId: string, txid: string) => {
            // Create/confirm the LOCKED EscrowLock record BEFORE calling /api/payments/complete
            // so settlementHook finds the escrow row and avoids ESCROW_NOT_ELIGIBLE_OR_MISSING.
            const hasPreExistingEscrowProp =
              typeof escrowId === "string" && escrowId.trim().length > 0;
            let confirmedEscrowId: string | null = hasPreExistingEscrowProp
              ? targetEscrowId
              : null;
            let recordedEscrowStatus: string | null = null;

            try {
              setStatus("LOCKING_ESCROW");
              const escrowRes = await fetch("/api/escrow/create", {
                method: "POST",
                credentials: "include",
                headers: {
                  "Content-Type": "application/json",
                  ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
                },
                body: JSON.stringify({
                  escrowId: targetEscrowId,
                  consumerUid: resolvedUid,
                  providerId: merchantUid || undefined,
                  amount: numericAmount,
                  paymentId,
                  txid,
                  serviceDescription:
                    itemTitle || memo || "Bazaar Republic Buyer Escrow Settlement",
                  timelockHours: 48,
                }),
              });
              const escrowData = await escrowRes.json().catch(() => null);
              if (escrowRes.ok && escrowData?.escrowId) {
                confirmedEscrowId = String(escrowData.escrowId);
                recordedEscrowStatus = String(escrowData.status || "LOCKED");
              } else {
                console.warn(
                  "[LIVE_PI_CHECKOUT] Pre-completion escrow create returned non-OK:",
                  escrowRes.status,
                  escrowData?.error
                );
              }
            } catch (escrowErr) {
              console.warn(
                "[LIVE_PI_CHECKOUT] Pre-completion escrow create threw:",
                escrowErr
              );
            }

            setStatus("SERVER_COMPLETING");
            const res = await fetch("/api/payments/complete", {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                paymentId,
                txid,
                ...(confirmedEscrowId ? { escrowId: confirmedEscrowId } : {}),
                pioneerUid: resolvedUid,
                ...(merchantUid ? { merchantUid } : {}),
              }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data?.success) {
              const message = data?.error || `Server completion failed (HTTP ${res.status}).`;
              setErrorMsg(message);
              setStatus("ERROR");
              throw new Error(message);
            }

            setTxDetails({
              paymentId,
              txid,
              escrowId: confirmedEscrowId,
              escrowStatus: recordedEscrowStatus || (confirmedEscrowId ? "LOCKED" : null),
            });
            setStatus("SUCCESS");
            if (onSuccess) {
              await onSuccess(paymentId, txid, confirmedEscrowId || undefined);
            }
          },
          onCancel: () => {
            setStatus("READY");
          },
          onError: (err: any) => {
            setErrorMsg(err?.message || "Payment execution error.");
            setStatus("ERROR");
          },
        }
      );
    } catch (err: any) {
      setErrorMsg(err?.message || "Authentication or payment setup failed.");
      setStatus("ERROR");
    }
  };

  const isCompleted = status === "SUCCESS";
  const isBusy = status !== "READY" && status !== "ERROR" && status !== "SUCCESS";

  return (
    <div className="w-full min-w-0 p-3.5 bg-slate-900 border border-slate-800 rounded-2xl space-y-3 font-mono text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-emerald-300 font-semibold uppercase tracking-wider text-[11px]">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
          <span>Buyer Checkout · Native Pi Only</span>
        </span>
        <span className="shrink-0 whitespace-nowrap rounded-md border border-amber-700/70 bg-amber-950/50 px-2 py-0.5 text-[11px] font-semibold text-amber-300 tabular-nums">
          {resolvedAmount} PI · 48h Escrow
        </span>
      </div>

      {(itemTitle || merchantLabel) && (
        <div className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs space-y-0.5">
          {itemTitle && (
            <div className="font-sans font-medium text-slate-100 truncate">
              {itemTitle}
            </div>
          )}
          {merchantLabel && (
            <div className="text-[11px] text-slate-400 truncate">
              Seller: <span className="text-slate-200">{merchantLabel}</span>
            </div>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={handleCheckout}
        disabled={isBusy || isCompleted}
        className={`w-full min-h-[46px] px-4 py-3 font-semibold text-xs uppercase tracking-wider rounded-xl transition-colors duration-150 flex items-center justify-center gap-2 whitespace-nowrap ${
          isCompleted
            ? "bg-emerald-500 text-slate-950 cursor-default"
            : "bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-400 text-slate-950 cursor-pointer"
        }`}
      >
        {status === "READY" ? (
          <>
            <Coins className="w-4 h-4 shrink-0" />
            <span>Pay {resolvedAmount} Pi into Escrow</span>
          </>
        ) : status === "ERROR" ? (
          <>
            <RotateCcw className="w-4 h-4 shrink-0" />
            <span>Retry {resolvedAmount} Pi Escrow Payment</span>
          </>
        ) : isCompleted ? (
          <>
            <CheckCircle2 className="w-4 h-4 shrink-0 text-slate-950" />
            <span>Pi Locked in 48h Escrow</span>
          </>
        ) : (
          <>
            <Loader2 className="w-4 h-4 shrink-0 animate-spin motion-reduce:animate-none text-slate-950" />
            <span className="truncate">{status.replace(/_/g, " ")}...</span>
          </>
        )}
      </button>

      {errorMsg && (
        <div className="p-2.5 bg-rose-950/40 border border-rose-800/70 rounded-xl text-rose-200 text-[11px] leading-snug break-words">
          {errorMsg}
        </div>
      )}

      {txDetails && (
        <div className="p-3 bg-emerald-950/30 border border-emerald-800/70 rounded-xl text-emerald-300 space-y-1.5 text-[11px]">
          {txDetails.escrowId && (
            <p className="font-semibold text-slate-100 break-all">
              ESCROW ID: {txDetails.escrowId} ({txDetails.escrowStatus || "LOCKED"})
            </p>
          )}
          <p className="font-semibold break-all">
            PI TXID: {txDetails.txid}
          </p>
          <p className="text-slate-400 break-all">
            PAYMENT ID: {txDetails.paymentId}
          </p>

          {isCompleted && (
            <div className="pt-1.5 flex flex-wrap items-center gap-2">
              {txDetails.escrowId && (
                <Link
                  href={`/checkout/success?orderId=${encodeURIComponent(txDetails.escrowId)}`}
                  className="min-h-10 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5"
                >
                  <span>Confirm Delivery / Track Escrow</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </Link>
              )}
              <button
                type="button"
                onClick={handleReset}
                className="min-h-10 inline-flex items-center gap-1 px-2 text-[11px] text-cyan-300 hover:text-cyan-200 underline cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3 shrink-0" />
                <span>Start New Payment</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
