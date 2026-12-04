'use client';
import { safePiAuthenticate } from '@/app/utils/safePi';

import React, { useEffect, useRef, useState, useCallback, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Script from 'next/script';
import { Html5Qrcode } from 'html5-qrcode';

interface VerifiedPioneer {
  uid: string;
  username: string;
}

const RESOLVED_PI_CLIENT_ID =
  process.env.NEXT_PUBLIC_PI_CLIENT_ID ||
  (process.env.NEXT_PUBLIC_PI_SANDBOX === 'true'
    ? process.env.NEXT_PUBLIC_PI_TESTNET_CLIENT_ID
    : process.env.NEXT_PUBLIC_PI_MAINNET_CLIENT_ID) ||
  process.env.NEXT_PUBLIC_PI_TESTNET_CLIENT_ID ||
  '';

function createOAuthState(): string {
  const webCrypto = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (webCrypto && typeof webCrypto.randomUUID === 'function') {
    return webCrypto.randomUUID();
  }
  if (webCrypto && typeof webCrypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    webCrypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return `st_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function initPiSdkIfAvailable() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
  const piSdk = (window as any)?.Pi;
  if (!piSdk || typeof piSdk.init !== 'function') return;
  try {
    const isPiBrowser = /PiBrowser/i.test(navigator.userAgent);
    piSdk.init({
      version: '2.0',
      sandbox: !isPiBrowser,
    });
  } catch {
    // Ignore duplicate init warnings
  }
}

function ScanBridgeContent() {
  const searchParams = useSearchParams();
  const initialChallengeId = searchParams.get('c')?.trim() || '';

  const [pioneer, setPioneer] = useState<VerifiedPioneer | null>(null);
  const [accessToken, setAccessToken] = useState<string>('');
  const [challengeId, setChallengeId] = useState<string>(initialChallengeId);
  const [shortCode, setShortCode] = useState<string>('');
  const [scanning, setScanning] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [signingIn, setSigningIn] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const scannerDivId = 'bzr-qr-scanner-viewport';

  const verifyPiToken = useCallback(async (token: string) => {
    setErrorMsg('');
    const res = await fetch('/api/auth/pi-verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken: token }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success || !data?.pioneer?.uid) {
      throw new Error(data?.error || 'PI_TOKEN_VERIFICATION_FAILED');
    }
    setAccessToken(token);
    setPioneer({
      uid: data.pioneer.uid,
      username: data.pioneer.username,
    });
    setStatusMsg(`Signed in as @${data.pioneer.username}`);
  }, []);

  useEffect(() => {
    if (initialChallengeId) {
      setChallengeId(initialChallengeId);
    }
  }, [initialChallengeId]);

  useEffect(() => {
    initPiSdkIfAvailable();

    const handedOffToken = sessionStorage.getItem('pi_oauth_access_token')?.trim();
    if (!handedOffToken) return;

    let cancelled = false;
    setSigningIn(true);
    setStatusMsg('Restoring verified Pi Sign-In session...');

    verifyPiToken(handedOffToken)
      .catch((err: any) => {
        sessionStorage.removeItem('pi_oauth_access_token');
        if (!cancelled) {
          setStatusMsg('');
          setErrorMsg(err?.message || 'Pi Sign-In session expired; please sign in again.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setSigningIn(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [verifyPiToken]);

  const handlePiSignIn = async () => {
    setErrorMsg('');
    setSigningIn(true);
    setStatusMsg('Connecting to Pi Sign-In...');
    try {
      initPiSdkIfAvailable();
      const piSdk = (window as any)?.Pi;
      const isPiBrowser = /PiBrowser/i.test(navigator.userAgent);
      const isEmbeddedInIframe = window.self !== window.top;

      if ((isPiBrowser || isEmbeddedInIframe) && piSdk && typeof piSdk.authenticate === 'function') {
        const authResult = await Promise.race([
          safePiAuthenticate(['username', 'payments', 'wallet_address']),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('PI_SDK_AUTH_TIMEOUT_25S')), 25000)
          ),
        ]);
        if (!authResult?.accessToken) {
          throw new Error('NO_PI_ACCESS_TOKEN_RETURNED');
        }
        await verifyPiToken(authResult.accessToken);
        return;
      }

      if (!RESOLVED_PI_CLIENT_ID) {
        throw new Error(
          'PI_SIGNIN_UNAVAILABLE: Pi SDK not detected and NEXT_PUBLIC_PI_TESTNET_CLIENT_ID is empty.'
        );
      }

      const state = createOAuthState();
      sessionStorage.setItem('pi_oauth_state', state);
      sessionStorage.setItem('pi_oauth_next', window.location.pathname + window.location.search);

      const redirectUri = `${window.location.origin}/signin/callback`;
      const authUrl =
        `https://accounts.pinet.com/oauth/authorize?client_id=${encodeURIComponent(RESOLVED_PI_CLIENT_ID)}` +
        `&response_type=token&scope=username%20wallet_address` +
        `&redirect_uri=${encodeURIComponent(redirectUri)}` +
        `&state=${encodeURIComponent(state)}`;
      window.location.href = authUrl;
    } catch (err: any) {
      setStatusMsg('');
      setErrorMsg(err?.message || 'Pi Sign-In failed');
    } finally {
      setSigningIn(false);
    }
  };

  const extractChallengeFromDecoded = (decodedText: string) => {
    const trimmed = decodedText.trim();
    try {
      const url = new URL(trimmed);
      const cParam = url.searchParams.get('c');
      if (cParam) {
        setChallengeId(cParam.trim());
        return;
      }
    } catch {
      // Not a URL; treat as raw challengeId or shortCode
    }
    if (trimmed.startsWith('chl_')) {
      setChallengeId(trimmed);
    } else {
      setShortCode(trimmed.toUpperCase());
    }
  };

  const stopScanner = useCallback(async () => {
    if (scannerRef.current) {
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        await scannerRef.current.clear();
      } catch {
        // Ignore cleanup errors
      }
      scannerRef.current = null;
    }
    setScanning(false);
  }, []);

  const startScanner = async () => {
    setErrorMsg('');
    if (scanning) return;
    try {
      setScanning(true);
      const instance = new Html5Qrcode(scannerDivId);
      scannerRef.current = instance;
      await instance.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        async (decodedText) => {
          extractChallengeFromDecoded(decodedText);
          await stopScanner();
          setStatusMsg('QR code captured. Tap Approve to confirm.');
        },
        () => {}
      );
    } catch (err: any) {
      setScanning(false);
      setErrorMsg(err?.message || 'Camera access unavailable; enter code manually.');
    }
  };

  useEffect(() => {
    return () => {
      void stopScanner();
    };
  }, [stopScanner]);

  const handleConfirmChallenge = async () => {
    setErrorMsg('');
    if (!accessToken) {
      setErrorMsg('Complete Pi Sign-In first.');
      return;
    }
    if (!challengeId.trim() && !shortCode.trim()) {
      setErrorMsg('Scan a QR code or enter a challenge / short code.');
      return;
    }

    setSubmitting(true);
    setStatusMsg('Verifying Pioneer ID & confirming challenge...');
    try {
      const res = await fetch('/api/auth/challenge/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: challengeId.trim() || undefined,
          shortCode: shortCode.trim().toUpperCase() || undefined,
          accessToken,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'CHALLENGE_CONFIRM_REJECTED');
      }

      sessionStorage.removeItem('pi_oauth_access_token');
      setStatusMsg(
        data.purpose === 'ESCROW_ACTION'
          ? `Approved ${data.action} for ${data.escrowId}${data.txHash ? ` (tx: ${data.txHash})` : ''}`
          : `SoloHost login approved for @${data.pioneer?.username || pioneer?.username}`
      );
    } catch (err: any) {
      setStatusMsg('');
      setErrorMsg(err?.message || 'Confirmation failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-between bg-slate-950 p-4 text-slate-100">
      <Script
        src="https://sdk.minepi.com/pi-sdk.js"
        strategy="afterInteractive"
        onLoad={() => initPiSdkIfAvailable()}
      />
      <div className="space-y-4">
        <header className="border-b border-slate-800 pb-3">
          <h1 className="text-lg font-bold tracking-tight">Bazaar SoloHost Bridge</h1>
          <p className="text-xs text-slate-400">
            Pi Sign-In + QR confirmation for SoloHost login & escrow actions
          </p>
        </header>

        <section className="rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-3">
          <div className="text-xs font-semibold uppercase text-slate-400">1. Pioneer Identity</div>
          {pioneer ? (
            <div className="text-sm text-emerald-400 font-medium">
              Verified: @{pioneer.username} ({pioneer.uid.slice(0, 8)}...)
            </div>
          ) : (
            <button
              type="button"
              disabled={signingIn}
              onClick={handlePiSignIn}
              className="w-full rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
            >
              {signingIn ? 'Connecting to Pi...' : 'Sign In with Pi'}
            </button>
          )}
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-400">2. Scan Desktop QR</span>
            {!scanning ? (
              <button
                type="button"
                onClick={startScanner}
                className="rounded-md bg-slate-800 px-3 py-1 text-xs font-medium text-slate-100 hover:bg-slate-700"
              >
                Open Camera
              </button>
            ) : (
              <button
                type="button"
                onClick={stopScanner}
                className="rounded-md bg-rose-900/70 px-3 py-1 text-xs font-medium text-rose-200"
              >
                Stop Camera
              </button>
            )}
          </div>

          <div id={scannerDivId} className="overflow-hidden rounded-lg bg-black" />

          <div className="grid grid-cols-1 gap-2 pt-1">
            <label className="text-xs text-slate-400">
              Challenge ID
              <input
                type="text"
                value={challengeId}
                onChange={(e) => setChallengeId(e.target.value)}
                placeholder="chl_..."
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
              />
            </label>
            <label className="text-xs text-slate-400">
              Fallback Short Code
              <input
                type="text"
                value={shortCode}
                onChange={(e) => setShortCode(e.target.value.toUpperCase())}
                placeholder="6-CHAR CODE"
                maxLength={8}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs uppercase text-slate-100"
              />
            </label>
          </div>
        </section>

        <button
          type="button"
          disabled={submitting || !pioneer}
          onClick={handleConfirmChallenge}
          className="w-full rounded-xl bg-emerald-500 px-4 py-3 text-sm font-bold text-slate-950 disabled:opacity-40 hover:bg-emerald-400"
        >
          {submitting ? 'Confirming...' : 'Approve on SoloHost'}
        </button>

        {statusMsg && (
          <div className="rounded-lg border border-emerald-800 bg-emerald-950/60 p-3 text-xs text-emerald-300">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="rounded-lg border border-rose-800 bg-rose-950/60 p-3 text-xs text-rose-300">
            {errorMsg}
          </div>
        )}
      </div>

      <footer className="pt-4 text-center text-[11px] text-slate-500">
        Compatible with Pi Browser & mobile browsers on any phone
      </footer>
    </main>
  );
}

export default function ScanPage() {
  return (
    <Suspense fallback={<div className="p-4 text-xs text-slate-400">Loading QR bridge...</div>}>
      <ScanBridgeContent />
    </Suspense>
  );
}