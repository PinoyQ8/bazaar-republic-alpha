"use client";

import { useState, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  ShieldCheck,
  AlertTriangle,
  KeyRound,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { safePiAuthenticate } from "@/app/utils/safePi";
import {
  buildBearerAuthHeaders,
  sanitizeClientBearerToken,
} from "@/lib/auth/client-token";

type RecoveryPhase = "SELECT" | "CONFIRM" | "RESOLUTION";
type RecoveryVector = "PIONEER_RECLAIM" | "HEIR_TRANSFER" | null;

function AccountRecoveryContent() {
  const { pioneer, accessToken, login, syncSessionFromServer } = useAuth();
  const searchParams = useSearchParams();

  const [freshToken, setFreshToken] = useState<string>("");
  const [verifiedUid, setVerifiedUid] = useState<string>("");
  const [isVerifyingPi, setIsVerifyingPi] = useState(false);

  const citizenUID = (
    verifiedUid ||
    searchParams.get("uid") ||
    pioneer?.uid ||
    ""
  ).trim();
  const activeToken =
    sanitizeClientBearerToken(freshToken) ||
    sanitizeClientBearerToken(accessToken) ||
    sanitizeClientBearerToken(pioneer?.accessToken) ||
    "";

  const [phase, setPhase] = useState<RecoveryPhase>("SELECT");
  const [vector, setVector] = useState<RecoveryVector>(null);
  const [confirmedSafe, setConfirmedSafe] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>(
    "Choose whether to restore your own paused account or initiate a verified heir transfer review."
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  const handleVerifyWithPiBrowser = async (): Promise<{
    token: string;
    uid: string;
  } | null> => {
    setIsVerifyingPi(true);
    setErrorMessage(null);
    try {
      // Authenticate directly via Pi SDK so frozen accounts can still prove live Pi identity
      const authResult = await safePiAuthenticate(["username"]);
      const nextToken = (authResult?.accessToken || "").trim();
      const nextUid = (authResult?.user?.uid || "").trim();
      if (!nextToken || !nextUid) {
        throw new Error(
          "Pi Browser did not return a verified session token."
        );
      }
      setFreshToken(nextToken);
      setVerifiedUid(nextUid);
      login({
        uid: nextUid,
        username: authResult.user.username || pioneer?.username,
        accessToken: nextToken,
      });
      return { token: nextToken, uid: nextUid };
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Open this page inside Pi Browser to verify your live Pi session."
      );
      return null;
    } finally {
      setIsVerifyingPi(false);
    }
  };

  const handleVectorSelect = (selectedVector: RecoveryVector) => {
    setVector(selectedVector);
    setConfirmedSafe(false);
    setErrorMessage(null);
    setPhase("CONFIRM");
  };

  const executeVerification = async () => {
    if (!confirmedSafe) {
      setErrorMessage("Confirm the safety check before continuing.");
      return;
    }

    setIsProcessing(true);
    setErrorMessage(null);

    try {
      let resolvedUid = citizenUID;
      let resolvedToken = activeToken;

      if (
        !resolvedToken &&
        typeof window !== "undefined" &&
        (window as { Pi?: unknown }).Pi
      ) {
        const refreshed = await handleVerifyWithPiBrowser();
        if (refreshed) {
          resolvedToken = refreshed.token;
          if (!resolvedUid) resolvedUid = refreshed.uid;
        }
      }

      if (!resolvedUid) {
        setErrorMessage(
          "Verify your live session with Pi Browser first so your account UID is confirmed."
        );
        return;
      }

      const headers = buildBearerAuthHeaders(resolvedToken, {
        "Content-Type": "application/json",
      });
      if (!headers.Authorization && process.env.NODE_ENV !== "production") {
        headers["x-pioneer-local"] = "1";
      }

      const response = await fetch("/api/lift-stasis", {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({
          citizen_uid: resolvedUid,
          vector,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok || data?.success === false) {
        throw new Error(data?.error || data?.message || "Recovery verification failed.");
      }

      await syncSessionFromServer(data?.uid || resolvedUid);
      setStatusMessage(
        data?.message ||
          (vector === "HEIR_TRANSFER"
            ? "Heir transfer review logged against your sealed registry."
            : "Account safety lock lifted and normal access restored.")
      );
      setPhase("RESOLUTION");
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Could not reach recovery service."
      );
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="w-full min-w-0 bg-slate-950 text-slate-100 flex flex-col gap-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
      <header className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/academy"
            aria-label="Back to Academy"
            className="min-h-11 min-w-[44px] shrink-0 rounded-xl border border-slate-800 bg-slate-900 hover:border-slate-700 text-slate-300 hover:text-cyan-300 inline-flex items-center justify-center transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-semibold text-slate-50 truncate">
              Account Recovery &amp; Unfreeze
            </h1>
            <p className="text-[11px] font-mono text-slate-400 truncate">
              Non-Custodial Session Verification
            </p>
          </div>
        </div>
      </header>

      <div className="rounded-2xl border border-emerald-800/70 bg-emerald-950/30 p-3.5 text-xs text-emerald-200 flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          Bazaar Republic never asks for your 24-word wallet passphrase. Recovery uses your signed Pi Browser session and sealed on-ledger heir records.
        </p>
      </div>

      {/* Live Pi Browser Session Verification Card (works even when account is FROZEN) */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="min-w-0 space-y-0.5">
          <div className="font-mono text-[11px] font-semibold text-slate-200 flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span>Pi Session Verification</span>
          </div>
          <p className="text-[11px] text-slate-400 truncate">
            {activeToken
              ? `Verified session ready (${citizenUID || "Pi Account"})`
              : "Verify with Pi Browser if your frozen session needs a fresh token."}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleVerifyWithPiBrowser()}
          disabled={isVerifyingPi || isProcessing}
          className="min-h-11 px-3.5 py-2 rounded-xl border border-cyan-800/70 bg-cyan-950/40 hover:bg-cyan-900/40 text-cyan-200 font-mono text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
        >
          {isVerifyingPi
            ? "Verifying..."
            : activeToken
            ? "Refresh Pi Session"
            : "Verify with Pi Browser"}
        </button>
      </div>

      {errorMessage && (
        <div className="rounded-2xl border border-rose-800/70 bg-rose-950/40 p-3 text-xs text-rose-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span className="min-w-0 break-words">{errorMessage}</span>
        </div>
      )}

      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-4">
        <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs text-slate-300 leading-relaxed">
          {statusMessage}
        </div>

        {phase === "SELECT" && (
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => handleVectorSelect("PIONEER_RECLAIM")}
              className="w-full min-h-[48px] px-4 py-3 rounded-xl border border-emerald-700/70 bg-emerald-950/50 hover:bg-emerald-900/50 text-emerald-200 font-semibold text-xs transition-colors cursor-pointer"
            >
              Restore My Account Access (Lift Safety Freeze)
            </button>
            <button
              type="button"
              onClick={() => handleVectorSelect("HEIR_TRANSFER")}
              className="w-full min-h-[48px] px-4 py-3 rounded-xl border border-cyan-800/70 bg-cyan-950/40 hover:bg-cyan-900/40 text-cyan-200 font-semibold text-xs transition-colors cursor-pointer"
            >
              Initiate Sealed Heir Succession Review
            </button>
          </div>
        )}

        {phase === "CONFIRM" && (
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Target Account</span>
                <span className="font-mono text-slate-200 truncate">
                  {citizenUID || "Not signed in"}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Recovery Action</span>
                <span className="font-mono text-cyan-300">
                  {vector === "HEIR_TRANSFER"
                    ? "Heir Succession"
                    : "Account Reclaim"}
                </span>
              </div>
            </div>

            <label className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmedSafe}
                onChange={(e) => setConfirmedSafe(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-700 bg-slate-900 accent-emerald-500"
              />
              <span>
                I confirm my Pi Browser session is secure and I want to submit this recovery request to bzr-db.
              </span>
            </label>

            <button
              type="button"
              onClick={() => void executeVerification()}
              disabled={isProcessing || !confirmedSafe}
              className="w-full min-h-11 px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs transition-colors cursor-pointer"
            >
              {isProcessing
                ? "Verifying Session..."
                : "Verify & Execute Recovery"}
            </button>

            <button
              type="button"
              onClick={() => setPhase("SELECT")}
              disabled={isProcessing}
              className="w-full min-h-11 px-4 py-2.5 rounded-xl border border-slate-800 bg-slate-950 hover:border-slate-700 text-slate-300 text-xs font-medium transition-colors cursor-pointer"
            >
              Back to Options
            </button>
          </div>
        )}

        {phase === "RESOLUTION" && (
          <div className="space-y-3">
            <div className="rounded-xl border border-emerald-800/70 bg-emerald-950/40 p-4 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
              <h2 className="text-sm font-semibold text-emerald-200">
                Recovery Recorded
              </h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                {statusMessage}
              </p>
            </div>
            <Link
              href="/dashboard"
              className="w-full min-h-11 px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center transition-colors"
            >
              Return to Dashboard
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}

export default function RecoveryPage() {
  return (
    <Suspense
      fallback={
        <div className="w-full py-12 bg-slate-950 text-slate-300 flex items-center justify-center font-mono text-xs">
          Loading Account Recovery...
        </div>
      }
    >
      <AccountRecoveryContent />
    </Suspense>
  );
}
