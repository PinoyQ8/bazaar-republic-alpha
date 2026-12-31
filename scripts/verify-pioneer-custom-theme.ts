// Location: scripts/verify-pioneer-custom-theme.ts
// Deterministic offline CI Invariant Suite #23 for Pioneer 4-Mode Custom Theme Engine:
//   1. `default` (Bazaar Sovereign), `dark` (OLED Midnight), `light` (PiFest Daylight) & `custom` modes
//   2. All 4 curated Pioneer presets (`PI_ROYAL_GOLD`, `CYBER_OCEAN`, `WARM_BAZAAR_PAPER`, `HIGH_CONTRAST_GUARD`)
//   3. 50/50 adversarial `#RRGGBB` user color picks (black-on-black, white-on-white, mid-gray, neon yellow)
//      automatically clamped to WCAG 2.1 AA (`>= 4.5:1` text/button contrast, `>= 3.0:1` UI boundary contrast)
//   4. Malformed storage sanitization + zero-FOUC `<head>` bootstrap & UI surface wiring checks

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  CURATED_CUSTOM_PRESETS,
  CUSTOM_SURFACE_BASES,
  DEFAULT_PIONEER_THEME_STATE,
  THEME_STORAGE_KEY,
  computeWcagContrastRatio,
  resolvePioneerThemePalette,
  sanitizeStoredPioneerThemeState,
  type CustomSurfaceBaseId,
} from "../lib/theme/pioneerThemeEngine";

function run() {
  console.log("Verifying Pioneer 4-Mode Theme & WCAG AA Auto-Contrast Invariants...");

  // 1. Canonical WCAG 2.1 contrast reference sanity (Black vs White === 21:1)
  assert.equal(computeWcagContrastRatio("#000000", "#ffffff"), 21);
  assert.equal(computeWcagContrastRatio("#ffffff", "#ffffff"), 1);

  // 2. Built-in modes: default, dark, light
  const defPal = resolvePioneerThemePalette({
    ...DEFAULT_PIONEER_THEME_STATE,
    mode: "default",
  });
  assert.equal(defPal.polarity, "dark");
  assert.equal(defPal.canvasBgHex, "#020617");
  assert.equal(defPal.contrastMetrics.wcagAaCompliant, true);

  const darkPal = resolvePioneerThemePalette({
    ...DEFAULT_PIONEER_THEME_STATE,
    mode: "dark",
  });
  assert.equal(darkPal.polarity, "dark");
  assert.equal(darkPal.canvasBgHex, "#000000");
  assert.equal(darkPal.contrastMetrics.wcagAaCompliant, true);

  const lightPal = resolvePioneerThemePalette({
    ...DEFAULT_PIONEER_THEME_STATE,
    mode: "light",
  });
  assert.equal(lightPal.polarity, "light");
  assert.equal(lightPal.colorSchemeMeta, "light");
  assert.equal(lightPal.contrastMetrics.wcagAaCompliant, true);
  assert.ok(lightPal.contrastMetrics.primaryTextOnCardRatio >= 15);

  // 3. Curated Pioneer Presets
  for (const preset of CURATED_CUSTOM_PRESETS) {
    const pal = resolvePioneerThemePalette({
      version: 1,
      mode: "custom",
      custom: preset.config,
    });
    assert.equal(
      pal.contrastMetrics.wcagAaCompliant,
      true,
      `Preset ${preset.id} must satisfy WCAG AA`
    );
    assert.ok(
      Object.keys(pal.cssVariables).length >= 25,
      `Preset ${preset.id} must emit full Tailwind v4 custom properties`
    );
  }

  // 4. 50/50 Adversarial Accent Color x Surface Base Fuzzing
  const adversarialAccents = [
    "#000000", // Pure black (worst case on OLED_BLACK)
    "#ffffff", // Pure white (worst case on DAYLIGHT_CRISP)
    "#777777", // Mid-luminance gray (hardest against both black and white button ink)
    "#808080",
    "#ffff00", // Bright yellow on white
    "#190d30", // Exact match of PI_AMETHYST card background!
    "#0d1526", // Exact match of MIDNIGHT_SLATE card background!
    "#fffdf8", // Exact match of WARM_PAPER card background!
    "#f59e0b",
    "#ec4899",
  ];
  const bases = Object.keys(CUSTOM_SURFACE_BASES) as CustomSurfaceBaseId[];

  let trials = 0;
  for (const surfaceBase of bases) {
    for (const accentHex of adversarialAccents) {
      const pal = resolvePioneerThemePalette({
        version: 1,
        mode: "custom",
        custom: {
          presetId: "CUSTOM_USER",
          surfaceBase,
          accentHex,
          borderCrispness: trials % 2 === 0 ? "STANDARD" : "HIGH_CONTRAST",
        },
      });
      assert.equal(
        pal.contrastMetrics.wcagAaCompliant,
        true,
        `WCAG AA guard failed on (${surfaceBase}, ${accentHex}): ${JSON.stringify(
          pal.contrastMetrics
        )}`
      );
      assert.ok(pal.contrastMetrics.accentTextOnCardRatio >= 4.5);
      assert.ok(pal.contrastMetrics.buttonInkOnAccentFillRatio >= 4.5);
      assert.ok(pal.contrastMetrics.strongBorderOnCardRatio >= 3.0);
      trials += 1;
    }
  }
  assert.equal(trials, 50);

  // 5. Corrupted storage sanitization falls back safely to Sovereign Default
  const fallback = sanitizeStoredPioneerThemeState({
    mode: "invalid_mode",
    custom: { surfaceBase: "UNKNOWN", accentHex: "not-a-color" },
  });
  assert.equal(fallback.mode, "default");
  assert.equal(fallback.custom.surfaceBase, "PI_AMETHYST");
  assert.equal(fallback.custom.accentHex, "#f59e0b");

  // 6. Static wiring checks across layout, globals.css, Nav, Menu, and POS
  const root = process.cwd();
  const layoutSrc = fs.readFileSync(path.join(root, "app/layout.tsx"), "utf8");
  assert.ok(layoutSrc.includes('name="color-scheme"'));
  assert.ok(layoutSrc.includes(THEME_STORAGE_KEY));
  assert.ok(layoutSrc.includes("ThemeProvider"));

  const cssSrc = fs.readFileSync(path.join(root, "app/globals.css"), "utf8");
  assert.ok(cssSrc.includes('html[data-bzr-theme="dark"]'));
  assert.ok(cssSrc.includes('html[data-bzr-theme="light"]'));
  assert.ok(cssSrc.includes('html[data-bzr-polarity="light"]'));
  assert.ok(cssSrc.includes("@media (forced-colors: active)"));
  assert.ok(cssSrc.includes("@media print"));

  for (const wiredFile of [
    "components/MeshMobileNav.tsx",
    "components/MenuConsole.tsx",
    "components/pos/PosShell.tsx",
    "app/pos/settings/page.tsx",
  ]) {
    const content = fs.readFileSync(path.join(root, wiredFile), "utf8");
    assert.ok(
      content.includes("PioneerThemeSwitcher"),
      `${wiredFile} must mount PioneerThemeSwitcher`
    );
  }

  console.log(
    `[PASS] Pioneer 4-Mode Custom Theme Suite #23 verified (Default/Dark/Light/Custom, 4 presets, ${trials}/50 adversarial WCAG AA contrast trials, zero-FOUC bootstrap & POS/Menu/Nav wiring).`
  );
}

run();
