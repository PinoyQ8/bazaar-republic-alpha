"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Wallet,
  GraduationCap,
  ShieldCheck,
  Zap,
  Menu,
} from "lucide-react";

interface NavItem {
  label: string;
  href: string;
  icon: (active: boolean) => React.ReactNode;
}

export default function BottomNav() {
  const pathname = usePathname();

  const navItems: NavItem[] = [
    {
      label: "Vault",
      href: "/vault",
      icon: (active) => (
        <Wallet
          className={`w-5 h-5 shrink-0 ${active ? "text-cyan-400" : "text-slate-400"}`}
          strokeWidth={1.75}
        />
      ),
    },
    {
      label: "Academy",
      href: "/academy",
      icon: (active) => (
        <GraduationCap
          className={`w-5 h-5 shrink-0 ${active ? "text-cyan-400" : "text-slate-400"}`}
          strokeWidth={1.75}
        />
      ),
    },
    {
      label: "Council",
      href: "/council",
      icon: (active) => (
        <ShieldCheck
          className={`w-5 h-5 shrink-0 ${active ? "text-amber-400" : "text-slate-400"}`}
          strokeWidth={1.75}
        />
      ),
    },
    {
      label: "Network",
      href: "/network",
      icon: (active) => (
        <Zap
          className={`w-5 h-5 shrink-0 ${active ? "text-cyan-400" : "text-slate-400"}`}
          strokeWidth={1.75}
        />
      ),
    },
    {
      label: "Menu",
      href: "/menu",
      icon: (active) => (
        <Menu
          className={`w-5 h-5 shrink-0 ${active ? "text-cyan-400" : "text-slate-400"}`}
          strokeWidth={1.75}
        />
      ),
    },
  ];

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 flex justify-center pointer-events-none">
      <div className="w-full max-w-[384px] bg-slate-950/95 backdrop-blur-md border-t border-slate-800/80 px-1.5 py-1.5 flex items-center justify-around gap-0.5 pointer-events-auto shadow-2xl">
        {navItems.map((item) => {
          const isActive = pathname === item.href || pathname.startsWith(item.href + "/");
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`min-h-11 min-w-0 flex-1 flex flex-col items-center justify-center py-1 px-1 rounded-lg transition-all duration-150 ${
                isActive ? "text-slate-100 scale-105" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <div className="relative shrink-0">
                {item.icon(isActive)}
                {item.href === "/council" && (
                  <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>
                )}
              </div>
              <span className={`text-xs font-medium mt-0.5 tracking-tight truncate max-w-full whitespace-nowrap ${
                isActive ? (item.href === "/council" ? "text-amber-400 font-bold" : "text-cyan-400 font-bold") : "text-slate-400"
              }`}>
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
