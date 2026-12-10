'use client';
import { safePiAuthenticate } from '@/app/utils/safePi';

import React, { useEffect, useRef, useState, useCallback, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Script from 'next/script';
import { Html5Qrcode } from 'html5-qrcode';
import {
  FrozenRecoveryCallout,
  isFrozenSignInError,
} from '@/components/auth/FrozenRecoveryCallout';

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
  const [activeChallenge, setActiveChallenge] = useState<any>(null);
  const [loadingChallenge, setLoadingChallenge] = useState<boolean>(false);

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

  const handlePiPaymentChallenge = useCallback(
    async (challenge: {
      challengeId: string;
      payment?: {
        amountPi: number;
        memo: string;
        orderId?: string | null;
        escrowId?: string | null;
        metadata?: Record<string, unknown> | null;
      } | null;
    }) => {
      const spec = challenge?.payment;
      if (!spec || typeof spec.amountPi !== 'number' || !Number.isFinite(spec.amountPi) || spec.amountPi <= 0) {
        setErrorMsg('Invalid PAYMENT challenge payload.');
        return;
      }

      initPiSdkIfAvailable();
      const piSdk = typeof window !== 'undefined' ? (window as any)?.Pi : null;
      if (!piSdk || typeof piSdk.createPayment !== 'function') {
        setErrorMsg('Pi SDK payment unavailable. Open /scan inside Pi Browser.');
        return;
      }

      setErrorMsg('');
      setSigningIn(true);
      setStatusMsg('Authenticating Pi Wallet for payment...');

      let approvedOnce = false;
      let completedOnce = false;

      try {
        const authResult = await safePiAuthenticate(
          ['username', 'payments', 'wallet_address'],
          async (incompletePayment: any) => {
            if (incompletePayment?.identifier && incompletePayment?.transaction?.txid) {
              await fetch('/api/payments', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  action: 'complete',
                  paymentId: incompletePayment.identifier,
                  txid: incompletePayment.transaction.txid,
                  pioneerUid: incompletePayment?.user_uid || pioneer?.uid || null,
                }),
              }).catch(() => {});
            }
          }
        );

        const resolvedPioneerUid =
          authResult?.user?.uid?.trim() || pioneer?.uid?.trim() || null;

        setStatusMsg(`Opening Pi Wallet for ${spec.amountPi} Pi...`);

        piSdk.createPayment(
          {
            amount: spec.amountPi,
            memo: spec.memo || `SoloHost Order ${spec.orderId || challenge.challengeId}`,
            metadata: {
              ...(spec.metadata || {}),
              challengeId: challenge.challengeId,
              orderId: spec.orderId ?? null,
              escrowId: spec.escrowId ?? null,
            },
          },
          {
            onReadyForServerApproval: async (paymentId: string) => {
              if (approvedOnce) return;
              approvedOnce = true;
              setStatusMsg('Approving payment on SoloHost server...');
              const res = await fetch('/api/payments', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'approve', paymentId }),
              });
              const data = await res.json().catch(() => ({}));
              if (!res.ok || data?.success === false) {
                setErrorMsg(data?.error || 'Payment approval rejected by server.');
                setSigningIn(false);
              }
            },
            onReadyForServerCompletion: async (paymentId: string, txid: string) => {
              if (completedOnce) return;
              completedOnce = true;
              setStatusMsg('Completing payment & settling SoloHost challenge...');
              const res = await fetch('/api/payments', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  action: 'complete',
                  paymentId,
                  txid,
                  escrowId: spec.escrowId ?? null,
                  pioneerUid: resolvedPioneerUid,
                }),
              });
              const data = await res.json().catch(() => ({}));
              if (!res.ok || data?.success === false) {
                setErrorMsg(data?.error || 'Payment completion failed.');
                setSigningIn(false);
                return;
              }

              await fetch('/api/auth/challenge/confirm', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  challengeId: challenge.challengeId,
                  paymentId,
                  txid,
                }),
              }).catch(() => {});

              sessionStorage.removeItem('pi_oauth_access_token');
              setStatusMsg(`Payment completed (txid: ${txid.slice(0, 12)}...).`);
              setSigningIn(false);
            },
            onCancel: () => {
              setStatusMsg('Pi Wallet payment cancelled.');
              setSigningIn(false);
            },
            onError: (err: any) => {
              console.error('[SCAN_PAYMENT_ERROR]', err);
              setErrorMsg(err?.message || 'Pi Wallet payment error.');
              setSigningIn(false);
            },
          }
        );
      } catch (err: any) {
        setStatusMsg('');
        setErrorMsg(err?.message || 'Failed to initiate Pi Wallet payment.');
        setSigningIn(false);
      }
    },
    [pioneer?.uid]
  );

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

  const fetchChallengeDetails = useCallback(async (opts: { id?: string; code?: string }) => {
    const id = (opts.id || '').trim();
    const code = (opts.code || '').trim().toUpperCase();
    if (!id && !code) {
      setActiveChallenge(null);
      return null;
    }
    setLoadingChallenge(true);
    try {
      const qs = id ? `id=${encodeURIComponent(id)}` : `code=${encodeURIComponent(code)}`;
      const res = await fetch(`/api/auth/challenge?${qs}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setActiveChallenge(null);
        return null;
      }
      setActiveChallenge(data);
      if (data.challengeId && !id) {
        setChallengeId(data.challengeId);
      }
      return data;
    } catch {
      return null;
    } finally {
      setLoadingChallenge(false);
    }
  }, []);

  useEffect(() => {
    if (challengeId.trim()) {
      void fetchChallengeDetails({ id: challengeId.trim() });
    } else if (shortCode.trim().length >= 4) {
      void fetchChallengeDetails({ code: shortCode.trim() });
    } else {
      setActiveChallenge(null);
    }
  }, [challengeId, shortCode, fetchChallengeDetails]);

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
    <div className="w-full min-w-0 flex flex-col justify-between gap-4 text-slate-100 pb-[env(safe-area-inset-bottom)]">
      <Script
        src="https://sdk.minepi.com/pi-sdk.js"
        strategy="afterInteractive"
        onLoad={() => initPiSdkIfAvailable()}
      />

      <div className="space-y-4">
        <header className="border-b border-slate-800 pb-3 space-y-1">
          <h1 className="text-base sm:text-lg font-semibold tracking-tight text-slate-50">
            Bazaar SoloHost Bridge
          </h1>
          <p className="text-xs text-slate-400">
            Pi Sign-In + QR confirmation for SoloHost login &amp; escrow actions
          </p>
        </header>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 sm:p-4 space-y-3">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            1. Pioneer Identity
          </div>
          {pioneer ? (
            <div className="rounded-xl border border-emerald-800/70 bg-emerald-950/40 px-3 py-2.5 text-xs text-emerald-300 font-mono min-w-0 break-all">
              Verified: <strong className="text-emerald-200">@{pioneer.username}</strong>{' '}
              <span className="text-slate-400">({pioneer.uid.slice(0, 8)}...)</span>
            </div>
          ) : (
            <button
              type="button"
              disabled={signingIn}
              onClick={handlePiSignIn}
              className="w-full min-h-[44px] rounded-xl bg-amber-500 px-4 py-2.5 font-mono text-xs font-semibold uppercase tracking-wider text-slate-950 hover:bg-amber-400 disabled:opacity-50 transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
            >
              {signingIn ? 'Connecting to Pi...' : 'Sign In with Pi'}
            </button>
          )}
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 sm:p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-400 min-w-0 truncate">
              2. Scan Desktop QR
            </span>
            {!scanning ? (
              <button
                type="button"
                onClick={startScanner}
                className="shrink-0 whitespace-nowrap min-h-[36px] rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-[11px] font-semibold text-slate-100 hover:border-slate-600 transition-colors duration-150 cursor-pointer"
              >
                Open Camera
              </button>
            ) : (
              <button
                type="button"
                onClick={stopScanner}
                className="shrink-0 whitespace-nowrap min-h-[36px] rounded-xl border border-rose-800/70 bg-rose-950/60 px-3 py-1.5 font-mono text-[11px] font-semibold text-rose-200 hover:bg-rose-900/60 transition-colors duration-150 cursor-pointer"
              >
                Stop Camera
              </button>
            )}
          </div>

          <div
            id={scannerDivId}
            className="w-full overflow-hidden rounded-xl bg-slate-950 border border-slate-800"
          />

          <div className="grid grid-cols-1 gap-2.5 pt-1">
            <label className="text-[11px] font-mono text-slate-400 min-w-0">
              <span>Challenge ID</span>
              <input
                type="text"
                value={challengeId}
                onChange={(e) => setChallengeId(e.target.value)}
                placeholder="chl_..."
                className="mt-1 w-full min-w-0 min-h-[42px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none transition-colors duration-150"
              />
            </label>
            <label className="text-[11px] font-mono text-slate-400 min-w-0">
              <span>Fallback Short Code</span>
              <input
                type="text"
                value={shortCode}
                onChange={(e) => setShortCode(e.target.value.toUpperCase())}
                placeholder="6-CHAR CODE"
                maxLength={8}
                className="mt-1 w-full min-w-0 min-h-[42px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs uppercase text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none transition-colors duration-150"
              />
            </label>
          </div>
        </section>

        {loadingChallenge && (
          <div className="font-mono text-xs text-slate-400">
            Loading challenge details...
          </div>
        )}

        {activeChallenge?.purpose === 'PAYMENT' ? (
          <div className="rounded-2xl border border-amber-800/70 bg-amber-950/30 p-3.5 sm:p-4 space-y-2.5">
            <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-amber-300">
              Payment Request
            </div>
            <div className="font-mono text-base font-semibold text-slate-50 tabular-nums">
              {activeChallenge?.payment?.amountPi ?? ''} Pi
            </div>
            {activeChallenge?.payment?.memo && (
              <div className="text-xs text-slate-300 break-words">
                {activeChallenge.payment.memo}
              </div>
            )}
            {activeChallenge?.payment?.orderId && (
              <div className="text-[11px] font-mono text-slate-400 break-all">
                Order: {activeChallenge.payment.orderId}
              </div>
            )}
            <button
              type="button"
              disabled={signingIn || submitting}
              onClick={() => handlePiPaymentChallenge(activeChallenge)}
              className="w-full min-h-[46px] rounded-xl bg-amber-500 px-4 py-3 font-mono text-xs font-semibold uppercase tracking-wider text-slate-950 hover:bg-amber-400 disabled:opacity-40 transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
            >
              {signingIn
                ? 'Processing Pi Wallet...'
                : `Pay ${activeChallenge?.payment?.amountPi ?? ''} Pi with Pi Wallet`}
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={submitting || !pioneer}
            onClick={handleConfirmChallenge}
            className="w-full min-h-[46px] rounded-xl bg-emerald-500 px-4 py-3 font-mono text-xs font-semibold uppercase tracking-wider text-slate-950 disabled:opacity-40 hover:bg-emerald-400 transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
          >
            {submitting ? 'Confirming...' : 'Approve on SoloHost'}
          </button>
        )}

        {statusMsg && (
          <div className="rounded-xl border border-emerald-800/70 bg-emerald-950/40 p-3 text-xs text-emerald-200 break-all">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          isFrozenSignInError(errorMsg) ? (
            <FrozenRecoveryCallout errorCode={errorMsg} />
          ) : (
            <div className="rounded-xl border border-rose-800/70 bg-rose-950/40 p-3 text-xs text-rose-200 break-all">
              {errorMsg}
            </div>
          )
        )}
      </div>

      <p className="pt-2 text-center text-[11px] text-slate-500">
        Compatible with Pi Browser &amp; mobile browsers on any phone
      </p>
    </div>
  );
}

export default function ScanPage() {
  return (
    <Suspense
      fallback={
        <div className="py-6 text-center font-mono text-xs text-slate-400">
          Loading QR bridge...
        </div>
      }
    >
      <ScanBridgeContent />
    </Suspense>
  );
}
