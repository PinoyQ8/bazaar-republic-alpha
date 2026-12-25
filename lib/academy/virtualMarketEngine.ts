// Location: lib/academy/virtualMarketEngine.ts
// Pure, deterministic Web3 Virtual Marketplace state machine for Bazaar Academy.
// Mirrors the exact Mainnet Bazaar Republic lifecycle without touching any DB or real Pi:
//   - 3-phase Pi checkout (Approve -> Sign -> Complete)
//   - 48h post-delivery escrow timelock & auto-release
//   - 1.5% (150 bps) transparent community levy
//   - Buyer <-> Seller order chat (read-only for 5-Elder dispute jury)
//   - 5-Elder VRF dispute selection & 3-of-5 quorum resolution
//   - Verified post-escrow review strictly gated on RELEASED status
//   - Virtual Pi Horizon event ledger

import type { MarketplaceCategory } from "@/lib/marketplace/categories";

export const INITIAL_VIRTUAL_BUYER_PI = 100;
export const VIRTUAL_LEVY_BPS = 150; // 1.50%
export const ESCROW_INSPECTION_HOURS = 48;
export const DISPUTE_SLA_HOURS = 72;

export type VirtualRole = "BUYER" | "SELLER" | "ELDER";

export type VirtualOrderStatus =
  | "LOCKED"
  | "DELIVERED"
  | "RELEASED"
  | "DISPUTED"
  | "RESOLVED_BUYER"
  | "RESOLVED_SELLER";

export interface VirtualListing {
  id: string;
  title: string;
  description: string;
  category: MarketplaceCategory;
  pricePi: number;
  sellerHandle: string;
  sellerNodeId: string;
  sellerTrustScore: number;
  sellerRating: number;
  sellerReviewCount: number;
  slaHours: number;
  isUserCreated?: boolean;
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
  messages: VirtualMessage[];
  review?: VirtualReview;
}

export type VirtualTxKind =
  | "LISTING_PUBLISH"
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
  levyTreasuryPi: number;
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
  {
    id: "VLAB-001",
    title: "Artisan Arabica Coffee Beans (500g)",
    description: "Freshly roasted local blend fulfilled with SoloHost QR packing proof.",
    category: "FOOD_BEVERAGE",
    pricePi: 12.5,
    sellerHandle: "@roastery_kw",
    sellerNodeId: "SOLO-KW-104",
    sellerTrustScore: 96,
    sellerRating: 4.9,
    sellerReviewCount: 28,
    slaHours: 24,
  },
  {
    id: "VLAB-002",
    title: "Pi Browser Storefront Audit & RTL Polish",
    description: "384px mobile layout + Arabic RTL review for Pi ecosystem apps.",
    category: "CONSULTING",
    pricePi: 18,
    sellerHandle: "@ui_steward_ph",
    sellerNodeId: "SOLO-PH-219",
    sellerTrustScore: 94,
    sellerRating: 4.8,
    sellerReviewCount: 19,
    slaHours: 48,
  },
  {
    id: "VLAB-003",
    title: "USB-C Fast GaN Charger (65W)",
    description: "Compact travel charger with serial-sealed dispatch verification.",
    category: "ELECTRONICS",
    pricePi: 15,
    sellerHandle: "@techhub_id",
    sellerNodeId: "SOLO-ID-088",
    sellerTrustScore: 92,
    sellerRating: 4.7,
    sellerReviewCount: 41,
    slaHours: 36,
  },
  {
    id: "VLAB-004",
    title: "Managed SoloHost Node Setup Session",
    description: "1-hour live onboarding for uptime shield & ledger reconciliation cron.",
    category: "NODE_HOSTING",
    pricePi: 8,
    sellerHandle: "@depin_ops_es",
    sellerNodeId: "SOLO-ES-312",
    sellerTrustScore: 98,
    sellerRating: 5.0,
    sellerReviewCount: 15,
    slaHours: 12,
  },
  {
    id: "VLAB-005",
    title: "Handwoven Cotton Tote & Patch Kit",
    description: "Locally stitched everyday market tote with QR authenticity tag.",
    category: "FASHION_APPAREL",
    pricePi: 6.5,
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
    pricePi: 5,
    sellerHandle: "@bazaar_mentor",
    sellerNodeId: "SOLO-ACAD-001",
    sellerTrustScore: 99,
    sellerRating: 4.9,
    sellerReviewCount: 64,
    slaHours: 1,
  },
];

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
    levyTreasuryPi: 0,
    trustScore: 80,
    virtualClockHours: 0,
    ledgerSeq: 5401200,
    orderCounter: 0,
    listings: SEED_VIRTUAL_LISTINGS.map((l) => ({ ...l })),
    orders: [],
    ledger: [],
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

function computeSplit(pricePi: number): { levyPi: number; sellerNetPi: number } {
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
  if (state.buyerBalancePi < listing.pricePi) {
    return { ok: false, error: "INSUFFICIENT_VIRTUAL_PI", state };
  }

  const nextCounter = state.orderCounter + 1;
  const orderId = `VESC_${String(nextCounter).padStart(4, "0")}`;
  const { levyPi, sellerNetPi } = computeSplit(listing.pricePi);
  const lockTxid = makeVirtualTxid(`LOCK:${orderId}`, state.ledgerSeq + 1);

  const order: VirtualOrder = {
    orderId,
    listingId: listing.id,
    listingTitle: listing.title,
    category: listing.category,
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
    messages: [],
  };

  let next: VirtualMarketState = {
    ...state,
    buyerBalancePi: roundPi(state.buyerBalancePi - listing.pricePi),
    escrowVaultPi: roundPi(state.escrowVaultPi + listing.pricePi),
    orderCounter: nextCounter,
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
      amountPi: listing.pricePi,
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

  let next: VirtualMarketState = {
    ...state,
    escrowVaultPi: roundPi(Math.max(0, state.escrowVaultPi - target.pricePi)),
    sellerEarnedPi: roundPi(state.sellerEarnedPi + target.sellerNetPi),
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
      sellerNetPi: target.sellerNetPi,
      levyPi: target.levyPi,
      levyBps: VIRTUAL_LEVY_BPS,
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
    levyTreasuryPi:
      winner === "SELLER"
        ? roundPi(state.levyTreasuryPi + target.levyPi)
        : state.levyTreasuryPi,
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
    slaHours?: number;
  }
): EngineResult {
  const title = input.title.trim();
  const description = input.description.trim();
  const pricePi = roundPi(Number(input.pricePi));
  if (title.length < 3 || description.length < 6 || !Number.isFinite(pricePi) || pricePi <= 0) {
    return { ok: false, error: "INVALID_LISTING_INPUT", state };
  }

  const id = `VLAB-U${String(state.listings.length + 1).padStart(2, "0")}`;
  const listing: VirtualListing = {
    id,
    title: title.slice(0, 80),
    description: description.slice(0, 180),
    category: input.category,
    pricePi,
    sellerHandle: "@you_pioneer",
    sellerNodeId: "SOLO-YOU-001",
    sellerTrustScore: state.trustScore,
    sellerRating: 5.0,
    sellerReviewCount: 0,
    slaHours: Math.max(1, Math.min(72, Math.trunc(input.slaHours ?? 24))),
    isUserCreated: true,
  };

  const next = appendTx(
    { ...state, listings: [listing, ...state.listings] },
    {
      kind: "LISTING_PUBLISH",
      amountPi: 0,
      memo: `BZR_LIST:${id}`,
      payload: { listingId: id, category: listing.category, pricePi: listing.pricePi },
    }
  );

  return { ok: true, state: next };
}
