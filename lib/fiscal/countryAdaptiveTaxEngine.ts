// Location: lib/fiscal/countryAdaptiveTaxEngine.ts
// Deterministic, Non-Custodial, Country-Adaptive Dynamic Taxation Engine for Bazaar Republic.
//
// Core Design Principles:
//   1. Multi-Jurisdiction Statutory Adaptation: Resolves statutory VAT / GST / SST / Sales Tax
//      across 27+ country profiles (+ full EU/EEA fallback & dialing/ISO-3 normalization).
//   2. 5-Dimensional Nexus & Rate Adaptation:
//      - Supply channel: COUNTER_POS (origin) | PHYSICAL_ESCROW (domestic vs. 0% export) |
//        DIGITAL_SERVICE (destination B2C vs. 0% cross-border B2B reverse-charge)
//      - Category rate tiers: standard, digital services, essential food, health, education exemptions
//      - Merchant status: REGISTERED | SME_EXEMPT (statutory turnover threshold) | CUSTOM_OVERRIDE
//      - Pricing mode: TAX_INCLUSIVE (VAT/GST shelf-price extraction) | TAX_EXCLUSIVE (+ tax at checkout)
//      - Tax base mode: GROSS_NET_OF_TAX | COMMERCIAL_MARGIN (Whitepaper v2.1 §9 Annex A.1 COGS deduction)
//   3. Country-Tax-Adaptive Protocol Levy ("Fiscal Burden Cushion"):
//      Dynamically reduces Bazaar Republic's protocol service fee in high-VAT/GST countries
//      (combined with Pioneer TrustScore rebates) while clamping strictly above constitutional floors.
//   4. Non-Custodial Tax Separation & Exact 10^7 BigInt Stroop Conservation:
//      Statutory country tax is 100% retained in the Merchant's non-custodial tax reserve (never
//      siphoned to DAO wallets), and `merchantNet + merchantTaxReserve + protocolLevy === buyerTotal`
//      holds to the exact single stroop (0-stroop drift).

import crypto from "crypto";
import {
  evaluateCheckoutRailGuard,
  RESTRICTED_GEO_CODES,
  type RailEligibilityDecision,
} from "@/lib/compliance/openStandardGuard";
import {
  normalizeMarketplaceCategory,
  type MarketplaceCategory,
} from "@/lib/marketplace/categories";

export const STROOPS_PER_PI = 10_000_000n;
export const PEG_MBZR_PER_PI = 1_000n;
export const BPS_DENOMINATOR = 10_000n;
export const MAX_STATUTORY_TAX_BPS = 5_000; // 50.00% hard safety ceiling

export type TaxRegimeType =
  | "VAT"
  | "GST"
  | "SST"
  | "SALES_TAX"
  | "JCT"
  | "IVA_DUAL"
  | "NONE";

export type SupplyChannel =
  | "COUNTER_POS"
  | "PHYSICAL_ESCROW"
  | "DIGITAL_SERVICE";

export type BuyerAudienceType = "BUYER" | "MERCHANT";

export type MerchantTaxStatus =
  | "REGISTERED"
  | "SME_EXEMPT"
  | "CUSTOM_OVERRIDE";

export type TaxPricingMode = "TAX_INCLUSIVE" | "TAX_EXCLUSIVE";

export type FiscalTaxBaseMode = "GROSS_NET_OF_TAX" | "COMMERCIAL_MARGIN";

export type ProtocolLevySchedule =
  | "STANDARD_ESCROW_150"
  | "QUAD_LEDGER_SERVICE_800";

export type TaxNexusRule =
  | "ORIGIN_COUNTER_POS"
  | "DOMESTIC_SUPPLY"
  | "DESTINATION_B2C_DIGITAL"
  | "B2B_REVERSE_CHARGE"
  | "EXPORT_ZERO_RATED"
  | "SME_THRESHOLD_EXEMPT"
  | "CATEGORY_EXEMPT_OR_ZERO_RATED"
  | "STORE_CUSTOM_OVERRIDE"
  | "JURISDICTION_NO_INDIRECT_TAX";

export type CategoryTaxTier =
  | "STANDARD"
  | "DIGITAL_SERVICE"
  | "FOOD_ESSENTIAL"
  | "HEALTH_ESSENTIAL"
  | "EDUCATION_EXEMPT_OR_REDUCED";

export interface CountryTaxProfile {
  countryCode: string;
  countryName: string;
  regionGroup: "ASEAN_APAC" | "GCC_MENA" | "EUROPE" | "AMERICAS" | "AFRICA" | "GLOBAL";
  regime: TaxRegimeType;
  taxAuthorityLabel: string;
  standardRateBps: number;
  digitalServiceRateBps: number;
  foodEssentialRateBps: number;
  healthEssentialRateBps: number;
  educationRateBps: number;
  defaultPricingMode: TaxPricingMode;
  localCurrency: string;
  /** Domestic annual turnover registration threshold in local major currency units (0 = none). */
  smeAnnualThresholdMajor: number;
  /** True when cross-border B2C digital supplies have zero non-resident registration threshold. */
  nonResidentDigitalZeroThreshold: boolean;
  /** True when state/provincial/municipal POS overrides are standard practice (e.g. US, CA, BR). */
  allowsSubnationalPosOverride: boolean;
}

const ISO3_TO_ISO2: Record<string, string> = {
  PHL: "PH",
  IDN: "ID",
  MYS: "MY",
  SGP: "SG",
  VNM: "VN",
  THA: "TH",
  CHN: "CN",
  IND: "IN",
  JPN: "JP",
  KOR: "KR",
  KWT: "KW",
  ARE: "AE",
  SAU: "SA",
  BHR: "BH",
  OMN: "OM",
  QAT: "QA",
  EGY: "EG",
  ESP: "ES",
  DEU: "DE",
  FRA: "FR",
  ITA: "IT",
  NLD: "NL",
  GBR: "GB",
  USA: "US",
  CAN: "CA",
  MEX: "MX",
  BRA: "BR",
  NGA: "NG",
};

const DIALING_PREFIX_TO_ISO2: Record<string, string> = {
  "+1": "US",
  "+20": "EG",
  "+31": "NL",
  "+33": "FR",
  "+34": "ES",
  "+39": "IT",
  "+44": "GB",
  "+49": "DE",
  "+52": "MX",
  "+55": "BR",
  "+60": "MY",
  "+62": "ID",
  "+63": "PH",
  "+65": "SG",
  "+66": "TH",
  "+81": "JP",
  "+82": "KR",
  "+84": "VN",
  "+86": "CN",
  "+91": "IN",
  "+234": "NG",
  "+965": "KW",
  "+966": "SA",
  "+968": "OM",
  "+971": "AE",
  "+973": "BH",
  "+974": "QA",
};

const EU_MEMBER_CODES = new Set([
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR",
  "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK",
  "SI", "ES", "SE",
]);

