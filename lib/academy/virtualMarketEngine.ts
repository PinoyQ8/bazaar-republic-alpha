// Location: lib/academy/virtualMarketEngine.ts
// Pure, deterministic Web3 Virtual Marketplace state machine for Bazaar Academy.
// Mirrors the exact Mainnet Bazaar Republic lifecycle without touching any DB or real Pi:
//   - Segmented Buyer (Retail Consumer) & Merchant (B2B Wholesale, POS & Storefront Ops) catalogs
//   - 3-phase Pi checkout (Approve -> Sign -> Complete) with stock reservation & restoration
//   - 48h post-delivery escrow timelock & auto-release
//   - 1.5% (150 bps) transparent community levy
//   - Merchant wholesale-to-retail restock conversion & storefront inventory management
//   - Buyer <-> Seller order chat (read-only for 5-Elder dispute jury)
//   - 5-Elder VRF dispute selection & 3-of-5 quorum resolution
//   - Verified post-escrow review strictly gated on RELEASED status
//   - Virtual Pi Horizon event ledger

import type { MarketplaceCategory } from "@/lib/marketplace/categories";
import {
  evaluateCountryAdaptiveTax,
  resolveCountryTaxCode,
  type MerchantTaxStatus,
  type TaxNexusRule,
} from "@/lib/fiscal/countryAdaptiveTaxEngine";

export const INITIAL_VIRTUAL_BUYER_PI = 100;
export const VIRTUAL_LEVY_BPS = 150; // 1.50%
export const ESCROW_INSPECTION_HOURS = 48;
export const DISPUTE_SLA_HOURS = 72;

export type VirtualRole = "BUYER" | "SELLER" | "ELDER";

export type ListingAudience = "BUYER" | "MERCHANT";

export type VirtualOrderStatus =
  | "LOCKED"
  | "DELIVERED"
  | "RELEASED"
  | "DISPUTED"
  | "RESOLVED_BUYER"
  | "RESOLVED_SELLER";

export interface WholesaleRestockSpec {
  retailTitle: string;
  retailDescription: string;
  unitCount: number;
  unitLabel: string;
  suggestedRetailPi: number;
}

export interface VirtualListing {
  id: string;
  title: string;
  description: string;
  category: MarketplaceCategory;
  audience: ListingAudience;
  pricePi: number;
  unitLabel: string;
  stockCount: number;
  sellerHandle: string;
  sellerNodeId: string;
  sellerTrustScore: number;
  sellerRating: number;
  sellerReviewCount: number;
  slaHours: number;
  isUserCreated?: boolean;
  wholesaleSpec?: WholesaleRestockSpec;
  wholesaleSourceOrderId?: string;
  unitCostPi?: number;
}

export interface MerchantStudioTemplate {
  id: string;
  label: string;
  audience: ListingAudience;
  category: MarketplaceCategory;
  title: string;
  description: string;
  pricePi: number;
  stockCount: number;
  unitLabel: string;
  slaHours: number;
  wholesaleSpec?: WholesaleRestockSpec;
}

export interface VirtualMessage {
  id: string;
  senderRole: "BUYER" | "SELLER";
  senderHandle: string;
  body: string;
  atHour: number;
}

export interface VirtualReview {
  rating: number;
  comment: string;
  buyerHandle: string;
  atHour: number;
}

export interface VirtualOrder {
  orderId: string;
  listingId: string;
  listingTitle: string;
  category: MarketplaceCategory;
  audience: ListingAudience;
  unitLabel: string;
  sellerHandle: string;
  sellerNodeId: string;
  pricePi: number;
  status: VirtualOrderStatus;
  lockTxid: string;
  settlementTxid?: string;
  createdAtHour: number;
  deliveredAtHour?: number;
  deliveryProof?: string;
  disputeReason?: string;
  disputeOpenedAtHour?: number;
  elderPanel: string[];
  elderVotes: { buyer: number; seller: number };
  levyPi: number;
  sellerNetPi: number;
  countryTaxPi?: number;
  countryTaxBps?: number;
  protocolLevyBps?: number;
  taxJurisdictionCode?: string;
  taxAuthorityLabel?: string;
  taxNexusRule?: TaxNexusRule;
  messages: VirtualMessage[];
  review?: VirtualReview;
  wholesaleSpec?: WholesaleRestockSpec;
  restockedListingId?: string;
}

export type VirtualTxKind =
  | "LISTING_PUBLISH"
  | "MERCHANT_RESTOCK"
  | "ESCROW_LOCK"
  | "SELLER_DELIVER"
  | "ESCROW_RELEASE"
  | "AUTO_RELEASE_48H"
  | "LEVY_SETTLE"
  | "DISPUTE_OPEN"
  | "ELDER_VERDICT"
  | "VERIFIED_REVIEW";

export interface VirtualLedgerTx {
  txid: string;
  ledgerSeq: number;
  kind: VirtualTxKind;
  orderId?: string;
  amountPi: number;
  feePi: number;
  memo: string;
  atHour: number;
  payload: Record<string, unknown>;
}

export interface VirtualMarketState {
  buyerBalancePi: number;
  escrowVaultPi: number;
  sellerEarnedPi: number;
  merchantTaxReservePi: number;
  levyTreasuryPi: number;
  merchantCountryCode: string;
  buyerCountryCode: string;
  merchantTaxStatus: MerchantTaxStatus;
  trustScore: number;
  virtualClockHours: number;
  ledgerSeq: number;
  orderCounter: number;
  listings: VirtualListing[];
  orders: VirtualOrder[];
  ledger: VirtualLedgerTx[];
}

export interface EngineResult {
  ok: boolean;
  error?: string;
  state: VirtualMarketState;
}

const ELDER_POOL = [
  "elder_genesis_01",
  "elder_genesis_02",
  "elder_genesis_03",
  "elder_genesis_04",
  "elder_genesis_05",
  "elder_genesis_06",
  "elder_genesis_07",
];

