import crypto from "crypto";

export const DEMO_COOKIE_NAME = "bzr_demo_session";
export const DEMO_DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

export interface DemoSessionPayload {
  isDemo: true;
  readOnly: true;
  role: "DEMO_READ_ONLY";
  exp: number;
}

function getDemoSecret(): string | null {
  if (process.env.ENABLE_MAINNET_DEMO !== "true") {
    return null;
  }
  const secret = (process.env.MAINNET_DEMO_SECRET || "").trim();
  return secret.length >= 16 ? secret : null;
}

export function isMainnetDemoEnabled(): boolean {
  return getDemoSecret() !== null;
}

export function createDemoSessionCookieValue(
  ttlMs: number = DEMO_DEFAULT_TTL_MS
): string | null {
  const secret = getDemoSecret();
  if (!secret) return null;

  const safeTtl =
    Number.isFinite(ttlMs) && ttlMs > 0 ? Math.floor(ttlMs) : DEMO_DEFAULT_TTL_MS;

  const payload: DemoSessionPayload = {
    isDemo: true,
    readOnly: true,
    role: "DEMO_READ_ONLY",
    exp: Date.now() + safeTtl,
  };

  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = crypto
    .createHmac("sha256", secret)
    .update(encoded)
    .digest("base64url");

  return `${encoded}.${signature}`;
}

export function verifyDemoSessionCookie(
  rawCookie?: string | null
): DemoSessionPayload | null {
  const secret = getDemoSecret();
  if (!secret || !rawCookie) return null;

  const parts = rawCookie.split(".");
  if (parts.length !== 2) return null;

  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(encoded)
    .digest("base64url");

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as DemoSessionPayload;

    if (
      parsed?.isDemo !== true ||
      parsed?.readOnly !== true ||
      parsed?.role !== "DEMO_READ_ONLY" ||
      typeof parsed?.exp !== "number" ||
      !Number.isFinite(parsed.exp)
    ) {
      return null;
    }

    if (Date.now() > parsed.exp) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

export function extractCookieValue(
  cookieHeader: string | null,
  cookieName: string = DEMO_COOKIE_NAME
): string | null {
  if (!cookieHeader) return null;
  const cookies = cookieHeader.split(";");
  for (const part of cookies) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    if (name === cookieName) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}