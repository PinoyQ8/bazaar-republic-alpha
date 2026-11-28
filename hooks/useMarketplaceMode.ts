"use client";

import { useEffect, useState, useCallback } from "react";

export type MarketplaceMode = "lan" | "web";

export interface MarketplaceModeConfig {
  mode: MarketplaceMode;
  isLan: boolean;
  isWeb: boolean;
  /** Base URL for API/asset calls: empty string uses relative routes */
  apiBaseUrl: string;
  /** Whether browser is on HTTPS (required for WebAuthn/passkeys & standard Pi SDK flows) */
  isSecureContext: boolean;
  /** Whether live on-chain escrow / remote settlement actions should be enabled */
  canRunOnChainEscrow: boolean;
  /** Allow instant local cart & off-chain mBZR flow */
  allowLocalFastFlow: boolean;
}

const STORAGE_KEY = "bazaar_marketplace_mode";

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

export function resolveMarketplaceMode(overrideMode?: MarketplaceMode): MarketplaceMode {
  if (overrideMode === "lan" || overrideMode === "web") {
    return overrideMode;
  }

  // 1. Explicit build/runtime env override if set to 'lan' or 'web'
  const envMode = process.env.NEXT_PUBLIC_MARKET_MODE?.toLowerCase();
  if (envMode === "lan" || envMode === "web") {
    return envMode;
  }

  // 2. SSR fallback: default to web unless NEXT_PUBLIC_SOLOHOST_URL is explicitly set
  if (typeof window === "undefined") {
    return process.env.NEXT_PUBLIC_SOLOHOST_URL ? "lan" : "web";
  }

  // 3. Client-side user/node preference in localStorage
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)?.toLowerCase();
    if (saved === "lan" || saved === "web") {
      return saved;
    }
  } catch {
    // Ignore storage access errors in restricted webviews
  }

  // 4. Infer from current origin hostname
  return isPrivateOrLanHost(window.location.hostname) ? "lan" : "web";
}

export function getMarketplaceModeConfig(overrideMode?: MarketplaceMode): MarketplaceModeConfig {
  const mode = resolveMarketplaceMode(overrideMode);
  const isLan = mode === "lan";
  const isWeb = mode === "web";

  const isSecureContext =
    typeof window !== "undefined"
      ? Boolean(window.isSecureContext || window.location.protocol === "https:")
      : true;

  // Use relative routes by default so both LAN IP/proxy and HTTPS domains work without CORS drift
  const apiBaseUrl = isLan
    ? process.env.NEXT_PUBLIC_LAN_API_BASE_URL || ""
    : process.env.NEXT_PUBLIC_WEB_API_BASE_URL || "";

  return {
    mode,
    isLan,
    isWeb,
    apiBaseUrl,
    isSecureContext,
    canRunOnChainEscrow: isWeb || isSecureContext,
    allowLocalFastFlow: true,
  };
}

export function useMarketplaceMode(initialOverride?: MarketplaceMode) {
  const [config, setConfig] = useState<MarketplaceModeConfig>(() =>
    getMarketplaceModeConfig(initialOverride)
  );

  const syncMode = useCallback(
    (nextOverride?: MarketplaceMode) => {
      setConfig(getMarketplaceModeConfig(nextOverride ?? initialOverride));
    },
    [initialOverride]
  );

  useEffect(() => {
    syncMode(initialOverride);

    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        syncMode(initialOverride);
      }
    };

    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [initialOverride, syncMode]);

  const setMarketplaceMode = useCallback(
    (nextMode: MarketplaceMode) => {
      try {
        window.localStorage.setItem(STORAGE_KEY, nextMode);
      } catch {
        // Ignore storage errors
      }
      setConfig(getMarketplaceModeConfig(nextMode));
    },
    []
  );

  return {
    ...config,
    setMarketplaceMode,
    refreshMode: () => syncMode(initialOverride),
  };
}