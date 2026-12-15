"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldAlert, LogOut } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

export function MainnetDemoBanner() {
  const router = useRouter();
  const { isDemo, syncSessionFromServer } = useAuth();
  const [exiting, setExiting] = useState(false);

  if (!isDemo) return null;

  const handleExitDemo = async () => {
    try {
      setExiting(true);
      await fetch("/api/passport/demo", {
        method: "DELETE",
        credentials: "include",
      });
      await syncSessionFromServer();
      router.refresh();
    } finally {
      setExiting(false);
    }
  };

  return (
    <aside
      aria-label="Mainnet Judge Demo Notice"
      className="w-full bg-amber-500/15 border-b border-amber-500/35 px-3 py-2 text-amber-200 font-mono"
    >
      <div className="flex items-center justify-between gap-2 text-[10px]">
        <div className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-amber-300">
          <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-amber-400" />
          <span>Hackathon Demo · Read-Only</span>
        </div>

        <button
          type="button"
          onClick={handleExitDemo}
          disabled={exiting}
          className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-950/60 px-2 py-0.5 text-[9px] font-bold uppercase text-amber-200 hover:bg-amber-900/60 disabled:opacity-50"
        >
          <LogOut className="w-2.5 h-2.5" />
          <span>{exiting ? "Exiting..." : "Exit Demo"}</span>
        </button>
      </div>

      <p className="mt-1 text-[10px] leading-snug text-amber-100/85 font-sans">
        Mainnet read-only preview active — browsing is enabled, while payments,
        escrow mutations, and privileged actions are locked (`403 DEMO_READ_ONLY`).
      </p>
    </aside>
  );
}

export default MainnetDemoBanner;