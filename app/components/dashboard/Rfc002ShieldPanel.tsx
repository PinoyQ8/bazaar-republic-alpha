"use client";

import React, { useState } from "react";
import { Shield, Lock, ArrowRightLeft, UserX, CheckCircle2 } from "lucide-react";

type HardenStep =
  | "ESCALATE_2_OF_2"
  | "SWEEP_RECOVERY"
  | "REVOKE_MASTER_KEY";

interface Rfc002ShieldPanelProps {
  defaultAccount?: string;
  defaultGuardian?: string;
  defaultRecoveryVault?: string;
}

export default function Rfc002ShieldPanel({
  defaultAccount = "",
  defaultGuardian = "GBROPBB3VV4BJ4ZHTMWFACDYVEK2ARMGEVLYGSB4NQUL5SJSWVDEDGV7",
  defaultRecoveryVault = "GC2EMMRBZ4XTUPBJ5TRLSPMOKPKTR377DCYH2YYEZJAK46UMXRWR3CNO",
}: Rfc002ShieldPanelProps) {
  const [accountAddress, setAccountAddress] = useState(defaultAccount);
  const [guardianKey, setGuardianKey] = useState(defaultGuardian);
  const [recoveryVault, setRecoveryVault] = useState(defaultRecoveryVault);
  const [activeStep, setActiveStep] = useState<string>("READY");
  const [busy, setBusy] = useState<HardenStep | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);

  const triggerStep = async (step: HardenStep) => {
    setBusy(step);
    setStatusMessage(null);
    setTxHash(null);

    try {
      const res = await fetch("/api/rfc002/harden", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          step,
          accountAddress: accountAddress.trim(),
          guardianKey: guardianKey.trim(),
          recoveryVault: recoveryVault.trim(),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        throw new Error(data?.message || data?.error || `Step ${step} failed`);
      }

      setActiveStep(data.stage || step);
      if (data.txHash) setTxHash(String(data.txHash));
      setStatusMessage(
        data.message ||
          (step === "ESCALATE_2_OF_2"
            ? "SetOptions applied: masterWeight=1, signerWeight=1, thresholds=2 (single-sig bots blocked with op_bad_auth)."
            : step === "SWEEP_RECOVERY"
            ? "2-of-2 multisig recovery sweep dispatched to safe vault."
            : "Master key deprecated (masterWeight=0). Compromised seed neutralized.")
      );
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : "RFC-002 hardening request failed."
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="bg-neutral-900 border border-neutral-800 rounded-3xl p-4 shadow-2xl space-y-3 font-mono overflow-hidden">
      <div className="flex items-center justify-between border-b border-neutral-800 pb-2.5 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Shield className="w-4 h-4 text-cyan-400 shrink-0" />
          <h2 className="text-xs font-bold text-white tracking-wider uppercase truncate">
            RFC-002 Account Shield
          </h2>
        </div>
        <span className="text-[9px] font-bold px-2 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-800 shrink-0">
          {activeStep}
        </span>
      </div>

      <div className="space-y-2 text-[11px]">
        <div className="min-w-0">
          <label className="text-[10px] text-neutral-400 uppercase block mb-1">
            Target Account (G...)
          </label>
          <input
            type="text"
            value={accountAddress}
            onChange={(e) => setAccountAddress(e.target.value)}
            placeholder="GBSB2TRCW2W3O435DQFEQ37T7S2HB5O77UX3QQA54J2W5UK2CM3ENU6N"
            className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3 py-2 text-zinc-200 font-mono text-[10px] focus:outline-none focus:border-cyan-500"
          />
        </div>

        <div className="min-w-0">
          <label className="text-[10px] text-neutral-400 uppercase block mb-1">
            Guardian Signer (Weight 1)
          </label>
          <input
            type="text"
            value={guardianKey}
            onChange={(e) => setGuardianKey(e.target.value)}
            className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3 py-2 text-zinc-300 font-mono text-[10px] truncate focus:outline-none focus:border-cyan-500"
          />
        </div>

        <div className="min-w-0">
          <label className="text-[10px] text-neutral-400 uppercase block mb-1">
            Safe Recovery Vault (G...)
          </label>
          <input
            type="text"
            value={recoveryVault}
            onChange={(e) => setRecoveryVault(e.target.value)}
            className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3 py-2 text-zinc-300 font-mono text-[10px] truncate focus:outline-none focus:border-cyan-500"
          />
        </div>
      </div>

      <div className="space-y-2 pt-1">
        <button
          type="button"
          onClick={() => triggerStep("ESCALATE_2_OF_2")}
          disabled={busy !== null}
          className="w-full py-2.5 px-3 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-[10px] uppercase tracking-wider rounded-xl transition flex items-center justify-center gap-2"
        >
          <Lock size={13} className="shrink-0" />
          <span className="truncate">1. SetOptions 2-of-2 Thresholds</span>
        </button>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => triggerStep("SWEEP_RECOVERY")}
            disabled={busy !== null}
            className="py-2 px-2.5 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 border border-zinc-700 text-emerald-300 font-bold text-[10px] uppercase tracking-wider rounded-xl transition flex items-center justify-center gap-1.5 min-w-0"
          >
            <ArrowRightLeft size={12} className="shrink-0" />
            <span className="truncate">2. Sweep Vault</span>
          </button>

          <button
            type="button"
            onClick={() => triggerStep("REVOKE_MASTER_KEY")}
            disabled={busy !== null}
            className="py-2 px-2.5 bg-rose-950/50 hover:bg-rose-900/50 disabled:opacity-50 border border-rose-800/70 text-rose-300 font-bold text-[10px] uppercase tracking-wider rounded-xl transition flex items-center justify-center gap-1.5 min-w-0"
          >
            <UserX size={12} className="shrink-0" />
            <span className="truncate">3. Zero Master</span>
          </button>
        </div>
      </div>

      {txHash && (
        <div className="bg-neutral-950 border border-neutral-800 rounded-xl px-3 py-2 text-[10px] flex items-center gap-1.5 min-w-0">
          <CheckCircle2 size={12} className="text-emerald-400 shrink-0" />
          <span title={txHash} className="text-emerald-300 truncate">
            Tx: {txHash}
          </span>
        </div>
      )}

      {statusMessage && (
        <p className="text-[10px] text-cyan-200 bg-cyan-950/30 border border-cyan-800/50 rounded-xl px-3 py-2 wrap-break-word">
          {statusMessage}
        </p>
      )}
    </div>
  );
}