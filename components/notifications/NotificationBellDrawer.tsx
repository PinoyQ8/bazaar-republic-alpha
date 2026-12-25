// Location: components/notifications/NotificationBellDrawer.tsx
"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bell, CheckCheck, RefreshCw, X } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

interface InboxItem {
  id: string;
  type: string;
  title: string;
  body: string;
  subroute: string;
  escrowId: string;
  readAt: string | null;
  createdAt: string;
}

export default function NotificationBellDrawer() {
  const { pioneer } = useAuth();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<InboxItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const loadInbox = useCallback(async () => {
    if (!pioneer?.uid) return;
    setLoading(true);
    try {
      const res = await fetch("/api/notifications/inbox", {
        cache: "no-store",
        credentials: "include",
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success) {
        setItems(Array.isArray(data.notifications) ? data.notifications : []);
        setUnreadCount(Number(data.unreadCount || 0));
      }
    } catch {
      // Non-blocking UI fallback
    } finally {
      setLoading(false);
    }
  }, [pioneer?.uid]);

  useEffect(() => {
    void loadInbox();
  }, [loadInbox]);

  const markAllRead = async () => {
    try {
      const res = await fetch("/api/notifications/inbox", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ markAllRead: true }),
      });
      if (res.ok) {
        setItems((prev) =>
          prev.map((n) => ({ ...n, readAt: n.readAt || new Date().toISOString() }))
        );
        setUnreadCount(0);
      }
    } catch {
      // Ignore transient network errors
    }
  };

  if (!pioneer?.uid) return null;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void loadInbox();
        }}
        aria-label="Notifications"
        aria-expanded={open}
        className="relative min-h-10 min-w-10 inline-flex items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-300 hover:border-cyan-600/70 hover:text-cyan-200 transition-colors cursor-pointer"
      >
        <Bell className="w-4 h-4 shrink-0" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -end-1 min-w-4 h-4 px-1 rounded-full bg-emerald-500 text-slate-950 font-mono text-[10px] font-bold flex items-center justify-center">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute end-0 mt-2 w-[310px] max-w-[calc(100vw-2rem)] z-40 rounded-2xl border border-slate-800 bg-slate-950/95 backdrop-blur-md shadow-2xl p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
            <span className="font-mono text-xs font-bold uppercase text-cyan-300 flex items-center gap-1.5">
              <Bell className="w-3.5 h-3.5 shrink-0" />
              <span>Alerts ({unreadCount})</span>
            </span>
            <div className="flex items-center gap-1.5">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void markAllRead()}
                  className="min-h-8 px-2 rounded-lg border border-slate-800 bg-slate-900 text-[10px] font-mono text-emerald-300 hover:border-emerald-700 inline-flex items-center gap-1 cursor-pointer"
                >
                  <CheckCheck className="w-3 h-3" />
                  <span>Read all</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void loadInbox()}
                aria-label="Refresh notifications"
                className="min-h-8 min-w-8 inline-flex items-center justify-center rounded-lg border border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close notifications"
                className="min-h-8 min-w-8 inline-flex items-center justify-center rounded-lg border border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto space-y-1.5">
            {items.length === 0 ? (
              <div className="py-6 text-center font-mono text-[11px] text-slate-500">
                No alerts yet. Escrow, message, and review updates appear here.
              </div>
            ) : (
              items.map((item) => (
                <Link
                  key={item.id}
                  href={item.subroute || "/dashboard"}
                  onClick={() => setOpen(false)}
                  className={`block rounded-xl border p-2.5 transition-colors ${
                    item.readAt
                      ? "border-slate-800/70 bg-slate-900/40 text-slate-400"
                      : "border-emerald-800/60 bg-emerald-950/20 text-slate-100"
                  } hover:border-cyan-700/70`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                    <span className="truncate">{item.title}</span>
                    {!item.readAt && (
                      <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-2 leading-snug">
                    {item.body}
                  </p>
                </Link>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
