'use client';

import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Fingerprint,
  Globe,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { ApprovedChallengeResult } from '@/components/auth/SoloHostQrModal';
import {
  FrozenRecoveryCallout,
  isFrozenSignInError,
} from '@/components/auth/FrozenRecoveryCallout';
import { getWebAuthnEnvironmentStatus } from '@/app/utils/webauthSupport';
import { useMarketplaceMode } from '@/hooks/useMarketplaceMode';

interface SoloHostLoginGateProps {
  nodeId?: string;
  onApproved: (result: ApprovedChallengeResult) => void;
}

interface PasskeyEnvAvailability {
  checked: boolean;
  supported: boolean;
  reason?: string;
}

interface ServerPasskeyOptions {
  challenge: string;
  rpId: string;
  allowCredentials?: unknown[];
  userVerification?: UserVerificationRequirement;
  timeout?: number;
}

function base64UrlToUint8Array(base64Url: string): Uint8Array {
  const normalized = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  const padded =
    normalized.length % 4 === 0
      ? normalized
      : normalized + '='.repeat(4 - (normalized.length % 4));
  const binary = window.atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bufferToBase64Url(buf: ArrayBuffer | null | undefined): string {
  if (!buf) return '';
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window
    .btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function detectPasskeyOriginSupport(): PasskeyEnvAvailability {
  if (typeof window === 'undefined') {
    return { checked: false, supported: false };
  }

  const protocol = window.location.protocol;
  const host = window.location.hostname.toLowerCase();
  const isLocalhost =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '[::1]';
  const isAllowedOrigin = protocol === 'https:' || isLocalhost;

  if (!isAllowedOrigin) {
    return {
      checked: true,
      supported: false,
      reason:
        'Passkey unlock requires https:// (e.g., solohost.pinet.com) or http://localhost. On LAN HTTP, scan the QR code above with Pi Browser.',
    };
  }

  const webAuthnEnv = getWebAuthnEnvironmentStatus();
  if (!webAuthnEnv.supported) {
    return {
      checked: true,
      supported: false,
      reason:
        webAuthnEnv.reason ||
        'WebAuthn passkeys are unavailable in this browser/WebView. Scan the QR code above with Pi Browser.',
    };
  }

  return { checked: true, supported: true };
}

export function SoloHostLoginGate({
  nodeId,
  onApproved,
}: SoloHostLoginGateProps) {
  const {
    solohostMode,
    wanAvailable: runtimeWanAvailable,
    lanOrigin: runtimeLanOrigin,
    publicOrigin: runtimePublicOrigin,
    runtimeLoaded,
    refreshMode,
  } = useMarketplaceMode();

  const [challengeId, setChallengeId] = useState<string>('');
  const [shortCode, setShortCode] = useState<string>('');
  const [scanUrl, setScanUrl] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [status, setStatus] = useState<string>('MINTING');
  const [error, setError] = useState<string>('');
  const [minting, setMinting] = useState<boolean>(false);
  const [originKind, setOriginKind] = useState<'PUBLIC' | 'LAN' | 'FALLBACK' | null>(null);
  const [challengeLanOrigin, setChallengeLanOrigin] = useState<string | null>(null);
  const [challengePublicOrigin, setChallengePublicOrigin] = useState<string | null>(null);
  const [challengeWanAvailable, setChallengeWanAvailable] = useState<boolean>(true);
  const [challengeMode, setChallengeMode] = useState<'hybrid' | 'lan_only' | 'remote' | null>(null);
  const [warningCode, setWarningCode] = useState<string | null>(null);
  const [warningMessage, setWarningMessage] = useState<string | null>(null);

  const effectiveMode = challengeMode ?? solohostMode;
  const effectiveLanOrigin = challengeLanOrigin ?? runtimeLanOrigin;
  const effectivePublicOrigin = challengePublicOrigin ?? runtimePublicOrigin;
  const effectiveWanAvailable =
    challengeWanAvailable && (!runtimeLoaded || runtimeWanAvailable) && effectiveMode !== 'lan_only';

  const isWanBlocked =
    effectiveMode === 'lan_only' ||
    !effectiveWanAvailable ||
    (originKind === 'FALLBACK' && !effectivePublicOrigin && !effectiveLanOrigin);
  const isLanFallbackOnly =
    !isWanBlocked &&
    (warningCode === 'WAN_REQUIRED' || !effectivePublicOrigin) &&
    Boolean(effectiveLanOrigin);

  const [passkeyEnv, setPasskeyEnv] = useState<PasskeyEnvAvailability>({
    checked: false,
    supported: false,
  });
  const [passkeyBusy, setPasskeyBusy] = useState<boolean>(false);
  const [passkeyError, setPasskeyError] = useState<string>('');
  const [passkeyStatus, setPasskeyStatus] = useState<string>('');

  useEffect(() => {
    setPasskeyEnv(detectPasskeyOriginSupport());
  }, []);

  const createChallenge = useCallback(async () => {
    setError('');
    setMinting(true);
    setStatus('MINTING');
    setQrDataUrl('');

    try {
      const res = await fetch('/api/auth/challenge', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          purpose: 'LOGIN',
          ...(nodeId ? { nodeId } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success || !data?.challengeId || !data?.qrPayload) {
        throw new Error(data?.error || 'CHALLENGE_CREATE_FAILED');
      }

      const nextMode =
        data.mode === 'lan_only' || data.mode === 'remote' || data.mode === 'hybrid'
          ? data.mode
          : null;
      const nextOriginKind =
        data.originKind === 'PUBLIC' || data.originKind === 'LAN' || data.originKind === 'FALLBACK'
          ? data.originKind
          : null;
      const nextLanOrigin = typeof data.lanOrigin === 'string' ? data.lanOrigin : null;
      const nextPublicOrigin = typeof data.publicOrigin === 'string' ? data.publicOrigin : null;
      const nextWanAvailable = data.wanAvailable !== false;
      const nextWarningCode = typeof data.warningCode === 'string' ? data.warningCode : null;
      const nextWarningMessage =
        typeof data.warningMessage === 'string' ? data.warningMessage : null;

      setChallengeId(data.challengeId);
      setShortCode(data.shortCode || '');
      setScanUrl(data.qrPayload);
      setChallengeMode(nextMode);
      setOriginKind(nextOriginKind);
      setChallengeLanOrigin(nextLanOrigin);
      setChallengePublicOrigin(nextPublicOrigin);
      setChallengeWanAvailable(nextWanAvailable);
      setWarningCode(nextWarningCode);
      setWarningMessage(nextWarningMessage);

      const blockedOffline =
        !nextWanAvailable ||
        nextMode === 'lan_only' ||
        (nextOriginKind === 'FALLBACK' && !nextPublicOrigin && !nextLanOrigin);

      if (blockedOffline) {
        setStatus('WAN_REQUIRED');
        return;
      }

      setStatus(data.status || 'PENDING');

      const imageUrl = await QRCode.toDataURL(data.qrPayload, {
        width: 240,
        margin: 2,
      });
      setQrDataUrl(imageUrl);
    } catch (err: unknown) {
      setStatus('ERROR');
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to generate SoloHost QR challenge'
      );
    } finally {
      setMinting(false);
    }
  }, [nodeId]);

  useEffect(() => {
    void createChallenge();
  }, [createChallenge]);

  useEffect(() => {
    if (!challengeId || status !== 'PENDING' || isWanBlocked) return;

    let cancelled = false;
    const interval = window.setInterval(async () => {
      try {
        const res = await fetch(
          `/api/auth/challenge?id=${encodeURIComponent(challengeId)}`,
          {
            cache: 'no-store',
            credentials: 'include',
          }
        );
        const data = await res.json().catch(() => ({}));
        if (cancelled || !res.ok || !data?.success) return;

        if (data.status === 'APPROVED' || data.status === 'CONSUMED') {
          setStatus(data.status);
          window.clearInterval(interval);
          if (data.pioneer?.uid) {
            onApproved({
              purpose: data.purpose || 'LOGIN',
              pioneer: data.pioneer,
            });
          }
        } else if (data.status === 'EXPIRED' || data.status === 'REJECTED') {
          setStatus(data.status);
          if (typeof data.errorMessage === 'string' && data.errorMessage.trim()) {
            setError(data.errorMessage.trim());
          }
          window.clearInterval(interval);
        }
      } catch {
        // Keep polling across transient local/tunnel hiccups
      }
    }, 2000);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [challengeId, status, onApproved]);

  const handlePasskeyUnlock = useCallback(async () => {
    setPasskeyError('');
    setPasskeyStatus('');

    const env = detectPasskeyOriginSupport();
    setPasskeyEnv(env);
    if (!env.supported) {
      setPasskeyError(
        env.reason ||
          'Passkey unlock is unavailable here. Scan the QR code above with Pi Browser.'
      );
      return;
    }

    setPasskeyBusy(true);
    setPasskeyStatus('Requesting SoloHost passkey challenge...');

    let serverRpId: string | undefined;

    try {
      // 1. Obtain server-generated WebAuthn challenge & RP ID
      let publicKeyOptions: PublicKeyCredentialRequestOptions;
      try {
        const optRes = await fetch('/api/auth/passkey/verify', {
          method: 'GET',
          cache: 'no-store',
          credentials: 'include',
        });
        const optData = (await optRes.json().catch(() => null)) as {
          success?: boolean;
          options?: ServerPasskeyOptions;
        } | null;

        if (optRes.ok && optData?.success && optData.options?.challenge) {
          serverRpId = optData.options.rpId;
          const pkc = window.PublicKeyCredential as unknown as {
            parseRequestOptionsFromJSON?: (
              opts: ServerPasskeyOptions
            ) => PublicKeyCredentialRequestOptions;
          };
          if (typeof pkc?.parseRequestOptionsFromJSON === 'function') {
            publicKeyOptions = pkc.parseRequestOptionsFromJSON(optData.options);
          } else {
            publicKeyOptions = {
              challenge: base64UrlToUint8Array(
                optData.options.challenge
              ) as unknown as BufferSource,
              rpId: optData.options.rpId,
              allowCredentials: [],
              userVerification: optData.options.userVerification || 'preferred',
              timeout: optData.options.timeout || 25000,
            };
          }
        } else {
          const fallbackChallenge = new Uint8Array(32);
          window.crypto.getRandomValues(fallbackChallenge);
          publicKeyOptions = {
            challenge: fallbackChallenge,
            userVerification: 'preferred',
            timeout: 25000,
          };
        }
      } catch {
        const fallbackChallenge = new Uint8Array(32);
        window.crypto.getRandomValues(fallbackChallenge);
        publicKeyOptions = {
          challenge: fallbackChallenge,
          userVerification: 'preferred',
          timeout: 25000,
        };
      }

      // 2. Prompt device authenticator via native WebAuthn API
      setPasskeyStatus('Confirm with your device passkey (biometrics / PIN)...');
      let assertion: PublicKeyCredential | null = null;
      try {
        assertion = (await navigator.credentials.get({
          publicKey: publicKeyOptions,
        })) as PublicKeyCredential | null;
      } catch (webAuthnErr: unknown) {
        const errName =
          webAuthnErr instanceof Error ? webAuthnErr.name : '';
        const errMessage =
          webAuthnErr instanceof Error ? webAuthnErr.message : '';
        if (errName === 'NotAllowedError' || errName === 'AbortError') {
          setPasskeyError(
            'Passkey prompt was cancelled or timed out. Try again or scan the QR code above with Pi Browser.'
          );
          return;
        }
        if (
          errName === 'SecurityError' ||
          errName === 'NotSupportedError' ||
          errMessage.toLowerCase().includes('permissions policy')
        ) {
          setPasskeyEnv({
            checked: true,
            supported: false,
            reason:
              'This browser/WebView or origin blocks WebAuthn passkeys. Scan the QR code above with Pi Browser.',
          });
          setPasskeyError(
            'WebAuthn passkeys are blocked in this WebView or origin. Use the QR code above with Pi Browser.'
          );
          return;
        }
        throw webAuthnErr;
      }

      if (!assertion?.id) {
        setPasskeyError(
          'No passkey credential returned. Scan the QR code above with Pi Browser.'
        );
        return;
      }

      // 3. Serialize assertion response and verify strictly on SoloHost server
      const assertionWithJson = assertion as PublicKeyCredential & {
        toJSON?: () => {
          id?: string;
          rawId?: string;
          response?: {
            clientDataJSON?: string;
            authenticatorData?: string;
            signature?: string;
            userHandle?: string | null;
          };
        };
      };
      const assertionResp = assertion.response as AuthenticatorAssertionResponse;
      const encoded =
        typeof assertionWithJson.toJSON === 'function'
          ? assertionWithJson.toJSON()
          : {
              id: assertion.id,
              rawId: bufferToBase64Url(assertion.rawId),
              response: {
                clientDataJSON: bufferToBase64Url(assertionResp.clientDataJSON),
                authenticatorData: bufferToBase64Url(
                  assertionResp.authenticatorData
                ),
                signature: bufferToBase64Url(assertionResp.signature),
                userHandle: assertionResp.userHandle
                  ? bufferToBase64Url(assertionResp.userHandle)
                  : null,
              },
            };

      const credentialId = (encoded.id || assertion.id).trim();
      setPasskeyStatus('Verifying passkey standing on SoloHost...');

      const verifyRes = await fetch('/api/auth/passkey/verify', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          credentialId,
          id: credentialId,
          response: encoded.response,
        }),
      });

      const verifyData = (await verifyRes.json().catch(() => ({}))) as {
        success?: boolean;
        code?: string;
        error?: string;
        isFrozen?: boolean;
        pioneer?: ApprovedChallengeResult['pioneer'];
      };

      if (verifyRes.status === 404) {
        // Notify browser password manager when credential is unknown on this SoloHost node
        const pkcSignal = window.PublicKeyCredential as unknown as {
          signalUnknownCredential?: (opts: {
            rpId: string;
            credentialId: string;
          }) => Promise<void>;
        };
        if (
          serverRpId &&
          typeof pkcSignal?.signalUnknownCredential === 'function'
        ) {
          void pkcSignal
            .signalUnknownCredential({
              rpId: serverRpId,
              credentialId,
            })
            .catch(() => {});
        }
        setPasskeyError(
          'PASSKEY_NOT_FOUND: This passkey is not bound on this SoloHost node. Scan the QR code above with Pi Browser to sign in and bind a passkey.'
        );
        return;
      }

      if (verifyRes.status === 403) {
        const code =
          verifyData?.code ||
          verifyData?.error ||
          (verifyData?.isFrozen ? 'NODE_FROZEN' : 'NODE_SANCTIONED');
        setPasskeyError(code);
        return;
      }

      if (!verifyRes.ok || !verifyData?.success || !verifyData?.pioneer?.uid) {
        setPasskeyError(
          verifyData?.error ||
            verifyData?.code ||
            'Passkey verification failed on SoloHost. Scan the QR code above with Pi Browser.'
        );
        return;
      }

      setStatus('APPROVED');
      setPasskeyStatus('Passkey verified! Opening Bazaar Republic...');
      onApproved({
        purpose: 'LOGIN',
        pioneer: verifyData.pioneer,
      });
    } catch (err: unknown) {
      setPasskeyError(
        err instanceof Error
          ? err.message
          : 'Passkey sign-in failed. Use the QR code above with Pi Browser.'
      );
    } finally {
      setPasskeyBusy(false);
    }
  }, [onApproved]);

  const statusTone =
    status === 'APPROVED' || status === 'CONSUMED'
      ? 'border-emerald-800/70 bg-emerald-950/60 text-emerald-300'
      : status === 'EXPIRED' || status === 'REJECTED' || status === 'ERROR'
      ? 'border-rose-800/70 bg-rose-950/60 text-rose-300'
      : 'border-amber-800/70 bg-amber-950/60 text-amber-300';

  return (
    <section
      aria-labelledby="solohost-login-gate-heading"
      className="w-full rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4"
    >
      <header className="space-y-2 border-b border-slate-800 pb-4">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-md border border-emerald-800/70 bg-emerald-950/50 px-2.5 py-1 text-[11px] font-mono font-semibold text-emerald-300 shrink-0 whitespace-nowrap">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span>SoloHost QR Login Gate</span>
          </div>
          <span
            role="status"
            aria-live="polite"
            className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${statusTone}`}
          >
            {status}
          </span>
        </div>

        <h1
          id="solohost-login-gate-heading"
          className="text-lg font-semibold text-slate-50 tracking-tight"
        >
          Authorize Operator via Pi Browser
        </h1>
        <p className="text-xs text-slate-400 leading-relaxed">
          Scan this QR code with Pi Browser on your phone (or open{' '}
          <span className="font-mono text-slate-200">/scan</span> and enter the
          6-character code) to mint your verified SoloHost session.
        </p>
      </header>

      {isWanBlocked ? (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-amber-700/70 bg-amber-950/35 p-4 space-y-3 text-xs"
        >
          <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-amber-300">
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>WAN_REQUIRED · Pi Sign-In Offline</span>
          </div>
          <p className="text-amber-100/90 leading-relaxed">
            {warningMessage ||
              'Pi Sign-In requires an active internet connection and HTTPS public origin (SOLOHOST_PUBLIC_URL). Local store LAN operations and local device passkeys remain available.'}
          </p>
          {effectiveLanOrigin && (
            <div className="rounded-lg border border-slate-800 bg-slate-950/80 px-3 py-2 font-mono text-[10px] text-emerald-300 break-all">
              Store LAN Active: {effectiveLanOrigin}
            </div>
          )}
          <button
            type="button"
            disabled={minting}
            onClick={() => {
              refreshMode();
              void createChallenge();
            }}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 px-3 py-2 font-mono text-xs font-semibold text-slate-950 transition-colors duration-150 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5 shrink-0" />
            <span>Check Internet &amp; Retry</span>
          </button>
        </div>
      ) : (
        <>
          {isLanFallbackOnly && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-amber-800/70 bg-amber-950/30 p-3 flex items-start gap-2 text-[11px] text-amber-200 leading-snug"
            >
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
              <div className="min-w-0 space-y-1">
                <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                  WAN_REQUIRED · No Public HTTPS Origin Configured
                </div>
                <p className="text-amber-100/85">
                  {warningMessage ||
                    'Remote Pi Sign-In requires HTTPS (SOLOHOST_PUBLIC_URL). Using local store Wi-Fi origin below.'}
                </p>
              </div>
            </div>
          )}

          <div className="flex flex-col items-center justify-center rounded-xl bg-white p-4 border border-slate-800">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt="SoloHost Operator Login QR Code"
                className="w-full max-w-[220px] aspect-square object-contain"
              />
            ) : (
              <div className="flex w-full max-w-[220px] aspect-square flex-col items-center justify-center gap-2 font-mono text-xs text-slate-600">
                {minting ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin motion-reduce:animate-none text-slate-700" />
                    <span>Minting challenge...</span>
                  </>
                ) : (
                  <span>{error ? 'QR Unavailable' : 'Generating QR...'}</span>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-3">
            <div className="min-w-0">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                6-Character Fallback Code
              </div>
              <div className="text-[11px] text-slate-500">
                Enter on Pi Browser /scan if camera is unavailable
              </div>
            </div>
            <span className="font-mono text-lg font-bold tracking-[0.2em] text-amber-300 tabular-nums shrink-0">
              {shortCode || '------'}
            </span>
          </div>

          {(challengeId || scanUrl) && (
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1 font-mono text-[10px] text-slate-400">
              {originKind && (
                <div className="flex items-center gap-1.5 pb-0.5">
                  {originKind === 'PUBLIC' ? (
                    <span className="inline-flex items-center gap-1 rounded border border-cyan-800/70 bg-cyan-950/60 px-1.5 py-0.5 text-cyan-300">
                      <Globe className="h-3 w-3" />
                      <span>HTTPS Public Origin</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded border border-emerald-800/70 bg-emerald-950/60 px-1.5 py-0.5 text-emerald-300">
                      <Wifi className="h-3 w-3" />
                      <span>Store LAN Wi-Fi</span>
                    </span>
                  )}
                </div>
              )}
              {challengeId && (
                <div className="min-w-0 break-all">
                  <span className="text-slate-500">Challenge: </span>
                  <span className="text-slate-300">{challengeId}</span>
                </div>
              )}
              {scanUrl && (
                <div className="min-w-0 break-all" title={scanUrl}>
                  <span className="text-slate-500">Target: </span>
                  <span className="text-cyan-300">{scanUrl}</span>
                </div>
              )}
            </div>
          )}
        </>
      )}

      <div className="flex items-center justify-between gap-2 pt-1">
        <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 min-w-0">
          <Smartphone className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
          <span className="truncate">
            {status === 'PENDING'
              ? 'Waiting for Pi Browser confirmation...'
              : status === 'CONSUMED' || status === 'APPROVED'
              ? 'Verified! Opening Bazaar Republic...'
              : status === 'EXPIRED'
              ? 'Challenge expired after 3 minutes.'
              : status === 'REJECTED'
              ? 'Authorization rejected by SoloHost.'
              : 'Preparing SoloHost bridge...'}
          </span>
        </div>

        <button
          type="button"
          disabled={minting}
          onClick={() => void createChallenge()}
          className="shrink-0 whitespace-nowrap min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 hover:border-slate-600 disabled:opacity-50 px-3 py-2 font-mono text-xs font-semibold text-slate-100 transition-colors duration-150 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5 shrink-0" />
          <span>
            {status === 'EXPIRED' || status === 'REJECTED' || error
              ? 'Regenerate QR'
              : 'New QR'}
          </span>
        </button>
      </div>

      {error && (
        <div role="status" aria-live="polite">
          {isFrozenSignInError(error) ? (
            <FrozenRecoveryCallout errorCode={error} />
          ) : (
            <div className="rounded-xl border border-rose-800/70 bg-rose-950/40 p-3 text-xs text-rose-200 break-words">
              {error}
            </div>
          )}
        </div>
      )}

      {/* Returning Operator Passkey Unlock (secondary option alongside primary QR LOGIN flow) */}
      <div className="border-t border-slate-800 pt-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Returning Operator · Device Passkey
          </span>
          {passkeyEnv.checked && (
            <span
              className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                passkeyEnv.supported
                  ? 'border-emerald-800/70 bg-emerald-950/50 text-emerald-300'
                  : 'border-slate-700 bg-slate-950 text-slate-400'
              }`}
            >
              {passkeyEnv.supported ? 'Ready' : 'QR Fallback'}
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={passkeyBusy || (passkeyEnv.checked && !passkeyEnv.supported)}
          onClick={() => void handlePasskeyUnlock()}
          className="w-full min-h-[48px] rounded-xl border border-emerald-700/80 bg-emerald-950/50 hover:bg-emerald-900/50 disabled:border-slate-800 disabled:bg-slate-950 disabled:text-slate-500 text-emerald-200 font-mono text-xs font-semibold uppercase tracking-wider px-4 py-3 flex items-center justify-center gap-2 transition-colors duration-150 cursor-pointer disabled:cursor-not-allowed shrink-0 whitespace-nowrap"
        >
          {passkeyBusy ? (
            <>
              <Loader2 className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" />
              <span>Verifying Passkey...</span>
            </>
          ) : (
            <>
              <Fingerprint className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>Unlock with Passkey</span>
            </>
          )}
        </button>

        {passkeyEnv.checked && !passkeyEnv.supported && passkeyEnv.reason && (
          <div className="rounded-xl border border-amber-800/60 bg-amber-950/25 p-2.5 flex items-start gap-2 text-[11px] text-amber-200/90 leading-snug">
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
            <span className="min-w-0">{passkeyEnv.reason}</span>
          </div>
        )}

        {passkeyStatus && !passkeyError && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-cyan-800/70 bg-slate-950 p-2.5 text-[11px] font-mono text-cyan-200"
          >
            {passkeyStatus}
          </div>
        )}

        {passkeyError && (
          <div role="status" aria-live="polite">
            {isFrozenSignInError(passkeyError) ? (
              <FrozenRecoveryCallout errorCode={passkeyError} />
            ) : (
              <div className="rounded-xl border border-rose-800/70 bg-rose-950/40 p-2.5 text-xs text-rose-200 break-words">
                {passkeyError}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-3 flex items-start gap-2.5 text-[11px] text-slate-400">
        <QrCode className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
        <p className="leading-relaxed">
          Authority is verified exclusively by SoloHost (
          <span className="font-mono text-slate-300">web-1 + bzr-db</span>)
          against Pi Platform{' '}
          <span className="font-mono text-slate-300">/v2/me</span> or your bound{' '}
          <span className="font-mono text-slate-300">PasskeyCredential</span>{' '}
          and MongoDB PioneerNode standing.
        </p>
      </div>
    </section>
  );
}
