// Location: lib/auth/client-token.ts
// Browser-safe Bearer token hygiene helpers (zero Node/Prisma imports).
// Keeps HttpOnly mesh_session authoritative and strips placeholder/sentinel
// tokens before constructing Authorization headers.

const PLACEHOLDER_TOKENS_LOWER = new Set([
  "",
  "null",
  "undefined",
  "none",
  "nan",
  "false",
  "true",
  "token",
  "pending",
  "test",
  "mock",
  "dummy",
  "fake",
  "placeholder",
  "cached_session_token",
  "neo_sync_token",
  "local_dev_token",
  "dev_token",
  "demo_token",
  "mock_token",
  "dummy_token",
  "fake_token",
  "test_token",
  "placeholder_token",
]);

const PLACEHOLDER_PREFIX_RE =
  /^(?:mock|dummy|fake|placeholder|cached_session|neo_sync|local_dev|test_mock)[-_]/i;

const WHITESPACE_OR_CONTROL_RE = /[\s\u0000-\u001f\u007f]/;

/**
 * Strips placeholder/sentinel/malformed values so client callers never attach
 * bogus tokens to `Authorization: Bearer ...` headers.
 */
export function sanitizeClientBearerToken(raw?: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim();
  if (!cleaned) return null;
  if (WHITESPACE_OR_CONTROL_RE.test(cleaned)) return null;
  const lower = cleaned.toLowerCase();
  if (PLACEHOLDER_TOKENS_LOWER.has(lower)) return null;
  if (PLACEHOLDER_PREFIX_RE.test(cleaned)) return null;
  return cleaned;
}

/**
 * Builds request headers and attaches `Authorization: Bearer <token>` ONLY when
 * `rawToken` passes placeholder/malformed token sanitization.
 */
export function buildBearerAuthHeaders(
  rawToken?: unknown,
  baseHeaders: Record<string, string> = {}
): Record<string, string> {
  const headers: Record<string, string> = { ...baseHeaders };
  const token = sanitizeClientBearerToken(rawToken);
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}
