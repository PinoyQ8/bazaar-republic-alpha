// Location: app/page.tsx
"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import {
  useAuth,
  type NodeStatus,
  type NodeTier,
} from "@/app/context/AuthContext";
import { safePiAuthenticate } from "@/app/utils/safePi";
import { sanitizeClientBearerToken } from "@/lib/auth/client-token";
import {
  PI_OAUTH_HANDOFF_PARAM,
  startPiOAuthSignIn,
} from "@/lib/pi/piOAuth";
import { type ApprovedChallengeResult } from "@/components/auth/SoloHostQrModal";
import WelcomeEntryShell from "@/components/home/WelcomeEntryShell";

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

function HomePageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { pioneer, login, isHydrated } = useAuth();

  const gateParam = searchParams.get("gate")?.trim() || "";
  const nextParam = searchParams.get("next")?.trim() || "";
  const isOAuthHandoffStart = searchParams.get(PI_OAUTH_HANDOFF_PARAM) === "1";
  const isPassportGateRequired = gateParam === "passport_required";
  const safeNextPath =
    nextParam &&
    nextParam.startsWith("/") &&
    !nextParam.startsWith("//") &&
    nextParam !== "/" &&
    !nextParam.startsWith("/login") &&
    (isOAuthHandoffStart || !nextParam.startsWith("/scan"))
      ? nextParam
      : "/dashboard";

  const [deepLinkChecked, setDeepLinkChecked] = useState(false);
  const [isPiBrowserEnv, setIsPiBrowserEnv] = useState(false);
  const [piSdkReady, setPiSdkReady] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isRefreshingPassport, setIsRefreshingPassport] = useState(false);
  const [passportGateCleared, setPassportGateCleared] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [oauthNotice, setOauthNotice] = useState<string | null>(null);
  const [oauthRedirecting, setOauthRedirecting] = useState(false);

  const autoAttemptedRef = useRef(false);
  const oauthHandoffAttemptedRef = useRef(false);
  const passportRefreshAttemptedRef = useRef(false);
  const signingInRef = useRef(false);
  const qrRedirectingRef = useRef(false);

  // Reset gate clearance whenever middleware explicitly routes back with gate=passport_required
  useEffect(() => {
    if (isPassportGateRequired) {
      setPassportGateCleared(false);
    }
  }, [isPassportGateRequired, nextParam]);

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
  const requiresPassportVerification =
    isPassportGateRequired && !passportGateCleared;

  // When redirected back by middleware with gate=passport_required, attempt a single
  // server-side passport mint if a live Pi accessToken is already available in memory.
  useEffect(() => {
    if (!deepLinkChecked || !isHydrated || !requiresPassportVerification) return;
    if (passportRefreshAttemptedRef.current) return;

    const candidateToken = sanitizeClientBearerToken(pioneer?.accessToken);
    if (!candidateToken) return;

    passportRefreshAttemptedRef.current = true;
    let cancelled = false;

    const refreshPassportCookie = async () => {
      setIsRefreshingPassport(true);
      try {
        const res = await fetch("/api/passport", {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${candidateToken}`,
          },
          body: JSON.stringify({ accessToken: candidateToken }),
        });
        const data = await res.json().catch(() => null);
        if (!cancelled && res.ok && data?.success && data?.active) {
          setPassportGateCleared(true);
          router.replace(safeNextPath);
          return;
        }
      } catch {
        // Fall back to interactive passport verification UI
      } finally {
        if (!cancelled) {
          setIsRefreshingPassport(false);
        }
      }
    };

    void refreshPassportCookie();
    return () => {
      cancelled = true;
    };
  }, [
    deepLinkChecked,
    isHydrated,
    requiresPassportVerification,
    pioneer?.accessToken,
    safeNextPath,
    router,
  ]);

  // Route already-authenticated Pioneers cleanly to /dashboard without flashing sign-in UI,
  // unless middleware explicitly bounced them back with gate=passport_required.
  useEffect(() => {
    if (!deepLinkChecked || !isAuthenticated) return;
    if (qrRedirectingRef.current) return;
    if (requiresPassportVerification) return;
    router.replace(safeNextPath);
  }, [
    deepLinkChecked,
    isAuthenticated,
    requiresPassportVerification,
    safeNextPath,
    router,
  ]);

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
        const liveAccessToken = sanitizeClientBearerToken(authResult?.accessToken);
        if (!liveAccessToken) {
          throw new Error("Pi Sign-In did not return an access token.");
        }

        const verifyRes = await fetch("/api/auth/pi-verify", {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${liveAccessToken}`,
          },
          body: JSON.stringify({ accessToken: liveAccessToken }),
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
            : record?.isFounder
            ? "FOUNDER"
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

        setPassportGateCleared(true);
        router.replace(safeNextPath);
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
    [login, router, safeNextPath]
  );

  // Auto-trigger Pi Sign-In cleanly ONLY when inside Pi Browser with window.Pi ready
  // and NOT returning from a server passport gate redirect.
  useEffect(() => {
    if (!deepLinkChecked || !isHydrated || isAuthenticated) return;
    if (requiresPassportVerification) return;
    if (!isPiBrowserEnv || !piSdkReady) return;
    if (autoAttemptedRef.current) return;

    autoAttemptedRef.current = true;
    void handlePiSignIn({ silentUnavailable: true });
  }, [
    deepLinkChecked,
    isHydrated,
    isAuthenticated,
    requiresPassportVerification,
    isPiBrowserEnv,
    piSdkReady,
    handlePiSignIn,
  ]);

  // Complete origin handoff when redirected from a *.pinet.com proxy domain to
  // the verified frontend_url so sessionStorage.pi_oauth_state matches /signin/callback.
  useEffect(() => {
    if (!deepLinkChecked || !isHydrated || isAuthenticated) return;
    if (!isOAuthHandoffStart || isPiBrowserEnv) return;
    if (oauthHandoffAttemptedRef.current) return;

    oauthHandoffAttemptedRef.current = true;
    setOauthRedirecting(true);
    const res = startPiOAuthSignIn({ nextPath: safeNextPath });
    if (!res.ok) {
      setOauthRedirecting(false);
      setOauthNotice(res.error || "Pi Sign-In could not start.");
    }
  }, [
    deepLinkChecked,
    isHydrated,
    isAuthenticated,
    isOAuthHandoffStart,
    isPiBrowserEnv,
    safeNextPath,
  ]);

  // SoloHost QR login callback: prefers authoritative server standing from GET /api/auth/challenge + /api/auth/session
  const handleApproved = useCallback(
    async (result: ApprovedChallengeResult) => {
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

      setPassportGateCleared(true);
      router.replace(safeNextPath);
    },
    [login, router, safeNextPath]
  );

  // Hydration gate: avoid flashing the unauthenticated gate before session check completes
  if (!deepLinkChecked || !isHydrated || isRefreshingPassport) {
    return (
      <div className="w-full min-w-0 min-h-[60dvh] flex items-center justify-center py-6 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
        <div className="w-full rounded-2xl border border-slate-800 bg-slate-900 p-5 flex items-center justify-center gap-2.5 text-xs font-mono text-slate-300">
          <Loader2 className="h-4 w-4 shrink-0 text-emerald-400 animate-spin motion-reduce:animate-none" />
          <span>
            {isRefreshingPassport
              ? "Verifying Republic Passport session..."
              : "Checking your Pioneer session..."}
          </span>
        </div>
      </div>
    );
  }

  return (
    <WelcomeEntryShell
      isPiBrowserEnv={isPiBrowserEnv}
      isAuthenticated={isAuthenticated}
      activeUsername={pioneer?.username || pioneer?.uid || null}
      activeTier={pioneer?.tier || null}
      requiresPassportVerification={requiresPassportVerification}
      safeNextPath={safeNextPath}
      isSigningIn={isSigningIn}
      oauthRedirecting={oauthRedirecting}
      authNotice={authNotice}
      oauthNotice={oauthNotice}
      onPiBrowserSignIn={() => void handlePiSignIn()}
      onWebOAuthSignIn={() => {
        setOauthNotice(null);
        setOauthRedirecting(true);
        const res = startPiOAuthSignIn({ nextPath: safeNextPath });
        if (!res.ok) {
          setOauthRedirecting(false);
          setOauthNotice(res.error || "Pi Sign-In could not start.");
        }
      }}
      onSoloHostApproved={(result) => void handleApproved(result)}
    />
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="w-full min-w-0 min-h-[60dvh] flex items-center justify-center py-6 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
          <div className="w-full rounded-2xl border border-slate-800 bg-slate-900 p-5 flex items-center justify-center gap-2.5 text-xs font-mono text-slate-300">
            <Loader2 className="h-4 w-4 shrink-0 text-emerald-400 animate-spin motion-reduce:animate-none" />
            <span>Checking your Pioneer session...</span>
          </div>
        </div>
      }
    >
      <HomePageContent />
    </Suspense>
  );
}