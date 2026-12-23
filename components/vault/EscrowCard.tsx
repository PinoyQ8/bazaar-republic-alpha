// Location: components/vault/EscrowCard.tsx
'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  useBazaarVault,
  type EscrowDetails,
  type EscrowDisputeDetails,
} from '@/hooks/useBazaarVault';
import { EscrowStatus } from '@/types/bazaar-vault';
import {
  RefreshCw,
  Search,
  QrCode,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Scale,
  PackageCheck,
  MessageSquare,
} from 'lucide-react';
import {
  SoloHostQrModal,
  type EscrowChallengeInput,
  type ApprovedChallengeResult,
} from '@/components/auth/SoloHostQrModal';
import { useAuth } from '@/context/AuthContext';
import { safePiAuthenticate } from '@/app/utils/safePi';
import {
  buildBearerAuthHeaders,
  sanitizeClientBearerToken,
} from '@/lib/auth/client-token';
import {
  normalizeClientSettlementMode,
  resolveSettlementDisclosure,
  type SellerDeliveryInfo,
  type SellerDisputeResponseInfo,
  type SettlementModeValue,
} from '@/lib/escrow/settlementDisplay';

export interface VaultLookupCacheEntry {
  found: boolean;
  status: number;
  data: Record<string, unknown> | null;
  fetchedAt: number;
}

export type EscrowApprovalMode = 'auto' | 'direct' | 'qr';
type PendingDirectAction = 'RELEASE' | 'DISPUTE' | 'REFUND' | null;

export interface LedgerDisputeSummary {
  disputeId?: string;
  disputeStatus?: string;
  votesForConsumer?: number;
  votesForMerchant?: number;
  consumerClaim?: string;
  selectedElders?: string[];
}

export interface EscrowCardProps {
  initialEscrowId?: string;
  defaultTokenContract?: string;
  cachedVault?: VaultLookupCacheEntry;
  onRequestVaultLookup?: (force?: boolean) => Promise<VaultLookupCacheEntry>;
  onEscrowMutated?: () => Promise<void> | void;
  onOpenDisputeReview?: () => void;
  ledgerDispute?: LedgerDisputeSummary;
  piTxid?: string | null;
  paymentId?: string | null;
  sorobanTxHash?: string | null;
  sellerDelivery?: SellerDeliveryInfo | null;
  sellerDisputeResponse?: SellerDisputeResponseInfo | null;
  settlementMode?: SettlementModeValue | null;
  a2uTxid?: string | null;
  approvalMode?: EscrowApprovalMode;
  /** Optional legacy override: true forces QR handoff, false forces direct execution. */
  requireQrApproval?: boolean;
  nodeId?: string;
}

function detectDirectCapableEnvironment(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  const ua = navigator.userAgent || '';
  const hasNativePi = Boolean((window as unknown as { Pi?: unknown }).Pi);
  if (/PiBrowser/i.test(ua) || hasNativePi) {
    return true;
  }
  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const isCoarsePointer =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  return isMobileUa || isCoarsePointer;
}

