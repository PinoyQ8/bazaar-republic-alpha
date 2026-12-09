// Location: app/academy/remote-tunnel/page.tsx
"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft, ShieldCheck, Server, Terminal, Lock, Box, Activity } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { normalizeTierLevel } from "@/app/lib/governance/tierRbac";

export default function RemoteAccessManual() {
  const { pioneer, isFounder } = useAuth();
  const tierLevel = normalizeTierLevel(pioneer?.tier ?? 1);
  const canViewManual = isFounder || tierLevel >= 4;

  return (
    <div className="w-full min-w-0 bg-slate-950 pb-[calc(7.5rem+env(safe-area-inset-bottom))] text-slate-300 space-y-5">
      <header className="border-b border-slate-800 pb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/academy"
            aria-label="Back to Academy"
            className="min-h-[44px] min-w-[44px] shrink-0 rounded-xl border border-slate-800 bg-slate-900 hover:border-slate-700 text-slate-300 hover:text-cyan-300 inline-flex items-center justify-center transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-semibold text-slate-50 flex items-center gap-1.5 truncate">
              <Server className="w-4 h-4 text-cyan-400 shrink-0" />
              <span className="truncate">SoloHost &amp; Remote Relay Manual</span>
            </h1>
            <p className="text-[11px] font-mono text-slate-400 truncate">
              Network Steward (Level 4+) Reference
            </p>
          </div>
        </div>
        <span className="shrink-0 whitespace-nowrap rounded-md border border-emerald-800/70 bg-emerald-950/60 px-2 py-0.5 text-[10px] font-mono font-semibold text-emerald-300">
          Lvl 4+
        </span>
      </header>

      {!canViewManual ? (
        <section className="rounded-2xl border border-amber-800/70 bg-amber-950/30 p-4 space-y-3 text-xs text-amber-200">
          <div className="flex items-center gap-2 font-semibold text-amber-300">
            <Lock className="w-4 h-4 shrink-0" />
            <span>Network Steward (Level 4+) Clearance Required</span>
          </div>
          <p className="text-slate-300 leading-relaxed">
            Complete Steps 1–3 in Pioneer Academy to unlock Network Steward infrastructure manuals and SoloHost relay configuration.
          </p>
          <Link
            href="/academy"
            className="w-full min-h-[44px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center"
          >
            Return to Academy Path
          </Link>
        </section>
      ) : (
        <div className="w-full space-y-6 font-mono">
          <section className="space-y-3">
            <h2 className="text-sm font-bold text-emerald-400 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0" /> 1. System Topology
            </h2>
            <p className="text-xs leading-relaxed text-slate-400 font-sans">
              The Bazaar Remote Access Bridge enables encrypted RPC transport between mobile clients and your local SoloHost workstation without exposing open inbound ports.
            </p>
            <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl text-[11px] text-cyan-300 overflow-x-auto">
              <pre>{`[ Mobile / Pi Browser ]
          |
          v (POST /api/tunnel with x-bazaar-node-key)
 [ Cloud Edge Relay (/api/tunnel) ]
          |
          v (Buffered Task Queue)
[ Local Workstation Daemon (npm run tunnel) ]
          |
    +-----+----------------+
    v                      v
[ SoloHost Local RPC ]   [ Pi Testnet / Horizon ]
  (Port 31401)            (api.testnet.minepi.com)`}</pre>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-sm font-bold text-amber-300 flex items-center gap-2">
              <Terminal className="w-4 h-4 shrink-0" /> 2. Environment Configuration
            </h2>
            <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl text-xs text-slate-300 space-y-2">
              <p className="font-sans text-slate-400">
                Always configure <code className="text-amber-300 font-mono">PI_API_KEY</code> (or a dedicated relay secret) via environment variables—never hardcode fallback secrets in source files.
              </p>
              <div className="bg-slate-950 p-3 rounded-lg border border-slate-800 text-[11px] text-emerald-300 overflow-x-auto">
                <pre>{`# Start local SoloHost tunnel daemon
npm run tunnel

# Verify local SoloHost RPC health
curl http://localhost:31401/`}</pre>
              </div>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-sm font-bold text-rose-300 flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0" /> 3. Security &amp; Hardening
            </h2>
            <div className="grid grid-cols-1 gap-3 text-xs font-sans">
              <div className="p-3.5 border border-slate-800 bg-slate-900 rounded-xl space-y-1">
                <strong className="text-rose-300 block">SSRF Protection</strong>
                <span className="text-slate-400">
                  Enforce the <code className="font-mono text-slate-200">x-bazaar-node-key</code> header and restrict proxied endpoints to whitelisted local RPC paths.
                </span>
              </div>
              <div className="p-3.5 border border-slate-800 bg-slate-900 rounded-xl space-y-1">
                <strong className="text-cyan-300 block flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 shrink-0" />
                  <span>Container Validation</span>
                </strong>
                <span className="text-slate-400">
                  Verify <code className="font-mono text-slate-200">config_options.yml</code> and Docker health before enabling automated relay polling.
                </span>
              </div>
              <div className="p-3.5 border border-slate-800 bg-slate-900 rounded-xl space-y-1">
                <strong className="text-emerald-300 block flex items-center gap-1.5">
                  <Box className="w-3.5 h-3.5 shrink-0" />
                  <span>Uptime Shield Target</span>
                </strong>
                <span className="text-slate-400">
                  Keep node availability above 90% (92% optimal) to maintain active Network Steward governance weight.
                </span>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}