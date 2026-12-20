'use client';

import { useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  useAuth,
  type NodeStatus,
  type NodeTier,
} from '@/context/AuthContext';
import {
  ensurePiSdkInitialized,
  isMainnetHost,
  resolvePiClientId,
} from '@/lib/pi/piClientEnv';
import { recoverIncompletePaymentOnServer } from '@/app/utils/safePi';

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

export function usePiAuth() {
  const router = useRouter();
  const { login } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const authenticate = useCallback(async () => {
    setLoading(true);
    setError(null);

    const piSdk = typeof window !== 'undefined' ? (window as any).Pi : undefined;
    const hasPiSdk = Boolean(piSdk);
    const isPiBrowser =
      typeof navigator !== 'undefined' &&
      (navigator.userAgent.includes('PiBrowser') || hasPiSdk);

    const clientId = resolvePiClientId();

    try {
      if (isPiBrowser && hasPiSdk) {
        // --- PATH A: Native Pi Browser JS SDK ---
        ensurePiSdkInitialized(piSdk);

        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(
            () =>
              reject(
                new Error(
                  'Authentication handshake timed out (15s). Check Pi Network connectivity.'
                )
              ),
            15_000
          )
        );

        const authPromise = Promise.resolve(
          piSdk.authenticate(
            ['username', 'payments', 'wallet_address'],
            async (incompletePayment: any) => {
              console.warn('[INCOMPLETE_PAYMENT_FOUND]', incompletePayment);
              try {
                await recoverIncompletePaymentOnServer(incompletePayment);
              } catch (e) {
                console.warn('[INCOMPLETE_PAYMENT_RECOVERY_WARN]', e);
              }
            }
          )
        );

        const authResult: any = await Promise.race([authPromise, timeoutPromise]);

        if (!authResult?.accessToken) {
          throw new Error('PI_AUTH_EMPTY_TOKEN: Failed to retrieve access token.');
        }

        const walletAddress =
          typeof authResult.user?.wallet_address === 'string'
            ? authResult.user.wallet_address.trim()
            : '';

        // Forward token + verified client user payload
        const verifyRes = await fetch('/api/auth/pi-verify', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authResult.accessToken}`,
          },
          body: JSON.stringify({
            accessToken: authResult.accessToken,
            uid: authResult.user?.uid,
            username: authResult.user?.username,
            ...(walletAddress ? { walletAddress } : {}),
          }),
        });

        const data = await verifyRes.json();

        if (!verifyRes.ok || !data.success) {
          throw new Error(data.error || data.message || 'Server-side verification failed');
        }

        // 🛡️ COMMIT PIONEER STATE & TOKEN TO PERSISTENT MEMORY & AUTH CONTEXT
        const standing = data.standing || data.pioneer || data;
        const pioneer = data.pioneer || data;
        const pioneerUid = (standing.uid || pioneer.uid || authResult.user?.uid || '').trim();
        if (!pioneerUid) {
          throw new Error('PI_AUTH_MISSING_UID: Verified Pioneer UID was not returned.');
        }
        const pioneerUsername =
          (standing.username || pioneer.username || authResult.user?.username || '').trim() ||
          pioneerUid;
        const resolvedWallet =
          (standing.walletAddress || pioneer.walletAddress || walletAddress || '').trim() ||
          undefined;
        const resolvedRole =
          standing.assignedChamber ||
          pioneer.assignedChamber ||
          (standing.isFounder || data.isFounder ? 'FOUNDER' : 'CITIZEN');
        const resolvedStatus = (
          standing.isFrozen || pioneer.isFrozen
            ? 'FROZEN'
            : standing.status || pioneer.status || 'ACTIVE'
        ) as NodeStatus;

        login({
          uid: pioneerUid,
          username: pioneerUsername,
          publicKey: resolvedWallet,
          tier: (standing.tier || pioneer.tier || 'CITIZEN') as NodeTier,
          role: resolvedRole,
          status: resolvedStatus,
          trustScore:
            typeof standing.trustScore === 'number'
              ? standing.trustScore
              : typeof pioneer.trustScore === 'number'
              ? pioneer.trustScore
              : 100,
          accessToken: authResult.accessToken,
          isAuthenticated: true,
          isDemo: false,
        });

        localStorage.setItem('mesh_genesis_cleared', String(Boolean(pioneer.genesisCompleted)));
        localStorage.setItem('mesh_master_ts', Date.now().toString());

        router.push('/dashboard');
      } else {
        // --- PATH B: Standard Web Browser OAuth 2.0 Implicit Flow ---
        if (!clientId) {
          const expectedVar = isMainnetHost()
            ? 'NEXT_PUBLIC_PI_MAINNET_CLIENT_ID'
            : 'NEXT_PUBLIC_PI_TESTNET_CLIENT_ID';
          throw new Error(
            `PI_SIGNIN_UNAVAILABLE: Pi SDK not detected and ${expectedVar} is not configured. Open inside Pi Browser.`
          );
        }

        const state = createOAuthState();
        sessionStorage.setItem('pi_oauth_state', state);

        const redirectUri = `${window.location.origin}/signin/callback`;
        const authUrl = new URL('https://accounts.pinet.com/oauth/authorize');
        authUrl.searchParams.set('response_type', 'token');
        authUrl.searchParams.set('client_id', clientId);
        authUrl.searchParams.set('redirect_uri', redirectUri);
        authUrl.searchParams.set('scope', 'username wallet_address');
        authUrl.searchParams.set('state', state);

        window.location.assign(authUrl.toString());
      }
    } catch (err: any) {
      console.error('[AUTH_ERROR]', err?.message || 'Authentication failed');
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }, [router, login]);

  return { authenticate, loading, error };
}