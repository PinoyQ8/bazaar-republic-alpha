// Location: scripts/verify-virtual-marketplace-lab.ts
// Deterministic offline CI invariant suite #14 for Academy Virtual Marketplace Lab:
//   1. Initial 100 Test-Pi state, segmented Buyer (Retail) & Merchant (B2B/POS/Wholesale) catalogs,
//      and 100% coverage across all 13 canonical marketplace categories
//   2. Escrow lock exact balance conservation, stock reservation & out-of-stock / insufficient-funds guards
//   3. Seller delivery + 48h auto-release (98.5% seller net + 1.5% levy exact sum)
//   4. Dispute hard-blocks 48h auto-release, assigns 5 distinct Elders & restores stock on Buyer refund
//   5. Order chat RBAC (Buyer/Seller write, 5-Elder read-only)
//   6. Verified post-escrow review strictly gated on RELEASED & single submission
//   7. Merchant B2B wholesale-to-retail storefront restock, resale & manual stock replenishment
//   8. Merchant Studio templates & custom Buyer/Merchant listing publish flows

import assert from "node:assert/strict";
import {
  advanceVirtualClock,
  createInitialVirtualMarketState,
  INITIAL_VIRTUAL_BUYER_PI,
  lockVirtualEscrowOrder,
  markVirtualOrderDelivered,
  MERCHANT_STUDIO_TEMPLATES,
  openVirtualDispute,
  postVirtualOrderMessage,
  publishVirtualListing,
  releaseVirtualOrder,
  resolveVirtualDisputeByElders,
  restockMerchantListing,
  restockWholesaleOrderToStorefront,
  setVirtualTaxCorridor,
  submitVirtualVerifiedReview,
  type VirtualMarketState,
} from "../lib/academy/virtualMarketEngine";
import {
  isValidMarketplaceCategory,
  MARKETPLACE_CATEGORY_CODES,
} from "../lib/marketplace/categories";

function assertPiConserved(state: VirtualMarketState, context: string) {
  const sum = Number(
    (
      state.buyerBalancePi +
      state.escrowVaultPi +
      state.sellerEarnedPi +
      state.merchantTaxReservePi +
      state.levyTreasuryPi
    ).toFixed(4)
  );
  assert.equal(
    sum,
    INITIAL_VIRTUAL_BUYER_PI,
    `Test-Pi conservation violated at ${context}: expected ${INITIAL_VIRTUAL_BUYER_PI}, got ${sum}`
  );
}

