// Location: lib/solohost-origin.ts
import os from "os";
import type { NextRequest } from "next/server";
import { resolveSorobanRpcUrl } from "@/lib/soroban-config";

export type SoloHostOperatingMode = "hybrid" | "lan_only" | "remote";

export type ChallengeOriginPurpose =
  | "LOGIN"
  | "ESCROW_ACTION"
  | "PAYMENT"
  | "GUEST_MENU"
  | "DIGITAL_RECEIPT"
  | "STAFF_TABLET_PAIR";

export type ResolvedOriginKind = "PUBLIC" | "LAN" | "FALLBACK";

export interface LanEndpointInfo {
  lanIp: string | null;
  lanPort: number;
  lanOrigin: string | null;
}

export interface ChallengeOriginResolution {
  origin: string;
  originKind: ResolvedOriginKind;
  mode: SoloHostOperatingMode;
  purpose: ChallengeOriginPurpose;
  lanOrigin: string | null;
  publicOrigin: string | null;
  wanAvailable: boolean;
  wanRequired: boolean;
  warningCode: "WAN_REQUIRED" | null;
  warningMessage: string | null;
}

export interface WanProbeResult {
  reachable: boolean;
  checkedAt: number;
}

const HTTPS_PUBLIC_SUFFIXES = [
  ".pinet.com",
  ".solohost.net",
  ".vercel.app",
  ".trycloudflare.com",
];

const LAN_PREFERRED_PURPOSES = new Set<ChallengeOriginPurpose>([
  "GUEST_MENU",
  "DIGITAL_RECEIPT",
  "STAFF_TABLET_PAIR",
]);

const WAN_CACHE_TTL_MS = 20_000;
const WAN_PROBE_TIMEOUT_MS = 2_000;

let wanProbeCache: WanProbeResult | null = null;
let wanProbeInFlight: Promise<WanProbeResult> | null = null;

function stripBrackets(hostname: string): string {
  return hostname.replace(/^\[/, "").replace(/\]$/, "");
}

export function parseSoloHostMode(raw?: string | null): SoloHostOperatingMode {
  const normalized = String(raw || "")
    .trim()
    .toLowerCase();
  if (
    normalized === "lan_only" ||
    normalized === "lan-only" ||
    normalized === "lan"
  ) {
    return "lan_only";
  }
  if (normalized === "remote" || normalized === "web") {
    return "remote";
  }
  return "hybrid";
}

export function normalizeChallengePurpose(
  raw?: string | null
): ChallengeOriginPurpose {
  const upper = String(raw || "LOGIN")
    .trim()
    .toUpperCase();
  switch (upper) {
    case "LOGIN":
    case "ESCROW_ACTION":
    case "PAYMENT":
    case "GUEST_MENU":
    case "DIGITAL_RECEIPT":
    case "STAFF_TABLET_PAIR":
      return upper;
    default:
      return "LOGIN";
  }
}

export function isUnreachableHost(hostname: string): boolean {
  const normalized = stripBrackets(hostname.trim().toLowerCase());
  if (!normalized) return true;
  if (
    normalized === "0.0.0.0" ||
    normalized === "127.0.0.1" ||
    normalized === "localhost" ||
    normalized === "::1" ||
    normalized === "::" ||
    normalized === "0:0:0:0:0:0:0:0" ||
    normalized === "0:0:0:0:0:0:0:1"
  ) {
    return true;
  }
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(normalized)) {
    return true;
  }
  return false;
}

export function isDockerBridgeIpv4(hostname: string): boolean {
  const normalized = stripBrackets(hostname.trim().toLowerCase());
  return /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(normalized);
}

export function isPrivateLanHostname(hostname: string): boolean {
  const normalized = stripBrackets(hostname.trim().toLowerCase());
  if (!normalized || isUnreachableHost(normalized)) return false;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(normalized)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(normalized)) return true;
  if (isDockerBridgeIpv4(normalized)) return true;
  if (normalized.endsWith(".local")) return true;
  return false;
}