export const COUNTRY_TAX_PROFILES: Readonly<Record<string, CountryTaxProfile>> = {
  // === ASEAN & APAC ===
  PH: {
    countryCode: "PH",
    countryName: "Philippines",
    regionGroup: "ASEAN_APAC",
    regime: "VAT",
    taxAuthorityLabel: "BIR e-VAT",
    standardRateBps: 1200, // 12.00%
    digitalServiceRateBps: 1200, // 12% DSP VAT (RA 12023)
    foodEssentialRateBps: 1200, // Processed retail F&B 12% (raw agricultural exempt at SKU level)
    healthEssentialRateBps: 1200,
    educationRateBps: 0, // Accredited educational services VAT-exempt
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "PHP",
    smeAnnualThresholdMajor: 3_000_000,
    nonResidentDigitalZeroThreshold: false,
    allowsSubnationalPosOverride: false,
  },
  ID: {
    countryCode: "ID",
    countryName: "Indonesia",
    regionGroup: "ASEAN_APAC",
    regime: "VAT",
    taxAuthorityLabel: "DJP PPN (PMSE)",
    standardRateBps: 1100, // 11.00% effective general/PMSE digital PPN base (12% luxury tier handled separately)
    digitalServiceRateBps: 1100,
    foodEssentialRateBps: 0, // Basic staple necessities PPN-exempt facility
    healthEssentialRateBps: 1100,
    educationRateBps: 0,
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "IDR",
    smeAnnualThresholdMajor: 4_800_000_000, // PKP threshold IDR 4.8B
    nonResidentDigitalZeroThreshold: false,
    allowsSubnationalPosOverride: false,
  },
  MY: {
    countryCode: "MY",
    countryName: "Malaysia",
    regionGroup: "ASEAN_APAC",
    regime: "SST",
    taxAuthorityLabel: "RMCD SST / ST",
    standardRateBps: 800, // 8.00% Service Tax standard
    digitalServiceRateBps: 800, // 8.00% Digital Service Tax (SToDS)
    foodEssentialRateBps: 600, // 6.00% F&B service rate
    healthEssentialRateBps: 600,
    educationRateBps: 0,
    defaultPricingMode: "TAX_EXCLUSIVE",
    localCurrency: "MYR",
    smeAnnualThresholdMajor: 500_000,
    nonResidentDigitalZeroThreshold: false,
    allowsSubnationalPosOverride: false,
  },
  SG: {
    countryCode: "SG",
    countryName: "Singapore",
    regionGroup: "ASEAN_APAC",
    regime: "GST",
    taxAuthorityLabel: "IRAS GST (OVR)",
    standardRateBps: 900, // 9.00%
    digitalServiceRateBps: 900,
    foodEssentialRateBps: 900,
    healthEssentialRateBps: 900,
    educationRateBps: 0,
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "SGD",
    smeAnnualThresholdMajor: 1_000_000,
    nonResidentDigitalZeroThreshold: false,
    allowsSubnationalPosOverride: false,
  },
  VN: {
    countryCode: "VN",
    countryName: "Vietnam",
    regionGroup: "ASEAN_APAC",
    regime: "VAT",
    taxAuthorityLabel: "GDT VAT",
    standardRateBps: 1000, // 10.00% statutory standard
    digitalServiceRateBps: 1000,
    foodEssentialRateBps: 500, // 5.00% essential foodstuffs
    healthEssentialRateBps: 500,
    educationRateBps: 0,
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "VND",
    smeAnnualThresholdMajor: 100_000_000,
    nonResidentDigitalZeroThreshold: true,
    allowsSubnationalPosOverride: false,
  },
  TH: {
    countryCode: "TH",
    countryName: "Thailand",
    regionGroup: "ASEAN_APAC",
    regime: "VAT",
    taxAuthorityLabel: "RD VAT (VES)",
    standardRateBps: 700, // 7.00% effective statutory VAT
    digitalServiceRateBps: 700,
    foodEssentialRateBps: 700,
    healthEssentialRateBps: 700,
    educationRateBps: 0,
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "THB",
    smeAnnualThresholdMajor: 1_800_000,
    nonResidentDigitalZeroThreshold: false,
    allowsSubnationalPosOverride: false,
  },
  CN: {
    countryCode: "CN",
    countryName: "China",
    regionGroup: "ASEAN_APAC",
    regime: "VAT",
    taxAuthorityLabel: "STA VAT",
    standardRateBps: 1300, // 13.00% tangible goods VAT
    digitalServiceRateBps: 600, // 6.00% modern/IT/consulting services VAT
    foodEssentialRateBps: 900, // 9.00% essential agricultural/utility tier
    healthEssentialRateBps: 1300,
    educationRateBps: 0,
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "CNY",
    smeAnnualThresholdMajor: 5_000_000, // General taxpayer threshold CNY 5M
    nonResidentDigitalZeroThreshold: true,
    allowsSubnationalPosOverride: false,
  },
  IN: {
    countryCode: "IN",
    countryName: "India",
    regionGroup: "ASEAN_APAC",
    regime: "GST",
    taxAuthorityLabel: "CBIC GST (OIDAR)",
    standardRateBps: 1800, // 18.00% standard goods & digital services slab
    digitalServiceRateBps: 1800,
    foodEssentialRateBps: 500, // 5.00% essential packaged food/F&B slab
    healthEssentialRateBps: 1200,
    educationRateBps: 0,
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "INR",
    smeAnnualThresholdMajor: 2_000_000,
    nonResidentDigitalZeroThreshold: true,
    allowsSubnationalPosOverride: false,
  },
  JP: {
    countryCode: "JP",
    countryName: "Japan",
    regionGroup: "ASEAN_APAC",
    regime: "JCT",
    taxAuthorityLabel: "NTA JCT",
    standardRateBps: 1000, // 10.00%
    digitalServiceRateBps: 1000,
    foodEssentialRateBps: 800, // 8.00% reduced takeaway F&B rate
    healthEssentialRateBps: 1000,
    educationRateBps: 0,
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "JPY",
    smeAnnualThresholdMajor: 10_000_000,
    nonResidentDigitalZeroThreshold: false,
    allowsSubnationalPosOverride: false,
  },
  KR: {
    countryCode: "KR",
    countryName: "South Korea",
    regionGroup: "ASEAN_APAC",
    regime: "VAT",
    taxAuthorityLabel: "NTS VAT",
    standardRateBps: 1000, // 10.00%
    digitalServiceRateBps: 1000,
    foodEssentialRateBps: 0, // Unprocessed staple food exempt
    healthEssentialRateBps: 1000,
    educationRateBps: 0,
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "KRW",
    smeAnnualThresholdMajor: 80_000_000,
    nonResidentDigitalZeroThreshold: true,
    allowsSubnationalPosOverride: false,
  },

  // === GCC & MENA ===
  KW: {
    countryCode: "KW",
    countryName: "Kuwait",
    regionGroup: "GCC_MENA",
    regime: "NONE",
    taxAuthorityLabel: "Kuwait (0% VAT)",
    standardRateBps: 0,
    digitalServiceRateBps: 0,
    foodEssentialRateBps: 0,
    healthEssentialRateBps: 0,
    educationRateBps: 0,
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "KWD",
    smeAnnualThresholdMajor: 0,
    nonResidentDigitalZeroThreshold: false,
    allowsSubnationalPosOverride: false,
  },
  AE: {
    countryCode: "AE",
    countryName: "United Arab Emirates",
    regionGroup: "GCC_MENA",
    regime: "VAT",
    taxAuthorityLabel: "FTA VAT",
    standardRateBps: 500, // 5.00%
    digitalServiceRateBps: 500,
    foodEssentialRateBps: 500,
    healthEssentialRateBps: 0, // Preventive/basic healthcare zero-rated
    educationRateBps: 0, // Qualifying education zero-rated
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "AED",
    smeAnnualThresholdMajor: 375_000,
    nonResidentDigitalZeroThreshold: true,
    allowsSubnationalPosOverride: false,
  },
  SA: {
    countryCode: "SA",
    countryName: "Saudi Arabia",
    regionGroup: "GCC_MENA",
    regime: "VAT",
    taxAuthorityLabel: "ZATCA VAT",
    standardRateBps: 1500, // 15.00%
    digitalServiceRateBps: 1500,
    foodEssentialRateBps: 1500,
    healthEssentialRateBps: 0, // Qualifying medical list zero-rated
    educationRateBps: 1500,
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "SAR",
    smeAnnualThresholdMajor: 375_000,
    nonResidentDigitalZeroThreshold: true,
    allowsSubnationalPosOverride: false,
  },
  BH: {
    countryCode: "BH",
    countryName: "Bahrain",
    regionGroup: "GCC_MENA",
    regime: "VAT",
    taxAuthorityLabel: "NBR VAT",
    standardRateBps: 1000, // 10.00%
    digitalServiceRateBps: 1000,
    foodEssentialRateBps: 0, // 94 basic food items zero-rated
    healthEssentialRateBps: 0,
    educationRateBps: 0,
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "BHD",
    smeAnnualThresholdMajor: 37_500,
    nonResidentDigitalZeroThreshold: true,
    allowsSubnationalPosOverride: false,
  },
  OM: {
    countryCode: "OM",
    countryName: "Oman",
    regionGroup: "GCC_MENA",
    regime: "VAT",
    taxAuthorityLabel: "OTA VAT",
    standardRateBps: 500, // 5.00%
    digitalServiceRateBps: 500,
    foodEssentialRateBps: 0, // Essential food basket zero-rated
    healthEssentialRateBps: 0,
    educationRateBps: 0,
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "OMR",
    smeAnnualThresholdMajor: 38_500,
    nonResidentDigitalZeroThreshold: true,
    allowsSubnationalPosOverride: false,
  },
  QA: {
    countryCode: "QA",
    countryName: "Qatar",
    regionGroup: "GCC_MENA",
    regime: "NONE",
    taxAuthorityLabel: "GTA (0% VAT)",
    standardRateBps: 0,
    digitalServiceRateBps: 0,
    foodEssentialRateBps: 0,
    healthEssentialRateBps: 0,
    educationRateBps: 0,
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "QAR",
    smeAnnualThresholdMajor: 0,
    nonResidentDigitalZeroThreshold: false,
    allowsSubnationalPosOverride: false,
  },
  EG: {
    countryCode: "EG",
    countryName: "Egypt",
    regionGroup: "GCC_MENA",
    regime: "VAT",
    taxAuthorityLabel: "ETA VAT",
    standardRateBps: 1400, // 14.00%
    digitalServiceRateBps: 1400,
    foodEssentialRateBps: 0,
    healthEssentialRateBps: 0,
    educationRateBps: 0,
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "EGP",
    smeAnnualThresholdMajor: 500_000,
    nonResidentDigitalZeroThreshold: true,
    allowsSubnationalPosOverride: false,
  },

  // === EUROPE & UK ===
  ES: {
    countryCode: "ES",
    countryName: "Spain",
    regionGroup: "EUROPE",
    regime: "VAT",
    taxAuthorityLabel: "AEAT IVA (OSS)",
    standardRateBps: 2100, // 21.00%
    digitalServiceRateBps: 2100,
    foodEssentialRateBps: 1000, // 10.00% reduced F&B hospitality/food
    healthEssentialRateBps: 1000,
    educationRateBps: 0,
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "EUR",
    smeAnnualThresholdMajor: 85_000, // EU SME domestic threshold baseline
    nonResidentDigitalZeroThreshold: true,
    allowsSubnationalPosOverride: true, // Canary Islands IGIC 7% override support
  },
  DE: {
    countryCode: "DE",
    countryName: "Germany",
    regionGroup: "EUROPE",
    regime: "VAT",
    taxAuthorityLabel: "BZSt MwSt (OSS)",
    standardRateBps: 1900, // 19.00%
    digitalServiceRateBps: 1900,
    foodEssentialRateBps: 700, // 7.00% reduced food rate
    healthEssentialRateBps: 1900,
    educationRateBps: 0,
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "EUR",
    smeAnnualThresholdMajor: 25_000,
    nonResidentDigitalZeroThreshold: true,
    allowsSubnationalPosOverride: false,
  },
  FR: {
    countryCode: "FR",
    countryName: "France",
    regionGroup: "EUROPE",
    regime: "VAT",
    taxAuthorityLabel: "DGFiP TVA (OSS)",
    standardRateBps: 2000, // 20.00%
    digitalServiceRateBps: 2000,
    foodEssentialRateBps: 550, // 5.50% reduced food rate
    healthEssentialRateBps: 550,
    educationRateBps: 0,
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "EUR",
    smeAnnualThresholdMajor: 37_500,
    nonResidentDigitalZeroThreshold: true,
    allowsSubnationalPosOverride: false,
  },
  IT: {
    countryCode: "IT",
    countryName: "Italy",
    regionGroup: "EUROPE",
    regime: "VAT",
    taxAuthorityLabel: "AdE IVA (OSS)",
    standardRateBps: 2200, // 22.00%
    digitalServiceRateBps: 2200,
    foodEssentialRateBps: 1000, // 10.00% reduced food/hospitality
    healthEssentialRateBps: 1000,
    educationRateBps: 0,
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "EUR",
    smeAnnualThresholdMajor: 85_000,
    nonResidentDigitalZeroThreshold: true,
    allowsSubnationalPosOverride: false,
  },
  NL: {
    countryCode: "NL",
    countryName: "Netherlands",
    regionGroup: "EUROPE",
    regime: "VAT",
    taxAuthorityLabel: "Belastingdienst BTW",
    standardRateBps: 2100, // 21.00%
    digitalServiceRateBps: 2100,
    foodEssentialRateBps: 900, // 9.00% reduced food rate
    healthEssentialRateBps: 900,
    educationRateBps: 0,
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "EUR",
    smeAnnualThresholdMajor: 20_000,
    nonResidentDigitalZeroThreshold: true,
    allowsSubnationalPosOverride: false,
  },
  GB: {
    countryCode: "GB",
    countryName: "United Kingdom",
    regionGroup: "EUROPE",
    regime: "VAT",
    taxAuthorityLabel: "HMRC VAT",
    standardRateBps: 2000, // 20.00%
    digitalServiceRateBps: 2000,
    foodEssentialRateBps: 0, // Zero-rated staple food
    healthEssentialRateBps: 2000,
    educationRateBps: 0,
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "GBP",
    smeAnnualThresholdMajor: 90_000,
    nonResidentDigitalZeroThreshold: true,
    allowsSubnationalPosOverride: false,
  },

  // === AMERICAS & AFRICA ===
  US: {
    countryCode: "US",
    countryName: "United States",
    regionGroup: "AMERICAS",
    regime: "SALES_TAX",
    taxAuthorityLabel: "US State/Local Sales Tax",
    standardRateBps: 0, // 0% federal VAT; merchants set state/county bps via customTaxRateBps
    digitalServiceRateBps: 0,
    foodEssentialRateBps: 0,
    healthEssentialRateBps: 0,
    educationRateBps: 0,
    defaultPricingMode: "TAX_EXCLUSIVE",
    localCurrency: "USD",
    smeAnnualThresholdMajor: 100_000, // Wayfair economic nexus typical state threshold ($100k)
    nonResidentDigitalZeroThreshold: false,
    allowsSubnationalPosOverride: true,
  },
  CA: {
    countryCode: "CA",
    countryName: "Canada",
    regionGroup: "AMERICAS",
    regime: "GST",
    taxAuthorityLabel: "CRA GST/HST",
    standardRateBps: 500, // 5.00% federal GST baseline (HST provinces overridable up to 1500 bps)
    digitalServiceRateBps: 500,
    foodEssentialRateBps: 0, // Basic groceries zero-rated
    healthEssentialRateBps: 0,
    educationRateBps: 0,
    defaultPricingMode: "TAX_EXCLUSIVE",
    localCurrency: "CAD",
    smeAnnualThresholdMajor: 30_000,
    nonResidentDigitalZeroThreshold: false,
    allowsSubnationalPosOverride: true,
  },
  MX: {
    countryCode: "MX",
    countryName: "Mexico",
    regionGroup: "AMERICAS",
    regime: "VAT",
    taxAuthorityLabel: "SAT IVA",
    standardRateBps: 1600, // 16.00%
    digitalServiceRateBps: 1600,
    foodEssentialRateBps: 0, // 0% basic food & medicine
    healthEssentialRateBps: 0,
    educationRateBps: 0,
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "MXN",
    smeAnnualThresholdMajor: 300_000,
    nonResidentDigitalZeroThreshold: true,
    allowsSubnationalPosOverride: true, // Northern/Southern border region 8% IVA override support
  },
  BR: {
    countryCode: "BR",
    countryName: "Brazil",
    regionGroup: "AMERICAS",
    regime: "IVA_DUAL",
    taxAuthorityLabel: "RFB CBS/IBS-ICMS",
    standardRateBps: 1700, // 17.00% standard ICMS/IVA baseline
    digitalServiceRateBps: 1700,
    foodEssentialRateBps: 680, // 60% reduced essential basket
    healthEssentialRateBps: 680,
    educationRateBps: 680,
    defaultPricingMode: "TAX_INCLUSIVE",
    localCurrency: "BRL",
    smeAnnualThresholdMajor: 81_000, // MEI threshold BRL 81k
    nonResidentDigitalZeroThreshold: true,
    allowsSubnationalPosOverride: true,
  },
  NG: {
    countryCode: "NG",
    countryName: "Nigeria",
    regionGroup: "AFRICA",
    regime: "VAT",
    taxAuthorityLabel: "FIRS VAT",
    standardRateBps: 750, // 7.50%
    digitalServiceRateBps: 750,
    foodEssentialRateBps: 0, // Basic food items exempt
    healthEssentialRateBps: 0, // Basic medical/pharma exempt
    educationRateBps: 0,
    defaultPricingMode: "TAX_EXCLUSIVE",
    localCurrency: "NGN",
    smeAnnualThresholdMajor: 25_000_000, // Finance Act NGN 25M small company exemption
    nonResidentDigitalZeroThreshold: false,
    allowsSubnationalPosOverride: false,
  },
};

