import { NextResponse, type NextRequest } from "next/server";
import {
  isLockedDevSeedPath,
  isMainnetBlockedMutationPath,
  isMainnetListingRequest,
} from "@/lib/mainnetListingGuard";

const PASSPORT_COOKIE_NAME = "bzr_passport";
const DEMO_COOKIE_NAME = "bzr_demo_session";
const PASSPORT_MAX_AGE_MS = 60 * 60 * 24 * 30 * 1000; // 30 days (matches lib/auth/founderPassport.ts)

function isBypassedPath(pathname: string): boolean {
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/icons") ||
    pathname === "/favicon.ico" ||
    pathname === "/validation-key.txt" ||
    pathname === "/manifest.json" ||
    pathname === "/manifest.js"
  ) {
    return true;
  }

  if (
    pathname === "/api/health" ||
    pathname === "/api/runtime-config" ||
    pathname.startsWith("/api/pi-auth") ||
    pathname.startsWith("/api/auth") ||
    pathname.startsWith("/api/passport")
  ) {
    return true;
  }

  return false;
}

function isPublicMainnetPage(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === "/signin" ||
    pathname.startsWith("/signin/") ||
    pathname === "/scan" ||
    pathname.startsWith("/scan/") ||
    pathname === "/academy" ||
    pathname.startsWith("/academy/") ||
    pathname === "/demo" ||
    pathname.startsWith("/demo/") ||
    pathname === "/privacy" ||
    pathname.startsWith("/privacy/") ||
    pathname === "/terms" ||
    pathname.startsWith("/terms/")
  );
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function timingSafeEqualString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function decodeBase64UrlJson(encoded: string): Record<string, unknown> | null {
  try {
    const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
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

async function verifyPassportCookie(rawCookie?: string): Promise<{
  valid: boolean;
  active: boolean;
  isFounder: boolean;
  uid?: string;
  tier?: string;
}> {
  const secret = (
    process.env.PASSPORT_COOKIE_SECRET ||
    process.env.PI_MAINNET_API_KEY ||
    process.env.PI_TESTNET_API_KEY ||
    process.env.PI_NETWORK_API_KEY ||
    process.env.PI_API_KEY ||
    process.env.STAFF_SESSION_SECRET ||
    ""
  ).trim();

  // Fail closed whenever the HMAC secret is unconfigured
  if (!secret) {
    return { valid: false, active: false, isFounder: false };
  }

  if (!rawCookie || typeof rawCookie !== "string") {
    return { valid: false, active: false, isFounder: false };
  }

  const dotIndex = rawCookie.indexOf(".");
  if (dotIndex <= 0) return { valid: false, active: false, isFounder: false };

  const encoded = rawCookie.slice(0, dotIndex);
  const sig = rawCookie.slice(dotIndex + 1);
  if (!encoded || !sig || sig.includes(".")) {
    return { valid: false, active: false, isFounder: false };
  }

  try {
    const expectedSig = await computeHmacBase64Url(secret, encoded);
    if (!timingSafeEqualString(sig, expectedSig)) {
      return { valid: false, active: false, isFounder: false };
    }

    const json = decodeBase64UrlJson(encoded);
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

async function verifyDemoSessionCookieEdge(rawCookie?: string): Promise<boolean> {
  if (process.env.ENABLE_MAINNET_DEMO !== "true") {
    return false;
  }
  const secret = (process.env.MAINNET_DEMO_SECRET || "").trim();
  if (secret.length < 16 || !rawCookie) {
    return false;
  }

  const dotIndex = rawCookie.indexOf(".");
  if (dotIndex <= 0) return false;

  const encoded = rawCookie.slice(0, dotIndex);
  const sig = rawCookie.slice(dotIndex + 1);
  if (!encoded || !sig || sig.includes(".")) {
    return false;
  }

  try {
    const expectedSig = await computeHmacBase64Url(secret, encoded);
    if (!timingSafeEqualString(sig, expectedSig)) {
      return false;
    }

    const parsed = decodeBase64UrlJson(encoded);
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

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isMainnet = isMainnetListingRequest(req);
  const isProdOrMainnet =
    isMainnet ||
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL_ENV === "production";

  // Lock down dev/seed diagnostic routes in production and Mainnet environments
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

  // Enforce Mainnet Pi-only policy for fiat/cash POS checkout and PI <-> mBZR mutations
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

  if (isBypassedPath(pathname)) {
    return NextResponse.next();
  }

  if (!isMainnet) {
    return NextResponse.next();
  }

  const passport = await verifyPassportCookie(
    req.cookies.get(PASSPORT_COOKIE_NAME)?.value
  );

  // Passport holders have free two-way access across Mainnet UI & API
  if (passport.valid && passport.active) {
    return NextResponse.next();
  }

  if (isPublicMainnetPage(pathname)) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      {
        success: false,
        error: "MAINNET_PASSPORT_REQUIRED",
        message: "Active Republic Passport required for Mainnet access.",
      },
      { status: 403 }
    );
  }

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
