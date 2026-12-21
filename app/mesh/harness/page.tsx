// Location: app/mesh/harness/page.tsx
'use client';

import React, { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  ShieldCheck,
  KeyRound,
  RefreshCw,
  CheckCircle2,
  Terminal,
  Smartphone,
  Info,
  ArrowRight,
  ShieldAlert,
  Lock,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import PioneerAuthGate from '@/app/components/PioneerAuthGate';
import {
  getWebAuthnEnvironmentStatus,
  isWebAuthnPolicyOrFrameError,
  type WebAuthnEnvironmentStatus,
} from '@/app/utils/webauthSupport';

interface LogEntry {
  timestamp: string;
  message: string;
  type: 'info' | 'success' | 'warn' | 'error';
}

function bufferToBase64Url(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export default function MeshHarnessPage() {
  const router = useRouter();
  const { pioneer } = useAuth();

  const [envStatus, setEnvStatus] = useState<WebAuthnEnvironmentStatus>({
    supported: false,
    isEmbeddedFrame: false,
    isSecureContext: false,
    origin: '',
    hostname: '',
    code: 'SSR',
  });
  const [logs, setLogs] = useState<LogEntry[]>([
    {
      timestamp: new Date().toLocaleTimeString(),
      message: 'Awaiting Knox WebAuthn harness check...',
      type: 'info',
    },
  ]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [passkeyBound, setPasskeyBound] = useState(false);
  const [boundKeyId, setBoundKeyId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const logContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const status = getWebAuthnEnvironmentStatus('create');
    setEnvStatus(status);
    setLogs([
      {
        timestamp: new Date().toLocaleTimeString(),
        message: status.supported
          ? `Secure context verified (${status.origin}). Knox / WebAuthn ready.`
          : `WebAuthn gated (${status.code}): ${status.reason || 'Requires HTTPS or localhost.'}`,
        type: status.supported ? 'success' : 'warn',
      },
    ]);
  }, []);

  useEffect(() => {
    if (logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [logs]);

  const addLog = (
    message: string,
    type: 'info' | 'success' | 'warn' | 'error' = 'info'
  ) => {
    const timestamp = new Date().toLocaleTimeString();
    setLogs((prev) => [...prev, { timestamp, message, type }]);
  };

  const handleRegisterPasskey = async () => {
    setErrorMessage(null);
    setPasskeyBound(false);
    setBoundKeyId(null);

    const status = getWebAuthnEnvironmentStatus('create');
    setEnvStatus(status);

    if (!status.supported) {
      const reason =
        status.reason ||
        'WebAuthn requires HTTPS or localhost. Open the HTTPS tunnel URL in Pi Browser.';
      setErrorMessage(reason);
      addLog(`Blocked (${status.code}): ${reason}`, 'error');
      return;
    }

    const activeUid =
      (pioneer?.uid || '').trim() ||
      (typeof window !== 'undefined'
        ? (window.localStorage.getItem('mesh_pioneer_uid') || '').trim()
        : '');

    if (!activeUid) {
      const msg =
        'Sign in with Pi Browser first before binding a device biometric passkey.';
      setErrorMessage(msg);
      addLog(msg, 'warn');
      return;
    }

    setIsProcessing(true);
    addLog('Starting FIDO2 / Samsung Knox passkey enrollment (no private keys requested)...', 'info');

    try {
      const pioneerUsername = (pioneer?.username || activeUid).trim();
      const challenge = new Uint8Array(32);
      window.crypto.getRandomValues(challenge);

      const creationOptions: PublicKeyCredentialCreationOptions = {
        challenge,
        rp: {
          name: 'Project Bazaar MESH L2',
          id: window.location.hostname,
        },
        user: {
          id: new TextEncoder().encode(activeUid),
          name: pioneerUsername,
          displayName: `Pioneer ${pioneerUsername}`,
        },
        pubKeyCredParams: [
          { alg: -7, type: 'public-key' },   // ES256 (Samsung Knox / WebAuthn)
          { alg: -257, type: 'public-key' }, // RS256 fallback
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'preferred',
          residentKey: 'preferred',
        },
        timeout: 60000,
        attestation: 'none',
      };

      addLog('Prompting hardware biometric enclave (navigator.credentials.create)...', 'info');
      const credential = (await navigator.credentials.create({
        publicKey: creationOptions,
      })) as PublicKeyCredential | null;

      if (!credential) {
        throw new Error('Passkey registration was cancelled on the device.');
      }

      const attestation = credential.response as AuthenticatorAttestationResponse;
      const rawPubKey =
        typeof attestation.getPublicKey === 'function'
          ? attestation.getPublicKey()
          : null;
      if (!rawPubKey) {
        throw new Error(
          'Browser returned attestation without SPKI public key. Retry in Pi Browser on HTTPS.'
        );
      }

      const credentialId = credential.id || bufferToBase64Url(credential.rawId);
      const publicKey = bufferToBase64Url(rawPubKey);
      const transports =
        typeof attestation.getTransports === 'function'
          ? attestation.getTransports()
          : ['internal'];

      addLog('Syncing SPKI public key to /api/auth/passkey/register...', 'info');
      const syncRes = await fetch('/api/auth/passkey/register', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'x-pioneer-uid': activeUid,
        },
        body: JSON.stringify({
          pioneerUid: activeUid,
          credentialId,
          publicKey,
          transports,
        }),
      });

      const syncData = await syncRes.json().catch(() => ({}));
      if (!syncRes.ok || !syncData?.success) {
        throw new Error(
          syncData?.error || `Registry rejected passkey (HTTP ${syncRes.status}).`
        );
      }

      const persistedId = String(syncData.credentialId || credentialId);
      window.localStorage.setItem('mesh_passkey_id', persistedId);
      window.localStorage.setItem('mesh_pioneer_uid', activeUid);

      setPasskeyBound(true);
      setBoundKeyId(persistedId);
      addLog(`Passkey bound & persisted cleanly. ID: ${persistedId}`, 'success');
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Passkey registration failed.';
      const isPolicyOrFrame = isWebAuthnPolicyOrFrameError(err);
      const friendly = isPolicyOrFrame
        ? 'Embedded frame blocks passkey creation. Open the direct HTTPS URL top-level in Pi Browser.'
        : msg;
      if (isPolicyOrFrame) {
        setEnvStatus((prev) => ({
          ...prev,
          supported: false,
          code: 'POLICY_BLOCKED',
          reason: friendly,
        }));
      }
      setErrorMessage(friendly);
      addLog(`Registration blocked: ${friendly}`, 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <PioneerAuthGate>
      <div className="min-h-screen w-full bg-neutral-950 text-neutral-100 px-3 py-3 sm:p-4 font-sans pb-[calc(6rem+env(safe-area-inset-bottom))] overflow-x-hidden">
        <div className="w-full min-w-0 max-w-[384px] mx-auto space-y-3 font-mono">
          {/* HEADER BAR */}
          <header className="flex items-center justify-between gap-2 pt-1">
            <Link
              href="/academy"
              className="shrink-0 whitespace-nowrap min-h-11 px-3 py-2 bg-neutral-900 border border-neutral-800 rounded-xl text-neutral-300 hover:text-white transition inline-flex items-center gap-1.5 text-xs"
            >
              <ArrowLeft size={14} className="shrink-0" />
              <span>Academy</span>
            </Link>
            <span className="shrink-0 whitespace-nowrap text-[10px] bg-indigo-950 text-indigo-300 border border-indigo-800 px-2.5 py-1 rounded-lg font-bold uppercase tracking-wider inline-flex items-center gap-1">
              <ShieldCheck size={11} className="shrink-0" />
              <span>Knox FIDO2</span>
            </span>
          </header>

          {/* SECURE CONTEXT & WEBAUTHN READINESS CARD */}
          <section
            aria-label="WebAuthn Secure Context Status"
            className={`rounded-2xl border p-3 space-y-1.5 text-[11px] ${
              envStatus.supported
                ? 'bg-emerald-950/30 border-emerald-800/70 text-emerald-200'
                : 'bg-amber-950/35 border-amber-800/70 text-amber-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="font-bold flex items-center gap-1.5 min-w-0">
                {envStatus.supported ? (
                  <Lock size={13} className="shrink-0 text-emerald-400" />
                ) : (
                  <ShieldAlert size={13} className="shrink-0 text-amber-400" />
                )}
                <span className="truncate">
                  {envStatus.supported
                    ? 'Secure Context (HTTPS / Localhost)'
                    : envStatus.isEmbeddedFrame
                      ? 'Embedded Frame Blocks WebAuthn'
                      : envStatus.isSecureContext
                        ? 'WebAuthn Unavailable in Context'
                        : 'Insecure Plain HTTP Origin'}
                </span>
              </span>
              <span className="shrink-0 whitespace-nowrap px-2 py-0.5 rounded border border-current/30 text-[10px] font-bold">
                {envStatus.code}
              </span>
            </div>
            {envStatus.origin && (
              <p className="text-[10px] text-neutral-300 break-all">
                Origin: {envStatus.origin}
              </p>
            )}
            {!envStatus.supported && envStatus.reason && (
              <p className="text-[11px] leading-snug break-words text-amber-100/90">
                {envStatus.reason}
              </p>
            )}
          </section>

          {/* HERO CTA BLOCK */}
          <section className="bg-neutral-900 border border-neutral-800 rounded-2xl p-3.5 shadow-xl space-y-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2 shrink-0 bg-indigo-950 border border-indigo-800 rounded-xl text-indigo-400">
                <Smartphone size={18} />
              </div>
              <div className="min-w-0">
                <h1 className="text-sm font-bold text-white font-sans truncate">
                  S23 Knox Passkey Harness
                </h1>
                <p className="text-[10px] text-neutral-400 truncate">
                  Hardware Enclave (ES256) · Zero Passphrases
                </p>
              </div>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="rounded-xl border border-rose-800/70 bg-rose-950/40 p-2.5 text-[11px] text-rose-200 break-words leading-snug"
              >
                {errorMessage}
              </div>
            )}

            <button
              type="button"
              onClick={handleRegisterPasskey}
              disabled={isProcessing || !envStatus.supported}
              className="w-full min-h-11 py-3 px-3 bg-indigo-600 hover:bg-indigo-500 font-bold rounded-xl text-white text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition border border-indigo-400/30 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
            >
              {isProcessing ? (
                <>
                  <RefreshCw size={14} className="shrink-0 animate-spin motion-reduce:animate-none text-amber-200" />
                  <span className="truncate">Registering Passkey...</span>
                </>
              ) : (
                <>
                  <KeyRound size={15} className="shrink-0" />
                  <span className="truncate">
                    {envStatus.supported
                      ? 'Bind Device Passkey'
                      : envStatus.isEmbeddedFrame
                        ? 'Unavailable in Embedded Frame'
                        : 'Requires HTTPS / Localhost'}
                  </span>
                </>
              )}
            </button>
          </section>

          {/* SUCCESS ANNOUNCEMENT */}
          {passkeyBound && (
            <section className="bg-emerald-950/40 border border-emerald-800 p-3.5 rounded-2xl space-y-2.5 text-xs text-emerald-300">
              <div className="flex items-center gap-1.5 font-bold text-emerald-400">
                <CheckCircle2 size={14} className="shrink-0" />
                <span>PASSKEY BOUND &amp; REGISTERED</span>
              </div>
              <div className="text-[10px] text-neutral-300 break-all">
                Key ID:{' '}
                <span className="text-emerald-200 font-bold">{boundKeyId}</span>
              </div>
              <button
                type="button"
                onClick={() => router.push('/mesh/escrow')}
                className="w-full min-h-11 py-2.5 px-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <span className="truncate">Open Escrow Dry-Run</span>
                <ArrowRight size={14} className="shrink-0" />
              </button>
            </section>
          )}

          {/* PROMPT NOTICE */}
          <div className="bg-neutral-900/60 border border-neutral-800/80 p-2.5 rounded-xl flex items-start gap-2 text-[10px] text-neutral-400">
            <Info size={14} className="text-amber-400 shrink-0 mt-0.5" />
            <p className="leading-snug min-w-0 break-words">
              Authenticate via <strong className="text-neutral-200">Samsung Pass / Knox</strong> or{' '}
              <strong className="text-neutral-200">Google Password Manager</strong>. Bazaar Republic never asks for wallet passphrases or private keys.
            </p>
          </div>

          {/* TERMINAL LOG PANEL */}
          <section className="bg-neutral-900 border border-neutral-800 rounded-2xl p-3 space-y-2 shadow-inner">
            <div className="flex justify-between items-center gap-2 pb-1 border-b border-neutral-800 text-[10px]">
              <span className="text-neutral-400 flex items-center gap-1 font-bold min-w-0 truncate">
                <Terminal size={12} className="text-cyan-400 shrink-0" />
                <span className="truncate">S23 TERMINAL LOG</span>
              </span>
              <span className="shrink-0 whitespace-nowrap text-neutral-500">
                {logs.length} entries
              </span>
            </div>

            <div
              ref={logContainerRef}
              className="max-h-44 overflow-y-auto overscroll-contain space-y-1.5 text-[10px] pr-1"
            >
              {logs.map((item, idx) => (
                <div
                  key={idx}
                  className={`leading-tight break-words ${
                    item.type === 'success'
                      ? 'text-emerald-400 font-bold'
                      : item.type === 'warn'
                      ? 'text-amber-400'
                      : item.type === 'error'
                      ? 'text-rose-400 font-bold'
                      : 'text-neutral-300'
                  }`}
                >
                  <span className="text-neutral-600 select-none">
                    [{item.timestamp}]{' '}
                  </span>
                  {item.message}
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </PioneerAuthGate>
  );
}
