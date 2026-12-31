// Location: context/ThemeContext.tsx
// Global 4-Mode Pioneer Theme Provider (`default`, `dark`, `light`, `custom`):
//   - Syncs `data-bzr-theme`, `data-bzr-polarity`, `.dark` class, `<meta name="color-scheme">`,
//     `<meta name="theme-color">`, and custom WCAG-guarded CSS variables on `document.documentElement`.
//   - Removes `localStorage` entry cleanly when returning to `"default"` (Sovereign Slate baseline).
//   - Listens to `window`'s `storage` event for instant cross-tab theme synchronization.

"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  CURATED_CUSTOM_PRESETS,
  DEFAULT_PIONEER_THEME_STATE,
  THEME_STORAGE_KEY,
  resolvePioneerThemePalette,
  sanitizeStoredPioneerThemeState,
  type BorderCrispness,
  type CustomSurfaceBaseId,
  type CustomThemePresetId,
  type PioneerCustomThemeConfig,
  type PioneerThemeMode,
  type ResolvedThemePalette,
  type StoredPioneerThemeState,
} from "@/lib/theme/pioneerThemeEngine";

const MANAGED_CUSTOM_CSS_VARS = [
  "--background",
  "--surface",
  "--border-subtle",
  "--foreground",
  "--bzr-accent-fill",
  "--bzr-accent-btn-ink",
  "--color-slate-950",
  "--color-slate-900",
  "--color-slate-800",
  "--color-slate-700",
  "--color-slate-600",
  "--color-slate-500",
  "--color-slate-400",
  "--color-slate-300",
  "--color-slate-200",
  "--color-slate-100",
  "--color-slate-50",
  "--color-emerald-950",
  "--color-emerald-900",
  "--color-emerald-800",
  "--color-emerald-700",
  "--color-emerald-600",
  "--color-emerald-500",
  "--color-emerald-400",
  "--color-emerald-300",
  "--color-emerald-200",
  "--color-emerald-100",
] as const;

export function applyResolvedThemeToDom(palette: ResolvedThemePalette): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;

  root.dataset.bzrTheme = palette.mode;
  root.dataset.bzrPolarity = palette.polarity;
  root.classList.toggle("dark", palette.polarity === "dark");
  root.classList.toggle("light", palette.polarity === "light");

  // Sync <meta name="color-scheme"> and <meta name="theme-color">
  let csMeta = document.querySelector<HTMLMetaElement>(
    'meta[name="color-scheme"]'
  );
  if (!csMeta && document.head) {
    csMeta = document.createElement("meta");
    csMeta.name = "color-scheme";
    document.head.appendChild(csMeta);
  }
  if (csMeta) {
    csMeta.content = palette.colorSchemeMeta;
  }

  const tcMeta = document.querySelector<HTMLMetaElement>(
    'meta[name="theme-color"]'
  );
  if (tcMeta) {
    tcMeta.content = palette.themeColorMetaHex;
  }

  // Clear previous custom inline properties before applying new mode
  for (const prop of MANAGED_CUSTOM_CSS_VARS) {
    root.style.removeProperty(prop);
  }

  if (palette.mode === "custom") {
    for (const [prop, val] of Object.entries(palette.cssVariables)) {
      root.style.setProperty(prop, val);
    }
  }
}

function readStoredThemeFromLocalStorage(): StoredPioneerThemeState {
  if (typeof window === "undefined") return DEFAULT_PIONEER_THEME_STATE;
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (!raw) return DEFAULT_PIONEER_THEME_STATE;
    return sanitizeStoredPioneerThemeState(JSON.parse(raw));
  } catch {
    return DEFAULT_PIONEER_THEME_STATE;
  }
}

function writeThemeToLocalStorage(
  state: StoredPioneerThemeState,
  palette: ResolvedThemePalette
): void {
  if (typeof window === "undefined") return;
  try {
    if (state.mode === "default") {
      window.localStorage.removeItem(THEME_STORAGE_KEY);
      return;
    }
    // Store resolved cssVariables alongside config so <head> inline script prevents FOUC in < 0.2ms
    window.localStorage.setItem(
      THEME_STORAGE_KEY,
      JSON.stringify({
        ...state,
        resolvedPolarity: palette.polarity,
        resolvedThemeColor: palette.themeColorMetaHex,
        resolvedCssVars:
          state.mode === "custom" ? palette.cssVariables : undefined,
      })
    );
  } catch {
    // Ignore private-mode storage quota errors; in-memory theme still applies cleanly
  }
}

