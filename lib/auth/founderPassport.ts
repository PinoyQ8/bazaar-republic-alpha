import crypto from "crypto";
import { NextResponse } from "next/server";

export const PASSPORT_COOKIE_NAME = "bzr_passport";
const DEFAULT_FOUNDER_UID = "5f747bc9-1302-4135-a40d-af7880174f16";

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
    process.env.PI_NETWORK_API_KEY ||
    process.env.PI_API_KEY ||
    "bazaar-republic-passport-v1"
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

export function signPassportToken(payload: PassportCookiePayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getCookieSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function attachPassportCookie(
  res: NextResponse,
  payload: PassportCookiePayload
): NextResponse {
  const token = signPassportToken(payload);
  res.cookies.set(PASSPORT_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}
