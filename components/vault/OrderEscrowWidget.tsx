'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useBazaarVault, EscrowDetails } from '@/hooks/useBazaarVault';

interface EscrowWidgetProps {
  orderId: string;
  consumerAddress: string;
}

const FALLBACK_MERCHANT_WALLET =
  'GA7UMIANNCXSZK5NQ7GCAWL3BP3GOBGVRHLSRYY5WI2KZG4SRFLZSARW';

export const OrderEscrowWidget: React.FC<EscrowWidgetProps> = ({
  orderId,
  consumerAddress,
}) => {
  const { fetchEscrow, releaseEscrow } = useBazaarVault();
  const [escrow, setEscrow] = useState<EscrowDetails | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [isQuerying, setIsQuerying] = useState<boolean>(true);
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [autoSyncing, setAutoSyncing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const escrowId = `ESC_${orderId.replace(/-/g, '_')}`;
  const sweepAttemptedRef = useRef<boolean>(false);

  const loadState = useCallback(async () => {
    setIsQuerying(true);
    setErrorMessage(null);
    try {
      const data = await fetchEscrow(escrowId);
      if (data) {
        setEscrow(data);
      } else {
        setErrorMessage(`Escrow record not found for ${escrowId}`);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to fetch escrow status');
    } finally {
      setIsQuerying(false);
    }
  }, [escrowId, fetchEscrow]);

  useEffect(() => {
    sweepAttemptedRef.current = false;
    loadState();
  }, [escrowId, loadState]);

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
          body: JSON.stringify({ escrowId, scope: 'escrows' }),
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
          ? payload.results.find((r: any) => r.escrowId === escrowId)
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
          setTxHash(item.txHash);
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
    [escrow, escrowId, loadState]
  );

  // Auto-seal PendingOnChain escrows immediately when online or upon WAN reconnect
  useEffect(() => {
    if (!escrow || escrow.status !== 'PendingOnChain') return;

    const triggerIfOnline = () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (sweepAttemptedRef.current) return;
      sweepAttemptedRef.current = true;
      handleLockOnChain(true);
    };

    triggerIfOnline();

    const handleOnline = () => {
      sweepAttemptedRef.current = false;
      triggerIfOnline();
    };

    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [escrow, handleLockOnChain]);

  const handleRelease = async () => {
    setActionLoading(true);
    setErrorMessage(null);
    try {
      const hash = await releaseEscrow({
        escrowId,
        consumerAddress,
      });
      setTxHash(hash);
      await loadState();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Transaction failed');
    } finally {
      setActionLoading(false);
    }
  };

  if (isQuerying) {
    return (
      <div className="p-4 rounded-2xl border border-slate-800 bg-slate-900 text-slate-300 text-xs flex items-center gap-3">
        <div className="w-4 h-4 rounded-full border-2 border-cyan-500 border-t-transparent animate-spin motion-reduce:animate-none shrink-0" />
        <span className="font-mono truncate">Checking Escrow Vault for {escrowId}...</span>
      </div>
    );
  }

  if (!escrow) {
    return (
      <div className="p-4 rounded-2xl border border-slate-800 bg-slate-900 text-slate-300 text-xs space-y-2.5">
        <p className="font-semibold text-slate-100">No active escrow found</p>
        <p className="text-[11px] text-slate-400 font-mono break-all">Escrow ID: {escrowId}</p>
        {errorMessage && <p className="text-xs text-rose-300">{errorMessage}</p>}
        <button
          type="button"
          onClick={() => loadState()}
          className="min-h-[44px] w-full px-3 py-2 text-xs font-semibold bg-slate-950 border border-slate-800 hover:border-slate-700 text-cyan-300 rounded-xl transition-colors cursor-pointer"
        >
          Retry Lookup
        </button>
      </div>
    );
  }

  return (
    <div className="p-4 rounded-2xl border border-slate-800 bg-slate-900 space-y-4 text-slate-100">
      <div className="flex justify-between items-center gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-slate-50 truncate">Escrow Lock Status</h3>
          <p className="text-[11px] text-slate-400 font-mono truncate">{escrowId}</p>
        </div>
        <span
          className={`shrink-0 whitespace-nowrap px-2.5 py-1 text-[10px] font-mono rounded-md font-semibold uppercase border ${
            escrow.status === 'Released'
              ? 'bg-emerald-950/60 text-emerald-300 border-emerald-800/70'
              : escrow.status === 'PendingOnChain'
                ? 'bg-cyan-950/60 text-cyan-300 border-cyan-800/70'
                : 'bg-amber-950/60 text-amber-300 border-amber-800/70'
          }`}
        >
          {autoSyncing ? 'Syncing...' : escrow.status}
        </span>
      </div>

      <div className="text-xs text-slate-300 space-y-2 bg-slate-950 p-3.5 rounded-xl border border-slate-800">
        <div className="flex justify-between gap-2">
          <span className="text-slate-400">Locked Amount</span>
          <span className="font-mono font-semibold text-amber-300 tabular-nums">
            {(Number(escrow.amount) / 10_000_000).toFixed(4)} Pi
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-slate-400">Seller / Provider</span>
          <span className="font-mono text-slate-200 truncate max-w-[180px]">
            {escrow.provider}
          </span>
        </div>
      </div>

      {escrow.status === 'PendingOnChain' && (
        <button
          type="button"
          onClick={() => handleLockOnChain(false)}
          disabled={actionLoading || autoSyncing}
          className="w-full min-h-[44px] py-2.5 px-4 bg-cyan-500 hover:bg-cyan-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs rounded-xl transition-colors cursor-pointer"
        >
          {actionLoading || autoSyncing
            ? 'Sealing Escrow On-Chain...'
            : 'Seal Escrow On-Chain'}
        </button>
      )}

      {escrow.status === 'Locked' && (
        <button
          type="button"
          onClick={handleRelease}
          disabled={actionLoading}
          className="w-full min-h-[44px] py-2.5 px-4 bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs rounded-xl transition-colors cursor-pointer"
        >
          {actionLoading
            ? 'Releasing Funds...'
            : 'Confirm Delivery & Release Funds'}
        </button>
      )}

      {txHash && (
        <div className="p-3 bg-emerald-950/40 border border-emerald-800/70 rounded-xl">
          <p className="text-[11px] text-emerald-300 break-all font-mono">
            Tx Confirmed: {txHash}
          </p>
        </div>
      )}

      {errorMessage && <p className="text-xs text-rose-300 break-words">{errorMessage}</p>}
    </div>
  );
};
