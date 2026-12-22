'use client';
import {
  safePiAuthenticate,
  recoverIncompletePaymentOnServer,
  ensurePiSdkInitialized,
  isMainnetHost,
  resolvePiClientId,
} from '@/app/utils/safePi';

import React, { useEffect, useRef, useState, useCallback, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Script from 'next/script';
import { Html5Qrcode } from 'html5-qrcode';
import {
  FrozenRecoveryCallout,
  isFrozenSignInError,
} from '@/components/auth/FrozenRecoveryCallout';
import { useMarketplaceMode } from '@/hooks/useMarketplaceMode';

interface VerifiedPioneer {
  uid: string;
  username: string;
  tier?: string;
  assignedChamber?: string;
  isFounder?: boolean;
}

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
  if (typeof window === 'undefined') return;
  ensurePiSdkInitialized((window as any)?.Pi);
}

function formatStroopsToPi(amountStroops?: string | null): string {
  if (!amountStroops || !/^\d+$/.test(amountStroops)) return '';
  try {
    const raw = BigInt(amountStroops);
    const whole = raw / 10_000_000n;
    const frac = (raw % 10_000_000n).toString().padStart(7, '0').replace(/0+$/, '');
    return frac ? `${whole}.${frac} Pi` : `${whole} Pi`;
  } catch {
    return '';
  }
}

