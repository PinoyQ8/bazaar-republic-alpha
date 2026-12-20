'use client';
// Location: hooks/useAutoRestock.ts

import { getWebAuthnEnvironmentStatus } from "@/app/utils/webauthSupport";
import { useState, useCallback } from 'react';

export interface RestockOrderParams {
  merchantAddress: string;
  supplierAddress: string;
  mbzrAmount: bigint; // Total mBZR allocated (1 Pi = 1,000 mBZR)
  escrowId: string;
  durationLedgers?: number; // Defaults to ~48h (34,560 ledgers @ ~5s)
  sku?: string;
  quantity?: number;
}

export interface RestockExecutionResult {
  success: boolean;
  txHash: string;
  unlockedPi: string;
  escrowId: string;
  exitTariffPi?: number;
  authMethod?: string;
}

function bufferToBase64Url(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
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

export function useAutoRestock() {
  const [isPromptingBiometric, setIsPromptingBiometric] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [statusText, setStatusText] = useState<string>('IDLE');
  const [error, setError] = useState<string | null>(null);

  const executeAutoRestock = useCallback(
    async (params: RestockOrderParams): Promise<RestockExecutionResult> => {
      const {
        merchantAddress,
        supplierAddress,
        mbzrAmount,
        escrowId,
        durationLedgers = 34560,
        sku = 'WHOLESALE_RESTOCK_BATCH',
        quantity = 1,
      } = params;

      setIsPromptingBiometric(true);
      setError(null);
      setStatusText('INITIALIZING_SECURITY_ENCLAVE');

      try {
        if (mbzrAmount <= 0n) {
          throw new Error('Invalid mBZR amount: allocation must be greater than 0.');
        }

        const piValueNumeric = Number(mbzrAmount) / 1000;
        const cleanEscrowId = escrowId.replace(/-/g, '_');

        let biometricPayload: {
          credentialId: string;
          rawId: string;
          clientDataJSON: string;
          authenticatorData: string;
          signature: string;
        } | null = null;

        const isSecure = typeof window !== 'undefined' && window.isSecureContext;
        const canUseWebAuthn =
          isSecure &&
          typeof navigator !== 'undefined' &&
          'credentials' in navigator &&
          Boolean(navigator.credentials?.get);

        // 1. Hardware Passkey Authentication (real server-issued challenge; never simulated on HTTP)
        if (canUseWebAuthn) {
          setStatusText('REQUESTING_SERVER_CHALLENGE');
          const optRes = await fetch('/api/auth/passkey/verify', {
            method: 'GET',
            cache: 'no-store',
            credentials: 'include',
          });
          const optData = await optRes.json().catch(() => null);
          if (!optRes.ok || !optData?.success || !optData?.options?.challenge) {
            throw new Error('Failed to fetch server WebAuthn challenge.');
          }

          setStatusText('AWAITING_BIOMETRIC_TOUCH');
          const challengeBytes = base64UrlToUint8Array(optData.options.challenge);
          const webAuthnEnv = getWebAuthnEnvironmentStatus();
if (!webAuthnEnv.supported) {
  throw new Error(
    webAuthnEnv.reason ||
      "WebAuthn passkey prompt is unavailable in this frame. Open top-level HTTPS or Pi Browser."
  );
}
const assertion = (await navigator.credentials.get({
            publicKey: {
              challenge: challengeBytes as unknown as BufferSource,
              rpId: optData.options.rpId || window.location.hostname || 'localhost',
              userVerification: 'required',
              timeout: optData.options.timeout || 60000,
            },
          })) as PublicKeyCredential | null;

          if (!assertion) {
            throw new Error('Biometric passkey authorization was aborted.');
          }

          const assertionResponse = assertion.response as AuthenticatorAssertionResponse;
          biometricPayload = {
            credentialId: assertion.id,
            rawId: bufferToBase64Url(assertion.rawId),
            clientDataJSON: bufferToBase64Url(assertionResponse.clientDataJSON),
            authenticatorData: bufferToBase64Url(assertionResponse.authenticatorData),
            signature: bufferToBase64Url(assertionResponse.signature),
          };
        } else {
          // On LAN HTTP where WebAuthn is unavailable, rely strictly on server-verified
          // OWNER/MANAGER pos_staff_session cookie (never fabricate a client signature).
          setStatusText('USING_MANAGER_SESSION_AUTH');
        }

        setIsPromptingBiometric(false);
        setIsSubmitting(true);
        setStatusText('RELAYING_ATOMIC_SOROBAN_CALL');

        const durationSecs = durationLedgers * 5;

        // 2. Dispatch to server-verified wholesale pipeline
        const res = await fetch('/api/mesh/wholesale/auto-restock', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            retailerUid: merchantAddress,
            supplierAddress,
            sku,
            quantity,
            totalPiAmount: piValueNumeric,
            durationSecs,
            channelTicketId: `TKT_${cleanEscrowId}`,
            ...(biometricPayload ? { passkeyAssertion: biometricPayload } : {}),
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          throw new Error(
            data.message ||
              data.error ||
              'On-chain auto-restock transaction failed.'
          );
        }

        setStatusText('SETTLED_ON_CHAIN');

        return {
          success: true,
          txHash: data.txHash || data.result?.hash || 'SETTLED_ON_CHAIN',
          unlockedPi: piValueNumeric.toFixed(3),
          escrowId: data.escrowId || cleanEscrowId,
          exitTariffPi: data.exitTariffPi,
          authMethod: data.authMethod,
        };
      } catch (err: any) {
        if (err.name === 'NotAllowedError') {
          setError('Biometric verification cancelled by user.');
        } else {
          setError(err.message || 'Wholesale restock invocation failed.');
        }
        setStatusText('FAILED');
        throw err;
      } finally {
        setIsPromptingBiometric(false);
        setIsSubmitting(false);
      }
    },
    []
  );

  return {
    executeAutoRestock,
    isPromptingBiometric,
    isSubmitting,
    statusText,
    error,
  };
}
