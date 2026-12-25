// Location: lib/marketplace/categories.ts
// Canonical Marketplace Category Taxonomy for Bazaar Republic.
// Preserves all 4 original Pi/Mesh categories (DIGITAL_ASSET, COMPUTE, NODE_HOSTING, CONSULTING)
// while adding standard physical goods, retail, local services, and education categories.

export type MarketplaceCategoryGroup = "GOODS" | "SERVICES" | "INFRA" | "OTHER";

export const MARKETPLACE_CATEGORIES = [
  // Physical Goods & Local Commerce
  {
    code: "FOOD_BEVERAGE",
    group: "GOODS",
    label: "Food & Beverages",
    i18nKey: "market.cat.FOOD_BEVERAGE",
  },
  {
    code: "ELECTRONICS",
    group: "GOODS",
    label: "Electronics & Gadgets",
    i18nKey: "market.cat.ELECTRONICS",
  },
  {
    code: "FASHION_APPAREL",
    group: "GOODS",
    label: "Fashion & Apparel",
    i18nKey: "market.cat.FASHION_APPAREL",
  },
  {
    code: "HOME_LIVING",
    group: "GOODS",
    label: "Home & Living",
    i18nKey: "market.cat.HOME_LIVING",
  },
  {
    code: "HEALTH_BEAUTY",
    group: "GOODS",
    label: "Health & Beauty",
    i18nKey: "market.cat.HEALTH_BEAUTY",
  },
  {
    code: "LOCAL_RETAIL",
    group: "GOODS",
    label: "General Retail & Crafts",
    i18nKey: "market.cat.LOCAL_RETAIL",
  },

  // Digital Goods & Services
  {
    code: "DIGITAL_ASSET",
    group: "SERVICES",
    label: "Digital Goods & Media",
    i18nKey: "market.cat.DIGITAL_ASSET",
  },
  {
    code: "LOCAL_SERVICES",
    group: "SERVICES",
    label: "Local & Home Services",
    i18nKey: "market.cat.LOCAL_SERVICES",
  },
  {
    code: "CONSULTING",
    group: "SERVICES",
    label: "Consulting & Freelance",
    i18nKey: "market.cat.CONSULTING",
  },
  {
    code: "EDUCATION_TRAINING",
    group: "SERVICES",
    label: "Courses & Training",
    i18nKey: "market.cat.EDUCATION_TRAINING",
  },

  // Web3 & Node Infrastructure (original Pi / MESH categories preserved)
  {
    code: "COMPUTE",
    group: "INFRA",
    label: "Compute & AI",
    i18nKey: "market.cat.COMPUTE",
  },
  {
    code: "NODE_HOSTING",
    group: "INFRA",
    label: "Node & SoloHost Infra",
    i18nKey: "market.cat.NODE_HOSTING",
  },

  // Catch-all
  {
    code: "OTHER",
    group: "OTHER",
    label: "Other & Custom",
    i18nKey: "market.cat.OTHER",
  },
] as const;

export type MarketplaceCategoryMeta = (typeof MARKETPLACE_CATEGORIES)[number];
export type MarketplaceCategory = MarketplaceCategoryMeta["code"];
export type MarketplaceCategoryTranslationKey = MarketplaceCategoryMeta["i18nKey"];

export const MARKETPLACE_CATEGORY_CODES: readonly MarketplaceCategory[] =
  MARKETPLACE_CATEGORIES.map((c) => c.code);

const CATEGORY_SET = new Set<string>(MARKETPLACE_CATEGORY_CODES);
const CATEGORY_MAP = new Map<string, MarketplaceCategoryMeta>(
  MARKETPLACE_CATEGORIES.map((c) => [c.code, c])
);

export const MARKETPLACE_CATEGORY_GROUPS: ReadonlyArray<{
  id: MarketplaceCategoryGroup;
  label: string;
  i18nKey:
    | "market.catGroup.goods"
    | "market.catGroup.services"
    | "market.catGroup.infra"
    | "market.catGroup.other";
  categories: readonly MarketplaceCategoryMeta[];
}> = [
  {
    id: "GOODS",
    label: "Physical Goods & Retail",
    i18nKey: "market.catGroup.goods",
    categories: MARKETPLACE_CATEGORIES.filter((c) => c.group === "GOODS"),
  },
  {
    id: "SERVICES",
    label: "Digital & Services",
    i18nKey: "market.catGroup.services",
    categories: MARKETPLACE_CATEGORIES.filter((c) => c.group === "SERVICES"),
  },
  {
    id: "INFRA",
    label: "Web3 & Node Infrastructure",
    i18nKey: "market.catGroup.infra",
    categories: MARKETPLACE_CATEGORIES.filter((c) => c.group === "INFRA"),
  },
  {
    id: "OTHER",
    label: "Other",
    i18nKey: "market.catGroup.other",
    categories: MARKETPLACE_CATEGORIES.filter((c) => c.group === "OTHER"),
  },
];

export function isValidMarketplaceCategory(
  value: unknown
): value is MarketplaceCategory {
  return typeof value === "string" && CATEGORY_SET.has(value.trim().toUpperCase());
}

export function normalizeMarketplaceCategory(
  value: unknown,
  fallback: MarketplaceCategory = "OTHER"
): MarketplaceCategory {
  if (typeof value !== "string") return fallback;
  const upper = value.trim().toUpperCase();
  return CATEGORY_SET.has(upper) ? (upper as MarketplaceCategory) : fallback;
}

export function getMarketplaceCategoryMeta(
  value: unknown
): MarketplaceCategoryMeta | null {
  if (typeof value !== "string") return null;
  return CATEGORY_MAP.get(value.trim().toUpperCase()) ?? null;
}

export function formatMarketplaceCategoryFallback(value: unknown): string {
  const meta = getMarketplaceCategoryMeta(value);
  if (meta) return meta.label;
  if (typeof value !== "string" || !value.trim()) return "Other";
  return value
    .trim()
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}