function inferProtocolForHost(
  hostWithoutScheme: string,
  preferredProto?: string
): string {
  const cleanProto = preferredProto?.replace(/:$/, "").trim().toLowerCase();
  if (cleanProto === "http" || cleanProto === "https") {
    return cleanProto;
  }
  const lowerHost = hostWithoutScheme.toLowerCase().split("/")[0];
  const hostOnly = lowerHost.split(":")[0];
  const port = lowerHost.includes(":") ? lowerHost.split(":").pop() : "";
  if (
    port === "443" ||
    HTTPS_PUBLIC_SUFFIXES.some((suffix) => hostOnly.endsWith(suffix))
  ) {
    return "https";
  }
  return "http";
}

export function extractReachableHostname(
  rawValue: string | null | undefined
): string | null {
  const trimmed = String(rawValue || "").trim();
  if (!trimmed) return null;
  try {
    const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
      ? trimmed
      : `http://${trimmed}`;
    const parsed = new URL(withScheme);
    const host = stripBrackets(parsed.hostname.trim());
    if (!host || isUnreachableHost(host)) return null;
    return host;
  } catch {
    return null;
  }
}

export function parseReachableOrigin(
  rawValue: string | null | undefined,
  opts?: { defaultProtocol?: string; defaultPort?: string }
): string | null {
  const trimmed = (rawValue || "").trim();
  if (!trimmed) return null;

  try {
    const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed);
    let candidate = trimmed;

    if (!hasScheme) {
      const proto = inferProtocolForHost(trimmed, opts?.defaultProtocol);
      const authority = trimmed.split("/")[0];
      const hasPort = authority.startsWith("[")
        ? /\]:\d+$/.test(authority)
        : /:\d+$/.test(authority);
      const fallbackPort = (opts?.defaultPort || "").trim();
      const shouldAppendPort =
        !hasPort &&
        Boolean(fallbackPort) &&
        ((proto === "http" && fallbackPort !== "80") ||
          (proto === "https" && fallbackPort !== "443")) &&
        !HTTPS_PUBLIC_SUFFIXES.some((suffix) =>
          authority.toLowerCase().endsWith(suffix)
        );
      candidate = `${proto}://${authority}${shouldAppendPort ? `:${fallbackPort}` : ""}`;
    }

    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (isUnreachableHost(parsed.hostname)) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function resolveLanPort(req?: NextRequest): number {
  const candidates = [
    process.env.SOLOHOST_LAN_PORT,
    process.env.PORT,
    req?.nextUrl?.port,
  ];
  for (const raw of candidates) {
    const parsed = Number.parseInt(String(raw ?? "").trim(), 10);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 65535) {
      return parsed;
    }
  }
  return 3000;
}

function detectLocalLanIpv4(): string | null {
  const interfaces = os.networkInterfaces();
  const candidates: string[] = [];

  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const iface of entries) {
      if (
        iface.family === "IPv4" &&
        !iface.internal &&
        !isUnreachableHost(iface.address)
      ) {
        candidates.push(iface.address);
      }
    }
  }

  // Prefer store LAN subnets (192.168.x.x, 10.x.x.x) and ignore Docker bridge (172.16-31.x.x)
  return (
    candidates.find((ip) => ip.startsWith("192.168.")) ||
    candidates.find((ip) => ip.startsWith("10.")) ||
    null
  );
}

/**
 * Resolves the store LAN endpoint (`lanIp`, `lanPort`, `lanOrigin`) with priority:
 * 1. Explicit SOLOHOST_LAN_IP (+ SOLOHOST_LAN_PORT / lanPort defaulting to 3000)
 * 2. Valid incoming RFC1918 LAN Host header (ignoring localhost, 127.0.0.1, 0.0.0.0,
 *    and Docker bridge 172.16-31.* unless explicitly configured)
 * 3. SOLOHOST_FALLBACK_HOST
 * 4. NODE_IP
 * 5. Best-effort non-Docker host interface IPv4 (192.168.x.x / 10.x.x.x)
 */