function extractCachedEscrowDetails(
  cachedVault?: VaultLookupCacheEntry
): EscrowDetails | null {
  if (!cachedVault?.found || !cachedVault.data) return null;
  const rawVault = (cachedVault.data as { vault?: unknown }).vault;
  if (!rawVault || typeof rawVault !== 'object') return null;
  const v = rawVault as Record<string, unknown>;
  if (typeof v.status !== 'string') return null;
  const rawDispute =
    v.dispute && typeof v.dispute === 'object'
      ? (v.dispute as Record<string, unknown>)
      : null;
  const dispute: EscrowDisputeDetails | null = rawDispute
    ? {
        id: typeof rawDispute.id === 'string' ? rawDispute.id : null,
        status: typeof rawDispute.status === 'string' ? rawDispute.status : 'VOTING',
        votesForConsumer: Number(rawDispute.votesForConsumer ?? 0),
        votesForMerchant: Number(rawDispute.votesForMerchant ?? 0),
        reason: typeof rawDispute.reason === 'string' ? rawDispute.reason : null,
        selectedElders: Array.isArray(rawDispute.selectedElders)
          ? (rawDispute.selectedElders as string[])
          : [],
      }
    : null;

  return {
    escrow_id: typeof v.escrow_id === 'string' ? v.escrow_id : undefined,
    consumer: String(v.consumer || ''),
    provider: String(v.provider || ''),
    amount: (v.amount as string | number | bigint) ?? '0',
    status: v.status as EscrowStatus,
    protocol_version: Number(v.protocol_version ?? 30),
    token_contract:
      typeof v.token_contract === 'string' ? v.token_contract : undefined,
    expires_at:
      v.expires_at !== undefined && v.expires_at !== null
        ? (v.expires_at as string | number)
        : null,
    pi_txid: typeof v.pi_txid === 'string' ? v.pi_txid : null,
    payment_id: typeof v.payment_id === 'string' ? v.payment_id : null,
    soroban_tx_hash:
      typeof v.soroban_tx_hash === 'string' ? v.soroban_tx_hash : null,
    service_description:
      typeof v.service_description === 'string' ? v.service_description : null,
    seller_delivery:
      v.seller_delivery && typeof v.seller_delivery === 'object'
        ? (v.seller_delivery as SellerDeliveryInfo)
        : null,
    seller_dispute_response:
      v.seller_dispute_response && typeof v.seller_dispute_response === 'object'
        ? (v.seller_dispute_response as SellerDisputeResponseInfo)
        : null,
    settlement_mode: normalizeClientSettlementMode(v.settlement_mode),
    settlement_ref:
      typeof v.settlement_ref === 'string' ? v.settlement_ref : null,
    a2u_payment_id:
      typeof v.a2u_payment_id === 'string' ? v.a2u_payment_id : null,
    a2u_txid: typeof v.a2u_txid === 'string' ? v.a2u_txid : null,
    dispute,
  };
}

