// Location: context/RealmContext.tsx
"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import {
  isMainnetHost,
  isTestnetHost,
  resolveIsMainnetClient,
} from "@/lib/pi/piClientEnv";

interface RealmContextValue {
  isMainnet: boolean;
}

const RealmContext = createContext<RealmContextValue | null>(null);

interface RealmProviderProps {
  initialIsMainnet: boolean;
  children: React.ReactNode;
}

/**
 * Propagates the server-resolved host realm (`initialIsMainnet` from request headers)
 * into client components so SSR HTML and client hydration match with zero Testnet flash.
 */
export function RealmProvider({
  initialIsMainnet,
  children,
}: RealmProviderProps) {
  const [isMainnet, setIsMainnet] = useState<boolean>(initialIsMainnet);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const host = window.location.hostname;
    if (isMainnetHost(host)) {
      setIsMainnet(true);
    } else if (isTestnetHost(host)) {
      setIsMainnet(false);
    }
  }, []);

  return (
    <RealmContext.Provider value={{ isMainnet }}>
      {children}
    </RealmContext.Provider>
  );
}

export function useIsMainnet(overrideInitial?: boolean): boolean {
  const ctx = useContext(RealmContext);
  const [fallbackIsMainnet, setFallbackIsMainnet] = useState<boolean>(() => {
    if (typeof overrideInitial === "boolean") return overrideInitial;
    if (ctx) return ctx.isMainnet;
    return process.env.NEXT_PUBLIC_PI_SANDBOX === "false";
  });

  useEffect(() => {
    if (ctx || typeof window === "undefined") return;
    setFallbackIsMainnet(resolveIsMainnetClient(window.location.hostname));
  }, [ctx]);

  if (ctx) return ctx.isMainnet;
  return fallbackIsMainnet;
}
