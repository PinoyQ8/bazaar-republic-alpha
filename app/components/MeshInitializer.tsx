"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/app/context/AuthContext";
interface PioneerIdentity {
  uid: string;
  username: string;
}

interface MeshContextType {
  isPiReady: boolean;
  isAuthenticated: boolean;
  accessToken: string | null;
  user: PioneerIdentity | null;
}

const MeshContext = createContext<MeshContextType>({
  isPiReady: false,
  isAuthenticated: false,
  accessToken: null,
  user: null,
});

export function MeshInitializer({ children }: { children: React.ReactNode }) {
  const [isSyncing, setIsSyncing] = useState(true);
  const { pioneer, syncSessionFromServer } = useAuth();
  const initAttempted = useRef(false);

  useEffect(() => {
    if (initAttempted.current) return;
    initAttempted.current = true;

    let cancelled = false;

    const initMesh = async () => {
      try {
        if (typeof window !== "undefined" && window.Pi?.init) {
          const isPiBrowser = /PiBrowser/i.test(navigator.userAgent);
          try {
            window.Pi.init({ version: "2.0", sandbox: !isPiBrowser });
          } catch (sdkErr) {
            console.warn("[MESH-SCAN] Pi.init warning:", sdkErr);
          }
        }

        if (typeof syncSessionFromServer === "function") {
          await syncSessionFromServer();
        }
      } catch (err) {
        console.error("[MESH-BRIDGE] Initializer fault:", err);
      } finally {
        if (!cancelled) {
          setIsSyncing(false);
        }
      }
    };

    void initMesh();
    return () => {
      cancelled = true;
    };
  }, [syncSessionFromServer]);

  const contextValue: MeshContextType = {
    isPiReady: pioneer.isHydrated,
    isAuthenticated: pioneer.isAuthenticated,
    accessToken: pioneer.accessToken,
    user:
      pioneer.uid && pioneer.username
        ? { uid: pioneer.uid, username: pioneer.username }
        : null,
  };

  if (isSyncing) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-slate-950 font-mono text-xs text-cyan-500 w-full max-w-[384px] mx-auto">
        <Loader2 className="w-8 h-8 text-cyan-500 animate-spin mb-4" />
        <div className="animate-pulse tracking-widest font-bold">
          [MESH-SCAN] SYNCING MATRIX...
        </div>
      </div>
    );
  }

  return (
    <MeshContext.Provider value={contextValue}>
      <div className="w-full h-full contents">{children}</div>
    </MeshContext.Provider>
  );
}

export const useMeshStatus = () => useContext(MeshContext);