export function EscrowCard({
  initialEscrowId = '',
  cachedVault,
  onRequestVaultLookup,
  onEscrowMutated,
  onOpenDisputeReview,
  ledgerDispute,
  piTxid,
  paymentId,
  sorobanTxHash,
  sellerDelivery,
  sellerDisputeResponse,
  settlementMode,
  a2uTxid,
  approvalMode = 'auto',
  requireQrApproval,
  nodeId,
}: EscrowCardProps) {
  const { pioneer, accessToken, login } = useAuth();
  const [escrowId, setEscrowId] = useState(initialEscrowId);
  const [executing, setExecuting] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [actionTxHash, setActionTxHash] = useState<string | null>(null);
  const [actionSettlementMode, setActionSettlementMode] =
    useState<SettlementModeValue | null>(null);
  const [actionA2uTxid, setActionA2uTxid] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingDirectAction>(null);
  const [disputeReason, setDisputeReason] = useState('');
  const [qrChallenge, setQrChallenge] = useState<EscrowChallengeInput | null>(
    null
  );
  const [isDirectDevice, setIsDirectDevice] = useState(false);
  const [forceQrOverride, setForceQrOverride] = useState(false);

  const vault = useBazaarVault();
  const { escrow: fetchedEscrow, loading, error, txHash: hookTxHash } = vault;

  const syncVault = useMemo(() => {
    return vault.fetchVault || vault.fetchEscrow;
  }, [vault.fetchVault, vault.fetchEscrow]);

  useEffect(() => {
    setIsDirectDevice(detectDirectCapableEnvironment());
  }, []);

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

  const cachedEscrow = useMemo(
    () => extractCachedEscrowDetails(cachedVault),
    [cachedVault]
  );
  const escrow = fetchedEscrow ?? cachedEscrow;
  const displayPiTxid = escrow?.pi_txid || piTxid || null;
  const displayPaymentId = escrow?.payment_id || paymentId || null;
  const displaySorobanTxHash =
    actionTxHash ||
    escrow?.soroban_tx_hash ||
    sorobanTxHash ||
    (hookTxHash && hookTxHash !== displayPiTxid ? hookTxHash : null);
  const displayA2uTxid = actionA2uTxid || escrow?.a2u_txid || a2uTxid || null;
  const activeSellerDelivery = escrow?.seller_delivery ?? sellerDelivery ?? null;
  const activeSellerDisputeResponse =
    escrow?.seller_dispute_response ?? sellerDisputeResponse ?? null;
  const activeSettlementDisclosure =
    escrow && (escrow.status === 'Released' || escrow.status === 'Refunded')
      ? resolveSettlementDisclosure({
          settlementMode:
            actionSettlementMode || escrow.settlement_mode || settlementMode,
          sorobanTxHash: displaySorobanTxHash,
          isRefund: escrow.status === 'Refunded',
        })
      : null;

  const activeDispute = useMemo(() => {
    if (escrow?.dispute) return escrow.dispute;
    if (
      ledgerDispute &&
      (ledgerDispute.disputeId ||
        ledgerDispute.disputeStatus ||
        ledgerDispute.consumerClaim)
    ) {
      return {
        id: ledgerDispute.disputeId ?? null,
        status: ledgerDispute.disputeStatus || 'VOTING',
        votesForConsumer: Number(ledgerDispute.votesForConsumer ?? 0),
        votesForMerchant: Number(ledgerDispute.votesForMerchant ?? 0),
        reason: ledgerDispute.consumerClaim ?? null,
        selectedElders: ledgerDispute.selectedElders ?? [],
      };
    }
    return null;
  }, [escrow?.dispute, ledgerDispute]);

  const userPartyRole = useMemo<'BUYER' | 'SELLER' | null>(() => {
    if (!escrow) return null;
    const identities = [pioneer?.uid, pioneer?.publicKey]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim().toLowerCase());
    if (identities.length === 0) return null;
    const consumerNorm = (escrow.consumer || '').trim().toLowerCase();
    const providerNorm = (escrow.provider || '').trim().toLowerCase();
    if (consumerNorm && identities.includes(consumerNorm)) return 'BUYER';
    if (providerNorm && identities.includes(providerNorm)) return 'SELLER';
    return null;
  }, [escrow, pioneer?.publicKey, pioneer?.uid]);

  const isFrozenAccount = useMemo(() => {
    const st = String(pioneer?.status || '').toUpperCase();
    return st === 'FROZEN' || st === 'SUSPENDED' || st === 'QUARANTINED';
  }, [pioneer?.status]);

  const effectiveMode: 'direct' | 'qr' = useMemo(() => {
    if (forceQrOverride) return 'qr';
    if (requireQrApproval === true || approvalMode === 'qr') return 'qr';
    if (requireQrApproval === false || approvalMode === 'direct') return 'direct';
    const hasSession = Boolean(pioneer?.isAuthenticated && pioneer?.uid);
    const hasNativePi =
      typeof window !== 'undefined' &&
      Boolean((window as unknown as { Pi?: unknown }).Pi);
    return isDirectDevice && (hasNativePi || hasSession) ? 'direct' : 'qr';
  }, [
    approvalMode,
    forceQrOverride,
    isDirectDevice,
    pioneer?.isAuthenticated,
    pioneer?.uid,
    requireQrApproval,
  ]);

  const useQrHandoff = effectiveMode === 'qr';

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
    setActionFeedback(null);
    setPendingAction(null);
    const normalizedId = escrowId.trim().replace(/-/g, '_');
    const stroops =
      escrow.amount !== undefined && escrow.amount !== null
        ? String(escrow.amount)
        : '0';

    setQrChallenge({
      escrowId: normalizedId,
      action,
      amountStroops: stroops,
      nonce: String(Date.now()),
      counterpartyAddress:
        action === 'RELEASE' ? escrow.provider : escrow.consumer,
    });
  };

  const resolveBearerSession = useCallback(async (): Promise<{
    token: string;
    uid: string;
  }> => {
    let uid = (
      pioneer?.uid ||
      (typeof window !== 'undefined'
        ? window.localStorage.getItem('mesh_pioneer_uid') || ''
        : '')
    ).trim();
    let token =
      sanitizeClientBearerToken(accessToken) ||
      sanitizeClientBearerToken(pioneer?.accessToken) ||
      '';

    if (
      !token &&
      typeof window !== 'undefined' &&
      Boolean((window as unknown as { Pi?: unknown }).Pi)
    ) {
      const authRes = await safePiAuthenticate(['username']);
      const liveToken = sanitizeClientBearerToken(authRes?.accessToken);
      if (liveToken) {
        token = liveToken;
        if (!uid && authRes.user?.uid) {
          uid = authRes.user.uid.trim();
        }
        login({
          ...(uid ? { uid } : {}),
          ...(authRes.user?.username
            ? { username: authRes.user.username }
            : {}),
          accessToken: token,
        });
      }
    }

    return { token, uid };
  }, [accessToken, login, pioneer?.accessToken, pioneer?.uid]);

  const executeDirectEscrowAction = async (
    action: Exclude<PendingDirectAction, null>
  ) => {
    if (!escrow || executing) return;
    if (isFrozenAccount) {
      setActionFeedback({
        type: 'err',
        text: 'Account safety lock is active. Lift Vault Stasis on /recovery before executing escrow actions.',
      });
      return;
    }

    const targetId = escrowId.trim().replace(/-/g, '_');
    if (!targetId) return;

    setExecuting(true);
    setActionFeedback(null);

    try {
      const { token, uid } = await resolveBearerSession();
      const headers = buildBearerAuthHeaders(token, {
        'Content-Type': 'application/json',
      });
      if (uid) headers['x-pioneer-uid'] = uid;
      if (!headers.Authorization && process.env.NODE_ENV !== 'production') {
        headers['x-pioneer-local'] = '1';
      }

      const endpoint =
        action === 'RELEASE'
          ? '/api/escrow/release'
          : action === 'REFUND'
          ? '/api/escrow/refund'
          : '/api/escrow/dispute';

      const payload: Record<string, unknown> = {
        escrowId: targetId,
        ...(uid ? { initiatorUid: uid } : {}),
        ...(pioneer?.publicKey ? { consumerAddress: pioneer.publicKey } : {}),
      };

      if (action === 'DISPUTE') {
        payload.reason =
          disputeReason.trim() || 'Escrow dispute opened directly via Pi session';
      } else if (action === 'REFUND') {
        payload.reason = '48h timelock refund requested via Pi session';
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        throw new Error(
          data?.error || data?.message || `Escrow ${action.toLowerCase()} failed (HTTP ${res.status}).`
        );
      }

      const returnedSorobanHash =
        typeof data?.sorobanTxHash === 'string' && data.sorobanTxHash.trim()
          ? data.sorobanTxHash.trim()
          : typeof data?.txHash === 'string' &&
            data.txHash.trim() &&
            data.txHash.trim() !== displayPiTxid
          ? data.txHash.trim()
          : '';
      if (returnedSorobanHash) {
        setActionTxHash(returnedSorobanHash);
      }
      const returnedMode = normalizeClientSettlementMode(data?.settlementMode);
      if (returnedMode) {
        setActionSettlementMode(returnedMode);
      }
      if (typeof data?.a2uTxid === 'string' && data.a2uTxid.trim()) {
        setActionA2uTxid(data.a2uTxid.trim());
      }

      const modeTag =
        returnedMode === 'ON_CHAIN' || returnedMode === 'ON_CHAIN_VERIFIED'
          ? ' (On-Chain Settled)'
          : returnedMode === 'A2U'
          ? ' (Pi A2U Payout)'
          : returnedMode === 'LEDGER_ONLY'
          ? ' (Ledger-Recorded · LEDGER_ONLY)'
          : '';

      const successText =
        action === 'DISPUTE'
          ? `Dispute opened (${Array.isArray(data?.selectedElders) ? data.selectedElders.length : 5}-Elder panel assigned).`
          : action === 'REFUND'
          ? `48h timelock refund executed${modeTag}.`
          : `Buyer delivery confirmed. Locked Pi released to Seller${modeTag}.`;

      setActionFeedback({ type: 'ok', text: successText });
      setPendingAction(null);
      setDisputeReason('');

      await handleManualSync(true);
      if (onEscrowMutated) {
        await onEscrowMutated();
      }
    } catch (err: unknown) {
      setActionFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : `Failed to execute escrow ${action.toLowerCase()}.`,
      });
    } finally {
      setExecuting(false);
    }
  };

  const handleActionTrigger = (action: Exclude<PendingDirectAction, null>) => {
    if (!escrow) return;
    if (useQrHandoff) {
      openEscrowQr(action);
      return;
    }
    setActionFeedback(null);
    setPendingAction((prev) => (prev === action ? null : action));
  };

  const handleQrEscrowApproved = useCallback(
    async (result: ApprovedChallengeResult) => {
      if (result.purpose !== 'ESCROW_ACTION') return;
      setQrChallenge(null);
      if (result.escrow?.txHash) {
        setActionTxHash(result.escrow.txHash);
      }
      setActionFeedback({
        type: 'ok',
        text: `Executed via phone QR (${result.escrow?.action || 'ESCROW'})${
          result.escrow?.txHash
            ? ` · tx: ${result.escrow.txHash.slice(0, 12)}...`
            : ''
        }`,
      });
      await handleManualSync(true);
      if (onEscrowMutated) {
        await onEscrowMutated();
      }
    },
    [handleManualSync, onEscrowMutated]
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
          <span className="font-semibold text-slate-100 uppercase tracking-wider text-xs truncate">
            BAZAAR-REPUBLIC // ESCROW VAULT
          </span>
        </div>
        <span className="shrink-0 whitespace-nowrap text-xs text-slate-400">
          {useQrHandoff ? 'QR Handoff' : 'Direct Pi Session'}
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
            placeholder="Enter Escrow ID..."
            className="w-full min-w-0 min-h-11 bg-slate-950 border border-slate-800 rounded-xl pl-8 pr-2.5 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 transition-colors duration-150"
          />
        </div>
        <button
          type="submit"
          disabled={loading || executing}
          className="shrink-0 whitespace-nowrap min-h-11 px-3.5 py-2 bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-slate-950 font-bold text-xs rounded-xl flex items-center justify-center gap-1 transition-colors duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {loading ? (
            <RefreshCw
              size={13}
              className="animate-spin motion-reduce:animate-none"
            />
          ) : (
            <span>SYNC</span>
          )}
        </button>
      </form>

      {error && (
        <div className="p-2.5 rounded-xl bg-rose-950/40 border border-rose-800/70 text-rose-200 text-xs break-all leading-snug">
          {error}
        </div>
      )}

      {actionFeedback && (
        <div
          className={`p-2.5 rounded-xl border text-xs break-words flex items-start gap-2 ${
            actionFeedback.type === 'ok'
              ? 'bg-emerald-950/35 border-emerald-800/70 text-emerald-200'
              : 'bg-rose-950/40 border-rose-800/70 text-rose-200'
          }`}
        >
          {actionFeedback.type === 'ok' ? (
            <CheckCircle2 size={14} className="shrink-0 text-emerald-400 mt-0.5" />
          ) : (
            <AlertTriangle size={14} className="shrink-0 text-rose-400 mt-0.5" />
          )}
          <span className="min-w-0 leading-snug">{actionFeedback.text}</span>
        </div>
      )}

      {displaySorobanTxHash && (
        <div className="p-2.5 rounded-xl bg-emerald-950/30 border border-emerald-800/60 text-emerald-200 text-xs break-all">
          [SOROBAN-TX]: {displaySorobanTxHash}
        </div>
      )}

      {escrow ? (
        <div className="space-y-2.5 bg-slate-950 rounded-xl p-3 border border-slate-800">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <div className="flex items-center gap-1.5">
              <span className="shrink-0 text-slate-400 text-xs">STATUS</span>
              {userPartyRole && (
                <span
                  className={`shrink-0 whitespace-nowrap px-1.5 py-0.5 rounded text-[11px] font-semibold border ${
                    userPartyRole === 'BUYER'
                      ? 'bg-cyan-950/60 text-cyan-300 border-cyan-800/70'
                      : 'bg-emerald-950/60 text-emerald-300 border-emerald-800/70'
                  }`}
                >
                  YOU · {userPartyRole}
                </span>
              )}
            </div>
            <span
              className={`shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md text-xs font-semibold ${getStatusBadge(
                escrow.status
              )}`}
            >
              {escrow.status}{' '}
              {isExpired && escrow.status === 'Locked' ? '(EXPIRED)' : ''}
            </span>
          </div>

          <div className="flex justify-between items-center gap-2">
            <span className="shrink-0 text-slate-400 text-xs">
              LOCKED AMOUNT
            </span>
            <span className="text-sm font-bold text-amber-300 tabular-nums truncate">
              {formatAmount(escrow.amount)}{' '}
              <span className="text-xs text-slate-400 font-normal">PI</span>
            </span>
          </div>

          <div className="flex justify-between items-center gap-2 text-xs">
            <span className="shrink-0 text-slate-400">BUYER (CONSUMER)</span>
            <span
              className="text-slate-200 min-w-0 truncate"
              title={escrow.consumer}
            >
              {formatAddress(escrow.consumer)}
            </span>
          </div>

          <div className="flex justify-between items-center gap-2 text-xs">
            <span className="shrink-0 text-slate-400">SELLER (MERCHANT)</span>
            <span
              className="text-slate-200 min-w-0 truncate"
              title={escrow.provider}
            >
              {formatAddress(escrow.provider)}
            </span>
          </div>

          {displayPaymentId && (
            <div className="flex justify-between items-center gap-2 text-xs">
              <span className="shrink-0 text-slate-400">PI PAYMENT ID</span>
              <span
                className="text-cyan-300 min-w-0 truncate"
                title={displayPaymentId}
              >
                {formatAddress(displayPaymentId)}
              </span>
            </div>
          )}

          {displayPiTxid && (
            <div className="flex justify-between items-center gap-2 text-xs">
              <span className="shrink-0 text-slate-400">PI TXID</span>
              <span
                className="text-emerald-300 min-w-0 truncate"
                title={displayPiTxid}
              >
                {formatAddress(displayPiTxid)}
              </span>
            </div>
          )}

          <div className="flex justify-between items-center gap-2 text-xs">
            <span className="shrink-0 text-slate-400">TIMELOCK</span>
            <span
              className={`min-w-0 truncate text-right tabular-nums ${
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
              {activeSellerDelivery?.delivered && (
                <div className="rounded-xl border border-cyan-800/70 bg-cyan-950/30 p-2.5 space-y-1 text-left">
                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-cyan-200 font-semibold">
                    <span className="inline-flex items-center gap-1.5">
                      <PackageCheck size={13} className="shrink-0 text-cyan-300" />
                      <span>SELLER MARKED DELIVERED</span>
                    </span>
                    <span className="text-[11px] font-normal text-cyan-300/90 tabular-nums">
                      {new Date(activeSellerDelivery.deliveredAt).toLocaleString([], {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </span>
                  </div>
                  {activeSellerDelivery.note && (
                    <p className="font-sans text-xs text-slate-200 break-words">
                      Note: &ldquo;{activeSellerDelivery.note}&rdquo;
                    </p>
                  )}
                </div>
              )}

              {!isExpired && (
                <button
                  type="button"
                  onClick={() => handleActionTrigger('RELEASE')}
                  disabled={loading || executing || isFrozenAccount}
                  className="w-full min-h-11 px-3 py-2.5 bg-amber-950/60 hover:bg-amber-900/60 text-amber-200 border border-amber-700/70 rounded-xl font-semibold transition-colors duration-150 disabled:opacity-50 text-xs cursor-pointer disabled:cursor-not-allowed flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap"
                >
                  {executing && pendingAction === 'RELEASE' ? (
                    <span>RELEASING FUNDS...</span>
                  ) : useQrHandoff ? (
                    <>
                      <QrCode size={14} className="shrink-0" />
                      <span>QR CONFIRM DELIVERY &amp; RELEASE PI</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck size={14} className="shrink-0" />
                      <span>CONFIRM DELIVERY &amp; RELEASE PI</span>
                    </>
                  )}
                </button>
              )}

              <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleActionTrigger('DISPUTE')}
                  disabled={loading || executing || isFrozenAccount}
                  className="w-full min-w-0 min-h-11 px-2.5 py-2 bg-rose-950/50 hover:bg-rose-900/50 text-rose-200 border border-rose-800/70 rounded-xl font-semibold transition-colors duration-150 disabled:opacity-50 text-xs cursor-pointer disabled:cursor-not-allowed shrink-0 whitespace-nowrap"
                >
                  OPEN DISPUTE
                </button>

                <button
                  type="button"
                  onClick={() => handleActionTrigger('REFUND')}
                  disabled={loading || executing || !isExpired || isFrozenAccount}
                  className={`w-full min-w-0 min-h-11 px-2.5 py-2 border rounded-xl font-semibold transition-colors duration-150 text-xs shrink-0 whitespace-nowrap ${
                    isExpired && !isFrozenAccount
                      ? 'bg-cyan-950/50 hover:bg-cyan-900/50 text-cyan-200 border-cyan-800/70 cursor-pointer'
                      : 'bg-slate-900 text-slate-500 border-slate-800 cursor-not-allowed'
                  }`}
                >
                  48H REFUND
                </button>
              </div>

              {/* Inline Confirmation Drawer for Direct Pi Browser / Mobile Actions */}
              {!useQrHandoff && pendingAction && (
                <div className="rounded-xl border border-slate-700 bg-slate-900 p-3 space-y-2.5 text-left">
                  <div className="text-xs sm:text-sm font-semibold text-slate-100">
                    {pendingAction === 'DISPUTE'
                      ? 'Confirm Open Dispute (5-Elder Review)'
                      : pendingAction === 'REFUND'
                      ? 'Confirm 48h Timelock Refund'
                      : 'Confirm Delivery & Release Funds'}
                  </div>

                  {pendingAction === 'DISPUTE' ? (
                    <input
                      type="text"
                      value={disputeReason}
                      onChange={(e) => setDisputeReason(e.target.value)}
                      placeholder="Briefly describe the issue (optional)..."
                      disabled={executing}
                      className="w-full min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-sans text-slate-100 placeholder:text-slate-500 focus:border-rose-500 focus:outline-none"
                    />
                  ) : (
                    <p className="text-xs font-sans text-slate-300 leading-relaxed">
                      {pendingAction === 'REFUND'
                        ? 'This submits your verified Pi session to refund this expired escrow back to the buyer.'
                        : 'This confirms delivery and releases the locked Pi to the merchant.'}
                    </p>
                  )}

                  <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={executing}
                      onClick={() => {
                        setPendingAction(null);
                        setDisputeReason('');
                      }}
                      className="min-h-11 px-3 py-2 rounded-xl border border-slate-700 bg-slate-950 hover:border-slate-600 text-slate-300 text-xs font-semibold shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      CANCEL
                    </button>
                    <button
                      type="button"
                      disabled={executing}
                      onClick={() => void executeDirectEscrowAction(pendingAction)}
                      className={`min-h-11 px-3 py-2 rounded-xl text-xs font-semibold shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-50 transition-colors ${
                        pendingAction === 'DISPUTE'
                          ? 'bg-rose-500 hover:bg-rose-400 text-slate-950'
                          : pendingAction === 'REFUND'
                          ? 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
                          : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                      }`}
                    >
                      {executing
                        ? 'EXECUTING...'
                        : pendingAction === 'DISPUTE'
                        ? 'CONFIRM DISPUTE'
                        : pendingAction === 'REFUND'
                        ? 'CONFIRM REFUND'
                        : 'CONFIRM RELEASE'}
                    </button>
                  </div>
                </div>
              )}

              {/* Optional mode switcher for cross-device QR handoff */}
              {approvalMode === 'auto' && requireQrApproval === undefined && isDirectDevice && (
                <button
                  type="button"
                  onClick={() => {
                    setPendingAction(null);
                    setForceQrOverride((prev) => !prev);
                  }}
                  className="w-full min-h-11 px-3 py-2 rounded-xl border border-slate-800 bg-slate-900 hover:border-slate-700 text-slate-400 hover:text-slate-200 text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <QrCode size={13} className="shrink-0" />
                  <span>
                    {forceQrOverride
                      ? 'Switch Back to Direct Pi Execution'
                      : 'Use QR Handoff (Another Device)'}
                  </span>
                </button>
              )}
            </div>
          )}

          {escrow.status === 'Disputed' && (
            <div className="p-3 rounded-xl bg-rose-950/30 border border-rose-800/60 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-xs text-rose-300 font-semibold uppercase tracking-wider inline-flex items-center gap-1.5">
                  <Scale size={13} className="shrink-0 text-rose-400" />
                  <span>Disputed · 5-Elder Resolution</span>
                </span>
                <span className="text-xs text-rose-200 bg-rose-950/70 border border-rose-800/70 px-2 py-0.5 rounded font-semibold">
                  {activeDispute?.status || 'VOTING'}
                </span>
              </div>
              {activeDispute && (
                <div className="text-xs text-slate-300 space-y-1">
                  <div className="flex flex-wrap justify-between gap-2 tabular-nums">
                    <span className="text-rose-200">
                      Buyer Refund Votes: {activeDispute.votesForConsumer}/5
                    </span>
                    <span className="text-emerald-200">
                      Seller Release Votes: {activeDispute.votesForMerchant}/5
                    </span>
                  </div>
                  {activeDispute.reason && (
                    <p className="font-sans text-slate-300 break-words">
                      Buyer Claim: &ldquo;{activeDispute.reason}&rdquo;
                    </p>
                  )}
                </div>
              )}
              {activeSellerDisputeResponse && (
                <div className="rounded-lg border border-cyan-800/60 bg-slate-950/90 p-2 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-cyan-300 font-semibold">
                    <span className="inline-flex items-center gap-1">
                      <MessageSquare size={12} className="shrink-0" />
                      <span>SELLER RESPONSE</span>
                    </span>
                    <span className="font-normal text-slate-400 tabular-nums">
                      {new Date(activeSellerDisputeResponse.respondedAt).toLocaleString([], {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </span>
                  </div>
                  <p className="font-sans text-xs text-slate-200 break-words">
                    {activeSellerDisputeResponse.response}
                  </p>
                  {activeSellerDisputeResponse.evidenceRef && (
                    <p className="text-[11px] text-cyan-300 break-all">
                      Evidence: {activeSellerDisputeResponse.evidenceRef}
                    </p>
                  )}
                </div>
              )}
              {!activeDispute && (
                <p className="text-xs text-slate-400 font-sans">
                  Settlement &amp; refunds are frozen pending 5-Elder VRF adjudication.
                </p>
              )}
              {onOpenDisputeReview && (
                <button
                  type="button"
                  onClick={onOpenDisputeReview}
                  className="w-full min-h-11 px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-700/70 text-rose-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Scale size={13} className="shrink-0" />
                  <span>Inspect / Adjudicate Dispute</span>
                </button>
              )}
            </div>
          )}

          {escrow.status === 'Released' && (
            <div className="p-2.5 rounded-xl bg-emerald-950/30 border border-emerald-800/60 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs font-semibold text-emerald-300">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 size={13} className="shrink-0" />
                  <span>RELEASED TO SELLER (MERCHANT)</span>
                </span>
                {activeSettlementDisclosure && (
                  <span
                    className={`shrink-0 whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                      activeSettlementDisclosure.tone === 'emerald'
                        ? 'border-emerald-700/80 bg-emerald-950/70 text-emerald-200'
                        : 'border-amber-700/80 bg-amber-950/70 text-amber-200'
                    }`}
                  >
                    {activeSettlementDisclosure.badge}
                  </span>
                )}
              </div>
              <p className="text-xs font-sans text-slate-300">
                {activeDispute
                  ? `5-Elder arbitration resolved this dispute in favor of the Seller (${activeDispute.votesForMerchant}/5).`
                  : 'Buyer confirmed delivery and released the locked Pi to the Seller.'}
              </p>
              {activeSettlementDisclosure && (
                <p className="text-[11px] font-sans text-slate-400 leading-snug">
                  {activeSettlementDisclosure.detail}
                </p>
              )}
              {displayA2uTxid && (
                <p className="text-[11px] font-mono text-emerald-300 break-all">
                  A2U TXID: {displayA2uTxid}
                </p>
              )}
            </div>
          )}

          {escrow.status === 'Refunded' && (
            <div className="p-2.5 rounded-xl bg-cyan-950/30 border border-cyan-800/60 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs font-semibold text-cyan-300">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 size={13} className="shrink-0" />
                  <span>REFUNDED TO BUYER (CONSUMER)</span>
                </span>
                {activeSettlementDisclosure && (
                  <span
                    className={`shrink-0 whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                      activeSettlementDisclosure.tone === 'emerald'
                        ? 'border-emerald-700/80 bg-emerald-950/70 text-emerald-200'
                        : 'border-amber-700/80 bg-amber-950/70 text-amber-200'
                    }`}
                  >
                    {activeSettlementDisclosure.badge}
                  </span>
                )}
              </div>
              <p className="text-xs font-sans text-slate-300">
                {activeDispute
                  ? `5-Elder arbitration resolved this dispute in favor of the Buyer (${activeDispute.votesForConsumer}/5).`
                  : 'Escrow was refunded back to the Buyer under the 48h timelock.'}
              </p>
              {activeSettlementDisclosure && (
                <p className="text-[11px] font-sans text-slate-400 leading-snug">
                  {activeSettlementDisclosure.detail}
                </p>
              )}
              {displayA2uTxid && (
                <p className="text-[11px] font-mono text-cyan-300 break-all">
                  A2U Refund TXID: {displayA2uTxid}
                </p>
              )}
            </div>
          )}
        </div>
      ) : (
        !loading && (
          <div className="text-center py-4 text-slate-400 text-xs font-sans">
            {isOffChainOrMissingVault
              ? 'No live on-chain vault found (cached status).'
              : 'No active escrow record found. Enter an ID to synchronize.'}
          </div>
        )
      )}

      {(loading || executing) && (
        <div className="text-center text-amber-300 text-xs">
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
