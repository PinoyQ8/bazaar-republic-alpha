"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { safePiAuthenticate } from "@/app/utils/safePi";

const HOLD_DURATION_MS = 3000;
const TICK_MS = 60;

export default function AssetFreezeLock() {
  const { pioneer, accessToken, login, syncSessionFromServer } = useAuth();
  const [progress, setProgress] = useState<number>(0);
  const [isLocked, setIsLocked] = useState<boolean>(
    String(pioneer?.status || "").toUpperCase() === "FROZEN"
  );
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progressIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const inFlightRef = useRef<boolean>(false);

  const clearTimers = useCallback(() => {
    if (progressIntervalRef.current) {
      clearInterval(progressIntervalRef.current);
      progressIntervalRef.current = null;
    }
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  // Reactively sync lock state when AuthContext hydrates or stasis is lifted
  useEffect(() => {
    const frozenNow = String(pioneer?.status || "").toUpperCase() === "FROZEN";
    setIsLocked(frozenNow);
    setProgress(frozenNow ? 100 : 0);
  }, [pioneer?.status]);

  // Ensure timers are always cleaned up on unmount
  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

  const executeFreezeProtocol = useCallback(async () => {
    clearTimers();
    if (inFlightRef.current) return;

    const uid = (pioneer?.uid || "").trim();
    if (!uid) {
      setFeedback("Sign in with Pi first before engaging emergency account lock.");
      setProgress(0);
      return;
    }

    inFlightRef.current = true;
    setBusy(true);
    setFeedback(null);

    try {
      let token = (
        accessToken ||
        pioneer?.accessToken ||
        (typeof window !== "undefined"
          ? window.localStorage.getItem("pi_access_token") || ""
          : "")
      ).trim();

      if (!token && typeof window !== "undefined" && (window as { Pi?: unknown }).Pi) {
        try {
          const authRes = await safePiAuthenticate(["username"]);
          if (authRes?.accessToken) {
            token = authRes.accessToken.trim();
            login({ accessToken: token });
          }
        } catch {
          // Proceed so server returns actionable 401 message if needed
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

      const res = await fetch("/api/engage-stasis", {
        method: "POST",
        headers,
        body: JSON.stringify({
          citizen_uid: uid,
          reason: "Pioneer emergency 3-second hold freeze",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        throw new Error(data?.error || data?.message || "Could not engage emergency lock.");
      }
      setIsLocked(true);
      setProgress(100);
      setFeedback(
        data.message || "Emergency account lock engaged in bzr-db."
      );
      await syncSessionFromServer(uid);
    } catch (err: unknown) {
      setProgress(0);
      setFeedback(
        err instanceof Error ? err.message : "Failed to engage account lock."
      );
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  }, [accessToken, clearTimers, login, pioneer?.accessToken, pioneer?.uid, syncSessionFromServer]);

  const startHold = useCallback(() => {
    if (isLocked || busy || inFlightRef.current) return;
    clearTimers();
    setFeedback(null);
    setProgress(0);

    const step = (100 * TICK_MS) / HOLD_DURATION_MS;
    progressIntervalRef.current = setInterval(() => {
      setProgress((prev) => Math.min(100, prev + step));
    }, TICK_MS);

    holdTimerRef.current = setTimeout(() => {
      void executeFreezeProtocol();
    }, HOLD_DURATION_MS);
  }, [busy, clearTimers, executeFreezeProtocol, isLocked]);

  const cancelHold = useCallback(() => {
    clearTimers();
    if (!isLocked && !inFlightRef.current) {
      setProgress(0);
    }
  }, [clearTimers, isLocked]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.repeat) return;
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      startHold();
    }
  };

  const handleKeyUp = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      cancelHold();
    }
  };

  return (
    <div className="w-full space-y-2">
      <div className="relative w-full bg-slate-950 rounded-xl overflow-hidden border border-rose-800/70">
        <div
          aria-hidden="true"
          className="absolute top-0 left-0 h-full bg-rose-700/70 transition-[width] duration-75 ease-linear"
          style={{ width: `${Math.round(progress)}%` }}
        />

        <button
          type="button"
          disabled={isLocked || busy}
          aria-label="Press and hold for 3 seconds to freeze your account"
          className="relative z-10 w-full min-h-11 px-4 py-3 text-rose-100 font-semibold text-xs tracking-wide select-none touch-none cursor-pointer disabled:cursor-not-allowed"
          onPointerDown={(e) => {
            if (e.button !== 0 && e.pointerType === "mouse") return;
            startHold();
          }}
          onPointerUp={cancelHold}
          onPointerLeave={cancelHold}
          onPointerCancel={cancelHold}
          onKeyDown={handleKeyDown}
          onKeyUp={handleKeyUp}
          onBlur={cancelHold}
        >
          {busy
            ? "Engaging Safety Lock..."
            : isLocked
            ? "Account Safety Lock Active"
            : progress > 0
            ? `Holding to Freeze (${Math.round(progress)}%)...`
            : "Press & Hold (3s) to Freeze Account"}
        </button>
      </div>

      {feedback && (
        <p className="text-[11px] text-slate-300 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 leading-relaxed">
          {feedback}
        </p>
      )}

      {isLocked && (
        <div className="rounded-xl border border-amber-800/70 bg-amber-950/30 p-3 space-y-2 text-[11px] text-amber-200">
          <p className="leading-relaxed">
            Your account write actions are currently paused. Use the Recovery page with a verified Pi Browser session to lift this safety lock.
          </p>
          <Link
            href="/recovery"
            className="w-full min-h-11 inline-flex items-center justify-center rounded-xl border border-amber-700/80 bg-slate-950 hover:border-amber-600 px-3 py-2 font-mono text-xs font-semibold text-amber-200 transition-colors"
          >
            Go to Account Recovery &amp; Unfreeze
          </Link>
        </div>
      )}
    </div>
  );
}
