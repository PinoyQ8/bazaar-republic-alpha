import { NextResponse, type NextRequest } from "next/server";
import {
  isLockedDevSeedPath,
  isMainnetBlockedMutationPath,
  isMainnetListingRequest,
} from "@/lib/mainnetListingGuard";
import {
  MESH_SESSION_SECRET_ENV_KEYS,
  PASSPORT_SECRET_ENV_KEYS,
  constantTimeEqualString,
  normalizeBase64Url,
  resolveOptionalEnvSecret,
} from "@/lib/auth/env-secrets";

const PASSPORT_COOKIE_NAME = "bzr_passport";
const MESH_SESSION_COOKIE_NAME = "mesh_session";
const DEMO_COOKIE_NAME = "bzr_demo_session";
const PASSPORT_MAX_AGE_MS = 60 * 60 * 24 * 30 * 1000; // 30 days (matches lib/auth/founderPassport.ts)
const MESH_SESSION_MAX_AGE_MS = 60 * 60 * 24 * 7 * 1000; // 7 days (matches lib/solohost-auth.ts)
const CLOCK_SKEW_TOLERANCE_MS = 60 * 1000;

const STATIC_ASSET_EXT_RE =
  /\.(?:png|jpe?g|gif|svg|webp|ico|woff2?|ttf|eot|css|js|map|txt)$/i;

function isStaticAssetPath(pathname: string): boolean {
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/icons") ||
    pathname === "/favicon.ico" ||
    pathname === "/validation-key.txt" ||
    pathname === "/manifest.json" ||
    pathname === "/manifest.js" ||
    pathname === "/robots.txt" ||
    pathname === "/sitemap.xml"
  ) {
    return true;
  }

  return !pathname.startsWith("/api/") && STATIC_ASSET_EXT_RE.test(pathname);
}

function isPublicAuthApiPath(pathname: string): boolean {
  return (
    pathname === "/api/health" ||
    pathname === "/api/runtime-config" ||
    pathname === "/api/sandbox-status" ||
    pathname === "/api/pi/network-stats" ||
    pathname === "/api/demo/test-lab/adjudicate" ||
    pathname.startsWith("/api/pi-auth") ||
    pathname.startsWith("/api/auth") ||
    pathname.startsWith("/api/passport") ||
    pathname.startsWith("/api/pos/auth") ||
    pathname === "/api/store/catalog" ||
    pathname.startsWith("/api/receipt/")
  );
}

/**
 * Pi SDK invokes `onIncompletePaymentFound` DURING `Pi.authenticate(...)`,
 * before any accessToken, `bzr_passport`, or `mesh_session` cookie exists.
 * Permit ONLY the dedicated incomplete-payment recovery endpoints (POST)
 * that validate payments directly against Pi Platform with server-side API keys,
 * while preserving full auth enforcement on all other payment/escrow/A2U mutations.
 */
function isIncompletePaymentRecoveryPath(
  pathname: string,
  method: string
): boolean {
  if (method.trim().toUpperCase() !== "POST") {
    return false;
  }
  return (
    pathname === "/api/payments/incomplete" ||
    pathname === "/api/pi/complete"
  );
}

function isPublicPage(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === "/signin" ||
    pathname.startsWith("/signin/") ||
    pathname === "/log-in" ||
    pathname === "/scan" ||
    pathname.startsWith("/scan/") ||
    pathname === "/academy" ||
    pathname.startsWith("/academy/") ||
    pathname === "/demo" ||
    pathname.startsWith("/demo/") ||
    pathname === "/privacy" ||
    pathname.startsWith("/privacy/") ||
    pathname === "/terms" ||
    pathname.startsWith("/terms/") ||
    pathname === "/onboarding" ||
    pathname.startsWith("/onboarding/") ||
    pathname === "/store" ||
    pathname.startsWith("/store/") ||
    pathname === "/receipt" ||
    pathname.startsWith("/receipt/") ||
    pathname === "/explorer" ||
    pathname.startsWith("/explorer/")
  );
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return normalizeBase64Url(btoa(binary));
}

