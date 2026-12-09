"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import PioneerAuthGate from "@/app/components/PioneerAuthGate";

const TRAINING_DATA = [
  {
    id: "SAFETY-01",
    title: "Peer-Verified Security",
    content:
      "Bazaar Republic uses peer verification and clear community rules rather than centralized custody. You stay in control of your own Pi wallet at all times.",
    task: "Do you confirm that you remain the sole custodian of your wallet?",
  },
  {
    id: "SAFETY-02",
    title: "Passphrase Integrity",
    content:
      "Your 24-word recovery passphrase is your master key. Never type it into any chat, email, unverified extension, or third-party form. Bazaar Republic staff will never ask for it.",
    task: "Confirm you store your passphrase strictly offline.",
  },
  {
    id: "SAFETY-03",
    title: "Security Circle & Impersonation Defense",
    content:
      "Always verify peers and merchants through official Bazaar Republic pages before sending Pi or approving escrow releases.",
    task: "Confirm you will reject unverified direct-message requests.",
  },
];

export default function SecurityTraining() {
  const { pioneer, syncSessionFromServer } = useAuth();
  const [currentModule, setCurrentModule] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  const nextModule = async () => {
    if (currentModule < TRAINING_DATA.length - 1) {
      setCurrentModule((prev) => prev + 1);
      return;
    }

    const uid = (pioneer?.uid || "").trim();
    if (!uid) {
      router.push("/academy");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/academy/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uid, moduleId: "SECURITY_DRILL_01" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        throw new Error(data?.message || "Could not record safety drill.");
      }
      await syncSessionFromServer(uid);
      router.push("/academy");
    } catch (err: any) {
      setError(err?.message || "Could not save safety drill right now.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <PioneerAuthGate>
      <div className="w-full min-w-0 pb-[calc(7.5rem+env(safe-area-inset-bottom))] space-y-4">
        <div className="flex justify-between items-center gap-2 border-b border-slate-800 pb-3">
          <Link
            href="/academy"
            className="min-h-[44px] px-3 rounded-xl border border-slate-800 bg-slate-900 inline-flex items-center text-xs font-mono text-slate-300 hover:text-cyan-300 hover:border-slate-700 transition-colors shrink-0 whitespace-nowrap"
          >
            &larr; Back to Academy
          </Link>
          <div className="text-right">
            <p className="text-[10px] font-mono text-slate-400 uppercase tracking-wider">
              Safety Drill {currentModule + 1}/{TRAINING_DATA.length}
            </p>
            <div className="flex gap-1 mt-1">
              {TRAINING_DATA.map((_, idx) => (
                <div
                  key={idx}
                  className={`h-1.5 w-7 rounded-full ${
                    idx <= currentModule ? "bg-emerald-500" : "bg-slate-800"
                  }`}
                />
              ))}
            </div>
          </div>
        </div>

        {error && (
          <div className="rounded-2xl border border-rose-800/70 bg-rose-950/40 p-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
          <div className="flex items-center gap-2 min-w-0">
            <span className="shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md bg-cyan-950/60 text-cyan-300 font-mono text-[10px] border border-cyan-800/70">
              {TRAINING_DATA[currentModule].id}
            </span>
            <h1 className="text-base font-semibold text-slate-50 truncate">
              {TRAINING_DATA[currentModule].title}
            </h1>
          </div>

          <p className="text-slate-300 text-xs sm:text-sm leading-relaxed">
            {TRAINING_DATA[currentModule].content}
          </p>

          <div className="border-t border-slate-800 pt-4 space-y-3">
            <h3 className="text-xs font-mono text-slate-400">
              Check: {TRAINING_DATA[currentModule].task}
            </h3>

            <button
              type="button"
              disabled={saving}
              onClick={() => void nextModule()}
              className="w-full min-h-[44px] px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs flex items-center justify-between transition-colors shrink-0 whitespace-nowrap cursor-pointer"
            >
              <span>
                {saving
                  ? "Saving to bzr-db..."
                  : currentModule < TRAINING_DATA.length - 1
                  ? "Confirm & Next"
                  : "Finish & Save Safety Check"}
              </span>
              <span>&rarr;</span>
            </button>
          </div>
        </section>
      </div>
    </PioneerAuthGate>
  );
}