export const SEED_VIRTUAL_LISTINGS: VirtualListing[] = [
  // === FOR BUYERS (RETAIL CONSUMER GOODS & SERVICES) ===
  {
    id: "VLAB-001",
    title: "Artisan Arabica Coffee Beans (500g)",
    description: "Freshly roasted local blend fulfilled with SoloHost QR packing proof.",
    category: "FOOD_BEVERAGE",
    audience: "BUYER",
    pricePi: 12.5,
    unitLabel: "500g bag",
    stockCount: 14,
    sellerHandle: "@roastery_kw",
    sellerNodeId: "SOLO-KW-104",
    sellerTrustScore: 96,
    sellerRating: 4.9,
    sellerReviewCount: 28,
    slaHours: 24,
  },
  {
    id: "VLAB-003",
    title: "USB-C Fast GaN Charger (65W)",
    description: "Compact travel charger with serial-sealed dispatch verification.",
    category: "ELECTRONICS",
    audience: "BUYER",
    pricePi: 15,
    unitLabel: "1 charger",
    stockCount: 10,
    sellerHandle: "@techhub_id",
    sellerNodeId: "SOLO-ID-088",
    sellerTrustScore: 92,
    sellerRating: 4.7,
    sellerReviewCount: 41,
    slaHours: 36,
  },
  {
    id: "VLAB-005",
    title: "Handwoven Cotton Tote & Patch Kit",
    description: "Locally stitched everyday market tote with QR authenticity tag.",
    category: "FASHION_APPAREL",
    audience: "BUYER",
    pricePi: 6.5,
    unitLabel: "1 tote kit",
    stockCount: 9,
    sellerHandle: "@loomcraft_mx",
    sellerNodeId: "SOLO-MX-041",
    sellerTrustScore: 91,
    sellerRating: 4.6,
    sellerReviewCount: 11,
    slaHours: 48,
  },
  {
    id: "VLAB-006",
    title: "Web3 Escrow & Soroban Mini-Course",
    description: "Downloadable slides & lab exercises covering 48h timelock patterns.",
    category: "EDUCATION_TRAINING",
    audience: "BUYER",
    pricePi: 5,
    unitLabel: "digital pass",
    stockCount: 50,
    sellerHandle: "@bazaar_mentor",
    sellerNodeId: "SOLO-ACAD-001",
    sellerTrustScore: 99,
    sellerRating: 4.9,
    sellerReviewCount: 64,
    slaHours: 1,
  },
  {
    id: "VLAB-B07",
    title: "Solar LED Courtyard Lantern & Powerbank",
    description: "Dual-charge warm ambient lantern with USB-C emergency phone backup.",
    category: "HOME_LIVING",
    audience: "BUYER",
    pricePi: 11,
    unitLabel: "1 lantern",
    stockCount: 12,
    sellerHandle: "@solarcraft_ph",
    sellerNodeId: "SOLO-PH-142",
    sellerTrustScore: 93,
    sellerRating: 4.8,
    sellerReviewCount: 22,
    slaHours: 36,
  },
  {
    id: "VLAB-B08",
    title: "Organic Shea & Calamansi Travel Balm Trio",
    description: "Small-batch botanical skin & lip balm tins with batch-verified QR seal.",
    category: "HEALTH_BEAUTY",
    audience: "BUYER",
    pricePi: 7.5,
    unitLabel: "3-tin set",
    stockCount: 16,
    sellerHandle: "@botanica_id",
    sellerNodeId: "SOLO-ID-205",
    sellerTrustScore: 95,
    sellerRating: 4.9,
    sellerReviewCount: 31,
    slaHours: 24,
  },
  {
    id: "VLAB-B09",
    title: "Home Split-AC Tune-Up & Filter Sanitization",
    description: "Scheduled local technician service verified on arrival via SoloHost PIN.",
    category: "LOCAL_SERVICES",
    audience: "BUYER",
    pricePi: 16,
    unitLabel: "1 service visit",
    stockCount: 6,
    sellerHandle: "@coolcare_ae",
    sellerNodeId: "SOLO-AE-077",
    sellerTrustScore: 94,
    sellerRating: 4.8,
    sellerReviewCount: 17,
    slaHours: 24,
  },
  {
    id: "VLAB-B10",
    title: "Personal Pi Budget & Escrow Receipt Tracker",
    description: "Offline-ready multilingual spreadsheet & printable trade receipt kit.",
    category: "DIGITAL_ASSET",
    audience: "BUYER",
    pricePi: 4.5,
    unitLabel: "template pack",
    stockCount: 40,
    sellerHandle: "@pioneer_tools",
    sellerNodeId: "SOLO-SG-019",
    sellerTrustScore: 97,
    sellerRating: 4.9,
    sellerReviewCount: 38,
    slaHours: 1,
  },

  // === FOR MERCHANTS (B2B WHOLESALE RESTOCK, POS HARDWARE & STOREFRONT OPS) ===
  {
    id: "VLAB-002",
    title: "Pi Browser Storefront Audit & RTL Polish",
    description: "384px mobile layout + Arabic RTL conversion review for Pi merchant shops.",
    category: "CONSULTING",
    audience: "MERCHANT",
    pricePi: 18,
    unitLabel: "storefront audit",
    stockCount: 8,
    sellerHandle: "@ui_steward_ph",
    sellerNodeId: "SOLO-PH-219",
    sellerTrustScore: 94,
    sellerRating: 4.8,
    sellerReviewCount: 19,
    slaHours: 48,
  },
  {
    id: "VLAB-004",
    title: "Managed SoloHost Node Setup Session",
    description: "1-hour live merchant onboarding for uptime shield & ledger reconciliation cron.",
    category: "NODE_HOSTING",
    audience: "MERCHANT",
    pricePi: 8,
    unitLabel: "1h ops session",
    stockCount: 10,
    sellerHandle: "@depin_ops_es",
    sellerNodeId: "SOLO-ES-312",
    sellerTrustScore: 98,
    sellerRating: 5.0,
    sellerReviewCount: 15,
    slaHours: 12,
  },
  {
    id: "VLAB-M01",
    title: "Wholesale Single-Origin Coffee Case (6 × 250g)",
    description: "B2B roastery case ready to unbundle and resell individually in your storefront.",
    category: "FOOD_BEVERAGE",
    audience: "MERCHANT",
    pricePi: 24,
    unitLabel: "case of 6 bags",
    stockCount: 6,
    sellerHandle: "@roastery_kw",
    sellerNodeId: "SOLO-KW-104",
    sellerTrustScore: 96,
    sellerRating: 4.9,
    sellerReviewCount: 24,
    slaHours: 24,
    wholesaleSpec: {
      retailTitle: "Single-Origin Pour-Over Coffee (250g)",
      retailDescription: "Fresh 250g retail pouch fulfilled from verified Merchant wholesale lot.",
      unitCount: 6,
      unitLabel: "250g pouch",
      suggestedRetailPi: 5.5,
    },
  },
  {
    id: "VLAB-M02",
    title: "Wholesale Braided 100W USB-C Cable Lot (10 Units)",
    description: "Merchant restock carton of E-marker PD cables with individual retail sleeves.",
    category: "ELECTRONICS",
    audience: "MERCHANT",
    pricePi: 19,
    unitLabel: "box of 10 units",
    stockCount: 7,
    sellerHandle: "@techhub_id",
    sellerNodeId: "SOLO-ID-088",
    sellerTrustScore: 92,
    sellerRating: 4.8,
    sellerReviewCount: 29,
    slaHours: 36,
    wholesaleSpec: {
      retailTitle: "Braided 100W USB-C Fast Cable (2m)",
      retailDescription: "2-meter braided USB-C PD cable dispatched with serial QR verification.",
      unitCount: 10,
      unitLabel: "1 cable",
      suggestedRetailPi: 2.8,
    },
  },
  {
    id: "VLAB-M03",
    title: "Wholesale Artisan Spice & Raw Honey Lot (5 Sets)",
    description: "Bulk merchant gift-set carton sealed for local retail resale.",
    category: "LOCAL_RETAIL",
    audience: "MERCHANT",
    pricePi: 20,
    unitLabel: "lot of 5 sets",
    stockCount: 5,
    sellerHandle: "@souk_harvest",
    sellerNodeId: "SOLO-OM-063",
    sellerTrustScore: 95,
    sellerRating: 4.9,
    sellerReviewCount: 18,
    slaHours: 36,
    wholesaleSpec: {
      retailTitle: "Artisan Spice & Raw Honey Gift Duo",
      retailDescription: "Culinary spice & raw blossom honey gift box with QR origin seal.",
      unitCount: 5,
      unitLabel: "gift duo",
      suggestedRetailPi: 5.6,
    },
  },
  {
    id: "VLAB-M04",
    title: "Countertop QR & NFC Thermal POS Starter Kit",
    description: "58mm Bluetooth thermal receipt printer + acrylic Bazaar 48h Escrow QR stand.",
    category: "ELECTRONICS",
    audience: "MERCHANT",
    pricePi: 26,
    unitLabel: "1 POS kit",
    stockCount: 5,
    sellerHandle: "@bazaar_pos_hw",
    sellerNodeId: "SOLO-MY-118",
    sellerTrustScore: 97,
    sellerRating: 4.9,
    sellerReviewCount: 33,
    slaHours: 48,
  },
  {
    id: "VLAB-M05",
    title: "Tamper-Evident Escrow QR Dispatch Seals (250 Roll)",
    description: "Serialized holographic proof stickers to protect merchant handoffs against disputes.",
    category: "OTHER",
    audience: "MERCHANT",
    pricePi: 9.5,
    unitLabel: "250-seal roll",
    stockCount: 15,
    sellerHandle: "@packshield_cn",
    sellerNodeId: "SOLO-CN-052",
    sellerTrustScore: 93,
    sellerRating: 4.7,
    sellerReviewCount: 44,
    slaHours: 24,
  },
  {
    id: "VLAB-M06",
    title: "AI Product Photo Cleanup & Global-6 Listing Pack",
    description: "Batch studio background cleanup + EN/TL/AR/ES/ID/ZH copy for up to 25 merchant SKUs.",
    category: "COMPUTE",
    audience: "MERCHANT",
    pricePi: 11.5,
    unitLabel: "25-SKU batch",
    stockCount: 20,
    sellerHandle: "@mesh_ai_studio",
    sellerNodeId: "SOLO-VN-091",
    sellerTrustScore: 96,
    sellerRating: 4.9,
    sellerReviewCount: 27,
    slaHours: 12,
  },
];

