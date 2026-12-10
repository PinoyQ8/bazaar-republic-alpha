'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import QRCode from 'qrcode';
import { Globe, RefreshCw, ShieldAlert, Wifi, WifiOff, X } from 'lucide-react';
import {
  FrozenRecoveryCallout,
  isFrozenSignInError,
} from '@/components/auth/FrozenRecoveryCallout';
import { useMarketplaceMode } from '@/hooks/useMarketplaceMode';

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
  pioneer?: {
    uid: string;
    username: string;
    tier?: string;
    assignedChamber?: string;
    status?: string;
    trustScore?: number;
    walletAddress?: string | null;
    isFounder?: boolean;
  };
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

export interface ExistingQrChallengeInput {
  challengeId: string;
  shortCode: string;
  qrPayload: string;
  mode?: 'hybrid' | 'lan_only' | 'remote' | null;
  originKind?: 'PUBLIC' | 'LAN' | 'FALLBACK' | null;
  lanOrigin?: string | null;
  publicOrigin?: string | null;
  wanAvailable?: boolean;
  warningCode?: string | null;
  warningMessage?: string | null;
}

interface SoloHostQrModalProps {
  open: boolean;
  purpose: 'LOGIN' | 'ESCROW_ACTION' | 'PAYMENT';
  nodeId?: string;
  escrow?: EscrowChallengeInput;
  payment?: PaymentChallengeInput;
  existingChallenge?: ExistingQrChallengeInput | null;
  onClose: () => void;
  onApproved: (result: ApprovedChallengeResult) => void;
}