export interface ThemeContextValue {
  themeState: StoredPioneerThemeState;
  palette: ResolvedThemePalette;
  setThemeMode: (mode: PioneerThemeMode) => void;
  applyCustomPreset: (
    presetId: Exclude<CustomThemePresetId, "CUSTOM_USER">
  ) => void;
  updateCustomTheme: (patch: Partial<PioneerCustomThemeConfig>) => void;
  resetToDefaultTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  themeState: DEFAULT_PIONEER_THEME_STATE,
  palette: resolvePioneerThemePalette(DEFAULT_PIONEER_THEME_STATE),
  setThemeMode: () => {},
  applyCustomPreset: () => {},
  updateCustomTheme: () => {},
  resetToDefaultTheme: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [themeState, setThemeState] = useState<StoredPioneerThemeState>(
    DEFAULT_PIONEER_THEME_STATE
  );

  const palette = useMemo(
    () => resolvePioneerThemePalette(themeState),
    [themeState]
  );

  // Hydrate from localStorage on mount + sync cross-tab updates via `storage` event
  useEffect(() => {
    const initial = readStoredThemeFromLocalStorage();
    setThemeState(initial);
    applyResolvedThemeToDom(resolvePioneerThemePalette(initial));

    const handleStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY || e.key === null) {
        const next = readStoredThemeFromLocalStorage();
        setThemeState(next);
        applyResolvedThemeToDom(resolvePioneerThemePalette(next));
      }
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  const commitNextState = useCallback((next: StoredPioneerThemeState) => {
    const clean = sanitizeStoredPioneerThemeState(next);
    const nextPalette = resolvePioneerThemePalette(clean);
    setThemeState(clean);
    applyResolvedThemeToDom(nextPalette);
    writeThemeToLocalStorage(clean, nextPalette);
  }, []);

  const setThemeMode = useCallback(
    (mode: PioneerThemeMode) => {
      commitNextState({
        ...themeState,
        mode,
      });
    },
    [commitNextState, themeState]
  );

  const applyCustomPreset = useCallback(
    (presetId: Exclude<CustomThemePresetId, "CUSTOM_USER">) => {
      const found = CURATED_CUSTOM_PRESETS.find((p) => p.id === presetId);
      if (!found) return;
      commitNextState({
        version: 1,
        mode: "custom",
        custom: found.config,
      });
    },
    [commitNextState]
  );

  const updateCustomTheme = useCallback(
    (patch: Partial<PioneerCustomThemeConfig>) => {
      const nextSurface: CustomSurfaceBaseId =
        patch.surfaceBase ?? themeState.custom.surfaceBase;
      const nextBorder: BorderCrispness =
        patch.borderCrispness ?? themeState.custom.borderCrispness;
      const nextAccent = patch.accentHex ?? themeState.custom.accentHex;
      commitNextState({
        version: 1,
        mode: "custom",
        custom: {
          presetId: patch.presetId ?? "CUSTOM_USER",
          surfaceBase: nextSurface,
          accentHex: nextAccent,
          borderCrispness: nextBorder,
        },
      });
    },
    [commitNextState, themeState.custom]
  );

  const resetToDefaultTheme = useCallback(() => {
    commitNextState(DEFAULT_PIONEER_THEME_STATE);
  }, [commitNextState]);

  const ctxValue = useMemo<ThemeContextValue>(
    () => ({
      themeState,
      palette,
      setThemeMode,
      applyCustomPreset,
      updateCustomTheme,
      resetToDefaultTheme,
    }),
    [
      themeState,
      palette,
      setThemeMode,
      applyCustomPreset,
      updateCustomTheme,
      resetToDefaultTheme,
    ]
  );

  return (
    <ThemeContext.Provider value={ctxValue}>{children}</ThemeContext.Provider>
  );
}

export function usePioneerTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