export const MERCHANT_STUDIO_TEMPLATES: readonly MerchantStudioTemplate[] = [
  {
    id: "TPL-RETAIL-GOODS",
    label: "Buyer Retail Craft",
    audience: "BUYER",
    category: "LOCAL_RETAIL",
    title: "Handmade Full-Grain Leather Cardholder",
    description: "Saddle-stitched 4-slot wallet shipped with SoloHost QR tamper seal.",
    pricePi: 8.5,
    stockCount: 10,
    unitLabel: "1 cardholder",
    slaHours: 24,
  },
  {
    id: "TPL-RETAIL-SERVICE",
    label: "Buyer Local Service",
    audience: "BUYER",
    category: "LOCAL_SERVICES",
    title: "Same-Day Metro Courier & Parcel Drop",
    description: "Door-to-door local parcel delivery confirmed with live QR handoff code.",
    pricePi: 6,
    stockCount: 8,
    unitLabel: "1 delivery trip",
    slaHours: 12,
  },
  {
    id: "TPL-B2B-WHOLESALE",
    label: "Merchant B2B Wholesale",
    audience: "MERCHANT",
    category: "FOOD_BEVERAGE",
    title: "Wholesale Cold-Brew Concentrate Case (8 × 500ml)",
    description: "B2B cafe & shop restock case with individual tamper-evident retail bottles.",
    pricePi: 21,
    stockCount: 4,
    unitLabel: "case of 8 bottles",
    slaHours: 24,
    wholesaleSpec: {
      retailTitle: "Artisan Cold-Brew Concentrate (500ml)",
      retailDescription: "Ready-to-pour 500ml cold-brew bottle from verified wholesale batch.",
      unitCount: 8,
      unitLabel: "500ml bottle",
      suggestedRetailPi: 3.8,
    },
  },
  {
    id: "TPL-B2B-POS-OPS",
    label: "Merchant POS / Infra",
    audience: "MERCHANT",
    category: "NODE_HOSTING",
    title: "Merchant Webhook & Inventory Sync Calibration",
    description: "Remote setup for automated stock alerts and 48h escrow receipt webhooks.",
    pricePi: 14,
    stockCount: 6,
    unitLabel: "1 store setup",
    slaHours: 24,
  },
] as const;

