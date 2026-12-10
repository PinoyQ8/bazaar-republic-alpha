// Location: app/page.tsx
"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  Fingerprint,
  Loader2,
  QrCode,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  useAuth,
  type NodeStatus,
  type NodeTier,
} from "@/app/context/AuthContext";
import { safePiAuthenticate } from "@/app/utils/safePi";
import {
  SoloHostQrModal,
  type ApprovedChallengeResult,
} from "@/components/auth/SoloHostQrModal";
import { SoloHostLoginGate } from "@/components/auth/SoloHostLoginGate";
import {
  FrozenRecoveryCallout,
  isFrozenSignInError,
} from "@/components/auth/FrozenRecoveryCallout";

const VALID_TIERS = new Set<NodeTier>([
  "CITIZEN",
  "NOVICE",
  "ACADEMY_CORE",
  "MESH_GUARDIAN",
  "GENESIS",
  "BAZAAR_FOUNDER",
]);

const VALID_STATUSES = new Set<NodeStatus>([
  "SYNCING",
  "ACTIVE",
  "FROZEN",
  "SUSPENDED",
]);

const PI_AUTH_SCOPES = ["username", "payments", "wallet_address"];

function detectPiBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return /PiBrowser/i.test(navigator.userAgent);
}

function hasWindowPi(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean((window as unknown as { Pi?: unknown }).Pi);
}