const EU_FALLBACK_PROFILE: Omit<CountryTaxProfile, "countryCode" | "countryName"> = {
  regionGroup: "EUROPE",
  regime: "VAT",
  taxAuthorityLabel: "EU VAT (OSS)",
  standardRateBps: 2000, // 20.00% EU member fallback
  digitalServiceRateBps: 2000,
  foodEssentialRateBps: 900,
  healthEssentialRateBps: 900,
  educationRateBps: 0,
  defaultPricingMode: "TAX_INCLUSIVE",
  localCurrency: "EUR",
  smeAnnualThresholdMajor: 85_000,
  nonResidentDigitalZeroThreshold: true,
  allowsSubnationalPosOverride: false,
};

const UNSPECIFIED_TAX_PROFILE: CountryTaxProfile = {
  countryCode: "UNSPECIFIED",
  countryName: "Unspecified / Global Non-Custodial Default",
  regionGroup: "GLOBAL",
  regime: "NONE",
  taxAuthorityLabel: "Unconfigured (0% Statutory Default)",
  standardRateBps: 0,
  digitalServiceRateBps: 0,
  foodEssentialRateBps: 0,
  healthEssentialRateBps: 0,
  educationRateBps: 0,
  defaultPricingMode: "TAX_EXCLUSIVE",
  localCurrency: "PI",
  smeAnnualThresholdMajor: 0,
  nonResidentDigitalZeroThreshold: false,
  allowsSubnationalPosOverride: true,
};

