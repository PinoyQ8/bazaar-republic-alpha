// Location: lib/security/rateLimit.ts
// Lean, zero-dependency rate limiter with bounded in-memory fallback and
// optional Upstash Redis REST backend when UPSTASH_REDIS_REST_URL and
// UPSTASH_REDIS_REST_TOKEN are configured.

import { NextResponse } from "next/server";

export interface RateLimitPolicy {
  /** Logical namespace (e.g. "payments_approve", "escrow_dispute"). */
  scope: string;
  /** Maximum requests allowed within `windowMs`. */
  limit: number;
  /** Fixed-window duration in milliseconds. */
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
  retryAfterSec: number;
  backend: "memory" | "upstash";
}

interface MemoryBucket {
  count: number;
  resetAtMs: number;
}

export interface MemoryRateLimiterOptions {
  /** Injectable clock for deterministic tests. */
  now?: () => number;
  /** Maximum tracked buckets before expired/oldest entries are pruned. */
  maxEntries?: number;
}

const DEFAULT_MAX_ENTRIES = 5_000;
const UPSTASH_TIMEOUT_MS = 1_500;

export const RATE_LIMIT_POLICIES = {
  authChallenge: { scope: "auth_challenge", limit: 20, windowMs: 60_000 },
  paymentApprove: { scope: "payments_approve", limit: 30, windowMs: 60_000 },
  paymentComplete: { scope: "payments_complete", limit: 30, windowMs: 60_000 },
  escrowCreate: { scope: "escrow_create", limit: 15, windowMs: 60_000 },
  escrowDispute: { scope: "escrow_dispute", limit: 10, windowMs: 60_000 },
  orderMessages: { scope: "order_messages", limit: 30, windowMs: 60_000 },
  verifiedReview: { scope: "verified_review", limit: 10, windowMs: 60_000 },
  b2bEscrowCreate: { scope: "b2b_escrow_create", limit: 30, windowMs: 60_000 },
  b2bEscrowRead: { scope: "b2b_escrow_read", limit: 120, windowMs: 60_000 },
  b2bEscrowTransition: { scope: "b2b_escrow_transition", limit: 45, windowMs: 60_000 },
} as const satisfies Record<string, RateLimitPolicy>;

export function createMemoryRateLimiter(options: MemoryRateLimiterOptions = {}) {
  const nowFn = options.now ?? (() => Date.now());
  const maxEntries = Math.max(10, options.maxEntries ?? DEFAULT_MAX_ENTRIES);
  const buckets = new Map<string, MemoryBucket>();

  function prune(currentMs: number): void {
    if (buckets.size < maxEntries) return;
    for (const [k, v] of buckets.entries()) {
      if (v.resetAtMs <= currentMs) {
        buckets.delete(k);
      }
    }
    while (buckets.size >= maxEntries) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  }

  function consume(key: string, limit: number, windowMs: number): RateLimitResult {
    const safeLimit = Math.max(1, Math.trunc(limit));
    const safeWindow = Math.max(1_000, Math.trunc(windowMs));
    const currentMs = nowFn();

    const existing = buckets.get(key);
    if (!existing || existing.resetAtMs <= currentMs) {
      prune(currentMs);
      const resetAtMs = currentMs + safeWindow;
      buckets.set(key, { count: 1, resetAtMs });
      return {
        allowed: true,
        limit: safeLimit,
        remaining: Math.max(0, safeLimit - 1),
        resetAtMs,
        retryAfterSec: 0,
        backend: "memory",
      };
    }

    if (existing.count >= safeLimit) {
      const retryAfterSec = Math.max(
        1,
        Math.ceil((existing.resetAtMs - currentMs) / 1000)
      );
      return {
        allowed: false,
        limit: safeLimit,
        remaining: 0,
        resetAtMs: existing.resetAtMs,
        retryAfterSec,
        backend: "memory",
      };
    }

    existing.count += 1;
    // Refresh insertion order for rough LRU retention under pressure.
    buckets.delete(key);
    buckets.set(key, existing);

    return {
      allowed: true,
      limit: safeLimit,
      remaining: Math.max(0, safeLimit - existing.count),
      resetAtMs: existing.resetAtMs,
      retryAfterSec: 0,
      backend: "memory",
    };
  }

  return {
    consume,
    size: () => buckets.size,
    clear: () => buckets.clear(),
  };
}

const globalForRateLimit = globalThis as typeof globalThis & {
  __bazaarMemoryRateLimiter?: ReturnType<typeof createMemoryRateLimiter>;
};

const sharedLimiter =
  globalForRateLimit.__bazaarMemoryRateLimiter ?? createMemoryRateLimiter();