export function resolveLanEndpoint(req?: NextRequest): LanEndpointInfo {
  const lanPort = resolveLanPort(req);
  const portStr = String(lanPort);

  const explicitLanIp = process.env.SOLOHOST_LAN_IP?.trim();
  if (explicitLanIp) {
    const host = extractReachableHostname(explicitLanIp);
    const origin = parseReachableOrigin(explicitLanIp, {
      defaultProtocol: "http",
      defaultPort: portStr,
    });
    if (host && origin) {
      return { lanIp: host, lanPort, lanOrigin: origin };
    }
  }

  const configuredHostMatches = new Set(
    [
      process.env.SOLOHOST_LAN_IP,
      process.env.SOLOHOST_FALLBACK_HOST,
      process.env.NODE_IP,
    ]
      .map((val) => extractReachableHostname(val)?.toLowerCase() || "")
      .filter(Boolean)
  );

  const hostHeader = req?.headers.get("host")?.trim() || "";
  if (hostHeader) {
    const hostOnly = extractReachableHostname(hostHeader);
    const allowDockerBridge =
      hostOnly !== null && configuredHostMatches.has(hostOnly.toLowerCase());
    if (
      hostOnly &&
      isPrivateLanHostname(hostOnly) &&
      (!isDockerBridgeIpv4(hostOnly) || allowDockerBridge)
    ) {
      const origin = parseReachableOrigin(hostHeader, {
        defaultProtocol: "http",
        defaultPort: portStr,
      });
      if (origin) {
        return { lanIp: hostOnly, lanPort, lanOrigin: origin };
      }
    }
  }

  for (const fallback of [
    process.env.SOLOHOST_FALLBACK_HOST,
    process.env.NODE_IP,
  ]) {
    const host = extractReachableHostname(fallback);
    const origin = parseReachableOrigin(fallback, {
      defaultProtocol: "http",
      defaultPort: portStr,
    });
    if (host && origin) {
      return { lanIp: host, lanPort, lanOrigin: origin };
    }
  }

  const detectedIp = detectLocalLanIpv4();
  if (detectedIp) {
    const origin = parseReachableOrigin(detectedIp, {
      defaultProtocol: "http",
      defaultPort: portStr,
    });
    if (origin) {
      return { lanIp: detectedIp, lanPort, lanOrigin: origin };
    }
  }

  return { lanIp: null, lanPort, lanOrigin: null };
}

export function resolveLanOrigin(req?: NextRequest): string | null {
  return resolveLanEndpoint(req).lanOrigin;
}

/**
 * Resolves the public HTTPS origin for Pi Browser & remote access with priority:
 * 1. SOLOHOST_PUBLIC_URL
 * 2. HTTPS x-forwarded-host (non-private LAN)
 * 3. NEXT_PUBLIC_APP_URL
 */
export function resolvePublicOrigin(req?: NextRequest): string | null {
  const publicUrl = parseReachableOrigin(process.env.SOLOHOST_PUBLIC_URL, {
    defaultProtocol: "https",
  });
  if (publicUrl) {
    return publicUrl;
  }

  const forwardedHost =
    req?.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || "";
  const forwardedProto =
    req?.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase() ||
    "";

  if (forwardedHost) {
    const hostOnly = extractReachableHostname(forwardedHost);
    const isKnownHttpsSuffix =
      hostOnly !== null &&
      HTTPS_PUBLIC_SUFFIXES.some((suffix) =>
        hostOnly.toLowerCase().endsWith(suffix)
      );
    const isHttpsForwarded =
      forwardedProto === "https" ||
      (!forwardedProto && isKnownHttpsSuffix);

    if (hostOnly && !isPrivateLanHostname(hostOnly) && isHttpsForwarded) {
      const resolved = parseReachableOrigin(forwardedHost, {
        defaultProtocol: "https",
      });
      if (resolved) {
        return resolved;
      }
    }
  }

  const appUrl = parseReachableOrigin(process.env.NEXT_PUBLIC_APP_URL, {
    defaultProtocol: "https",
  });
  if (appUrl) {
    return appUrl;
  }

  return null;
}

