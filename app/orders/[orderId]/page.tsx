'use client';

import React, { use } from 'react';
import Link from 'next/link';
import { ArrowLeft, Smartphone } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { OrderEscrowWidget } from '@/components/vault/OrderEscrowWidget';
import OrderMessagingAndReviewPanel from '@/components/orders/OrderMessagingAndReviewPanel';
import NotificationBellDrawer from '@/components/notifications/NotificationBellDrawer';

interface PageProps {
  params: Promise<{ orderId: string }>;
}

export default function OrderTrackingPage({ params }: PageProps) {
  const { pioneer } = useAuth();
  const resolvedParams = use(params);
  const rawId = resolvedParams?.orderId?.trim() || '';

  const consumerAddress = (pioneer?.publicKey || pioneer?.uid || '').trim();

  if (!rawId) {
    return (
      <div className="p-8 text-center text-slate-400 text-xs font-mono">
        Loading order details...
      </div>
    );
  }

  return (
    <main className="w-full min-w-0 space-y-5 pb-[calc(7.5rem+env(safe-area-inset-bottom))] text-slate-100">
      <header className="space-y-2 border-b border-slate-800 pb-3.5">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/dashboard/marketplace"
            className="min-h-10 px-3 py-1.5 rounded-xl border border-slate-800 bg-slate-900 text-slate-300 hover:text-slate-100 inline-flex items-center gap-1.5 text-xs font-mono"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>Marketplace</span>
          </Link>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-800/70 bg-emerald-950/60 px-2.5 py-1 text-[11px] font-mono font-semibold text-emerald-300">
              <Smartphone className="w-3.5 h-3.5 shrink-0" />
              <span>Buyer Order Tracking</span>
            </span>
            <NotificationBellDrawer />
          </div>
        </div>

        <h1 className="text-lg font-semibold text-slate-50">
          Order &amp; Escrow Tracking
        </h1>
        <p className="text-xs text-slate-400 font-mono break-all">
          Order / Escrow Reference: {rawId}
        </p>
      </header>

      <OrderEscrowWidget orderId={rawId} consumerAddress={consumerAddress} />

      <OrderMessagingAndReviewPanel orderId={rawId} />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <Link
          href="/mesh/escrow"
          className="min-h-11 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center transition-colors"
        >
          Open Escrow Vault
        </Link>
        <Link
          href="/dashboard/marketplace"
          className="min-h-11 px-4 py-2.5 rounded-xl border border-slate-800 bg-slate-900 hover:border-slate-700 text-slate-200 font-semibold text-xs flex items-center justify-center transition-colors"
        >
          Back to Marketplace
        </Link>
      </div>
    </main>
  );
}
