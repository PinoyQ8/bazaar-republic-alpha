// Location: app/onboarding/page.tsx
'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { Shield, ArrowRight, Loader2, Wallet, RefreshCw } from 'lucide-react';
import { PiAuthGate } from '@/components/PiAuthGate';
import {
  FrozenRecoveryCallout,
  isFrozenSignInError,
} from '@/components/auth/FrozenRecoveryCallout';

function isPiBrowserUa(): boolean {
  return typeof navigator !== 'undefined' && /PiBrowser/i.test(navigator.userAgent);
}

export default function OnboardingPage() {
  const { login, isHydrated } = useAuth();
  const router = useRouter();
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [telemetryMsg, setTelemetryMsg] = useState(
    'Initializing MESH Protocol Node...'
  );
  const [frozenErrorCode, setFrozenErrorCode] = useState<string | null>(null);
  const [isOutsidePiBrowser, setIsOutsidePiBrowser] = useState(false);
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  // 1. Safe detection of Pi Browser environment without race conditions
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const checkPiEnvironment = () => {
      const hasPiSDK = Boolean((window as any).Pi);

      if (!isPiBrowserUa() && !hasPiSDK) {
        setIsOutsidePiBrowser(true);
        setTelemetryMsg('[DETECT] Web Gateway Node detected. OAuth required.');
      } else {
        setIsOutsidePiBrowser(false);
        setTelemetryMsg('[READY] Pi Sandbox active. Awaiting Pioneer signature.');
      }
    };

    checkPiEnvironment();
    const timeout = setTimeout(checkPiEnvironment, 400);

    return () => clearTimeout(timeout);
  }, []);

  // 2. Pi SDK Handshake & Verification Hand-off
  const handlePiAuth = async () => {
    if (isAuthenticating) return;
    setIsAuthenticating(true);
    setFrozenErrorCode(null);
    setTelemetryMsg('[INIT] Engaging Pi SDK sandbox handshake...');

    try {
      if (typeof window === 'undefined' || !(window as any).Pi) {
        throw new Error('Pi SDK not detected. Switch to Web Gateway.');
      }

      const Pi = (window as any).Pi;
      Pi.init({
        version: '2.0',
        sandbox: !isPiBrowserUa(),
      });

      const scopes = ['username', 'payments'];
      const onIncompletePaymentFound = (payment: any) => {
        console.warn('[MESH-ONBOARDING] Incomplete payment found:', payment);
      };

      setTelemetryMsg('[AUTH] Awaiting biometric / sandbox approval...');
      const authResult = await Pi.authenticate(scopes, onIncompletePaymentFound);

      setTelemetryMsg('[VERIFY] Signature acquired. Verifying Pioneer account...');

      const response = await fetch('/api/auth/pi-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accessToken: authResult.accessToken,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok || data?.success === false) {
        const errCode = String(data?.error || `HTTP_${response.status}`);
        if (isFrozenSignInError(errCode)) {
          setFrozenErrorCode(errCode);
          setTelemetryMsg(`[FROZEN] ${errCode}`);
          return;
        }
        throw new Error(errCode);
      }

      const verifiedUid = data?.pioneer?.uid || data?.uid || authResult.user.uid;
      const verifiedUser = data?.pioneer?.username || data?.username || authResult.user.username;

      login({
        uid: verifiedUid,
        username: verifiedUser,
        accessToken: authResult.accessToken,
        tier: data?.pioneer?.tier || 'CITIZEN',
        status: data?.pioneer?.isFrozen ? 'FROZEN' : data?.pioneer?.status || 'ACTIVE',
        trustScore: data?.pioneer?.trustScore ?? 100,
      });

      setTelemetryMsg(
        `[STATUS 200] Pioneer @${verifiedUser} verified. Directing to Academy...`
      );

      redirectTimerRef.current = setTimeout(() => {
        router.replace('/academy');
      }, 700);
    } catch (err: any) {
      console.error('[AUTH_FAULT]:', err);
      const errMsg = err?.message || 'Authentication sequence interrupted.';
      if (isFrozenSignInError(errMsg)) {
        setFrozenErrorCode(errMsg);
      }
      setTelemetryMsg(`[FAULT] ${errMsg}`);
    } finally {
      setIsAuthenticating(false);
    }
  };

  if (!isHydrated) {
    return (
      <main className="w-full max-w-[384px] mx-auto min-h-dvh bg-slate-950 text-slate-100 p-4 font-mono flex flex-col items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-amber-500 mb-2" />
        <p className="text-[10px] text-slate-400 uppercase tracking-widest">
          Hydrating MESH Matrix...
        </p>
      </main>
    );
  }

  return (
    <main className="w-full max-w-[384px] mx-auto min-h-dvh bg-slate-950 text-slate-100 p-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))] font-mono flex flex-col justify-center gap-6">
      <div className="border border-slate-800 bg-slate-900 p-5 rounded-2xl flex flex-col gap-4 text-center">
        <div className="flex justify-center">
          <div className="p-3 bg-cyan-950/40 border border-cyan-800/70 rounded-2xl">
            <Shield className="w-9 h-9 text-cyan-400" />
          </div>
        </div>

        <div>
          <h1 className="text-base font-bold uppercase tracking-wider text-slate-100">
            NEO PROTOCOL
          </h1>
          <p className="text-[10px] text-slate-400 mt-0.5">
            Stage 1: Identity &amp; Node Genesis
          </p>
        </div>

        {/* Telemetry Window */}
        <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl text-left">
          <div className="text-[9px] text-emerald-400 uppercase font-bold tracking-widest mb-1 flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            Terminal Telemetry:
          </div>
          <p className="text-[11px] text-slate-300 leading-relaxed font-mono break-all">
            {telemetryMsg}
          </p>
        </div>

        {frozenErrorCode && (
          <FrozenRecoveryCallout errorCode={frozenErrorCode} />
        )}

        {/* Conditional Auth Gateway */}
        {isOutsidePiBrowser ? (
          <div className="space-y-3 pt-2">
            <div className="p-3 bg-slate-950 border border-cyan-800/70 rounded-xl space-y-2 text-left">
              <div className="flex items-center gap-2 text-cyan-400 font-bold text-xs">
                <Wallet className="w-4 h-4" /> Web Gateway Detected
              </div>
              <p className="text-[11px] text-slate-300">
                Sign in with your Pi Network account using OAuth.
              </p>
            </div>
            <PiAuthGate
              clientId={
                process.env.NEXT_PUBLIC_PI_TESTNET_CLIENT_ID ||
                'FtbUB9fO3zfZZG3cp2SEpEdgzTNEgqpliDl8Q7Jr9Nc'
              }
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={handlePiAuth}
            disabled={isAuthenticating}
            className="w-full min-h-[44px] py-3 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 text-xs font-bold uppercase tracking-wider rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            {isAuthenticating ? (
              <Loader2 className="w-4 h-4 animate-spin text-slate-950" />
            ) : (
              <>
                <span>Authenticate via Pi Network</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </>
            )}
          </button>
        )}

        {/* Force Retry / Sync Reset Link */}
        <button
          type="button"
          onClick={() => {
            localStorage.clear();
            window.location.reload();
          }}
          className="min-h-[44px] text-[10px] text-slate-400 hover:text-slate-200 uppercase tracking-widest flex items-center justify-center gap-1 mt-1 transition-colors cursor-pointer"
        >
          <RefreshCw className="w-3 h-3" /> Flush Local Node RAM
        </button>
      </div>
    </main>
  );
}