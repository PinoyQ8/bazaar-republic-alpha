// Location: components/auth/FrozenRecoveryCallout.tsx
"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight, ShieldAlert } from "lucide-react";

/**
 * Returns true when an auth error code or message indicates a frozen / stasis account rejection.
 */
export function isFrozenSignInError(value: unknown): boolean {
  if (!value) return false;
  const text =
    typeof value === "string"
      ? value
      : value instanceof Error
      ? value.message
      : String(value);
  const upper = text.toUpperCase();
  return (
    upper.includes("NODE_SANCTIONED_FROZEN") ||
    upper.includes("NODE_FROZEN") ||
    upper.includes("ACCOUNT_FROZEN") ||
    upper.includes("VAULT_STASIS")
  );
}

export interface FrozenRecoveryCalloutProps {
  /** Optional raw error code/detail for diagnostic clarity */
  errorCode?: string | null;
  /** Optional callback (e.g., close a modal) before navigating to /recovery */
  onNavigate?: () => void;
}

export function FrozenRecoveryCallout({
  errorCode,
  onNavigate,
}: FrozenRecoveryCalloutProps) {
  return (
    <div
      role="alert"
      className="w-full rounded-xl border border-rose-800/70 bg-rose-950/35 p-3.5 text-left space-y-2.5"
    >
      <div className="flex items-start gap-2 text-xs text-rose-200">
        <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
        <div className="min-w-0 space-y-1">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-rose-300">
            Account Safety Lock Active (Vault Stasis)
          </p>
          <p className="text-xs text-slate-200 leading-relaxed">
            Sign-in is paused while your Vault Stasis safety lock is active. Verify your Pi Browser session on the Recovery page to lift stasis and restore access.
          </p>
          {errorCode && (
            <p className="font-mono text-[10px] text-rose-300/90 break-all">
              Code: {errorCode}
            </p>
          )}
        </div>
      </div>

      <Link
        href="/recovery"
        onClick={onNavigate}
        className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-amber-700/80 bg-amber-500 hover:bg-amber-400 text-slate-950 font-mono text-xs font-semibold uppercase tracking-wider flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap"
      >
        <span>Lift Vault Stasis / Open Recovery</span>
        <ArrowRight className="h-4 w-4 shrink-0" />
      </Link>
    </div>
  );
}

export default FrozenRecoveryCallout;
