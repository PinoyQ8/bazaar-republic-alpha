// Location: components/RootAppShell.tsx
"use client";

import React from "react";
import { usePathname } from "next/navigation";
import MainnetDemoBanner from "@/components/MainnetDemoBanner";
import { TestnetNoticeBanner } from "@/components/TestnetNoticeBanner";
import MeshMobileNav from "@/components/MeshMobileNav";
import DemoTourPill from "@/components/DemoTourPill";

interface RootAppShellProps {
  children: React.ReactNode;
  releaseVersion: string;
  protocolHorizon: string | number;
  initialIsMainnet?: boolean;
}

export default function RootAppShell({
  children,
  releaseVersion,
  protocolHorizon,
  initialIsMainnet,
}: RootAppShellProps) {
  const pathname = usePathname() || "";
  const isPosWorkspace = pathname === "/pos" || pathname.startsWith("/pos/");
  const isReceiptPage = pathname.startsWith("/receipt/");
  const isGuestStore = pathname === "/store" || pathname.startsWith("/store/");

  // Counter POS workspace uses a wide desktop/tablet layout outside max-w-lg
  if (isPosWorkspace) {
    return (
      <div className="w-full min-h-dvh flex flex-col bg-slate-950 text-slate-100">
        {children}
      </div>
    );
  }

  // Printable digital receipt uses a clean, chrome-free container
  if (isReceiptPage) {
    return (
      <div className="w-full min-h-dvh flex flex-col items-center bg-slate-950 text-slate-100 print:bg-white print:text-black">
        <main className="w-full max-w-md px-3 py-4 print:p-0 print:max-w-none">
          {children}
        </main>
      </div>
    );
  }

  // Guest LAN storefront stays mobile-first without internal DAO nav bars
  if (isGuestStore) {
    return (
      <div className="w-full max-w-lg min-h-dvh flex flex-col relative bg-slate-950 overflow-x-hidden sm:border-x sm:border-slate-800/80">
        <main className="flex-1 w-full min-w-0 px-3 sm:px-4 pt-3 pb-10">
          {children}
        </main>
      </div>
    );
  }

  // Default Bazaar Republic mobile-first DAO & Pioneer shell
  return (
    <div className="w-full max-w-lg min-h-dvh flex flex-col relative bg-slate-950 overflow-x-hidden sm:border-x sm:border-slate-800/80">
      <MainnetDemoBanner />
      <TestnetNoticeBanner initialIsMainnet={initialIsMainnet} />
      <main className="flex-1 w-full min-w-0 px-3 sm:px-4 pt-3 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
        {children}
        <footer className="mt-8 pt-3 border-t border-slate-800/80 flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
          <span className="min-w-0 truncate">BAZAAR REPUBLIC ALPHA</span>
          <span className="shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 text-cyan-300">
            v{releaseVersion} · P{protocolHorizon}
          </span>
        </footer>
      </main>
      <DemoTourPill />
      <MeshMobileNav initialIsMainnet={initialIsMainnet} />
    </div>
  );
}