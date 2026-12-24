'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import {
  ShieldCheck,
  Lock,
  ArrowLeft,
  RefreshCw,
  Scale,
  Plus,
  Award,
  AlertCircle,
  Search,
} from 'lucide-react';
import ElderDisputeModal from '@/components/ElderDisputeModal';
import PioneerAuthGate from '@/app/components/PioneerAuthGate';
import { EscrowCard } from '@/components/vault/EscrowCard';
import LivePiCheckout from '@/components/vault/LivePiCheckout';
import { isMainnetHost, isTestnetHost } from '@/lib/pi/piClientEnv';
import { useAuth } from '@/context/AuthContext';
import {
  canAccessSubSection,
  canPerformGovernanceAction,
  GOVERNANCE_TIER_META,
  normalizeTierLevel,
} from '@/app/lib/governance/tierRbac';
import {
  getWebAuthnEnvironmentStatus,
  type WebAuthnEnvironmentStatus,
} from '@/app/utils/webauthSupport';
import type {
  SellerDeliveryInfo,
  SellerDisputeResponseInfo,
  SettlementModeValue,
} from '@/lib/escrow/settlementDisplay';

export interface EscrowVaultItem {
  id: string;
  escrowId?: string;
  txid?: string | null;
  paymentId?: string | null;
  sorobanTxHash?: string | null;
  provider: string;
  consumer: string;
  amount: number;
  amountPi?: number;
  token: 'PI';
  status: 'LOCKED' | 'PENDING_RELEASE' | 'RELEASED' | 'DISPUTED' | 'REFUNDED';
  timelockRemainingSeconds?: number;
  serviceDescription: string;
  createdAt: string;
  disputeId?: string;
  disputeStatus?: string;
  selectedElders?: string[];
  votesForConsumer?: number;
  votesForMerchant?: number;
  bondAmount?: number;
  consumerClaim?: string;
  zkProofHash?: string;
  sellerDelivery?: SellerDeliveryInfo | null;
  sellerDisputeResponse?: SellerDisputeResponseInfo | null;
  settlementMode?: SettlementModeValue | null;
  a2uPaymentId?: string | null;
  a2uTxid?: string | null;
}

export interface VaultLookupCacheEntry {
  found: boolean;
  status: number;
  data: Record<string, unknown> | null;
  fetchedAt: number;
}

type StatusFilter = 'ALL' | 'LOCKED' | 'DISPUTED' | 'RELEASED' | 'REFUNDED';

