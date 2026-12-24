// Location: components/i18n/LanguageSwitcher.tsx
"use client";

import React from "react";
import { Globe, RotateCcw, Smartphone } from "lucide-react";
import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  type LocaleCode,
} from "@/lib/i18n/translations";
import { useLanguage } from "@/context/LanguageContext";

export interface LanguageSwitcherProps {
  variant?: "select" | "grid";
  className?: string;
}

export default function LanguageSwitcher({
  variant = "select",
  className = "",
}: LanguageSwitcherProps) {
  const {
    locale,
    autoDetect,
    detectedLocale,
    setLocale,
    setAutoDetect,
    resetToDefault,
    t,
  } = useLanguage();

  if (variant === "grid") {
    const isDefaultEn = !autoDetect && locale === DEFAULT_LOCALE;
    return (
      <div
        aria-label={t("lang.label")}
        className={`rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 space-y-2 ${className}`}
      >
        <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-wider text-slate-400">
          <span className="inline-flex items-center gap-1.5 text-slate-200 font-semibold">
            <Globe className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span>{t("lang.label")} · Global 6</span>
          </span>
          <span className="text-cyan-300 font-bold uppercase">
            {autoDetect ? `AUTO · ${locale}` : locale}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {SUPPORTED_LOCALES.map((item) => {
            const active = !autoDetect && locale === item.code;
            return (
              <button
                key={item.code}
                type="button"
                onClick={() => setLocale(item.code)}
                aria-pressed={active}
                className={`min-h-10 rounded-lg border px-2 py-1.5 font-mono text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                  active
                    ? "border-cyan-500/80 bg-cyan-950/70 text-cyan-200"
                    : "border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-100 hover:border-slate-700"
                }`}
              >
                <span className="truncate">{item.nativeName}</span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-800/80">
          <button
            type="button"
            onClick={() => setAutoDetect(!autoDetect)}
            aria-pressed={autoDetect}
            className={`min-h-9 rounded-lg border px-2 py-1 font-mono text-[10px] font-semibold uppercase flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              autoDetect
                ? "border-emerald-600/80 bg-emerald-950/60 text-emerald-200"
                : "border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700"
            }`}
          >
            <Smartphone className="w-3 h-3 shrink-0" />
            <span className="truncate">
              {t("lang.autoDetect")} ({detectedLocale.toUpperCase()})
            </span>
          </button>

          <button
            type="button"
            disabled={isDefaultEn}
            onClick={resetToDefault}
            className="min-h-9 rounded-lg border border-slate-800 bg-slate-950 hover:border-slate-700 disabled:opacity-45 text-slate-300 font-mono text-[10px] font-semibold uppercase flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <RotateCcw className="w-3 h-3 shrink-0" />
            <span className="truncate">{t("lang.resetDefault")}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`inline-flex items-center gap-1 shrink-0 ${className}`}>
      <label className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-950 px-2 py-1 text-[11px] font-mono text-slate-200 shrink-0">
        <Globe className="w-3 h-3 text-cyan-400 shrink-0" aria-hidden="true" />
        <select
          aria-label={t("lang.label")}
          value={autoDetect ? "auto" : locale}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "auto") {
              setAutoDetect(true);
            } else {
              setLocale(v as LocaleCode);
            }
          }}
          className="bg-transparent text-[11px] font-mono font-semibold text-slate-100 focus:outline-none cursor-pointer"
        >
          <option value="auto" className="bg-slate-950 text-emerald-300">
            AUTO · {t("lang.autoDetect")} ({detectedLocale.toUpperCase()})
          </option>
          {SUPPORTED_LOCALES.map((item) => (
            <option
              key={item.code}
              value={item.code}
              className="bg-slate-950 text-slate-100"
            >
              {item.shortLabel} · {item.nativeName}
            </option>
          ))}
        </select>
      </label>

      {(autoDetect || locale !== DEFAULT_LOCALE) && (
        <button
          type="button"
          onClick={resetToDefault}
          title={t("lang.resetDefault")}
          aria-label={t("lang.resetDefault")}
          className="inline-flex items-center justify-center rounded-lg border border-slate-700/80 bg-slate-950 hover:border-slate-600 px-1.5 py-1 text-slate-300 hover:text-white transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3 h-3 shrink-0" />
        </button>
      )}
    </div>
  );
}
