// Location: app/academy/layout.tsx
import React from "react";

export default async function AcademyLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Security is delegated to client-side auth guards and sorting/RBAC checks.
  return (
    <div className="w-full min-w-0 flex flex-col gap-3">
      {/* Compact Academy Status Bar */}
      <div className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 flex items-center justify-between gap-2 font-mono">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[10px] text-slate-400 uppercase shrink-0">
            Sector: Alpha
          </span>
          <span className="text-[10px] text-slate-600 shrink-0">//</span>
          <span className="text-[10px] text-slate-200 uppercase font-semibold tracking-tight truncate">
            Mission: Protocol
          </span>
        </div>
        <span className="shrink-0 whitespace-nowrap text-[10px] px-2 py-0.5 rounded-md border border-cyan-800/70 bg-cyan-950/60 text-cyan-300 font-semibold">
          NODE_ACTIVE
        </span>
      </div>

      {/* Content Area */}
      <div className="w-full min-w-0">{children}</div>
    </div>
  );
}