/**
 * Normalizes ISO-2, ISO-3, or international dialing prefixes (e.g. "+63", "+965")
 * into canonical uppercase ISO-2 codes, or `"UNSPECIFIED"` when unrecognized.
 */
export function resolveCountryTaxCode(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "UNSPECIFIED";
  const trimmed = raw.trim().toUpperCase();
  if (!trimmed || trimmed === "GLOBAL" || trimmed === "UNSPECIFIED" || trimmed === "AUTO") {
    return "UNSPECIFIED";
  }
  if (trimmed.startsWith("+")) {
    return DIALING_PREFIX_TO_ISO2[trimmed] ?? "UNSPECIFIED";
  }
  if (trimmed.length === 3 && ISO3_TO_ISO2[trimmed]) {
    return ISO3_TO_ISO2[trimmed];
  }
  if (/^[A-Z]{2}$/.test(trimmed)) {
    return trimmed;
  }
  return "UNSPECIFIED";
}

export function getCountryTaxProfile(rawCountry?: string | null): CountryTaxProfile {
  const code = resolveCountryTaxCode(rawCountry);
  if (code === "UNSPECIFIED") return UNSPECIFIED_TAX_PROFILE;
  if (COUNTRY_TAX_PROFILES[code]) return COUNTRY_TAX_PROFILES[code];
  if (EU_MEMBER_CODES.has(code)) {
    return {
      countryCode: code,
      countryName: `EU Member State (${code})`,
      ...EU_FALLBACK_PROFILE,
    };
  }
  return {
    ...UNSPECIFIED_TAX_PROFILE,
    countryCode: code,
    countryName: `Jurisdiction (${code})`,
  };
}

export function listSupportedCountryTaxProfiles(): CountryTaxProfile[] {
  return Object.values(COUNTRY_TAX_PROFILES);
}

const DIGITAL_SERVICE_CATEGORIES = new Set<MarketplaceCategory>([
  "DIGITAL_ASSET",
  "COMPUTE",
  "NODE_HOSTING",
  "CONSULTING",
  "EDUCATION_TRAINING",
]);

export function inferSupplyChannelFromCategory(
  category: MarketplaceCategory,
  explicitChannel?: SupplyChannel
): SupplyChannel {
  if (explicitChannel) return explicitChannel;
  return DIGITAL_SERVICE_CATEGORIES.has(category)
    ? "DIGITAL_SERVICE"
    : "PHYSICAL_ESCROW";
}