function roundPi(val: number): number {
  return Number(val.toFixed(4));
}

/** Deterministic pseudo-hex transaction ID for repeatable lab invariants. */
export function makeVirtualTxid(seed: string, ledgerSeq: number): string {
  let h1 = 0xdeadbeef ^ ledgerSeq;
  let h2 = 0x41c6ce57 ^ seed.length;
  const full = `${seed}:${ledgerSeq}`;
  for (let i = 0; i < full.length; i += 1) {
    const ch = full.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  const part = (n: number) => (n >>> 0).toString(16).padStart(8, "0");
  return `${part(h1)}${part(h2)}${part(h1 ^ 0x9e3779b9)}${part(h2 ^ 0x85ebca6b)}${part(h1 + h2)}${part(h2 - h1)}${part(h1 * 3)}${part(h2 * 5)}`.slice(
    0,
    64
  );
}

function selectDeterministicElders(orderId: string): string[] {
  let hash = 0;
  for (let i = 0; i < orderId.length; i += 1) {
    hash = (hash * 31 + orderId.charCodeAt(i)) >>> 0;
  }
  const picked: string[] = [];
  let cursor = hash % ELDER_POOL.length;
  while (picked.length < 5) {
    const candidate = ELDER_POOL[cursor % ELDER_POOL.length];
    if (!picked.includes(candidate)) picked.push(candidate);
    cursor += 1;
  }
  return picked;
}

export function createInitialVirtualMarketState(): VirtualMarketState {
  return {
    buyerBalancePi: INITIAL_VIRTUAL_BUYER_PI,
    escrowVaultPi: 0,
    sellerEarnedPi: 0,
    merchantTaxReservePi: 0,
    levyTreasuryPi: 0,
    merchantCountryCode: "UNSPECIFIED",
    buyerCountryCode: "UNSPECIFIED",
    merchantTaxStatus: "REGISTERED",
    trustScore: 80,
    virtualClockHours: 0,
    ledgerSeq: 5401200,
    orderCounter: 0,
    listings: SEED_VIRTUAL_LISTINGS.map((l) => ({
      ...l,
      wholesaleSpec: l.wholesaleSpec ? { ...l.wholesaleSpec } : undefined,
    })),
    orders: [],
    ledger: [],
  };
}

/**
 * Configures the active Merchant & Buyer country tax corridor inside the Academy Virtual Lab.
 * When `UNSPECIFIED` (default), 0% statutory tax and standard 1.50% (150 bps) levy apply.
 * When a country corridor is selected, `evaluateCountryAdaptiveTax` computes exact TAX_INCLUSIVE
 * non-custodial Merchant Tax Reserve + country-tax-cushioned Protocol Levy!
 */
export function setVirtualTaxCorridor(
  state: VirtualMarketState,
  corridor: {
    merchantCountryCode?: string;
    buyerCountryCode?: string;
    merchantTaxStatus?: MerchantTaxStatus;
  }
): VirtualMarketState {
  const merchantCountryCode =
    corridor.merchantCountryCode !== undefined
      ? resolveCountryTaxCode(corridor.merchantCountryCode)
      : state.merchantCountryCode;
  const buyerCountryCode =
    corridor.buyerCountryCode !== undefined
      ? resolveCountryTaxCode(corridor.buyerCountryCode)
      : state.buyerCountryCode;
  const merchantTaxStatus: MerchantTaxStatus =
    corridor.merchantTaxStatus === "SME_EXEMPT" ? "SME_EXEMPT" : "REGISTERED";

  return {
    ...state,
    merchantCountryCode,
    buyerCountryCode,
    merchantTaxStatus,
  };
}

function appendTx(
  state: VirtualMarketState,
  tx: Omit<VirtualLedgerTx, "txid" | "ledgerSeq" | "feePi" | "atHour">
): VirtualMarketState {
  const nextSeq = state.ledgerSeq + 1;
  const entry: VirtualLedgerTx = {
    txid: makeVirtualTxid(`${tx.kind}:${tx.orderId ?? "MKT"}`, nextSeq),
    ledgerSeq: nextSeq,
    feePi: 0.01,
    atHour: state.virtualClockHours,
    ...tx,
  };
  return {
    ...state,
    ledgerSeq: nextSeq,
    ledger: [entry, ...state.ledger].slice(0, 60),
  };
}

export function computeVirtualLevySplit(pricePi: number): {
  levyPi: number;
  sellerNetPi: number;
} {
  const levyPi = roundPi((pricePi * VIRTUAL_LEVY_BPS) / 10_000);
  const sellerNetPi = roundPi(pricePi - levyPi);
  return { levyPi, sellerNetPi };
}

export function lockVirtualEscrowOrder(
  state: VirtualMarketState,
  listingId: string
): EngineResult {
  const listing = state.listings.find((l) => l.id === listingId);
  if (!listing) return { ok: false, error: "LISTING_NOT_FOUND", state };
  if (listing.stockCount <= 0) {
    return { ok: false, error: "OUT_OF_STOCK", state };
  }
  if (state.buyerBalancePi < listing.pricePi) {
    return { ok: false, error: "INSUFFICIENT_VIRTUAL_PI", state };
  }

  const nextCounter = state.orderCounter + 1;
  const orderId = `VESC_${String(nextCounter).padStart(4, "0")}`;
  const corridorActive =
    state.merchantCountryCode !== "UNSPECIFIED" ||
    state.buyerCountryCode !== "UNSPECIFIED";

  let levyPi: number;
  let sellerNetPi: number;
  let countryTaxPi = 0;
  let countryTaxBps = 0;
  let protocolLevyBps = VIRTUAL_LEVY_BPS;
  let taxJurisdictionCode = "UNSPECIFIED";
  let taxAuthorityLabel = "Unconfigured (0%)";
  let taxNexusRule: TaxNexusRule = "JURISDICTION_NO_INDIRECT_TAX";

  if (corridorActive) {
    const quote = evaluateCountryAdaptiveTax({
      amountPi: listing.pricePi,
      merchantCountry: state.merchantCountryCode,
      buyerCountry:
        state.buyerCountryCode === "UNSPECIFIED"
          ? state.merchantCountryCode
          : state.buyerCountryCode,
      category: listing.category,
      buyerAudience: listing.audience,
      merchantTaxStatus: state.merchantTaxStatus,
      pricingMode: "TAX_INCLUSIVE",
      protocolLevySchedule: "STANDARD_ESCROW_150",
      trustScore: state.trustScore,
    });
    countryTaxBps = quote.effectiveCountryTaxBps;
    protocolLevyBps = quote.protocolLevy.effectiveProtocolLevyBps;
    taxJurisdictionCode = quote.taxingJurisdictionCode;
    taxAuthorityLabel = quote.profile.taxAuthorityLabel;
    taxNexusRule = quote.nexusRule;
    countryTaxPi = roundPi(Number(quote.countryTaxPiStroops) / 10_000_000);
    levyPi = roundPi(Number(quote.protocolLevyPiStroops) / 10_000_000);
    sellerNetPi = roundPi(listing.pricePi - countryTaxPi - levyPi);
  } else {
    const std = computeVirtualLevySplit(listing.pricePi);
    levyPi = std.levyPi;
    sellerNetPi = std.sellerNetPi;
  }

  const lockTxid = makeVirtualTxid(`LOCK:${orderId}`, state.ledgerSeq + 1);

  const order: VirtualOrder = {
    orderId,
    listingId: listing.id,
    listingTitle: listing.title,
    category: listing.category,
    audience: listing.audience,
    unitLabel: listing.unitLabel,
    sellerHandle: listing.sellerHandle,
    sellerNodeId: listing.sellerNodeId,
    pricePi: listing.pricePi,
    status: "LOCKED",
    lockTxid,
    createdAtHour: state.virtualClockHours,
    elderPanel: [],
    elderVotes: { buyer: 0, seller: 0 },
    levyPi,
    sellerNetPi,
    countryTaxPi,
    countryTaxBps,
    protocolLevyBps,
    taxJurisdictionCode,
    taxAuthorityLabel,
    taxNexusRule,
    messages: [],
    wholesaleSpec: listing.wholesaleSpec ? { ...listing.wholesaleSpec } : undefined,
  };

  const nextListings = state.listings.map((l) =>
    l.id === listing.id ? { ...l, stockCount: Math.max(0, l.stockCount - 1) } : l
  );

  let next: VirtualMarketState = {
    ...state,
    buyerBalancePi: roundPi(state.buyerBalancePi - listing.pricePi),
    escrowVaultPi: roundPi(state.escrowVaultPi + listing.pricePi),
    orderCounter: nextCounter,
    listings: nextListings,
    orders: [order, ...state.orders],
  };

  next = appendTx(next, {
    kind: "ESCROW_LOCK",
    orderId,
    amountPi: listing.pricePi,
    memo: `BZR_LOCK:${orderId}`,
    payload: {
      contractMethod: "lock_escrow",
      escrowId: orderId,
      listingId: listing.id,
      audience: listing.audience,
      amountPi: listing.pricePi,
      remainingStock: Math.max(0, listing.stockCount - 1),
      timelockHours: ESCROW_INSPECTION_HOURS,
      simulated: true,
    },
  });

  return { ok: true, state: next };
}

export function markVirtualOrderDelivered(
  state: VirtualMarketState,
  orderId: string,
  deliveryProof = "SoloHost dispatch sealed with QR handoff proof."
): EngineResult {
  const target = state.orders.find((o) => o.orderId === orderId);
  if (!target) return { ok: false, error: "ORDER_NOT_FOUND", state };
  if (target.status !== "LOCKED") {
    return { ok: false, error: "ONLY_LOCKED_ORDER_CAN_DELIVER", state };
  }

  const cleanProof = deliveryProof.trim().slice(0, 180) || "Delivered via SoloHost.";
  const nextOrders = state.orders.map((o) =>
    o.orderId === orderId
      ? {
          ...o,
          status: "DELIVERED" as const,
          deliveredAtHour: state.virtualClockHours,
          deliveryProof: cleanProof,
        }
      : o
  );

  const next = appendTx(
    { ...state, orders: nextOrders },
    {
      kind: "SELLER_DELIVER",
      orderId,
      amountPi: 0,
      memo: `BZR_DELIVER:${orderId}`,
      payload: {
        escrowId: orderId,
        sellerNodeId: target.sellerNodeId,
        inspectionEndsAtHour: state.virtualClockHours + ESCROW_INSPECTION_HOURS,
        proof: cleanProof,
      },
    }
  );

  return { ok: true, state: next };
}

export function releaseVirtualOrder(
  state: VirtualMarketState,
  orderId: string,
  viaAutoRelease = false
): EngineResult {
  const target = state.orders.find((o) => o.orderId === orderId);
  if (!target) return { ok: false, error: "ORDER_NOT_FOUND", state };
  if (target.status === "DISPUTED") {
    return { ok: false, error: "DISPUTE_BLOCKS_RELEASE", state };
  }
  if (target.status !== "DELIVERED") {
    return { ok: false, error: "ORDER_MUST_BE_DELIVERED", state };
  }

  const settleTxid = makeVirtualTxid(`REL:${orderId}`, state.ledgerSeq + 1);
  const nextOrders = state.orders.map((o) =>
    o.orderId === orderId
      ? { ...o, status: "RELEASED" as const, settlementTxid: settleTxid }
      : o
  );

  const taxReserveDelta = target.countryTaxPi ?? 0;
  let next: VirtualMarketState = {
    ...state,
    escrowVaultPi: roundPi(Math.max(0, state.escrowVaultPi - target.pricePi)),
    sellerEarnedPi: roundPi(state.sellerEarnedPi + target.sellerNetPi),
    merchantTaxReservePi: roundPi(
      (state.merchantTaxReservePi ?? 0) + taxReserveDelta
    ),
    levyTreasuryPi: roundPi(state.levyTreasuryPi + target.levyPi),
    trustScore: Math.min(100, state.trustScore + 2),
    orders: nextOrders,
  };

  next = appendTx(next, {
    kind: viaAutoRelease ? "AUTO_RELEASE_48H" : "ESCROW_RELEASE",
    orderId,
    amountPi: target.sellerNetPi,
    memo: viaAutoRelease ? `BZR_AUTO48:${orderId}` : `BZR_REL:${orderId}`,
    payload: {
      escrowId: orderId,
      audience: target.audience,
      sellerNetPi: target.sellerNetPi,
      merchantTaxReservePi: taxReserveDelta,
      countryTaxBps: target.countryTaxBps ?? 0,
      taxJurisdictionCode: target.taxJurisdictionCode ?? "UNSPECIFIED",
      taxNexusRule: target.taxNexusRule ?? "JURISDICTION_NO_INDIRECT_TAX",
      levyPi: target.levyPi,
      levyBps: target.protocolLevyBps ?? VIRTUAL_LEVY_BPS,
      trigger: viaAutoRelease ? "CRON_48H_TIMELOCK" : "BUYER_CONFIRMED",
    },
  });

  next = appendTx(next, {
    kind: "LEVY_SETTLE",
    orderId,
    amountPi: target.levyPi,
    memo: `BZR_LEVY:${orderId}`,
    payload: { treasury: "COMMUNITY_POOL", bps: VIRTUAL_LEVY_BPS, amountPi: target.levyPi },
  });

  return { ok: true, state: next };
}

/** Advances virtual clock by `hours` and auto-releases any eligible DELIVERED orders >= 48h. */
export function advanceVirtualClock(
  state: VirtualMarketState,
  hours: number
): VirtualMarketState {
  const safeHours = Math.max(0, Math.trunc(hours));
  let next: VirtualMarketState = {
    ...state,
    virtualClockHours: state.virtualClockHours + safeHours,
  };

  const eligibleIds = next.orders
    .filter(
      (o) =>
        o.status === "DELIVERED" &&
        typeof o.deliveredAtHour === "number" &&
        next.virtualClockHours - o.deliveredAtHour >= ESCROW_INSPECTION_HOURS
    )
    .map((o) => o.orderId);

  for (const orderId of eligibleIds) {
    const res = releaseVirtualOrder(next, orderId, true);
    if (res.ok) next = res.state;
  }

  return next;
}

export function openVirtualDispute(
  state: VirtualMarketState,
  orderId: string,
  reason = "Item condition does not match listing description."
): EngineResult {
  const target = state.orders.find((o) => o.orderId === orderId);
  if (!target) return { ok: false, error: "ORDER_NOT_FOUND", state };
  if (target.status !== "DELIVERED" && target.status !== "LOCKED") {
    return { ok: false, error: "ORDER_NOT_DISPUTABLE", state };
  }

  const elderPanel = selectDeterministicElders(orderId);
  const cleanReason = reason.trim().slice(0, 200) || "Dispute opened by buyer.";

  const nextOrders = state.orders.map((o) =>
    o.orderId === orderId
      ? {
          ...o,
          status: "DISPUTED" as const,
          disputeReason: cleanReason,
          disputeOpenedAtHour: state.virtualClockHours,
          elderPanel,
          elderVotes: { buyer: 0, seller: 0 },
        }
      : o
  );

  const next = appendTx(
    { ...state, orders: nextOrders },
    {
      kind: "DISPUTE_OPEN",
      orderId,
      amountPi: 0,
      memo: `BZR_DISP:${orderId}`,
      payload: {
        escrowId: orderId,
        slaHours: DISPUTE_SLA_HOURS,
        elderPanel,
        reason: cleanReason,
      },
    }
  );

  return { ok: true, state: next };
}

export function resolveVirtualDisputeByElders(
  state: VirtualMarketState,
  orderId: string,
  winner: "BUYER" | "SELLER"
): EngineResult {
  const target = state.orders.find((o) => o.orderId === orderId);
  if (!target) return { ok: false, error: "ORDER_NOT_FOUND", state };
  if (target.status !== "DISPUTED") {
    return { ok: false, error: "ORDER_NOT_DISPUTED", state };
  }

  const settleTxid = makeVirtualTxid(`VRD:${orderId}:${winner}`, state.ledgerSeq + 1);
  const nextStatus: VirtualOrderStatus =
    winner === "BUYER" ? "RESOLVED_BUYER" : "RESOLVED_SELLER";

  const nextOrders = state.orders.map((o) =>
    o.orderId === orderId
      ? {
          ...o,
          status: nextStatus,
          settlementTxid: settleTxid,
          elderVotes:
            winner === "BUYER"
              ? { buyer: 4, seller: 1 }
              : { buyer: 1, seller: 4 },
        }
      : o
  );

  // Restore reserved inventory unit if the order is refunded back to the buyer
  const nextListings =
    winner === "BUYER"
      ? state.listings.map((l) =>
          l.id === target.listingId ? { ...l, stockCount: l.stockCount + 1 } : l
        )
      : state.listings;

  const elderTaxDelta = winner === "SELLER" ? target.countryTaxPi ?? 0 : 0;
  let next: VirtualMarketState = {
    ...state,
    escrowVaultPi: roundPi(Math.max(0, state.escrowVaultPi - target.pricePi)),
    buyerBalancePi:
      winner === "BUYER"
        ? roundPi(state.buyerBalancePi + target.pricePi)
        : state.buyerBalancePi,
    sellerEarnedPi:
      winner === "SELLER"
        ? roundPi(state.sellerEarnedPi + target.sellerNetPi)
        : state.sellerEarnedPi,
    merchantTaxReservePi:
      winner === "SELLER"
        ? roundPi((state.merchantTaxReservePi ?? 0) + elderTaxDelta)
        : state.merchantTaxReservePi,
    levyTreasuryPi:
      winner === "SELLER"
        ? roundPi(state.levyTreasuryPi + target.levyPi)
        : state.levyTreasuryPi,
    listings: nextListings,
    orders: nextOrders,
  };

  next = appendTx(next, {
    kind: "ELDER_VERDICT",
    orderId,
    amountPi: winner === "BUYER" ? target.pricePi : target.sellerNetPi,
    memo: `BZR_5ELDER:${winner}`,
    payload: {
      escrowId: orderId,
      winner,
      quorum: "4/5",
      elderPanel: target.elderPanel,
      refundedPi: winner === "BUYER" ? target.pricePi : 0,
      releasedNetPi: winner === "SELLER" ? target.sellerNetPi : 0,
      stockRestored: winner === "BUYER",
    },
  });

  return { ok: true, state: next };
}

export function postVirtualOrderMessage(
  state: VirtualMarketState,
  orderId: string,
  role: VirtualRole,
  body: string
): EngineResult {
  if (role === "ELDER") {
    return { ok: false, error: "ELDER_READ_ONLY", state };
  }
  const cleanBody = body.trim().slice(0, 240);
  if (!cleanBody) {
    return { ok: false, error: "EMPTY_MESSAGE", state };
  }
  const target = state.orders.find((o) => o.orderId === orderId);
  if (!target) return { ok: false, error: "ORDER_NOT_FOUND", state };

  const msg: VirtualMessage = {
    id: `MSG_${target.messages.length + 1}`,
    senderRole: role,
    senderHandle: role === "BUYER" ? "@you_pioneer" : target.sellerHandle,
    body: cleanBody,
    atHour: state.virtualClockHours,
  };

  const nextOrders = state.orders.map((o) =>
    o.orderId === orderId ? { ...o, messages: [...o.messages, msg] } : o
  );

  return { ok: true, state: { ...state, orders: nextOrders } };
}

export function submitVirtualVerifiedReview(
  state: VirtualMarketState,
  orderId: string,
  rating: number,
  comment: string
): EngineResult {
  const target = state.orders.find((o) => o.orderId === orderId);
  if (!target) return { ok: false, error: "ORDER_NOT_FOUND", state };
  if (target.status !== "RELEASED") {
    return { ok: false, error: "REVIEW_REQUIRES_RELEASED_ESCROW", state };
  }
  if (target.review) {
    return { ok: false, error: "REVIEW_ALREADY_SUBMITTED", state };
  }
  const cleanRating = Math.round(rating);
  if (!Number.isFinite(cleanRating) || cleanRating < 1 || cleanRating > 5) {
    return { ok: false, error: "INVALID_RATING", state };
  }

  const review: VirtualReview = {
    rating: cleanRating,
    comment: comment.trim().slice(0, 200),
    buyerHandle: "@you_pioneer",
    atHour: state.virtualClockHours,
  };

  const nextOrders = state.orders.map((o) =>
    o.orderId === orderId ? { ...o, review } : o
  );
  const nextListings = state.listings.map((l) => {
    if (l.id !== target.listingId) return l;
    const total = l.sellerRating * l.sellerReviewCount + cleanRating;
    const count = l.sellerReviewCount + 1;
    return {
      ...l,
      sellerReviewCount: count,
      sellerRating: Number((total / count).toFixed(1)),
    };
  });

  const next = appendTx(
    { ...state, orders: nextOrders, listings: nextListings },
    {
      kind: "VERIFIED_REVIEW",
      orderId,
      amountPi: 0,
      memo: `BZR_REV:${cleanRating}STAR`,
      payload: { escrowId: orderId, listingId: target.listingId, rating: cleanRating },
    }
  );

  return { ok: true, state: next };
}

export function publishVirtualListing(
  state: VirtualMarketState,
  input: {
    title: string;
    description: string;
    category: MarketplaceCategory;
    pricePi: number;
    audience?: ListingAudience;
    stockCount?: number;
    unitLabel?: string;
    slaHours?: number;
    wholesaleSpec?: WholesaleRestockSpec;
  }
): EngineResult {
  const title = input.title.trim();
  const description = input.description.trim();
  const pricePi = roundPi(Number(input.pricePi));
  const stockCount = Math.max(1, Math.min(500, Math.trunc(Number(input.stockCount ?? 10) || 10)));
  const audience: ListingAudience = input.audience === "MERCHANT" ? "MERCHANT" : "BUYER";
  const unitLabel =
    (input.unitLabel ?? "").trim().slice(0, 32) ||
    (audience === "MERCHANT" ? "1 B2B lot" : "1 unit");

  if (title.length < 3 || description.length < 6 || !Number.isFinite(pricePi) || pricePi <= 0) {
    return { ok: false, error: "INVALID_LISTING_INPUT", state };
  }

  const id = `VLAB-U${String(state.listings.length + 1).padStart(2, "0")}`;
  const listing: VirtualListing = {
    id,
    title: title.slice(0, 80),
    description: description.slice(0, 180),
    category: input.category,
    audience,
    pricePi,
    unitLabel,
    stockCount,
    sellerHandle: "@you_pioneer",
    sellerNodeId: "SOLO-YOU-001",
    sellerTrustScore: state.trustScore,
    sellerRating: 5.0,
    sellerReviewCount: 0,
    slaHours: Math.max(1, Math.min(72, Math.trunc(input.slaHours ?? 24))),
    isUserCreated: true,
    wholesaleSpec:
      audience === "MERCHANT" && input.wholesaleSpec
        ? { ...input.wholesaleSpec }
        : undefined,
  };

  const next = appendTx(
    { ...state, listings: [listing, ...state.listings] },
    {
      kind: "LISTING_PUBLISH",
      amountPi: 0,
      memo: `BZR_LIST:${id}`,
      payload: {
        listingId: id,
        audience: listing.audience,
        category: listing.category,
        pricePi: listing.pricePi,
        stockCount: listing.stockCount,
      },
    }
  );

  return { ok: true, state: next };
}

/**
 * Converts a settled (`RELEASED`) Merchant B2B wholesale order into a multi-unit
 * Buyer-facing retail storefront listing owned by `@you_pioneer` (or replenishes stock
 * if a retail SKU with the exact title already exists for `@you_pioneer`).
 */
export function restockWholesaleOrderToStorefront(
  state: VirtualMarketState,
  orderId: string,
  customRetailPricePi?: number
): EngineResult {
  const order = state.orders.find((o) => o.orderId === orderId);
  if (!order) return { ok: false, error: "ORDER_NOT_FOUND", state };
  if (order.status !== "RELEASED") {
    return { ok: false, error: "WHOLESALE_RESTOCK_REQUIRES_RELEASED_ORDER", state };
  }
  if (!order.wholesaleSpec) {
    return { ok: false, error: "ORDER_NOT_WHOLESALE_BUNDLE", state };
  }
  if (order.restockedListingId) {
    return { ok: false, error: "WHOLESALE_ORDER_ALREADY_RESTOCKED", state };
  }

  const spec = order.wholesaleSpec;
  const retailPricePi = roundPi(
    Number(
      customRetailPricePi !== undefined ? customRetailPricePi : spec.suggestedRetailPi
    )
  );
  if (!Number.isFinite(retailPricePi) || retailPricePi <= 0) {
    return { ok: false, error: "INVALID_RETAIL_PRICE", state };
  }

  const unitCostPi = roundPi(order.pricePi / Math.max(1, spec.unitCount));
  const existing = state.listings.find(
    (l) =>
      l.isUserCreated &&
      l.audience === "BUYER" &&
      l.title.toLowerCase() === spec.retailTitle.toLowerCase()
  );

  let targetListingId: string;
  let nextListings: VirtualListing[];

  if (existing) {
    targetListingId = existing.id;
    nextListings = state.listings.map((l) =>
      l.id === existing.id
        ? {
            ...l,
            pricePi: retailPricePi,
            stockCount: l.stockCount + spec.unitCount,
            wholesaleSourceOrderId: order.orderId,
            unitCostPi,
          }
        : l
    );
  } else {
    targetListingId = `VLAB-R${String(state.listings.length + 1).padStart(2, "0")}`;
    const retailListing: VirtualListing = {
      id: targetListingId,
      title: spec.retailTitle,
      description: spec.retailDescription,
      category: order.category,
      audience: "BUYER",
      pricePi: retailPricePi,
      unitLabel: spec.unitLabel,
      stockCount: spec.unitCount,
      sellerHandle: "@you_pioneer",
      sellerNodeId: "SOLO-YOU-001",
      sellerTrustScore: state.trustScore,
      sellerRating: 5.0,
      sellerReviewCount: 0,
      slaHours: 24,
      isUserCreated: true,
      wholesaleSourceOrderId: order.orderId,
      unitCostPi,
    };
    nextListings = [retailListing, ...state.listings];
  }

  const nextOrders = state.orders.map((o) =>
    o.orderId === order.orderId ? { ...o, restockedListingId: targetListingId } : o
  );

  const next = appendTx(
    { ...state, listings: nextListings, orders: nextOrders },
    {
      kind: "MERCHANT_RESTOCK",
      orderId: order.orderId,
      amountPi: 0,
      memo: `BZR_RESTOCK:${targetListingId}`,
      payload: {
        sourceOrderId: order.orderId,
        retailListingId: targetListingId,
        unitsAdded: spec.unitCount,
        unitCostPi,
        retailPricePi,
        projectedGrossPi: roundPi(retailPricePi * spec.unitCount),
      },
    }
  );

  return { ok: true, state: next };
}

/**
 * Allows the Pioneer Merchant (`@you_pioneer`) to replenish stock units on one of their
 * user-created storefront listings during lab practice.
 */
export function restockMerchantListing(
  state: VirtualMarketState,
  listingId: string,
  addUnits = 5
): EngineResult {
  const target = state.listings.find((l) => l.id === listingId);
  if (!target) return { ok: false, error: "LISTING_NOT_FOUND", state };
  if (!target.isUserCreated) {
    return { ok: false, error: "ONLY_MERCHANT_OWNED_LISTING_CAN_RESTOCK", state };
  }
  const units = Math.max(1, Math.min(100, Math.trunc(addUnits)));
  const newStock = Math.min(500, target.stockCount + units);

  const nextListings = state.listings.map((l) =>
    l.id === listingId ? { ...l, stockCount: newStock } : l
  );

  const next = appendTx(
    { ...state, listings: nextListings },
    {
      kind: "MERCHANT_RESTOCK",
      amountPi: 0,
      memo: `BZR_STOCK:${listingId}:+${units}`,
      payload: {
        retailListingId: listingId,
        unitsAdded: units,
        stockCount: newStock,
      },
    }
  );

  return { ok: true, state: next };
}
