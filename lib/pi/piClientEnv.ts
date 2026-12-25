// Location: lib/pi/piClientEnv.ts
// Client-safe host-aware Mainnet/Testnet resolution for Pi SDK init & OAuth client_id.

export const CANONICAL_MAINNET_PINET_ORIGIN = "https://bazaardao6650.pinet.com";
export const CANONICAL_TESTNET_PINET_ORIGIN = "https://bazaarrepublic3496.pinet.com";
export const CANONICAL_MAINNET_FRONTEND_ORIGIN = "https://project-bazaar-mainnet.vercel.app";
export const CANONICAL_TESTNET_FRONTEND_ORIGIN = "https://mesh-academy-alpha.vercel.app";

const MAINNET_EXACT_HOSTS = new Set([
  "bazaardao6650.pinet.com",
  "project-bazaar-mainnet.vercel.app",
]);

const TESTNET_EXACT_HOSTS = new Set([
  "bazaarrepublic3496.pinet.com",
  "mesh-academy-alpha.vercel.app",
  "localhost",
  "127.0.0.1",
  "::1",
  "[::1]",
]);

export function normalizeHostname(rawHost?: string | null): string {
  if (!rawHost) return "";
  const firstCandidate = rawHost.split(",")[0] ?? "";
  return firstCandidate
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .split("/")[0]
    .split(":")[0];
}

function getCurrentBrowserHostname(): string {
  if (typeof window === "undefined") return "";
  return normalizeHostname(window.location.hostname);
}

export function isMainnetHost(rawHost?: string | null): boolean {
  const host =
    rawHost !== undefined ? normalizeHostname(rawHost) : getCurrentBrowserHostname();
  if (!host) return false;
  if (MAINNET_EXACT_HOSTS.has(host)) return true;
  if (host.endsWith(".bazaardao6650.pinet.com")) return true;
  if (host.endsWith(".project-bazaar-mainnet.vercel.app")) return true;
  return false;
}

export function isTestnetHost(rawHost?: string | null): boolean {
  const host =
    rawHost !== undefined ? normalizeHostname(rawHost) : getCurrentBrowserHostname();
  if (!host) return false;
  if (TESTNET_EXACT_HOSTS.has(host)) return true;
  if (host.endsWith(".bazaarrepublic3496.pinet.com")) return true;
  if (host.endsWith(".mesh-academy-alpha.vercel.app")) return true;
  if (host.endsWith(".local")) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  return false;
}

/**
 * Host-aware client Mainnet detection matching TestnetNoticeBanner:
 * - Recognizes Mainnet hosts (`bazaardao6650.pinet.com`, `project-bazaar-mainnet.vercel.app`) as `true`.
 * - Recognizes Testnet/Academy/local hosts as `false`.
 * - Falls back to `NEXT_PUBLIC_PI_SANDBOX === "false"` only when hostname is unavailable/unmatched.
 */
export function resolveIsMainnetClient(rawHost?: string | null): boolean {
  const host =
    rawHost !== undefined ? normalizeHostname(rawHost) : getCurrentBrowserHostname();
  if (isMainnetHost(host)) return true;
  if (isTestnetHost(host)) return false;
  return process.env.NEXT_PUBLIC_PI_SANDBOX === "false";
}

export function isPiBrowserUserAgent(): boolean {
  return (
    typeof navigator !== "undefined" && /PiBrowser/i.test(navigator.userAgent)
  );
}

/**
 * Resolves Pi SDK `sandbox` boolean in a host-aware manner:
 * - Mainnet hosts ALWAYS return `false` regardless of build-time NEXT_PUBLIC_PI_SANDBOX.
 * - Non-Mainnet hosts allow optional `overrideSandbox` for explicit testing,
 *   respect `NEXT_PUBLIC_PI_SANDBOX === "false"`, and otherwise enable sandbox
 *   only when running outside native Pi Browser.
 */
export function resolvePiSandboxMode(options?: {
  hostname?: string | null;
  isPiBrowser?: boolean;
  overrideSandbox?: boolean;
}): boolean {
  const host =
    options?.hostname !== undefined
      ? normalizeHostname(options.hostname)
      : getCurrentBrowserHostname();

  if (isMainnetHost(host)) {
    return false;
  }

  if (typeof options?.overrideSandbox === "boolean") {
    return options.overrideSandbox;
  }

  if (process.env.NEXT_PUBLIC_PI_SANDBOX === "false") {
    return false;
  }

  const inPiBrowser =
    options?.isPiBrowser !== undefined
      ? options.isPiBrowser
      : isPiBrowserUserAgent();

  return !inPiBrowser;
}