export function SoloHostQrModal({
  open,
  purpose,
  nodeId,
  escrow,
  payment,
  existingChallenge,
  onClose,
  onApproved,
}: SoloHostQrModalProps) {
  const {
    solohostMode,
    wanAvailable: runtimeWanAvailable,
    lanOrigin: runtimeLanOrigin,
    publicOrigin: runtimePublicOrigin,
    runtimeLoaded,
    refreshMode,
  } = useMarketplaceMode();

  const [challengeId, setChallengeId] = useState<string>('');
  const [shortCode, setShortCode] = useState<string>('');
  const [scanUrl, setScanUrl] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [status, setStatus] = useState<string>('PENDING');
  const [error, setError] = useState<string>('');
  const [originKind, setOriginKind] = useState<'PUBLIC' | 'LAN' | 'FALLBACK' | null>(null);
  const [challengeLanOrigin, setChallengeLanOrigin] = useState<string | null>(null);
  const [challengePublicOrigin, setChallengePublicOrigin] = useState<string | null>(null);
  const [challengeWanAvailable, setChallengeWanAvailable] = useState<boolean>(true);
  const [challengeMode, setChallengeMode] = useState<'hybrid' | 'lan_only' | 'remote' | null>(null);
  const [warningCode, setWarningCode] = useState<string | null>(null);
  const [warningMessage, setWarningMessage] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const effectiveMode = challengeMode ?? solohostMode;
  const effectiveLanOrigin = challengeLanOrigin ?? runtimeLanOrigin;
  const effectivePublicOrigin = challengePublicOrigin ?? runtimePublicOrigin;
  const effectiveWanAvailable =
    challengeWanAvailable && (!runtimeLoaded || runtimeWanAvailable) && effectiveMode !== 'lan_only';

  const isWanRequiredPurpose =
    purpose === 'PAYMENT' || purpose === 'LOGIN' || purpose === 'ESCROW_ACTION';
  const isWanBlocked =
    isWanRequiredPurpose &&
    (effectiveMode === 'lan_only' ||
      !effectiveWanAvailable ||
      (originKind === 'FALLBACK' && !effectivePublicOrigin && !effectiveLanOrigin));
  const isLanFallbackOnly =
    !isWanBlocked &&
    isWanRequiredPurpose &&
    (warningCode === 'WAN_REQUIRED' || !effectivePublicOrigin) &&
    Boolean(effectiveLanOrigin);

  const createChallenge = useCallback(async () => {
    setError('');
    setStatus('PENDING');
    setQrDataUrl('');
    setWarningCode(null);
    setWarningMessage(null);

    if (existingChallenge?.challengeId && existingChallenge?.qrPayload) {
      const nextMode = existingChallenge.mode ?? null;
      const nextOriginKind = existingChallenge.originKind ?? null;
      const nextLanOrigin = existingChallenge.lanOrigin ?? null;
      const nextPublicOrigin = existingChallenge.publicOrigin ?? null;
      const nextWanAvailable = existingChallenge.wanAvailable !== false;

      setChallengeId(existingChallenge.challengeId);
      setShortCode(existingChallenge.shortCode || '');
      setScanUrl(existingChallenge.qrPayload);
      setChallengeMode(nextMode);
      setOriginKind(nextOriginKind);
      setChallengeLanOrigin(nextLanOrigin);
      setChallengePublicOrigin(nextPublicOrigin);
      setChallengeWanAvailable(nextWanAvailable);
      setWarningCode(existingChallenge.warningCode ?? null);
      setWarningMessage(existingChallenge.warningMessage ?? null);

      const blockedOffline =
        isWanRequiredPurpose &&
        (!nextWanAvailable ||
          nextMode === 'lan_only' ||
          (nextOriginKind === 'FALLBACK' && !nextPublicOrigin && !nextLanOrigin));

      if (blockedOffline) {
        setStatus('WAN_REQUIRED');
        return;
      }

      try {
        const imageUrl = await QRCode.toDataURL(existingChallenge.qrPayload, {
          width: 240,
          margin: 2,
        });
        setQrDataUrl(imageUrl);
      } catch (err: any) {
        setError(err?.message || 'Failed to render QR challenge');
      }
      return;
    }

    try {
      const res = await fetch('/api/auth/challenge', {
        method: 'POST',
        credentials: 'include',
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

      const nextMode =
        data.mode === 'lan_only' || data.mode === 'remote' || data.mode === 'hybrid'
          ? data.mode
          : null;
      const nextOriginKind =
        data.originKind === 'PUBLIC' || data.originKind === 'LAN' || data.originKind === 'FALLBACK'
          ? data.originKind
          : null;
      const nextLanOrigin = typeof data.lanOrigin === 'string' ? data.lanOrigin : null;
      const nextPublicOrigin = typeof data.publicOrigin === 'string' ? data.publicOrigin : null;
      const nextWanAvailable = data.wanAvailable !== false;
      const nextWarningCode = typeof data.warningCode === 'string' ? data.warningCode : null;
      const nextWarningMessage =
        typeof data.warningMessage === 'string' ? data.warningMessage : null;

      setChallengeId(data.challengeId);
      setShortCode(data.shortCode);
      setScanUrl(data.qrPayload);
      setChallengeMode(nextMode);
      setOriginKind(nextOriginKind);
      setChallengeLanOrigin(nextLanOrigin);
      setChallengePublicOrigin(nextPublicOrigin);
      setChallengeWanAvailable(nextWanAvailable);
      setWarningCode(nextWarningCode);
      setWarningMessage(nextWarningMessage);

      const blockedOffline =
        isWanRequiredPurpose &&
        (!nextWanAvailable ||
          nextMode === 'lan_only' ||
          (nextOriginKind === 'FALLBACK' && !nextPublicOrigin && !nextLanOrigin));

      if (blockedOffline) {
        setStatus('WAN_REQUIRED');
        return;
      }

      const imageUrl = await QRCode.toDataURL(data.qrPayload, {
        width: 240,
        margin: 2,
      });
      setQrDataUrl(imageUrl);
    } catch (err: any) {
      setError(err?.message || 'Failed to generate QR challenge');
    }
  }, [purpose, nodeId, escrow, payment, existingChallenge, isWanRequiredPurpose]);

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
    if (!open || !challengeId || status !== 'PENDING' || isWanBlocked) return;

    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/auth/challenge?id=${encodeURIComponent(challengeId)}`, {
          cache: 'no-store',
          credentials: 'include',
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) return;

        if (data.status === 'APPROVED' || data.status === 'CONSUMED') {
          if (data.purpose === 'LOGIN' && !data.pioneer?.uid) {
            return;
          }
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
      : 'Scan with Pi Browser on your phone to validate Pioneer ID';

  const statusTone =
    status === 'APPROVED' || status === 'CONSUMED'
      ? 'border-emerald-800/70 bg-emerald-950/60 text-emerald-300'
      : status === 'EXPIRED' || status === 'REJECTED'
      ? 'border-rose-800/70 bg-rose-950/60 text-rose-300'
      : 'border-amber-800/70 bg-amber-950/60 text-amber-300';

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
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
      className="fixed inset-0 m-0 h-dvh w-full max-h-none max-w-none bg-transparent p-3 sm:p-4 text-slate-100 overscroll-contain backdrop:bg-slate-950/85 backdrop:overflow-hidden backdrop:overscroll-contain open:flex open:items-center open:justify-center"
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

        {isWanBlocked ? (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-amber-700/70 bg-amber-950/35 p-4 space-y-3 text-xs"
          >
            <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-amber-300">
              <WifiOff size={15} className="shrink-0" />
              <span>WAN_REQUIRED · Internet / HTTPS Needed</span>
            </div>
            <p className="text-amber-100/90 leading-relaxed">
              {warningMessage ||
                'Pi Wallet and Pi Sign-In require an active internet connection and HTTPS public origin (SOLOHOST_PUBLIC_URL). Local store LAN operations remain available.'}
            </p>
            {effectiveLanOrigin && (
              <div className="rounded-lg border border-slate-800 bg-slate-950/80 px-2.5 py-2 font-mono text-[10px] text-emerald-300 break-all">
                Store LAN Active: {effectiveLanOrigin}
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                refreshMode();
                void createChallenge();
              }}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 font-mono text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors duration-150 cursor-pointer"
            >
              <RefreshCw size={13} className="shrink-0" />
              <span>Check Internet &amp; Retry</span>
            </button>
          </div>
        ) : (
          <>
            {isLanFallbackOnly && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-xl border border-amber-800/70 bg-amber-950/30 p-3 flex items-start gap-2 text-[11px] text-amber-200 leading-snug"
              >
                <ShieldAlert size={15} className="shrink-0 text-amber-400 mt-0.5" />
                <div className="min-w-0 space-y-1">
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                    WAN_REQUIRED · No Public HTTPS Origin Configured
                  </div>
                  <p className="text-amber-100/85">
                    {warningMessage ||
                      'Pi Wallet / Pi Sign-In requires HTTPS (SOLOHOST_PUBLIC_URL) for remote devices. Showing local store Wi-Fi QR below.'}
                  </p>
                </div>
              </div>
            )}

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
          </>
        )}

        {!isWanBlocked && (challengeId || escrow?.nonce || escrow?.counterpartyAddress || scanUrl) && (
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 space-y-1 font-mono text-[10px] text-slate-400">
            {originKind && (
              <div className="flex items-center gap-1.5 text-[10px] pb-0.5">
                {originKind === 'PUBLIC' ? (
                  <span className="inline-flex items-center gap-1 rounded border border-cyan-800/70 bg-cyan-950/60 px-1.5 py-0.5 text-cyan-300">
                    <Globe size={10} />
                    <span>HTTPS Public Origin</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded border border-emerald-800/70 bg-emerald-950/60 px-1.5 py-0.5 text-emerald-300">
                    <Wifi size={10} />
                    <span>Store LAN Wi-Fi</span>
                  </span>
                )}
              </div>
            )}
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
              role="status"
              aria-live="polite"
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
          <div role="status" aria-live="polite">
            {isFrozenSignInError(error) ? (
              <FrozenRecoveryCallout errorCode={error} onNavigate={onClose} />
            ) : (
              <div className="rounded-xl border border-rose-800/70 bg-rose-950/40 p-2.5 text-xs text-rose-200 break-words">
                {error}
              </div>
            )}
          </div>
        )}
      </div>
    </dialog>
  );
}
