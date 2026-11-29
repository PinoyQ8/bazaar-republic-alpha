"use client";

import React, { useState } from "react";
import { useAuth } from "@/app/context/AuthContext";
import MenuConsole, { type MenuToolPanel } from "@/components/MenuConsole";
import FounderAccountSettingsCard from "@/components/founder/FounderAccountSettingsCard";
import HeirRegistryConsole from "@/components/HeirRegistryConsole";

const DEV_REGISTRY_FALLBACK_UID =
  "GDNL2PDN23QNUNWDTPVVYDHSGQTPPALHUIW7GOEGQNSSR4QVW2FDB2RZ";

export default function MenuPage() {
  const { pioneer } = useAuth();
  const [activePanel, setActivePanel] = useState<MenuToolPanel>(null);

  const registryCitizenUid =
    pioneer?.uid ||
    pioneer?.publicKey ||
    (process.env.NODE_ENV !== "production" ? DEV_REGISTRY_FALLBACK_UID : "");

  return (
    <main className="w-full max-w-[384px] mx-auto pb-24 space-y-4">
      <MenuConsole
        activePanel={activePanel}
        onSelectPanel={setActivePanel}
      />

      {activePanel === "tier-role" && (
        <section
          id="founder-account-tier"
          aria-label="Founder Account Tier & Role"
          className="w-full min-w-0 space-y-2 rounded-xl border border-amber-800/50 bg-zinc-950/90 p-3 font-mono scroll-mt-4"
        >
          <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
            <h2 className="text-[11px] font-bold uppercase tracking-widest text-amber-300">
              Founder Account Tier & Role
            </h2>
            <button
              type="button"
              onClick={() => setActivePanel(null)}
              className="text-[10px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
            >
              HIDE
            </button>
          </div>
          <FounderAccountSettingsCard />
        </section>
      )}

      {activePanel === "deadman" && registryCitizenUid && (
        <section
          id="deadman-registry"
          aria-label="Deadman Registry"
          className="w-full min-w-0 space-y-2 rounded-xl border border-purple-800/50 bg-zinc-950/90 p-3 font-mono scroll-mt-4"
        >
          <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
            <h2 className="text-[11px] font-bold uppercase tracking-widest text-purple-300">
              Deadman Registry
            </h2>
            <button
              type="button"
              onClick={() => setActivePanel(null)}
              className="text-[10px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
            >
              HIDE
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