/**
 * Resolves Pi OAuth `client_id` dynamically by active host:
 * - Mainnet hosts strictly prefer `NEXT_PUBLIC_PI_MAINNET_CLIENT_ID` (never falling back to Testnet).
 * - Testnet/local hosts prefer `NEXT_PUBLIC_PI_TESTNET_CLIENT_ID`.
 */
export function resolvePiClientId(options?: {
  hostname?: string | null;
  overrideClientId?: string | null;
}): string {
  const override = options?.overrideClientId?.trim();
  if (override) return override;

  const host =
    options?.hostname !== undefined
      ? normalizeHostname(options.hostname)
      : getCurrentBrowserHostname();

  if (isMainnetHost(host)) {
    return (process.env.NEXT_PUBLIC_PI_MAINNET_CLIENT_ID || "").trim();
  }

  if (isTestnetHost(host)) {
    return (
      process.env.NEXT_PUBLIC_PI_TESTNET_CLIENT_ID ||
      process.env.NEXT_PUBLIC_PI_CLIENT_ID ||
      ""
    ).trim();
  }

  const isMainnetEnv = process.env.NEXT_PUBLIC_PI_SANDBOX === "false";
  return (
    (isMainnetEnv
      ? process.env.NEXT_PUBLIC_PI_MAINNET_CLIENT_ID
      : process.env.NEXT_PUBLIC_PI_TESTNET_CLIENT_ID) ||
    process.env.NEXT_PUBLIC_PI_CLIENT_ID ||
    ""
  ).trim();
}

type PiSdkInitWindow = Window & {
  __PI_INITIALIZED__?: boolean;
};

/**
 * Initializes `window.Pi` at most once per window lifecycle using a single
 * shared guard flag (`__PI_INITIALIZED__`) and host-aware `sandbox` mode.
 */
export function ensurePiSdkInitialized(
  pi?: Window["Pi"] | null,
  options?: {
    hostname?: string | null;
    isPiBrowser?: boolean;
    overrideSandbox?: boolean;
  }
): boolean {
  if (typeof window === "undefined") return false;
  const targetPi = pi ?? window.Pi;
  if (!targetPi || typeof targetPi.init !== "function") {
    return false;
  }

  const win = window as unknown as PiSdkInitWindow;
  if (win.__PI_INITIALIZED__) {
    return true;
  }

  const sandbox = resolvePiSandboxMode(options);
  try {
    targetPi.init({ version: "2.0", sandbox });
  } catch {
    // Ignore if Pi SDK was already initialized on this window
  }
  win.__PI_INITIALIZED__ = true;
  return true;
}

/**
 * Resolves the verified Pi Sign-in OAuth origin for a given browser origin.
 * Pi Developer Portal rejects `.pinet.com` proxy hosts as OAuth redirect URIs,
 * so Web OAuth initiated on a `.pinet.com` host must hand off to the verified
 * `frontend_url` origin before writing `sessionStorage.pi_oauth_state`.
 */
export function resolvePiOAuthOrigin(rawOrigin?: string | null): string {
  const fallbackOrigin =
    rawOrigin && rawOrigin.trim()
      ? rawOrigin.trim().replace(/\/+$/, "")
      : typeof window !== "undefined"
      ? window.location.origin
      : CANONICAL_MAINNET_FRONTEND_ORIGIN;

  const host = normalizeHostname(fallbackOrigin);
  if (
    host === "bazaardao6650.pinet.com" ||
    host.endsWith(".bazaardao6650.pinet.com")
  ) {
    return CANONICAL_MAINNET_FRONTEND_ORIGIN;
  }
  if (
    host === "bazaarrepublic3496.pinet.com" ||
    host.endsWith(".bazaarrepublic3496.pinet.com")
  ) {
    return CANONICAL_TESTNET_FRONTEND_ORIGIN;
  }
  return fallbackOrigin;
}

export function resolvePiOAuthHandoff(rawOrigin?: string | null): {
  needsHandoff: boolean;
  targetOrigin: string;
  redirectUri: string;
} {
  const currentOrigin =
    rawOrigin && rawOrigin.trim()
      ? rawOrigin.trim().replace(/\/+$/, "")
      : typeof window !== "undefined"
      ? window.location.origin
      : CANONICAL_MAINNET_FRONTEND_ORIGIN;

  const targetOrigin = resolvePiOAuthOrigin(currentOrigin);
  return {
    needsHandoff: targetOrigin !== currentOrigin,
    targetOrigin,
    redirectUri: `${targetOrigin}/signin/callback`,
  };
}
