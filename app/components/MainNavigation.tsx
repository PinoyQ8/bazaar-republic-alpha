// Location: app/components/MainNavigation.tsx
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import React, { useState } from "react";
import { Menu, X } from "lucide-react";
import BazaarLogo from "./BazaarLogo";
import MasterMeshSwitch from "./MasterMeshSwitch"; // 🛡️ Import the Master Control Grid

export default function MainNavigation() {
  const pathname = usePathname();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isSwitchOpen, setIsSwitchOpen] = useState(false); // 🎛️ Toggles the control modal/drawer on desktop

  const navLinks = [
    { name: "REPUBLIC", path: "/" },
    { name: "ACADEMY", path: "/academy" },
    { name: "GOVERNANCE", path: "/governance" },
  ];

  const handleLinkClick = () => {
    setIsMobileMenuOpen(false);
    setIsSwitchOpen(false);
  };

  return (
    <nav className="sticky top-0 z-50 w-full border-b border-blue-900/30 bg-slate-950/80 backdrop-blur-md font-mono">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-20">
          
          {/* 🛡️ LEFT: The Identity Anchor */}
          <Link href="/" className="flex items-center gap-3 sm:gap-4 min-w-0 group transition-transform active:scale-95" onClick={handleLinkClick}>
            <BazaarLogo size="sm" />
            <span className="font-bold text-xl tracking-widest text-slate-100 group-hover:text-blue-400 transition-colors truncate">
              BAZAAR<span className="text-blue-600">.DAO</span>
            </span>
          </Link>

          {/* 🛡️ DESKTOP SECTOR: Hidden on S23, Visible on X570 */}
          <div className="hidden md:flex items-center space-x-8">
            {navLinks.map((link) => {
              const isActive = pathname === link.path;
              return (
                <Link
                  key={link.name}
                  href={link.path}
                  className={`text-sm tracking-widest transition-all ${
                    isActive 
                      ? "text-blue-400 border-b-2 border-blue-500 pb-1" 
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {link.name}
                </Link>
              );
            })}
          </div>

          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            {/* 🛡️ DESKTOP CONTROL BUTTON: Toggles the Master Switch Panel */}
            <div className="hidden md:block relative">
              <button
                type="button"
                onClick={() => setIsSwitchOpen(!isSwitchOpen)}
                className="min-h-10 px-3 py-1.5 bg-blue-950/40 border border-blue-800 text-blue-400 text-xs font-bold uppercase tracking-wider rounded hover:bg-blue-900/40 transition-colors flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer"
              >
                <div className="w-2 h-2 shrink-0 rounded-full bg-blue-500 animate-pulse" />
                <span>MESH GRID</span>
              </button>

              {/* Desktop Floating Control Panel */}
              {isSwitchOpen && (
                <div className="absolute right-0 mt-2 z-50">
                  <MasterMeshSwitch />
                </div>
              )}
            </div>

            {/* 🛡️ NETWORK STATUS: Visible on all devices */}
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900 border border-slate-800 shrink-0 whitespace-nowrap">
              <div className="w-2 h-2 shrink-0 rounded-full bg-green-500 animate-pulse" />
              <span className="text-xs text-slate-400 uppercase tracking-widest">
                mBZR Active
              </span>
            </div>

            {/* 🛡️ THE HAMBURGER ICON: Visible ONLY on S23/Mobile */}
            <button
              type="button"
              className="md:hidden min-h-11 min-w-11 shrink-0 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-blue-400 hover:bg-slate-900 focus:outline-none transition-colors cursor-pointer"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              aria-expanded={isMobileMenuOpen}
            >
              <span className="sr-only">Open Main Menu</span>
              {!isMobileMenuOpen ? (
                <Menu className="w-5 h-5 shrink-0" strokeWidth={2} aria-hidden="true" />
              ) : (
                <X className="w-5 h-5 shrink-0" strokeWidth={2} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* 🛡️ S23 DROPDOWN VAULT: The mobile menu that slides down */}
      {isMobileMenuOpen && (
        <div className="md:hidden border-t border-blue-900/30 bg-slate-950/95 backdrop-blur-xl">
          <div className="px-2 pt-2 pb-3 space-y-1 sm:px-3">
            {navLinks.map((link) => {
              const isActive = pathname === link.path;
              return (
                <Link
                  key={link.name}
                  href={link.path}
                  onClick={handleLinkClick}
                  className={`block px-3 py-4 rounded-md text-base tracking-widest transition-all ${
                    isActive
                      ? "bg-blue-900/20 text-blue-400 border-l-2 border-blue-500"
                      : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
                  }`}
                >
                  {link.name}
                </Link>
              );
            })}
            
            {/* 🎛️ EMBEDDED MASTER MESH SWITCH FOR S23 MOBILE NODES */}
            <div className="mt-4 pt-4 border-t border-slate-800 px-2">
              <p className="text-xs text-slate-500 uppercase tracking-widest mb-2 px-1">Terminal Matrix Controls</p>
              <MasterMeshSwitch />
            </div>

            {/* Mobile-only network indicator */}
            <div className="mt-4 pt-4 border-t border-slate-800 px-3">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
                <span className="text-xs text-slate-400 uppercase tracking-widest">
                  mBZR Active Node
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </nav>
  );
}