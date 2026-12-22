'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ShieldCheck,
  RefreshCw,
  ShoppingBag,
  Server,
  ExternalLink,
} from 'lucide-react';
import PioneerAuthGate from '@/app/components/PioneerAuthGate';
import LivePiCheckout from '@/components/vault/LivePiCheckout';

interface RecentEscrowRow {
  id: string;
  escrowId: string;
  amount: number;
  status: string;
  txid?: string | null;
  paymentId?: string | null;
  serviceDescription?: string;
  createdAt?: string;
}

export default function MainnetPaymentsPage() {
  const [recentEscrows, setRecentEscrows] = useState<RecentEscrowRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRecentEscrows = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/escrow/list', { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setRecentEscrows([]);
        if (res.status !== 401) {
          setError(data?.error || 'Could not load live escrow ledger.');
        }
        return;
      }
      setRecentEscrows(Array.isArray(data.escrows) ? data.escrows.slice(0, 8) : []);
    } catch {
      setError('Unable to reach /api/escrow/list.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRecentEscrows();
  }, [loadRecentEscrows]);

  const statusTone = (status: string) => {
    const norm = status.toUpperCase();
    if (norm === 'RELEASED') {
      return 'bg-emerald-950/60 text-emerald-300 border-emerald-800/70';
    }
    if (norm === 'DISPUTED') {
      return 'bg-rose-950/60 text-rose-300 border-rose-800/70';
    }
    if (norm === 'REFUNDED') {
      return 'bg-cyan-950/60 text-cyan-300 border-cyan-800/70';
    }
    return 'bg-amber-950/60 text-amber-300 border-amber-800/70';
  };

  return (
    <PioneerAuthGate>
      <main className="w-full max-w-lg mx-auto px-3 sm:px-4 py-4 pb-28 min-h-screen text-slate-100 space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
          <Link
            href="/mesh"
            className="min-h-11 px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-xl text-slate-300 hover:text-white transition inline-flex items-center gap-1.5 text-xs font-mono"
          >
            <ArrowLeft size={15} />
            <span>Hub</span>
          </Link>
          <span className="text-xs font-mono bg-emerald-950/70 text-emerald-300 border border-emerald-800/70 px-2.5 py-1 rounded-lg font-semibold uppercase tracking-wider inline-flex items-center gap-1.5">
            <ShieldCheck size={13} />
            <span>Mainnet · Native Pi Only</span>
          </span>
        </header>

        {/* Buyer vs Seller Role Clarity */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-base font-semibold text-slate-50 flex items-center gap-2">
              <ShoppingBag size={17} className="text-cyan-400 shrink-0" />
              <span>Buyer Live Pi Checkout</span>
            </h1>
            <span className="text-xs font-mono text-cyan-300 bg-cyan-950/60 border border-cyan-800/70 px-2 py-0.5 rounded-md">
              Pi Browser Flow
            </span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            Payments execute exclusively through the official Pi SDK (native Pi only — no simulated balances, no mBZR, no swap controls). Completed payments lock into a 48h escrow that Sellers fulfill from their SoloHost node.
          </p>
          <div className="flex flex-wrap gap-2 pt-1 text-xs font-mono">
            <Link
              href="/dashboard/marketplace"
              className="px-3 py-1.5 rounded-lg border border-slate-800 bg-slate-950 text-cyan-300 hover:border-cyan-700"
            >
              Browse Marketplace
            </Link>
            <Link
              href="/mesh/escrow"
              className="px-3 py-1.5 rounded-lg border border-slate-800 bg-slate-950 text-amber-300 hover:border-amber-700"
            >
              Buyer Escrow Vaults
            </Link>
            <Link
              href="/mesh/node"
              className="px-3 py-1.5 rounded-lg border border-slate-800 bg-slate-950 text-emerald-300 hover:border-emerald-700 inline-flex items-center gap-1"
            >
              <Server size={12} />
              <span>Seller SoloHost Queue</span>
            </Link>
          </div>
        </section>

        {/* Real Native Pi SDK Checkout Component */}
        <LivePiCheckout
          amount={0.1}
          memo="Bazaar Republic Mainnet Buyer Escrow"
          onSuccess={() => {
            void loadRecentEscrows();
          }}
        />

        {/* Real Live Escrow Ledger (Zero Mock Wallets) */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
              <ShieldCheck size={14} className="text-emerald-400" />
              <span>Live Pi Escrow Receipts</span>
            </h2>
            <button
              type="button"
              onClick={() => void loadRecentEscrows()}
              disabled={loading}
              className="min-h-10 px-2.5 py-1 rounded-lg border border-slate-800 bg-slate-950 text-xs font-mono text-cyan-300 hover:border-slate-700 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
              <span>Refresh</span>
            </button>
          </div>

          {error && (
            <div className="p-2.5 rounded-xl bg-rose-950/40 border border-rose-800/70 text-xs text-rose-200 font-mono">
              {error}
            </div>
          )}

          {loading && recentEscrows.length === 0 ? (
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-center text-xs font-mono text-slate-400">
              Syncing verified escrow ledger...
            </div>
          ) : recentEscrows.length === 0 ? (
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-center text-xs text-slate-400">
              No live Pi escrows recorded for your session yet. Complete a native Pi checkout above to create a LOCKED escrow.
            </div>
          ) : (
            <div className="space-y-2">
              {recentEscrows.map((row) => (
                <div
                  key={row.id || row.escrowId}
                  className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs font-mono"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-slate-100 break-all">
                        {row.escrowId}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[11px] font-semibold ${statusTone(
                          row.status
                        )}`}
                      >
                        {row.status}
                      </span>
                    </div>
                    <div className="text-slate-400 truncate max-w-[260px]">
                      {row.txid ? `Pi TXID: ${row.txid.slice(0, 12)}...` : 'Awaiting Pi TXID'}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-bold text-amber-300 tabular-nums">
                      {Number(row.amount || 0).toFixed(2)} PI
                    </span>
                    <Link
                      href={`/orders/${encodeURIComponent(row.escrowId)}`}
                      className="px-2 py-1 rounded-lg border border-slate-700 bg-slate-900 hover:border-cyan-600 text-cyan-300 inline-flex items-center gap-1"
                    >
                      <span>Track</span>
                      <ExternalLink size={11} />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </PioneerAuthGate>
  );
}
