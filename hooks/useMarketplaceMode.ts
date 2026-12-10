"use client";

import { useEffect, useState, useCallback } from "react";

export type MarketplaceMode = "lan" | "web";
export type SoloHostOperatingMode = "hybrid" | "lan_only" | "remote";
export type EffectiveNetworkMode = "lan" | "web" | "offline_lan";

export interface RuntimeConfigPayload {
  mode: SoloHostOperatingMode;
  lanIp: string | null;
  lanPort: number;
  lanOrigin: string | null;
  publicOrigin: string | null;
  storeName: string;
  currency: string;
  taxRateBps: number;
  allowOfflineCash: boolean;
  vaultContractId: string;
  wanReachable: boolean;
  posEnabled?: boolean;
  isSoloHost?: boolean;
  nodeId?: string | null;
  nodeLabel?: string | null;
  checkedAt?: string;
}

export interface MarketplaceModeConfig {
  mode: MarketplaceMode;
  isLan: boolean;
  isWeb: boolean;
  /** SoloHost server operating mode from /api/runtime-config */
  solohostMode: SoloHostOperatingMode;
  /** Effective operating mode combining SoloHost mode, WAN probe, and browser online status */
  effectiveMode: EffectiveNetworkMode;
  /** Base URL for API/asset calls: empty string uses relative routes */
  apiBaseUrl: string;
  /** Whether browser is on HTTPS (required for WebAuthn/passkeys & standard Pi SDK flows) */
  isSecureContext: boolean;
  /** Whether live on-chain escrow / remote settlement actions should be enabled */
  canRunOnChainEscrow: boolean;
  /** Allow instant local cart & off-chain mBZR flow */
  allowLocalFastFlow: boolean;
  /** Resolved host LAN IP & origin from /api/runtime-config */
  lanIp: string | null;
  lanPort: number;
  lanOrigin: string | null;
  /** Resolved public HTTPS origin from /api/runtime-config */
  publicOrigin: string | null;
  /** Server-reported WAN reachability from /api/runtime-config */
  wanReachable: boolean;
  /** Browser navigator.onLine status */
  browserOnline: boolean;
  /** Combined WAN availability: browser online + server WAN reachable + not lan_only */
  wanAvailable: boolean;
  /** Whether /api/runtime-config has loaded at least once */
  runtimeLoaded: boolean;
  /** Non-secret store runtime metadata */
  storeName: string | null;
  currency: string;
  taxRateBps: number;
  allowOfflineCash: boolean;
  vaultContractId: string | null;
}

const STORAGE_KEY = "bazaar_marketplace_mode";
const RUNTIME_CACHE_TTL_MS = 10_000;

let cachedRuntime: { data: RuntimeConfigPayload; fetchedAt: number } | null = null;
let inFlightRuntimeFetch: Promise<RuntimeConfigPayload | null> | null = null;

function isPrivateOrLanHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host === "::1") {
    return true;
  }
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (host.endsWith(".local")) return true;
  return false;
}

function getBrowserOnline(): boolean {
  if (typeof navigator === "undefined") return true;
  return navigator.onLine !== false;
}

function readSavedPreference(): MarketplaceMode | null {
  if (typeof window === "undefined") return null;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)?.toLowerCase();
    if (saved === "lan" || saved === "web") {
      return saved;
    }
  } catch {
    // Ignore storage access errors in restricted webviews
  }
  return null;
}

function normalizeSoloHostMode(raw?: string | null): SoloHostOperatingMode {
  const normalized = String(raw || "")
    .trim()
    .toLowerCase();
  if (normalized === "lan_only" || normalized === "lan-only" || normalized === "lan") {
    return "lan_only";
  }
  if (normalized === "remote" || normalized === "web") {
    return "remote";
  }
  return "hybrid";
}

