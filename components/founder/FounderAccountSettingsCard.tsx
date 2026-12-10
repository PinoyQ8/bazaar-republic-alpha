"use client";

import React, { useEffect, useState } from "react";
import { Crown, RotateCcw, Save, ShieldCheck } from "lucide-react";
import { useAuth, NodeTier } from "@/context/AuthContext";

const TIER_CHOICES: Array<{ value: NodeTier; label: string; desc: string }> = [
  {
    value: "CITIZEN",
    label: "Tier 1 • CITIZEN",
    desc: "Baseline consumer & mutual-aid access",
  },
  {
    value: "NOVICE",
    label: "Tier 2 • NOVICE",
    desc: "Module 01 cleared • Merchant/escrow entry",
  },
  {
    value: "ACADEMY_CORE",
    label: "Tier 3 • ACADEMY_CORE",
    desc: "Modules 01–02 • Staking & liquidity vault actions",
  },
  {
    value: "MESH_GUARDIAN",
    label: "Tier 4 • MESH_GUARDIAN",
    desc: "SoloHost validator, RPC relays & node pulse controls",
  },
  {
    value: "GENESIS",
    label: "Tier 5 / Chamber 2 • GENESIS",
    desc: "Genesis 100 Elder • 5-Elder VRF dispute adjudication & core votes",
  },
  {
    value: "BAZAAR_FOUNDER",
    label: "Tier 5 / Chamber 1 • BAZAAR_FOUNDER",
    desc: "Founder oversight, Hold & Modify & emergency freeze (segregated from VRF jury)",
  },
];

const ROLE_CHOICES: Array<{ value: string; label: string }> = [
  { value: "BAZAAR_FOUNDER", label: "BAZAAR_FOUNDER (Chamber 1: Founder)" },
  { value: "GENESIS_ELDER", label: "GENESIS_ELDER (Chamber 2: Genesis 100)" },
  { value: "MERCHANT", label: "MERCHANT (Chamber 3: Merchant)" },
  {
    value: "MESH_VALIDATOR",
    label: "MESH_VALIDATOR (Chamber 4: Service Provider)",
  },
  { value: "PIONEER", label: "PIONEER (Chamber 5: Citizen)" },
  { value: "NONE", label: "NONE (Unassigned Role Lock Test)" },
];

async function requestFreshPiAccessToken(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  const pi = (window as unknown as {
    Pi?: {
      authenticate?: (
        scopes: string[],
        onIncompletePaymentFound: (payment: unknown) => void
      ) => Promise<{ accessToken?: string }>;
    };
  }).Pi;

  if (!pi || typeof pi.authenticate !== "function") {
    return null;
  }

  const authResult = await pi.authenticate(
    ["username", "payments"],
    (incompletePayment: unknown) => {
      console.warn("[PI-AUTH] Incomplete payment encountered during role auth:", incompletePayment);
    }
  );

  const freshToken =
    typeof authResult?.accessToken === "string" ? authResult.accessToken.trim() : "";
  if (!freshToken) return null;

  window.localStorage.setItem("pi_access_token", freshToken);
  return freshToken;
}

