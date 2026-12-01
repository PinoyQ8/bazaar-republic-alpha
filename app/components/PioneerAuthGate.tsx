// Location: app/components/PioneerAuthGate.tsx
"use client";

import React, { useEffect, useState, ReactNode, useRef, useCallback } from "react";
import { useAuth } from "@/context/AuthContext";
import { safePiAuthenticate, type PiAuthResult } from "@/app/utils/safePi";
import { ShieldAlert, Fingerprint, Loader2, QrCode } from "lucide-react";
import PiAuthGate from "./PiAuthGate";
import { SoloHostQrModal } from "@/components/auth/SoloHostQrModal";

export interface PioneerAuthGateProps {
  children: ReactNode;
  clientId?: string;
  nodeId?: string;
  onLinkEstablished?: (pioneerId: string) => void;
}

const REQUIRED_PI_SCOPES = ["username", "payments", "wallet_address"];

export default function PioneerAuthGate({
  children,
  clientId,
  nodeId,
  onLinkEstablished,
}: PioneerAuthGateProps) {
  const { pioneer, login, isHydrated } = useAuth();
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [sdkFailed, setSdkFailed] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);

  const authAttempted = useRef(false);

  const resolvedClientId =
    clientId ||
    (process.env.NEXT_PUBLIC_PI_SANDBOX === "true"
      ? process.env.NEXT_PUBLIC_PI_TESTNET_CLIENT_ID
      : process.env.NEXT_PUBLIC_PI_MAINNET_CLIENT_ID) ||
    process.env.NEXT_PUBLIC_PI_TESTNET_CLIENT_ID ||
    "FtbUB9fO3zfZZG3cp2SEpEdgzTNEgqpliDl8Q7Jr9Nc";

  useEffect(() => {
    if (!isHydrated) return;

    if (pioneer.isAuthenticated && pioneer.uid) {
      if (onLinkEstablished) {
        onLinkEstablished(pioneer.uid);
      }
      setIsAuthenticating(false);
      return;
    }

    if (authAttempted.current) return;

    // SOLOHOST_OFFLINE_POS_FALLBACK: Only for true offline local node POS mode
    const host = typeof window !== "undefined" ? window.location.hostname : "";
    const isLocalNode =
      host === "localhost" ||
      host === "127.0.0.1" ||
      host.startsWith("192.168.") ||
      host.endsWith(".local");
    const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;

    if (isLocalNode && isOffline) {
      const cachedUid =
        window.localStorage.getItem("mesh_pioneer_uid") ||
        "GAU5Y5UWUQ5ETIEI5HWVJR7VDMXUETTSKQ4UKOIIGIW6GVIMCR354UJ3";
      const cachedUser =
        window.localStorage.getItem("mesh_pioneer_id") || "PinoyQ8_SoloHost_POS";

      authAttempted.current = true;
      login({
        uid: cachedUid,
        username: cachedUser,
        status: "ACTIVE",
        tier: "BAZAAR_FOUNDER",
      });
      if (onLinkEstablished) onLinkEstablished(cachedUid);
      setIsAuthenticating(false);
      return;
    }

    authAttempted.current = true;

    let isMounted = true;
    setIsAuthenticating(true);

    const authTimeout = setTimeout(() => {
      if (isMounted) {
        setSdkFailed(true);
        setIsAuthenticating(false);
      }
    }, 8000);

    const runAuth = async () => {
      try {
        const authResult: PiAuthResult = await safePiAuthenticate(REQUIRED_PI_SCOPES);

        if (isMounted && authResult?.user?.uid) {
          login({
            uid: authResult.user.uid,
            username: authResult.user.username,
            status: "ACTIVE",
          });
          if (onLinkEstablished) {
            onLinkEstablished(authResult.user.uid);
          }
        } else if (isMounted) {
          setSdkFailed(true);
        }
      } catch (error) {
        console.error("[MESH FAULT] SDK Handshake Terminated:", error);
        if (isMounted) {
          setSdkFailed(true);
        }
      } finally {
        clearTimeout(authTimeout);
        if (isMounted) {
          setIsAuthenticating(false);
        }
      }
    };

    void runAuth();

    return () => {
      isMounted = false;
      clearTimeout(authTimeout);
    };
  }, [isHydrated, pioneer.isAuthenticated, pioneer.uid, login, onLinkEstablished]);

  const handleQrLoginApproved = useCallback(
    (result: {
      purpose: "LOGIN" | "ESCROW_ACTION";
      pioneer?: { uid: string; username: string };
    }) => {
      if (result.purpose !== "LOGIN" || !result.pioneer?.uid) return;
      login({
        uid: result.pioneer.uid,
        username: result.pioneer.username,
        status: "ACTIVE",
      });
      setSdkFailed(false);
      setQrModalOpen(false);
      if (onLinkEstablished) {
        onLinkEstablished(result.pioneer.uid);
      }
    },
    [login, onLinkEstablished]
  );

  if (!isHydrated || isAuthenticating) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] space-y-4 font-mono">
        <div className="w-10 h-10 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-emerald-500 text-xs tracking-wider animate-pulse flex items-center gap-2">
          <Fingerprint className="w-4 h-4" /> FORGING MESH IDENTITY...
        </p>
      </div>
    );
  }

  if (!pioneer.isAuthenticated && sdkFailed) {
    return (
      <>
        <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-slate-950 font-mono">
          <div className="p-6 border border-red-800 bg-red-950/20 rounded-lg text-center space-y-6 shadow-[0_0_15px_rgba(185,28,28,0.2)] max-w-md w-full">
            <ShieldAlert className="w-8 h-8 text-red-500 mx-auto animate-pulse" />
            <h3 className="text-red-500 text-sm font-bold uppercase tracking-widest">
              Mesh Gateway Locked
            </h3>
            <p className="text-slate-400 text-xs leading-relaxed">
              Native Pi SDK injection failed or timed out. Scan QR with any phone after Pi Sign-In,
              or use Web Sign-In below.
            </p>

            <button
              type="button"
              onClick={() => setQrModalOpen(true)}
              className="w-full py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-mono text-xs font-bold uppercase tracking-wider rounded-lg transition flex items-center justify-center gap-2 cursor-pointer"
            >
              <QrCode className="w-4 h-4" />
              Scan QR with Phone (Pi Sign-In)
            </button>

            <div className="pt-4 border-t border-red-900/50">
              <PiAuthGate clientId={resolvedClientId} />
            </div>
          </div>
        </div>

        <SoloHostQrModal
          open={qrModalOpen}
          purpose="LOGIN"
          nodeId={nodeId}
          onClose={() => setQrModalOpen(false)}
          onApproved={handleQrLoginApproved}
        />
      </>
    );
  }

  return <>{children}</>;
}