export function resolveCategoryTaxTier(category: MarketplaceCategory): CategoryTaxTier {
  switch (category) {
    case "EDUCATION_TRAINING":
      return "EDUCATION_EXEMPT_OR_REDUCED";
    case "FOOD_BEVERAGE":
      return "FOOD_ESSENTIAL";
    case "HEALTH_BEAUTY":
      return "HEALTH_ESSENTIAL";
    case "DIGITAL_ASSET":
    case "COMPUTE":
    case "NODE_HOSTING":
    case "CONSULTING":
      return "DIGITAL_SERVICE";
    default:
      return "STANDARD";
  }
}

export function selectStatutoryRateForCategoryBps(
  profile: CountryTaxProfile,
  tier: CategoryTaxTier
): number {
  switch (tier) {
    case "EDUCATION_EXEMPT_OR_REDUCED":
      return profile.educationRateBps;
    case "FOOD_ESSENTIAL":
      return profile.foodEssentialRateBps;
    case "HEALTH_ESSENTIAL":
      return profile.healthEssentialRateBps;
    case "DIGITAL_SERVICE":
      return profile.digitalServiceRateBps;
    case "STANDARD":
      return profile.standardRateBps;
  }
}

export interface AdaptiveProtocolLevyInput {
  schedule?: ProtocolLevySchedule;
  /** Effective statutory country tax applied to this transaction (0..5000 bps). */
  effectiveCountryTaxBps: number;
  /** Buyer or Merchant TrustScore (0..100). */
  trustScore?: number;
  /** Optional treasury health ratio (1.0 = nominal; < 1.0 tightens cushion). */
  treasuryHealthRatio?: number;
}

export interface AdaptiveProtocolLevyBreakdown {
  schedule: ProtocolLevySchedule;
  baseProtocolLevyBps: number;
  minProtocolLevyBps: number;
  trustScoreUsed: number;
  trustShieldRebateBps: number;
  countryTaxCushionRebateBps: number;
  counterCyclicalSurchargeBps: number;
  effectiveProtocolLevyBps: number;
}

/**
 * Computes Bazaar Republic's adaptive protocol service levy (in bps), dynamically
 * cushioning merchants & buyers in high-tax countries while enforcing hard constitutional
 * solvency floors (`>= 50 bps` on standard escrow, `>= 150 bps` on Quad-Ledger).
 */
export function computeAdaptiveProtocolLevyBps(
  input: AdaptiveProtocolLevyInput
): AdaptiveProtocolLevyBreakdown {
  const schedule = input.schedule ?? "STANDARD_ESCROW_150";
  const clampedTs = Math.max(0, Math.min(100, Number(input.trustScore ?? 50)));
  const taxBps = Math.max(0, Math.min(MAX_STATUTORY_TAX_BPS, Math.trunc(input.effectiveCountryTaxBps)));
  const health =
    typeof input.treasuryHealthRatio === "number" && Number.isFinite(input.treasuryHealthRatio)
      ? Math.max(0.1, input.treasuryHealthRatio)
      : 1.0;

  const isQuad = schedule === "QUAD_LEDGER_SERVICE_800";
  const baseProtocolLevyBps = isQuad ? 800 : 150;
  const minProtocolLevyBps = isQuad ? 150 : 50;
  const maxTrustRebateBps = isQuad ? 400 : 45;
  const maxTaxCushionBps = isQuad ? 250 : 55;

  const trustShieldRebateBps = Math.floor((clampedTs * maxTrustRebateBps) / 100);

  // Country-tax burden cushion scales linearly up to 20% (2,000 bps) statutory VAT/GST.
  // When treasuryHealthRatio < 1.0, cushion scales down proportionally to protect reserve solvency.
  const rawCushion = Math.min(maxTaxCushionBps, Math.floor((taxBps * maxTaxCushionBps) / 2_000));
  const healthCushionFactor = Math.min(1.0, health);
  const countryTaxCushionRebateBps = Math.floor(rawCushion * healthCushionFactor);

  // Optional counter-cyclical stabilizer buffer (+15 bps when treasury health < 0.85, matching BREM v1)
  const counterCyclicalSurchargeBps = health < 0.85 ? 15 : 0;

  const candidate =
    baseProtocolLevyBps -
    trustShieldRebateBps -
    countryTaxCushionRebateBps +
    counterCyclicalSurchargeBps;

  const effectiveProtocolLevyBps = Math.max(
    minProtocolLevyBps,
    Math.min(baseProtocolLevyBps + counterCyclicalSurchargeBps, candidate)
  );

  return {
    schedule,
    baseProtocolLevyBps,
    minProtocolLevyBps,
    trustScoreUsed: clampedTs,
    trustShieldRebateBps,
    countryTaxCushionRebateBps,
    counterCyclicalSurchargeBps,
    effectiveProtocolLevyBps,
  };
}

export interface CountryAdaptiveTaxInput {
  /** Listed item or cart subtotal in exact 10^7 Pi stroops (or decimal `amountPi` below). */
  subtotalPiStroops?: bigint | string | number;
  /** Convenience decimal Pi input (converted deterministically to 10^7 stroops if `subtotalPiStroops` omitted). */
  amountPi?: number | string;
  /** Optional minor-unit fiat subtotal (e.g. cents) for dual-display Counter POS receipts. */
  subtotalFiatMinor?: number;
  /** Optional discount in basis points (0..10000). */
  discountBps?: number;
  /** Optional Cost of Goods Sold (COGS) in Pi stroops for Annex A.1 Commercial Margin mode. */
  cogsPiStroops?: bigint | string | number;
  merchantCountry?: string | null;
  buyerCountry?: string | null;
  isBuyerKycAnchored?: boolean | null;
  category?: MarketplaceCategory | string | null;
  supplyChannel?: SupplyChannel;
  buyerAudience?: BuyerAudienceType;
  merchantTaxStatus?: MerchantTaxStatus;
  /** Optional merchant annual turnover in local major currency to auto-detect SME threshold exemption. */
  merchantAnnualTurnoverMajor?: number | null;
  /** Custom sub-national/municipal POS override rate in bps (used when status === CUSTOM_OVERRIDE or subnational override set). */
  customTaxRateBps?: number | null;
  pricingMode?: TaxPricingMode;
  taxBaseMode?: FiscalTaxBaseMode;
  protocolLevySchedule?: ProtocolLevySchedule;
  trustScore?: number;
  treasuryHealthRatio?: number;
}

export interface DynamicFiscalReceiptSummary {
  invoiceStandard: "ANNEX_A2_DYNAMIC_RECEIPT_V1";
  taxJurisdictionCode: string;
  taxJurisdictionName: string;
  taxRegime: TaxRegimeType;
  taxAuthorityLabel: string;
  nexusRule: TaxNexusRule;
  pricingMode: TaxPricingMode;
  taxBaseMode: FiscalTaxBaseMode;
  reverseChargeNotice: string | null;
  nonCustodialTaxNotice: string;
  fiscalSealHash: string;
}

export interface CountryAdaptiveTaxQuote {
  merchantCountryCode: string;
  buyerCountryCode: string;
  taxingJurisdictionCode: string;
  profile: CountryTaxProfile;
  category: MarketplaceCategory;
  categoryTier: CategoryTaxTier;
  supplyChannel: SupplyChannel;
  buyerAudience: BuyerAudienceType;
  isCrossBorder: boolean;
  nexusRule: TaxNexusRule;
  pricingMode: TaxPricingMode;
  taxBaseMode: FiscalTaxBaseMode;

