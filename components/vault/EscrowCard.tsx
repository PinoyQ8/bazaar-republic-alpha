// Location: components/vault/EscrowCard.tsx
'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useBazaarVault } from '@/hooks/useBazaarVault';
import { EscrowStatus } from '@/types/bazaar-vault';
import { RefreshCw, Search, QrCode } from 'lucide-react';
import {
  SoloHostQrModal,
  type EscrowChallengeInput,
  type ApprovedChallengeResult,
} from '@/components/auth/SoloHostQrModal';

export interface VaultLookupCacheEntry {
  found: boolean;
  status: number;
  data: Record<string, unknown> | null;
  fetchedAt: number;
}

export interface EscrowCardProps {
  initialEscrowId?: string;
  defaultTokenContract?: string;
  cachedVault?: VaultLookupCacheEntry;
  onRequestVaultLookup?: (force?: boolean) => Promise<VaultLookupCacheEntry>;
  requireQrApproval?: boolean;
  nodeId?: string;
}

export function EscrowCard({
  initialEscrowId = 'MBZR_ESCROW_CANARY_01',
  defaultTokenContract = process.env.NEXT_PUBLIC_PI_TOKEN_CONTRACT ||
    'CDG6ZM2SHXIHD5HZ2E62B7D76RY5DUHDNQVPSHRVDNN7W4EW47FXLEXQ',
  cachedVault,
  onRequestVaultLookup,
  requireQrApproval = true,
  nodeId,
}: EscrowCardProps) {
  const [escrowId, setEscrowId] = useState(initialEscrowId);
  const [verifying, setVerifying] = useState(false);
  const [verifyStatus, setVerifyStatus] = useState<string | null>(null);
  const [qrChallenge, setQrChallenge] = useState<EscrowChallengeInput | null>(null);

  const vault = useBazaarVault();
  const { escrow, loading, error, txHash, disputeEscrow, refundFunds } = vault;

  const syncVault = useMemo(() => {
    return vault.fetchVault || vault.fetchEscrow;
  }, [vault.fetchVault, vault.fetchEscrow]);

  useEffect(() => {
    if (initialEscrowId) {
      setEscrowId(initialEscrowId);
    }
  }, [initialEscrowId]);

  useEffect(() => {
    const targetId = (initialEscrowId || escrowId || '').trim();
    if (!targetId) return;

    if (cachedVault) {
      return;
    }

    if (onRequestVaultLookup) {
      void onRequestVaultLookup(false);
      return;
    }

    if (typeof syncVault === 'function') {
      void syncVault(targetId);
    }
  }, [initialEscrowId, cachedVault, onRequestVaultLookup]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleManualSync = useCallback(
    async (force = true) => {
      const targetId = escrowId.trim();
      if (!targetId) return;

      if (onRequestVaultLookup) {
        await onRequestVaultLookup(force);
      }
      if (typeof syncVault === 'function') {
        await syncVault(targetId);
      }
    },
    [escrowId, onRequestVaultLookup, syncVault]
  );

  const formatAddress = (addr?: string) =>
    addr ? `${addr.slice(0, 6)}...${addr.slice(-4)}` : 'N/A';

  const formatAmount = (val?: bigint | string | number) => {
    if (val === undefined || val === null) return '0.00';
    const num = Number(val);
    return num >= 10_000 ? (num / 10_000_000).toFixed(2) : num.toFixed(2);
  };

  const expirationEpochSeconds = useMemo(() => {
    if (!escrow?.expires_at) return null;
    const num = Number(escrow.expires_at);
    return num > 1_000_000_000 ? num : null;
  }, [escrow?.expires_at]);

  const isExpired = useMemo(() => {
    if (!expirationEpochSeconds) return false;
    return Date.now() / 1000 > expirationEpochSeconds;
  }, [expirationEpochSeconds]);

  const getStatusBadge = (status?: EscrowStatus) => {
    switch (status) {
      case 'Locked':
        return isExpired
          ? 'bg-amber-950/60 text-amber-300 border border-amber-700/70'
          : 'bg-amber-950/50 text-amber-300 border border-amber-800/70';
      case 'Released':
        return 'bg-emerald-950/60 text-emerald-300 border border-emerald-800/70';
      case 'Refunded':
        return 'bg-cyan-950/60 text-cyan-300 border border-cyan-800/70';
      case 'Disputed':
        return 'bg-rose-950/60 text-rose-300 border border-rose-800/70';
      default:
        return 'bg-slate-900 text-slate-400 border border-slate-700';
    }
  };

  const openEscrowQr = (action: 'RELEASE' | 'REFUND' | 'DISPUTE') => {
    if (!escrow) return;
    const normalizedId = escrowId.trim().replace(/-/g, '_');
    const stroops =
      escrow.amount !== undefined && escrow.amount !== null ? String(escrow.amount) : '0';

    setQrChallenge({
      escrowId: normalizedId,
      action,
      amountStroops: stroops,
      nonce: String(Date.now()),
      counterpartyAddress: action === 'RELEASE' ? escrow.provider : escrow.consumer,
    });
  };

  const handleVerifyAndSettle = async () => {
    if (!escrow) return;
    if (requireQrApproval) {
      openEscrowQr('RELEASE');
      return;
    }

    setVerifying(true);
    setVerifyStatus('Generating E-Network proof verification...');

    try {
      const mockProof = {
        escrowId,
        tokenContract: defaultTokenContract,
        proofHash:
          'a1b2c3d4e5f67890123456789abcdef0123456789abcdef0123456789abcdef0',
        providerSignature: 'SIG_BZR_VERIFIED_NODE_77',
        consumerAddress: escrow.consumer,
        protocolNonce: Date.now(),
      };

      const res = await fetch('/api/mesh/verify-settle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mockProof),
      });

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        const text = await res.text();
        throw new Error(
          `Server returned non-JSON response (${res.status}): ${text.slice(0, 60)}`
        );
      }

      const data = await res.json();
      if (!data.success) {
        throw new Error(data.error || 'Verification settlement failed');
      }

      setVerifyStatus(
        `Settled on-chain: ${data.txHash ? data.txHash.slice(0, 10) : 'SUCCESS'}...`
      );
      await handleManualSync(true);
    } catch (err: any) {
      setVerifyStatus(`Error: ${err.message}`);
    } finally {
      setVerifying(false);
    }
  };

  const handleQrEscrowApproved = useCallback(
    async (result: ApprovedChallengeResult) => {
      if (result.purpose !== 'ESCROW_ACTION') return;
      setQrChallenge(null);
      setVerifyStatus(
        `Approved via phone (${result.escrow?.action || 'ESCROW'})${
          result.escrow?.txHash ? ` · tx: ${result.escrow.txHash.slice(0, 12)}...` : ''
        }`
      );
      await handleManualSync(true);
    },
    [handleManualSync]
  );

  const isOffChainOrMissingVault =
    !escrow && !loading && cachedVault && !cachedVault.found;

  return (
    <div className="w-full min-w-0 rounded-2xl bg-slate-900 border border-slate-800 p-3.5 sm:p-4 font-mono text-xs text-slate-200 space-y-3.5 overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${
              escrow?.status === 'Disputed' ? 'bg-rose-400' : 'bg-emerald-400'
            }`}
          />
          <span className="font-semibold text-slate-100 uppercase tracking-wider text-[11px] truncate">
            BAZAAR-REPUBLIC // ESCROW VAULT
          </span>
        </div>
        <span className="shrink-0 whitespace-nowrap text-[10px] text-slate-400">
          Protocol 28
        </span>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleManualSync(true);
        }}
        className="flex items-center gap-2 w-full min-w-0"
      >
        <div className="relative flex-1 min-w-0">
          <Search
            size={13}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500"
          />
          <input
            type="text"
            value={escrowId}
            onChange={(e) => setEscrowId(e.target.value)}
            placeholder="Escrow ID (e.g. MBZR_ESCROW_CANARY_01)"
            className="w-full min-w-0 min-h-[42px] bg-slate-950 border border-slate-800 rounded-xl pl-8 pr-2.5 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 transition-colors duration-150"
          />
        </div>
        <button
          type="submit"
          disabled={loading || verifying}
          className="shrink-0 whitespace-nowrap min-h-[42px] px-3.5 py-2 bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-slate-950 font-bold text-xs rounded-xl flex items-center justify-center gap-1 transition-colors duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {loading ? (
            <RefreshCw size={13} className="animate-spin motion-reduce:animate-none" />
          ) : (
            <span>SYNC</span>
          )}
        </button>
      </form>

      {error && (
        <div className="p-2.5 rounded-xl bg-rose-950/40 border border-rose-800/70 text-rose-200 text-[11px] break-all leading-snug">
          {error}
        </div>
      )}

      {verifyStatus && (
        <div className="p-2.5 rounded-xl bg-amber-950/30 border border-amber-800/60 text-amber-200 text-[11px] break-all">
          [E-NETWORK]: {verifyStatus}
        </div>
      )}

      {txHash && (
        <div className="p-2.5 rounded-xl bg-emerald-950/30 border border-emerald-800/60 text-emerald-200 text-[11px] break-all">
          [BZR-NODE-TX]: {txHash}
        </div>
      )}

      {escrow ? (
        <div className="space-y-2.5 bg-slate-950 rounded-xl p-3 border border-slate-800">
          <div className="flex justify-between items-center gap-2">
            <span className="shrink-0 text-slate-400 text-[11px]">STATUS</span>
            <span
              className={`shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md text-[10px] font-semibold ${getStatusBadge(
                escrow.status
              )}`}
            >
              {escrow.status} {isExpired && escrow.status === 'Locked' ? '(EXPIRED)' : ''}
            </span>
          </div>

          <div className="flex justify-between items-center gap-2">
            <span className="shrink-0 text-slate-400 text-[11px]">LOCKED AMOUNT</span>
            <span className="text-sm font-bold text-amber-300 tabular-nums truncate">
              {formatAmount(escrow.amount)}{' '}
              <span className="text-[10px] text-slate-400 font-normal">PI</span>
            </span>
          </div>

          <div className="flex justify-between items-center gap-2 text-[11px]">
            <span className="shrink-0 text-slate-400">CONSUMER</span>
            <span className="text-slate-200 min-w-0 truncate" title={escrow.consumer}>
              {formatAddress(escrow.consumer)}
            </span>
          </div>

          <div className="flex justify-between items-center gap-2 text-[11px]">
            <span className="shrink-0 text-slate-400">PROVIDER</span>
            <span className="text-slate-200 min-w-0 truncate" title={escrow.provider}>
              {formatAddress(escrow.provider)}
            </span>
          </div>

          <div className="flex justify-between items-center gap-2 text-[11px]">
            <span className="shrink-0 text-slate-400">TIMELOCK</span>
            <span
              className={`min-w-0 truncate text-right ${
                isExpired ? 'text-amber-300 font-semibold' : 'text-slate-300'
              }`}
            >
              {expirationEpochSeconds
                ? new Date(expirationEpochSeconds * 1000).toLocaleString([], {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })
                : 'Protocol Default (48h)'}
            </span>
          </div>

          {escrow.status === 'Locked' && (
            <div className="space-y-2 pt-2.5 border-t border-slate-800">
              {!isExpired && (
                <button
                  type="button"
                  onClick={() => void handleVerifyAndSettle()}
                  disabled={loading || verifying}
                  className="w-full min-h-[44px] px-3 py-2.5 bg-amber-950/60 hover:bg-amber-900/60 text-amber-200 border border-amber-700/70 rounded-xl font-semibold transition-colors duration-150 disabled:opacity-50 text-[11px] cursor-pointer disabled:cursor-not-allowed flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  {verifying ? (
                    <span>VERIFYING PROOF...</span>
                  ) : requireQrApproval ? (
                    <>
                      <QrCode size={14} className="shrink-0" />
                      <span>QR APPROVE & SETTLE</span>
                    </>
                  ) : (
                    <span>VERIFY & AUTO-SETTLE</span>
                  )}
                </button>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    requireQrApproval ? openEscrowQr('DISPUTE') : void disputeEscrow(escrowId)
                  }
                  disabled={loading || verifying}
                  className="w-full min-h-[42px] px-2 py-2 bg-rose-950/50 hover:bg-rose-900/50 text-rose-200 border border-rose-800/70 rounded-xl font-semibold transition-colors duration-150 disabled:opacity-50 text-[11px] cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                >
                  RAISE DISPUTE
                </button>

                <button
                  type="button"
                  onClick={() =>
                    requireQrApproval ? openEscrowQr('REFUND') : void refundFunds(escrowId)
                  }
                  disabled={loading || verifying || !isExpired}
                  className={`w-full min-h-[42px] px-2 py-2 border rounded-xl font-semibold transition-colors duration-150 text-[11px] whitespace-nowrap shrink-0 ${
                    isExpired
                      ? 'bg-cyan-950/50 hover:bg-cyan-900/50 text-cyan-200 border-cyan-800/70 cursor-pointer'
                      : 'bg-slate-900 text-slate-500 border-slate-800 cursor-not-allowed'
                  }`}
                >
                  CLAWBACK
                </button>
              </div>
            </div>
          )}

          {escrow.status === 'Disputed' && (
            <div className="p-2.5 rounded-xl bg-rose-950/30 border border-rose-800/60 text-center space-y-0.5">
              <span className="text-[11px] text-rose-300 font-semibold uppercase tracking-wider block">
                Escrow In DAO Arbitration
              </span>
              <span className="text-[10px] text-slate-400 font-sans block">
                Settlement & Clawbacks frozen pending 5-Elder VRF adjudication.
              </span>
            </div>
          )}
        </div>
      ) : (
        !loading && (
          <div className="text-center py-4 text-slate-400 text-[11px] font-sans">
            {isOffChainOrMissingVault
              ? 'No live on-chain vault found (cached status).'
              : 'No active escrow record found. Enter an ID to synchronize.'}
          </div>
        )
      )}

      {(loading || verifying) && (
        <div className="text-center text-amber-300 text-[11px]">
          Processing MESH Cryptographic Pipeline...
        </div>
      )}

      <SoloHostQrModal
        open={Boolean(qrChallenge)}
        purpose="ESCROW_ACTION"
        nodeId={nodeId}
        escrow={qrChallenge ?? undefined}
        onClose={() => setQrChallenge(null)}
        onApproved={handleQrEscrowApproved}
      />
    </div>
  );
}
