"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { ArrowLeft, RefreshCw, ShieldCheck, Fingerprint, AlertTriangle } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { getLaymanTierMeta } from "@/lib/governance/academyCurriculum";

interface VaultSummary {
  uid: string;
  username: string;
  walletAddress: string | null;
  tier: string;
  tierLevel: number;
  assignedChamber: string;
  status: string;
  isFrozen: boolean;
  trustScore: number;
  uptimeShield: number;
  protocol: string;
  lastSyncAt: string;
  passkeyCount: number;
  shieldStatus: string;
  shieldMasterWeight: number;
  hasRecoveryVault: boolean;
}

const PLACEHOLDER_TOKENS = new Set([
  "null",
  "undefined",
  "cached_session_token",
  "neo_sync_token",
  "local_dev_token",
]);

function sanitizeBearerToken(raw?: string | null): string {
  const cleaned = typeof raw === "string" ? raw.trim() : "";
  if (!cleaned || PLACEHOLDER_TOKENS.has(cleaned.toLowerCase())) return "";
  return cleaned;
}

export default function VaultSector() {
  const { pioneer, accessToken } = useAuth();
  const [vault, setVault] = useState<VaultSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const identifier = (pioneer?.uid || pioneer?.username || "").trim();

  const loadVault = useCallback(async () => {
    if (!identifier) {
      setVault(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const token =
        sanitizeBearerToken(accessToken) ||
        sanitizeBearerToken(pioneer?.accessToken) ||
        sanitizeBearerToken(
          typeof window !== "undefined"
            ? window.localStorage.getItem("pi_access_token")
            : null
        );
      const headers: Record<string, string> = {};
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }

      const res = await fetch(
        `/api/academy/vault?uid=${encodeURIComponent(identifier)}`,
        { cache: "no-store", headers }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success || !data?.vault) {
        throw new Error(data?.error || "Could not load your vault snapshot.");
      }
      setVault(data.vault as VaultSummary);
    } catch (err: any) {
      setError(err?.message || "Failed to load vault state from bzr-db.");
    } finally {
      setLoading(false);
    }
  }, [accessToken, identifier, pioneer?.accessToken]);

  useEffect(() => {
    void loadVault();
  }, [loadVault]);

  const tierMeta = getLaymanTierMeta(vault?.tier || pioneer?.tier || "CITIZEN");

  return (
    <div className="flex flex-col w-full min-w-0 pb-[calc(7.5rem+env(safe-area-inset-bottom))] bg-slate-950 text-slate-100 space-y-4">
      <header className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/academy"
            aria-label="Back to Academy"
            className="min-h-11 min-w-[44px] shrink-0 flex items-center justify-center rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-cyan-300 hover:border-slate-700 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-semibold text-slate-50 truncate">
              Account Vault &amp; Shield
            </h1>
            <p className="text-[11px] font-mono text-emerald-400 truncate">
              Live bzr-db Security Snapshot
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadVault()}
          disabled={loading}
          aria-label="Refresh vault status"
          className="min-h-11 min-w-[44px] px-3 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-200 inline-flex items-center justify-center gap-1.5 text-xs font-mono cursor-pointer disabled:opacity-50 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin motion-reduce:animate-none" : ""}`} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </header>

      {error && (
        <div className="rounded-2xl border border-rose-800/70 bg-rose-950/40 p-3 text-xs text-rose-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}

      {!identifier ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-xs text-slate-300 space-y-3">
          <p>Sign in with Pi Browser to inspect your live account vault, passkeys, and wallet shield status.</p>
          <Link
            href="/scan"
            className="w-full min-h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center"
          >
            Sign In with Pi
          </Link>
        </div>
      ) : loading && !vault ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center text-xs font-mono text-slate-400">
          Loading live vault snapshot...
        </div>
      ) : vault ? (
        <div className="space-y-3">
          <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono text-slate-400 uppercase tracking-wider">
                Account Identity
              </span>
              <span className={`rounded-md border px-2 py-0.5 text-[10px] font-mono font-semibold ${tierMeta.badgeClass}`}>
                {tierMeta.badgeLabel}
              </span>
            </div>
            <p className="text-base font-semibold text-slate-50 truncate">
              @{vault.username}
            </p>
            <div className="text-[11px] font-mono text-slate-400 break-all">
              Wallet: {vault.walletAddress || "Not linked yet"}
            </div>
          </section>

          <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
            <h2 className="text-xs font-mono font-semibold text-cyan-300 uppercase tracking-wider flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Wallet Hardening Status</span>
            </h2>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                <span className="text-[10px] font-mono text-slate-400 block">PASSKEYS</span>
                <span className="mt-1 font-mono font-semibold text-emerald-300 flex items-center gap-1">
                  <Fingerprint className="w-3.5 h-3.5" />
                  {vault.passkeyCount} Bound
                </span>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                <span className="text-[10px] font-mono text-slate-400 block">ANTI-SWEEPER SHIELD</span>
                <span className="mt-1 block font-mono font-semibold text-amber-300">
                  {vault.shieldStatus}
                </span>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                <span className="text-[10px] font-mono text-slate-400 block">TRUST / UPTIME</span>
                <span className="mt-1 block font-mono font-semibold text-slate-100 tabular-nums">
                  {Math.round(vault.trustScore)} TS · {Math.round(vault.uptimeShield)}%
                </span>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                <span className="text-[10px] font-mono text-slate-400 block">PROTOCOL</span>
                <span className="mt-1 block font-mono font-semibold text-cyan-300">
                  P{vault.protocol} · {vault.status}
                </span>
              </div>
            </div>
            <p className="text-[11px] font-mono text-slate-400">
              Last Sync: {new Date(vault.lastSyncAt).toLocaleString()}
            </p>
          </section>
        </div>
      ) : null}
    </div>
  );
}