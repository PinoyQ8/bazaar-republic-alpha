"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, QrCode, ShieldCheck, Smartphone } from "lucide-react";
import {
  useAuth,
  type NodeStatus,
  type NodeTier,
} from "@/app/context/AuthContext";
import { SoloHostQrModal } from "@/components/auth/SoloHostQrModal";

const VALID_TIERS = new Set<NodeTier>([
  "CITIZEN",
  "NOVICE",
  "ACADEMY_CORE",
  "MESH_GUARDIAN",
  "BAZAAR_FOUNDER",
]);

const VALID_STATUSES = new Set<NodeStatus>([
  "SYNCING",
  "ACTIVE",
  "FROZEN",
  "SUSPENDED",
]);

function isMobileOrPiBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return /PiBrowser|Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

export default function HomePage() {
  const router = useRouter();
  const { pioneer, login, isHydrated } = useAuth();
  const [deviceChecked, setDeviceChecked] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

  // Route mobile Pi Browser (or ?c= deep links) directly to /scan
  useEffect(() => {
    if (typeof window === "undefined") return;

    const params = new URLSearchParams(window.location.search);
    const challengeParam = params.get("c")?.trim();

    if (challengeParam) {
      router.replace(`/scan?c=${encodeURIComponent(challengeParam)}`);
      return;
    }

    if (isMobileOrPiBrowser()) {
      router.replace("/scan");
      return;
    }

    setDeviceChecked(true);
  }, [router]);

  // Auto-open the SoloHost QR generator on desktop when unauthenticated
  useEffect(() => {
    if (!deviceChecked || !isHydrated) return;
    if (!pioneer?.isAuthenticated || !pioneer?.uid) {
      setQrOpen(true);
    }
  }, [deviceChecked, isHydrated, pioneer?.isAuthenticated, pioneer?.uid]);

  const handleApproved = useCallback(
    async (result: {
      purpose: "LOGIN" | "ESCROW_ACTION";
      pioneer?: { uid: string; username: string };
    }) => {
      setQrOpen(false);
      if (result.purpose !== "LOGIN" || !result.pioneer?.uid) return;

      const verifiedUid = result.pioneer.uid;
      const verifiedUsername = result.pioneer.username || verifiedUid;

      let resolvedTier: NodeTier = "CITIZEN";
      let resolvedRole = "PIONEER";
      let resolvedStatus: NodeStatus = "ACTIVE";
      let resolvedTrustScore = 100;

      // Sync canonical operator standing from SoloHost container + bzr-db
      try {
        const res = await fetch(
          `/api/passport?uid=${encodeURIComponent(verifiedUid)}`,
          { cache: "no-store" }
        );
        const data = await res.json().catch(() => null);
        const record = data?.pioneer;
        if (res.ok && record) {
          const dbTier = String(record.tier || "").toUpperCase() as NodeTier;
          const dbStatus = String(record.status || "").toUpperCase() as NodeStatus;
          if (VALID_TIERS.has(dbTier)) resolvedTier = dbTier;
          if (VALID_STATUSES.has(dbStatus)) resolvedStatus = dbStatus;
          if (
            typeof record.assignedChamber === "string" &&
            record.assignedChamber.trim()
          ) {
            resolvedRole = record.assignedChamber.trim();
          }
          if (typeof record.trustScore === "number") {
            resolvedTrustScore = record.trustScore;
          }
        }
      } catch {
        // Proceed with verified Pi identity if passport lookup is temporarily unavailable
      }

      login({
        uid: verifiedUid,
        username: verifiedUsername,
        tier: resolvedTier,
        role: resolvedRole,
        status: resolvedStatus,
        trustScore: resolvedTrustScore,
        isAuthenticated: true,
      });

      router.push("/menu");
    },
    [login, router]
  );

  if (!deviceChecked || !isHydrated) {
    return (
      <main className="min-h-screen bg-slate-950 text-slate-100 font-mono flex items-center justify-center p-4">
        <div className="text-xs text-slate-400 tracking-wider uppercase">
          Initializing SoloHost Gateway...
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 font-mono flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/90 p-6 shadow-xl space-y-5">
        <header className="space-y-1 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2 text-amber-400 text-xs font-bold uppercase tracking-widest">
            <ShieldCheck className="h-4 w-4" />
            <span>SoloHost Operator Gateway</span>
          </div>
          <h1 className="text-lg font-bold text-white">Bazaar Republic</h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            Generate a single-use QR challenge on Pi Desktop, then sign in and
            approve from mobile Pi Browser.
          </p>
        </header>

        {pioneer?.isAuthenticated && pioneer?.uid ? (
          <div className="rounded-xl border border-emerald-800/70 bg-emerald-950/30 p-3.5 space-y-2 text-xs">
            <div className="text-emerald-300 font-bold">
              Active Session: @{pioneer.username || pioneer.uid}
            </div>
            <div className="text-slate-400 text-[11px]">
              Tier: <span className="text-slate-200">{pioneer.tier}</span> |
              Role:{" "}
              <span className="text-cyan-300">{pioneer.role || "NONE"}</span>
            </div>
            <div className="pt-2 flex gap-2">
              <Link
                href="/menu"
                className="flex-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-2 px-3 text-center flex items-center justify-center gap-1.5 transition"
              >
                <span>Open Menu</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/dashboard"
                className="rounded-lg border border-slate-700 bg-slate-950 hover:bg-slate-800 text-slate-200 font-semibold py-2 px-3 text-center transition"
              >
                Dashboard
              </Link>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-amber-800/60 bg-amber-950/20 p-3.5 text-xs text-amber-200">
            Waiting for mobile Pi Browser authorization to unlock this SoloHost
            node.
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => setQrOpen(true)}
            className="w-full rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs uppercase tracking-wider py-3 px-4 flex items-center justify-center gap-2 transition cursor-pointer"
          >
            <QrCode className="h-4 w-4" />
            <span>
              {pioneer?.isAuthenticated
                ? "Re-Authenticate via Phone QR"
                : "Generate SoloHost Login QR"}
            </span>
          </button>

          <Link
            href="/scan"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 hover:bg-slate-800 text-slate-300 font-semibold text-xs py-2.5 px-4 flex items-center justify-center gap-2 transition"
          >
            <Smartphone className="h-4 w-4 text-cyan-400" />
            <span>Open Mobile Scanner (/scan)</span>
          </Link>
        </div>
      </div>

      <SoloHostQrModal
        open={qrOpen}
        purpose="LOGIN"
        onClose={() => setQrOpen(false)}
        onApproved={handleApproved}
      />
    </main>
  );
}