  /** Statutory country rate before nexus/SME exemptions (bps). */
  statutoryRateBps: number;
  /** Effective country tax rate applied to this transaction (bps). */
  effectiveCountryTaxBps: number;
  /** Adaptive Bazaar Republic protocol levy breakdown (bps). */
  protocolLevy: AdaptiveProtocolLevyBreakdown;
  /** Combined statutory tax + protocol levy burden (bps). */
  combinedEffectiveBurdenBps: number;

  // === Exact 10^7 BigInt Pi Stroop Accounting ===
  subtotalPiStroops: bigint;
  discountPiStroops: bigint;
  netTaxablePiStroops: bigint;
  commercialMarginPiStroops: bigint;
  protocolLevyBasePiStroops: bigint;
  countryTaxPiStroops: bigint;
  buyerTotalPayablePiStroops: bigint;

  // === Exact Zero-Drift Settlement Conservation Buckets (sum === buyerTotalPayablePiStroops) ===
  merchantNetRevenuePiStroops: bigint;
  merchantTaxReservePiStroops: bigint;
  protocolLevyPiStroops: bigint;
  /** 70% Staker/Node Pool (STANDARD_ESCROW_150) or 80% DAO Runtime Ops (QUAD_LEDGER_SERVICE_800). */
  protocolPrimaryPoolPiStroops: bigint;
  /** 30% POL Treasury (STANDARD_ESCROW_150) or 20% Republic Shield Siphon (QUAD_LEDGER_SERVICE_800). */
  protocolSecondaryPoolPiStroops: bigint;
  stroopConservationExact: boolean;

  // === Equivalent 10^7 mBZR Subunits (1 Pi = 1,000 mBZR) & Minor Fiat Units ===
  buyerTotalPayableMbzrSubunits: bigint;
  countryTaxMbzrSubunits: bigint;
  protocolLevyMbzrSubunits: bigint;
  merchantNetRevenueMbzrSubunits: bigint;
  subtotalFiatMinor: number;
  discountFiatMinor: number;
  countryTaxFiatMinor: number;
  buyerTotalPayableFiatMinor: number;

  // === Compliance & Annex A.2 Fiscal Receipt Metadata ===
  railCompliance: RailEligibilityDecision;
  isRestrictedJurisdiction: boolean;
  receipt: DynamicFiscalReceiptSummary;
}

function parseNonNegativeStroops(
  explicitStroops?: bigint | string | number,
  amountPi?: number | string
): bigint {
  if (explicitStroops !== undefined && explicitStroops !== null) {
    if (typeof explicitStroops === "bigint") {
      return explicitStroops >= 0n ? explicitStroops : 0n;
    }
    const raw = String(explicitStroops).trim();
    if (/^\d+$/.test(raw)) return BigInt(raw);
  }

  if (amountPi !== undefined && amountPi !== null) {
    const raw = String(amountPi).trim();
    if (/^\d+(\.\d+)?$/.test(raw)) {
      const [whole, frac = ""] = raw.split(".");
      const padded = (frac + "0000000").slice(0, 7);
      return BigInt(`${whole}${padded}`);
    }
  }

  return 0n;
}

export function formatStroopsToPiDecimal(stroops: bigint, decimals = 4): string {
  const safe = stroops >= 0n ? stroops : 0n;
  const whole = safe / STROOPS_PER_PI;
  const frac7 = (safe % STROOPS_PER_PI).toString().padStart(7, "0");
  return decimals >= 7
    ? `${whole.toString()}.${frac7}`
    : `${whole.toString()}.${frac7.slice(0, Math.max(1, decimals))}`;
}

/**
 * Evaluates a transaction's dynamic country tax, cross-border nexus rule, SME threshold
 * exemption, adaptive protocol levy cushion, and exact 10^7 BigInt stroop settlement split.
 */
