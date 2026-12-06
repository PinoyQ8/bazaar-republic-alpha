// Location: components/FounderSuccessionActionCard.tsx
"use client";

import React, { useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { formatPioneerLabel } from "@/lib/pioneerLabel";

interface FounderSuccessionActionCardProps {
  customLabel?: string; // e.g., "Founder Anchor" or "X570 Relayer"
}

export default function FounderSuccessionActionCard({
  customLabel,
}: FounderSuccessionActionCardProps) {
  const { pioneer } = useAuth();
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const displayLabel = formatPioneerLabel(pioneer, customLabel);
  const canonicalUid = (pioneer?.uid || "").trim();
  const accessToken = (pioneer?.accessToken || "").trim();

  const handleHeartbeatPing = async () => {
    if (!canonicalUid) {
      setStatusMessage("No verified Pioneer UID available for request.");
      return;
    }

    setSubmitting(true);
    setStatusMessage(null);

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
      }

      const res = await fetch("/api/founder/succession", {
        method: "POST",
        headers,
        body: JSON.stringify({
          uid: canonicalUid, // Internal UID sent to API, not rendered in UI
          action: "PING",
          ...(accessToken ? { accessToken } : {}),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || "Succession ping rejected.");
      }

      setStatusMessage(`Heartbeat recorded for ${displayLabel}.`);
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : "Failed to send heartbeat."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3 font-mono text-xs text-zinc-100 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-zinc-400">Operator</span>
        <span className="font-bold text-cyan-300">{displayLabel}</span>
      </div>

      <button
        type="button"
        onClick={handleHeartbeatPing}
        disabled={submitting || !canonicalUid}
        className="w-full rounded-lg bg-amber-500 px-3 py-2 text-xs font-bold uppercase text-zinc-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
      >
        {submitting ? "Sending Ping..." : `Ping as ${displayLabel}`}
      </button>

      {statusMessage && (
        <p className="text-[11px] text-emerald-300 wrap-break-word">{statusMessage}</p>
      )}
    </div>
  );
}