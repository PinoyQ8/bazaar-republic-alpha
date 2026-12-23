'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  AlertTriangle,
  Lock,
  Scale,
  RefreshCw,
  ShieldCheck,
  PackageCheck,
  MessageSquare,
} from 'lucide-react';
import { useBazaarVault, EscrowDetails } from '@/hooks/useBazaarVault';
import { useAuth } from '@/context/AuthContext';
import {
  buildBearerAuthHeaders,
  sanitizeClientBearerToken,
} from '@/lib/auth/client-token';
import {
  normalizeClientSettlementMode,
  resolveSettlementDisclosure,
  type SettlementModeValue,
} from '@/lib/escrow/settlementDisplay';

interface EscrowWidgetProps {
  orderId: string;
  consumerAddress: string;
}

function normalizeLookupEscrowId(rawOrderId: string): string {
  const cleaned = rawOrderId.trim().replace(/-/g, '_');
  if (!cleaned) return '';
  // Preserve existing canonical prefixes without synthetic double-prefixing
  if (/^(ESC_|escrow_|LIVE_PI_|PQ30_|BZR_)/i.test(cleaned)) {
    return cleaned;
  }
  return `ESC_${cleaned}`;
}

export const OrderEscrowWidget: React.FC<EscrowWidgetProps> = ({
  orderId,
  consumerAddress,
}) => {
  const { pioneer, accessToken } = useAuth();
  const { fetchEscrow } = useBazaarVault();
  const [escrow, setEscrow] = useState<EscrowDetails | null>(null);
  const [actionTxHash, setActionTxHash] = useState<string | null>(null);
  const [actionSettlementMode, setActionSettlementMode] =
    useState<SettlementModeValue | null>(null);
  const [actionA2uTxid, setActionA2uTxid] = useState<string | null>(null);
  const [isQuerying, setIsQuerying] = useState<boolean>(true);
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [autoSyncing, setAutoSyncing] = useState<boolean>(false);
  const [showDisputeForm, setShowDisputeForm] = useState<boolean>(false);
  const [disputeReason, setDisputeReason] = useState<string>('');
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const lookupId = normalizeLookupEscrowId(orderId);
  const canonicalEscrowId = (escrow?.escrow_id || lookupId).trim();
  const sweepAttemptedRef = useRef<boolean>(false);

  const loadState = useCallback(async () => {
    if (!lookupId) {
      setIsQuerying(false);
      return;
    }
    setIsQuerying(true);
    setErrorMessage(null);
    try {
      const data = await fetchEscrow(lookupId);
      if (data) {
        setEscrow(data);
      } else {
        setErrorMessage(`Escrow record not found for ${lookupId}`);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to fetch escrow status');
    } finally {
      setIsQuerying(false);
    }
  }, [lookupId, fetchEscrow]);

  useEffect(() => {
    sweepAttemptedRef.current = false;
    void loadState();
  }, [lookupId, loadState]);

  const handleLockOnChain = useCallback(
    async (isAutoTrigger = false) => {
      if (!escrow) return;
      if (isAutoTrigger) {
        setAutoSyncing(true);
      } else {
        setActionLoading(true);
      }
      setErrorMessage(null);

      try {
        const res = await fetch('/api/vault/sweep-pending', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ escrowId: canonicalEscrowId, scope: 'escrows' }),
        });

        const payload = await res.json().catch(() => ({}));
        if (res.status === 401 || res.status === 403) {
          if (!isAutoTrigger) {
            setErrorMessage(
              'Queued for automatic SoloHost node sync (Owner/Manager authorization required for manual sweep).'
            );
          }
          return;
        }
        const item = Array.isArray(payload?.results)
          ? payload.results.find((r: any) => r.escrowId === canonicalEscrowId)
          : null;

        if (!res.ok || payload?.success === false) {
          throw new Error(payload?.error || 'On-chain sweep failed');
        }

        if (item?.status === 'NEEDS_REVIEW') {
          setErrorMessage(
            item.error || item.reason || 'Escrow requires store operator review before sealing.'
          );
          return;
        }

        if (item?.status === 'RETRY_QUEUED') {
          if (!isAutoTrigger) {
            setErrorMessage(item.error || 'RPC unreachable; queued for reconnect retry.');
          }
          return;
        }

        if (item?.txHash) {
          setActionTxHash(item.txHash);
        }
        await loadState();
      } catch (err: any) {
        if (!isAutoTrigger) {
          setErrorMessage(err?.message || 'On-chain lock transaction failed');
        }
      } finally {
        setAutoSyncing(false);
        setActionLoading(false);
      }
    },
    [escrow, canonicalEscrowId, loadState]
  );

  // Auto-seal PendingOnChain escrows immediately when online or upon WAN reconnect
  useEffect(() => {
    if (!escrow || escrow.status !== 'PendingOnChain') return;

    const triggerIfOnline = () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (sweepAttemptedRef.current) return;
      sweepAttemptedRef.current = true;
      void handleLockOnChain(true);
    };

    triggerIfOnline();

    const handleOnline = () => {
      sweepAttemptedRef.current = false;
      triggerIfOnline();
    };

    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [escrow, handleLockOnChain]);

  const buildRequestHeaders = () => {
    const token =
      sanitizeClientBearerToken(accessToken) ||
      sanitizeClientBearerToken(pioneer?.accessToken) ||
      '';
    const headers = buildBearerAuthHeaders(token, {
      'Content-Type': 'application/json',
    });
    const uid = (pioneer?.uid || '').trim();
    if (uid) headers['x-pioneer-uid'] = uid;
    return headers;
  };

  const handleConfirmDeliveryAndRelease = async () => {
    if (!escrow || actionLoading) return;
    setActionLoading(true);
    setErrorMessage(null);
    setActionMessage(null);
    try {
      const res = await fetch('/api/escrow/release', {
        method: 'POST',
        credentials: 'include',
        headers: buildRequestHeaders(),
        body: JSON.stringify({
          escrowId: canonicalEscrowId,
          ...(consumerAddress ? { consumerAddress } : {}),
          reason: 'Buyer confirmed delivery in Pi Browser',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        throw new Error(data?.error || `Escrow release failed (HTTP ${res.status})`);
      }
      if (typeof data?.sorobanTxHash === 'string' && data.sorobanTxHash) {
        setActionTxHash(data.sorobanTxHash);
      } else if (typeof data?.piTxid === 'string' && data.piTxid) {
        setActionTxHash(data.piTxid);
      }
      const returnedMode = normalizeClientSettlementMode(data?.settlementMode);
      if (returnedMode) {
        setActionSettlementMode(returnedMode);
      }
      if (typeof data?.a2uTxid === 'string' && data.a2uTxid.trim()) {
        setActionA2uTxid(data.a2uTxid.trim());
      }
      const modeLabel =
        returnedMode === 'ON_CHAIN' || returnedMode === 'ON_CHAIN_VERIFIED'
          ? ' (On-Chain Settled)'
          : returnedMode === 'A2U'
            ? ' (Pi A2U Payout)'
            : returnedMode === 'LEDGER_ONLY'
              ? ' (Ledger-Recorded · LEDGER_ONLY)'
              : '';
      setActionMessage(
        data?.alreadyReleased
          ? 'Delivery already confirmed — escrow funds are RELEASED.'
          : `Delivery confirmed. Escrow transitioned to RELEASED${modeLabel}.`
      );
      await loadState();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Delivery confirmation failed');
    } finally {
      setActionLoading(false);
    }
  };

  const handleOpenDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!escrow || actionLoading) return;
    setActionLoading(true);
    setErrorMessage(null);
    setActionMessage(null);
    try {
      const res = await fetch('/api/escrow/dispute', {
        method: 'POST',
        credentials: 'include',
        headers: buildRequestHeaders(),
        body: JSON.stringify({
          escrowId: canonicalEscrowId,
          reason:
            disputeReason.trim() || 'Buyer reported delivery issue for 5-Elder arbitration',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        throw new Error(data?.error || `Failed to open dispute (HTTP ${res.status})`);
      }
      setShowDisputeForm(false);
      setDisputeReason('');
      setActionMessage(
        `Dispute opened (${Array.isArray(data?.selectedElders) ? data.selectedElders.length : 5}-Elder panel assigned). Escrow is now DISPUTED.`
      );
      await loadState();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to open dispute');
    } finally {
      setActionLoading(false);
    }
  };

  if (isQuerying) {
    return (
      <div className="p-4 rounded-2xl border border-slate-800 bg-slate-900 text-slate-300 text-xs flex items-center gap-3">
        <div className="w-4 h-4 rounded-full border-2 border-cyan-500 border-t-transparent animate-spin motion-reduce:animate-none shrink-0" />
        <span className="font-mono truncate">Checking Escrow Vault for {lookupId}...</span>
      </div>
    );
  }

  if (!escrow) {
    return (
      <div className="p-4 rounded-2xl border border-slate-800 bg-slate-900 text-slate-300 text-xs space-y-2.5">
        <p className="font-semibold text-slate-100">No active escrow found</p>
        <p className="text-[11px] text-slate-400 font-mono break-all">Escrow ID: {lookupId}</p>
        {errorMessage && <p className="text-xs text-rose-300">{errorMessage}</p>}
        <button
          type="button"
          onClick={() => void loadState()}
          className="min-h-11 w-full px-3 py-2 text-xs font-semibold bg-slate-950 border border-slate-800 hover:border-slate-700 text-cyan-300 rounded-xl transition-colors cursor-pointer"
        >
          Retry Lookup
        </button>
      </div>
    );
  }

  const isLocked = escrow.status === 'Locked';
  const isDisputed = escrow.status === 'Disputed';
  const isReleased = escrow.status === 'Released';
  const isRefunded = escrow.status === 'Refunded';
  const isResolved = isReleased || isRefunded;
  const displayPiTxid = escrow.pi_txid || actionTxHash;
  const displayA2uTxid = actionA2uTxid || escrow.a2u_txid || null;
  const dispute = escrow.dispute;
  const sellerDelivery = escrow.seller_delivery ?? null;
  const sellerDisputeResponse = escrow.seller_dispute_response ?? null;
  const isSellerDelivered = Boolean(sellerDelivery?.delivered);
  const settlementDisclosure = isResolved
    ? resolveSettlementDisclosure({
        settlementMode: actionSettlementMode || escrow.settlement_mode,
        sorobanTxHash: escrow.soroban_tx_hash,
        isRefund: isRefunded,
      })
    : null;

  return (
    <div className="p-4 rounded-2xl border border-slate-800 bg-slate-900 space-y-4 text-slate-100">
      <div className="flex justify-between items-center gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-slate-50 truncate">
            Buyer Escrow Lifecycle (Native Pi)
          </h3>
          <p className="text-[11px] text-slate-400 font-mono truncate">
            {canonicalEscrowId}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`whitespace-nowrap px-2.5 py-1 text-[10px] font-mono rounded-md font-semibold uppercase border ${
              isReleased
                ? 'bg-emerald-950/60 text-emerald-300 border-emerald-800/70'
                : isRefunded
                  ? 'bg-cyan-950/60 text-cyan-300 border-cyan-800/70'
                  : isDisputed
                    ? 'bg-rose-950/60 text-rose-300 border-rose-800/70'
                    : escrow.status === 'PendingOnChain'
                      ? 'bg-cyan-950/60 text-cyan-300 border-cyan-800/70'
                      : 'bg-amber-950/60 text-amber-300 border-amber-800/70'
            }`}
          >
            {autoSyncing ? 'Syncing...' : escrow.status.toUpperCase()}
          </span>
          <button
            type="button"
            onClick={() => void loadState()}
            aria-label="Refresh escrow status"
            className="min-h-9 min-w-9 inline-flex items-center justify-center rounded-lg border border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-100 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 3-Step Delivery, Dispute & Release Loop Indicator */}
      <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px] text-center">
        <div
          className={`rounded-lg border px-2 py-1.5 ${
            isLocked || isDisputed || isResolved
              ? 'border-emerald-700/70 bg-emerald-950/40 text-emerald-300 font-semibold'
              : 'border-slate-800 bg-slate-950 text-slate-500'
          }`}
        >
          1. LOCKED
        </div>
        <div
          className={`rounded-lg border px-2 py-1.5 ${
            isDisputed
              ? 'border-rose-700/80 bg-rose-950/40 text-rose-300 font-semibold'
              : isResolved
                ? 'border-emerald-700/70 bg-emerald-950/40 text-emerald-300 font-semibold'
                : isSellerDelivered
                  ? 'border-cyan-700/80 bg-cyan-950/45 text-cyan-200 font-semibold'
                  : 'border-amber-800/60 bg-amber-950/25 text-amber-300'
          }`}
        >
          2. {isDisputed ? 'DISPUTED' : isSellerDelivered ? 'DELIVERED' : 'DELIVERY'}
        </div>
        <div
          className={`rounded-lg border px-2 py-1.5 ${
            isReleased
              ? 'border-emerald-700/80 bg-emerald-950/50 text-emerald-300 font-semibold'
              : isRefunded
                ? 'border-cyan-700/80 bg-cyan-950/50 text-cyan-300 font-semibold'
                : 'border-slate-800 bg-slate-950 text-slate-500'
          }`}
        >
          3. {isRefunded ? 'REFUNDED' : 'RELEASED'}
        </div>
      </div>

      <div className="text-xs text-slate-300 space-y-2 bg-slate-950 p-3.5 rounded-xl border border-slate-800">
        <div className="flex justify-between gap-2">
          <span className="text-slate-400">Locked Amount</span>
          <span className="font-mono font-semibold text-amber-300 tabular-nums">
            {(Number(escrow.amount) / 10_000_000).toFixed(4)} Pi
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-slate-400">Buyer</span>
          <span className="font-mono text-slate-200 truncate max-w-[180px]">
            {escrow.consumer || consumerAddress || 'Verified Pioneer'}
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-slate-400">Seller / Fulfillment</span>
          <span className="font-mono text-slate-200 truncate max-w-[180px]">
            {escrow.provider || 'Assigned Merchant'}
          </span>
        </div>
        {escrow.payment_id && (
          <div className="flex justify-between gap-2">
            <span className="text-slate-400 shrink-0">Pi Payment ID</span>
            <span className="font-mono text-cyan-300 truncate max-w-[180px]">
              {escrow.payment_id}
            </span>
          </div>
        )}
        {displayPiTxid && (
          <div className="flex justify-between gap-2">
            <span className="text-slate-400 shrink-0">Pi TXID</span>
            <span className="font-mono text-emerald-300 truncate max-w-[180px]" title={displayPiTxid}>
              {displayPiTxid}
            </span>
          </div>
        )}
      </div>

      {escrow.status === 'PendingOnChain' && (
        <button
          type="button"
          onClick={() => void handleLockOnChain(false)}
          disabled={actionLoading || autoSyncing}
          className="w-full min-h-11 py-2.5 px-4 bg-cyan-500 hover:bg-cyan-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs rounded-xl transition-colors cursor-pointer"
        >
          {actionLoading || autoSyncing
            ? 'Sealing Escrow On-Chain...'
            : 'Seal Escrow On-Chain'}
        </button>
      )}

      {isLocked && (
        <div className="space-y-2.5">
          {isSellerDelivered && sellerDelivery && (
            <div className="rounded-xl border border-cyan-700/70 bg-cyan-950/30 p-3 space-y-1.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="font-mono font-semibold text-cyan-200 uppercase inline-flex items-center gap-1.5">
                  <PackageCheck className="w-4 h-4 shrink-0 text-cyan-300" />
                  <span>Seller Marked Order Delivered</span>
                </span>
                <span className="font-mono text-[10px] text-cyan-300/90 tabular-nums">
                  {new Date(sellerDelivery.deliveredAt).toLocaleString([], {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}
                </span>
              </div>
              {sellerDelivery.note && (
                <p className="text-slate-200 leading-relaxed">
                  Seller note: &ldquo;{sellerDelivery.note}&rdquo;
                </p>
              )}
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Verify receipt of your order, then tap Confirm Delivery below to release Pi to the Seller—or open a 5-Elder dispute if there is an issue.
              </p>
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleConfirmDeliveryAndRelease()}
            disabled={actionLoading}
            className="w-full min-h-11 py-2.5 px-4 bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-1.5"
          >
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>
              {actionLoading
                ? 'Confirming Delivery & Releasing...'
                : 'Confirm Delivery & Release Pi to Seller'}
            </span>
          </button>

          {!showDisputeForm ? (
            <button
              type="button"
              onClick={() => {
                setShowDisputeForm(true);
                setErrorMessage(null);
              }}
              disabled={actionLoading}
              className="w-full min-h-11 py-2.5 px-4 rounded-xl border border-rose-800/70 bg-rose-950/35 hover:bg-rose-900/40 text-rose-200 font-semibold text-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5"
            >
              <Scale className="w-4 h-4 shrink-0" />
              <span>Report Issue / Open Dispute</span>
            </button>
          ) : (
            <form
              onSubmit={handleOpenDispute}
              className="rounded-xl border border-rose-800/70 bg-slate-950 p-3 space-y-2.5"
            >
              <label className="block text-xs font-semibold text-rose-200">
                Describe the delivery issue for the 5-Elder panel:
              </label>
              <input
                type="text"
                value={disputeReason}
                onChange={(e) => setDisputeReason(e.target.value)}
                placeholder="Item not delivered, damaged, or mismatch..."
                disabled={actionLoading}
                className="w-full min-h-11 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-rose-500 focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setShowDisputeForm(false)}
                  disabled={actionLoading}
                  className="min-h-10 rounded-xl border border-slate-700 bg-slate-900 text-slate-300 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="min-h-10 rounded-xl bg-rose-500 hover:bg-rose-400 text-slate-950 text-xs font-semibold cursor-pointer"
                >
                  {actionLoading ? 'Opening Dispute...' : 'Submit Dispute'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {isDisputed && (
        <div className="rounded-xl border border-rose-800/70 bg-rose-950/25 p-3.5 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono font-semibold text-rose-300 uppercase flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Disputed · 5-Elder Resolution</span>
            </span>
            <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-rose-950 border border-rose-800 text-rose-200">
              {dispute?.status || 'VOTING'}
            </span>
          </div>
          {dispute?.reason && (
            <p className="text-slate-300 leading-relaxed">
              <strong className="text-rose-200 font-medium">Buyer claim:</strong>{' '}
              {dispute.reason}
            </p>
          )}
          {sellerDisputeResponse && (
            <div className="rounded-lg border border-cyan-800/60 bg-slate-950/80 p-2.5 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-1.5 font-mono text-[10px] text-cyan-300">
                <span className="inline-flex items-center gap-1 font-semibold uppercase">
                  <MessageSquare className="w-3 h-3 shrink-0" />
                  <span>Seller Dispute Response</span>
                </span>
                <span className="text-slate-400 tabular-nums">
                  {new Date(sellerDisputeResponse.respondedAt).toLocaleString([], {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}
                </span>
              </div>
              <p className="text-slate-200 leading-relaxed">
                {sellerDisputeResponse.response}
              </p>
              {sellerDisputeResponse.evidenceRef && (
                <p className="font-mono text-[10px] text-cyan-300 break-all">
                  Evidence Ref: {sellerDisputeResponse.evidenceRef}
                </p>
              )}
            </div>
          )}
          <div className="flex items-center justify-between font-mono text-[11px] text-slate-400 pt-1 border-t border-rose-900/50">
            <span>Buyer Votes: {dispute?.votesForConsumer ?? 0}</span>
            <span>Seller Votes: {dispute?.votesForMerchant ?? 0}</span>
          </div>
          <Link
            href="/mesh/escrow"
            className="w-full min-h-10 mt-1 rounded-xl border border-amber-700/70 bg-slate-950 hover:border-amber-500 text-amber-300 font-mono text-xs font-semibold flex items-center justify-center"
          >
            Inspect Dispute &amp; Elder Resolution in Escrow Vault
          </Link>
        </div>
      )}

      {isResolved && (
        <div
          className={`rounded-xl border p-3.5 space-y-2 text-xs ${
            isReleased
              ? 'border-emerald-800/70 bg-emerald-950/30 text-emerald-200'
              : 'border-cyan-800/70 bg-cyan-950/30 text-cyan-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold flex items-center gap-1.5">
              {isReleased ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
              ) : (
                <Lock className="w-4 h-4 shrink-0 text-cyan-400" />
              )}
              <span>
                {isReleased
                  ? 'Escrow Released to Seller'
                  : 'Escrow Refunded to Buyer'}
              </span>
            </div>
            {settlementDisclosure && (
              <span
                className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                  settlementDisclosure.tone === 'emerald'
                    ? 'border-emerald-700/80 bg-emerald-950/70 text-emerald-200'
                    : 'border-amber-700/80 bg-amber-950/70 text-amber-200'
                }`}
              >
                {settlementDisclosure.badge}
              </span>
            )}
          </div>
          {settlementDisclosure && (
            <p className="text-[11px] text-slate-300 leading-relaxed">
              {settlementDisclosure.detail}
            </p>
          )}
          {displayA2uTxid && (
            <p className="text-[11px] font-mono text-emerald-300 break-all">
              A2U Payout TXID: {displayA2uTxid}
            </p>
          )}
          {escrow.soroban_tx_hash && (
            <p className="text-[11px] font-mono text-emerald-300 break-all">
              Soroban TX: {escrow.soroban_tx_hash}
            </p>
          )}
          {dispute && (
            <p className="text-[11px] text-slate-300 font-mono">
              Resolution Outcome: {dispute.status} (Buyer {dispute.votesForConsumer} · Seller {dispute.votesForMerchant})
            </p>
          )}
        </div>
      )}

      {actionMessage && (
        <div className="p-3 bg-emerald-950/40 border border-emerald-800/70 rounded-xl text-xs text-emerald-200">
          {actionMessage}
        </div>
      )}

      {errorMessage && (
        <p className="text-xs text-rose-300 break-words">{errorMessage}</p>
      )}
    </div>
  );
};