export default function FounderAccountSettingsCard() {
  const { pioneer, switchFounderRole, syncSessionFromServer } = useAuth();

  const [selectedTier, setSelectedTier] = useState<NodeTier>(
    pioneer?.tier || "BAZAAR_FOUNDER"
  );
  const [selectedRole, setSelectedRole] = useState<string>(
    pioneer?.role || "BAZAAR_FOUNDER"
  );
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (pioneer?.tier) setSelectedTier(pioneer.tier);
    if (pioneer?.role) setSelectedRole(pioneer.role);
  }, [pioneer?.tier, pioneer?.role]);

  const applyAccountRole = async (tierToApply: NodeTier, roleToApply: string) => {
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);

    const payload = {
      targetTier: tierToApply,
      requestedRole: roleToApply,
    };

    try {
      let updatedState;
      try {
        updatedState = await switchFounderRole(payload);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err || "");
        if (!message.includes("MISSING_PI_ACCESS_TOKEN")) {
          throw err;
        }

        const freshToken = await requestFreshPiAccessToken();
        if (!freshToken) {
          throw new Error("MISSING_PI_ACCESS_TOKEN");
        }

        updatedState = await switchFounderRole({
          ...payload,
          piAccessToken: freshToken,
        });
      }

      if (updatedState?.uid) {
        await syncSessionFromServer?.(updatedState.uid);
      }

      setSelectedTier(updatedState.tier);
      setSelectedRole(updatedState.role || roleToApply);
      setStatusMsg(
        `Synced ${updatedState.username || "Pioneer"} -> ${updatedState.tier} / ${
          updatedState.role || roleToApply
        }`
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err || "Role update failed");
      setErrorMsg(message);
    } finally {
      setSaving(false);
    }
  };

  const activeChoice = TIER_CHOICES.find((t) => t.value === selectedTier);

  return (
    <section
      id="founder-account-tier"
      aria-label="Founder Account Tier & Role"
      className="w-full min-w-0 rounded-2xl border border-amber-800/60 bg-slate-950 p-3.5 font-mono text-slate-100 space-y-3"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
        <div className="flex items-center gap-2 min-w-0">
          <Crown className="h-4 w-4 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <h4 className="text-xs font-bold uppercase tracking-wider text-amber-300 truncate">
              Founder Account Tier &amp; Role
            </h4>
            <p className="text-[10px] text-slate-400 truncate">
              LIVE DB + SESSION • {pioneer?.username || "PinoyQ8"}
            </p>
          </div>
        </div>
        <span className="rounded border border-amber-700/70 bg-amber-950/60 px-2 py-0.5 text-[10px] font-bold text-amber-300 shrink-0">
          {pioneer?.tier || "BAZAAR_FOUNDER"}
        </span>
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="founder-tier-select"
          className="block text-[10px] font-bold uppercase tracking-wider text-slate-400"
        >
          Account Tier Level
        </label>
        <select
          id="founder-tier-select"
          value={selectedTier}
          onChange={(e) => {
            const nextTier = e.target.value as NodeTier;
            setSelectedTier(nextTier);
            if (nextTier === "GENESIS") setSelectedRole("GENESIS_ELDER");
            else if (nextTier === "BAZAAR_FOUNDER") setSelectedRole("BAZAAR_FOUNDER");
          }}
          disabled={saving}
          className="w-full min-h-[44px] rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
        >
          {TIER_CHOICES.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </select>
        {activeChoice && (
          <p className="text-[10px] text-slate-400 flex items-center gap-1 pt-0.5">
            <ShieldCheck className="h-3 w-3 text-emerald-400 shrink-0" />
            <span>{activeChoice.desc}</span>
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="founder-role-select"
          className="block text-[10px] font-bold uppercase tracking-wider text-slate-400"
        >
          Chamber &amp; Access Role
        </label>
        <select
          id="founder-role-select"
          value={selectedRole}
          onChange={(e) => setSelectedRole(e.target.value)}
          disabled={saving}
          className="w-full min-h-[44px] rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
        >
          {ROLE_CHOICES.map((role) => (
            <option key={role.value} value={role.value}>
              {role.label}
            </option>
          ))}
        </select>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-800/70 bg-rose-950/40 px-3 py-2 text-[11px] text-rose-200 break-words">
          {errorMsg}
        </div>
      )}

      {statusMsg && (
        <div className="rounded-xl border border-emerald-800/70 bg-emerald-950/40 px-3 py-2 text-[11px] text-emerald-200 break-words">
          {statusMsg}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 pt-1">
        <button
          type="button"
          disabled={saving}
          onClick={() => applyAccountRole(selectedTier, selectedRole)}
          className="min-h-[44px] rounded-xl bg-amber-500 py-2 px-3 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <Save size={13} />
          <span>{saving ? "Syncing..." : "Apply Role"}</span>
        </button>

        <button
          type="button"
          disabled={saving}
          onClick={() => applyAccountRole("BAZAAR_FOUNDER", "BAZAAR_FOUNDER")}
          className="min-h-[44px] rounded-xl border border-slate-700 bg-slate-900 py-2 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <RotateCcw size={13} />
          <span>Restore Founder</span>
        </button>
      </div>
    </section>
  );
}