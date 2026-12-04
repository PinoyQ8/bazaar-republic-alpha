"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldAlert, Loader2 } from "lucide-react";

export default function SignInCallbackPage() {
  const router = useRouter();
  const [status, setStatus] = useState("Intercepting Pi Sign-in response...");
  const [error, setError] = useState<string | null>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const run = async () => {
      try {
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
          throw new Error(`Pi Sign-in rejected: ${oauthError}`);
        }

        const accessToken = params.get("access_token");
        if (!accessToken) {
          throw new Error("Missing access_token in callback fragment.");
        }

        setStatus("Verifying token with server...");

        const res = await fetch("/api/auth/pi-verify", {
          method: "POST",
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
          window.location.pathname + window.location.search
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
  }, [router]);

  if (error) {
    return (
      <main className="min-h-screen bg-slate-950 text-slate-100 font-mono flex items-center justify-center p-4">
        <div className="max-w-sm w-full bg-slate-900 border border-red-900/50 rounded-xl p-6 text-center space-y-4">
          <ShieldAlert className="w-9 h-9 text-red-400 mx-auto" />
          <h1 className="text-sm font-bold text-red-400 uppercase">Pi Sign-In Failed</h1>
          <p className="text-xs text-slate-400 wrap-anywhere">{error}</p>
          <button
            type="button"
            onClick={() => router.replace("/")}
            className="w-full py-2 bg-slate-800 hover:bg-slate-700 text-xs font-bold uppercase rounded"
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