if (!globalForRateLimit.__bazaarMemoryRateLimiter) {
  globalForRateLimit.__bazaarMemoryRateLimiter = sharedLimiter;
}

export function extractClientIp(
  req: Pick<Request, "headers"> | { headers: { get(name: string): string | null } }
): string {
  const forwarded = (req.headers.get("x-forwarded-for") || "").trim();
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = (req.headers.get("x-real-ip") || "").trim();
  if (realIp) return realIp.slice(0, 64);

  const cfIp = (req.headers.get("cf-connecting-ip") || "").trim();
  if (cfIp) return cfIp.slice(0, 64);

  return "unknown";
}

function resolveUpstashConfig(): { url: string; token: string } | null {
  const url = String(process.env.UPSTASH_REDIS_REST_URL || "")
    .trim()
    .replace(/\/+$/, "");
  const token = String(process.env.UPSTASH_REDIS_REST_TOKEN || "").trim();
  if (!url || !token || !/^https:\/\//i.test(url)) return null;
  return { url, token };
}

async function consumeUpstash(
  key: string,
  limit: number,
  windowMs: number,
  cfg: { url: string; token: string }
): Promise<RateLimitResult | null> {
  const safeLimit = Math.max(1, Math.trunc(limit));
  const safeWindow = Math.max(1_000, Math.trunc(windowMs));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTASH_TIMEOUT_MS);

  try {
    const res = await fetch(`${cfg.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", key],
        ["PTTL", key],
      ]),
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as Array<{
      result?: unknown;
    }> | null;
    if (!Array.isArray(data) || data.length < 2) return null;

    const count = Number(data[0]?.result);
    let ttlMs = Number(data[1]?.result);
    if (!Number.isFinite(count) || count < 1) return null;

    if (!Number.isFinite(ttlMs) || ttlMs < 0) {
      ttlMs = safeWindow;
      // Best-effort expire set for newly created keys
      fetch(`${cfg.url}/pexpire/${encodeURIComponent(key)}/${safeWindow}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${cfg.token}` },
        cache: "no-store",
        signal: controller.signal,
      }).catch(() => undefined);
    }

    const resetAtMs = Date.now() + ttlMs;
    const allowed = count <= safeLimit;
    return {
      allowed,
      limit: safeLimit,
      remaining: Math.max(0, safeLimit - count),
      resetAtMs,
      retryAfterSec: allowed ? 0 : Math.max(1, Math.ceil(ttlMs / 1000)),
      backend: "upstash",
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function buildRateLimitHeaders(
  result: RateLimitResult
): Record<string, string> {
  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(Math.ceil(result.resetAtMs / 1000)),
  };
  if (!result.allowed && result.retryAfterSec > 0) {
    headers["Retry-After"] = String(result.retryAfterSec);
  }
  return headers;
}

export function checkRateLimit(
  identifier: string,
  policy: RateLimitPolicy
): RateLimitResult {
  const bucketKey = `bzr:rl:${policy.scope}:${identifier || "unknown"}`;
  return sharedLimiter.consume(bucketKey, policy.limit, policy.windowMs);
}

export async function checkRateLimitAsync(
  identifier: string,
  policy: RateLimitPolicy
): Promise<RateLimitResult> {
  const bucketKey = `bzr:rl:${policy.scope}:${identifier || "unknown"}`;
  const upstash = resolveUpstashConfig();
  if (upstash) {
    const remote = await consumeUpstash(
      bucketKey,
      policy.limit,
      policy.windowMs,
      upstash
    );
    if (remote) return remote;
  }
  return sharedLimiter.consume(bucketKey, policy.limit, policy.windowMs);
}

/**
 * Returns a standardized HTTP 429 NextResponse if the caller exceeds `policy`,
 * or `null` when allowed. Uses Upstash REST when configured, otherwise bounded memory.
 */
export async function enforceRateLimitResponse(
  req: Pick<Request, "headers"> | { headers: { get(name: string): string | null } },
  policy: RateLimitPolicy,
  subjectSuffix?: string | null
): Promise<NextResponse | null> {
  const ip = extractClientIp(req);
  const identifier = subjectSuffix ? `${ip}:${subjectSuffix.slice(0, 48)}` : ip;
  const result = await checkRateLimitAsync(identifier, policy);
  if (result.allowed) return null;

  return NextResponse.json(
    {
      success: false,
      error: "RATE_LIMITED",
      message: `Too many requests for ${policy.scope}. Retry in ${result.retryAfterSec}s.`,
      retryAfterSec: result.retryAfterSec,
    },
    {
      status: 429,
      headers: buildRateLimitHeaders(result),
    }
  );
}
