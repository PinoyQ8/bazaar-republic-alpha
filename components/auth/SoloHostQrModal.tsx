'use client';

import React, { useEffect, useState, useCallback } from 'react';
import QRCode from 'qrcode';

export interface EscrowChallengeInput {
  escrowId: string;
  action: 'LOCK' | 'RELEASE' | 'REFUND' | 'DISPUTE';
  amountStroops: string;
  nonce?: string;
  counterpartyAddress?: string;
}

export interface PaymentChallengeInput {
  amountPi: number;
  memo: string;
  orderId?: string;
  escrowId?: string;
  metadata?: Record<string, unknown>;
}

export interface ApprovedChallengeResult {
  purpose: 'LOGIN' | 'ESCROW_ACTION' | 'PAYMENT';
  pioneer?: { uid: string; username: string };
  escrow?: {
    escrowId: string;
    action: string;
    amountStroops: string;
    txHash?: string | null;
  } | null;
  payment?: {
    orderId?: string | null;
    escrowId?: string | null;
    amountPi?: number | null;
    memo?: string | null;
    paymentId?: string | null;
    txid?: string | null;
  } | null;
}

interface SoloHostQrModalProps {
  open: boolean;
  purpose: 'LOGIN' | 'ESCROW_ACTION' | 'PAYMENT';
  nodeId?: string;
  escrow?: EscrowChallengeInput;
  payment?: PaymentChallengeInput;
  onClose: () => void;
  onApproved: (result: ApprovedChallengeResult) => void;
}

export function SoloHostQrModal({
  open,
  purpose,
  nodeId,
  escrow,
  payment,
  onClose,
  onApproved,
}: SoloHostQrModalProps) {
  const [challengeId, setChallengeId] = useState<string>('');
  const [shortCode, setShortCode] = useState<string>('');
  const [scanUrl, setScanUrl] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [status, setStatus] = useState<string>('PENDING');
  const [error, setError] = useState<string>('');

  const createChallenge = useCallback(async () => {
    setError('');
    setStatus('PENDING');
    setQrDataUrl('');

    try {
      const res = await fetch('/api/auth/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          purpose,
          nodeId,
          ...(purpose === 'ESCROW_ACTION' && escrow
            ? {
                escrowId: escrow.escrowId,
                action: escrow.action,
                amountStroops: escrow.amountStroops,
                nonce: escrow.nonce,
                counterpartyAddress: escrow.counterpartyAddress,
              }
            : {}),
          ...(purpose === 'PAYMENT' && payment
            ? {
                amountPi: payment.amountPi,
                memo: payment.memo,
                orderId: payment.orderId,
                escrowId: payment.escrowId,
                metadata: payment.metadata,
              }
            : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'CHALLENGE_CREATE_FAILED');
      }

      setChallengeId(data.challengeId);
      setShortCode(data.shortCode);
      setScanUrl(data.qrPayload);

      const imageUrl = await QRCode.toDataURL(data.qrPayload, {
        width: 240,
        margin: 2,
      });
      setQrDataUrl(imageUrl);
    } catch (err: any) {
      setError(err?.message || 'Failed to generate QR challenge');
    }
  }, [purpose, nodeId, escrow, payment]);

  useEffect(() => {
    if (!open) return;
    void createChallenge();
  }, [open, createChallenge]);

  useEffect(() => {
    if (!open || !challengeId || status !== 'PENDING') return;

    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/auth/challenge?id=${encodeURIComponent(challengeId)}`, {
          cache: 'no-store',
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) return;

        if (data.status === 'APPROVED' || data.status === 'CONSUMED') {
          setStatus(data.status);
          clearInterval(interval);
          onApproved({
            purpose: data.purpose,
            pioneer: data.pioneer,
            escrow: data.escrow,
            payment: data.payment,
          });
        } else if (data.status === 'EXPIRED' || data.status === 'REJECTED') {
          setStatus(data.status);
          clearInterval(interval);
        }
      } catch {
        // Keep polling on transient network hiccup
      }
    }, 2000);

    return () => clearInterval(interval);
  }, [open, challengeId, status, onApproved]);

  if (!open) return null;

  const heading =
    purpose === 'PAYMENT'
      ? `Pay ${payment?.amountPi ?? ''} π via Pi Wallet QR`
      : purpose === 'ESCROW_ACTION'
      ? `Approve Escrow ${escrow?.action || ''}`
      : 'SoloHost Pioneer QR Sign-In';

  const subtitle =
    purpose === 'PAYMENT'
      ? `${payment?.memo || 'SoloHost Payment'}${payment?.orderId ? ` • ${payment.orderId}` : ''}`
      : purpose === 'ESCROW_ACTION'
      ? `Escrow ${escrow?.escrowId} • ${escrow?.amountStroops} stroops`
      : 'Scan with any phone after Pi Sign-In to validate Pioneer ID';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-xl space-y-4">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-base font-bold">{heading}</h2>
            <p className="text-xs text-slate-400">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-2 py-1 text-xs text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            Close
          </button>
        </div>

        <div className="flex flex-col items-center justify-center rounded-xl bg-white p-4">
          {qrDataUrl ? (
            <img src={qrDataUrl} alt="SoloHost Authorization QR" className="h-56 w-56" />
          ) : (
            <div className="flex h-56 w-56 items-center justify-center text-xs text-slate-600">
              {error ? 'QR Error' : 'Generating QR...'}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between rounded-lg bg-slate-950 px-3 py-2 text-xs">
          <span className="text-slate-400">Fallback Code:</span>
          <span className="font-mono font-bold tracking-wider text-amber-400">{shortCode || '------'}</span>
        </div>

        {scanUrl && (
          <div className="truncate text-[11px] text-slate-500" title={scanUrl}>
            URL: {scanUrl}
          </div>
        )}

        <div className="flex items-center justify-between pt-1 text-xs">
          <span className="text-slate-400">Status: {status}</span>
          {(status === 'EXPIRED' || status === 'REJECTED' || Boolean(error)) && (
            <button
              type="button"
              onClick={createChallenge}
              className="rounded-lg bg-amber-500 px-3 py-1.5 font-semibold text-slate-950 hover:bg-amber-400"
            >
              Regenerate QR
            </button>
          )}
        </div>

        {error && <div className="text-xs text-rose-400">{error}</div>}
      </div>
    </div>
  );
}