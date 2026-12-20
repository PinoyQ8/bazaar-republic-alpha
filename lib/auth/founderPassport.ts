// Location: lib/auth/founderPassport.ts
import crypto from "crypto";
import { NextResponse } from "next/server";

export const PASSPORT_COOKIE_NAME = "bzr_passport";
const DEFAULT_FOUNDER_UID = "5f747bc9-1302-4135-a40d-af7880174f16";
export const PASSPORT_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

export function getFounderUid(): string {
  return (process.env.FOUNDER_PI_UID || DEFAULT_FOUNDER_UID).trim();
}

export function isFounderUid(uid?: string | null): boolean {
  const clean = String(uid || "").trim();
  const founderUid = getFounderUid();
  return Boolean(clean && founderUid && clean === founderUid);
}

function getCookieSecret(): string {
  return (
    process.env.PASSPORT_COOKIE_SECRET ||
    process.env.PI_MAINNET_API_KEY ||
    process.env.PI_TESTNET_API_KEY ||
    process.env.PI_NETWORK_API_KEY ||
    process.env.PI_API_KEY ||
    process.env.STAFF_SESSION_SECRET ||
    ""
  ).trim();
}

export interface PassportCookiePayload {
  uid: string;
  username: string;
  tier: string;
  chamber: string;
  active: boolean;
  isFounder: boolean;
  issuedAt: number;
}

function computeHmac(encoded: string, secret: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(encoded)
    .digest("base64url");
}

export function signPassportToken(payload: PassportCookiePayload): string {
  const secret = getCookieSecret();
  if (!secret) {
    throw new Error("PASSPORT_HMAC_SECRET_MISSING");
  }

  const normalized: PassportCookiePayload = {
    uid: String(payload.uid || "").trim(),
    username: String(payload.username || "").trim(),
    tier: String(payload.tier || "CITIZEN").trim(),
    chamber: String(payload.chamber || "CITIZEN").trim(),
    active: Boolean(payload.active),
    isFounder: Boolean(payload.isFounder),
    issuedAt: Number(payload.issuedAt || Date.now()),
  };

  const encoded = Buffer.from(JSON.stringify(normalized), "utf8").toString("base64url");
  const sig = computeHmac(encoded, secret);
  return `${encoded}.${sig}`;
}

export function verifyPassportToken(token?: string | null): PassportCookiePayload | null {
  const secret = getCookieSecret();
  if (!secret) return null;
  if (!token || typeof token !== "string") return null;

  const dotIndex = token.indexOf(".");
  if (dotIndex <= 0) return null;

  const encoded = token.slice(0, dotIndex);
  const providedSig = token.slice(dotIndex + 1);
  if (!encoded || !providedSig || providedSig.includes(".")) return null;

  const expectedSig = computeHmac(encoded, secret);
  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");

  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as Partial<PassportCookiePayload>;

    const uid = typeof parsed?.uid === "string" ? parsed.uid.trim() : "";
    if (!uid) return null;

    const issuedAt = typeof parsed?.issuedAt === "number" ? parsed.issuedAt : 0;
    if (issuedAt > 0 && Date.now() - issuedAt > PASSPORT_MAX_AGE_SECONDS * 1000) {
      return null;
    }

    return {
      uid,
      username: typeof parsed?.username === "string" ? parsed.username.trim() : "",
      tier: typeof parsed?.tier === "string" && parsed.tier.trim() ? parsed.tier.trim() : "CITIZEN",
      chamber: typeof parsed?.chamber === "string" && parsed.chamber.trim() ? parsed.chamber.trim() : "CITIZEN",
      active: Boolean(parsed?.active),
      isFounder: Boolean(parsed?.isFounder) || isFounderUid(uid),
      issuedAt,
    };
  } catch {
    return null;
  }
}

export interface PassportCookieOptions {
  crossSiteHttps?: boolean;
  secure?: boolean;
}

function resolvePassportCookieFlags(options?: PassportCookieOptions): {
  secure: boolean;
  sameSite: "none" | "lax";
} {
  const isHttps =
    options?.secure !== undefined
      ? Boolean(options.secure)
      : options?.crossSiteHttps !== undefined
      ? Boolean(options.crossSiteHttps)
      : process.env.NODE_ENV === "production";

  return {
    secure: isHttps,
    sameSite: isHttps ? "none" : "lax",
  };
}

export function attachPassportCookie(
  res: NextResponse,
  payload: PassportCookiePayload,
  options?: PassportCookieOptions
): NextResponse {
  const token = signPassportToken(payload);
  const { secure, sameSite } = resolvePassportCookieFlags(options);

  res.cookies.set(PASSPORT_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite,
    secure,
    path: "/",
    maxAge: PASSPORT_MAX_AGE_SECONDS,
  });
  return res;
}

export function clearPassportCookie(
  res: NextResponse,
  options?: PassportCookieOptions
): NextResponse {
  const { secure, sameSite } = resolvePassportCookieFlags(options);

  res.cookies.set(PASSPORT_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite,
    secure,
    path: "/",
    maxAge: 0,
  });
  return res;
}