export function evaluateCountryAdaptiveTax(
  input: CountryAdaptiveTaxInput
): CountryAdaptiveTaxQuote {
  const category = normalizeMarketplaceCategory(input.category, "LOCAL_RETAIL");
  const categoryTier = resolveCategoryTaxTier(category);
  const supplyChannel = inferSupplyChannelFromCategory(category, input.supplyChannel);
  const buyerAudience: BuyerAudienceType =
    input.buyerAudience === "MERCHANT" ? "MERCHANT" : "BUYER";

  const merchantCountryCode = resolveCountryTaxCode(input.merchantCountry);
  const rawBuyerCountry = resolveCountryTaxCode(input.buyerCountry);
  const buyerCountryCode =
    rawBuyerCountry === "UNSPECIFIED" ? merchantCountryCode : rawBuyerCountry;

  const isCrossBorder =
    merchantCountryCode !== "UNSPECIFIED" &&
    buyerCountryCode !== "UNSPECIFIED" &&
    merchantCountryCode !== buyerCountryCode;

  // 1. Resolve taxing jurisdiction & nexus rule
  let taxingJurisdictionCode = merchantCountryCode;
  let nexusRule: TaxNexusRule = "DOMESTIC_SUPPLY";

  if (supplyChannel === "COUNTER_POS") {
    taxingJurisdictionCode = merchantCountryCode;
    nexusRule = "ORIGIN_COUNTER_POS";
  } else if (supplyChannel === "DIGITAL_SERVICE") {
    if (isCrossBorder && buyerAudience === "MERCHANT") {
      taxingJurisdictionCode = buyerCountryCode;
      nexusRule = "B2B_REVERSE_CHARGE";
    } else if (isCrossBorder) {
      taxingJurisdictionCode = buyerCountryCode;
      nexusRule = "DESTINATION_B2C_DIGITAL";
    } else {
      taxingJurisdictionCode =
        buyerCountryCode !== "UNSPECIFIED" ? buyerCountryCode : merchantCountryCode;
      nexusRule = "DOMESTIC_SUPPLY";
    }
  } else {
    // PHYSICAL_ESCROW
    if (isCrossBorder) {
      taxingJurisdictionCode = merchantCountryCode;
      nexusRule = "EXPORT_ZERO_RATED";
    } else {
      taxingJurisdictionCode = merchantCountryCode;
      nexusRule = "DOMESTIC_SUPPLY";
    }
  }

  const profile = getCountryTaxProfile(taxingJurisdictionCode);
  const statutoryRateBps = selectStatutoryRateForCategoryBps(profile, categoryTier);

  // 2. Determine merchant threshold / override / statutory effective country tax rate (bps)
  const status: MerchantTaxStatus = input.merchantTaxStatus ?? "REGISTERED";
  const hasExplicitCustom =
    typeof input.customTaxRateBps === "number" && Number.isFinite(input.customTaxRateBps);

  const isAutoSmeBelowThreshold =
    status !== "CUSTOM_OVERRIDE" &&
    typeof input.merchantAnnualTurnoverMajor === "number" &&
    Number.isFinite(input.merchantAnnualTurnoverMajor) &&
    input.merchantAnnualTurnoverMajor >= 0 &&
    profile.smeAnnualThresholdMajor > 0 &&
    input.merchantAnnualTurnoverMajor < profile.smeAnnualThresholdMajor &&
    !(isCrossBorder && supplyChannel === "DIGITAL_SERVICE" && profile.nonResidentDigitalZeroThreshold);

  let effectiveCountryTaxBps = statutoryRateBps;

  if (status === "CUSTOM_OVERRIDE" || (hasExplicitCustom && profile.allowsSubnationalPosOverride)) {
    effectiveCountryTaxBps = Math.max(
      0,
      Math.min(MAX_STATUTORY_TAX_BPS, Math.trunc(Number(input.customTaxRateBps ?? 0)))
    );
    nexusRule = "STORE_CUSTOM_OVERRIDE";
  } else if (nexusRule === "B2B_REVERSE_CHARGE" || nexusRule === "EXPORT_ZERO_RATED") {
    effectiveCountryTaxBps = 0;
  } else if (status === "SME_EXEMPT" || isAutoSmeBelowThreshold) {
    effectiveCountryTaxBps = 0;
    nexusRule = "SME_THRESHOLD_EXEMPT";
  } else if (profile.regime === "NONE" && statutoryRateBps === 0) {
    effectiveCountryTaxBps = 0;
    nexusRule = "JURISDICTION_NO_INDIRECT_TAX";
  } else if (statutoryRateBps === 0) {
    effectiveCountryTaxBps = 0;
    nexusRule = "CATEGORY_EXEMPT_OR_ZERO_RATED";
  }

  // 3. Pricing mode & tax base mode
  const pricingMode: TaxPricingMode = input.pricingMode ?? profile.defaultPricingMode;
  const taxBaseMode: FiscalTaxBaseMode = input.taxBaseMode ?? "GROSS_NET_OF_TAX";

  // 4. Exact 10^7 BigInt Stroop Calculation
  const subtotalPiStroops = parseNonNegativeStroops(input.subtotalPiStroops, input.amountPi);
  const discountBps = Math.max(0, Math.min(10_000, Math.trunc(Number(input.discountBps ?? 0))));
  const discountPiStroops = (subtotalPiStroops * BigInt(discountBps)) / BPS_DENOMINATOR;
  const afterDiscountStroops = subtotalPiStroops - discountPiStroops;

  let countryTaxPiStroops = 0n;
  let netTaxablePiStroops = afterDiscountStroops;
  let buyerTotalPayablePiStroops = afterDiscountStroops;

  const taxBpsBig = BigInt(effectiveCountryTaxBps);
  if ( pricingMode === "TAX_INCLUSIVE" ) {
    // Shelf price includes VAT/GST: tax = gross * rate / (10000 + rate)
    countryTaxPiStroops =
      taxBpsBig > 0n
        ? (afterDiscountStroops * taxBpsBig) / (BPS_DENOMINATOR + taxBpsBig)
        : 0n;
    netTaxablePiStroops = afterDiscountStroops - countryTaxPiStroops;
    buyerTotalPayablePiStroops = afterDiscountStroops;
  } else {
    // Tax-exclusive: tax added on top of net price
    netTaxablePiStroops = afterDiscountStroops;
    countryTaxPiStroops =
      taxBpsBig > 0n ? (netTaxablePiStroops * taxBpsBig) / BPS_DENOMINATOR : 0n;
    buyerTotalPayablePiStroops = netTaxablePiStroops + countryTaxPiStroops;
  }

  // Optional Annex A.1 Commercial Margin COGS deduction for protocol service levy base
  const cogsStroops = parseNonNegativeStroops(input.cogsPiStroops);
  const commercialMarginPiStroops =
    netTaxablePiStroops > cogsStroops ? netTaxablePiStroops - cogsStroops : 0n;
  const protocolLevyBasePiStroops =
    taxBaseMode === "COMMERCIAL_MARGIN" ? commercialMarginPiStroops : netTaxablePiStroops;

  // 5. Adaptive Protocol Levy (country-tax-aware cushion + TrustScore shield)
  const protocolLevy = computeAdaptiveProtocolLevyBps({
    schedule: input.protocolLevySchedule,
    effectiveCountryTaxBps,
    trustScore: input.trustScore,
    treasuryHealthRatio: input.treasuryHealthRatio,
  });

  const rawProtocolLevyStroops =
    (protocolLevyBasePiStroops * BigInt(protocolLevy.effectiveProtocolLevyBps)) /
    BPS_DENOMINATOR;
  // Protocol levy can never exceed netTaxablePiStroops
  const protocolLevyPiStroops =
    rawProtocolLevyStroops <= netTaxablePiStroops
      ? rawProtocolLevyStroops
      : netTaxablePiStroops;

  const isQuadSchedule = protocolLevy.schedule === "QUAD_LEDGER_SERVICE_800";
  const primaryShareBps = isQuadSchedule ? 8_000n : 7_000n; // 80% DAO Ops or 70% Staker/Node Pool
  const protocolPrimaryPoolPiStroops =
    (protocolLevyPiStroops * primaryShareBps) / BPS_DENOMINATOR;
  const protocolSecondaryPoolPiStroops =
    protocolLevyPiStroops - protocolPrimaryPoolPiStroops; // Exact remainder (20% Shield or 30% POL)

  // Non-custodial merchant tax reserve + merchant net revenue
  const merchantTaxReservePiStroops = countryTaxPiStroops;
  const merchantNetRevenuePiStroops = netTaxablePiStroops - protocolLevyPiStroops;

  const stroopConservationExact =
    merchantNetRevenuePiStroops +
      merchantTaxReservePiStroops +
      protocolLevyPiStroops ===
      buyerTotalPayablePiStroops &&
    protocolPrimaryPoolPiStroops + protocolSecondaryPoolPiStroops ===
      protocolLevyPiStroops;

  // 6. Dual-display minor fiat calculation
  const subtotalFiatMinor = Math.max(0, Math.trunc(Number(input.subtotalFiatMinor ?? 0)));
  const discountFiatMinor = Math.round((subtotalFiatMinor * discountBps) / 10_000);
  const afterDiscountFiat = Math.max(0, subtotalFiatMinor - discountFiatMinor);
  const countryTaxFiatMinor =
    effectiveCountryTaxBps <= 0
      ? 0
      : pricingMode === "TAX_INCLUSIVE"
      ? Math.round(
          (afterDiscountFiat * effectiveCountryTaxBps) /
            (10_000 + effectiveCountryTaxBps)
        )
      : Math.round((afterDiscountFiat * effectiveCountryTaxBps) / 10_000);
  const buyerTotalPayableFiatMinor =
    pricingMode === "TAX_INCLUSIVE"
      ? afterDiscountFiat
      : afterDiscountFiat + countryTaxFiatMinor;

  // 7. MiCA / Sanction Rail Compliance check
  const railCompliance = evaluateCheckoutRailGuard({
    isKycAnchored: input.isBuyerKycAnchored ?? true,
    kycCountryCode: buyerCountryCode === "UNSPECIFIED" ? null : buyerCountryCode,
    itemCategory: category,
    merchantCountry: merchantCountryCode === "UNSPECIFIED" ? null : merchantCountryCode,
  });

  const isRestrictedJurisdiction =
    RESTRICTED_GEO_CODES.has(merchantCountryCode) ||
    RESTRICTED_GEO_CODES.has(buyerCountryCode);

  const reverseChargeNotice =
    nexusRule === "B2B_REVERSE_CHARGE"
      ? `Cross-border B2B supply (${merchantCountryCode} -> ${buyerCountryCode}): 0% reverse-charge applied; Merchant buyer self-assesses ${profile.taxAuthorityLabel}.`
      : nexusRule === "EXPORT_ZERO_RATED"
      ? `Cross-border physical export (${merchantCountryCode} -> ${buyerCountryCode}): 0% origin export; import duties/VAT assessed at destination customs.`
      : null;

  const nonCustodialTaxNotice =
    "Non-Custodial Statutory Tax Boundary: Country VAT/GST/Sales Tax is retained 100% in the Merchant's settlement reserve for local remittance and is never custodied by Bazaar Republic DAO.";

  const fiscalSealHash = crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        v: "ANNEX_A2_DYNAMIC_RECEIPT_V1",
        mCountry: merchantCountryCode,
        bCountry: buyerCountryCode,
        jCode: taxingJurisdictionCode,
        cat: category,
        ch: supplyChannel,
        aud: buyerAudience,
        nexus: nexusRule,
        mode: pricingMode,
        baseMode: taxBaseMode,
        taxBps: effectiveCountryTaxBps,
        levyBps: protocolLevy.effectiveProtocolLevyBps,
        sub: subtotalPiStroops.toString(),
        disc: discountPiStroops.toString(),
        tax: countryTaxPiStroops.toString(),
        levy: protocolLevyPiStroops.toString(),
        net: merchantNetRevenuePiStroops.toString(),
        tot: buyerTotalPayablePiStroops.toString(),
      })
    )
    .digest("hex");

  return {
    merchantCountryCode,
    buyerCountryCode,
    taxingJurisdictionCode,
    profile,
    category,
    categoryTier,
    supplyChannel,
    buyerAudience,
    isCrossBorder,
    nexusRule,
    pricingMode,
    taxBaseMode,
    statutoryRateBps,
    effectiveCountryTaxBps,
    protocolLevy,
    combinedEffectiveBurdenBps:
      effectiveCountryTaxBps + protocolLevy.effectiveProtocolLevyBps,
    subtotalPiStroops,
    discountPiStroops,
    netTaxablePiStroops,
    commercialMarginPiStroops,
    protocolLevyBasePiStroops,
    countryTaxPiStroops,
    buyerTotalPayablePiStroops,
    merchantNetRevenuePiStroops,
    merchantTaxReservePiStroops,
    protocolLevyPiStroops,
    protocolPrimaryPoolPiStroops,
    protocolSecondaryPoolPiStroops,
    stroopConservationExact,
    buyerTotalPayableMbzrSubunits: buyerTotalPayablePiStroops * PEG_MBZR_PER_PI,
    countryTaxMbzrSubunits: countryTaxPiStroops * PEG_MBZR_PER_PI,
    protocolLevyMbzrSubunits: protocolLevyPiStroops * PEG_MBZR_PER_PI,
    merchantNetRevenueMbzrSubunits: merchantNetRevenuePiStroops * PEG_MBZR_PER_PI,
    subtotalFiatMinor,
    discountFiatMinor,
    countryTaxFiatMinor,
    buyerTotalPayableFiatMinor,
    railCompliance,
    isRestrictedJurisdiction,
    receipt: {
      invoiceStandard: "ANNEX_A2_DYNAMIC_RECEIPT_V1",
      taxJurisdictionCode: taxingJurisdictionCode,
      taxJurisdictionName: profile.countryName,
      taxRegime: profile.regime,
      taxAuthorityLabel: profile.taxAuthorityLabel,
      nexusRule,
      pricingMode,
      taxBaseMode,
      reverseChargeNotice,
      nonCustodialTaxNotice,
      fiscalSealHash,
    },
  };
}

