/**
 * Verifies Bazaar Republic Marketplace standard categories, backward compatibility with
 * legacy Pi/Mesh enum codes, Mongoose schema alignment, and Global 6 i18n coverage.
 * Run with: npx tsx scripts/verify-marketplace-categories.ts
 */
import assert from "node:assert/strict";
import {
  MARKETPLACE_CATEGORIES,
  MARKETPLACE_CATEGORY_CODES,
  MARKETPLACE_CATEGORY_GROUPS,
  formatMarketplaceCategoryFallback,
  getMarketplaceCategoryMeta,
  isValidMarketplaceCategory,
  normalizeMarketplaceCategory,
} from "../lib/marketplace/categories";
import { MarketListing } from "../models/MarketListing";
import { SUPPORTED_LOCALES, translateKey } from "../lib/i18n/translations";

async function main() {
  console.log("=== MARKETPLACE STANDARD CATEGORIES VERIFICATION ===");

  assert.equal(MARKETPLACE_CATEGORIES.length, 13, "Expected 13 canonical marketplace categories");
  assert.equal(MARKETPLACE_CATEGORY_CODES.length, 13, "Expected 13 category codes");

  // 1. Backward compatibility with original 4 Pi/Mesh categories
  const legacyCodes = ["COMPUTE", "DIGITAL_ASSET", "NODE_HOSTING", "CONSULTING"] as const;
  for (const legacy of legacyCodes) {
    assert.equal(
      isValidMarketplaceCategory(legacy),
      true,
      `Legacy category ${legacy} must remain valid`
    );
  }

  // 2. Standard consumer & local commerce categories
  const standardCodes = [
    "FOOD_BEVERAGE",
    "ELECTRONICS",
    "FASHION_APPAREL",
    "HOME_LIVING",
    "HEALTH_BEAUTY",
    "LOCAL_RETAIL",
    "LOCAL_SERVICES",
    "EDUCATION_TRAINING",
    "OTHER",
  ] as const;
  for (const code of standardCodes) {
    assert.equal(
      isValidMarketplaceCategory(code),
      true,
      `Standard category ${code} must be valid`
    );
  }

  // 3. Grouping covers every category exactly once
  const groupedCodes = MARKETPLACE_CATEGORY_GROUPS.flatMap((g) =>
    g.categories.map((c) => c.code)
  );
  assert.equal(groupedCodes.length, MARKETPLACE_CATEGORIES.length);
  assert.equal(new Set(groupedCodes).size, MARKETPLACE_CATEGORIES.length);

  // 4. Mongoose MarketListing schema enum matches canonical codes
  const schemaEnum = (MarketListing.schema.path("serviceCategory") as any)?.enumValues as
    | string[]
    | undefined;
  assert.ok(Array.isArray(schemaEnum), "MarketListing.serviceCategory must declare an enum");
  assert.deepEqual(
    [...schemaEnum].sort(),
    [...MARKETPLACE_CATEGORY_CODES].sort(),
    "Mongoose enum must match canonical marketplace category codes"
  );

  // 5. Normalization & invalid rejection
  assert.equal(isValidMarketplaceCategory("INVALID_CAT"), false);
  assert.equal(normalizeMarketplaceCategory(" food_beverage "), "FOOD_BEVERAGE");
  assert.equal(normalizeMarketplaceCategory("UNKNOWN"), "OTHER");
  assert.equal(getMarketplaceCategoryMeta("ELECTRONICS")?.label, "Electronics & Gadgets");
  assert.equal(formatMarketplaceCategoryFallback("CUSTOM_LEGACY"), "Custom Legacy");

  // 6. Global 6 translation coverage for every category and group
  for (const locale of SUPPORTED_LOCALES) {
    assert.ok(translateKey(locale.code, "market.category").trim().length > 0);
    assert.ok(translateKey(locale.code, "market.categoryAll").trim().length > 0);
    for (const group of MARKETPLACE_CATEGORY_GROUPS) {
      assert.ok(
        translateKey(locale.code, group.i18nKey).trim().length > 0,
        `Missing ${locale.code}.${group.i18nKey}`
      );
    }
    for (const cat of MARKETPLACE_CATEGORIES) {
      assert.ok(
        translateKey(locale.code, cat.i18nKey).trim().length > 0,
        `Missing ${locale.code}.${cat.i18nKey}`
      );
    }
  }

  console.log(`  [PASS] 13 canonical categories verified (4 legacy + 9 standard)`);
  console.log(`  [PASS] MarketListing Mongoose enum matches canonical taxonomy`);
  console.log(`  [PASS] All 6 Global locales have non-empty category & group labels`);
  console.log("\nALL MARKETPLACE CATEGORY CHECKS PASSED.");
}

main().catch((err) => {
  console.error("VERIFICATION FAILED:", err);
  process.exit(1);
});
