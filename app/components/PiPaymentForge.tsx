'use client';

import React, { useMemo, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { Loader2, Coins, AlertTriangle, CheckCircle2 } from 'lucide-react';

interface PiPaymentForgeProps {
  amount?: number; // Optional override; defaults to 0.1 on Mainnet, 1 on Testnet
  memo: string;
  metadata?: Record<string, any>;
  onSuccess?: (txid: string) => void;
}

const MAINNET_HOSTS = new Set([
  'bazaardao6650.pinet.com',
  'project-bazaar-mainnet.vercel.app',
]);

function detectIsMainnet(): boolean {
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    if (MAINNET_HOSTS.has(host)) return true;
    if (
      host === 'bazaarrepublic3496.pinet.com' ||
      host === 'mesh-academy-alpha.vercel.app' ||
      host === 'localhost' ||
      host === '127.0.0.1'
    ) {
      return false;
    }
  }
  return process.env.NEXT_PUBLIC_PI_SANDBOX === 'false';
}

export default function PiPaymentForge({
  amount,
  memo,
  metadata = {},
  onSuccess,
}: PiPaymentForgeProps) {
  const { pioneer, isHydrated } = useAuth();
  const [processing, setProcessing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isMainnet = useMemo(() => detectIsMainnet(), []);
  const resolvedAmount = useMemo(() => {
    if (typeof amount === 'number' && Number.isFinite(amount) && amount > 0) {
      return amount;
    }
    return isMainnet ? 0.1 : 1;
  }, [amount, isMainnet]);

  const handleStake = async () => {
    setErrorMsg(null);

    if (typeof window === 'undefined' || !(window as any).Pi) {
      setErrorMsg('Pi SDK gateway unavailable. Run inside Pi Browser.');
      return;
    }

    if (!pioneer?.uid) {
      setErrorMsg('Node Identity Unverified.');
      return;
    }

    setProcessing(true);
    setStatusMsg(`[INIT] Preparing ${resolvedAmount} Pi Ledger Payload...`);

    const networkTag = isMainnet ? 'mainnet' : 'testnet';

    const paymentData = {
      amount: resolvedAmount,
      memo,
      metadata: {
        ...metadata,
        network: isMainnet ? 'MESH_MAINNET' : 'MESH_TESTNET',
        pioneer_uid: pioneer.uid,
      },
    };

    const paymentCallbacks = {
      onReadyForServerApproval: async (paymentId: string) => {
        setStatusMsg('[SECURE] Awaiting API Key validation...');
        try {
          const res = await fetch('/api/payments', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'approve',
              paymentId,
              network: networkTag,
            }),
          });

          if (!res.ok) {
            const errDetails = await res.json().catch(() => ({}));
            throw new Error(errDetails.error || 'Server rejected approval.');
          }
        } catch (err: any) {
          console.error('[PAYMENT_FAULT] Approval phase:', err);
          setErrorMsg(`Approval Fault: ${err.message}`);
          throw err;
        }
      },

      onReadyForServerCompletion: async (paymentId: string, txid: string) => {
        setStatusMsg('[FORGE] TxHash captured. Broadcasting to Ledger...');
        try {
          const res = await fetch('/api/payments', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'complete',
              paymentId,
              txid,
              network: networkTag,
              uid: pioneer.uid,
              username: pioneer.username,
            }),
          });

          if (!res.ok) {
            const errDetails = await res.json().catch(() => ({}));
            throw new Error(errDetails.error || 'Server completion failure.');
          }

          setStatusMsg('[VERIFIED] Stake Locked in MESH Vault.');
          if (onSuccess) onSuccess(txid);
        } catch (err: any) {
          console.error('[PAYMENT_FAULT] Completion phase:', err);
          setErrorMsg(`Completion Fault: ${err.message}`);
        } finally {
          setProcessing(false);
        }
      },

      onCancel: (paymentId: string) => {
        console.warn(`[PAYMENT_LOG] Cancelled by Pioneer: ${paymentId}`);
        setErrorMsg('Action aborted by user.');
        setStatusMsg(null);
        setProcessing(false);
      },

      onError: (err: any) => {
        console.error('[PAYMENT_FAULT] SDK error:', err);
        setErrorMsg(`SDK Fault: ${err?.message || 'Unknown Pi SDK error'}`);
        setProcessing(false);
      },
    };

    try {
      (window as any).Pi.createPayment(paymentData, paymentCallbacks);
    } catch (err: any) {
      console.error('[PAYMENT_FAULT] createPayment threw:', err);
      setErrorMsg(`Initiation Fault: ${err?.message || 'Unable to start payment'}`);
      setProcessing(false);
    }
  };

  if (!isHydrated) return null;

  return (
    <div className="w-full space-y-3 font-mono">
      <button
        onClick={handleStake}
        disabled={processing}
        className="w-full py-3.5 bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-bold text-xs uppercase tracking-wider rounded-xl transition-all shadow-lg flex items-center justify-center gap-2"
      >
        {processing ? (
          <Loader2 className="w-4 h-4 animate-spin text-slate-950" />
        ) : (
          <Coins className="w-4 h-4 text-slate-950" />
        )}
        <span>
          {processing
            ? 'Connecting Native Modal...'
            : `Execute ${resolvedAmount} ${isMainnet ? 'Pi' : 'Test-Pi'} Stake`}
        </span>
      </button>

      {(statusMsg || errorMsg) && (
        <div
          className={`p-3 rounded-lg border text-[10px] tracking-wide flex flex-col gap-1 ${
            errorMsg
              ? 'bg-rose-950/40 border-rose-900/60'
              : 'bg-slate-950 border-slate-800/80'
          }`}
        >
          {statusMsg && !errorMsg && (
            <p className="text-emerald-400 font-bold uppercase flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
              <span>{statusMsg}</span>
            </p>
          )}
          {errorMsg && (
            <p className="text-rose-400 flex items-start gap-1.5 leading-relaxed">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}