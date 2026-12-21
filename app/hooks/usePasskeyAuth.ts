// Location: app/hooks/usePasskeyAuth.ts
'use client';

import { useEffect, useState } from 'react';
import {
  getWebAuthnEnvironmentStatus,
  isWebAuthnPolicyOrFrameError,
  type WebAuthnEnvironmentStatus,
} from '@/app/utils/webauthSupport';

function bufferToBase64Url(buf: ArrayBuffer | null | undefined): string {
  if (!buf) return '';
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function usePasskeyAuth() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [envStatus, setEnvStatus] = useState<WebAuthnEnvironmentStatus>(() => ({
    supported: false,
    isEmbeddedFrame: false,
    isSecureContext: false,
    origin: '',
    hostname: '',
    code: 'SSR',
  }));

  useEffect(() => {
    setEnvStatus(getWebAuthnEnvironmentStatus('create'));
  }, []);

  const registerPasskey = async (pioneerUid: string) => {
    setLoading(true);
    setError(null);

    try {
      const cleanUid = String(pioneerUid || '').trim();
      if (!cleanUid) {
        throw new Error('Authenticate with Pi Browser first before registering a passkey.');
      }

      const status = getWebAuthnEnvironmentStatus('create');
      setEnvStatus(status);
      if (!status.supported) {
        throw new Error(
          status.reason ||
            'WebAuthn passkeys are unavailable in this context. Open an HTTPS origin or localhost.'
        );
      }

      const challenge = new Uint8Array(32);
      window.crypto.getRandomValues(challenge);

      const publicKeyCredentialCreationOptions: PublicKeyCredentialCreationOptions = {
        challenge,
        rp: {
          name: 'Project Bazaar Republic',
          id: window.location.hostname,
        },
        user: {
          id: new TextEncoder().encode(cleanUid),
          name: cleanUid,
          displayName: `Pioneer Node (${cleanUid.slice(0, 8)})`,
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

      const credential = (await navigator.credentials.create({
        publicKey: publicKeyCredentialCreationOptions,
      })) as PublicKeyCredential | null;

      if (!credential) {
        throw new Error('Passkey creation was cancelled by the user.');
      }

      const credentialId = credential.id || bufferToBase64Url(credential.rawId);
      const response = credential.response as AuthenticatorAttestationResponse;
      const rawPubKey =
        typeof response.getPublicKey === 'function'
          ? response.getPublicKey()
          : null;
      const pubKeyBase64Url = rawPubKey
        ? bufferToBase64Url(rawPubKey)
        : bufferToBase64Url(response.attestationObject);

      const res = await fetch('/api/auth/passkey/register', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'x-pioneer-uid': cleanUid,
        },
        body: JSON.stringify({
          pioneerUid: cleanUid,
          credentialId,
          publicKey: pubKeyBase64Url,
          transports:
            typeof response.getTransports === 'function'
              ? response.getTransports()
              : ['internal'],
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to sync passkey with node registry.');
      }

      return data.credentialId || credentialId;
    } catch (err: unknown) {
      const rawMsg =
        err instanceof Error ? err.message : 'Passkey enrollment failed.';
      const msg = isWebAuthnPolicyOrFrameError(err)
        ? 'Embedded frame or Permissions Policy blocks passkey creation. Open your direct HTTPS app URL top-level in Pi Browser.'
        : rawMsg;
      setError(msg);
      console.error('[PASSKEY_REGISTER_ERROR]:', msg);
      return null;
    } finally {
      setLoading(false);
    }
  };

  return { registerPasskey, loading, error, envStatus };
}
