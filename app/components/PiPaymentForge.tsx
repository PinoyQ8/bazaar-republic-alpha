'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { isMainnetHost, isTestnetHost } from '@/lib/pi/piClientEnv';
import {
  ensurePiSdkInitialized,
  recoverIncompletePaymentOnServer,
  safePiAuthenticate,
} from '@/app/utils/safePi';
import { Loader2, Coins, AlertTriangle, CheckCircle2 } from 'lucide-react';

interface PiPaymentForgeProps {
  amount?: number; // Optional override; defaults to 0.1 on Mainnet, 1 on Testnet
  memo: string;
  metadata?: Record<string, any>;
  onSuccess?: (txid: string) => void;
}

function detectIsMainnet(): boolean {
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (isMainnetHost(host)) return true;
    if (isTestnetHost(host)) return false;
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

  const [isMainnet, setIsMainnet] = useState<boolean>(
    () => process.env.NEXT_PUBLIC_PI_SANDBOX === 'false'
  );

  useEffect(() => {
    setIsMainnet(detectIsMainnet());
  }, []);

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
    setStatusMsg('[AUTH] Authenticating Pi SDK payment scope...');

    ensurePiSdkInitialized((window as any).Pi);

    let effectiveUid = pioneer.uid;
    let effectiveUsername = pioneer.username;

    try {
      const authResult = await safePiAuthenticate(
        ['username', 'payments', 'wallet_address'],
        async (incompletePayment) => {
          setStatusMsg('[RECOVERY] Resolving previous incomplete Pi payment...');
          try {
            await recoverIncompletePaymentOnServer(incompletePayment);
          } catch (recoveryErr: unknown) {
            const msg =
              recoveryErr instanceof Error
                ? recoveryErr.message
                : 'Incomplete payment recovery failed.';
            console.error('[PAYMENT_FAULT] Incomplete recovery:', recoveryErr);
            setErrorMsg(`Incomplete Recovery Fault: ${msg}`);
            throw recoveryErr;
          }
        }
      );

      if (authResult?.user?.uid?.trim()) {
        effectiveUid = authResult.user.uid.trim();
      }
      if (authResult?.user?.username?.trim()) {
        effectiveUsername = authResult.user.username.trim();
      }
    } catch (authErr: any) {
      console.error('[PAYMENT_FAULT] Auth phase:', authErr);
      setErrorMsg(`Auth Fault: ${authErr?.message || 'Pi authentication failed.'}`);
      setStatusMsg(null);
      setProcessing(false);
      return;
    }

    setStatusMsg(`[INIT] Preparing ${resolvedAmount} Pi Ledger Payload...`);

    const networkTag = isMainnet ? 'mainnet' : 'testnet';

    const paymentData = {
      amount: resolvedAmount,
      memo,
      metadata: {
        ...metadata,
        network: isMainnet ? 'MESH_MAINNET' : 'MESH_TESTNET',
        pioneer_uid: effectiveUid,
      },
    };

    const paymentCallbacks = {
      onReadyForServerApproval: async (paymentId: string) => {
        setStatusMsg('[SECURE] Awaiting API Key validation...');
        try {
          const res = await fetch('/api/payments', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'approve',
              paymentId,
              network: networkTag,
              pioneerUid: effectiveUid,
              uid: effectiveUid,
            }),
          });

          const resData = await res.json().catch(() => ({}));
          if (!res.ok || resData?.success === false) {
            throw new Error(resData?.error || `Server rejected approval (HTTP ${res.status}).`);
          }
        } catch (err: any) {
          console.error('[PAYMENT_FAULT] Approval phase:', err);
          setErrorMsg(`Approval Fault: ${err.message}`);
          setProcessing(false);
          throw err;
        }
      },

      onReadyForServerCompletion: async (paymentId: string, txid: string) => {
        setStatusMsg('[FORGE] TxHash captured. Broadcasting to Ledger...');
        try {
          const res = await fetch('/api/payments', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'complete',
              paymentId,
              txid,
              network: networkTag,
              pioneerUid: effectiveUid,
              uid: effectiveUid,
              username: effectiveUsername,
            }),
          });

          const resData = await res.json().catch(() => ({}));
          if (!res.ok || resData?.success === false) {
            throw new Error(resData?.error || `Server completion failure (HTTP ${res.status}).`);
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