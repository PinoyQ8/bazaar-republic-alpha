// Location: lib/devSeedRouteGuard.ts
import { NextResponse } from "next/server";
import {
  PASSPORT_COOKIE_NAME,
  verifyPassportToken,
} from "@/lib/auth/founderPassport";
import {
  isMainnetListingRequest,
  isProductionOrMainnetRequest,
  type HeaderBearingRequest,
} from "@/lib/mainnetListingGuard";

function readCookieFromHeader(
  cookieHeader: string | null | undefined,
  cookieName: string
): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    if (key === cookieName) {
      return decodeURIComponent(part.slice(eqIndex + 1).trim());
    }
  }
  return null;
}

/**
 * Blocks unauthenticated access to dev/diagnostic/seed routes in production
 * and Mainnet environments. On Mainnet listing hosts, requires a verified
 * active founder passport (fail-closed when HMAC secret is missing).
 */
export function rejectIfUnauthenticatedDevSeedRoute(
  req: HeaderBearingRequest
): NextResponse | null {
  if (!isProductionOrMainnetRequest(req)) {
    return null;
  }

  const rawCookie = readCookieFromHeader(
    req.headers?.get("cookie"),
    PASSPORT_COOKIE_NAME
  );
  const passport = verifyPassportToken(rawCookie);
  const onMainnet = isMainnetListingRequest(req);

  const authorized = onMainnet
    ? Boolean(passport?.active && passport?.isFounder)
    : Boolean(passport?.active);

  if (authorized) {
    return null;
  }

  return NextResponse.json(
    {
      success: false,
      error: "DEV_SEED_ENDPOINT_LOCKED",
      message:
        "Unauthenticated access to dev/seed endpoints is disabled in production and Mainnet environments.",
    },
    { status: 403 }
  );
}
