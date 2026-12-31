// Location: components/theme/PioneerThemeSwitcher.tsx
// Accessible, Global-6 + Arabic RTL 4-Mode Pioneer Theme Switcher & Custom Studio:
//   - Modes: `default` (Bazaar Sovereign), `dark` (OLED Midnight), `light` (PiFest Daylight), `custom` (Pioneer Studio)
//   - Variants:
//       * "drawer":  Compact 4-mode grid + quick preset strip for MeshMobileNav drawer
//       * "studio":  Full Custom Theme Studio (presets, 5 surface bases, color picker, border crispness, WCAG ratio badge)
//       * "compact": Header select pill for Counter POS (`PosShell`)

"use client";

import React, { useId } from "react";
import {
  CheckCircle2,
  Moon,
  Palette,
  RotateCcw,
  Shield,
  Sun,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import type { LocaleCode } from "@/lib/i18n/translations";
import { usePioneerTheme } from "@/context/ThemeContext";
import {
  CURATED_CUSTOM_PRESETS,
  type CustomSurfaceBaseId,
  type CustomThemePresetId,
  type PioneerThemeMode,
} from "@/lib/theme/pioneerThemeEngine";

export interface PioneerThemeSwitcherProps {
  variant?: "drawer" | "studio" | "compact";
  className?: string;
}

interface ThemeUiCopy {
  heading: string;
  subheading: string;
  modeDefault: string;
  modeDark: string;
  modeLight: string;
  modeCustom: string;
  resetBtn: string;
  presetsLabel: string;
  presetPiRoyal: string;
  presetCyberOcean: string;
  presetWarmPaper: string;
  presetHighContrast: string;
  surfaceBaseLabel: string;
  accentColorLabel: string;
  highContrastBordersLabel: string;
  wcagPassBadge: string;
}

const THEME_COPY: Record<LocaleCode, ThemeUiCopy> = {
  en: {
    heading: "Appearance & Theme",
    subheading: "Choose Sovereign Default, OLED Dark, Outdoor Light, or your own WCAG-guarded theme.",
    modeDefault: "Default",
    modeDark: "Dark",
    modeLight: "Light",
    modeCustom: "Customised",
    resetBtn: "Reset Default",
    presetsLabel: "1-Tap Pioneer Presets",
    presetPiRoyal: "Pi Royal Gold",
    presetCyberOcean: "Cyber Ocean",
    presetWarmPaper: "Warm Paper",
    presetHighContrast: "High Contrast",
    surfaceBaseLabel: "Surface Base",
    accentColorLabel: "Accent Color",
    highContrastBordersLabel: "High-Contrast Borders (3:1+)",
    wcagPassBadge: "WCAG AA Contrast Guard Active",
  },
  tl: {
    heading: "Hitsura at Tema",
    subheading: "Piliin ang Default, OLED Dark, Outdoor Light, o sariling Custom na kulay.",
    modeDefault: "Default",
    modeDark: "Dark",
    modeLight: "Light",
    modeCustom: "Custom",
    resetBtn: "Ibalik sa Default",
    presetsLabel: "1-Tap Pioneer Presets",
    presetPiRoyal: "Pi Royal Gold",
    presetCyberOcean: "Cyber Ocean",
    presetWarmPaper: "Warm Paper",
    presetHighContrast: "High Contrast",
    surfaceBaseLabel: "Kulay ng Surface",
    accentColorLabel: "Kulay ng Accent",
    highContrastBordersLabel: "Malinaw na Border (3:1+)",
    wcagPassBadge: "WCAG AA Contrast Guard Aktibo",
  },
  ar: {
    heading: "المظهر والسمة",
    subheading: "اختر الوضع الافتراضي، الداكن OLED، النهاري الفاتح، أو تخصيص ألوانك بحماية تباين WCAG.",
    modeDefault: "الافتراضي",
    modeDark: "داكن",
    modeLight: "فاتح",
    modeCustom: "مخصص",
    resetBtn: "استعادة الافتراضي",
    presetsLabel: "قوالب الرواد الجاهزة",
    presetPiRoyal: "ذهبي وأرجواني Pi",
    presetCyberOcean: "محيط سايبر",
    presetWarmPaper: "ورق دافئ",
    presetHighContrast: "تباين عالٍ",
    surfaceBaseLabel: "خلفية السطح",
    accentColorLabel: "اللون المميز",
    highContrastBordersLabel: "حدود عالية التباين (3:1+)",
    wcagPassBadge: "حارس تباين WCAG AA نشط",
  },
  es: {
    heading: "Apariencia y Tema",
    subheading: "Elija Predeterminado, Oscuro OLED, Claro Exterior o Personalizado con control WCAG.",
    modeDefault: "Por defecto",
    modeDark: "Oscuro",
    modeLight: "Claro",
    modeCustom: "Personalizado",
    resetBtn: "Restablecer",
    presetsLabel: "Ajustes Pioneer en 1 Toque",
    presetPiRoyal: "Oro Real Pi",
    presetCyberOcean: "Océano Cyber",
    presetWarmPaper: "Papel Cálido",
    presetHighContrast: "Alto Contraste",
    surfaceBaseLabel: "Superficie Base",
    accentColorLabel: "Color de Acento",
    highContrastBordersLabel: "Bordes de Alto Contraste (3:1+)",
    wcagPassBadge: "Guardia WCAG AA Activa",
  },
  id: {
    heading: "Tampilan & Tema",
    subheading: "Pilih Default, Gelap OLED, Terang Luar-Ruang, atau Kustom dengan penjaga kontras WCAG.",
    modeDefault: "Default",
    modeDark: "Gelap",
    modeLight: "Terang",
    modeCustom: "Kustom",
    resetBtn: "Reset Default",
    presetsLabel: "Preset Pioneer 1-Ketuk",
    presetPiRoyal: "Pi Royal Gold",
    presetCyberOcean: "Cyber Ocean",
    presetWarmPaper: "Kertas Hangat",
    presetHighContrast: "Kontras Tinggi",
    surfaceBaseLabel: "Dasar Permukaan",
    accentColorLabel: "Warna Aksen",
    highContrastBordersLabel: "Batas Kontras Tinggi (3:1+)",
    wcagPassBadge: "Penjaga Kontras WCAG AA Aktif",
  },
  zh: {
    heading: "外观与主题定制",
    subheading: "选择主权默认、OLED 深色、户外浅色，或带 WCAG 对比度保护的自定义主题。",
    modeDefault: "默认",
    modeDark: "深色",
    modeLight: "浅色",
    modeCustom: "自定义",
    resetBtn: "恢复默认",
    presetsLabel: "一键先锋主题预设",
    presetPiRoyal: "Pi 皇家紫金",
    presetCyberOcean: "赛博深海",
    presetWarmPaper: "暖色纸张",
    presetHighContrast: "高对比度",
    surfaceBaseLabel: "背景基底",
    accentColorLabel: "强调色",
    highContrastBordersLabel: "高对比度边框 (3:1+)",
    wcagPassBadge: "WCAG AA 对比度保护已启用",
  },
};

const QUICK_ACCENT_SWATCHES = [
  { hex: "#10b981", name: "Emerald" },
  { hex: "#f59e0b", name: "Pi Gold" },
  { hex: "#8b5cf6", name: "Pi Violet" },
  { hex: "#06b6d4", name: "Ocean Cyan" },
  { hex: "#0d9488", name: "Bazaar Teal" },
  { hex: "#f43f5e", name: "Coral Rose" },
] as const;

const SURFACE_OPTIONS: ReadonlyArray<{
  id: CustomSurfaceBaseId;
  label: string;
}> = [
  { id: "PI_AMETHYST", label: "Pi Amethyst (Dark)" },
  { id: "MIDNIGHT_SLATE", label: "Midnight Slate (Dark)" },
  { id: "OLED_BLACK", label: "OLED Pitch Black (Dark)" },
  { id: "DAYLIGHT_CRISP", label: "Daylight Crisp (Light)" },
  { id: "WARM_PAPER", label: "Warm Paper (Light)" },
];

export default function PioneerThemeSwitcher({
  variant = "drawer",
  className = "",
}: PioneerThemeSwitcherProps) {
  const { locale } = useLanguage();
  const copy = THEME_COPY[locale] || THEME_COPY.en;
  const uid = useId();
  const {
    themeState,
    palette,
    setThemeMode,
    applyCustomPreset,
    updateCustomTheme,
    resetToDefaultTheme,
  } = usePioneerTheme();

  const presetLabels: Record<
    Exclude<CustomThemePresetId, "CUSTOM_USER">,
    string
  > = {
    PI_ROYAL_GOLD: copy.presetPiRoyal,
    CYBER_OCEAN: copy.presetCyberOcean,
    WARM_BAZAAR_PAPER: copy.presetWarmPaper,
    HIGH_CONTRAST_GUARD: copy.presetHighContrast,
  };

  if (variant === "compact") {
    return (
      <div className={`inline-flex items-center gap-1 shrink-0 ${className}`}>
        <label
          htmlFor={`${uid}-compact-sel`}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-[11px] font-mono text-slate-200"
        >
          <Palette className="h-3.5 w-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
          <select
            id={`${uid}-compact-sel`}
            aria-label={copy.heading}
            value={themeState.mode}
            onChange={(e) => setThemeMode(e.target.value as PioneerThemeMode)}
            className="bg-transparent font-mono text-[11px] font-semibold text-slate-100 focus:outline-none cursor-pointer"
          >
            <option value="default" className="bg-slate-950 text-slate-100">
              {copy.modeDefault}
            </option>
            <option value="dark" className="bg-slate-950 text-slate-100">
              {copy.modeDark}
            </option>
            <option value="light" className="bg-slate-950 text-slate-100">
              {copy.modeLight}
            </option>
            <option value="custom" className="bg-slate-950 text-slate-100">
              {copy.modeCustom}
            </option>
          </select>
        </label>
      </div>
    );
  }

  const modes: ReadonlyArray<{
    id: PioneerThemeMode;
    label: string;
    Icon: typeof Shield;
  }> = [
    { id: "default", label: copy.modeDefault, Icon: Shield },
    { id: "dark", label: copy.modeDark, Icon: Moon },
    { id: "light", label: copy.modeLight, Icon: Sun },
    { id: "custom", label: copy.modeCustom, Icon: Palette },
  ];

  return (
    <div
      aria-label={copy.heading}
      className={`rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 space-y-2.5 ${className}`}
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-wider text-slate-400">
        <span className="inline-flex items-center gap-1.5 text-slate-200 font-semibold">
          <Palette className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
          <span>{copy.heading}</span>
        </span>
        <span className="text-emerald-300 font-bold uppercase">
          {themeState.mode}
        </span>
      </div>

      {variant === "studio" && (
        <p className="text-[11px] text-slate-400 leading-snug">
          {copy.subheading}
        </p>
      )}

      {/* 4-Mode Selector Grid (`Default`, `Dark`, `Light`, `Customised`) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        {modes.map(({ id, label, Icon }) => {
          const active = themeState.mode === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setThemeMode(id)}
              aria-pressed={active}
              className={`min-h-10 rounded-lg border px-2 py-1.5 font-mono text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                active
                  ? "border-emerald-500 bg-emerald-950/70 text-emerald-200"
                  : "border-slate-800 bg-slate-950 text-slate-300 hover:text-slate-100 hover:border-slate-700"
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>

      {/* Quick Presets & Customiser Controls (Shown whenever `custom` is selected or in full `studio` view) */}
      {(themeState.mode === "custom" || variant === "studio") && (
        <div className="space-y-2.5 pt-2 border-t border-slate-800/80 text-xs">
          <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
            {copy.presetsLabel}
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {CURATED_CUSTOM_PRESETS.map((preset) => {
              const isSelected =
                themeState.mode === "custom" &&
                themeState.custom.presetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyCustomPreset(preset.id)}
                  aria-pressed={isSelected}
                  className={`min-h-9 rounded-lg border px-2 py-1 font-mono text-[11px] font-semibold flex items-center justify-between gap-1.5 cursor-pointer transition-colors ${
                    isSelected
                      ? "border-emerald-500 bg-emerald-950/60 text-emerald-200"
                      : "border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  <span className="truncate">{presetLabels[preset.id]}</span>
                  <span
                    aria-hidden="true"
                    className="w-3 h-3 rounded-full shrink-0 border border-slate-600"
                    style={{
                      backgroundColor: preset.config.accentHex,
                      forcedColorAdjust: "none",
                    }}
                  />
                </button>
              );
            })}
          </div>

          {variant === "studio" && (
            <div className="space-y-2.5 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor={`${uid}-surface-sel`}
                    className="block font-mono text-[11px] text-slate-300"
                  >
                    {copy.surfaceBaseLabel}
                  </label>
                  <select
                    id={`${uid}-surface-sel`}
                    value={themeState.custom.surfaceBase}
                    onChange={(e) =>
                      updateCustomTheme({
                        surfaceBase: e.target.value as CustomSurfaceBaseId,
                        presetId: "CUSTOM_USER",
                      })
                    }
                    className="mt-1 w-full min-h-9 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px] text-slate-100"
                  >
                    {SURFACE_OPTIONS.map((opt) => (
                      <option
                        key={opt.id}
                        value={opt.id}
                        className="bg-slate-950 text-slate-100"
                      >
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor={`${uid}-accent-picker`}
                    className="block font-mono text-[11px] text-slate-300"
                  >
                    {copy.accentColorLabel} ({themeState.custom.accentHex})
                  </label>
                  <div className="mt-1 flex items-center gap-1.5">
                    <input
                      id={`${uid}-accent-picker`}
                      type="color"
                      value={themeState.custom.accentHex}
                      onChange={(e) =>
                        updateCustomTheme({
                          accentHex: e.target.value,
                          presetId: "CUSTOM_USER",
                        })
                      }
                      className="h-9 w-11 rounded border border-slate-700 bg-slate-950 p-0.5 cursor-pointer shrink-0"
                    />
                    <div className="flex flex-wrap items-center gap-1">
                      {QUICK_ACCENT_SWATCHES.map((sw) => (
                        <button
                          key={sw.hex}
                          type="button"
                          aria-label={`${copy.accentColorLabel}: ${sw.name}`}
                          onClick={() =>
                            updateCustomTheme({
                              accentHex: sw.hex,
                              presetId: "CUSTOM_USER",
                            })
                          }
                          className="w-6 h-6 rounded-md border border-slate-700 cursor-pointer"
                          style={{
                            backgroundColor: sw.hex,
                            forcedColorAdjust: "none",
                          }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="inline-flex items-center gap-2 font-mono text-[11px] text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={
                      themeState.custom.borderCrispness === "HIGH_CONTRAST"
                    }
                    onChange={(e) =>
                      updateCustomTheme({
                        borderCrispness: e.target.checked
                          ? "HIGH_CONTRAST"
                          : "STANDARD",
                        presetId: "CUSTOM_USER",
                      })
                    }
                  />
                  <span>{copy.highContrastBordersLabel}</span>
                </label>

                <button
                  type="button"
                  disabled={themeState.mode === "default"}
                  onClick={resetToDefaultTheme}
                  className="min-h-8 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase text-slate-300 disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>{copy.resetBtn}</span>
                </button>
              </div>

              {/* WCAG AA Live Contrast Verification Telemetry */}
              <div className="rounded-lg border border-emerald-800/70 bg-emerald-950/35 px-2.5 py-1.5 font-mono text-[10px] text-emerald-200 flex flex-wrap items-center justify-between gap-1.5">
                <span className="inline-flex items-center gap-1 font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>{copy.wcagPassBadge}</span>
                </span>
                <span className="tabular-nums">
                  Text {palette.contrastMetrics.primaryTextOnCardRatio}:1 ·
                  Accent {palette.contrastMetrics.accentTextOnCardRatio}:1 · Btn{" "}
                  {palette.contrastMetrics.buttonInkOnAccentFillRatio}:1
                </span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
