"use client";

import Link from "next/link";
import { ArrowLeft, Sparkles } from "lucide-react";

export default function PiArtForge() {
  // Showcase canvas locked to Fireside's 4:5 aspect ratio (1080x1350 native scale)
  return (
    <div className="w-full min-w-0 space-y-4 font-mono text-slate-100">
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <Link
          href="/dashboard"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 text-xs font-medium text-slate-300 transition-colors hover:border-slate-700 hover:text-emerald-300"
        >
          <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
          <span>Dashboard</span>
        </Link>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-emerald-800/70 bg-emerald-950/60 px-2.5 py-1 text-xs font-semibold text-emerald-300">
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span>4:5 Showcase</span>
        </span>
      </div>

      {/* THE CANVAS CONTAINER — responsive 4:5 frame preserving the 1080x1350 layout */}
      <div
        id="pi-art-canvas"
        className="relative flex aspect-4/5 w-full flex-col items-center justify-between overflow-hidden rounded-2xl border border-zinc-800 bg-[#050505] p-5 shadow-2xl sm:p-6"
      >
        {/* THE MESH GLOW CORE */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-1/2 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-emerald-600/20 blur-[96px] sm:h-96 sm:w-96"
        />

        {/* TYPOGRAPHY OVERLAY */}
        <header className="relative z-40 pt-2 text-center">
          <h1 className="text-lg font-bold tracking-[0.35em] text-emerald-400 uppercase sm:text-xl">
            Project Bazaar
          </h1>
          <p className="mt-1.5 text-xs tracking-[0.25em] text-zinc-400 uppercase">
            MESH PROTOCOL v28
          </p>
        </header>

        {/* ISOMETRIC SCREEN STACK */}
        <div className="relative flex w-full flex-1 items-center justify-center py-4">
          {/* Screen 1: Far Left (Background) */}
          <div className="absolute z-10 -translate-x-24 translate-y-3 -rotate-12 scale-[0.68] opacity-50 transition-transform sm:-translate-x-32">
            <ScreenMockup src="/screen-1.png" label="Marketplace Sector" />
          </div>

          {/* Screen 2: Mid Left */}
          <div className="absolute z-20 -translate-x-12 translate-y-1.5 -rotate-6 scale-[0.84] opacity-80 shadow-2xl transition-transform sm:-translate-x-16">
            <ScreenMockup src="/screen-2.png" label="Escrow Sector" />
          </div>

          {/* Screen 4: Mid Right */}
          <div className="absolute z-20 translate-x-12 translate-y-1.5 rotate-6 scale-[0.84] opacity-80 shadow-2xl transition-transform sm:translate-x-16">
            <ScreenMockup src="/screen-4.png" label="Governance Sector" />
          </div>

          {/* Screen 5: Far Right (Background) */}
          <div className="absolute z-10 translate-x-24 translate-y-3 rotate-12 scale-[0.68] opacity-50 transition-transform sm:translate-x-32">
            <ScreenMockup src="/screen-5.png" label="Node Telemetry Sector" />
          </div>

          {/* Screen 3: The Center Hero (Dashboard) */}
          <div className="relative z-30 scale-100 rounded-[1.75rem] shadow-[0_0_60px_rgba(16,185,129,0.25)] transition-transform">
            <ScreenMockup src="/screen-3.png" label="Republic Command Dashboard" />
          </div>
        </div>

        {/* BOTTOM MANIFESTO PANEL */}
        <div className="relative z-40 w-full">
          <div className="rounded-lg border border-zinc-800/80 border-l-4 border-l-emerald-500 bg-zinc-950/90 p-3.5 shadow-2xl backdrop-blur-md sm:p-4">
            <p className="text-xs leading-relaxed tracking-wide text-zinc-200 sm:text-sm">
              A zero-trust digital economy where Real Pioneers lock stakes to secure the E-Network with hard-coded governance.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

// 🛡️ SUB-COMPONENT: The S23 Hardware Frame
function ScreenMockup({ src, label }: { src: string; label: string }) {
  return (
    <div className="relative aspect-[9/19.5] w-32 overflow-hidden rounded-[1.5rem] border-[4px] border-zinc-800 bg-zinc-950 shadow-[12px_12px_36px_rgba(0,0,0,0.85)] sm:w-40 sm:rounded-[1.75rem]">
      {/* Fallback wireframe if image is missing */}
      <div className="absolute inset-0 m-3 flex flex-col items-center justify-center rounded border border-emerald-900/30 text-center font-mono text-xs text-emerald-900">
        <span className="animate-pulse">[AWAITING ASSET]</span>
        <span className="mt-1 text-xs text-zinc-600">{src}</span>
      </div>

      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={`Bazaar Republic — ${label}`}
        className="absolute inset-0 z-10 h-full w-full object-cover"
      />
    </div>
  );
}
