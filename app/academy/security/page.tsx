"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
// 🛡️ INGEST THE GENESIS BRIDGE COMPONENTS
import { usePiAuth, PiAuthBridge } from "@/app/components/mesh/PiAuthBridge";

/**
 * 🛡️ MASTER GATEWAY WRAPPER
 * This ensures the background build workers compile the page safely within context boundaries.
 */
export default function SecurityTraining() {
  return (
    <PiAuthBridge>
      <SecurityTrainingContent />
    </PiAuthBridge>
  );
}

/**
 * 🛡️ ACTIVE TERMINAL LOGIC
 * Safely executes hooks now that context guarantees a steady upstream provider signal.
 */
function SecurityTrainingContent() {
  const [mounted, setMounted] = useState(false);
  const [activePioneer, setActivePioneer] = useState<string | null>(null);
  const [currentModule, setCurrentModule] = useState(0);
  const router = useRouter();
  
  // Safe Context Hook Injection
  const { pioneer, isAuthenticated } = usePiAuth();

  // 🛡️ SECURITY SYNC
  useEffect(() => {
    setMounted(true);
    if (!isAuthenticated || !pioneer) {
      router.push("/");
    } else {
      setActivePioneer(pioneer.username);
    }
  }, [isAuthenticated, pioneer, router]);

  if (!mounted || !activePioneer) return null;

  const trainingData = [
    {
      id: "MESH-01",
      title: "The MESH Architecture",
      content: "The MESH Protocol is a decentralized security layer where every Pioneer acts as an Adjudicator. Unlike legacy systems, the MESH relies on peer-to-peer verification and localized 'Logic Gates' to prevent centralized failure.",
      task: "Verify: Do you accept the responsibility of the MESH Adjudicator?"
    },
    {
      id: "VAULT-02",
      title: "Seed Phrase Integrity",
      content: "Your Seed Phrase is the master key to your Republic identity. It is NEVER to be typed into any prompt ending in .txt, .exe, or unverified browser extensions. Bazaar Republic staff will NEVER request your passphrase.",
      task: "Analyze: Where should your Seed Phrase be stored?"
    },
    {
      id: "SOCIAL-03",
      title: "Security Circle Defense",
      content: "The first 10 citizens are the 'Moral Anchor.' Malicious actors will attempt to impersonate pioneers to breach the Security Circle. If an identity cannot be verified through a MESH-SCAN, it is a statistical mirage.",
      task: "Protocol: How do you treat an unverified node requesting access?"
    }
  ];

  const nextModule = () => {
    if (currentModule < trainingData.length - 1) {
      setCurrentModule(prev => prev + 1);
    } else {
      localStorage.setItem(`MESH_SECURITY_${activePioneer}`, "CERTIFIED");
      router.push("/academy");
    }
  };

  return (
    <div className="w-full min-w-0 pb-[calc(7.5rem+env(safe-area-inset-bottom))] space-y-6">
      
      {/* NAVIGATION & PROGRESS */}
      <div className="flex justify-between items-center gap-2">
        <Link
          href="/academy"
          className="min-h-[44px] px-3 rounded-xl border border-slate-800 bg-slate-900 inline-flex items-center text-xs font-mono text-slate-300 hover:text-cyan-300 hover:border-slate-700 transition-colors shrink-0 whitespace-nowrap"
        >
          &larr; Back to Academy
        </Link>
        <div className="text-right">
          <p className="text-[10px] font-mono text-slate-400 uppercase tracking-wider">Progress</p>
          <div className="flex gap-1 mt-1">
            {trainingData.map((_, idx) => (
              <div key={idx} className={`h-1.5 w-7 rounded-full ${idx <= currentModule ? 'bg-emerald-500' : 'bg-slate-800'}`} />
            ))}
          </div>
        </div>
      </div>

      {/* THE TRAINING TERMINAL */}
      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
        <div className="flex items-center gap-2 min-w-0">
          <span className="shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md bg-cyan-950/60 text-cyan-300 font-mono text-[10px] border border-cyan-800/70">
            {trainingData[currentModule].id}
          </span>
          <h1 className="text-base font-semibold text-slate-50 truncate">
            {trainingData[currentModule].title}
          </h1>
        </div>

        <p className="text-slate-300 text-xs sm:text-sm leading-relaxed">
          {trainingData[currentModule].content}
        </p>

        <div className="border-t border-slate-800 pt-4 space-y-3">
          <h3 className="text-xs font-mono text-slate-400">
            Check: {trainingData[currentModule].task}
          </h3>

          <button
            type="button"
            onClick={nextModule}
            className="w-full min-h-[44px] px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-between transition-colors shrink-0 whitespace-nowrap cursor-pointer"
          >
            <span>{currentModule < trainingData.length - 1 ? "Confirm & Next" : "Finish Safety Check"}</span>
            <span>&rarr;</span>
          </button>
        </div>
      </section>
    </div>
  );
}