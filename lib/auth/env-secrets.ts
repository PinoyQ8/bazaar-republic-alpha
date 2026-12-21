// Location: lib/auth/env-secrets.ts
/**
 * Fail-closed environment secret helpers (Node & Edge compatible).
 * Never returns hardcoded fallback strings and never includes secret values in error messages.
 */

export const MESH_SESSION_SECRET_ENV_KEYS = [
  "MESH_SESSION_SECRET",
  "PASSPORT_COOKIE_SECRET",
  "JWT_SECRET",
  "STAFF_SESSION_SECRET",
  "PI_MAINNET_API_KEY",
  "PI_TESTNET_API_KEY",
  "PI_NETWORK_API_KEY",
  "PI_API_KEY",
] as const;

export const PASSPORT_SECRET_ENV_KEYS = [
  "PASSPORT_COOKIE_SECRET",
  "PI_MAINNET_API_KEY",
  "PI_TESTNET_API_KEY",
  "PI_NETWORK_API_KEY",
  "PI_API_KEY",
  "STAFF_SESSION_SECRET",
] as const;

/**
 * Resolves the first non-empty trimmed secret from the provided env key(s),
 * or returns an empty string if none are configured (fail-closed for verifiers).
 */
export function resolveOptionalEnvSecret(
  envNames: string | readonly string[]
): string {
  const keys = typeof envNames === "string" ? [envNames] : envNames;
  for (const key of keys) {
    const raw = process.env[key];
    if (typeof raw === "string") {
      const trimmed = raw.trim();
      if (trimmed.length > 0) {
        return trimmed;
      }
    }
  }
  return "";
}

/**
 * Resolves a required secret from one or more environment variable names.
 * Throws fail-closed without ever logging or leaking secret values.
 */
export function requireEnvSecret(
  envNames: string | readonly string[],
  context?: string
): string {
  const keys = typeof envNames === "string" ? [envNames] : envNames;
  const resolved = resolveOptionalEnvSecret(keys);
  if (!resolved) {
    const label = keys.join(" | ");
    const scope = context ? ` (${context})` : "";
    throw new Error(
      `REQUIRED_SECRET_MISSING: Configure ${label} in server environment${scope}.`
    );
  }
  return resolved;
}

/**
 * Normalize a base64 / base64url string to canonical unpadded base64url.
 */
export function normalizeBase64Url(input: string): string {
  return input.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Constant-time string comparison safe for both Node and Edge runtimes.
 */
export function constantTimeEqualString(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
