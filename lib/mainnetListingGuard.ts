// Location: lib/mainnetListingGuard.ts
import { NextResponse } from "next/server";

export const MAINNET_LISTING_EXACT_HOSTS = new Set([
  "bazaardao6650.pinet.com",
  "project-bazaar-mainnet.vercel.app",
]);

const LOCKED_DEV_SEED_PREFIXES = [
  "/api/mesh-seed",
  "/api/staking/test-escrow-fee",
  "/api/db-test",
  "/api/faucet/claim",
] as const;

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export interface HeaderBearingRequest {
  headers?: {
    get(name: string): string | null;
  };
  url?: string;
}

export function normalizeRequestHostname(rawHost?: string | null): string {
  if (!rawHost || typeof rawHost !== "string") return "";
  const firstEntry = rawHost.split(",")[0]?.trim() || "";
  if (!firstEntry) return "";
  return firstEntry
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .split("/")[0]
    .split(":")[0]
    .trim();
}

export function isMainnetListingHost(rawHost?: string | null): boolean {
  const host = normalizeRequestHostname(rawHost);
  if (!host) return false;
  if (MAINNET_LISTING_EXACT_HOSTS.has(host)) return true;
  if (host.endsWith(".bazaardao6650.pinet.com")) return true;
  if (host.endsWith(".project-bazaar-mainnet.vercel.app")) return true;
  return false;
}

export function getRequestHostCandidates(req?: HeaderBearingRequest | null): string[] {
  const candidates: string[] = [];
  if (req?.headers) {
    const xForwardedHost = req.headers.get("x-forwarded-host");
    const host = req.headers.get("host");
    const origin = req.headers.get("origin");
    if (xForwardedHost) candidates.push(xForwardedHost);
    if (host) candidates.push(host);
    if (origin) candidates.push(origin);
  }
  if (req?.url) {
    try {
      candidates.push(new URL(req.url).hostname);
    } catch {
      // Ignore relative or unparseable URLs
    }
  }
  return candidates;
}

export function isMainnetListingRequest(req?: HeaderBearingRequest | null): boolean {
  return getRequestHostCandidates(req).some((candidate) =>
    isMainnetListingHost(candidate)
  );
}

export function isProductionOrMainnetRequest(
  req?: HeaderBearingRequest | null
): boolean {
  if (isMainnetListingRequest(req)) return true;
  if (process.env.NODE_ENV === "production") return true;
  if (process.env.VERCEL_ENV === "production") return true;
  return false;
}

export function isLockedDevSeedPath(pathname: string): boolean {
  const clean = pathname.trim().toLowerCase();
  return LOCKED_DEV_SEED_PREFIXES.some(
    (prefix) => clean === prefix || clean.startsWith(`${prefix}/`)
  );
}

export function isMainnetBlockedMutationPath(
  pathname: string,
  method: string
): { blocked: true; error: string; message: string } | { blocked: false } {
  const upperMethod = method.trim().toUpperCase();
  if (!MUTATING_METHODS.has(upperMethod)) {
    return { blocked: false };
  }

  const clean = pathname.trim().toLowerCase();

  if (/^\/api\/pos\/orders\/[^/]+\/pay-cash(?:\/|$)/.test(clean)) {
    return {
      blocked: true,
      error: "MAINNET_FIAT_CASH_DISABLED",
      message:
        "Fiat/cash POS checkout is disabled on Mainnet listing hosts. All Mainnet transactions must be conducted in Pi.",
    };
  }

  if (clean === "/api/mint" || clean.startsWith("/api/mint/")) {
    return {
      blocked: true,
      error: "MAINNET_MBZR_MINT_DISABLED",
      message:
        "PI-to-mBZR minting mutations are disabled on Mainnet listing hosts. Mainnet transactions are Pi-only.",
    };
  }

  if (clean === "/api/redeem" || clean.startsWith("/api/redeem/")) {
    return {
      blocked: true,
      error: "MAINNET_MBZR_REDEEM_DISABLED",
      message:
        "mBZR-to-PI redemption mutations are disabled on Mainnet listing hosts. Mainnet transactions are Pi-only.",
    };
  }

  if (clean === "/api/swap" || clean.startsWith("/api/swap/")) {
    return {
      blocked: true,
      error: "MAINNET_MBZR_SWAP_DISABLED",
      message:
        "PI/mBZR swap mutations are disabled on Mainnet listing hosts. Mainnet transactions are Pi-only.",
    };
  }

  if (
    clean === "/api/mesh-ledger/genesis" ||
    clean.startsWith("/api/mesh-ledger/genesis/")
  ) {
    return {
      blocked: true,
      error: "MAINNET_MBZR_MINT_DISABLED",
      message:
        "Genesis mBZR minting mutations are disabled on Mainnet listing hosts. Mainnet transactions are Pi-only.",
    };
  }

  return { blocked: false };
}

export function rejectOnMainnetListingHost(
  req: HeaderBearingRequest | null | undefined,
  error: string,
  message: string
): NextResponse | null {
  if (!isMainnetListingRequest(req)) {
    return null;
  }

  return NextResponse.json(
    {
      success: false,
      error,
      mainnetPolicyEnforced: true,
      message,
    },
    { status: 403 }
  );
}