/**
 * Serializes a `CountryAdaptiveTaxQuote` into a JSON-safe object (converting all
 * `BigInt` fields to exact integer strings alongside formatted Pi/mBZR strings).
 */
export function serializeCountryAdaptiveTaxQuote(quote: CountryAdaptiveTaxQuote) {
  return {
    merchantCountryCode: quote.merchantCountryCode,
    buyerCountryCode: quote.buyerCountryCode,
    taxingJurisdictionCode: quote.taxingJurisdictionCode,
    countryName: quote.profile.countryName,
    taxRegime: quote.profile.regime,
    taxAuthorityLabel: quote.profile.taxAuthorityLabel,
    category: quote.category,
    categoryTier: quote.categoryTier,
    supplyChannel: quote.supplyChannel,
    buyerAudience: quote.buyerAudience,
    isCrossBorder: quote.isCrossBorder,
    nexusRule: quote.nexusRule,
    pricingMode: quote.pricingMode,
    taxBaseMode: quote.taxBaseMode,
    statutoryRateBps: quote.statutoryRateBps,
    effectiveCountryTaxBps: quote.effectiveCountryTaxBps,
    effectiveCountryTaxPercent: (quote.effectiveCountryTaxBps / 100).toFixed(2),
    protocolLevy: quote.protocolLevy,
    combinedEffectiveBurdenBps: quote.combinedEffectiveBurdenBps,
    amountsStroops: {
      subtotalPiStroops: quote.subtotalPiStroops.toString(),
      discountPiStroops: quote.discountPiStroops.toString(),
      netTaxablePiStroops: quote.netTaxablePiStroops.toString(),
      commercialMarginPiStroops: quote.commercialMarginPiStroops.toString(),
      protocolLevyBasePiStroops: quote.protocolLevyBasePiStroops.toString(),
      countryTaxPiStroops: quote.countryTaxPiStroops.toString(),
      buyerTotalPayablePiStroops: quote.buyerTotalPayablePiStroops.toString(),
      merchantNetRevenuePiStroops: quote.merchantNetRevenuePiStroops.toString(),
      merchantTaxReservePiStroops: quote.merchantTaxReservePiStroops.toString(),
      protocolLevyPiStroops: quote.protocolLevyPiStroops.toString(),
      protocolPrimaryPoolPiStroops: quote.protocolPrimaryPoolPiStroops.toString(),
      protocolSecondaryPoolPiStroops: quote.protocolSecondaryPoolPiStroops.toString(),
    },
    amountsPiFormatted: {
      subtotalPi: formatStroopsToPiDecimal(quote.subtotalPiStroops, 4),
      countryTaxPi: formatStroopsToPiDecimal(quote.countryTaxPiStroops, 4),
      protocolLevyPi: formatStroopsToPiDecimal(quote.protocolLevyPiStroops, 4),
      merchantNetRevenuePi: formatStroopsToPiDecimal(quote.merchantNetRevenuePiStroops, 4),
      merchantTaxReservePi: formatStroopsToPiDecimal(quote.merchantTaxReservePiStroops, 4),
      buyerTotalPayablePi: formatStroopsToPiDecimal(quote.buyerTotalPayablePiStroops, 4),
    },
    amountsFiatMinor: {
      subtotalFiatMinor: quote.subtotalFiatMinor,
      discountFiatMinor: quote.discountFiatMinor,
      countryTaxFiatMinor: quote.countryTaxFiatMinor,
      buyerTotalPayableFiatMinor: quote.buyerTotalPayableFiatMinor,
    },
    stroopConservationExact: quote.stroopConservationExact,
    railCompliance: quote.railCompliance,
    isRestrictedJurisdiction: quote.isRestrictedJurisdiction,
    receipt: quote.receipt,
  };
}
