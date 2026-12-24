"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldAlert, Loader2 } from "lucide-react";
import {
  FrozenRecoveryCallout,
  isFrozenSignInError,
} from "@/components/auth/FrozenRecoveryCallout";
import { useAuth } from "@/context/AuthContext";

export default function SignInCallbackPage() {
  const router = useRouter();
  const { login, syncSessionFromServer } = useAuth();
  const [status, setStatus] = useState("Intercepting Pi Sign-in response...");
  const [error, setError] = useState<string | null>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const run = async () => {
      try {
        const queryParams = new URLSearchParams(window.location.search);
        const queryError = queryParams.get("error");
        if (queryError) {
          const desc = queryParams.get("error_description");
          throw new Error(
            `Pi Sign-in rejected: ${queryError}${desc ? ` (${desc})` : ""}`
          );
        }

        const rawHash = window.location.hash.startsWith("#")
          ? window.location.hash.slice(1)
          : window.location.hash;

        if (!rawHash) {
          throw new Error("Missing OAuth fragment in callback URL.");
        }

        const params = new URLSearchParams(rawHash);
        const returnedState = params.get("state");
        const expectedState = sessionStorage.getItem("pi_oauth_state");
        sessionStorage.removeItem("pi_oauth_state");

        if (!expectedState || returnedState !== expectedState) {
          throw new Error("OAuth state mismatch (CSRF check failed).");
        }

        const oauthError = params.get("error");
        if (oauthError) {
          const desc = params.get("error_description");
          throw new Error(
            `Pi Sign-in rejected: ${oauthError}${desc ? ` (${desc})` : ""}`
          );
        }

        const accessToken = params.get("access_token");
        if (!accessToken) {
          throw new Error("Pi Sign-in did not return an access token.");
        }

        setStatus("Verifying token with server...");

        const res = await fetch("/api/auth/pi-verify", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accessToken }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || `Verification failed (HTTP ${res.status})`);
        }

        const verifiedUid = data.pioneer?.uid ?? data.uid;
        const verifiedUsername = data.pioneer?.username ?? data.username;
        if (!verifiedUid) {
          throw new Error("Verified response missing canonical uid.");
        }

        localStorage.setItem("mesh_pioneer_active", "true");
        localStorage.setItem("mesh_pioneer_uid", verifiedUid);
        if (verifiedUsername) {
          localStorage.setItem("mesh_pioneer_id", verifiedUsername);
        }
        localStorage.setItem("mesh_pioneer_ts", Date.now().toString());

        // Hydrate AuthContext immediately so client-side navigation to /dashboard unlocks passport-gated actions
        const verifiedRecord = data.pioneer ?? data.standing ?? {};
        login({
          uid: verifiedUid,
          username: verifiedUsername || verifiedUid,
          publicKey:
            typeof verifiedRecord.walletAddress === "string"
              ? verifiedRecord.walletAddress
              : undefined,
          tier: verifiedRecord.tier || "CITIZEN",
          role:
            verifiedRecord.assignedChamber ||
            (verifiedRecord.isFounder ? "FOUNDER" : "CITIZEN"),
          status: verifiedRecord.status || "ACTIVE",
          trustScore:
            typeof verifiedRecord.trustScore === "number"
              ? verifiedRecord.trustScore
              : 100,
          accessToken,
          isAuthenticated: true,
        });
        await syncSessionFromServer().catch(() => null);

        const queryNext = new URLSearchParams(window.location.search).get("next");
        const storedNext = sessionStorage.getItem("pi_oauth_next");
        sessionStorage.removeItem("pi_oauth_next");

        const nextPath = queryNext || storedNext;
        const safeNext =
          nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//")
            ? nextPath
            : "/dashboard";

        // Pass the short-lived token to /scan in tab-scoped sessionStorage for single-use challenge approval
        if (safeNext.startsWith("/scan")) {
          sessionStorage.setItem("pi_oauth_access_token", accessToken);
        }

        window.history.replaceState(
  null,
  "",
  `${window.location.pathname}${window.location.search}`
);


        setStatus("Identity verified. Redirecting...");
        router.replace(safeNext);
      } catch (err: unknown) {
        window.history.replaceState(
          null,
          "",
          window.location.pathname + window.location.search
        );
        const message =
          err instanceof Error
            ? err.message
            : typeof err === "string"
            ? err
            : "Pi Sign-in callback failed.";
        setError(message);
      }
    };

    run();
  }, [router, login, syncSessionFromServer]);

  if (error) {
    const isFrozenBlocked = isFrozenSignInError(error);
    return (
      <main className="min-h-screen bg-slate-950 text-slate-100 font-mono flex items-center justify-center p-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
        <div className="max-w-sm w-full bg-slate-900 border border-rose-800/70 rounded-2xl p-5 text-center space-y-4">
          <ShieldAlert className="w-9 h-9 text-rose-400 mx-auto" />
          <h1 className="text-sm font-bold text-rose-300 uppercase">
            {isFrozenBlocked ? "Account Safety Lock Active" : "Pi Sign-In Failed"}
          </h1>
          {isFrozenBlocked ? (
            <FrozenRecoveryCallout errorCode={error} />
          ) : (
            <p className="text-xs text-slate-300 wrap-anywhere">{error}</p>
          )}
          <button
            type="button"
            onClick={() => router.replace("/")}
            className="w-full min-h-11 py-2.5 bg-slate-800 hover:bg-slate-700 text-xs font-bold uppercase rounded-xl transition-colors cursor-pointer"
          >
            Return Home
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 font-mono flex items-center justify-center p-4">
      <div className="max-w-sm w-full bg-slate-900 border border-slate-800 rounded-xl p-6 text-center space-y-3">
        <Loader2 className="w-8 h-8 text-emerald-400 animate-spin mx-auto" />
        <p className="text-xs text-emerald-400 uppercase tracking-wider">{status}</p>
      </div>
    </main>
  );
}
