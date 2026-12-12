"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, ChevronLeft, CircleUser } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
// 🛡️ CRITICAL: Import the Ledger Action
import { registerServiceProvider } from "@/app/actions/enetworkActions";

export default function ProviderRegistrationSector() {
  const router = useRouter();
  const { pioneer } = useAuth(); // Assuming pioneer contains { uid, username, tier }
  const [isSyncing, setIsSyncing] = useState(false);
  const [formData, setFormData] = useState({
    serviceTitle: "",
    description: "",
    rateAmount: "",
    rateType: "hr"
  });

  const handleRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.serviceTitle || !formData.rateAmount || isSyncing) return;

    setIsSyncing(true);
    console.log(`[MESH-BRIDGE] 🟢 Committing Provider Logic for ${pioneer?.username}...`);

    try {
      const fd = new FormData();
      // 🛡️ MESH-ALIGNMENT: Pass both ID and Username to satisfy the Mongoose Schema
      fd.append("pioneerId", pioneer?.uid || `TEMP-UID-${Date.now()}`); 
      fd.append("username", pioneer?.username || "UNKNOWN_NODE");
      fd.append("title", formData.serviceTitle);
      
      // Optional: If you update your Mongoose schema to include description later
      fd.append("description", formData.description); 
      
      // 🛡️ Combine amount and type into the single string our schema expects (e.g., "10.0 Pi / hr")
      const formattedRate = `${formData.rateAmount} Pi / ${formData.rateType}`;
      fd.append("rate", formattedRate);

      // 🛡️ PATCH: Direct object mapping instead of .get()
const result = await registerServiceProvider({
  uid: `node_${Date.now()}`,
  username: formData.serviceTitle || "GHOST_NODE",
  walletAddress: "PENDING_WALLET" 
});

      if (result.success) {
        router.push("/e-network/dashboard");
      } else {
        throw new Error(result.message || "Registration Failed");
      }
    } catch (error) {
      console.error("[MESH-BRIDGE] 🚨 FATAL: Registration fracture.", error);
      alert("Registration failed. Check database connectivity.");
      setIsSyncing(false); // Reset so they can try again
    }
  };

  return (
    <div className="flex flex-col min-h-screen bg-slate-950 animate-in slide-in-from-right duration-500">
      
      {/* 🛡️ VIEWPORT LOCK: max-w-sm aligns with S23 Ultra */}
      <div className="flex flex-col flex-1 w-full max-w-sm mx-auto h-screen relative">
        
        {/* 🧭 Sticky Header */}
        <div className="absolute top-0 left-0 right-0 z-10 px-4 py-3.5 border-b border-slate-800 bg-slate-950/90 backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            <Link 
              href="/e-network/dashboard" 
              aria-label="Back to E-Network Dashboard"
              className="min-h-11 min-w-11 shrink-0 flex items-center justify-center rounded-xl bg-slate-900 border border-slate-700 text-slate-400 hover:text-emerald-400 hover:border-emerald-500/50 transition-all"
            >
              <ChevronLeft className="w-4 h-4 shrink-0" strokeWidth={2} />
            </Link>
            <div className="min-w-0">
              <h1 className="font-mono text-lg font-bold text-slate-100 uppercase tracking-tighter leading-none truncate">
                Node Registration
              </h1>
              <div className="flex items-center gap-1.5 mt-1 min-w-0">
                <span className="w-1.5 h-1.5 shrink-0 rounded-full bg-emerald-500 animate-pulse"></span>
                <p className="text-xs font-mono text-emerald-500 tracking-wider uppercase truncate">
                  Service Provider Setup
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* 📝 Registration Form (Scrollable Workspace) */}
        <div className="flex-1 overflow-y-auto px-4 pt-24 pb-28 custom-scrollbar">
          
          {/* Node Identity Lock */}
          <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-4 mb-6 shadow-inner min-w-0">
            <h2 className="text-xs font-mono text-slate-500 uppercase tracking-widest mb-1">Operating Node</h2>
            <p className="text-sm font-mono font-bold text-emerald-400 flex items-center gap-2 min-w-0">
              <CircleUser className="w-4 h-4 shrink-0" strokeWidth={2} />
              <span className="truncate">{pioneer?.username || "UNKNOWN_IDENTITY"}</span>
            </p>
          </div>

          <form id="provider-form" onSubmit={handleRegistration} className="space-y-5">
            
            {/* Service Designation */}
            <div className="space-y-1.5">
              <label className="block text-xs font-mono text-slate-400 uppercase tracking-widest pl-1">
                Service Designation
              </label>
              <input
                type="text"
                required
                maxLength={30}
                placeholder="e.g., Smart Contract Logic"
                value={formData.serviceTitle}
                onChange={(e) => setFormData({...formData, serviceTitle: e.target.value})}
                disabled={isSyncing}
                className="w-full min-h-11 bg-slate-900 border border-slate-700 rounded-lg px-4 py-3 text-xs font-mono text-slate-100 placeholder-slate-600 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-all disabled:opacity-50"
              />
            </div>

            {/* Utility Description */}
            <div className="space-y-1.5">
              <label className="block text-xs font-mono text-slate-400 uppercase tracking-widest pl-1">
                Utility Description <span className="text-slate-600">(Optional)</span>
              </label>
              <textarea
                rows={3}
                maxLength={120}
                placeholder="Define your MESH utility output..."
                value={formData.description}
                onChange={(e) => setFormData({...formData, description: e.target.value})}
                disabled={isSyncing}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-4 py-3 text-xs font-mono text-slate-100 placeholder-slate-600 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-all resize-none disabled:opacity-50 custom-scrollbar"
              />
            </div>

            {/* Exchange Rate */}
            <div className="space-y-1.5">
              <label className="block text-xs font-mono text-slate-400 uppercase tracking-widest pl-1">
                Base Exchange Rate
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1 min-w-0">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-emerald-500 font-bold">π</span>
                  <input
                    type="number"
                    required
                    min="0.1"
                    step="0.1"
                    placeholder="0.00"
                    value={formData.rateAmount}
                    onChange={(e) => setFormData({...formData, rateAmount: e.target.value})}
                    disabled={isSyncing}
                    className="w-full min-w-0 min-h-11 bg-slate-900 border border-slate-700 rounded-lg pl-8 pr-4 py-3 text-xs font-mono tabular-nums text-slate-100 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-all disabled:opacity-50"
                  />
                </div>
                <select
                  value={formData.rateType}
                  onChange={(e) => setFormData({...formData, rateType: e.target.value})}
                  disabled={isSyncing}
                  className="w-24 shrink-0 min-h-11 bg-slate-900 border border-slate-700 rounded-lg px-2 py-3 text-xs font-mono text-slate-300 focus:outline-none focus:border-emerald-500 transition-all appearance-none text-center cursor-pointer disabled:opacity-50"
                >
                  <option value="hr">/ hr</option>
                  <option value="task">/ task</option>
                </select>
              </div>
            </div>

            {/* Warning Matrix */}
            <div className="p-3 bg-emerald-950/20 border border-emerald-900/50 rounded-lg mt-6">
              <p className="text-xs font-mono text-emerald-500 leading-relaxed uppercase">
                Adjudicator Notice: False utility claims or failure to execute smart contracts will fracture your node rating and trigger DAO moderation.
              </p>
            </div>

          </form>
        </div>

        {/* 🚀 Sticky Execution Bridge */}
        <div className="absolute bottom-0 left-0 right-0 p-4 bg-slate-950/90 border-t border-slate-800 backdrop-blur-md">
          <button
            type="submit"
            form="provider-form"
            disabled={!formData.serviceTitle || !formData.rateAmount || isSyncing}
            className="w-full min-h-11 py-3.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white font-mono text-xs sm:text-sm font-bold rounded-xl transition-all uppercase tracking-widest shadow-[0_0_15px_rgba(16,185,129,0.3)] flex items-center justify-center gap-2.5 shrink-0 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer group"
          >
            {isSyncing ? (
              <>
                <span className="w-4 h-4 shrink-0 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                <span>Writing to Ledger...</span>
              </>
            ) : (
              <>
                <span>Commit Utility Logic</span>
                <ArrowRight className="w-4 h-4 shrink-0 group-hover:translate-x-1 transition-transform" strokeWidth={2} />
              </>
            )}
          </button>
        </div>

      </div>
    </div>
  );
}