"use client";

import React from "react";
import { Lock } from "lucide-react";
import PioneerBadge from "./PioneerBadge";

interface AcademyGatewayProps {
  children: React.ReactNode;
  isVerified: boolean;
  pioneerUid?: string;
}

export default function AcademyGateway({ children, isVerified, pioneerUid }: AcademyGatewayProps) {
  
  // 🛡️ NO BADGE = TOTAL LOCKDOWN
  if (!isVerified || !pioneerUid) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center animate-in fade-in duration-700">
        <div className="h-16 w-16 mb-6 rounded-2xl bg-red-500/10 border border-red-500/30 flex items-center justify-center shadow-[0_0_30px_rgba(239,68,68,0.15)]">
          <Lock className="w-8 h-8 text-red-500 shrink-0" strokeWidth={1.75} />
        </div>
        
        <h2 className="text-xs sm:text-sm font-bold text-red-500 uppercase tracking-[0.3em] mb-2">
          Sector Locked
        </h2>
        <div className="h-px w-16 bg-red-500/50 mx-auto mb-4" />
        <p className="text-xs sm:text-sm text-slate-400 uppercase tracking-wider leading-relaxed max-w-sm">
          Access denied. A valid Soulbound Pioneer Badge is required to enter the Academy.
        </p>
        
        <button
          type="button"
          className="mt-8 min-h-11 px-6 py-3 bg-black border border-slate-800 text-slate-300 text-xs font-bold uppercase tracking-widest rounded-xl shrink-0 whitespace-nowrap hover:border-blue-500 hover:text-blue-400 transition-all cursor-pointer"
        >
          Route to Registry
        </button>
      </div>
    );
  }

  // 🛡️ BADGE DETECTED = ACCESS GRANTED
  return (
    <div className="animate-in slide-in-from-bottom-4 duration-700">
      {/* 🛡️ Active Key Display */}
      <div className="mb-8 p-4 bg-slate-900/40 border border-blue-900/30 rounded-2xl backdrop-blur-md flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 shrink-0">
          <div className="h-2 w-2 rounded-full bg-green-500 animate-pulse shrink-0" />
          <span className="text-xs font-bold text-slate-400 uppercase tracking-widest whitespace-nowrap">Gateway Open</span>
        </div>
        <span className="text-xs font-mono text-blue-400 min-w-0 break-all">{pioneerUid}</span>
      </div>

      {/* 🚀 Render Academy Content */}
      {children}
    </div>
  );
}