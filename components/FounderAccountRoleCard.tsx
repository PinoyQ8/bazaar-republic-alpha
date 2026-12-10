// Location: components/FounderAccountRoleCard.tsx
"use client";

import React, { useEffect, useState } from "react";
import { Crown, Lock, RefreshCw, ShieldCheck } from "lucide-react";
import { useAuth, type NodeTier } from "@/context/AuthContext";

export default function FounderAccountRoleCard() {
  const {
    pioneer,
    isHydrated,
    syncSessionFromServer,
    switchFounderRole,
  } = useAuth();

  const [selectedTier, setSelectedTier] = useState<NodeTier>("BAZAAR_FOUNDER");
  const [selectedRole, setSelectedRole] = useState<string>("FOUNDER");
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isHydrated || !pioneer?.uid) return;
    syncSessionFromServer(pioneer.uid).then((synced) => {
      if (synced) {
        setSelectedTier(synced.tier);
        setSelectedRole(synced.role);
      }
    });
  }, [isHydrated, pioneer?.uid, syncSessionFromServer]);

  const handleApplyRole = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const updated = await switchFounderRole({
        targetTier: selectedTier,
        requestedRole: selectedRole,
        allowDevOverride: process.env.NODE_ENV !== "production",
      });
      setSelectedTier(updated.tier);
      setSelectedRole(updated.role);
      setStatusMsg(`Active state synced: ${updated.tier} (${updated.role})`);
    } catch (err: any) {
      setErrorMsg(err?.message || "ROLE_UPDATE_FAILED");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestoreFounder = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const restored = await switchFounderRole({
        targetTier: "BAZAAR_FOUNDER",
        requestedRole: "FOUNDER",
        allowDevOverride: process.env.NODE_ENV !== "production",
      });
      setSelectedTier(restored.tier);
      setSelectedRole(restored.role);
      setStatusMsg("Founder clearance restored across bzr-db & session.");
    } catch (err: any) {
      setErrorMsg(err?.message || "RESTORE_FOUNDER_FAILED");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-2xl border border-amber-800/60 bg-slate-950 p-3.5 font-mono text-xs text-slate-100 space-y-3">
      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
        <div className="flex items-center gap-1.5 font-bold text-amber-300">
          <Crown className="h-4 w-4 text-amber-400" />
          <span>Founder Account Tier &amp; Role</span>
        </div>
        <span className="rounded border border-emerald-800/60 bg-emerald-950/40 px-2 py-0.5 text-[10px] text-emerald-300">
          LIVE DB + SESSION
        </span>
      </div>

      <p className="text-[11px] text-slate-400 leading-relaxed">
        Switch your active PioneerNode tier and chamber role in bzr-db to test UI gates and backend enforcement end-to-end. Select GENESIS (Chamber 2) on Testnet to test 5-Elder VRF jury voting, then Restore Founder.
      </p>

      <div className="space-y-2.5">
        <label className="block space-y-1 text-[11px] text-slate-400">
          <span>Account Tier Level</span>
          <select
            value={selectedTier}
            onChange={(e) => {
              const nextTier = e.target.value as NodeTier;
              setSelectedTier(nextTier);
              if (nextTier === "GENESIS") setSelectedRole("GENESIS");
              else if (nextTier === "BAZAAR_FOUNDER") setSelectedRole("FOUNDER");
            }}
            className="w-full min-h-[44px] rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
          >
            <option value="CITIZEN">Tier 1 • CITIZEN</option>
            <option value="NOVICE">Tier 2 • NOVICE</option>
            <option value="ACADEMY_CORE">Tier 3 • ACADEMY_CORE</option>
            <option value="MESH_GUARDIAN">Tier 4 • MESH_GUARDIAN</option>
            <option value="GENESIS">Tier 5 / Chamber 2 • GENESIS (Genesis 100 Elder)</option>
            <option value="BAZAAR_FOUNDER">Tier 5 / Chamber 1 • BAZAAR_FOUNDER</option>
          </select>
        </label>

        <label className="block space-y-1 text-[11px] text-slate-400">
          <span>Chamber &amp; Access Role</span>
          <select
            value={selectedRole}
            onChange={(e) => setSelectedRole(e.target.value)}
            className="w-full min-h-[44px] rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
          >
            <option value="NONE">NONE (Unassigned Role Lock Test)</option>
            <option value="CITIZEN">CITIZEN (Chamber 5: Citizen)</option>
            <option value="MERCHANT">MERCHANT (Chamber 3: Merchant)</option>
            <option value="SERVICE_PROVIDER">SERVICE_PROVIDER (Chamber 4: Service)</option>
            <option value="GENESIS">GENESIS (Chamber 2: Genesis 100 Elder)</option>
            <option value="FOUNDER">BAZAAR_FOUNDER (Chamber 1: Founder)</option>
          </select>
        </label>
      </div>

      {errorMsg && (
        <div className="flex items-center gap-1.5 rounded-xl border border-rose-800/70 bg-rose-950/40 px-3 py-2 text-[11px] text-rose-200">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {statusMsg && (
        <p className="text-[11px] text-emerald-300">{statusMsg}</p>
      )}

      <div className="grid grid-cols-2 gap-2 pt-1">
        <button
          type="button"
          disabled={submitting}
          onClick={handleApplyRole}
          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-cyan-700/70 bg-cyan-950/60 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-900/60 disabled:opacity-50 cursor-pointer transition-colors"
        >
          {submitting ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
          ) : (
            <ShieldCheck className="h-3.5 w-3.5" />
          )}
          <span>Apply Role</span>
        </button>

        <button
          type="button"
          disabled={submitting}
          onClick={handleRestoreFounder}
          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-700/70 bg-amber-950/60 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-900/60 disabled:opacity-50 cursor-pointer transition-colors"
        >
          <Crown className="h-3.5 w-3.5" />
          <span>Restore Founder</span>
        </button>
      </div>
    </div>
  );
}