async function fetchRuntimeConfigClient(
  forceRefresh = false
): Promise<RuntimeConfigPayload | null> {
  if (typeof window === "undefined") return null;

  const now = Date.now();
  if (
    !forceRefresh &&
    cachedRuntime &&
    now - cachedRuntime.fetchedAt < RUNTIME_CACHE_TTL_MS
  ) {
    return cachedRuntime.data;
  }

  if (!forceRefresh && inFlightRuntimeFetch) {
    return inFlightRuntimeFetch;
  }

  const request = (async () => {
    try {
      const res = await fetch("/api/runtime-config", {
        method: "GET",
        cache: "no-store",
        credentials: "include",
      });
      if (!res.ok) return null;
      const payload = (await res.json().catch(() => null)) as RuntimeConfigPayload | null;
      if (!payload || typeof payload !== "object") return null;
      const normalized: RuntimeConfigPayload = {
        ...payload,
        mode: normalizeSoloHostMode(payload.mode),
        wanReachable: Boolean(payload.wanReachable),
        lanPort: typeof payload.lanPort === "number" ? payload.lanPort : 3000,
        lanIp: typeof payload.lanIp === "string" ? payload.lanIp : null,
        lanOrigin: typeof payload.lanOrigin === "string" ? payload.lanOrigin : null,
        publicOrigin:
          typeof payload.publicOrigin === "string" ? payload.publicOrigin : null,
        storeName:
          typeof payload.storeName === "string" ? payload.storeName : "My Bazaar Store",
        currency: typeof payload.currency === "string" ? payload.currency : "PI",
        taxRateBps: typeof payload.taxRateBps === "number" ? payload.taxRateBps : 0,
        allowOfflineCash: payload.allowOfflineCash !== false,
        vaultContractId:
          typeof payload.vaultContractId === "string" ? payload.vaultContractId : "",
      };
      cachedRuntime = { data: normalized, fetchedAt: Date.now() };
      return normalized;
    } catch {
      return null;
    }
  })().finally(() => {
    inFlightRuntimeFetch = null;
  });

  inFlightRuntimeFetch = request;
  return request;
}

export function resolveMarketplaceMode(
  overrideMode?: MarketplaceMode,
  runtime?: RuntimeConfigPayload | null
): MarketplaceMode {
  if (overrideMode === "lan" || overrideMode === "web") {
    return overrideMode;
  }

  // 1. Explicit build/runtime env override if set to 'lan' or 'web'
  const envMode = process.env.NEXT_PUBLIC_MARKET_MODE?.toLowerCase();
  if (envMode === "lan" || envMode === "web") {
    return envMode;
  }

  // 2. Server-enforced lan_only or offline WAN automatically shifts to LAN
  if (runtime) {
    if (runtime.mode === "lan_only") return "lan";
    if (!runtime.wanReachable) return "lan";
  }

  // 3. SSR fallback: default to web unless NEXT_PUBLIC_SOLOHOST_URL is explicitly set
  if (typeof window === "undefined") {
    return process.env.NEXT_PUBLIC_SOLOHOST_URL ? "lan" : "web";
  }

  // 4. Client-side user/node preference in localStorage
  const saved = readSavedPreference();
  if (saved) {
    return saved;
  }

  // 5. Server remote mode preference
  if (runtime?.mode === "remote") {
    return "web";
  }

  // 6. Infer from current origin hostname
  return isPrivateOrLanHost(window.location.hostname) ? "lan" : "web";
}

export function getMarketplaceModeConfig(
  overrideMode?: MarketplaceMode,
  runtime: RuntimeConfigPayload | null = cachedRuntime?.data ?? null,
  browserOnline: boolean = getBrowserOnline()
): MarketplaceModeConfig {
  const solohostMode: SoloHostOperatingMode = runtime?.mode ?? "hybrid";
  const runtimeLoaded = Boolean(runtime);
  const wanReachable = runtime ? runtime.wanReachable : browserOnline;
  const wanAvailable =
    browserOnline && wanReachable && solohostMode !== "lan_only";

  const baseMode = resolveMarketplaceMode(overrideMode, runtime);
  const mode: MarketplaceMode =
    !overrideMode && !wanAvailable ? "lan" : baseMode;
  const isLan = mode === "lan";
  const isWeb = mode === "web";

  const effectiveMode: EffectiveNetworkMode = !wanAvailable
    ? "offline_lan"
    : isLan
    ? "lan"
    : "web";

  const isSecureContext =
    typeof window !== "undefined"
      ? Boolean(window.isSecureContext || window.location.protocol === "https:")
      : true;

  // Use relative routes by default so both LAN IP/proxy and HTTPS domains work without CORS drift
  const apiBaseUrl = isLan
    ? process.env.NEXT_PUBLIC_LAN_API_BASE_URL || ""
    : process.env.NEXT_PUBLIC_WEB_API_BASE_URL || "";

  const publicOrigin = runtime?.publicOrigin ?? null;
  const lanOrigin = runtime?.lanOrigin ?? null;

  return {
    mode,
    isLan,
    isWeb,
    solohostMode,
    effectiveMode,
    apiBaseUrl,
    isSecureContext,
    canRunOnChainEscrow:
      wanAvailable && (isWeb || isSecureContext || Boolean(publicOrigin)),
    allowLocalFastFlow: true,
    lanIp: runtime?.lanIp ?? null,
    lanPort: runtime?.lanPort ?? 3000,
    lanOrigin,
    publicOrigin,
    wanReachable,
    browserOnline,
    wanAvailable,
    runtimeLoaded,
    storeName: runtime?.storeName ?? null,
    currency: runtime?.currency ?? "PI",
    taxRateBps: runtime?.taxRateBps ?? 0,
    allowOfflineCash: runtime?.allowOfflineCash ?? true,
    vaultContractId: runtime?.vaultContractId ?? null,
  };
}