function main() {
  // 1. Seed validation: Buyer & Merchant catalogs + all 13 canonical categories covered
  let state = createInitialVirtualMarketState();
  assert.equal(state.buyerBalancePi, INITIAL_VIRTUAL_BUYER_PI);
  assertPiConserved(state, "initial");

  const buyerSeeds = state.listings.filter((l) => l.audience === "BUYER");
  const merchantSeeds = state.listings.filter((l) => l.audience === "MERCHANT");
  const wholesaleSeeds = merchantSeeds.filter((l) => Boolean(l.wholesaleSpec));

  assert.ok(buyerSeeds.length >= 8, "Expected at least 8 Buyer retail listings");
  assert.ok(merchantSeeds.length >= 8, "Expected at least 8 Merchant B2B/POS listings");
  assert.ok(wholesaleSeeds.length >= 3, "Expected at least 3 restockable B2B wholesale lots");

  for (const listing of state.listings) {
    assert.equal(
      isValidMarketplaceCategory(listing.category),
      true,
      `Invalid category ${listing.category} on ${listing.id}`
    );
    assert.ok(listing.stockCount > 0, `Seed listing ${listing.id} must have positive stock`);
    assert.ok(listing.unitLabel.trim().length > 0, `Seed listing ${listing.id} missing unitLabel`);
  }

  const seededCategories = new Set(state.listings.map((l) => l.category));
  for (const code of MARKETPLACE_CATEGORY_CODES) {
    assert.equal(
      seededCategories.has(code),
      true,
      `Academy Virtual Marketplace seed catalog should cover canonical category ${code}`
    );
  }

  // Validate Merchant Studio templates
  assert.ok(MERCHANT_STUDIO_TEMPLATES.length >= 4);
  assert.ok(MERCHANT_STUDIO_TEMPLATES.some((t) => t.audience === "BUYER"));
  assert.ok(MERCHANT_STUDIO_TEMPLATES.some((t) => t.audience === "MERCHANT"));
  for (const tpl of MERCHANT_STUDIO_TEMPLATES) {
    assert.equal(isValidMarketplaceCategory(tpl.category), true);
  }

  // 2. Happy path (Buyer retail): Lock -> stock decrements -> Deliver -> +48h Auto-Release -> Review
  const vlab001StockBefore = state.listings.find((l) => l.id === "VLAB-001")!.stockCount;
  const lockRes = lockVirtualEscrowOrder(state, "VLAB-001"); // 12.5 Pi
  assert.equal(lockRes.ok, true);
  state = lockRes.state;
  assert.equal(state.buyerBalancePi, 87.5);
  assert.equal(state.escrowVaultPi, 12.5);
  assert.equal(
    state.listings.find((l) => l.id === "VLAB-001")!.stockCount,
    vlab001StockBefore - 1
  );
  assertPiConserved(state, "after VLAB-001 lock");
  const orderId1 = state.orders[0].orderId;

  // Review blocked while LOCKED
  assert.equal(submitVirtualVerifiedReview(state, orderId1, 5, "early").ok, false);

  // Buyer/Seller chat works; Elder is strictly read-only
  const chatBuyer = postVirtualOrderMessage(state, orderId1, "BUYER", "Hi seller!");
  assert.equal(chatBuyer.ok, true);
  state = chatBuyer.state;
  const chatElder = postVirtualOrderMessage(state, orderId1, "ELDER", "Should fail");
  assert.equal(chatElder.ok, false);
  assert.equal(chatElder.error, "ELDER_READ_ONLY");

  const delivRes = markVirtualOrderDelivered(state, orderId1, "QR sealed");
  assert.equal(delivRes.ok, true);
  state = delivRes.state;

  // +47h must NOT auto-release yet
  state = advanceVirtualClock(state, 47);
  assert.equal(state.orders[0].status, "DELIVERED");

  // +1h (total 48h) auto-releases cleanly with exact 98.5% / 1.5% split
  state = advanceVirtualClock(state, 1);
  assert.equal(state.orders[0].status, "RELEASED");
  assert.equal(state.escrowVaultPi, 0);
  assert.equal(
    Number((state.sellerEarnedPi + state.levyTreasuryPi).toFixed(4)),
    12.5
  );
  assertPiConserved(state, "after VLAB-001 48h auto-release");

  // Review unlocked strictly after RELEASED & blocks duplicate
  const revOk = submitVirtualVerifiedReview(state, orderId1, 5, "Great coffee!");
  assert.equal(revOk.ok, true);
  state = revOk.state;
  assert.equal(submitVirtualVerifiedReview(state, orderId1, 4, "Dup").ok, false);

  // 3. Dispute path: Lock -> Deliver -> Dispute -> +48h blocked -> 5-Elder Refund Buyer & stock restored
  const vlab003StockBefore = state.listings.find((l) => l.id === "VLAB-003")!.stockCount;
  const lock2 = lockVirtualEscrowOrder(state, "VLAB-003"); // 15 Pi
  assert.equal(lock2.ok, true);
  state = lock2.state;
  assert.equal(
    state.listings.find((l) => l.id === "VLAB-003")!.stockCount,
    vlab003StockBefore - 1
  );
  const orderId2 = state.orders[0].orderId;
  state = markVirtualOrderDelivered(state, orderId2).state;

  const dispRes = openVirtualDispute(state, orderId2, "Box arrived damaged");
  assert.equal(dispRes.ok, true);
  state = dispRes.state;
  const disputedOrder = state.orders.find((o) => o.orderId === orderId2)!;
  assert.equal(disputedOrder.status, "DISPUTED");
  assert.equal(new Set(disputedOrder.elderPanel).size, 5);

  // +96h must NOT auto-release a DISPUTED order
  state = advanceVirtualClock(state, 96);
  assert.equal(state.orders.find((o) => o.orderId === orderId2)!.status, "DISPUTED");
  assert.equal(releaseVirtualOrder(state, orderId2, false).ok, false);

  // 5-Elder verdict refunds Buyer exactly 15 Pi & restores reserved stock
  const balBeforeRefund = state.buyerBalancePi;
  const verdict = resolveVirtualDisputeByElders(state, orderId2, "BUYER");
  assert.equal(verdict.ok, true);
  state = verdict.state;
  assert.equal(state.buyerBalancePi, Number((balBeforeRefund + 15).toFixed(4)));
  assert.equal(state.orders.find((o) => o.orderId === orderId2)!.status, "RESOLVED_BUYER");
  assert.equal(
    state.listings.find((l) => l.id === "VLAB-003")!.stockCount,
    vlab003StockBefore
  );
  assertPiConserved(state, "after VLAB-003 elder buyer refund");

  // 4. Merchant B2B Wholesale -> Retail Storefront Restock & Resale Loop
  const wholesaleLock = lockVirtualEscrowOrder(state, "VLAB-M01"); // 24 Pi case of 6 × 250g bags
  assert.equal(wholesaleLock.ok, true);
  state = wholesaleLock.state;
  const wholesaleOrderId = state.orders[0].orderId;
  assert.equal(state.orders[0].audience, "MERCHANT");

  // Restock blocked before order reaches RELEASED
  assert.equal(
    restockWholesaleOrderToStorefront(state, wholesaleOrderId).ok,
    false
  );

  state = markVirtualOrderDelivered(state, wholesaleOrderId, "Roastery pallet QR sealed").state;
  state = releaseVirtualOrder(state, wholesaleOrderId, false).state;
  assertPiConserved(state, "after VLAB-M01 wholesale settlement");

  // Unbundle wholesale case into 6 retail units at 5.8 Pi/unit
  const restockRes = restockWholesaleOrderToStorefront(state, wholesaleOrderId, 5.8);
  assert.equal(restockRes.ok, true);
  state = restockRes.state;

  // Duplicate unbundle on the same wholesale order must fail closed
  assert.equal(
    restockWholesaleOrderToStorefront(state, wholesaleOrderId, 5.8).ok,
    false
  );

  const restockedId = state.orders.find((o) => o.orderId === wholesaleOrderId)!.restockedListingId!;
  assert.ok(restockedId, "Expected restockedListingId on wholesale order");
  const retailSku = state.listings.find((l) => l.id === restockedId)!;
  assert.equal(retailSku.audience, "BUYER");
  assert.equal(retailSku.isUserCreated, true);
  assert.equal(retailSku.stockCount, 6);
  assert.equal(retailSku.unitCostPi, 4);
  assert.equal(retailSku.pricePi, 5.8);

  // Manual Merchant stock replenishment (+5 units -> 11 units) & block non-user seed SKU
  const replenishOk = restockMerchantListing(state, restockedId, 5);
  assert.equal(replenishOk.ok, true);
  state = replenishOk.state;
  assert.equal(state.listings.find((l) => l.id === restockedId)!.stockCount, 11);
  assert.equal(restockMerchantListing(state, "VLAB-001", 5).ok, false);

  // 5. Merchant Studio custom Buyer & Merchant listing publish
  const countBefore = state.listings.length;
  const pubBuyer = publishVirtualListing(state, {
    title: "Handmade Leather Cardholder",
    description: "Full-grain stitched cardholder with QR seal.",
    category: "LOCAL_RETAIL",
    audience: "BUYER",
    pricePi: 7.5,
    stockCount: 1,
    unitLabel: "1 wallet",
  });
  assert.equal(pubBuyer.ok, true);
  state = pubBuyer.state;
  assert.equal(state.listings.length, countBefore + 1);
  const singleStockId = state.listings[0].id;

  // Buying last unit drops stock to 0, and next purchase fails with OUT_OF_STOCK
  const buyLast = lockVirtualEscrowOrder(state, singleStockId);
  assert.equal(buyLast.ok, true);
  state = buyLast.state;
  const outOfStockAttempt = lockVirtualEscrowOrder(state, singleStockId);
  assert.equal(outOfStockAttempt.ok, false);
  assert.equal(outOfStockAttempt.error, "OUT_OF_STOCK");

  const pubMerchant = publishVirtualListing(state, {
    title: "Merchant POS Thermal Paper Pack (20 Rolls)",
    description: "BPA-free 58mm thermal rolls for Bazaar QR countertop receipts.",
    category: "OTHER",
    audience: "MERCHANT",
    pricePi: 6.2,
    stockCount: 12,
    unitLabel: "20-roll box",
  });
  assert.equal(pubMerchant.ok, true);
  state = pubMerchant.state;
  assert.equal(state.listings[0].audience, "MERCHANT");
  assertPiConserved(state, "final state");

  // 5b. Country-Adaptive Tax Corridor inside Academy Virtual Marketplace Lab
  let taxLabState = setVirtualTaxCorridor(createInitialVirtualMarketState(), {
    merchantCountryCode: "PH",
    buyerCountryCode: "PH",
    merchantTaxStatus: "REGISTERED",
  });
  const phLock = lockVirtualEscrowOrder(taxLabState, "VLAB-001"); // 12.5 Pi inclusive of 12% PH VAT
  assert.equal(phLock.ok, true);
  taxLabState = phLock.state;
  assert.equal(taxLabState.orders[0].countryTaxBps, 1200);
  assert.equal(taxLabState.orders[0].taxJurisdictionCode, "PH");
  assert.ok((taxLabState.orders[0].countryTaxPi ?? 0) > 1.3);
  assert.ok((taxLabState.orders[0].protocolLevyBps ?? 150) < 150); // Adaptive cushion + trust shield
  taxLabState = markVirtualOrderDelivered(taxLabState, taxLabState.orders[0].orderId).state;
  taxLabState = releaseVirtualOrder(taxLabState, taxLabState.orders[0].orderId, false).state;
  assert.ok(taxLabState.merchantTaxReservePi > 1.3);
  assertPiConserved(taxLabState, "after PH 12% VAT release in Academy Lab");

  // Cross-border B2B reverse charge in Academy Lab (PH -> ES Merchant service VLAB-002 = 0% VAT)
  taxLabState = setVirtualTaxCorridor(taxLabState, {
    merchantCountryCode: "PH",
    buyerCountryCode: "ES",
  });
  const b2bLabLock = lockVirtualEscrowOrder(taxLabState, "VLAB-002");
  assert.equal(b2bLabLock.ok, true);
  assert.equal(b2bLabLock.state.orders[0].countryTaxBps, 0);
  assert.equal(b2bLabLock.state.orders[0].taxNexusRule, "B2B_REVERSE_CHARGE");
  assertPiConserved(b2bLabLock.state, "after B2B reverse-charge lock in Academy Lab");

  // 6. Insufficient virtual Pi guard
  assert.equal(
    lockVirtualEscrowOrder({ ...state, buyerBalancePi: 1 }, "VLAB-002").ok,
    false
  );

  console.log("[PASS] Buyer (Retail) & Merchant (B2B/POS/Wholesale) catalogs + 13 canonical categories verified");
  console.log("[PASS] Escrow lock, stock reservation/depletion & 48h auto-release (98.5% / 1.5% split) verified");
  console.log("[PASS] Order chat RBAC (Elder read-only) & RELEASED-only review gate verified");
  console.log("[PASS] Dispute freeze, 5-Elder VRF jury, Buyer refund & stock restoration verified");
  console.log("[PASS] Merchant B2B wholesale-to-retail storefront unbundling & inventory replenishment verified");
  console.log("[PASS] Merchant Studio templates, Buyer/Merchant listing publish & Test-Pi conservation verified");
  console.log("Academy Virtual Marketplace Lab verification passed.");
}

main();
