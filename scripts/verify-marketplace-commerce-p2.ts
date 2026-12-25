// Location: scripts/verify-marketplace-commerce-p2.ts
// Deterministic verification for P2 Marketplace UX security & business invariants:
//  1. Hardened media validation (blocks SVG XSS, javascript:, HTTP, SSRF private IPs, >350KB)
//  2. Order-scoped Buyer/Seller messaging RBAC (read-only for assigned 5-Elder jurors only when disputed)
//  3. Verified Post-Escrow Review gating (strictly RELEASED escrows, buyer-only, 1 per order)

import assert from "node:assert/strict";
import {
  canAccessOrderMessages,
  computeSellerRatingSummary,
  MAX_MEDIA_DATA_URI_BYTES,
  validateMarketplaceMediaUrl,
  validateOrderMessageInput,
  validateVerifiedReviewInput,
} from "../lib/marketplace/commerceGuards";

console.log("=== P2 MARKETPLACE MEDIA, ORDER CHAT & VERIFIED REVIEWS VERIFICATION ===");

// 1. Media URL & raster data-URI security guard
{
  assert.equal(validateMarketplaceMediaUrl("").valid, true);
  assert.equal(
    validateMarketplaceMediaUrl("https://cdn.example.com/item.webp").valid,
    true
  );

  const tinyPng =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  assert.equal(validateMarketplaceMediaUrl(tinyPng).valid, true);

  // Block SVG XSS, javascript:, HTTP, and local SSRF hosts
  assert.equal(
    validateMarketplaceMediaUrl("data:image/svg+xml;base64,PHN2Zz48c2NyaXB0Lz48L3N2Zz4=").valid,
    false
  );
  assert.equal(validateMarketplaceMediaUrl("javascript:alert(1)").valid, false);
  assert.equal(validateMarketplaceMediaUrl("http://example.com/a.jpg").valid, false);
  assert.equal(validateMarketplaceMediaUrl("https://127.0.0.1/secret.png").valid, false);
  assert.equal(validateMarketplaceMediaUrl("https://localhost/admin.png").valid, false);
  assert.equal(validateMarketplaceMediaUrl("https://169.254.169.254/latest").valid, false);

  // Block oversized data URI (>350 KB)
  const oversized = `data:image/jpeg;base64,${"A".repeat(Math.ceil((MAX_MEDIA_DATA_URI_BYTES + 10_000) * 1.4))}`;
  assert.equal(validateMarketplaceMediaUrl(oversized).valid, false);
  console.log("  [PASS] 1. Hardened media validation (SVG XSS, SSRF & size cap blocked)");
}

// 2. Order messaging RBAC (Buyer/Seller read+write, Elder read-only on dispute, stranger denied)
{
  const buyer = canAccessOrderMessages({
    callerUid: "uid_buyer",
    isSteward: false,
    buyerUid: "uid_buyer",
    sellerUid: "uid_seller",
    isDisputed: false,
  });
  assert.equal(buyer.canRead, true);
  assert.equal(buyer.canWrite, true);
  assert.equal(buyer.role, "BUYER");

  const seller = canAccessOrderMessages({
    callerUid: "uid_seller",
    isSteward: false,
    buyerUid: "uid_buyer",
    sellerUid: "uid_seller",
    isDisputed: false,
  });
  assert.equal(seller.canRead, true);
  assert.equal(seller.canWrite, true);
  assert.equal(seller.role, "SELLER");

  // Elder blocked when NOT disputed
  const elderNoDispute = canAccessOrderMessages({
    callerUid: "uid_elder_1",
    isSteward: false,
    buyerUid: "uid_buyer",
    sellerUid: "uid_seller",
    isDisputed: false,
    selectedElders: ["uid_elder_1"],
  });
  assert.equal(elderNoDispute.canRead, false);

  // Assigned Elder gets READ-ONLY access when disputed
  const elderDisputed = canAccessOrderMessages({
    callerUid: "uid_elder_1",
    isSteward: false,
    buyerUid: "uid_buyer",
    sellerUid: "uid_seller",
    isDisputed: true,
    selectedElders: ["uid_elder_1"],
  });
  assert.equal(elderDisputed.canRead, true);
  assert.equal(elderDisputed.canWrite, false);
  assert.equal(elderDisputed.role, "ELDER_READONLY");

  // Unrelated stranger denied
  const stranger = canAccessOrderMessages({
    callerUid: "uid_random",
    isSteward: false,
    buyerUid: "uid_buyer",
    sellerUid: "uid_seller",
    isDisputed: true,
    selectedElders: ["uid_elder_1"],
  });
  assert.equal(stranger.canRead, false);
  assert.equal(stranger.canWrite, false);

  assert.equal(validateOrderMessageInput({ body: "   " }).ok, false);
  assert.equal(
    validateOrderMessageInput({
      body: "Delivered at SoloHost counter #42",
      evidenceImageUrl: "https://cdn.example.com/receipt.jpg",
    }).ok,
    true
  );
  console.log("  [PASS] 2. Order messaging RBAC & 5-Elder dispute read-only access verified");
}

// 3. Verified Post-Escrow Review rules & seller summary math
{
  // Locked escrow blocked
  assert.equal(
    validateVerifiedReviewInput({
      escrowStatus: "LOCKED",
      isBuyer: true,
      alreadyReviewed: false,
      rating: 5,
    }).ok,
    false
  );

  // Non-buyer blocked
  assert.equal(
    validateVerifiedReviewInput({
      escrowStatus: "RELEASED",
      isBuyer: false,
      alreadyReviewed: false,
      rating: 5,
    }).ok,
    false
  );

  // Duplicate blocked
  assert.equal(
    validateVerifiedReviewInput({
      escrowStatus: "RELEASED",
      isBuyer: true,
      alreadyReviewed: true,
      rating: 5,
    }).ok,
    false
  );

  // Invalid rating blocked
  assert.equal(
    validateVerifiedReviewInput({
      escrowStatus: "RELEASED",
      isBuyer: true,
      alreadyReviewed: false,
      rating: 6,
    }).ok,
    false
  );

  // Valid completed buyer review succeeds
  const valid = validateVerifiedReviewInput({
    escrowStatus: "RELEASED",
    isBuyer: true,
    alreadyReviewed: false,
    rating: 5,
    comment: "Fast local handoff via SoloHost!",
  });
  assert.equal(valid.ok, true);

  const summary = computeSellerRatingSummary([5, 5, 4, 5]);
  assert.equal(summary.averageRating, 4.75);
  assert.equal(summary.totalReviews, 4);
  assert.equal(summary.fiveStarPct, 75);
  console.log("  [PASS] 3. Verified post-escrow review gating & rating aggregation verified");
}

console.log("\nALL 3 P2 MARKETPLACE COMMERCE TESTS PASSED.");
