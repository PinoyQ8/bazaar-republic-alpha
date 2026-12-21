// 🛡️ MESH PROTOCOL: WEB-CRYPTO SESSION FIREWALL
import { SignJWT, jwtVerify } from 'jose';
import { requireEnvSecret } from '@/lib/auth/env-secrets';

const MESH_JWT_SECRET_ENV_KEYS = ['JWT_SECRET', 'MESH_SESSION_SECRET'] as const;

function getSecretKey(): Uint8Array {
  const secret = requireEnvSecret(MESH_JWT_SECRET_ENV_KEYS, 'lib/auth-mesh');
  return new TextEncoder().encode(secret);
}

export interface MeshSessionPayload {
  pioneerUid: string;
  role: string;
}

/**
 * 🔒 SIGN ENCRYPTED HANDSHAKE TOKEN
 * Encapsulates the core identity profile parameters into a cryptographically sealed token.
 * Fails closed when JWT_SECRET / MESH_SESSION_SECRET is unconfigured.
 */
export async function signMeshToken(payload: MeshSessionPayload): Promise<string> {
  const secretKey = getSecretKey();
  return await new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('8h') // Strict 8-hour session cycle before re-authentication requirement
    .sign(secretKey);
}

/**
 * 🔓 VERIFY AND EXTRACT DECRYPTED STATE
 * Intercepts incoming session tokens, verifies signature validity, and catches expired parameters.
 * Fails closed whenever signing secret is unconfigured or token is invalid.
 */
export async function verifyMeshToken(token: string): Promise<MeshSessionPayload | null> {
  try {
    const secretKey = getSecretKey();
    const { payload } = await jwtVerify(token, secretKey, {
      algorithms: ['HS256'],
    });

    return payload as unknown as MeshSessionPayload;
  } catch (error) {
    console.error("[MESH-SCAN] Cryptographic handshake rejected:", error instanceof Error ? error.message : 'INVALID_TOKEN');
    return null;
  }
}