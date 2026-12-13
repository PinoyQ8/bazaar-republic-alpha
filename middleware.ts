import { NextResponse, type NextRequest } from "next/server";

const PASSPORT_COOKIE_NAME = "bzr_passport";

const MAINNET_EXACT_HOSTS = new Set([ "bazaardao6650.pinet.com",
  "project-bazaar-mainnet.vercel.app",
]);

function isMainnetHost(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().split(":")[0];
  if (!host) return false;
  if (MAINNET_EXACT_HOSTS.has(host)) return true;
  if (host.endsWith(".project-bazaar-mainnet.vercel.app")) return true;
  if (host.endsWith(".bazaardao6650.pinet.com")) return true;
  return false;
}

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

async function verifyPassportCookie(rawCookie?: string): Promise<{
  valid: boolean;
  active: boolean;
  uid?: string;
  tier?: string;
}> {
  if (!rawCookie || !rawCookie.includes(".")) {
    return { valid: false, active: false };
  }

  const [encoded, sig] = rawCookie.split(".", 2);
  if (!encoded || !sig) return { valid: false, active: false };

  const secret = (
    process.env.PASSPORT_COOKIE_SECRET ||
    process.env.PI_MAINNET_API_KEY ||
    process.env.PI_NETWORK_API_KEY ||
    process.env.PI_API_KEY ||
    "bazaar-republic-passport-v1"
  ).trim();

  try {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      enc.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const mac = await crypto.subtle.sign("HMAC", key, enc.encode(encoded));
    const expectedSig = btoa(String.fromCharCode(...new Uint8Array(mac)))
      .replace(/+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

    if (sig !== expectedSig) return { valid: false, active: false };

    const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(atob(base64));
    return {
      valid: true,
      active: Boolean(json?.active),
      uid: json?.uid,
      tier: json?.tier,
    };
  } catch {
    return { valid: false, active: false };
  }
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (isBypassedPath(pathname)) {
    return NextResponse.next();
  }

  const host =
    req.headers.get("x-forwarded-host") ||
    req.headers.get("host") ||
    req.nextUrl.hostname;

  if (!isMainnetHost(host)) {
    return NextResponse.next();
  }

  const passport = await verifyPassportCookie(
    req.cookies.get(PASSPORT_COOKIE_NAME)?.value
  );

  // Passport holders have free two-way access across Mainnet & /academy
  if (passport.valid && passport.active) {
    return NextResponse.next();
  }

  if (pathname === "/" || pathname === "/signin" || pathname.startsWith("/signin/")) {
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

  const gateUrl = req.nextUrl.clone();
  gateUrl.pathname = "/";
  gateUrl.searchParams.set("gate", "passport_required");
  gateUrl.searchParams.set("next", pathname);
  return NextResponse.redirect(gateUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
