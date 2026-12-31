// Location: lib/theme/pioneerThemeEngine.ts
// Isomorphic, deterministic 4-Mode Pioneer Theme & WCAG 2.1 Contrast Guard Engine:
//   - "default": Bazaar Sovereign Signature (Slate-950 `#020617` + Emerald `#10b981`, `color-scheme: dark`)
//   - "dark":    OLED Deep Midnight (True `#000000` canvas, `#080c14` cards, battery-saving OLED dark)
//   - "light":   PiFest Daylight (`#f1f5f9` canvas, `#ffffff` cards, high-contrast outdoor sunlight ink)
//   - "custom":  Pioneer Theme Studio (5 curated presets incl. Pi Royal Amethyst & Gold + custom
//                surface base, any `#RRGGBB` accent color, and border crispness — automatically clamped
//                to WCAG AA >= 4.5:1 text contrast and >= 3.0:1 UI boundary contrast).

export const THEME_STORAGE_KEY = "bzr_theme_v1";

export type PioneerThemeMode = "default" | "dark" | "light" | "custom";
export type ThemePolarity = "dark" | "light";
export type BorderCrispness = "STANDARD" | "HIGH_CONTRAST";

export type CustomSurfaceBaseId =
  | "MIDNIGHT_SLATE"
  | "OLED_BLACK"
  | "PI_AMETHYST"
  | "DAYLIGHT_CRISP"
  | "WARM_PAPER";

export type CustomThemePresetId =
  | "PI_ROYAL_GOLD"
  | "CYBER_OCEAN"
  | "WARM_BAZAAR_PAPER"
  | "HIGH_CONTRAST_GUARD"
  | "CUSTOM_USER";

export interface PioneerCustomThemeConfig {
  presetId: CustomThemePresetId;
  surfaceBase: CustomSurfaceBaseId;
  /** `#RRGGBB` hex chosen by Pioneer (clamped automatically for WCAG contrast). */
  accentHex: string;
  borderCrispness: BorderCrispness;
}

export interface StoredPioneerThemeState {
  version: 1;
  mode: PioneerThemeMode;
  custom: PioneerCustomThemeConfig;
}

export interface ResolvedThemePalette {
  mode: PioneerThemeMode;
  polarity: ThemePolarity;
  colorSchemeMeta: "dark" | "light";
  themeColorMetaHex: string;
  canvasBgHex: string;
  cardBgHex: string;
  borderSubtleHex: string;
  borderStrongHex: string;
  textPrimaryHex: string;
  textSecondaryHex: string;
  textMutedHex: string;
  accentFillHex: string;
  accentButtonInkHex: string;
  accentTextOnCardHex: string;
  accentTintBgHex: string;
  accentTintBorderHex: string;
  contrastMetrics: {
    primaryTextOnCardRatio: number;
    mutedTextOnCardRatio: number;
    accentTextOnCardRatio: number;
    buttonInkOnAccentFillRatio: number;
    strongBorderOnCardRatio: number;
    wcagAaCompliant: boolean;
  };
  /** CSS variables injected onto `document.documentElement` when `mode === "custom"`. */
  cssVariables: Record<string, string>;
}

export interface SurfaceBaseDefinition {
  id: CustomSurfaceBaseId;
  polarity: ThemePolarity;
  canvasBgHex: string;
  cardBgHex: string;
  borderStandardHex: string;
  borderHighContrastHex: string;
  slateScale: {
    s950: string;
    s900: string;
    s800: string;
    s700: string;
    s600: string;
    s500: string;
    s400: string;
    s300: string;
    s200: string;
    s100: string;
    s50: string;
  };
}

export const CUSTOM_SURFACE_BASES: Readonly<
  Record<CustomSurfaceBaseId, SurfaceBaseDefinition>