export default function MeshEscrowPage() {
  const { pioneer, hasActiveRole, isFounder } = useAuth();
  const [activeTab, setActiveTab] = useState<'vaults' | 'create'>('vaults');

  // Filter State
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('LOCKED');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Modal & Selection State
  const [isDisputeModalOpen, setIsDisputeModalOpen] = useState<boolean>(false);
  const [selectedDisputeVault, setSelectedDisputeVault] =
    useState<EscrowVaultItem | null>(null);

  // Live Ledger State
  const [vaults, setVaults] = useState<EscrowVaultItem[]>([]);

  // Sync selectedDisputeVault with refreshed vaults
  useEffect(() => {
    if (!selectedDisputeVault) return;
    const targetKey = (selectedDisputeVault.escrowId || selectedDisputeVault.id || '').trim();
    const updated = vaults.find((v) => (v.escrowId || v.id || '').trim() === targetKey);
    if (updated) {
      setSelectedDisputeVault(updated);
    }
  }, [vaults, selectedDisputeVault]);

  const [loading, setLoading] = useState<boolean>(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Per-escrowId /api/vault cache + in-flight deduplication
  const [vaultCache, setVaultCache] = useState<Map<string, VaultLookupCacheEntry>>(() => new Map());
  const vaultCacheRef = useRef<Map<string, VaultLookupCacheEntry>>(vaultCache);
  vaultCacheRef.current = vaultCache;

  const inFlightVaultRequestsRef = useRef<
    Map<string, Promise<VaultLookupCacheEntry>>
  >(new Map());

  // Form State
  const [providerAddress, setProviderAddress] = useState('');
  const [amount, setAmount] = useState('1.0');
  const [timelockHours, setTimelockHours] = useState('48');
  const [description, setDescription] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isMainnetRealm, setIsMainnetRealm] = useState(false);
  const [webAuthnEnv, setWebAuthnEnv] = useState<WebAuthnEnvironmentStatus | null>(null);

  useEffect(() => {
    setWebAuthnEnv(getWebAuthnEnvironmentStatus());
    if (typeof window !== 'undefined') {
      const host = window.location.hostname;
      const mainnet =
        isMainnetHost(host) ||
        (!isTestnetHost(host) && process.env.NEXT_PUBLIC_PI_SANDBOX === 'false');
      setIsMainnetRealm(mainnet);
      if (mainnet) {
        setAmount((prev) => (prev === '1.0' ? '0.1' : prev));
      }
    }
  }, []);

  // RBAC Evaluation
  const effectiveTier = normalizeTierLevel(pioneer?.tier ?? 1);
  const tierMeta = GOVERNANCE_TIER_META[effectiveTier];
  const isFrozen = pioneer?.status === 'FROZEN';
  const hasPassport = Boolean(pioneer?.isAuthenticated);

  const rbacSubject = useMemo(
    () => ({
      tier: effectiveTier,
      hasRole: hasActiveRole,
      hasPassport,
      isFrozen,
      isFounder,
      role: pioneer?.role,
    }),
    [effectiveTier, hasActiveRole, hasPassport, isFrozen, isFounder, pioneer?.role]
  );

  const viewAccess = useMemo(
    () => canAccessSubSection('ESCROW_VIEW', rbacSubject),
    [rbacSubject]
  );

  const executeAccess = useMemo(
    () => canAccessSubSection('ESCROW_EXECUTE', rbacSubject),
    [rbacSubject]
  );

  const elderAdjudicatePerm = useMemo(
    () =>
      canPerformGovernanceAction(effectiveTier, 'ADJUDICATE_ELDER_DISPUTE', {
        isFrozen,
        hasPassport,
        hasRole: hasActiveRole,
        isFounder,
      }),
    [effectiveTier, isFrozen, hasPassport, hasActiveRole, isFounder]
  );

  const canOpenFounderOversight = Boolean(isFounder && hasPassport && !isFrozen);

  const fetchVaultLookup = useCallback(
    async (
      rawEscrowId: string,
      options?: { force?: boolean }
    ): Promise<VaultLookupCacheEntry> => {
      const escrowId = rawEscrowId.trim();
      if (!escrowId) {
        return { found: false, status: 400, data: null, fetchedAt: Date.now() };
      }

      if (!options?.force) {
        const cached = vaultCacheRef.current.get(escrowId);
        if (cached) {
          return cached;
        }

        const existingRequest = inFlightVaultRequestsRef.current.get(escrowId);
        if (existingRequest) {
          return existingRequest;
        }
      }

      const promise = (async (): Promise<VaultLookupCacheEntry> => {
        try {
          const res = await fetch(
            `/api/vault?escrowId=${encodeURIComponent(escrowId)}`,
            { cache: 'no-store' }
          );

          let data: Record<string, unknown> | null = null;
          if (res.ok) {
            data = await res.json();
          }

          const entry: VaultLookupCacheEntry = {
            found: res.ok,
            status: res.status,
            data,
            fetchedAt: Date.now(),
          };

          setVaultCache((prev) => {
            const next = new Map(prev);
            next.set(escrowId, entry);
            return next;
          });

          return entry;
        } catch {
          return { found: false, status: 500, data: null, fetchedAt: Date.now() };
        } finally {
          inFlightVaultRequestsRef.current.delete(escrowId);
        }
      })();

      inFlightVaultRequestsRef.current.set(escrowId, promise);
      return promise;
    },
    []
  );

  const invalidateVaultCache = useCallback((escrowId?: string) => {
    if (escrowId) {
      setVaultCache((prev) => {
        const next = new Map(prev);
        next.delete(escrowId.trim());
        return next;
      });
      return;
    }
    setVaultCache(new Map());
  }, []);

  // 1. Fetch Active Escrow Vaults from Backend
  const fetchEscrows = useCallback(
    async (options?: { clearVaultCache?: boolean }) => {
      if (options?.clearVaultCache) {
        invalidateVaultCache();
      }
      setLoading(true);
      setFetchError(null);
      try {
        const res = await fetch('/api/escrow/list', { cache: 'no-store' });
        if (!res.ok) throw new Error('Failed to synchronize escrow ledger.');
        const data = await res.json();

        if (data.escrows && Array.isArray(data.escrows) && data.escrows.length > 0) {
          setVaults(data.escrows);
        } else {
          setVaults([]);
        }
      } catch (err: any) {
        setFetchError(err?.message || 'Ledger synchronization failure.');
      } finally {
        setLoading(false);
      }
    },
    [pioneer?.uid, invalidateVaultCache]
  );

  useEffect(() => {
    fetchEscrows();
  }, [fetchEscrows]);

  // 2. Submit Live Lock to Soroban / Prisma Pipeline (Gated by ESCROW_EXECUTE)
  const handleCreateVault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!executeAccess.allowed) {
      setFormError(
        executeAccess.reason ||
          `Escrow lock creation requires ${executeAccess.requiredTierLabel}.`
      );
      return;
    }

    const numericAmount = parseFloat(amount);
    if (!providerAddress.trim() || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      setFormError('Please provide a valid provider handle/address and PI amount.');
      return;
    }

    setIsCreating(true);
    setFormError(null);

    try {
      const res = await fetch('/api/escrow/lock', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          consumerUid: pioneer?.uid || 'pioneer_session',
          providerAddress: providerAddress.trim(),
          piAmount: numericAmount,
          timelockHours: parseInt(timelockHours, 10),
          description: description.trim() || 'E-Network Service Contract',
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        const rawErr = String(data.error || 'Failed to lock escrow vault.');
        if (rawErr.includes('CONFIGURATION_ERROR')) {
          throw new Error(
            'Soroban Testnet relayer key (STELLAR_DEPLOYER_SECRET) is not configured in this environment. Use Marketplace Pi Checkout (/dashboard/marketplace) to create a live Pi escrow instead.'
          );
        }
        throw new Error(rawErr);
      }

      setProviderAddress('');
      setDescription('');
      setActiveTab('vaults');
      await fetchEscrows({ clearVaultCache: true });
    } catch (err: any) {
      setFormError(err?.message || 'Vault creation aborted.');
    } finally {
      setIsCreating(false);
    }
  };

  const filteredVaults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return vaults.filter((vault) => {
      const normalizedStatus = String(vault.status || '').toUpperCase();
      if (statusFilter !== 'ALL' && normalizedStatus !== statusFilter) {
        return false;
      }
      if (q) {
        const matchText = [
          vault.id,
          vault.escrowId,
          vault.consumer,
          vault.provider,
          vault.serviceDescription,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!matchText.includes(q)) return false;
      }
      return true;
    });
  }, [vaults, statusFilter, searchQuery]);

  // Warm /api/vault cache only for visible escrowIds not yet cached
  useEffect(() => {
    if (activeTab !== 'vaults') return;

    const missingIds = Array.from(
      new Set(
        filteredVaults
          .map((v) => (v.escrowId || v.id || '').trim())
          .filter((id) => Boolean(id) && !vaultCacheRef.current.has(id))
      )
    );

    if (missingIds.length === 0) return;

    let cancelled = false;
    const concurrency = 4;
    let cursor = 0;

    async function runWorker() {
      while (!cancelled && cursor < missingIds.length) {
        const nextId = missingIds[cursor++];
        await fetchVaultLookup(nextId);
      }
    }

    Promise.all(
      Array.from({ length: Math.min(concurrency, missingIds.length) }, runWorker)
    );

    return () => {
      cancelled = true;
    };
  }, [activeTab, filteredVaults, fetchVaultLookup]);

  const handleOpenDisputeReview = (vault: EscrowVaultItem) => {
    setSelectedDisputeVault(vault);
    setIsDisputeModalOpen(true);
  };

  const handleLaunchAdjudicationPortal = () => {
    if (!elderAdjudicatePerm.allowed && !canOpenFounderOversight) return;
    const target =
      filteredVaults.find((v) => v.status === 'DISPUTED') ||
      vaults.find((v) => v.status === 'DISPUTED') ||
      filteredVaults[0] ||
      vaults[0];
    if (target) {
      handleOpenDisputeReview(target);
    }
  };

  return (
    <PioneerAuthGate>
      <div className="w-full min-w-0 max-w-2xl mx-auto px-3 sm:px-4 py-3 space-y-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))] text-slate-100 overflow-x-hidden">
        {/* Top Bar */}
        <header className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <Link
            href="/mesh"
            className="shrink-0 whitespace-nowrap min-h-11 px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-xl text-slate-300 hover:text-slate-100 hover:border-slate-700 transition-colors duration-150 inline-flex items-center gap-1.5 text-xs font-mono"
          >
            <ArrowLeft size={15} className="shrink-0" />
            <span>Hub</span>
          </Link>

          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={`shrink-0 whitespace-nowrap text-xs font-mono border px-2 py-0.5 rounded-md font-semibold uppercase ${tierMeta.badgeClass}`}
            >
              {tierMeta.shortLabel}
            </span>
            <span className="shrink-0 whitespace-nowrap text-xs font-mono bg-cyan-950/60 text-cyan-300 border border-cyan-800/70 px-2 py-0.5 rounded-md font-semibold uppercase tracking-wider inline-flex items-center gap-1">
              <ShieldCheck size={12} className="shrink-0" />
              <span>Noir ZK</span>
            </span>
          </div>
        </header>

        {/* Pi Compliance Banner */}
        <div className="bg-slate-900 border border-emerald-800/60 px-3.5 py-2.5 rounded-2xl flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-emerald-300">
          <span className="flex items-center gap-1.5 min-w-0 font-semibold">
            <ShieldCheck size={14} className="shrink-0 text-emerald-400" />
            <span className="truncate">Pi Browser · Buyer Escrow &amp; Delivery</span>
          </span>
          <span className="shrink-0 whitespace-nowrap bg-emerald-950/70 text-emerald-200 px-2 py-0.5 rounded-md text-xs font-semibold uppercase border border-emerald-800/70">
            Native Pi (PI) Only
          </span>
        </div>

        {/* Buyer vs. Seller Role Split */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          <div className="rounded-2xl border border-cyan-800/60 bg-cyan-950/20 p-3 space-y-1">
            <div className="font-mono font-semibold text-cyan-300 uppercase tracking-wider">
              Buyer (Pi Browser)
            </div>
            <p className="text-slate-300 leading-relaxed">
              Pay native Pi into a 48h LOCKED escrow, confirm delivery to RELEASE funds, or open a 5-Elder DISPUTE.
            </p>
          </div>
          <div className="rounded-2xl border border-emerald-800/60 bg-emerald-950/20 p-3 space-y-1.5">
            <div className="font-mono font-semibold text-emerald-300 uppercase tracking-wider">
              Seller / Merchant (SoloHost Node)
            </div>
            <p className="text-slate-300 leading-relaxed">
              Fulfill incoming LOCKED orders and track settlement from your SoloHost node console.
            </p>
            <div className="flex flex-wrap gap-2 pt-0.5 font-mono">
              <Link
                href="/mesh/node"
                className="text-emerald-300 hover:text-emerald-200 underline"
              >
                SoloHost Node Queue
              </Link>
              <Link
                href="/pos/orders"
                className="text-slate-300 hover:text-slate-100 underline"
              >
                POS Orders
              </Link>
            </div>
          </div>
        </div>

        {/* Passkey / Secure Context Readiness Banner (when on plain HTTP LAN or iframe) */}
        {webAuthnEnv && !webAuthnEnv.supported && (
          <div
            role="status"
            className="bg-amber-950/30 border border-amber-800/70 p-3 rounded-2xl text-xs text-amber-200 space-y-1 font-mono"
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5 font-semibold text-amber-300">
              <span className="flex items-center gap-1.5 min-w-0">
                <AlertCircle size={14} className="shrink-0 text-amber-400" />
                <span className="truncate">
                  Passkey Enclave Notice ({webAuthnEnv.code})
                </span>
              </span>
              <Link
                href="/mesh/harness"
                className="shrink-0 whitespace-nowrap min-h-10 inline-flex items-center underline text-xs text-cyan-300 hover:text-cyan-200"
              >
                Check Harness
              </Link>
            </div>
            <p className="text-xs font-sans text-slate-300 leading-relaxed break-words">
              {webAuthnEnv.reason ||
                'Biometric passkeys require an HTTPS tunnel or localhost. Vault inspection and QR approval handoff remain active without passphrases.'}
            </p>
          </div>
        )}

        {/* Execution / View Clearance Notice */}
        {!executeAccess.allowed && (
          <div className="bg-amber-950/30 border border-amber-800/70 p-3.5 rounded-2xl text-xs text-amber-200 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono font-semibold text-amber-300">
              <span className="flex items-center gap-1.5 min-w-0 text-xs">
                <Lock size={14} className="shrink-0 text-amber-400" />
                <span className="truncate">
                  Escrow Ledger: {viewAccess.allowed ? 'View-Only Mode' : 'Restricted'}
                </span>
              </span>
              <span className="shrink-0 whitespace-nowrap bg-amber-950/80 border border-amber-800/70 px-2 py-0.5 rounded-md text-xs">
                {executeAccess.requiredTierLabel}
              </span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {executeAccess.reason ||
                'Vault inspection is open; creating or executing escrow locks requires an active role/passport and Tier 2+.'}
            </p>
          </div>
        )}

        {/* Native Pi SDK Gateway Component */}
        <LivePiCheckout
          memo="Bazaar Republic Buyer Escrow Checkout"
          onSuccess={() => fetchEscrows({ clearVaultCache: true })}
        />

        {/* Hero & Tabs */}
        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h1 className="text-base font-semibold text-slate-50 flex items-center gap-2 tracking-tight">
                <ShieldCheck size={17} className="shrink-0 text-cyan-400" />
                <span className="truncate">E-Network Merchant Escrow</span>
              </h1>
              <p className="text-xs text-slate-400 font-mono mt-0.5">
                48-Hour Timelock · Passkey Vaults · 5-Elder Council
              </p>
            </div>
            <button
              type="button"
              onClick={() => fetchEscrows({ clearVaultCache: true })}
              disabled={loading}
              aria-label="Refresh ledger and vault lookups"
              title="Refresh ledger and vault lookups"
              className="shrink-0 min-h-11 min-w-11 inline-flex items-center justify-center text-slate-400 hover:text-slate-100 hover:border-slate-700 bg-slate-950 border border-slate-800 rounded-xl transition-colors duration-150 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                size={14}
                className={loading ? 'animate-spin motion-reduce:animate-none text-cyan-400' : ''}
              />
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Escrow views"
            className="grid grid-cols-2 gap-1.5 p-1 bg-slate-950 rounded-xl border border-slate-800 font-mono text-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'vaults'}
              onClick={() => setActiveTab('vaults')}
              className={`min-h-11 min-w-0 px-2 rounded-lg transition-colors duration-150 font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                activeTab === 'vaults'
                  ? 'bg-cyan-950/70 border border-cyan-800/80 text-cyan-200'
                  : 'border border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              <Lock size={13} className="shrink-0" />
              <span className="truncate tabular-nums">
                Vaults ({filteredVaults.length}/{vaults.length})
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'create'}
              onClick={() => {
                setFormError(null);
                setActiveTab('create');
              }}
              title={
                executeAccess.allowed
                  ? 'Lock a new escrow vault'
                  : executeAccess.reason
              }
              className={`min-h-11 min-w-0 px-2 rounded-lg transition-colors duration-150 font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                activeTab === 'create'
                  ? 'bg-cyan-950/70 border border-cyan-800/80 text-cyan-200'
                  : executeAccess.allowed
                    ? 'border border-transparent text-slate-400 hover:text-slate-100'
                    : 'border border-transparent text-slate-500 hover:text-amber-300'
              }`}
            >
              {executeAccess.allowed ? (
                <Plus size={14} className="shrink-0" />
              ) : (
                <Lock size={13} className="shrink-0 text-amber-400" />
              )}
              <span className="truncate">Lock New Vault</span>
            </button>
          </div>
        </section>

        {/* Tab 1: Modular Escrow Cards */}
        {activeTab === 'vaults' && (
          <div className="space-y-3">
            {/* Vault Filter Bar */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2.5">
              <div className="flex flex-wrap gap-1.5">
                {(['LOCKED', 'ALL', 'DISPUTED', 'RELEASED', 'REFUNDED'] as const).map(
                  (st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      aria-pressed={statusFilter === st}
                      className={`shrink-0 whitespace-nowrap min-h-11 px-3 py-1.5 rounded-lg border font-mono text-xs transition-colors duration-150 cursor-pointer ${
                        statusFilter === st
                          ? 'bg-cyan-950/70 border-cyan-700/80 text-cyan-200 font-semibold'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                      }`}
                    >
                      {st}
                    </button>
                  )
                )}
              </div>

              <div className="relative min-w-0">
                <Search
                  size={14}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter by escrow ID or address..."
                  className="w-full min-w-0 min-h-11 bg-slate-950 border border-slate-800 rounded-xl pl-8.5 pr-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 transition-colors duration-150"
                />
              </div>
            </div>

            {fetchError && (
              <div className="p-3 bg-rose-950/40 border border-rose-800/70 rounded-2xl text-xs text-rose-200 flex items-center gap-2">
                <AlertCircle size={15} className="shrink-0 text-rose-400" />
                <span className="min-w-0 break-words">{fetchError}</span>
              </div>
            )}

            {filteredVaults.length === 0 ? (
              <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl text-xs text-slate-400 text-center space-y-2.5">
                <p>
                  {vaults.length === 0
                    ? 'No escrow vaults found in the live ledger yet. Create a new escrow lock or place an order in the Marketplace.'
                    : (
                      <>
                        No vaults match <strong className="text-slate-200 font-mono">{statusFilter}</strong>
                        {searchQuery.trim() ? ` for "${searchQuery.trim()}"` : ''}.
                      </>
                    )}
                </p>
                {statusFilter !== 'ALL' && vaults.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setStatusFilter('ALL')}
                    className="shrink-0 whitespace-nowrap min-h-11 px-4 py-2 rounded-lg bg-slate-950 border border-slate-800 font-mono text-xs tabular-nums text-cyan-300 hover:border-cyan-700 transition-colors duration-150 cursor-pointer"
                  >
                    Show All ({vaults.length})
                  </button>
                )}
              </div>
            ) : (
              filteredVaults.map((vault) => {
                const escrowKey = (vault.escrowId || vault.id).trim();
                const hasDisputeData = Boolean(
                  vault.disputeId ||
                    vault.disputeStatus ||
                    vault.status === 'DISPUTED'
                );
                return (
                  <EscrowCard
                    key={escrowKey}
                    initialEscrowId={escrowKey}
                    cachedVault={vaultCache.get(escrowKey)}
                    piTxid={vault.txid}
                    paymentId={vault.paymentId}
                    sorobanTxHash={vault.sorobanTxHash}
                    sellerDelivery={vault.sellerDelivery}
                    sellerDisputeResponse={vault.sellerDisputeResponse}
                    settlementMode={vault.settlementMode}
                    a2uTxid={vault.a2uTxid}
                    ledgerDispute={
                      hasDisputeData
                        ? {
                            disputeId: vault.disputeId,
                            disputeStatus: vault.disputeStatus,
                            votesForConsumer: vault.votesForConsumer,
                            votesForMerchant: vault.votesForMerchant,
                            consumerClaim: vault.consumerClaim,
                            selectedElders: vault.selectedElders,
                          }
                        : undefined
                    }
                    onOpenDisputeReview={
                      hasDisputeData
                        ? () => handleOpenDisputeReview(vault)
                        : undefined
                    }
                    approvalMode="auto"
                    onRequestVaultLookup={(force) =>
                      fetchVaultLookup(escrowKey, { force })
                    }
                    onEscrowMutated={() => fetchEscrows({ clearVaultCache: true })}
                  />
                );
              })
            )}
          </div>
        )}

        {/* Tab 2: Lock New Escrow Form (Safeguarded on Mainnet -> Native Pi Marketplace Checkout) */}
        {activeTab === 'create' && isMainnetRealm && (
          <section className="bg-slate-900 border border-emerald-800/70 rounded-2xl p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-mono font-semibold text-emerald-300 uppercase tracking-wider flex items-center gap-1.5">
                <ShieldCheck size={14} className="shrink-0 text-emerald-400" />
                <span>Mainnet Native Pi Escrow Checkout</span>
              </h2>
              <span className="shrink-0 whitespace-nowrap text-xs font-mono text-emerald-200 bg-emerald-950/60 border border-emerald-800/70 px-2 py-0.5 rounded-md">
                0.1 Pi Live
              </span>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              On Pi Mainnet, escrow locks are created through verified{' '}
              <strong className="text-emerald-300">Native Pi SDK Buyer Checkout</strong>{' '}
              in the Marketplace (48-hour escrow protection backed by a live Pi Mainnet TXID — no Soroban relayer secret required).
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <Link
                href="/dashboard/marketplace"
                className="min-h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-mono text-xs font-bold px-3.5 py-2.5 flex items-center justify-center gap-1.5 transition-colors"
              >
                <Plus size={14} className="shrink-0" />
                <span>Open Marketplace (0.1 Pi)</span>
              </Link>
              <Link
                href="/mesh/node"
                className="min-h-11 rounded-xl border border-cyan-700/70 bg-cyan-950/30 hover:bg-cyan-900/40 text-cyan-200 font-mono text-xs font-semibold px-3.5 py-2.5 flex items-center justify-center gap-1.5 transition-colors"
              >
                <Lock size={14} className="shrink-0" />
                <span>SoloHost Seller Orders</span>
              </Link>
            </div>
          </section>
        )}

        {activeTab === 'create' && !isMainnetRealm && (
          <form
            onSubmit={handleCreateVault}
            className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3.5"
          >
            <div className="flex flex-wrap justify-between items-center gap-2">
              <h2 className="text-xs font-mono font-semibold text-slate-200 uppercase tracking-wider">
                Create Merchant Escrow Lock
              </h2>
              <span className="shrink-0 whitespace-nowrap text-xs font-mono text-cyan-300 bg-cyan-950/60 border border-cyan-800/70 px-2 py-0.5 rounded-md">
                {executeAccess.allowed ? 'T2+ Cleared' : executeAccess.requiredTierLabel}
              </span>
            </div>

            {!executeAccess.allowed && (
              <div className="p-2.5 bg-amber-950/30 border border-amber-800/70 rounded-xl text-xs text-amber-200 flex items-start gap-2">
                <Lock size={14} className="shrink-0 text-amber-400 mt-0.5" />
                <span className="min-w-0 leading-snug">
                  {executeAccess.reason ||
                    `Locking new escrow vaults requires ${executeAccess.requiredTierLabel}.`}
                </span>
              </div>
            )}

            {formError && (
              <div className="p-2.5 bg-rose-950/40 border border-rose-800/70 rounded-xl text-xs text-rose-200 flex items-start gap-2">
                <AlertCircle size={14} className="shrink-0 text-rose-400 mt-0.5" />
                <span className="min-w-0 break-words">{formError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="escrow-provider-address"
                className="text-xs font-mono text-slate-400 block"
              >
                Service Provider Wallet / UID
              </label>
              <input
                id="escrow-provider-address"
                type="text"
                required
                disabled={!executeAccess.allowed || isCreating}
                placeholder="GAU5... or @Merchant_Pioneer"
                value={providerAddress}
                onChange={(e) => setProviderAddress(e.target.value)}
                className="w-full min-w-0 min-h-11 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 disabled:opacity-50 transition-colors duration-150"
              />
            </div>

            <div className="grid grid-cols-1 min-[360px]:grid-cols-3 gap-2">
              <div className="min-[360px]:col-span-2 min-w-0 space-y-1.5">
                <label
                  htmlFor="escrow-amount-pi"
                  className="text-xs font-mono text-slate-400 block"
                >
                  Escrow Amount (PI)
                </label>
                <input
                  id="escrow-amount-pi"
                  type="number"
                  step="0.0000001"
                  required
                  disabled={!executeAccess.allowed || isCreating}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full min-w-0 min-h-11 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs font-mono tabular-nums text-slate-100 focus:outline-none focus:border-cyan-500 disabled:opacity-50 transition-colors duration-150"
                />
              </div>
              <div className="min-w-0 space-y-1.5">
                <span className="text-xs font-mono text-slate-400 block truncate">
                  Settlement
                </span>
                <div className="w-full min-h-11 bg-emerald-950/50 border border-emerald-800/70 rounded-xl px-2 py-2.5 text-xs font-mono text-emerald-300 font-semibold flex items-center justify-center gap-1 whitespace-nowrap">
                  <ShieldCheck size={13} className="shrink-0 text-emerald-400" />
                  <span>PI Only</span>
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-mono text-slate-400 block">
                Auto-Release Timelock
              </span>
              <div className="grid grid-cols-1 min-[360px]:grid-cols-3 gap-1.5 font-mono text-xs tabular-nums">
                {['24', '48', '72'].map((hrs) => (
                  <button
                    type="button"
                    key={hrs}
                    disabled={!executeAccess.allowed || isCreating}
                    onClick={() => setTimelockHours(hrs)}
                    aria-pressed={timelockHours === hrs}
                    className={`min-h-11 rounded-xl border transition-colors duration-150 text-center shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                      timelockHours === hrs
                        ? 'bg-cyan-950/70 border-cyan-700/80 text-cyan-200 font-semibold'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    {hrs} Hours
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="escrow-service-scope"
                className="text-xs font-mono text-slate-400 block"
              >
                Service Scope Reference
              </label>
              <textarea
                id="escrow-service-scope"
                rows={2}
                disabled={!executeAccess.allowed || isCreating}
                placeholder="Describe service deliverables or order scope..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full min-w-0 bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 disabled:opacity-50 transition-colors duration-150"
              />
            </div>

            <button
              type="submit"
              disabled={!executeAccess.allowed || isCreating}
              title={executeAccess.allowed ? undefined : executeAccess.reason}
              className="w-full min-h-12 px-4 py-3 bg-cyan-500 hover:bg-cyan-400 font-semibold rounded-xl text-slate-950 text-xs sm:text-sm font-mono uppercase tracking-wider flex items-center justify-center gap-2 transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0 whitespace-nowrap"
            >
              {isCreating ? (
                <>
                  <RefreshCw size={14} className="shrink-0 animate-spin motion-reduce:animate-none" />
                  <span>Locking Vault Contract...</span>
                </>
              ) : !executeAccess.allowed ? (
                <>
                  <Lock size={14} className="shrink-0" />
                  <span>Requires {executeAccess.requiredTierLabel}</span>
                </>
              ) : (
                <>
                  <Lock size={14} className="shrink-0" />
                  <span>Deposit & Lock Escrow (PI)</span>
                </>
              )}
            </button>
          </form>
        )}

        {/* Adjudicator Appeal Portal */}
        <section className="bg-slate-900 border border-slate-800 p-3.5 sm:p-4 rounded-2xl space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs font-semibold flex items-center gap-1.5 text-amber-300 min-w-0">
              <Scale size={14} className="shrink-0 text-amber-400" />
              <span className="truncate">Dispute Governance (5-Elder Panel)</span>
            </span>
            <span className="shrink-0 whitespace-nowrap font-mono text-xs text-cyan-300 bg-cyan-950/60 border border-cyan-800/70 px-2 py-0.5 rounded-md font-semibold">
              {isFounder ? 'Chamber 1 · Oversight' : GOVERNANCE_TIER_META[5].shortLabel}
            </span>
          </div>
          <p className="text-sm text-slate-400 leading-relaxed">
            {isFounder ? (
              <>
                Disputed locks draw 5 Genesis 100 Elders via VRF. As{' '}
                <strong className="text-slate-200 font-medium">
                  BAZAAR_FOUNDER (Chamber 1)
                </strong>
                , you have read-only dispute oversight and are segregated from 5-Elder jury voting to keep rulings non-biased.
              </>
            ) : (
              <>
                Disputed locks trigger VRF selection of 5 Genesis 100 Elders. Settled
                via game-theoretic{' '}
                <strong className="text-slate-200 font-medium">
                  75% Winner / 25% Non-Biased Elder
                </strong>{' '}
                bond split.
              </>
            )}
          </p>
          <button
            type="button"
            disabled={
              (!elderAdjudicatePerm.allowed && !canOpenFounderOversight) ||
              vaults.length === 0
            }
            onClick={handleLaunchAdjudicationPortal}
            title={
              canOpenFounderOversight
                ? vaults.length === 0
                  ? 'No escrow vaults available to inspect yet'
                  : 'Inspect dispute telemetry in Founder Oversight mode'
                : elderAdjudicatePerm.allowed
                ? vaults.length === 0
                  ? 'No escrow vaults available to adjudicate yet'
                  : 'Open Genesis 100 Adjudicator Portal'
                : elderAdjudicatePerm.reason
            }
            className="w-full min-h-11 px-3 py-2.5 bg-slate-950 hover:bg-slate-800/70 border border-slate-800 hover:border-amber-700/60 text-amber-300 disabled:opacity-50 disabled:cursor-not-allowed rounded-xl font-mono font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
          >
            {elderAdjudicatePerm.allowed || canOpenFounderOversight ? (
              <Award size={15} className="shrink-0" />
            ) : (
              <Lock size={13} className="shrink-0 text-amber-400" />
            )}
            <span className="truncate">
              {canOpenFounderOversight
                ? vaults.length === 0
                  ? 'No Active Disputes to Inspect'
                  : 'Open Dispute Oversight (Founder View)'
                : elderAdjudicatePerm.allowed
                ? vaults.length === 0
                  ? 'No Active Disputes Yet'
                  : 'Genesis 100 Adjudicator Portal'
                : `Elder Portal Locked (${GOVERNANCE_TIER_META[5].shortLabel})`}
            </span>
          </button>

          {isFounder && (
            <Link
              href="/founder"
              className="w-full min-h-11 px-3 py-2 rounded-xl border border-slate-800 bg-slate-950 hover:border-cyan-700/70 text-cyan-300 font-mono text-xs font-semibold flex items-center justify-center gap-1.5 text-center transition-colors"
            >
              <span>Open Founder Console &amp; Role Switcher</span>
            </Link>
          )}
        </section>

        {/* 5-Elder Dispute Modal */}
        {selectedDisputeVault && (
          <ElderDisputeModal
            elderUid={pioneer?.uid}
            readOnlyOversight={Boolean(isFounder)}
            isOpen={isDisputeModalOpen}
            onClose={() => setIsDisputeModalOpen(false)}
            disputeData={{
              id: selectedDisputeVault.disputeId || selectedDisputeVault.id,
              escrowId: selectedDisputeVault.escrowId || selectedDisputeVault.id,
              consumerUid: selectedDisputeVault.consumer,
              providerName: selectedDisputeVault.provider,
              escrowAmount: Number(
                selectedDisputeVault.amount ?? selectedDisputeVault.amountPi ?? 50
              ),
              bondAmount: selectedDisputeVault.bondAmount || 5000,
              serviceDescription: selectedDisputeVault.serviceDescription,
              consumerClaim:
                selectedDisputeVault.consumerClaim || 'SLA verification failed.',
              sellerDisputeResponse: selectedDisputeVault.sellerDisputeResponse ?? null,
              zkProofHash: selectedDisputeVault.zkProofHash || undefined,
              votesForConsumer: Number(selectedDisputeVault.votesForConsumer ?? 0),
              votesForMerchant: Number(selectedDisputeVault.votesForMerchant ?? 0),
              quorumTotal: 5,
              selectedElders: selectedDisputeVault.selectedElders,
            }}
            onVoteSuccess={() => fetchEscrows({ clearVaultCache: true })}
          />
        )}
      </div>
    </PioneerAuthGate>
  );
}