async function probeUrlReachable(url: string): Promise<boolean> {
  try {
    await fetch(url, {
      method: "HEAD",
      cache: "no-store",
      signal: AbortSignal.timeout(WAN_PROBE_TIMEOUT_MS),
    });
    // Any HTTP response (even 401/404/405) proves TCP+TLS WAN reachability
    return true;
  } catch {
    return false;
  }
}

export async function checkWanReachableCached(
  modeOverride?: SoloHostOperatingMode
): Promise<WanProbeResult> {
  const mode = modeOverride ?? parseSoloHostMode(process.env.SOLOHOST_MODE);
  if (mode === "lan_only") {
    return { reachable: false, checkedAt: Date.now() };
  }

  const now = Date.now();
  if (wanProbeCache && now - wanProbeCache.checkedAt < WAN_CACHE_TTL_MS) {
    return wanProbeCache;
  }

  if (wanProbeInFlight) {
    return wanProbeInFlight;
  }

  wanProbeInFlight = (async () => {
    const rpcUrl = resolveSorobanRpcUrl();
    const rpcOk = await probeUrlReachable(rpcUrl);
    const reachable = rpcOk || (await probeUrlReachable("https://api.minepi.com"));
    const result: WanProbeResult = { reachable, checkedAt: Date.now() };
    wanProbeCache = result;
    return result;
  })().finally(() => {
    wanProbeInFlight = null;
  });

  return wanProbeInFlight;
}

export function resetWanProbeCache(): void {
  wanProbeCache = null;
  wanProbeInFlight = null;
}

/**
 * Resolves QR challenge origin + WAN availability metadata according to SOLOHOST_MODE,
 * challenge purpose, and WAN health:
 * - LAN-preferring flows (`GUEST_MENU`, `DIGITAL_RECEIPT`, `STAFF_TABLET_PAIR`) prefer `lanOrigin`
 *   whenever `mode !== 'remote'`.
 * - WAN-requiring flows (`PAYMENT`, `LOGIN`, `ESCROW_ACTION`) pick `publicOrigin` when WAN is reachable
 *   and a public origin exists, and surface `warningCode: 'WAN_REQUIRED'` when WAN is offline,
 *   `SOLOHOST_MODE === 'lan_only'`, or no public HTTPS origin is configured.
 */
