"use client";

import { useState, useRef } from "react";
import { useAuth } from "@/context/AuthContext";

export default function AssetFreezeLock() {
  const { pioneer, syncSessionFromServer } = useAuth();
  const [progress, setProgress] = useState<number>(0);
  const [isLocked, setIsLocked] = useState<boolean>(
    String(pioneer?.status || "").toUpperCase() === "FROZEN"
  );
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progressIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const startHold = () => {
    if (isLocked || busy) return;
    setFeedback(null);
    progressIntervalRef.current = setInterval(() => {
      setProgress((prev) => (prev < 100 ? prev + 2 : 100));
    }, 60);

    holdTimerRef.current = setTimeout(() => {
      void executeFreezeProtocol();
    }, 3000);
  };

  const cancelHold = () => {
    if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    if (!isLocked) setProgress(0);
  };

  const executeFreezeProtocol = async () => {
    if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
    const uid = (pioneer?.uid || "").trim();
    if (!uid) {
      setFeedback("Sign in with Pi first before engaging emergency account lock.");
      setProgress(0);
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/engage-stasis", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-pioneer-uid": uid,
        },
        body: JSON.stringify({
          citizen_uid: uid,
          reason: "Pioneer emergency 3-second hold freeze",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        throw new Error(data?.message || "Could not engage emergency lock.");
      }
      setIsLocked(true);
      setProgress(100);
      setFeedback(data.message || "Emergency account lock engaged in bzr-db.");
      await syncSessionFromServer(uid);
    } catch (err: any) {
      setProgress(0);
      setFeedback(err?.message || "Failed to engage account lock.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-full space-y-2">
      <div className="relative w-full bg-slate-950 rounded-xl overflow-hidden border border-rose-800/70">
        <div
          className="absolute top-0 left-0 h-full bg-rose-700/70 transition-all duration-75 ease-linear"
          style={{ width: `${progress}%` }}
        />

        <button
          type="button"
          disabled={isLocked || busy}
          className="relative z-10 w-full min-h-[44px] px-4 py-3 text-rose-100 font-semibold text-xs tracking-wide select-none cursor-pointer disabled:cursor-not-allowed"
          onTouchStart={startHold}
          onTouchEnd={cancelHold}
          onMouseDown={startHold}
          onMouseUp={cancelHold}
          onMouseLeave={cancelHold}
        >
          {busy
            ? "Engaging Safety Lock..."
            : isLocked
            ? "Account Safety Lock Active"
            : "Press & Hold (3s) to Freeze Account"}
        </button>
      </div>
      {feedback && (
        <p className="text-[11px] text-slate-300 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2">
          {feedback}
        </p>
      )}
    </div>
  );
}