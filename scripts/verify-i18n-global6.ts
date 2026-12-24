/**
 * Verifies complete key parity, non-empty strings, and RTL metadata across all Global 6 locales.
 * Run with: npx tsx scripts/verify-i18n-global6.ts
 */
import assert from "node:assert/strict";
import {
  SUPPORTED_LOCALES,
  TRANSLATIONS,
  detectBrowserLocale,
  getLocaleMeta,
  translateKey,
  type TranslationKey,
} from "../lib/i18n/translations";

async function main() {
  console.log("=== GLOBAL 6 I18N PARITY VERIFICATION ===");
  assert.equal(SUPPORTED_LOCALES.length, 6, "Expected exactly 6 supported locales");

  const enKeys = Object.keys(TRANSLATIONS.en) as TranslationKey[];
  assert.ok(enKeys.length >= 50, `Expected >= 50 keys, got ${enKeys.length}`);

  for (const locale of SUPPORTED_LOCALES) {
    const dict = TRANSLATIONS[locale.code];
    assert.ok(dict, `Missing dictionary for ${locale.code}`);
    const keys = Object.keys(dict);
    assert.equal(
      keys.length,
      enKeys.length,
      `Key count mismatch for ${locale.code}: ${keys.length} vs ${enKeys.length}`
    );

    for (const k of enKeys) {
      const val = translateKey(locale.code, k);
      assert.ok(
        typeof val === "string" && val.trim().length > 0,
        `Empty translation for ${locale.code}.${k}`
      );
    }

    const meta = getLocaleMeta(locale.code);
    assert.equal(meta.dir, locale.code === "ar" ? "rtl" : "ltr");
    console.log(
      `  [PASS] ${locale.shortLabel} (${locale.nativeName}, ${meta.dir.toUpperCase()}) · ${keys.length} keys`
    );
  }

  // Verify phone/browser BCP-47 auto-detection mapping
  assert.equal(detectBrowserLocale(["fil-PH", "en-US"]), "tl");
  assert.equal(detectBrowserLocale(["tl-PH"]), "tl");
  assert.equal(detectBrowserLocale(["ar-KW", "en"]), "ar");
  assert.equal(detectBrowserLocale(["es-MX"]), "es");
  assert.equal(detectBrowserLocale(["in-ID"]), "id");
  assert.equal(detectBrowserLocale(["id-ID"]), "id");
  assert.equal(detectBrowserLocale(["zh-Hans-CN"]), "zh");
  assert.equal(detectBrowserLocale(["fr-FR", "de-DE"]), "en");
  console.log("  [PASS] Auto-detect phone/browser locale mapping (fil/tl, ar, es, id/in, zh, fallback en)");

  console.log("\nALL 6 GLOBAL LOCALES VERIFIED WITH 100% KEY PARITY.");
}

main().catch((err) => {
  console.error("VERIFICATION FAILED:", err);
  process.exit(1);
});