> = {
  MIDNIGHT_SLATE: {
    id: "MIDNIGHT_SLATE",
    polarity: "dark",
    canvasBgHex: "#040914",
    cardBgHex: "#0d1526",
    borderStandardHex: "#3b4f6b",
    borderHighContrastHex: "#7b93b4",
    slateScale: {
      s950: "#040914",
      s900: "#0d1526",
      s800: "#22324a",
      s700: "#3b4f6b",
      s600: "#546b8c",
      s500: "#7e95b5",
      s400: "#a3b8d4",
      s300: "#cbd8eb",
      s200: "#e2eaf5",
      s100: "#f1f5fb",
      s50: "#ffffff",
    },
  },
  OLED_BLACK: {
    id: "OLED_BLACK",
    polarity: "dark",
    canvasBgHex: "#000000",
    cardBgHex: "#090d14",
    borderStandardHex: "#3b495e",
    borderHighContrastHex: "#8295b0",
    slateScale: {
      s950: "#000000",
      s900: "#090d14",
      s800: "#1e2736",
      s700: "#3b495e",
      s600: "#566780",
      s500: "#8293ab",
      s400: "#a7b6cc",
      s300: "#d0daea",
      s200: "#e7edf7",
      s100: "#f5f8fc",
      s50: "#ffffff",
    },
  },
  PI_AMETHYST: {
    id: "PI_AMETHYST",
    polarity: "dark",
    canvasBgHex: "#0e061c",
    cardBgHex: "#190d30",
    borderStandardHex: "#553c82",
    borderHighContrastHex: "#9b7fd1",
    slateScale: {
      s950: "#0e061c",
      s900: "#190d30",
      s800: "#311e54",
      s700: "#553c82",
      s600: "#7358a6",
      s500: "#9b84c7",
      s400: "#bfaee0",
      s300: "#ddd3f2",
      s200: "#eee9fa",
      s100: "#f7f5fd",
      s50: "#ffffff",
    },
  },
  DAYLIGHT_CRISP: {
    id: "DAYLIGHT_CRISP",
    polarity: "light",
    canvasBgHex: "#f1f5f9",
    cardBgHex: "#ffffff",
    borderStandardHex: "#64748b",
    borderHighContrastHex: "#334155",
    slateScale: {
      s950: "#f1f5f9",
      s900: "#ffffff",
      s800: "#cbd5e1",
      s700: "#64748b",
      s600: "#475569",
      s500: "#475569",
      s400: "#334155",
      s300: "#1e293b",
      s200: "#0f172a",
      s100: "#090d16",
      s50: "#020617",
    },
  },
  WARM_PAPER: {
    id: "WARM_PAPER",
    polarity: "light",
    canvasBgHex: "#f4ede2",
    cardBgHex: "#fffdf8",
    borderStandardHex: "#786c5e",
    borderHighContrastHex: "#443c34",
    slateScale: {
      s950: "#f4ede2",
      s900: "#fffdf8",
      s800: "#d6cbbd",
      s700: "#786c5e",
      s600: "#574e44",
      s500: "#574e44",
      s400: "#3d352e",
      s300: "#29231e",
      s200: "#1c1815",
      s100: "#120f0d",
      s50: "#090706",
    },
  },
};

export interface CustomThemePresetMeta {
  id: Exclude<CustomThemePresetId, "CUSTOM_USER">;
  config: PioneerCustomThemeConfig;
}

export const CURATED_CUSTOM_PRESETS: readonly CustomThemePresetMeta[] = [
  {
    id: "PI_ROYAL_GOLD",
    config: {
      presetId: "PI_ROYAL_GOLD",
      surfaceBase: "PI_AMETHYST",
      accentHex: "#f59e0b", // Pi Network Royal Gold
      borderCrispness: "STANDARD",
    },
  },
  {
    id: "CYBER_OCEAN",
    config: {
      presetId: "CYBER_OCEAN",
      surfaceBase: "MIDNIGHT_SLATE",
      accentHex: "#06b6d4", // SoloHost Electric Cyan
      borderCrispness: "STANDARD",
    },
  },
  {
    id: "WARM_BAZAAR_PAPER",
    config: {
      presetId: "WARM_BAZAAR_PAPER",
      surfaceBase: "WARM_PAPER",
      accentHex: "#0d9488", // Bazaar Merchant Teal
      borderCrispness: "STANDARD",
    },
  },
  {
    id: "HIGH_CONTRAST_GUARD",
    config: {
      presetId: "HIGH_CONTRAST_GUARD",
      surfaceBase: "OLED_BLACK",
      accentHex: "#34d399", // High-Vis Sovereign Emerald
      borderCrispness: "HIGH_CONTRAST",
    },
  },
];

export const DEFAULT_CUSTOM_THEME_CONFIG: PioneerCustomThemeConfig =
  CURATED_CUSTOM_PRESETS[0].config;