export function resolveChallengeOriginDetails(
  req: NextRequest,
  opts?: {
    purpose?: string;
    wanReachable?: boolean;
    mode?: SoloHostOperatingMode;
  }
): ChallengeOriginResolution {
  const mode = opts?.mode ?? parseSoloHostMode(process.env.SOLOHOST_MODE);
  const purpose = normalizeChallengePurpose(opts?.purpose);
  const lanPort = resolveLanPort(req);
  const fallbackOrigin = `http://127.0.0.1:${lanPort}`;

  const lanOrigin = resolveLanOrigin(req);
  const publicOrigin = resolvePublicOrigin(req);
  const wanAvailable =
    mode === "lan_only" ? false : opts?.wanReachable ?? true;

  // 1. Local store LAN flows prefer lanOrigin whenever not forced into remote mode
  if (LAN_PREFERRED_PURPOSES.has(purpose)) {
    if (mode !== "remote" && lanOrigin) {
      return {
        origin: lanOrigin,
        originKind: "LAN",
        mode,
        purpose,
        lanOrigin,
        publicOrigin,
        wanAvailable,
        wanRequired: false,
        warningCode: null,
        warningMessage: null,
      };
    }

    if (publicOrigin) {
      return {
        origin: publicOrigin,
        originKind: "PUBLIC",
        mode,
        purpose,
        lanOrigin,
        publicOrigin,
        wanAvailable,
        wanRequired: false,
        warningCode: null,
        warningMessage: null,
      };
    }

    return {
      origin: lanOrigin || fallbackOrigin,
      originKind: lanOrigin ? "LAN" : "FALLBACK",
      mode,
      purpose,
      lanOrigin,
      publicOrigin,
      wanAvailable,
      wanRequired: false,
      warningCode: null,
      warningMessage: null,
    };
  }

  // 2. WAN-requiring Pi flows (LOGIN | PAYMENT | ESCROW_ACTION)
  if (mode === "lan_only" || !wanAvailable) {
    const resolvedOrigin = lanOrigin || publicOrigin || fallbackOrigin;
    const originKind: ResolvedOriginKind = lanOrigin
      ? "LAN"
      : publicOrigin
      ? "PUBLIC"
      : "FALLBACK";

    return {
      origin: resolvedOrigin,
      originKind,
      mode,
      purpose,
      lanOrigin,
      publicOrigin,
      wanAvailable: false,
      wanRequired: true,
      warningCode: "WAN_REQUIRED",
      warningMessage:
        mode === "lan_only"
          ? "SoloHost is running in LAN-only mode. Pi Wallet and Pi Sign-In require internet/HTTPS, while local store LAN operations remain available."
          : "Internet (WAN) is currently offline. Pi Wallet and Pi Sign-In require internet/HTTPS, while local store LAN operations remain available.",
    };
  }

  // WAN is reachable and a public HTTPS origin exists
  if (publicOrigin) {
    return {
      origin: publicOrigin,
      originKind: "PUBLIC",
      mode,
      purpose,
      lanOrigin,
      publicOrigin,
      wanAvailable: true,
      wanRequired: false,
      warningCode: null,
      warningMessage: null,
    };
  }

  // Check if incoming request itself is a non-private reachable origin (e.g. custom domain without proxy headers)
  const reqHostOrigin = parseReachableOrigin(req.headers.get("host")?.trim(), {
    defaultProtocol: req.nextUrl.protocol.replace(":", "") || "http",
  });
  if (
    reqHostOrigin &&
    !isPrivateLanHostname(extractReachableHostname(reqHostOrigin) || "")
  ) {
    return {
      origin: reqHostOrigin,
      originKind: "PUBLIC",
      mode,
      purpose,
      lanOrigin,
      publicOrigin: reqHostOrigin,
      wanAvailable: true,
      wanRequired: false,
      warningCode: null,
      warningMessage: null,
    };
  }

  // WAN is online, but no public HTTPS origin is configured -> use LAN origin if reachable on store Wi-Fi
  if (lanOrigin) {
    return {
      origin: lanOrigin,
      originKind: "LAN",
      mode,
      purpose,
      lanOrigin,
      publicOrigin: null,
      wanAvailable: true,
      wanRequired: true,
      warningCode: "WAN_REQUIRED",
      warningMessage:
        "No public HTTPS origin (SOLOHOST_PUBLIC_URL) is configured. Pi Wallet / Pi Sign-In requires HTTPS for remote access; local store Wi-Fi QR is shown below.",
    };
  }

  return {
    origin: fallbackOrigin,
    originKind: "FALLBACK",
    mode,
    purpose,
    lanOrigin: null,
    publicOrigin: null,
    wanAvailable: false,
    wanRequired: true,
    warningCode: "WAN_REQUIRED",
    warningMessage:
      "No reachable public HTTPS or store LAN origin is configured. Set SOLOHOST_PUBLIC_URL for Pi Browser or SOLOHOST_LAN_IP for store Wi-Fi.",
  };
}

/**
 * Backward-compatible helper returning the resolved origin string for QR payloads.
 */
export function resolveChallengeOrigin(
  req: NextRequest,
  opts?: {
    purpose?: string;
    wanReachable?: boolean;
    mode?: SoloHostOperatingMode;
  }
): string {
  return resolveChallengeOriginDetails(req, opts).origin;
}