export function useMarketplaceMode(initialOverride?: MarketplaceMode) {
  const [runtime, setRuntime] = useState<RuntimeConfigPayload | null>(
    () => cachedRuntime?.data ?? null
  );
  const [browserOnline, setBrowserOnline] = useState<boolean>(true);
  const [config, setConfig] = useState<MarketplaceModeConfig>(() =>
    getMarketplaceModeConfig(initialOverride, cachedRuntime?.data ?? null, true)
  );

  const applyConfig = useCallback(
    (
      nextOverride: MarketplaceMode | undefined,
      nextRuntime: RuntimeConfigPayload | null,
      nextOnline: boolean
    ) => {
      setConfig(getMarketplaceModeConfig(nextOverride, nextRuntime, nextOnline));
    },
    []
  );

  const refreshRuntime = useCallback(
    async (forceRefresh = false, nextOverride?: MarketplaceMode) => {
      const onlineNow = getBrowserOnline();
      setBrowserOnline(onlineNow);
      const data = await fetchRuntimeConfigClient(forceRefresh);
      if (data) {
        setRuntime(data);
        applyConfig(nextOverride ?? initialOverride, data, onlineNow);
      } else {
        applyConfig(nextOverride ?? initialOverride, runtime, onlineNow);
      }
      return data;
    },
    [initialOverride, applyConfig, runtime]
  );

  useEffect(() => {
    let active = true;
    const onlineNow = getBrowserOnline();
    setBrowserOnline(onlineNow);
    applyConfig(initialOverride, cachedRuntime?.data ?? null, onlineNow);

    void fetchRuntimeConfigClient(false).then((data) => {
      if (!active) return;
      if (data) {
        setRuntime(data);
        applyConfig(initialOverride, data, getBrowserOnline());
      }
    });

    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        applyConfig(initialOverride, cachedRuntime?.data ?? null, getBrowserOnline());
      }
    };

    const onOnline = () => {
      setBrowserOnline(true);
      applyConfig(initialOverride, cachedRuntime?.data ?? null, true);
      void fetchRuntimeConfigClient(true).then((data) => {
        if (!active || !data) return;
        setRuntime(data);
        applyConfig(initialOverride, data, true);
      });
    };

    const onOffline = () => {
      setBrowserOnline(false);
      applyConfig(
        initialOverride,
        cachedRuntime?.data
          ? { ...cachedRuntime.data, wanReachable: false }
          : null,
        false
      );
    };

    window.addEventListener("storage", onStorage);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      active = false;
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [initialOverride, applyConfig]);

  const setMarketplaceMode = useCallback(
    (nextMode: MarketplaceMode) => {
      try {
        window.localStorage.setItem(STORAGE_KEY, nextMode);
      } catch {
        // Ignore storage errors
      }
      applyConfig(nextMode, runtime, browserOnline);
    },
    [applyConfig, runtime, browserOnline]
  );

  const refreshMode = useCallback(() => {
    void refreshRuntime(true, initialOverride);
  }, [refreshRuntime, initialOverride]);

  return {
    ...config,
    setMarketplaceMode,
    refreshMode,
  };
}