export default function HomePage() {
  const router = useRouter();
  const { pioneer, login, isHydrated } = useAuth();

  const [deepLinkChecked, setDeepLinkChecked] = useState(false);
  const [isPiBrowserEnv, setIsPiBrowserEnv] = useState(false);
  const [piSdkReady, setPiSdkReady] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);

  const autoAttemptedRef = useRef(false);
  const signingInRef = useRef(false);
  const qrRedirectingRef = useRef(false);

  // Preserve ?c= QR challenge deep links directly to /scan
  useEffect(() => {
    if (typeof window === "undefined") return;

    const params = new URLSearchParams(window.location.search);
    const challengeParam = params.get("c")?.trim();
    if (challengeParam) {
      router.replace(`/scan?c=${encodeURIComponent(challengeParam)}`);
      return;
    }

    const inPiBrowser = detectPiBrowser();
    setIsPiBrowserEnv(inPiBrowser);
    setPiSdkReady(hasWindowPi());
    setDeepLinkChecked(true);

    if (inPiBrowser && !hasWindowPi()) {
      let ticks = 0;
      const timer = window.setInterval(() => {
        ticks += 1;
        if (hasWindowPi()) {
          setPiSdkReady(true);
          window.clearInterval(timer);
        } else if (ticks >= 15) {
          window.clearInterval(timer);
        }
      }, 200);
      return () => window.clearInterval(timer);
    }
  }, [router]);

  const isAuthenticated = Boolean(
    isHydrated && pioneer?.isAuthenticated && pioneer?.uid
  );

  // Route already-authenticated Pioneers cleanly to /dashboard without flashing sign-in UI
  useEffect(() => {
    if (!deepLinkChecked || !isAuthenticated) return;
    if (qrRedirectingRef.current) return;
    router.replace("/dashboard");
  }, [deepLinkChecked, isAuthenticated, router]);

  const handlePiSignIn = useCallback(
    async (options?: { silentUnavailable?: boolean }) => {
      if (signingInRef.current) return;

      if (!hasWindowPi()) {
        if (!options?.silentUnavailable) {
          setAuthNotice(
            "Open this page in Pi Browser for instant Pi Sign-In, or use the SoloHost QR Login Gate."
          );
        }
        return;
      }

      signingInRef.current = true;
      setIsSigningIn(true);
      setAuthNotice(null);

      try {
        const authResult = await safePiAuthenticate(PI_AUTH_SCOPES);
        if (!authResult?.accessToken) {
          throw new Error("Pi Sign-In did not return an access token.");
        }

        const verifyRes = await fetch("/api/auth/pi-verify", {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${authResult.accessToken}`,
          },
          body: JSON.stringify({ accessToken: authResult.accessToken }),
        });

        const verifyData = await verifyRes.json().catch(() => null);
        const record = verifyData?.standing || verifyData?.pioneer;
        const verifiedUid =
          typeof record?.uid === "string" && record.uid.trim()
            ? record.uid.trim()
            : typeof verifyData?.uid === "string"
            ? verifyData.uid.trim()
            : "";

        if (!verifyRes.ok || !verifyData?.success || !verifiedUid) {
          throw new Error(
            verifyData?.error || "Could not verify your Pi session. Please try again."
          );
        }

        const verifiedUsername =
          record?.username ||
          verifyData?.username ||
          verifiedUid;

        const dbTier = String(record?.tier || "").toUpperCase() as NodeTier;
        const dbStatus = String(record?.status || "").toUpperCase() as NodeStatus;
        const resolvedTier: NodeTier = VALID_TIERS.has(dbTier)
          ? dbTier
          : "CITIZEN";
        const resolvedStatus: NodeStatus = VALID_STATUSES.has(dbStatus)
          ? dbStatus
          : "ACTIVE";
        const resolvedRole =
          typeof record?.assignedChamber === "string" &&
          record.assignedChamber.trim()
            ? record.assignedChamber.trim()
            : "CITIZEN";
        const resolvedTrustScore =
          typeof record?.trustScore === "number" ? record.trustScore : 100;

        login({
          uid: verifiedUid,
          username: verifiedUsername,
          publicKey:
            typeof record?.walletAddress === "string"
              ? record.walletAddress
              : undefined,
          tier: resolvedTier,
          role: resolvedRole,
          status: resolvedStatus,
          trustScore: resolvedTrustScore,
          accessToken: authResult.accessToken,
          isAuthenticated: true,
        });

        router.replace("/dashboard");
      } catch (err: unknown) {
        const rawMessage =
          err instanceof Error ? err.message : "Pi Sign-In could not complete.";
        const friendlyMessage = rawMessage.includes("TIMEOUT")
          ? "Pi Sign-In timed out. Tap Sign In with Pi to retry, or use SoloHost QR Sign-In."
          : rawMessage.includes("Pi SDK missing")
          ? "Open in Pi Browser for instant Pi Sign-In, or use SoloHost QR Sign-In."
          : rawMessage;
        setAuthNotice(friendlyMessage);
      } finally {
        signingInRef.current = false;
        setIsSigningIn(false);
      }
    },
    [login, router]
  );

  // Auto-trigger Pi Sign-In cleanly ONLY when inside Pi Browser with window.Pi ready
  useEffect(() => {
    if (!deepLinkChecked || !isHydrated || isAuthenticated) return;
    if (!isPiBrowserEnv || !piSdkReady) return;
    if (autoAttemptedRef.current) return;

    autoAttemptedRef.current = true;
    void handlePiSignIn({ silentUnavailable: true });
  }, [
    deepLinkChecked,
    isHydrated,
    isAuthenticated,
    isPiBrowserEnv,
    piSdkReady,
    handlePiSignIn,
  ]);

  // SoloHost QR login callback: prefers authoritative server standing from GET /api/auth/challenge + /api/auth/session
  const handleApproved = useCallback(
    async (result: ApprovedChallengeResult) => {
      setQrOpen(false);
      if (result.purpose !== "LOGIN" || !result.pioneer?.uid) return;

      qrRedirectingRef.current = true;

      let record = result.pioneer;

      // Confirm HttpOnly mesh_session cookie + canonical standing directly from SoloHost
      try {
        const sessionRes = await fetch("/api/auth/session", {
          cache: "no-store",
          credentials: "include",
        });
        const sessionData = await sessionRes.json().catch(() => null);
        if (sessionRes.ok && sessionData?.authenticated && sessionData?.pioneer?.uid) {
          record = sessionData.pioneer;
        }
      } catch {
        // Fallback to authoritative standing already verified by GET /api/auth/challenge
      }

      const verifiedUid = record.uid;
      const verifiedUsername = record.username || verifiedUid;
      const dbTier = String(record.tier || "").toUpperCase() as NodeTier;
      const dbStatus = String(record.status || "").toUpperCase() as NodeStatus;
      const resolvedTier: NodeTier = VALID_TIERS.has(dbTier)
        ? dbTier
        : "CITIZEN";
      const resolvedStatus: NodeStatus = VALID_STATUSES.has(dbStatus)
        ? dbStatus
        : "ACTIVE";
      const resolvedRole =
        typeof record.assignedChamber === "string" && record.assignedChamber.trim()
          ? record.assignedChamber.trim()
          : record.isFounder
          ? "FOUNDER"
          : "CITIZEN";
      const resolvedTrustScore =
        typeof record.trustScore === "number" ? record.trustScore : 100;

      login({
        uid: verifiedUid,
        username: verifiedUsername,
        publicKey:
          typeof record.walletAddress === "string"
            ? record.walletAddress
            : undefined,
        tier: resolvedTier,
        role: resolvedRole,
        status: resolvedStatus,
        trustScore: resolvedTrustScore,
        isAuthenticated: true,
      });

      router.replace("/dashboard");
    },
    [login, router]
  );

  // Hydration gate: avoid flashing the unauthenticated gate before session check completes
  if (!deepLinkChecked || !isHydrated) {
    return (
      <div className="w-full min-w-0 min-h-[60dvh] flex items-center justify-center py-6 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
        <div className="w-full rounded-2xl border border-slate-800 bg-slate-900 p-5 flex items-center justify-center gap-2.5 text-xs font-mono text-slate-300">
          <Loader2 className="h-4 w-4 shrink-0 text-emerald-400 animate-spin motion-reduce:animate-none" />
          <span>Checking SoloHost Pioneer session...</span>
        </div>
      </div>
    );
  }

  // Authenticated state: clean handoff to /dashboard without flashing sign-in UI
  if (isAuthenticated) {
    return (
      <div className="w-full min-w-0 min-h-[60dvh] flex items-center justify-center py-6 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
        <section className="w-full rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 shrink-0 rounded-xl border border-emerald-800/70 bg-emerald-950/60 flex items-center justify-center text-emerald-400">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-mono uppercase tracking-wider text-emerald-300 truncate">
                Session Active
              </p>
              <h1 className="text-sm font-semibold text-slate-50 truncate">
                Welcome back, @{pioneer.username || pioneer.uid}
              </h1>
            </div>
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">
            Taking you to your Bazaar Republic dashboard...
          </p>

          <Link
            href="/dashboard"
            className="w-full min-h-[46px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs px-4 py-3 flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap"
          >
            <span>Open Dashboard</span>
            <ArrowRight className="h-4 w-4 shrink-0" />
          </Link>
        </section>
      </div>
    );
  }

  // Device Routing Split:
  // Desktop unauthenticated root (/) renders the SoloHost QR Login Gate directly.
  if (!isPiBrowserEnv) {
    return (
      <div className="w-full min-w-0 min-h-[65dvh] flex flex-col justify-center py-4 space-y-3 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
        <SoloHostLoginGate onApproved={handleApproved} />

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 flex items-center justify-between gap-2 text-xs text-slate-400">
          <Link
            href="/scan"
            className="inline-flex items-center gap-1.5 text-cyan-300 hover:text-cyan-200 font-medium underline"
          >
            <QrCode className="h-3.5 w-3.5 shrink-0" />
            <span>Open Mobile /scan Bridge</span>
          </Link>
          <Link
            href="/academy"
            className="shrink-0 whitespace-nowrap text-emerald-300 hover:text-emerald-200 font-medium underline"
          >
            Browse Academy
          </Link>
        </div>
      </div>
    );
  }

  // Mobile Pi Browser root (/): direct Pi Sign-In + quick link to /scan SoloHost Bridge
  return (
    <div className="w-full min-w-0 min-h-[65dvh] flex flex-col justify-center py-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
      <section className="w-full rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-5">
        <header className="space-y-2 border-b border-slate-800 pb-4">
          <div className="inline-flex items-center gap-1.5 rounded-md border border-emerald-800/70 bg-emerald-950/50 px-2.5 py-1 text-[11px] font-mono font-semibold text-emerald-300 shrink-0 whitespace-nowrap">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span>Bazaar Republic · Pi Browser</span>
          </div>
          <h1 className="text-lg font-semibold text-slate-50 tracking-tight">
            Sign in with Pi
          </h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            Access your Pioneer account, protected Pi escrow trades, or open the
            Bazaar SoloHost Bridge to authorize a Desktop node.
          </p>
        </header>

        {isSigningIn && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-cyan-800/70 bg-slate-950 p-3 flex items-center gap-2.5 text-xs text-cyan-200"
          >
            <Loader2 className="h-4 w-4 shrink-0 text-cyan-400 animate-spin motion-reduce:animate-none" />
            <span className="min-w-0">
              Connecting with Pi Browser to verify your account...
            </span>
          </div>
        )}

        {authNotice && !isSigningIn && (
          <div role="status" aria-live="polite">
            {isFrozenSignInError(authNotice) ? (
              <FrozenRecoveryCallout errorCode={authNotice} />
            ) : (
              <div className="rounded-xl border border-amber-800/60 bg-amber-950/30 p-3 text-xs text-amber-200 leading-relaxed break-words">
                {authNotice}
              </div>
            )}
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => void handlePiSignIn()}
            disabled={isSigningIn}
            className="w-full min-h-[48px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-sm px-4 py-3 flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap cursor-pointer"
          >
            {isSigningIn ? (
              <>
                <Loader2 className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" />
                <span>Signing In with Pi...</span>
              </>
            ) : (
              <>
                <Fingerprint className="h-4 w-4 shrink-0" />
                <span>Sign In with Pi</span>
              </>
            )}
          </button>

          <Link
            href="/scan"
            className="w-full min-h-[48px] rounded-xl border border-amber-700/70 bg-amber-950/30 hover:bg-amber-900/30 text-amber-200 font-semibold text-xs px-4 py-3 flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap"
          >
            <QrCode className="h-4 w-4 shrink-0 text-amber-400" />
            <span>Open Bazaar SoloHost Bridge (/scan)</span>
          </Link>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2 text-xs text-slate-400">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-slate-200 font-medium min-w-0 truncate">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
              <span className="truncate">Pi Browser detected</span>
            </span>
            <Link
              href="/academy"
              className="shrink-0 whitespace-nowrap text-emerald-300 hover:text-emerald-200 font-medium underline"
            >
              Browse Academy
            </Link>
          </div>
          <p className="leading-relaxed">
            Tap Sign In with Pi above to verify directly, or open /scan to scan
            a Desktop SoloHost QR code.
          </p>
        </div>
      </section>

      <SoloHostQrModal
        open={qrOpen}
        purpose="LOGIN"
        onClose={() => setQrOpen(false)}
        onApproved={handleApproved}
      />
    </div>
  );
}