function decodeBase64UrlJson(encoded: string): Record<string, unknown> | null {
  try {
    const normalized = normalizeBase64Url(encoded);
    const base64 = normalized.replace(/-/g, "+").replace(/_/g, "/");
    const padded =
      base64.length % 4 === 0
        ? base64
        : base64 + "=".repeat(4 - (base64.length % 4));
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function computeHmacBase64Url(secret: string, encoded: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = await crypto.subtle.sign("HMAC", key, enc.encode(encoded));
  return bytesToBase64Url(new Uint8Array(mac));
}

function splitSignedCookie(rawCookie?: string): { encoded: string; sig: string } | null {
  if (!rawCookie || typeof rawCookie !== "string") return null;
  const trimmed = rawCookie.trim();
  const dotIndex = trimmed.indexOf(".");
  if (dotIndex <= 0) return null;

  const encoded = normalizeBase64Url(trimmed.slice(0, dotIndex));
  const sig = normalizeBase64Url(trimmed.slice(dotIndex + 1));
  if (!encoded || !sig || sig.includes(".")) return null;
  return { encoded, sig };
}

async function verifyPassportCookie(rawCookie?: string): Promise<{
  valid: boolean;
  active: boolean;
  isFounder: boolean;
  uid?: string;
  tier?: string;
}> {
  const secret = resolveOptionalEnvSecret(PASSPORT_SECRET_ENV_KEYS);

  // Fail closed whenever the HMAC secret is unconfigured
  if (!secret) {
    return { valid: false, active: false, isFounder: false };
  }

  const parts = splitSignedCookie(rawCookie);
  if (!parts) {
    return { valid: false, active: false, isFounder: false };
  }

  try {
    const expectedSig = await computeHmacBase64Url(secret, parts.encoded);
    if (!constantTimeEqualString(parts.sig, expectedSig)) {
      return { valid: false, active: false, isFounder: false };
    }

    const json = decodeBase64UrlJson(parts.encoded);
    const uid = typeof json?.uid === "string" ? json.uid.trim() : "";
    if (!uid) {
      return { valid: false, active: false, isFounder: false };
    }

    const issuedAt = typeof json?.issuedAt === "number" ? json.issuedAt : 0;
    if (issuedAt > 0 && Date.now() - issuedAt > PASSPORT_MAX_AGE_MS) {
      return { valid: false, active: false, isFounder: false };
    }

    return {
      valid: true,
      active: Boolean(json?.active),
      isFounder: Boolean(json?.isFounder),
      uid,
      tier: typeof json?.tier === "string" ? json.tier : undefined,
    };
  } catch {
    return { valid: false, active: false, isFounder: false };
  }
}

async function verifyMeshSessionCookieEdge(rawCookie?: string): Promise<{
  valid: boolean;
  uid?: string;
}> {
  const secret = resolveOptionalEnvSecret(MESH_SESSION_SECRET_ENV_KEYS);
  if (!secret) {
    return { valid: false };
  }

  const parts = splitSignedCookie(rawCookie);
  if (!parts) {
    return { valid: false };
  }

  try {
    const expectedSig = await computeHmacBase64Url(secret, parts.encoded);
    if (!constantTimeEqualString(parts.sig, expectedSig)) {
      return { valid: false };
    }

    const json = decodeBase64UrlJson(parts.encoded);
    const uid = typeof json?.uid === "string" ? json.uid.trim() : "";
    const iat = typeof json?.iat === "number" ? json.iat : NaN;
    const exp = typeof json?.exp === "number" ? json.exp : NaN;
    const now = Date.now();

    if (
      !uid ||
      !Number.isFinite(iat) ||
      !Number.isFinite(exp) ||
      exp <= iat ||
      now > exp ||
      iat > now + CLOCK_SKEW_TOLERANCE_MS ||
      now - iat > MESH_SESSION_MAX_AGE_MS
    ) {
      return { valid: false };
    }

    return { valid: true, uid };
  } catch {
    return { valid: false };
  }
}

async function verifyDemoSessionCookieEdge(rawCookie?: string): Promise<boolean> {
  if (process.env.ENABLE_MAINNET_DEMO !== "true") {
    return false;
  }
  const secret = (process.env.MAINNET_DEMO_SECRET || "").trim();
  if (secret.length < 16) {
    return false;
  }

  const parts = splitSignedCookie(rawCookie);
  if (!parts) {
    return false;
  }

  try {
    const expectedSig = await computeHmacBase64Url(secret, parts.encoded);
    if (!constantTimeEqualString(parts.sig, expectedSig)) {
      return false;
    }

    const parsed = decodeBase64UrlJson(parts.encoded);
    if (
      parsed?.isDemo !== true ||
      parsed?.readOnly !== true ||
      parsed?.role !== "DEMO_READ_ONLY" ||
      typeof parsed?.exp !== "number" ||
      !Number.isFinite(parsed.exp)
    ) {
      return false;
    }

    return Date.now() <= parsed.exp;
  } catch {
    return false;
  }
}

function checkMachineSecretHeaders(req: NextRequest): "VALID" | "INVALID" | "NONE" {
  const providedAdmin = (req.headers.get("x-admin-secret") || "").trim();
  const providedCron = (req.headers.get("x-cron-secret") || "").trim();
  const providedWorker = (req.headers.get("x-sync-worker-secret") || "").trim();

  if (!providedAdmin && !providedCron && !providedWorker) {
    return "NONE";
  }

  const expectedAdmin = (process.env.ADMIN_SECRET || "").trim();
  const expectedCron = (process.env.CRON_SECRET || "").trim();
  const expectedWorker = (process.env.SYNC_WORKER_SECRET || "").trim();

  if (providedAdmin && constantTimeEqualString(providedAdmin, expectedAdmin)) {
    return "VALID";
  }
  if (
    providedCron &&
    (constantTimeEqualString(providedCron, expectedCron) ||
      constantTimeEqualString(providedCron, expectedAdmin))
  ) {
    return "VALID";
  }
  if (providedWorker && constantTimeEqualString(providedWorker, expectedWorker)) {
    return "VALID";
  }

  return "INVALID";
}

function hasWellFormedBearerHeader(req: NextRequest): boolean {
  const authHeader = (req.headers.get("authorization") || "").trim();
  return /^Bearer\s+\S{8,}$/i.test(authHeader);
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // 1. Always permit CORS preflight and static assets
  if (req.method === "OPTIONS" || isStaticAssetPath(pathname)) {
    return NextResponse.next();
  }

  const isMainnet = isMainnetListingRequest(req);
  const isProdOrMainnet =
    isMainnet ||
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL_ENV === "production";

  // 2. Lock down dev/seed diagnostic routes in production and Mainnet environments
  if (isProdOrMainnet && isLockedDevSeedPath(pathname)) {
    const passport = await verifyPassportCookie(
      req.cookies.get(PASSPORT_COOKIE_NAME)?.value
    );
    const allowed = isMainnet
      ? passport.valid && passport.active && passport.isFounder
      : passport.valid && passport.active;
    if (!allowed) {
      return NextResponse.json(
        {
          success: false,
          error: "DEV_SEED_ENDPOINT_LOCKED",
          message:
            "Unauthenticated access to dev/seed endpoints is blocked in production and Mainnet environments.",
        },
        { status: 403 }
      );
    }
  }

  // 3. Enforce Mainnet Pi-only policy for fiat/cash POS checkout and PI <-> mBZR mutations
  if (isMainnet) {
    const blockedMutation = isMainnetBlockedMutationPath(pathname, req.method);
    if (blockedMutation.blocked) {
      return NextResponse.json(
        {
          success: false,
          error: blockedMutation.error,
          mainnetPolicyEnforced: true,
          message: blockedMutation.message,
        },
        { status: 403 }
      );
    }
  }

  // 4. Explicit public/auth API routes, incomplete-payment recovery, and public pages
  if (
    isPublicAuthApiPath(pathname) ||
    isIncompletePaymentRecoveryPath(pathname, req.method) ||
    isPublicPage(pathname)
  ) {
    return NextResponse.next();
  }

  // 4b. Multi-tenant B2B Partner Escrow Gateway (/api/b2b/v1/*):
  // Server-to-server external Pi App backends do not carry browser `bzr_passport` cookies;
  // enforce presence of all 4 cryptographic B2B HMAC headers at the Edge and delegate
  // constant-time tenant HMAC + body SHA-256 + anti-replay nonce verification to route handlers.
  if (pathname.startsWith("/api/b2b/v1/")) {
    const partnerId = (req.headers.get("x-bazaar-partner-id") || "").trim();
    const ts = (req.headers.get("x-bazaar-timestamp") || "").trim();
    const nonce = (req.headers.get("x-bazaar-nonce") || "").trim();
    const sig = (req.headers.get("x-bazaar-signature") || "").trim();

    if (!partnerId || !ts || !nonce || !sig) {
      return NextResponse.json(
        {
          success: false,
          error: "B2B_SIGNATURE_HEADERS_REQUIRED",
          message:
            "Required headers: x-bazaar-partner-id, x-bazaar-timestamp, x-bazaar-nonce, x-bazaar-signature.",
        },
        { status: 401 }
      );
    }
    return NextResponse.next();
  }

  // 5. Unified cryptographic cookie verification (bzr_passport & mesh_session)
  const [passport, meshSession] = await Promise.all([
    verifyPassportCookie(req.cookies.get(PASSPORT_COOKIE_NAME)?.value),
    verifyMeshSessionCookieEdge(req.cookies.get(MESH_SESSION_COOKIE_NAME)?.value),
  ]);

  if (passport.valid && passport.active) {
    return NextResponse.next();
  }

  if (!isMainnet && meshSession.valid) {
    return NextResponse.next();
  }

  // 6. API route enforcement (no non-Mainnet bypass)
  if (pathname.startsWith("/api/")) {
    const secretHeaderState = checkMachineSecretHeaders(req);
    if (secretHeaderState === "VALID") {
      return NextResponse.next();
    }
    if (secretHeaderState === "INVALID") {
      return NextResponse.json(
        {
          success: false,
          error: "UNAUTHORIZED_SECRET_HEADER",
          message: "Provided machine authentication secret header is invalid.",
        },
        { status: 401 }
      );
    }

    // On non-Mainnet, allow Pi OAuth Bearer headers through for server-side /v2/me validation
    // inside route handlers (Edge middleware never trusts Bearer tokens without server verification).
    if (!isMainnet && hasWellFormedBearerHeader(req)) {
      return NextResponse.next();
    }

    if (isMainnet) {
      return NextResponse.json(
        {
          success: false,
          error: "MAINNET_PASSPORT_REQUIRED",
          message: "Active Republic Passport required for Mainnet access.",
        },
        { status: 403 }
      );
    }

    return NextResponse.json(
      {
        success: false,
        code: "AUTHENTICATION_REQUIRED",
        error: "AUTHENTICATION_REQUIRED",
        message: "Verified session cookie, Pi Bearer token, or machine secret is required.",
      },
      { status: 401 }
    );
  }

  // 7. Read-only demo session cookie support for non-API pages
  const isReadOnlyMethod = req.method === "GET" || req.method === "HEAD";
  if (isReadOnlyMethod) {
    const demoValid = await verifyDemoSessionCookieEdge(
      req.cookies.get(DEMO_COOKIE_NAME)?.value
    );
    if (demoValid) {
      return NextResponse.next();
    }
  }

  const gateUrl = req.nextUrl.clone();
  gateUrl.pathname = "/";
  gateUrl.search = "";
  gateUrl.searchParams.set("gate", "passport_required");
  gateUrl.searchParams.set("next", `${pathname}${req.nextUrl.search}`);
  return NextResponse.redirect(gateUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
