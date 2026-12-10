// Location: components/academy/GenesisTesterResetCard.tsx
"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Lock,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { safePiAuthenticate } from "@/app/utils/safePi";
import type { GovernanceTierLevel } from "@/app/lib/governance/tierRbac";

type ResetScope = "ACADEMY_ONLY" | "TESTER_PROFILE";

const CONFIRMATION_PHRASE = "RESET TESTNET";

export interface GenesisTesterResetCardProps {
  tierLevel: GovernanceTierLevel;
  isFounder: boolean;
  onResetComplete?: () => Promise<void> | void;
}

export function isGenesisTesterResetEnabledClient(): boolean {
  return (
    process.env.NEXT_PUBLIC_ENABLE_GENESIS_TESTER_RESET === "true" &&
    process.env.NEXT_PUBLIC_PI_SANDBOX !== "false"
  );
}

export default function GenesisTesterResetCard({
  tierLevel,
  isFounder,
  onResetComplete,
}: GenesisTesterResetCardProps) {
  const { pioneer, accessToken, login, syncSessionFromServer } = useAuth();

  const [resetScope, setResetScope] = useState<ResetScope>("ACADEMY_ONLY");
  const [step, setStep] = useState<"CONFIGURE" | "CONFIRM" | "DONE">(
    "CONFIGURE"
  );
  const [acknowledgeScope, setAcknowledgeScope] = useState(false);
  const [confirmationInput, setConfirmationInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (!isGenesisTesterResetEnabledClient()) {
    return null;
  }

  const isEligibleUi = isFounder || tierLevel >= 5;
  if (!isEligibleUi) {
    return null;
  }

  const normalizedStatus = String(pioneer?.status || "ACTIVE").toUpperCase();
  const isAccountRestricted =
    normalizedStatus === "FROZEN" ||
    normalizedStatus === "SUSPENDED" ||
    normalizedStatus === "QUARANTINED";

  const canSubmit =
    !busy &&
    !isAccountRestricted &&
    acknowledgeScope &&
    confirmationInput.trim() === CONFIRMATION_PHRASE;

  const handleExecuteReset = async () => {
    if (!canSubmit) return;
    const uid = (pioneer?.uid || "").trim();
    if (!uid) {
      setErrorMsg("Sign in with Pi Browser first before running a Testnet reset.");
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      let token = (
        accessToken ||
        pioneer?.accessToken ||
        (typeof window !== "undefined"
          ? window.localStorage.getItem("pi_access_token") || ""
          : "")
      ).trim();

      if (
        !token &&
        typeof window !== "undefined" &&
        (window as { Pi?: unknown }).Pi
      ) {
        const authRes = await safePiAuthenticate(["username"]);
        if (authRes?.accessToken) {
          token = authRes.accessToken.trim();
          login({ accessToken: token });
        }
      }

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "x-pioneer-uid": uid,
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      } else if (process.env.NODE_ENV !== "production") {
        headers["x-pioneer-local"] = "1";
      }

      const res = await fetch("/api/testnet/genesis-reset", {
        method: "POST",
        headers,
        body: JSON.stringify({
          uid,
          resetScope,
          confirmationPhrase: confirmationInput.trim(),
          acknowledgeScope,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        throw new Error(
          data?.message || data?.error || `Testnet reset failed (HTTP ${res.status}).`
        );
      }

      await syncSessionFromServer(uid);
      if (onResetComplete) {
        await onResetComplete();
      }

      setSuccessMsg(
        data?.message || "Testnet Genesis tester state reset completed."
      );
      setConfirmationInput("");
      setAcknowledgeScope(false);
      setStep("DONE");
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Testnet reset request failed."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-amber-800/70 bg-slate-950 p-3.5 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[11px] font-semibold text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
          <RotateCcw className="w-3.5 h-3.5 shrink-0 text-amber-400" />
          <span>Testnet Genesis Reset</span>
        </span>
        <span className="shrink-0 whitespace-nowrap rounded-md border border-amber-800/70 bg-amber-950/50 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-200 uppercase">
          Testnet Only
        </span>
      </div>

      {isAccountRestricted ? (
        <div className="rounded-xl border border-rose-800/70 bg-rose-950/30 p-3 space-y-2 text-[11px] text-rose-200">
          <div className="flex items-start gap-2">
            <Lock className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Reset is blocked while your account status is{" "}
              <strong className="font-mono">{normalizedStatus}</strong>. Panic locks and security restrictions cannot be bypassed by Testnet Reset — lift stasis on the Recovery page first.
            </p>
          </div>
          <Link
            href="/recovery"
            className="w-full min-h-[44px] inline-flex items-center justify-center rounded-xl border border-rose-800/70 bg-slate-950 hover:border-rose-600 px-3 py-2 font-mono text-xs font-semibold text-rose-200 transition-colors"
          >
            Open Account Recovery
          </Link>
        </div>
      ) : (
        <>
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 space-y-1.5 text-[11px] text-slate-300 leading-relaxed">
            <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
              <span>Always Preserved</span>
            </div>
            <p className="text-slate-400">
              AuditLog history, passkeys, shield accounts, Pi/mBZR balances, escrows, stakes, payments, and freeze/quarantine protections are never deleted or bypassed.
            </p>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-800/70 bg-rose-950/40 p-2.5 text-[11px] text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
              <span className="min-w-0 break-words">{errorMsg}</span>
            </div>
          )}

          {step === "CONFIGURE" && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setResetScope("ACADEMY_ONLY")}
                  aria-pressed={resetScope === "ACADEMY_ONLY"}
                  className={`min-h-[44px] p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    resetScope === "ACADEMY_ONLY"
                      ? "border-cyan-600 bg-cyan-950/50 text-cyan-100"
                      : "border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  <div className="font-mono text-[11px] font-semibold">
                    Academy Steps Only
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Clears Steps 1–4 &amp; quiz logs. Keeps your Genesis tier.
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setResetScope("TESTER_PROFILE")}
                  aria-pressed={resetScope === "TESTER_PROFILE"}
                  className={`min-h-[44px] p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    resetScope === "TESTER_PROFILE"
                      ? "border-amber-600 bg-amber-950/50 text-amber-100"
                      : "border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  <div className="font-mono text-[11px] font-semibold">
                    Full Tester Profile
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Clears Academy logs &amp; resets tier/chamber to CITIZEN.
                  </div>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setAcknowledgeScope(false);
                  setConfirmationInput("");
                  setStep("CONFIRM");
                }}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-amber-700/80 bg-amber-950/50 hover:bg-amber-900/50 text-amber-200 font-mono text-xs font-semibold transition-colors cursor-pointer"
              >
                Continue to Step 2 Confirmation
              </button>
            </div>
          )}

          {step === "CONFIRM" && (
            <div className="space-y-3">
              <div className="rounded-xl border border-amber-800/60 bg-amber-950/25 p-3 text-[11px] text-amber-200 space-y-1">
                <div className="font-mono font-semibold uppercase">
                  Confirming Scope:{" "}
                  {resetScope === "TESTER_PROFILE"
                    ? "Full Tester Profile"
                    : "Academy Steps Only"}
                </div>
                <p className="text-slate-300 leading-relaxed">
                  {resetScope === "TESTER_PROFILE"
                    ? "This clears your AcademyLog records and resets your tier and chamber to CITIZEN on Testnet. An immutable GENESIS_TESTER_RESET audit entry will be recorded."
                    : "This clears your AcademyLog records so you can re-test Steps 1–4 and quizzes. An immutable GENESIS_TESTER_RESET audit entry will be recorded."}
                </p>
              </div>

              <label className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-900 p-3 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={acknowledgeScope}
                  onChange={(e) => setAcknowledgeScope(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-700 bg-slate-950 accent-amber-500"
                />
                <span>
                  I understand this Testnet-only reset applies to my own account and writes an audit record to bzr-db.
                </span>
              </label>

              <div className="space-y-1.5">
                <label
                  htmlFor="genesis-reset-phrase"
                  className="block font-mono text-[10px] uppercase tracking-wider text-slate-400"
                >
                  Type <strong className="text-amber-300">{CONFIRMATION_PHRASE}</strong> to confirm
                </label>
                <input
                  id="genesis-reset-phrase"
                  type="text"
                  value={confirmationInput}
                  onChange={(e) => setConfirmationInput(e.target.value)}
                  placeholder={CONFIRMATION_PHRASE}
                  disabled={busy}
                  autoComplete="off"
                  className="w-full min-h-[44px] rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setErrorMsg(null);
                    setStep("CONFIGURE");
                  }}
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-800 bg-slate-900 hover:border-slate-700 text-slate-300 font-mono text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={!canSubmit}
                  onClick={() => void handleExecuteReset()}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-mono text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  {busy ? "Resetting..." : "Execute Testnet Reset"}
                </button>
              </div>
            </div>
          )}

          {step === "DONE" && (
            <div className="rounded-xl border border-emerald-800/70 bg-emerald-950/35 p-3 space-y-2.5 text-[11px] text-emerald-200">
              <div className="flex items-center gap-1.5 font-semibold">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                <span>Testnet Reset Complete</span>
              </div>
              <p className="text-slate-300 leading-relaxed">{successMsg}</p>
              <button
                type="button"
                onClick={() => setStep("CONFIGURE")}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-800 bg-slate-950 hover:border-slate-700 text-slate-200 font-mono text-xs font-semibold transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
