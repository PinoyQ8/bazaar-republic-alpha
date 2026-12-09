'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/context/AuthContext';
import { Fingerprint, ShieldCheck, RefreshCw, ArrowRight } from 'lucide-react';

interface PioneerAuthGateProps {
  children: React.ReactNode;
}

export default function PioneerAuthGate({ children }: PioneerAuthGateProps) {
  const { pioneer, login, isHydrated } = useAuth();
  const [isVerifying, setIsVerifying] = useState(true);
  const [showFallback, setShowFallback] = useState(false);
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);

  const handleDevBypass = () => {
    const devUid = localStorage.getItem('mesh_pioneer_uid') || 'usr_pioneer_mommydors';
    const devUser = localStorage.getItem('mesh_pioneer_id') || 'PinoyQ8_Dev';

    login({
      uid: devUid,
      username: devUser,
      status: 'ACTIVE',
      tier: 'ACADEMY_CORE' as any,
      trustScore: 100,
    });

    if (typeof window !== 'undefined') {
      localStorage.setItem('mesh_genesis_cleared', 'true');
      localStorage.setItem('mesh_session_active', 'true');
      localStorage.setItem('mesh_pioneer_active', 'true');
      localStorage.setItem('mesh_pioneer_uid', devUid);
      localStorage.setItem('mesh_master_ts', Date.now().toString());
    }

    setIsVerifying(false);
  };

  useEffect(() => {
    if (!isHydrated) return;

    // Check if session is already active in localStorage or context
    const hasActiveSession =
      pioneer?.isAuthenticated ||
      (typeof window !== 'undefined' &&
        (localStorage.getItem('mesh_session_active') === 'true' ||
          localStorage.getItem('mesh_genesis_cleared') === 'true' ||
          localStorage.getItem('pi_auth_user') !== null));

    if (hasActiveSession) {
      setIsVerifying(false);
      return;
    }

    // Auto-timeout after 2.5s if Pi SDK does not respond on mobile
    timeoutRef.current = setTimeout(() => {
      setShowFallback(true);
    }, 2500);

    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [isHydrated, pioneer]);

  // Render children immediately once verified
  if (!isVerifying || pioneer?.isAuthenticated) {
    return <>{children}</>;
  }

  return (
    <div className="w-full max-w-lg mx-auto min-h-[60dvh] flex flex-col items-center justify-center py-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-slate-100">
      <div className="w-full rounded-2xl border border-slate-800 bg-slate-900 p-5 flex flex-col items-center gap-4 text-center">
        <div
          aria-hidden="true"
          className="w-10 h-10 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin motion-reduce:animate-none"
        />

        <div className="space-y-1 min-w-0">
          <p className="font-mono text-cyan-300 text-xs tracking-wider font-semibold flex items-center justify-center gap-1.5">
            <Fingerprint className="w-4 h-4 shrink-0" />
            <span>FORGING MESH IDENTITY...</span>
          </p>
          <p className="text-xs text-slate-400">
            Awaiting Pi SDK approval in Pi Browser
          </p>
        </div>

        {/* Fallback Action emerges after 2.5s */}
        {showFallback && (
          <div className="w-full pt-3 border-t border-slate-800 space-y-2">
            <button
              type="button"
              onClick={handleDevBypass}
              className="w-full min-h-[44px] py-2.5 px-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-mono font-semibold text-xs uppercase tracking-wider rounded-xl transition-colors duration-150 flex items-center justify-center gap-2 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Bypass & Enter Mesh Grid</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full min-h-[42px] py-2 px-3 bg-slate-950 border border-slate-800 text-slate-300 hover:border-slate-700 hover:text-slate-100 font-mono text-xs font-semibold uppercase rounded-xl flex items-center justify-center gap-1.5 transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              <span>Retry Handshake</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
