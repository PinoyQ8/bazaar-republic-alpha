// Location: app/components/PioneerAuthGate.tsx
"use client";

import React, { useEffect, useMemo, useState, ReactNode, useRef } from "react";
import { useAuth } from "@/context/AuthContext";
import {
  safePiAuthenticate,
  resolvePiClientId,
  type PiAuthResult,
} from "@/app/utils/safePi";
import { ShieldAlert, Fingerprint, QrCode } from "lucide-react";
import PiAuthGate from "./PiAuthGate";
import { SoloHostQrModal } from "@/components/auth/SoloHostQrModal";
import {
  FrozenRecoveryCallout,
  isFrozenSignInError,
} from "@/components/auth/FrozenRecoveryCallout";

export interface PioneerAuthGateProps {
  children: ReactNode;
  clientId?: string;
  onLinkEstablished?: (pioneerId: string) => void;
  enablePasskey?: boolean;
  passkeySlot?: ReactNode;
}

const REQUIRED_PI_SCOPES = ["username", "payments", "wallet_address"];

export default function PioneerAuthGate({
  children,
  clientId,
  onLinkEstablished,
  enablePasskey = false,
  passkeySlot,
}: PioneerAuthGateProps) {
  const { pioneer, login, syncSessionFromServer } = useAuth();
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [sdkFailed, setSdkFailed] = useState(false);
  const [authErrorCode, setAuthErrorCode] = useState<string | null>(null);
  const [qrModalOpen, setQrModalOpen] = useState(false);

  const authAttempted = useRef(false);
  const settledRef = useRef(false);

  const resolvedClientId = useMemo(
    () =>
      resolvePiClientId({
        overrideClientId: clientId,
        hostname:
          mounted && typeof window !== "undefined"
            ? window.location.hostname
            : undefined,
      }),
    [clientId, mounted]
  );

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;

    if (pioneer.isAuthenticated) {
      settledRef.current = true;
      if (onLinkEstablished && pioneer.uid) {
        onLinkEstablished(pioneer.uid);
      }
      setIsAuthenticating(false);
      return;
    }

    if (authAttempted.current) return;
    authAttempted.current = true;

    let isMounted = true;
    settledRef.current = false;
    setIsAuthenticating(true);

    const triggerQrFallback = (reason?: unknown) => {
      if (!isMounted || settledRef.current) return;
      settledRef.current = true;
      const reasonStr =
        typeof reason === "string"
          ? reason
          : reason instanceof Error
          ? reason.message
          : reason
          ? String(reason)
          : "";
      if (reason) {
        console.warn("[MESH-GATE] Falling back to Phone QR Sign-In:", reason);
      }
      const frozenBlocked = isFrozenSignInError(reasonStr);
      setAuthErrorCode(frozenBlocked ? reasonStr : null);
      setSdkFailed(true);
      setIsAuthenticating(false);
      if (!frozenBlocked) {
        setQrModalOpen(true);
      }
    };

    const hasNativePi =
      typeof window !== "undefined" && Boolean((window as unknown as { Pi?: unknown }).Pi);
    const timeoutMs = hasNativePi ? 6000 : 1200;

    const authTimeout = setTimeout(() => {
      triggerQrFallback(`SDK_TIMEOUT_${timeoutMs}MS`);
    }, timeoutMs);

    const runAuth = async () => {
      try {
        const authResult: PiAuthResult =
          await safePiAuthenticate(REQUIRED_PI_SCOPES);

        if (!isMounted || settledRef.current) return;

        if (!authResult?.accessToken) {
          triggerQrFallback("MISSING_PI_ACCESS_TOKEN");
          return;
        }

        const walletAddress =
          typeof (authResult.user as { wallet_address?: unknown } | undefined)
            ?.wallet_address === "string"
            ? (
                (authResult.user as { wallet_address?: string })
                  .wallet_address || ""
              ).trim()
            : "";

        const verifyRes = await fetch("/api/auth/pi-verify", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            accessToken: authResult.accessToken,
            ...(walletAddress ? { walletAddress } : {}),
          }),
        });

        const verifyData = await verifyRes.json().catch(() => null);
        const standing = verifyData?.standing || verifyData?.pioneer;
        const verifiedUid = standing?.uid || verifyData?.pioneer?.uid;
        const verifiedUsername =
          standing?.username || verifyData?.pioneer?.username;

        if (verifyRes.ok && verifyData?.success && verifiedUid) {
          settledRef.current = true;
          const serverStatus =
            standing?.isFrozen || verifyData?.pioneer?.isFrozen
              ? "FROZEN"
              : standing?.status || verifyData?.pioneer?.status || "ACTIVE";
          const verifiedWallet =
            (
              standing?.walletAddress ||
              verifyData?.pioneer?.walletAddress ||
              walletAddress ||
              ""
            ).trim() || undefined;
          const verifiedRole =
            standing?.assignedChamber ||
            verifyData?.pioneer?.assignedChamber ||
            (standing?.isFounder || verifyData?.isFounder ? "FOUNDER" : "CITIZEN");

          login({
            uid: verifiedUid,
            username: verifiedUsername || authResult.user?.username || verifiedUid,
            publicKey: verifiedWallet,
            tier: standing?.tier || verifyData?.pioneer?.tier || "CITIZEN",
            role: verifiedRole,
            trustScore:
              typeof standing?.trustScore === "number"
                ? standing.trustScore
                : typeof verifyData?.pioneer?.trustScore === "number"
                ? verifyData.pioneer.trustScore
                : 100,
            status: serverStatus,
            accessToken: authResult.accessToken,
            isAuthenticated: true,
            isDemo: false,
          });
          if (onLinkEstablished) {
            onLinkEstablished(verifiedUid);
          }
          setIsAuthenticating(false);
        } else {
          triggerQrFallback(verifyData?.error || "PI_TOKEN_VERIFICATION_FAILED");
        }
      } catch (error) {
        triggerQrFallback(error);
      } finally {
        clearTimeout(authTimeout);
      }
    };

    runAuth();

    return () => {
      isMounted = false;
      clearTimeout(authTimeout);
    };
  }, [mounted, pioneer.isAuthenticated, pioneer.uid, login, onLinkEstablished]);

  const openQrNow = () => {
    settledRef.current = true;
    setSdkFailed(true);
    setIsAuthenticating(false);
    setQrModalOpen(true);
  };

  if (!mounted || isAuthenticating) {
    return (
      <div className="w-full max-w-lg mx-auto min-h-[55dvh] flex flex-col items-center justify-center py-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        <div className="w-full rounded-2xl border border-slate-800 bg-slate-900 p-5 flex flex-col items-center gap-4 text-center">
          <div
            aria-hidden="true"
            className="w-9 h-9 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin motion-reduce:animate-none"
          />
          <p className="font-mono text-emerald-300 text-xs tracking-wider font-semibold flex items-center justify-center gap-2">
            <Fingerprint className="w-4 h-4 shrink-0" />
            <span>FORGING MESH IDENTITY...</span>
          </p>
          {mounted && (
            <button
              type="button"
              onClick={openQrNow}
              className="min-h-11 inline-flex items-center justify-center gap-2 rounded-xl border border-amber-800/70 bg-amber-950/50 px-4 py-2.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-amber-200 hover:bg-amber-900/50 transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <QrCode className="w-4 h-4 shrink-0" />
              <span>Scan QR with Phone Instead</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!pioneer.isAuthenticated && sdkFailed) {
    const isFrozenBlocked = isFrozenSignInError(authErrorCode);
    return (
      <div className="w-full max-w-lg mx-auto min-h-[55dvh] flex flex-col items-center justify-center py-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        <div className="w-full p-5 border border-rose-800/70 bg-slate-900 rounded-2xl text-center space-y-4">
          <div className="mx-auto w-11 h-11 rounded-xl bg-rose-950/60 border border-rose-800/70 flex items-center justify-center">
            <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0" />
          </div>

          <div className="space-y-1">
            <h2 className="font-mono text-rose-300 text-xs font-semibold uppercase tracking-widest">
              {isFrozenBlocked ? "Account Safety Lock Active" : "Mesh Gateway Locked"}
            </h2>
            <p className="text-slate-300 text-xs leading-relaxed">
              {isFrozenBlocked
                ? "Your Pioneer account is currently in Vault Stasis. Lift stasis on the Recovery page to sign back in."
                : "Scan the QR code with Pi Browser on your phone or use Pi Sign-In below."}
            </p>
          </div>

          {isFrozenBlocked && (
            <FrozenRecoveryCallout errorCode={authErrorCode} />
          )}

          <div className="pt-3 border-t border-slate-800 space-y-3">
            <button
              type="button"
              onClick={() => setQrModalOpen(true)}
              className="w-full min-h-[46px] py-3 px-4 bg-amber-500 hover:bg-amber-400 text-slate-950 font-mono text-xs font-semibold uppercase tracking-wider rounded-xl transition-colors duration-150 flex items-center justify-center gap-2 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <QrCode className="w-4 h-4 shrink-0" />
              <span>Scan QR with Phone</span>
            </button>

            <PiAuthGate clientId={resolvedClientId} />
          </div>

          {enablePasskey && passkeySlot && (
            <div className="pt-3 border-t border-slate-800 text-left">
              {passkeySlot}
            </div>
          )}
        </div>

        <SoloHostQrModal
          open={qrModalOpen}
          purpose="LOGIN"
          onClose={() => setQrModalOpen(false)}
          onApproved={(result) => {
            setQrModalOpen(false);
            if (result.purpose === "LOGIN" && result.pioneer?.uid) {
              login({
                uid: result.pioneer.uid,
                username: result.pioneer.username || result.pioneer.uid,
                status: "ACTIVE",
              });
              void syncSessionFromServer(result.pioneer.uid);
              if (onLinkEstablished) {
                onLinkEstablished(result.pioneer.uid);
              }
            }
          }}
        />
      </div>
    );
  }

  return <>{children}</>;
}
