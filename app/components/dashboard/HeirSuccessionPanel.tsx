"use client";

import React, { useEffect, useState } from "react";
import {
  Clock,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  UserMinus,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";

interface HeirSuccessionProps {
  founderAddress: string;
  isFounder: boolean;
}

type SuccessionState =
  | "FOUNDER_ACTIVE"
  | "SUCCESSION_GRACE"
  | "DESCENDANTS_ACTIVE";

interface HydratedHeir {
  label?: string;
  address: string;
  allocationPercent?: number;
}

export default function HeirSuccessionPanel({
  founderAddress,
  isFounder,
}: HeirSuccessionProps) {
  const { pioneer, accessToken } = useAuth();
  const [lastCheckIn, setLastCheckIn] = useState<string>(
    new Date().toISOString()
  );
  const [nextDueAt, setNextDueAt] = useState<string | null>(null);
  const [state, setState] = useState<SuccessionState>("FOUNDER_ACTIVE");
  const [designatedHeirs, setDesignatedHeirs] = useState<HydratedHeir[]>([]);
  const [sealedAt, setSealedAt] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    const uid = pioneer?.uid || founderAddress || "BAZAAR_FOUNDER";
    let active = true;

    (async () => {
      try {
        const token = (
          accessToken ||
          pioneer?.accessToken ||
          (typeof window !== "undefined"
            ? window.localStorage.getItem("pi_access_token") || ""
            : "")
        ).trim();
        const headers = token ? { Authorization: `Bearer ${token}` } : undefined;

        const [successionRes, heirsRes] = await Promise.all([
          fetch(`/api/founder/succession?uid=${encodeURIComponent(uid)}`, {
            cache: "no-store",
            headers,
          }),
          fetch(
            `/api/register-heir?citizen_uid=${encodeURIComponent(uid)}`,
            { cache: "no-store", headers }
          ),
        ]);

        if (!active) return;

        if (successionRes.ok) {
          const data = await successionRes.json();
          if (data?.success) {
            if (data.state) setState(data.state as SuccessionState);
            if (data.lastCheckIn) setLastCheckIn(String(data.lastCheckIn));
            if (data.nextInactivityDueAt) setNextDueAt(String(data.nextInactivityDueAt));
          }
        }

        if (heirsRes.ok) {
          const heirData = await heirsRes.json();
          if (heirData?.success && Array.isArray(heirData.heirs)) {
            setDesignatedHeirs(heirData.heirs);
            setSealedAt(heirData.sealedAt ? String(heirData.sealedAt) : null);
          }
        }
      } catch {
        // Keep current state if offline
      }
    })();

    return () => {
      active = false;
    };
  }, [accessToken, founderAddress, pioneer?.accessToken, pioneer?.uid]);

  const runAction = async (
    action: "PING" | "TRIGGER_GRACE" | "RETIRE_FOUNDER"
  ) => {
    const uid = pioneer?.uid || founderAddress || "BAZAAR_FOUNDER";
    setBusyAction(action);
    setFeedback(null);
    try {
      const token = (accessToken || pioneer?.accessToken || "").trim();
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      } else {
        headers["x-solohost-offline"] = "1";
      }

      const res = await fetch("/api/founder/succession", {
        method: "POST",
        headers,
        body: JSON.stringify({ uid, action }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data?.error || data?.message || "Succession request failed.");
      }
      setState(data.state as SuccessionState);
      if (data.lastCheckIn) {
        setLastCheckIn(data.lastCheckIn);
      }
      if (data.nextInactivityDueAt) {
        setNextDueAt(data.nextInactivityDueAt);
      }
      if (action === "PING") {
        setFeedback("Check-in recorded. 90-day inactivity timer reset.");
      } else if (action === "TRIGGER_GRACE") {
        setFeedback("14-day succession grace window started.");
      } else {
        setFeedback("Founder retired. Designated trustees unlocked for Chamber 1.");
      }
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : "Succession action failed."
      );
    } finally {
      setBusyAction(null);
    }
  };

  const descendantsBadge =
    state === "DESCENDANTS_ACTIVE"
      ? "Trustees: Active"
      : state === "SUCCESSION_GRACE"
      ? "Trustees: Standby (14d Grace)"
      : "Trustees: Dormant";

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3.5 overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2 min-w-0">
          <KeyRound className="w-4 h-4 text-amber-400 shrink-0" />
          <h2 className="text-xs font-mono font-semibold text-slate-100 tracking-wider uppercase truncate">
            Inactivity &amp; Succession Timer
          </h2>
        </div>
        <span className="shrink-0 whitespace-nowrap text-[10px] font-mono font-semibold px-2 py-0.5 rounded-md bg-amber-950/60 text-amber-300 border border-amber-800/70">
          90d Switch · 14d Grace
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 min-w-0">
          <span className="text-[10px] font-mono text-slate-400 block uppercase">
            Account Anchor
          </span>
          <span className="text-xs text-slate-200 truncate block mt-0.5 font-mono">
            {founderAddress
              ? `${founderAddress.slice(0, 6)}...${founderAddress.slice(-4)}`
              : "Not Connected"}
          </span>
        </div>
        <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 min-w-0">
          <span className="text-[10px] font-mono text-slate-400 block uppercase">
            Timer State
          </span>
          <span
            className={`text-xs font-mono font-semibold flex items-center gap-1 mt-0.5 truncate ${
              state === "DESCENDANTS_ACTIVE"
                ? "text-amber-300"
                : state === "SUCCESSION_GRACE"
                ? "text-rose-300"
                : "text-emerald-300"
            }`}
          >
            <Clock size={12} className="shrink-0" />
            <span className="truncate">{state}</span>
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-950 px-3 py-2 rounded-xl border border-slate-800 text-[11px] font-mono">
        <span className="text-slate-300">{descendantsBadge}</span>
        <span className="text-slate-400 tabular-nums">
          {nextDueAt
            ? `Due: ${new Date(nextDueAt).toLocaleDateString()}`
            : `Last check-in: ${new Date(lastCheckIn).toLocaleTimeString()}`}
        </span>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 uppercase tracking-wider">
          <span>Sealed Heir Trustees</span>
          {sealedAt && (
            <span className="text-[10px] text-emerald-300 normal-case">
              Sealed: {new Date(sealedAt).toLocaleDateString()}
            </span>
          )}
        </div>
        {designatedHeirs.length === 0 ? (
          <div className="bg-slate-950 px-3 py-2.5 rounded-xl border border-dashed border-slate-800 text-xs text-slate-400">
            No heirs sealed yet. Add heirs in the Heir Allocation Registry above.
          </div>
        ) : (
          <div className="space-y-1.5">
            {designatedHeirs.map((heir, index) => (
              <div
                key={`${heir.address}-${index}`}
                className="flex items-center justify-between gap-2 bg-slate-950 px-3 py-2 rounded-xl border border-slate-800 text-xs w-full min-w-0 overflow-hidden"
              >
                <div className="min-w-0 flex-1 overflow-hidden">
                  <span className="text-slate-100 font-medium block truncate">
                    {heir.label || `Trustee #${index + 1}`}
                  </span>
                  <span
                    title={heir.address}
                    className="text-slate-400 font-mono text-[11px] block truncate"
                  >
                    {heir.address.length > 16
                      ? `${heir.address.slice(0, 8)}...${heir.address.slice(-6)}`
                      : heir.address}
                  </span>
                </div>
                <span className="text-cyan-300 font-mono font-semibold shrink-0 whitespace-nowrap tabular-nums">
                  {typeof heir.allocationPercent === "number"
                    ? `${heir.allocationPercent}%`
                    : `Trustee #${index + 1}`}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {isFounder && (
        <div className="space-y-2 pt-2 border-t border-slate-800">
          <button
            type="button"
            onClick={() => runAction("PING")}
            disabled={busyAction !== null}
            className="w-full min-h-11 py-2.5 px-4 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            {busyAction === "PING" ? (
              <>
                <RefreshCw size={14} className="animate-spin motion-reduce:animate-none text-slate-950" />
                <span>Recording Check-In...</span>
              </>
            ) : (
              <>
                <UserCheck size={14} />
                <span>Confirm Active Check-In (Reset 90d Timer)</span>
              </>
            )}
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => runAction("TRIGGER_GRACE")}
              disabled={busyAction !== null}
              className="min-h-11 py-2 px-3 bg-slate-950 hover:border-amber-700 disabled:opacity-50 border border-slate-800 text-amber-300 font-semibold text-xs rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ShieldAlert size={13} className="shrink-0" />
              <span>Start 14d Grace</span>
            </button>
            <button
              type="button"
              onClick={() => runAction("RETIRE_FOUNDER")}
              disabled={busyAction !== null}
              className="min-h-11 py-2 px-3 bg-rose-950/50 hover:bg-rose-900/50 disabled:opacity-50 border border-rose-800/70 text-rose-300 font-semibold text-xs rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <UserMinus size={13} className="shrink-0" />
              <span>Retire Anchor</span>
            </button>
          </div>
        </div>
      )}

      {feedback && (
        <p className="text-xs text-cyan-200 bg-cyan-950/40 border border-cyan-800/60 rounded-xl px-3 py-2 wrap-break-word">
          {feedback}
        </p>
      )}
    </div>
  );
}