function ScanBridgeContent() {
  const searchParams = useSearchParams();
  const initialChallengeId = searchParams.get('c')?.trim() || '';
  const {
    solohostMode,
    wanAvailable,
    browserOnline,
    lanOrigin,
    publicOrigin,
    runtimeLoaded,
    refreshMode,
  } = useMarketplaceMode();

  const isWanOffline =
    !browserOnline ||
    (runtimeLoaded && (!wanAvailable || solohostMode === 'lan_only'));
  const isLanWithoutPublicHttps =
    !isWanOffline && runtimeLoaded && !publicOrigin && Boolean(lanOrigin);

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
  const [confirmedChallengeId, setConfirmedChallengeId] = useState<string>('');

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const scannerDivId = 'bzr-qr-scanner-viewport';

  const verifyPiToken = useCallback(async (token: string) => {
    setErrorMsg('');
    const res = await fetch('/api/auth/pi-verify', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ accessToken: token }),
    });
    const data = await res.json().catch(() => ({}));
    const standing = data?.standing || data?.pioneer;
    if (!res.ok || !data?.success || !standing?.uid) {
      throw new Error(data?.error || 'PI_TOKEN_VERIFICATION_FAILED');
    }
    setAccessToken(token);
    setPioneer({
      uid: standing.uid,
      username: standing.username || standing.uid,
      tier: standing.tier,
      assignedChamber: standing.assignedChamber,
      isFounder: Boolean(standing.isFounder),
    });
    setStatusMsg(`Signed in as @${standing.username || standing.uid}`);
  }, []);

  useEffect(() => {
    if (initialChallengeId) {
      setChallengeId(initialChallengeId);
      setShortCode('');
      setConfirmedChallengeId('');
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
          async (incompletePayment) => {
            setStatusMsg('Recovering incomplete Pi payment...');
            try {
              await recoverIncompletePaymentOnServer(incompletePayment);
            } catch (recoveryErr: unknown) {
              const msg =
                recoveryErr instanceof Error
                  ? recoveryErr.message
                  : 'Incomplete payment recovery failed.';
              console.error('[SCAN_INCOMPLETE_RECOVERY_ERROR]', recoveryErr);
              setErrorMsg(`Incomplete payment recovery failed: ${msg}`);
              throw recoveryErr;
            }
          }
        );

        // Ensure verified session cookies (bzr_passport / mesh_session) are established
        // via /api/auth/pi-verify before calling protected /api/payments routes on /scan.
        if (!accessToken || !pioneer?.uid) {
          const freshToken = authResult?.accessToken?.trim();
          if (!freshToken) {
            throw new Error('NO_PI_ACCESS_TOKEN_RETURNED');
          }
          setStatusMsg('Verifying Pioneer session...');
          await verifyPiToken(freshToken);
        }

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
              setStatusMsg('Approving payment on SoloHost server...');
              const res = await fetch('/api/payments', {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'approve', paymentId }),
              });
              const data = await res.json().catch(() => ({}));
              if (!res.ok || data?.success === false) {
                const errMessage =
                  data?.error || `Payment approval rejected by server (HTTP ${res.status}).`;
                setErrorMsg(errMessage);
                setSigningIn(false);
                throw new Error(errMessage);
              }
              approvedOnce = true;
            },
            onReadyForServerCompletion: async (paymentId: string, txid: string) => {
              if (completedOnce) return;
              setStatusMsg('Completing payment & settling SoloHost challenge...');
              const res = await fetch('/api/payments', {
                method: 'POST',
                credentials: 'include',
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
                const errMessage =
                  data?.error || `Payment completion failed (HTTP ${res.status}).`;
                setErrorMsg(errMessage);
                setSigningIn(false);
                throw new Error(errMessage);
              }
              completedOnce = true;

              await fetch('/api/auth/challenge/confirm', {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  challengeId: challenge.challengeId,
                  paymentId,
                  txid,
                }),
              }).catch(() => {});

              sessionStorage.removeItem('pi_oauth_access_token');
              setConfirmedChallengeId(challenge.challengeId);
              setActiveChallenge((prev: any) =>
                prev ? { ...prev, status: 'APPROVED' } : prev
              );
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
    [accessToken, pioneer?.uid, verifyPiToken]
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

      const resolvedPiClientId = resolvePiClientId();
      if (!resolvedPiClientId) {
        const expectedEnv = isMainnetHost()
          ? 'NEXT_PUBLIC_PI_MAINNET_CLIENT_ID'
          : 'NEXT_PUBLIC_PI_TESTNET_CLIENT_ID';
        throw new Error(
          `PI_SIGNIN_UNAVAILABLE: Pi SDK not detected and ${expectedEnv} is empty.`
        );
      }

      const state = createOAuthState();
      sessionStorage.setItem('pi_oauth_state', state);
      sessionStorage.setItem('pi_oauth_next', window.location.pathname + window.location.search);

      const redirectUri = `${window.location.origin}/signin/callback`;
      const authUrl =
        `https://accounts.pinet.com/oauth/authorize?client_id=${encodeURIComponent(resolvedPiClientId)}` +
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
    setConfirmedChallengeId('');
    setErrorMsg('');
    try {
      const url = new URL(trimmed);
      const cParam = url.searchParams.get('c');
      if (cParam) {
        setChallengeId(cParam.trim());
        setShortCode('');
        return;
      }
    } catch {
      // Not a URL; treat as raw challengeId or shortCode
    }
    if (trimmed.startsWith('chl_')) {
      setChallengeId(trimmed);
      setShortCode('');
    } else {
      setChallengeId('');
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
          setStatusMsg('QR code captured. Review details and tap Approve on SoloHost.');
        },
        () => {}
      );
    } catch (err: any) {
      setScanning(false);
      setErrorMsg(err?.message || 'Camera access unavailable; enter 6-character code manually.');
    }
  };

  useEffect(() => {
    return () => {
      void stopScanner();
    };
  }, [stopScanner]);

  // Read-only preview lookup (?preview=1) so mobile never consumes the Desktop challenge!
  const fetchChallengeDetails = useCallback(async (opts: { id?: string; code?: string }) => {
    const id = (opts.id || '').trim();
    const code = (opts.code || '').trim().toUpperCase();
    if (!id && !code) {
      setActiveChallenge(null);
      return null;
    }
    setLoadingChallenge(true);
    try {
      const qs = id
        ? `id=${encodeURIComponent(id)}&preview=1`
        : `code=${encodeURIComponent(code)}&preview=1`;
      const res = await fetch(`/api/auth/challenge?${qs}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setActiveChallenge(null);
        return null;
      }
      setActiveChallenge(data);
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
    } else if (shortCode.trim().length >= 6) {
      void fetchChallengeDetails({ code: shortCode.trim() });
    } else {
      setActiveChallenge(null);
    }
  }, [challengeId, shortCode, fetchChallengeDetails]);

  const handleConfirmChallenge = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setErrorMsg('');
    if (!accessToken) {
      setErrorMsg('Complete Pi Sign-In first.');
      return;
    }

    const resolvedChallengeId = (
      challengeId.trim() ||
      (typeof activeChallenge?.challengeId === 'string' ? activeChallenge.challengeId.trim() : '')
    );
    const resolvedShortCode = shortCode.trim().toUpperCase();

    if (!resolvedChallengeId && !resolvedShortCode) {
      setErrorMsg('Scan a QR code or enter the 6-character fallback code.');
      return;
    }

    setSubmitting(true);
    setStatusMsg('Verifying Pioneer standing on SoloHost & confirming challenge...');
    try {
      const res = await fetch('/api/auth/challenge/confirm', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          ...(resolvedChallengeId ? { challengeId: resolvedChallengeId } : {}),
          ...(resolvedShortCode ? { shortCode: resolvedShortCode } : {}),
          accessToken,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'CHALLENGE_CONFIRM_REJECTED');
      }

      sessionStorage.removeItem('pi_oauth_access_token');
      setConfirmedChallengeId(data.challengeId || resolvedChallengeId || resolvedShortCode);
      setActiveChallenge((prev: any) =>
        prev
          ? {
              ...prev,
              status: data.status || 'APPROVED',
              escrow: prev.escrow
                ? { ...prev.escrow, txHash: data.txHash ?? prev.escrow.txHash }
                : prev.escrow,
            }
          : {
              challengeId: data.challengeId,
              shortCode: data.shortCode,
              purpose: data.purpose,
              status: data.status || 'APPROVED',
            }
      );

      if (data.pioneer?.uid) {
        setPioneer({
          uid: data.pioneer.uid,
          username: data.pioneer.username || pioneer?.username || data.pioneer.uid,
          tier: data.pioneer.tier,
          assignedChamber: data.pioneer.assignedChamber,
          isFounder: Boolean(data.pioneer.isFounder),
        });
      }

      setStatusMsg(
        data.purpose === 'ESCROW_ACTION'
          ? `Approved ${data.action} for ${data.escrowId}${data.txHash ? ` (tx: ${data.txHash})` : ''}`
          : `SoloHost login approved for @${data.pioneer?.username || pioneer?.username}. Return to Desktop.`
      );
    } catch (err: any) {
      setStatusMsg('');
      setErrorMsg(err?.message || 'Confirmation failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetChallenge = () => {
    setChallengeId('');
    setShortCode('');
    setActiveChallenge(null);
    setConfirmedChallengeId('');
    setErrorMsg('');
    setStatusMsg('');
  };

  const challengeTerminalStatus =
    activeChallenge?.status === 'APPROVED' ||
    activeChallenge?.status === 'CONSUMED' ||
    activeChallenge?.status === 'EXPIRED' ||
    activeChallenge?.status === 'REJECTED';

  const isAlreadyConfirmed =
    Boolean(confirmedChallengeId) ||
    activeChallenge?.status === 'APPROVED' ||
    activeChallenge?.status === 'CONSUMED';

  return (
    <div className="w-full min-w-0 flex flex-col justify-between gap-4 text-slate-100 pb-[env(safe-area-inset-bottom)]">
      <Script
        src="https://sdk.minepi.com/pi-sdk.js"
        strategy="afterInteractive"
        onLoad={() => initPiSdkIfAvailable()}
      />

      <div className="space-y-4">
        <header className="border-b border-slate-800 pb-3 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-base sm:text-lg font-semibold tracking-tight text-slate-50">
              Bazaar SoloHost Bridge
            </h1>
            <span
              className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                isWanOffline
                  ? 'border-amber-700/70 bg-amber-950/60 text-amber-300'
                  : publicOrigin
                  ? 'border-cyan-800/70 bg-cyan-950/60 text-cyan-300'
                  : 'border-emerald-800/70 bg-emerald-950/60 text-emerald-300'
              }`}
            >
              {isWanOffline
                ? 'WAN_REQUIRED'
                : publicOrigin
                ? 'HTTPS'
                : 'LAN Wi-Fi'}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Pi Sign-In + QR confirmation for SoloHost login &amp; escrow actions
          </p>
        </header>

        {isWanOffline && (
          <section
            role="status"
            aria-live="polite"
            className="rounded-2xl border border-amber-700/70 bg-amber-950/35 p-3.5 sm:p-4 space-y-2.5 text-xs"
          >
            <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-amber-300">
              WAN_REQUIRED · Internet / HTTPS Needed for Pi Auth &amp; Payments
            </div>
            <p className="text-amber-100/90 leading-relaxed">
              {solohostMode === 'lan_only'
                ? 'This SoloHost store node is in LAN-only mode. Pi Sign-In and Pi Wallet payments require internet/HTTPS, while local store LAN operations remain available.'
                : 'Internet (WAN) is currently unreachable. Pi Sign-In and Pi Wallet payments require internet/HTTPS, while local store LAN operations remain available.'}
            </p>
            {lanOrigin && (
              <div className="rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 font-mono text-[10px] text-emerald-300 break-all">
                Store LAN Active: {lanOrigin}
              </div>
            )}
            <button
              type="button"
              onClick={() => refreshMode()}
              className="w-full min-h-11 rounded-xl bg-amber-500 px-3 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-slate-950 hover:bg-amber-400 transition-colors duration-150 cursor-pointer"
            >
              Check Internet Connection
            </button>
          </section>
        )}

        {isLanWithoutPublicHttps && (
          <section
            role="status"
            aria-live="polite"
            className="rounded-2xl border border-amber-800/60 bg-amber-950/25 p-3 space-y-1 text-[11px] text-amber-200"
          >
            <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-300">
              WAN_REQUIRED · Store LAN Mode ({lanOrigin})
            </div>
            <p className="text-amber-100/85 leading-snug">
              No public HTTPS origin (SOLOHOST_PUBLIC_URL) is configured. Pi Wallet &amp; remote Pi Sign-In require HTTPS; local store Wi-Fi links use {lanOrigin}.
            </p>
          </section>
        )}

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 sm:p-4 space-y-3">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            1. Pioneer Identity
          </div>
          {pioneer ? (
            <div className="rounded-xl border border-emerald-800/70 bg-emerald-950/40 px-3 py-2.5 text-xs text-emerald-300 font-mono min-w-0 flex flex-wrap items-center justify-between gap-2">
              <span className="break-all">
                Verified: <strong className="text-emerald-200">@{pioneer.username}</strong>{' '}
                <span className="text-slate-400">({pioneer.uid.slice(0, 8)}...)</span>
              </span>
              {(pioneer.isFounder || pioneer.tier) && (
                <span className="shrink-0 rounded-md border border-amber-700/70 bg-amber-950/50 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                  {pioneer.isFounder ? 'FOUNDER' : pioneer.tier}
                </span>
              )}
            </div>
          ) : (
            <button
              type="button"
              disabled={signingIn || isWanOffline}
              onClick={handlePiSignIn}
              className="w-full min-h-[48px] rounded-xl bg-amber-500 px-4 py-3 font-mono text-xs font-semibold uppercase tracking-wider text-slate-950 hover:bg-amber-400 disabled:opacity-40 transition-colors duration-150 cursor-pointer disabled:cursor-not-allowed shrink-0 whitespace-nowrap"
            >
              {isWanOffline
                ? 'WAN_REQUIRED · Internet Needed'
                : signingIn
                ? 'Connecting to Pi...'
                : 'Sign In with Pi'}
            </button>
          )}
        </section>

        <form onSubmit={handleConfirmChallenge} className="space-y-4">
          <section className="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 sm:p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-400 min-w-0 truncate">
                2. Scan Desktop QR or Enter Code
              </span>
              {!scanning ? (
                <button
                  type="button"
                  onClick={startScanner}
                  className="shrink-0 whitespace-nowrap min-h-11 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-[11px] font-semibold text-slate-100 hover:border-slate-600 transition-colors duration-150 cursor-pointer"
                >
                  Open Camera
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopScanner}
                  className="shrink-0 whitespace-nowrap min-h-11 rounded-xl border border-rose-800/70 bg-rose-950/60 px-3 py-2 font-mono text-[11px] font-semibold text-rose-200 hover:bg-rose-900/60 transition-colors duration-150 cursor-pointer"
                >
                  Stop Camera
                </button>
              )}
            </div>

            <div
              id={scannerDivId}
              className="w-full overflow-hidden rounded-xl bg-slate-950 border border-slate-800"
            />

            <div className="grid grid-cols-1 gap-3 pt-1">
              <div className="space-y-1 min-w-0">
                <label
                  htmlFor="scan-short-code"
                  className="block text-[11px] font-mono text-slate-300"
                >
                  6-Character Fallback Code
                </label>
                <input
                  id="scan-short-code"
                  name="shortCode"
                  type="text"
                  value={shortCode}
                  onChange={(e) => {
                    const next = e.target.value.toUpperCase().replace(/[^A-F0-9]/g, '');
                    setShortCode(next);
                    if (next) {
                      setChallengeId('');
                      setConfirmedChallengeId('');
                    }
                  }}
                  placeholder="6-CHAR CODE (e.g. A1B2C3)"
                  maxLength={6}
                  autoCorrect="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  enterKeyHint="done"
                  className="w-full min-w-0 min-h-[48px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 font-mono text-base tracking-widest uppercase text-slate-100 placeholder:text-xs placeholder:tracking-normal placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none transition-colors duration-150"
                />
              </div>

              <div className="space-y-1 min-w-0">
                <label
                  htmlFor="scan-challenge-id"
                  className="block text-[11px] font-mono text-slate-400"
                >
                  Challenge ID (auto-filled by QR)
                </label>
                <input
                  id="scan-challenge-id"
                  name="challengeId"
                  type="text"
                  value={challengeId}
                  onChange={(e) => {
                    setChallengeId(e.target.value);
                    if (e.target.value.trim()) {
                      setShortCode('');
                      setConfirmedChallengeId('');
                    }
                  }}
                  placeholder="chl_..."
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  enterKeyHint="done"
                  className="w-full min-w-0 min-h-[48px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 font-mono text-base text-slate-100 placeholder:text-xs placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none transition-colors duration-150"
                />
              </div>
            </div>
          </section>

          {loadingChallenge && (
            <div role="status" aria-live="polite" className="font-mono text-xs text-slate-400">
              Loading challenge details...
            </div>
          )}

          {activeChallenge && activeChallenge.purpose !== 'PAYMENT' && (
            <section className="rounded-2xl border border-cyan-800/60 bg-slate-900 p-3.5 sm:p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
                  {activeChallenge.purpose === 'ESCROW_ACTION'
                    ? `Escrow ${activeChallenge.escrow?.action || 'Action'} Request`
                    : 'SoloHost Desktop Login Request'}
                </span>
                <span className="shrink-0 rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-amber-300">
                  {activeChallenge.status}
                </span>
              </div>

              {activeChallenge.nodeId && (
                <div className="font-mono text-[11px] text-slate-300 break-all">
                  Node: <span className="text-slate-100">{activeChallenge.nodeId}</span>
                </div>
              )}
              {activeChallenge.shortCode && (
                <div className="font-mono text-[11px] text-slate-400">
                  Code: <span className="text-amber-300 font-semibold">{activeChallenge.shortCode}</span>
                </div>
              )}

              {activeChallenge.purpose === 'ESCROW_ACTION' && activeChallenge.escrow && (
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 space-y-1 font-mono text-[11px]">
                  <div className="text-slate-300 break-all">
                    Escrow: <span className="text-slate-100">{activeChallenge.escrow.escrowId}</span>
                  </div>
                  <div className="text-slate-300">
                    Action: <span className="text-amber-300 font-semibold">{activeChallenge.escrow.action}</span>
                  </div>
                  {activeChallenge.escrow.amountStroops && (
                    <div className="text-slate-400 tabular-nums">
                      Amount:{' '}
                      <span className="text-emerald-300">
                        {formatStroopsToPi(activeChallenge.escrow.amountStroops) ||
                          `${activeChallenge.escrow.amountStroops} stroops`}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </section>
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
                disabled={signingIn || submitting || isAlreadyConfirmed || isWanOffline}
                onClick={() => handlePiPaymentChallenge(activeChallenge)}
                className="w-full min-h-[48px] rounded-xl bg-amber-500 px-4 py-3 font-mono text-xs font-semibold uppercase tracking-wider text-slate-950 hover:bg-amber-400 disabled:opacity-40 transition-colors duration-150 cursor-pointer disabled:cursor-not-allowed shrink-0 whitespace-nowrap"
              >
                {isWanOffline
                  ? 'WAN_REQUIRED · Pi Wallet Offline'
                  : signingIn
                  ? 'Processing Pi Wallet...'
                  : isAlreadyConfirmed
                  ? 'Payment Confirmed'
                  : `Pay ${activeChallenge?.payment?.amountPi ?? ''} Pi with Pi Wallet`}
              </button>
            </div>
          ) : (
            <button
              type="submit"
              disabled={submitting || !pioneer || challengeTerminalStatus || isAlreadyConfirmed}
              className="w-full min-h-[48px] rounded-xl bg-emerald-500 px-4 py-3 font-mono text-xs font-semibold uppercase tracking-wider text-slate-950 disabled:opacity-40 hover:bg-emerald-400 transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
            >
              {submitting
                ? 'Confirming on SoloHost...'
                : isAlreadyConfirmed
                ? 'Approved on SoloHost'
                : activeChallenge?.purpose === 'ESCROW_ACTION'
                ? `Approve Escrow ${activeChallenge?.escrow?.action || 'Action'}`
                : 'Approve on SoloHost'}
            </button>
          )}

          {(isAlreadyConfirmed || challengeTerminalStatus) && (
            <button
              type="button"
              onClick={handleResetChallenge}
              className="w-full min-h-11 rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 font-mono text-xs font-semibold text-slate-200 hover:border-slate-600 transition-colors duration-150 cursor-pointer"
            >
              Scan or Enter Another Challenge
            </button>
          )}
        </form>

        {statusMsg && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-emerald-800/70 bg-emerald-950/40 p-3 text-xs text-emerald-200 break-all"
          >
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div role="status" aria-live="polite">
            {isFrozenSignInError(errorMsg) ? (
              <FrozenRecoveryCallout errorCode={errorMsg} />
            ) : (
              <div className="rounded-xl border border-rose-800/70 bg-rose-950/40 p-3 text-xs text-rose-200 break-all">
                {errorMsg}
              </div>
            )}
          </div>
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
