// Location: components/pos/PosShell.tsx
"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Clock,
  ExternalLink,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  Package,
  Receipt,
  Settings,
  ShoppingCart,
  Store,
  Users,
  Wifi,
  WifiOff,
} from "lucide-react";
import { usePos } from "@/components/pos/PosContext";
import { useMarketplaceMode } from "@/hooks/useMarketplaceMode";
import PioneerThemeSwitcher from "@/components/theme/PioneerThemeSwitcher";

const KEYPAD_DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "⌫"];

export default function PosShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/pos";
  const {
    staff,
    bootstrapped,
    loadingAuth,
    shift,
    logoutStaff,
    setStaffSession,
    refreshAuth,
  } = usePos();
  const {
    storeName,
    solohostMode,
    wanAvailable,
    lanOrigin,
    publicOrigin,
    runtimeLoaded,
    refreshMode,
  } = useMarketplaceMode();

  // PIN login state
  const [pin, setPin] = useState("");
  const [pinBusy, setPinBusy] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  // Initial Owner bootstrap state
  const [ownerName, setOwnerName] = useState("");
  const [ownerPin, setOwnerPin] = useState("");
  const [ownerPioneerUid, setOwnerPioneerUid] = useState("");
  const [bootstrapBusy, setBootstrapBusy] = useState(false);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);

  const isManagerOrOwner =
    staff?.staffRole === "OWNER" || staff?.staffRole === "MANAGER";

  const isWanOffline =
    runtimeLoaded && (!wanAvailable || solohostMode === "lan_only");

  const handleKeypadPress = (key: string) => {
    setPinError(null);
    if (key === "C") {
      setPin("");
      return;
    }
    if (key === "⌫") {
      setPin((prev) => prev.slice(0, -1));
      return;
    }
    setPin((prev) => (prev.length < 8 ? `${prev}${key}` : prev));
  };

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pinBusy) return;
    const cleaned = pin.trim();
    if (!/^\d{4,8}$/.test(cleaned)) {
      setPinError("Enter a 4 to 8 digit staff PIN.");
      return;
    }

    setPinBusy(true);
    setPinError(null);
    try {
      const res = await fetch("/api/pos/auth/pin", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: cleaned }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success || !data?.staff) {
        if (data?.error === "PIN_LOCKED_TEMPORARILY") {
          setPinError(
            `Too many failed attempts. Locked for ${data.retryAfterSeconds ?? 300}s.`
          );
        } else if (typeof data?.remainingAttempts === "number") {
          setPinError(
            `Invalid PIN (${data.remainingAttempts} attempt${
              data.remainingAttempts === 1 ? "" : "s"
            } remaining).`
          );
        } else {
          setPinError(data?.message || data?.error || "PIN sign-in failed.");
        }
        setPin("");
        return;
      }

      setPin("");
      setStaffSession(data.staff);
    } catch {
      setPinError("Unable to reach SoloHost POS server.");
    } finally {
      setPinBusy(false);
    }
  };

  const handleBootstrapOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bootstrapBusy) return;
    const cleanName = ownerName.trim();
    const cleanPin = ownerPin.trim();

    if (cleanName.length < 2) {
      setBootstrapError("Enter an owner display name (at least 2 characters).");
      return;
    }
    if (!/^\d{4,8}$/.test(cleanPin)) {
      setBootstrapError("Owner PIN must be 4 to 8 numeric digits.");
      return;
    }

    setBootstrapBusy(true);
    setBootstrapError(null);
    try {
      const res = await fetch("/api/pos/staff", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: cleanName,
          pin: cleanPin,
          staffRole: "OWNER",
          ...(ownerPioneerUid.trim() ? { pioneerUid: ownerPioneerUid.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setBootstrapError(data?.message || data?.error || "Owner setup failed.");
        return;
      }

      await refreshAuth();
    } catch {
      setBootstrapError("Unable to reach SoloHost POS server.");
    } finally {
      setBootstrapBusy(false);
    }
  };

  if (loadingAuth) {
    return (
      <div className="min-h-dvh w-full flex items-center justify-center p-6 bg-slate-950">
        <div className="rounded-2xl border border-slate-800 bg-slate-900 px-6 py-5 flex items-center gap-3 font-mono text-xs text-slate-300">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
          <span>Connecting to SoloHost Counter POS...</span>
        </div>
      </div>
    );
  }

  // Initial Store Owner Bootstrap (zero StaffMember records in local MongoDB)
  if (!bootstrapped && !staff) {
    return (
      <div className="min-h-dvh w-full flex items-center justify-center p-4 bg-slate-950">
        <section className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-5">
          <header className="space-y-1.5 border-b border-slate-800 pb-4">
            <div className="inline-flex items-center gap-1.5 rounded-md border border-emerald-800/70 bg-emerald-950/60 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
              <Store className="h-3.5 w-3.5" />
              <span>Initial SoloHost POS Setup</span>
            </div>
            <h1 className="text-lg font-semibold text-slate-50">
              Create Store Owner Account
            </h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              Set up the primary store owner PIN for{" "}
              <span className="text-slate-200 font-medium">
                {storeName || "My Bazaar Store"}
              </span>
              . Works 100% locally on store Wi-Fi—no internet required.
            </p>
          </header>

          <form onSubmit={handleBootstrapOwner} className="space-y-4">
            <label className="block space-y-1">
              <span className="font-mono text-[11px] uppercase tracking-wider text-slate-300">
                Owner Display Name
              </span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={64}
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="e.g. Store Owner"
                className="w-full min-h-[46px] rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="font-mono text-[11px] uppercase tracking-wider text-slate-300">
                4–8 Digit Numeric PIN
              </span>
              <input
                type="password"
                inputMode="numeric"
                pattern="[0-9]{4,8}"
                maxLength={8}
                required
                value={ownerPin}
                onChange={(e) =>
                  setOwnerPin(e.target.value.replace(/\D/g, "").slice(0, 8))
                }
                placeholder="e.g. 123456"
                className="w-full min-h-[46px] rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 font-mono text-base tracking-[0.3em] text-slate-100 placeholder:tracking-normal placeholder:text-xs placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
                Pi Pioneer UID (Optional)
              </span>
              <input
                type="text"
                value={ownerPioneerUid}
                onChange={(e) => setOwnerPioneerUid(e.target.value)}
                placeholder="Optional link to PioneerNode UID"
                className="w-full min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </label>

            {bootstrapError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-800/70 bg-rose-950/40 p-3 text-xs text-rose-200"
              >
                {bootstrapError}
              </div>
            )}

            <button
              type="submit"
              disabled={bootstrapBusy}
              className="w-full min-h-[48px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-sm transition-colors cursor-pointer"
            >
              {bootstrapBusy ? "Creating Owner..." : "Initialize Counter POS"}
            </button>
          </form>
        </section>
      </div>
    );
  }

  // Cashier PIN Lock Screen
  if (!staff) {
    return (
      <div className="min-h-dvh w-full flex items-center justify-center p-4 bg-slate-950">
        <section className="w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-5">
          <header className="space-y-1.5 text-center">
            <div className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
              <KeyRound className="h-3.5 w-3.5" />
              <span>{storeName || "SoloHost POS"}</span>
            </div>
            <h1 className="text-lg font-semibold text-slate-50">
              Staff PIN Unlock
            </h1>
            <p className="text-xs text-slate-400">
              Enter your 4–8 digit cashier PIN to open the register.
            </p>
          </header>

          <form onSubmit={handlePinSubmit} className="space-y-4">
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              maxLength={8}
              value={pin}
              onChange={(e) => {
                setPinError(null);
                setPin(e.target.value.replace(/\D/g, "").slice(0, 8));
              }}
              aria-label="Staff PIN"
              placeholder="••••"
              className="w-full min-h-[52px] rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-center font-mono text-2xl tracking-[0.45em] text-slate-50 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
            />

            <div className="grid grid-cols-3 gap-2">
              {KEYPAD_DIGITS.map((digit) => (
                <button
                  key={digit}
                  type="button"
                  onClick={() => handleKeypadPress(digit)}
                  className="min-h-[52px] rounded-xl border border-slate-800 bg-slate-950 hover:bg-slate-800 text-slate-100 font-mono text-lg font-semibold transition-colors cursor-pointer"
                >
                  {digit}
                </button>
              ))}
            </div>

            {pinError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-800/70 bg-rose-950/40 p-3 text-xs text-rose-200 text-center"
              >
                {pinError}
              </div>
            )}

            <button
              type="submit"
              disabled={pinBusy || pin.length < 4}
              className="w-full min-h-[48px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-semibold text-sm transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              {pinBusy ? "Verifying PIN..." : "Unlock Register"}
            </button>
          </form>

          <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              {isWanOffline ? (
                <>
                  <WifiOff className="h-3.5 w-3.5 text-amber-400" />
                  <span className="text-amber-300">LAN Offline Ready</span>
                </>
              ) : (
                <>
                  <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="text-emerald-300">
                    {solohostMode.toUpperCase()}
                  </span>
                </>
              )}
            </span>
            <Link
              href="/store"
              className="text-cyan-300 hover:text-cyan-200 underline"
            >
              Guest Menu →
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const navItems = [
    { href: "/pos", label: "Register", icon: ShoppingCart, exact: true },
    { href: "/pos/orders", label: "Orders", icon: Receipt },
    { href: "/pos/shifts", label: "Shifts", icon: Clock },
    { href: "/pos/inventory", label: "Inventory", icon: Package },
    ...(isManagerOrOwner
      ? [
          { href: "/pos/staff", label: "Staff", icon: Users },
          { href: "/pos/settings", label: "Settings", icon: Settings },
        ]
      : []),
  ];

  return (
    <div className="min-h-dvh w-full flex flex-col bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/pos"
              className="flex items-center gap-2 font-semibold text-slate-50 min-w-0"
            >
              <span className="h-8 w-8 rounded-lg bg-emerald-500/15 border border-emerald-700/70 flex items-center justify-center text-emerald-400 shrink-0">
                <Store className="h-4 w-4" />
              </span>
              <span className="truncate text-sm sm:text-base">
                {storeName || "SoloHost POS"}
              </span>
            </Link>

            <button
              type="button"
              onClick={() => refreshMode()}
              title={
                lanOrigin
                  ? `LAN: ${lanOrigin}${publicOrigin ? ` | Public: ${publicOrigin}` : ""}`
                  : "Refresh network status"
              }
              className={`shrink-0 inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[10px] font-semibold uppercase cursor-pointer ${
                isWanOffline
                  ? "border-amber-700/70 bg-amber-950/60 text-amber-300"
                  : publicOrigin
                  ? "border-cyan-800/70 bg-cyan-950/60 text-cyan-300"
                  : "border-emerald-800/70 bg-emerald-950/60 text-emerald-300"
              }`}
            >
              {isWanOffline ? (
                <WifiOff className="h-3 w-3" />
              ) : publicOrigin ? (
                <Globe className="h-3 w-3" />
              ) : (
                <Wifi className="h-3 w-3" />
              )}
              <span>
                {isWanOffline
                  ? "LAN · WAN_REQUIRED"
                  : solohostMode === "hybrid"
                  ? "HYBRID"
                  : solohostMode.toUpperCase()}
              </span>
            </button>

            <Link
              href="/pos/shifts"
              className={`shrink-0 hidden sm:inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[10px] font-semibold uppercase ${
                shift
                  ? "border-emerald-800/70 bg-emerald-950/50 text-emerald-300"
                  : "border-rose-800/70 bg-rose-950/50 text-rose-300"
              }`}
            >
              <Clock className="h-3 w-3" />
              <span>{shift ? `Shift ${shift.shiftNumber}` : "Shift Closed"}</span>
            </Link>
          </div>

          <nav
            aria-label="POS Navigation"
            className="flex items-center gap-1 overflow-x-auto"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = item.exact
                ? pathname === item.href
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`min-h-[40px] px-3 py-1.5 rounded-xl font-mono text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                    active
                      ? "bg-emerald-500/15 border border-emerald-700/70 text-emerald-200"
                      : "border border-transparent text-slate-400 hover:text-slate-100 hover:bg-slate-900"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <PioneerThemeSwitcher variant="compact" />
            <Link
              href="/store"
              target="_blank"
              className="hidden md:inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 hover:border-slate-700 px-2.5 py-1.5 font-mono text-[11px] text-cyan-300"
            >
              <span>Guest Menu</span>
              <ExternalLink className="h-3 w-3" />
            </Link>

            <div className="rounded-xl border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-right leading-tight">
              <div className="text-xs font-semibold text-slate-100 max-w-[120px] truncate">
                {staff.displayName}
              </div>
              <div className="font-mono text-[10px] uppercase text-amber-300">
                {staff.staffRole}
              </div>
            </div>

            <button
              type="button"
              onClick={() => void logoutStaff()}
              title="Lock terminal / switch cashier PIN"
              className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-800 bg-slate-900 hover:border-rose-700/70 hover:text-rose-200 text-slate-300 font-mono text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Lock</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 py-5">
        {children}
      </main>
    </div>
  );
}
