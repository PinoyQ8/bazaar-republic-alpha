'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import QRCode from 'qrcode';
import { RefreshCw, X } from 'lucide-react';
import {
  FrozenRecoveryCallout,
  isFrozenSignInError,
} from '@/components/auth/FrozenRecoveryCallout';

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

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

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
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
    }

    return () => {
      if (dialog.open) {
        dialog.close();
      }
    };
  }, [open]);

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
          if (typeof data.errorMessage === 'string' && data.errorMessage.trim()) {
            setError(data.errorMessage.trim());
          }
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
      ? `${payment?.memo || 'SoloHost Payment'}${payment?.orderId ? ` · ${payment.orderId}` : ''}`
      : purpose === 'ESCROW_ACTION'
      ? `Escrow ${escrow?.escrowId} · ${escrow?.amountStroops} stroops`
      : 'Scan with any phone after Pi Sign-In to validate Pioneer ID';

  const statusTone =
    status === 'APPROVED' || status === 'CONSUMED'
      ? 'border-emerald-800/70 bg-emerald-950/60 text-emerald-300'
      : status === 'EXPIRED' || status === 'REJECTED'
      ? 'border-rose-800/70 bg-rose-950/60 text-rose-300'
      : 'border-amber-800/70 bg-amber-950/60 text-amber-300';

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="solohost-qr-modal-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
          onClose();
        }
      }}
      className="fixed inset-0 m-0 h-dvh w-full max-h-none max-w-none bg-transparent p-3 sm:p-4 text-slate-100 backdrop:bg-slate-950/85 open:flex open:items-center open:justify-center"
    >
      <div
        ref={panelRef}
        className="w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 text-slate-100 space-y-4 max-h-[90dvh] overflow-y-auto overscroll-contain"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <h1
              id="solohost-qr-modal-title"
              className="text-sm sm:text-base font-semibold text-slate-50 leading-snug"
            >
              {heading}
            </h1>
            <p className="text-xs text-slate-400 break-all leading-snug">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR dialog"
            className="shrink-0 whitespace-nowrap min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700 hover:text-slate-100 transition-colors duration-150 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex flex-col items-center justify-center rounded-xl bg-white p-3.5 border border-slate-800">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt="SoloHost Authorization QR"
              className="w-full max-w-[216px] aspect-square object-contain"
            />
          ) : (
            <div className="flex w-full max-w-[216px] aspect-square items-center justify-center font-mono text-xs text-slate-600">
              {error ? 'QR Error' : 'Generating QR...'}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-xs">
          <span className="text-slate-400 shrink-0">Fallback Code</span>
          <span className="font-mono font-semibold tracking-wider text-amber-300 tabular-nums">
            {shortCode || '------'}
          </span>
        </div>

        {(challengeId || escrow?.nonce || escrow?.counterpartyAddress || scanUrl) && (
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 space-y-1 font-mono text-[10px] text-slate-400">
            {challengeId && (
              <div className="min-w-0 break-all">
                <span className="text-slate-500">ID: </span>
                <span className="text-slate-300">{challengeId}</span>
              </div>
            )}
            {escrow?.nonce && (
              <div className="min-w-0 break-all">
                <span className="text-slate-500">Nonce: </span>
                <span className="text-slate-300 tabular-nums">{escrow.nonce}</span>
              </div>
            )}
            {escrow?.counterpartyAddress && (
              <div className="min-w-0 break-all">
                <span className="text-slate-500">Counterparty: </span>
                <span className="text-cyan-300">{escrow.counterpartyAddress}</span>
              </div>
            )}
            {scanUrl && (
              <div className="min-w-0 truncate text-slate-500" title={scanUrl}>
                URL: {scanUrl}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
          <span className="flex items-center gap-1.5 text-slate-400">
            <span>Status</span>
            <span
              className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${statusTone}`}
            >
              {status}
            </span>
          </span>
          {(status === 'EXPIRED' || status === 'REJECTED' || Boolean(error)) && (
            <button
              type="button"
              onClick={createChallenge}
              className="shrink-0 whitespace-nowrap min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 font-mono text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors duration-150 cursor-pointer"
            >
              <RefreshCw size={13} className="shrink-0" />
              <span>Regenerate QR</span>
            </button>
          )}
        </div>

        {error && (
          isFrozenSignInError(error) ? (
            <FrozenRecoveryCallout errorCode={error} onNavigate={onClose} />
          ) : (
            <div className="rounded-xl border border-rose-800/70 bg-rose-950/40 p-2.5 text-xs text-rose-200 break-words">
              {error}
            </div>
          )
        )}
      </div>
    </dialog>
  );
}