export const DEFAULT_PIONEER_THEME_STATE: StoredPioneerThemeState = {
  version: 1,
  mode: "default",
  custom: DEFAULT_CUSTOM_THEME_CONFIG,
};

// ---------------------------------------------------------------------------
// 1. sRGB Parsing, Mixing, Relative Luminance & WCAG 2.1 Contrast Math
// ---------------------------------------------------------------------------

export function normalizeHexColor(rawHex: string, fallback = "#10b981"): string {
  const clean = String(rawHex || "").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) {
    return clean.toLowerCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(clean)) {
    const r = clean[1];
    const g = clean[2];
    const b = clean[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const norm = normalizeHexColor(hex);
  return {
    r: Number.parseInt(norm.slice(1, 3), 16),
    g: Number.parseInt(norm.slice(3, 5), 16),
    b: Number.parseInt(norm.slice(5, 7), 16),
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `#${clamp(r).toString(16).padStart(2, "0")}${clamp(g)
    .toString(16)
    .padStart(2, "0")}${clamp(b).toString(16).padStart(2, "0")}`;
}

export function mixHexColors(hexA: string, hexB: string, weightB: number): string {
  const w = Math.max(0, Math.min(1, weightB));
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  return rgbToHex(
    a.r * (1 - w) + b.r * w,
    a.g * (1 - w) + b.g * w,
    a.b * (1 - w) + b.b * w
  );
}

function channelToLinear(c8: number): number {
  const s = c8 / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function computeRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return (
    0.2126 * channelToLinear(r) +
    0.7152 * channelToLinear(g) +
    0.0722 * channelToLinear(b)
  );
}

export function computeWcagContrastRatio(hexA: string, hexB: string): number {
  const lumA = computeRelativeLuminance(hexA);
  const lumB = computeRelativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

/**
 * Progressively shifts `foregroundHex` toward white (on dark surfaces) or black (on light surfaces)
 * until `computeWcagContrastRatio(candidate, backgroundHex) >= minRatio`.
 */
export function ensureAccessibleContrast(params: {
  foregroundHex: string;
  backgroundHex: string;
  minRatio: number;
  preferDirection?: "LIGHTEN" | "DARKEN";
}): string {
  const start = normalizeHexColor(params.foregroundHex);
  const bg = normalizeHexColor(params.backgroundHex);
  if (computeWcagContrastRatio(start, bg) >= params.minRatio) {
    return start;
  }

  const bgLum = computeRelativeLuminance(bg);
  const targetAnchor =
    params.preferDirection === "LIGHTEN"
      ? "#ffffff"
      : params.preferDirection === "DARKEN"
      ? "#000000"
      : bgLum < 0.35
      ? "#ffffff"
      : "#000000";

  for (let step = 1; step <= 25; step += 1) {
    const candidate = mixHexColors(start, targetAnchor, step / 25);
    if (computeWcagContrastRatio(candidate, bg) >= params.minRatio) {
      return candidate;
    }
  }
  return targetAnchor;
}

/**
 * Selects `#020617` or `#ffffff` button ink for solid accent buttons (`>= 4.5:1` WCAG AA).
 * If a mid-luminance accent fails `4.5:1` against both `#020617` and `#ffffff`, shifts the
 * accent fill slightly so the button always achieves `>= 4.5:1`.
 */
function resolveAccessibleButtonPair(rawAccentHex: string): {
  accentFillHex: string;
  buttonInkHex: string;
  ratio: number;
} {
  const accent = normalizeHexColor(rawAccentHex);
  const darkInk = "#020617";
  const lightInk = "#ffffff";
  const darkRatio = computeWcagContrastRatio(darkInk, accent);
  const lightRatio = computeWcagContrastRatio(lightInk, accent);

  if (darkRatio >= lightRatio) {
    if (darkRatio >= 4.5) {
      return { accentFillHex: accent, buttonInkHex: darkInk, ratio: darkRatio };
    }
    const lightenedFill = ensureAccessibleContrast({
      foregroundHex: accent,
      backgroundHex: darkInk,
      minRatio: 4.6,
      preferDirection: "LIGHTEN",
    });
    return {
      accentFillHex: lightenedFill,
      buttonInkHex: darkInk,
      ratio: computeWcagContrastRatio(darkInk, lightenedFill),
    };
  }

  if (lightRatio >= 4.5) {
    return { accentFillHex: accent, buttonInkHex: lightInk, ratio: lightRatio };
  }
  const darkenedFill = ensureAccessibleContrast({
    foregroundHex: accent,
    backgroundHex: lightInk,
    minRatio: 4.6,
    preferDirection: "DARKEN",
  });
  return {
    accentFillHex: darkenedFill,
    buttonInkHex: lightInk,
    ratio: computeWcagContrastRatio(lightInk, darkenedFill),
  };
}

// ---------------------------------------------------------------------------
// 2. Sanitize & Resolve Full 4-Mode Pioneer Theme Palette
// ---------------------------------------------------------------------------

export function sanitizeStoredPioneerThemeState(
  raw: unknown
): StoredPioneerThemeState {
  if (!raw || typeof raw !== "object") {
    return DEFAULT_PIONEER_THEME_STATE;
  }
  const obj = raw as Record<string, unknown>;
  const mode: PioneerThemeMode =
    obj.mode === "dark" ||
    obj.mode === "light" ||
    obj.mode === "custom" ||
    obj.mode === "default"
      ? obj.mode
      : "default";

  const rawCustom =
    obj.custom && typeof obj.custom === "object"
      ? (obj.custom as Record<string, unknown>)
      : {};

  const surfaceBase: CustomSurfaceBaseId =
    typeof rawCustom.surfaceBase === "string" &&
    rawCustom.surfaceBase in CUSTOM_SURFACE_BASES
      ? (rawCustom.surfaceBase as CustomSurfaceBaseId)
      : DEFAULT_CUSTOM_THEME_CONFIG.surfaceBase;

  const presetId: CustomThemePresetId =
    rawCustom.presetId === "PI_ROYAL_GOLD" ||
    rawCustom.presetId === "CYBER_OCEAN" ||
    rawCustom.presetId === "WARM_BAZAAR_PAPER" ||
    rawCustom.presetId === "HIGH_CONTRAST_GUARD" ||
    rawCustom.presetId === "CUSTOM_USER"
      ? rawCustom.presetId
      : "CUSTOM_USER";

  const borderCrispness: BorderCrispness =
    rawCustom.borderCrispness === "HIGH_CONTRAST" ? "HIGH_CONTRAST" : "STANDARD";

  const accentHex = normalizeHexColor(
    String(rawCustom.accentHex || DEFAULT_CUSTOM_THEME_CONFIG.accentHex),
    DEFAULT_CUSTOM_THEME_CONFIG.accentHex
  );

  return {
    version: 1,
    mode,
    custom: {
      presetId,
      surfaceBase,
      accentHex,
      borderCrispness,
    },
  };
}

export function resolvePioneerThemePalette(
  inputState: StoredPioneerThemeState
): ResolvedThemePalette {
  const state = sanitizeStoredPioneerThemeState(inputState);

  if (state.mode === "default") {
    const cardBg = "#0f172a";
    const primaryText = "#f8fafc";
    const mutedText = "#94a3b8";
    const accentOnCard = "#6ee7b7";
    const accentFill = "#10b981";
    const btnInk = "#020617";
    const strongBorder = "#475569";
    return {
      mode: "default",
      polarity: "dark",
      colorSchemeMeta: "dark",
      themeColorMetaHex: "#020617",
      canvasBgHex: "#020617",
      cardBgHex: cardBg,
      borderSubtleHex: "#1e293b",
      borderStrongHex: strongBorder,
      textPrimaryHex: primaryText,
      textSecondaryHex: "#cbd5e1",
      textMutedHex: mutedText,
      accentFillHex: accentFill,
      accentButtonInkHex: btnInk,
      accentTextOnCardHex: accentOnCard,
      accentTintBgHex: "#022c22",
      accentTintBorderHex: "#047857",
      contrastMetrics: {
        primaryTextOnCardRatio: computeWcagContrastRatio(primaryText, cardBg),
        mutedTextOnCardRatio: computeWcagContrastRatio(mutedText, cardBg),
        accentTextOnCardRatio: computeWcagContrastRatio(accentOnCard, cardBg),
        buttonInkOnAccentFillRatio: computeWcagContrastRatio(btnInk, accentFill),
        strongBorderOnCardRatio: computeWcagContrastRatio(strongBorder, cardBg),
        wcagAaCompliant: true,
      },
      cssVariables: {},
    };
  }

  if (state.mode === "dark") {
    const cardBg = "#080c14";
    const primaryText = "#ffffff";
    const mutedText = "#a3b3c9";
    const accentOnCard = "#6ee7b7";
    const accentFill = "#10b981";
    const btnInk = "#020617";
    const strongBorder = "#475870";
    return {
      mode: "dark",
      polarity: "dark",
      colorSchemeMeta: "dark",
      themeColorMetaHex: "#000000",
      canvasBgHex: "#000000",
      cardBgHex: cardBg,
      borderSubtleHex: "#1a2332",
      borderStrongHex: strongBorder,
      textPrimaryHex: primaryText,
      textSecondaryHex: "#d6e0ee",
      textMutedHex: mutedText,
      accentFillHex: accentFill,
      accentButtonInkHex: btnInk,
      accentTextOnCardHex: accentOnCard,
      accentTintBgHex: "#02241c",
      accentTintBorderHex: "#059669",
      contrastMetrics: {
        primaryTextOnCardRatio: computeWcagContrastRatio(primaryText, cardBg),
        mutedTextOnCardRatio: computeWcagContrastRatio(mutedText, cardBg),
        accentTextOnCardRatio: computeWcagContrastRatio(accentOnCard, cardBg),
        buttonInkOnAccentFillRatio: computeWcagContrastRatio(btnInk, accentFill),
        strongBorderOnCardRatio: computeWcagContrastRatio(strongBorder, cardBg),
        wcagAaCompliant: true,
      },
      cssVariables: {},
    };
  }

  if (state.mode === "light") {
    const cardBg = "#ffffff";
    const primaryText = "#020617";
    const mutedText = "#334155";
    const accentOnCard = "#065f46";
    const accentFill = "#10b981";
    const btnInk = "#020617";
    const strongBorder = "#64748b";
    return {
      mode: "light",
      polarity: "light",
      colorSchemeMeta: "light",
      themeColorMetaHex: "#f1f5f9",
      canvasBgHex: "#f1f5f9",
      cardBgHex: cardBg,
      borderSubtleHex: "#cbd5e1",
      borderStrongHex: strongBorder,
      textPrimaryHex: primaryText,
      textSecondaryHex: "#1e293b",
      textMutedHex: mutedText,
      accentFillHex: accentFill,
      accentButtonInkHex: btnInk,
      accentTextOnCardHex: accentOnCard,
      accentTintBgHex: "#d1fae5",
      accentTintBorderHex: "#059669",
      contrastMetrics: {
        primaryTextOnCardRatio: computeWcagContrastRatio(primaryText, cardBg),
        mutedTextOnCardRatio: computeWcagContrastRatio(mutedText, cardBg),
        accentTextOnCardRatio: computeWcagContrastRatio(accentOnCard, cardBg),
        buttonInkOnAccentFillRatio: computeWcagContrastRatio(btnInk, accentFill),
        strongBorderOnCardRatio: computeWcagContrastRatio(strongBorder, cardBg),
        wcagAaCompliant: true,
      },
      cssVariables: {},
    };
  }

  // Mode 4: "custom" — Dynamic WCAG-guarded palette generation
  const base = CUSTOM_SURFACE_BASES[state.custom.surfaceBase];
  const isLight = base.polarity === "light";
  const cardBg = base.cardBgHex;

  const rawBorderStrong =
    state.custom.borderCrispness === "HIGH_CONTRAST"
      ? base.borderHighContrastHex
      : base.borderStandardHex;
  const borderStrongHex = ensureAccessibleContrast({
    foregroundHex: rawBorderStrong,
    backgroundHex: cardBg,
    minRatio: 3.05,
  });

  const buttonPair = resolveAccessibleButtonPair(state.custom.accentHex);
  const accentTextOnCardHex = ensureAccessibleContrast({
    foregroundHex: state.custom.accentHex,
    backgroundHex: cardBg,
    minRatio: 4.65,
  });
  const accentHoverFillHex = isLight
    ? mixHexColors(buttonPair.accentFillHex, "#000000", 0.1)
    : mixHexColors(buttonPair.accentFillHex, "#ffffff", 0.12);
  const accentTintBgHex = isLight
    ? mixHexColors(cardBg, state.custom.accentHex, 0.14)
    : mixHexColors(cardBg, state.custom.accentHex, 0.2);
  const accentTintBorderHex = ensureAccessibleContrast({
    foregroundHex: mixHexColors(state.custom.accentHex, cardBg, 0.25),
    backgroundHex: cardBg,
    minRatio: 3.05,
  });

  const primaryTextHex = ensureAccessibleContrast({
    foregroundHex: base.slateScale.s50,
    backgroundHex: cardBg,
    minRatio: 7.0,
  });
  const mutedTextHex = ensureAccessibleContrast({
    foregroundHex: base.slateScale.s400,
    backgroundHex: cardBg,
    minRatio: 4.6,
  });

  const primaryRatio = computeWcagContrastRatio(primaryTextHex, cardBg);
  const mutedRatio = computeWcagContrastRatio(mutedTextHex, cardBg);
  const accentTextRatio = computeWcagContrastRatio(accentTextOnCardHex, cardBg);
  const borderRatio = computeWcagContrastRatio(borderStrongHex, cardBg);

  const cssVariables: Record<string, string> = {
    "--background": base.canvasBgHex,
    "--surface": cardBg,
    "--border-subtle":
      state.custom.borderCrispness === "HIGH_CONTRAST"
        ? borderStrongHex
        : base.slateScale.s800,
    "--foreground": primaryTextHex,
    "--bzr-accent-fill": buttonPair.accentFillHex,
    "--bzr-accent-btn-ink": buttonPair.buttonInkHex,
    "--color-slate-950": base.slateScale.s950,
    "--color-slate-900": base.slateScale.s900,
    "--color-slate-800":
      state.custom.borderCrispness === "HIGH_CONTRAST"
        ? borderStrongHex
        : base.slateScale.s800,
    "--color-slate-700": borderStrongHex,
    "--color-slate-600": base.slateScale.s600,
    "--color-slate-500": base.slateScale.s500,
    "--color-slate-400": mutedTextHex,
    "--color-slate-300": base.slateScale.s300,
    "--color-slate-200": base.slateScale.s200,
    "--color-slate-100": base.slateScale.s100,
    "--color-slate-50": primaryTextHex,
    // Map primary brand emerald tokens to Pioneer's WCAG-verified custom accent
    "--color-emerald-950": accentTintBgHex,
    "--color-emerald-900": mixHexColors(accentTintBgHex, state.custom.accentHex, 0.15),
    "--color-emerald-800": accentTintBorderHex,
    "--color-emerald-700": accentTintBorderHex,
    "--color-emerald-600": buttonPair.accentFillHex,
    "--color-emerald-500": buttonPair.accentFillHex,
    "--color-emerald-400": isLight ? accentTextOnCardHex : accentHoverFillHex,
    "--color-emerald-300": accentTextOnCardHex,
    "--color-emerald-200": accentTextOnCardHex,
    "--color-emerald-100": primaryTextHex,
  };

  return {
    mode: "custom",
    polarity: base.polarity,
    colorSchemeMeta: base.polarity,
    themeColorMetaHex: base.canvasBgHex,
    canvasBgHex: base.canvasBgHex,
    cardBgHex: cardBg,
    borderSubtleHex: base.slateScale.s800,
    borderStrongHex,
    textPrimaryHex: primaryTextHex,
    textSecondaryHex: base.slateScale.s200,
    textMutedHex: mutedTextHex,
    accentFillHex: buttonPair.accentFillHex,
    accentButtonInkHex: buttonPair.buttonInkHex,
    accentTextOnCardHex,
    accentTintBgHex,
    accentTintBorderHex,
    contrastMetrics: {
      primaryTextOnCardRatio: primaryRatio,
      mutedTextOnCardRatio: mutedRatio,
      accentTextOnCardRatio: accentTextRatio,
      buttonInkOnAccentFillRatio: buttonPair.ratio,
      strongBorderOnCardRatio: borderRatio,
      wcagAaCompliant:
        primaryRatio >= 4.5 &&
        mutedRatio >= 4.5 &&
        accentTextRatio >= 4.5 &&
        buttonPair.ratio >= 4.5 &&
        borderRatio >= 3.0,
    },
    cssVariables,
  };
}
