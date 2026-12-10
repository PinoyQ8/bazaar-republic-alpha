// Location: app/pos/staff/page.tsx
"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ShieldAlert, UserPlus, Users } from "lucide-react";
import { usePos, type PosStaffRole } from "@/components/pos/PosContext";

interface StaffRow {
  id: string;
  displayName: string;
  pioneerUid: string | null;
  staffRole: PosStaffRole;
  maxDiscountBps: number;
  canVoid: boolean;
  canAdjustStock: boolean;
  isActive: boolean;
  createdAt: string;
}

export default function PosStaffPage() {
  const { staff } = usePos();
  const [staffList, setStaffList] = useState<StaffRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [displayName, setDisplayName] = useState("");
  const [pin, setPin] = useState("");
  const [staffRole, setStaffRole] = useState<PosStaffRole>("CASHIER");
  const [maxDiscountPct, setMaxDiscountPct] = useState("5");
  const [canVoid, setCanVoid] = useState(false);
  const [canAdjustStock, setCanAdjustStock] = useState(false);
  const [pioneerUid, setPioneerUid] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    tone: "ok" | "err";
    text: string;
  } | null>(null);

  const isAdmin =
    staff?.staffRole === "OWNER" || staff?.staffRole === "MANAGER";
  const isOwner = staff?.staffRole === "OWNER";

  const fetchStaff = useCallback(async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/pos/staff", {
        cache: "no-store",
        credentials: "include",
      });
      const data = await res.json().catch(() => null);
      if (res.ok && Array.isArray(data?.staff)) {
        setStaffList(data.staff);
      }
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void fetchStaff();
  }, [fetchStaff]);

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const maxDiscountBps = Math.round(
        Math.max(0, Math.min(Number.parseFloat(maxDiscountPct) || 0, 100)) * 100
      );
      const res = await fetch("/api/pos/staff", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: displayName.trim(),
          pin: pin.trim(),
          staffRole,
          maxDiscountBps,
          canVoid,
          canAdjustStock,
          ...(pioneerUid.trim() ? { pioneerUid: pioneerUid.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setNotice({
          tone: "err",
          text: data?.message || data?.error || "Failed to create staff member.",
        });
        return;
      }
      setDisplayName("");
      setPin("");
      setPioneerUid("");
      setNotice({
        tone: "ok",
        text: `Provisioned ${data.staff?.displayName} (${data.staff?.staffRole}).`,
      });
      await fetchStaff();
    } finally {
      setBusy(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="max-w-lg rounded-2xl border border-rose-800/70 bg-rose-950/25 p-5 flex items-start gap-3 text-xs text-rose-200">
        <ShieldAlert className="h-5 w-5 text-rose-400 shrink-0" />
        <div>
          <div className="font-semibold">Manager or Owner Access Required</div>
          <p className="text-slate-300 mt-1">
            Cashier accounts cannot view or provision store staff PINs.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-5 items-start">
      <section className="rounded-2xl border border-slate-800 bg-slate-900 overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <h1 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200 flex items-center gap-2">
            <Users className="h-4 w-4 text-emerald-400" />
            <span>Store Staff Directory ({staffList.length})</span>
          </h1>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950/70 font-mono text-[10px] uppercase text-slate-400">
              <tr>
                <th className="px-4 py-3">Staff Member</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Permissions</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {loading ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center font-mono text-slate-500">
                    Loading staff...
                  </td>
                </tr>
              ) : (
                staffList.map((member) => (
                  <tr key={member.id}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-100">
                        {member.displayName}
                      </div>
                      {member.pioneerUid && (
                        <div className="font-mono text-[10px] text-slate-500">
                          Pi UID: {member.pioneerUid}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-amber-300">
                      {member.staffRole}
                    </td>
                    <td className="px-4 py-3 font-mono text-[10px] text-slate-300 space-x-2">
                      <span>Max Disc: {(member.maxDiscountBps / 100).toFixed(0)}%</span>
                      {member.canVoid && (
                        <span className="text-rose-300">· Void</span>
                      )}
                      {member.canAdjustStock && (
                        <span className="text-emerald-300">· Stock</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-[10px]">
                      <span
                        className={`rounded-md border px-2 py-0.5 ${
                          member.isActive
                            ? "border-emerald-800/70 bg-emerald-950/50 text-emerald-300"
                            : "border-slate-700 bg-slate-950 text-slate-500"
                        }`}
                      >
                        {member.isActive ? "ACTIVE" : "DISABLED"}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <form
        onSubmit={handleCreateStaff}
        className="rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4"
      >
        <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-emerald-300 flex items-center gap-2">
          <UserPlus className="h-4 w-4" />
          <span>Provision Staff &amp; PIN</span>
        </h2>

        {notice && (
          <div
            role="status"
            className={`rounded-xl border p-3 text-xs ${
              notice.tone === "ok"
                ? "border-emerald-800/70 bg-emerald-950/40 text-emerald-200"
                : "border-rose-800/70 bg-rose-950/40 text-rose-200"
            }`}
          >
            {notice.text}
          </div>
        )}

        <div className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="font-mono text-[10px] uppercase text-slate-400">
              Display Name *
            </span>
            <input
              type="text"
              required
              minLength={2}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. Barista Mia"
              className="w-full min-h-[42px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100"
            />
          </label>

          <label className="block space-y-1">
            <span className="font-mono text-[10px] uppercase text-slate-400">
              4–8 Digit Numeric PIN *
            </span>
            <input
              type="password"
              inputMode="numeric"
              pattern="[0-9]{4,8}"
              maxLength={8}
              required
              value={pin}
              onChange={(e) =>
                setPin(e.target.value.replace(/\D/g, "").slice(0, 8))
              }
              placeholder="e.g. 2468"
              className="w-full min-h-[42px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-sm tracking-widest text-slate-100"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="font-mono text-[10px] uppercase text-slate-400">
                Role
              </span>
              <select
                value={staffRole}
                onChange={(e) => setStaffRole(e.target.value as PosStaffRole)}
                className="w-full min-h-[42px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
              >
                <option value="CASHIER">CASHIER</option>
                {isOwner && <option value="MANAGER">MANAGER</option>}
                {isOwner && <option value="OWNER">OWNER</option>}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="font-mono text-[10px] uppercase text-slate-400">
                Max Discount %
              </span>
              <input
                type="number"
                min="0"
                max="100"
                value={maxDiscountPct}
                onChange={(e) => setMaxDiscountPct(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs tabular-nums text-slate-100"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="font-mono text-[10px] uppercase text-slate-400">
              Pi Pioneer UID (Optional)
            </span>
            <input
              type="text"
              value={pioneerUid}
              onChange={(e) => setPioneerUid(e.target.value)}
              placeholder="Optional PioneerNode UID link"
              className="w-full min-h-[42px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
            />
          </label>

          <div className="flex flex-col gap-2 pt-1">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={canVoid}
                onChange={(e) => setCanVoid(e.target.checked)}
                className="accent-emerald-500"
              />
              <span>Allow Voiding Orders</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={canAdjustStock}
                onChange={(e) => setCanAdjustStock(e.target.checked)}
                className="accent-emerald-500"
              />
              <span>Allow Product &amp; Inventory Adjustments</span>
            </label>
          </div>
        </div>

        <button
          type="submit"
          disabled={busy}
          className="w-full min-h-[46px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm cursor-pointer disabled:opacity-50"
        >
          {busy ? "Creating..." : "Create Staff Account"}
        </button>
      </form>
    </div>
  );
}
