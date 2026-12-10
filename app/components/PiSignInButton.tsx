// Location: app/components/PiSignInButton.tsx
'use client';

import React from 'react';
import { usePiAuth } from '@/hooks/usePiAuth';
import { KeyRound, Loader2 } from 'lucide-react';
import {
  FrozenRecoveryCallout,
  isFrozenSignInError,
} from '@/components/auth/FrozenRecoveryCallout';

export default function PiSignInButton() {
  const { authenticate, loading, error } = usePiAuth();

  return (
    <div className="w-full space-y-2.5 font-mono">
      <button
        type="button"
        onClick={authenticate}
        disabled={loading}
        className="w-full min-h-[44px] py-3 px-4 bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 text-xs font-semibold uppercase tracking-wider rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
      >
        {loading ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
            <span>Connecting...</span>
          </>
        ) : (
          <>
            <KeyRound className="w-4 h-4" />
            <span>Authenticate via Pi Network</span>
          </>
        )}
      </button>

      {error && (
        isFrozenSignInError(error) ? (
          <FrozenRecoveryCallout errorCode={error} />
        ) : (
          <p className="text-xs text-rose-300 text-center break-words">{error}</p>
        )
      )}
    </div>
  );
}
