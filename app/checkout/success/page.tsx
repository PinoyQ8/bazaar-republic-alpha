'use client';

import React, { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { OrderEscrowWidget } from '@/components/vault/OrderEscrowWidget';

function CheckoutSuccessContent() {
  const { pioneer } = useAuth();
  const searchParams = useSearchParams();
  const rawOrderId = searchParams.get('orderId')?.trim() || '';
  const orderId = rawOrderId.replace(/[^a-zA-Z0-9_-]/g, '_');

  const consumerWallet = (pioneer?.publicKey || pioneer?.uid || '').trim();

  return (
    <div className="w-full min-w-0 space-y-5 pb-[calc(7.5rem+env(safe-area-inset-bottom))] text-slate-100">
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-center space-y-2">
        <div className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-emerald-950/70 border border-emerald-800/70 text-emerald-400">
          <CheckCircle2 className="w-6 h-6" />
        </div>
        <div className="font-mono text-[10px] uppercase tracking-wider text-emerald-300">
          Buyer Confirmation · Native Pi (PI) Only
        </div>
        <h1 className="text-base sm:text-lg font-semibold text-slate-50">
          Pi Payment Secured in 48-Hour Escrow
        </h1>
        <p className="text-xs text-slate-400 leading-relaxed">
          Your Pi stays locked in the Bazaar Escrow Vault while the Seller fulfills your order on SoloHost. Confirm delivery below to release Pi, or open a dispute if there is an issue.
        </p>
      </div>

      {orderId ? (
        <div className="text-left">
          <OrderEscrowWidget
            orderId={orderId}
            consumerAddress={consumerWallet}
          />
        </div>
      ) : (
        <div className="rounded-2xl border border-amber-800/70 bg-amber-950/30 p-4 text-xs text-amber-200 text-center">
          No order ID was supplied in the URL. Open the Escrow Vault to inspect all your active orders.
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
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
    </div>
  );
}

export default function CheckoutSuccessPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-slate-400 text-xs font-mono">
          Loading escrow confirmation...
        </div>
      }
    >
      <CheckoutSuccessContent />
    </Suspense>
  );
}