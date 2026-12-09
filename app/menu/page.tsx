"use client";

import React, { useState } from "react";
import { useAuth } from "@/app/context/AuthContext";
import MenuConsole, { type MenuToolPanel } from "@/components/MenuConsole";
import FounderAccountSettingsCard from "@/components/founder/FounderAccountSettingsCard";
import HeirRegistryConsole from "@/components/HeirRegistryConsole";

const DEV_REGISTRY_FALLBACK_UID =
  "GDNL2PDN23QNUNWDTPVVYDHSGQTPPALHUIW7GOEGQNSSR4QVW2FDB2RZ";

export default function MenuPage() {
  const { pioneer, isFounder } = useAuth();
  const [activePanel, setActivePanel] = useState<MenuToolPanel>(null);

  const configuredFounderUid = (
    process.env.NEXT_PUBLIC_FOUNDER_PI_UID || ""
  ).trim();
  const canOpenFounderTool =
    isFounder ||
    String(pioneer?.tier || "").toUpperCase() === "BAZAAR_FOUNDER" ||
    String(pioneer?.role || "").toUpperCase() === "BAZAAR_FOUNDER" ||
    String(pioneer?.role || "").toUpperCase() === "FOUNDER" ||
    Boolean(
      configuredFounderUid &&
        pioneer?.uid &&
        pioneer.uid.trim() === configuredFounderUid
    );

  const registryCitizenUid =
    pioneer?.uid ||
    pioneer?.publicKey ||
    (process.env.NODE_ENV !== "production" ? DEV_REGISTRY_FALLBACK_UID : "");

  return (
    <main className="w-full max-w-[384px] mx-auto pb-[calc(7.5rem+env(safe-area-inset-bottom))] space-y-4">
      <MenuConsole
        activePanel={activePanel}
        onSelectPanel={setActivePanel}
      />

      {activePanel === "tier-role" && canOpenFounderTool && (
        <section
          id="founder-account-tier"
          aria-label="Founder Account Tier & Role"
          className="w-full min-w-0 space-y-2 rounded-xl border border-amber-800/60 bg-slate-950 p-3 font-mono scroll-mt-4"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
              Founder Account Tier &amp; Role
            </h2>
            <button
              type="button"
              onClick={() => setActivePanel(null)}
              className="min-h-[44px] px-3 text-xs text-slate-300 hover:text-slate-100 cursor-pointer"
            >
              Hide
            </button>
          </div>
          <FounderAccountSettingsCard />
        </section>
      )}

      {activePanel === "deadman" && registryCitizenUid && (
        <section
          id="deadman-registry"
          aria-label="Heir & Inactivity Registry"
          className="w-full min-w-0 space-y-2 rounded-xl border border-cyan-800/60 bg-slate-950 p-3 font-mono scroll-mt-4"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
              Heir &amp; Inactivity Registry
            </h2>
            <button
              type="button"
              onClick={() => setActivePanel(null)}
              className="min-h-[44px] px-3 text-xs text-slate-300 hover:text-slate-100 cursor-pointer"
            >
              Hide
            </button>
          </div>
          <HeirRegistryConsole
            citizenUID={registryCitizenUid}
            liveAccessToken={pioneer?.accessToken || ""}
          />
        </section>
      )}
    </main>
  );
}
