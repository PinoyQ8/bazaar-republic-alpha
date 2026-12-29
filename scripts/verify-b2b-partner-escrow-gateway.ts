// Location: scripts/verify-b2b-partner-escrow-gateway.ts
// Deterministic offline Web3 Invariant Suite #18:
// Verifies Multi-Tenant B2B Partner Escrow-as-a-Service Gateway (`lib/b2b/partnerEscrowGateway.ts`,
// `lib/escrow/bridgeClient.ts`, `middleware.ts`, and `/api/b2b/v1/escrow*`):
//   1. Isomorphic WebCrypto SDK signing <-> server constant-time HMAC-SHA256 verification parity
//   2. Timestamp window (±5m), anti-replay nonce LRU, body-tamper & cross-tenant impersonation blocks
//   3. Strict multi-tenant escrow isolation (`assertPartnerOwnsEscrow` + Soroban-safe symbol scoping)
//   4. Cross-app `G...` Ed25519 public key & `@username` anchoring (app-scoped-UID-only & self-escrow rejected)
//   5. Mainnet 0.1 Pi `HOSTED_HANDOFF` pilot cap vs `ARBITRATION_ONLY` 64-hex Horizon TXID proof
//   6. Signed Settlement Verdicts, SSRF-guarded outbound webhooks, secret redaction & route/middleware wiring

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buildB2bPartnerSignedHeaders } from "../lib/escrow/bridgeClient";
import { isValidBridgeEscrowSymbol } from "../lib/escrow/bridgeClient";
import {
  assertPartnerOwnsEscrow,
  buildScopedB2bEscrowId,
  buildSignedB2bSettlementVerdict,
  createNonceReplayTracker,
  dispatchB2bPartnerWebhook,
  loadB2bPartnerRegistry,
  signB2bWebhookPayload,
  validateB2bCustodyAndAmount,
  validateB2bEscrowParties,
  verifyB2bPartnerRequest,
  verifyB2bWebhookPayload,
} from "../lib/b2b/partnerEscrowGateway";

const BUYER_G = "GBQQRIQKS7XLMWTTRM2EPMTRLPUGQJDLEKCGNDIFGTBZG4GL5CHHJI25";
const SELLER_G = "GDPDSLFVGEPX6FJKGZXSTJCPTSKKAI4KBHBAQCCKQDXISW3S5SJ6MGMS";
const VALID_TXID = "a".repeat(64);

const SYNTHETIC_ENV: Record<string, string> = {
  B2B_PARTNER_APPS_JSON: JSON.stringify([
    {
      partnerId: "pifest_pos",
      name: "PiFest POS Partner",
      hmacSecret: "synthetic_partner_alpha_hmac_secret_0001",
      webhookSecret: "synthetic_partner_alpha_hook_secret_0001",
      defaultWebhookUrl: "https://partner-alpha.example.com/webhooks/bazaar",
      allowedModes: ["HOSTED_HANDOFF", "ARBITRATION_ONLY"],
      active: true,
    },
    {
      partnerId: "inactive_app",
      name: "Disabled Partner",
      hmacSecret: "synthetic_disabled_hmac_secret_0000002",
      active: false,
    },
  ]),
  B2B_PARTNER_STUDIO_SHOP_SECRET: "synthetic_partner_beta_hmac_secret_0003",
};

function makeHeaders(record: Record<string, string>) {
  const lower = new Map<string, string>();
  for (const [k, v] of Object.entries(record)) {
    lower.set(k.toLowerCase(), v);
  }
  return {
    get(name: string): string | null {
      return lower.get(name.toLowerCase()) ?? null;
    },
  };
}

async function run() {
  const NOW_MS = 1_767_000_000_000;

  // 1. Multi-Tenant Registry & Isomorphic SDK <-> Server HMAC Parity
  const registry = loadB2bPartnerRegistry(SYNTHETIC_ENV);
  assert.equal(registry.has("pifest_pos"), true);
  assert.equal(registry.has("studio_shop"), true);
  assert.equal(registry.get("inactive_app")?.active, false);

  const tracker = createNonceReplayTracker(64);
  const rawBody = JSON.stringify({
    partnerOrderId: "ORD-2026-9001",
    amountPi: 25,
    custodyMode: "ARBITRATION_ONLY",
  });

  const sdkHeaders = await buildB2bPartnerSignedHeaders({
    partnerId: "pifest_pos",
    hmacSecret: "synthetic_partner_alpha_hmac_secret_0001",
    method: "POST",
    pathname: "/api/b2b/v1/escrow",
    rawBody,
    timestampMs: NOW_MS,
    nonce: "nonce_unique_0001",
  });

  const okVerify = verifyB2bPartnerRequest({
    headers: makeHeaders(sdkHeaders),
    method: "POST",
    pathname: "/api/b2b/v1/escrow",
    rawBody,
    nowMs: NOW_MS + 2_000,
    env: SYNTHETIC_ENV,
    nonceTracker: tracker,
  });
  assert.equal(okVerify.ok, true);

  // Replay of exact same signed request & nonce must be blocked
  const replayVerify = verifyB2bPartnerRequest({
    headers: makeHeaders(sdkHeaders),
    method: "POST",
    pathname: "/api/b2b/v1/escrow",
    rawBody,
    nowMs: NOW_MS + 3_000,
    env: SYNTHETIC_ENV,
    nonceTracker: tracker,
  });
  assert.equal(replayVerify.ok, false);
  if (!replayVerify.ok) {
    assert.equal(replayVerify.code, "REPLAY_NONCE_DETECTED");
  }

  // Body tampering after signing must fail HMAC check
  const tamperHeaders = await buildB2bPartnerSignedHeaders({
    partnerId: "pifest_pos",
    hmacSecret: "synthetic_partner_alpha_hmac_secret_0001",
    method: "POST",
    pathname: "/api/b2b/v1/escrow",
    rawBody,
    timestampMs: NOW_MS,
    nonce: "nonce_unique_0002",
  });
  const tamperedVerify = verifyB2bPartnerRequest({
    headers: makeHeaders(tamperHeaders),
    method: "POST",
    pathname: "/api/b2b/v1/escrow",
    rawBody: rawBody.replace("25", "2500"),
    nowMs: NOW_MS,
    env: SYNTHETIC_ENV,
    nonceTracker: tracker,
  });
  assert.equal(tamperedVerify.ok, false);
  if (!tamperedVerify.ok) {
    assert.equal(tamperedVerify.code, "INVALID_HMAC_SIGNATURE");
  }

  // Cross-partner credential substitution (Partner B secret claiming Partner A ID) must fail
  const crossCredHeaders = await buildB2bPartnerSignedHeaders({
    partnerId: "pifest_pos",
    hmacSecret: "synthetic_partner_beta_hmac_secret_0003",
    method: "POST",
    pathname: "/api/b2b/v1/escrow",
    rawBody,
    timestampMs: NOW_MS,
    nonce: "nonce_unique_0003",
  });
  const crossCredVerify = verifyB2bPartnerRequest({
    headers: makeHeaders(crossCredHeaders),
    method: "POST",
    pathname: "/api/b2b/v1/escrow",
    rawBody,
    nowMs: NOW_MS,
    env: SYNTHETIC_ENV,
    nonceTracker: tracker,
  });
  assert.equal(crossCredVerify.ok, false);
  if (!crossCredVerify.ok) {
    assert.equal(crossCredVerify.code, "INVALID_HMAC_SIGNATURE");
  }

  // Expired timestamp (> 5m skew) & inactive partner must fail
  const staleHeaders = await buildB2bPartnerSignedHeaders({
    partnerId: "pifest_pos",
    hmacSecret: "synthetic_partner_alpha_hmac_secret_0001",
    method: "POST",
    pathname: "/api/b2b/v1/escrow",
    rawBody,
    timestampMs: NOW_MS - 10 * 60 * 1000,
    nonce: "nonce_unique_0004",
  });
  const staleVerify = verifyB2bPartnerRequest({
    headers: makeHeaders(staleHeaders),
    method: "POST",
    pathname: "/api/b2b/v1/escrow",
    rawBody,
    nowMs: NOW_MS,
    env: SYNTHETIC_ENV,
    nonceTracker: tracker,
  });
  assert.equal(staleVerify.ok, false);
  if (!staleVerify.ok) {
    assert.equal(staleVerify.code, "TIMESTAMP_OUTSIDE_WINDOW");
  }

  // 2. Multi-Tenant Escrow Scoping & Ownership Isolation
  const escAlpha = buildScopedB2bEscrowId("pifest_pos", "ORDER-42");
  const escAlphaRetry = buildScopedB2bEscrowId("pifest_pos", "ORDER-42");
  const escBeta = buildScopedB2bEscrowId("studio_shop", "ORDER-42");
  assert.equal(escAlpha, escAlphaRetry, "Partner order IDs must map deterministically");
  assert.notEqual(escAlpha, escBeta, "Different partners must never collide on escrowId");
  assert.equal(
    isValidBridgeEscrowSymbol(escAlpha),
    true,
    `Expected Soroban-compatible <=32-char symbol, got ${escAlpha}`
  );

  assert.equal(
    assertPartnerOwnsEscrow("pifest_pos", {
      escrowId: escAlpha,
      partnerAppId: "pifest_pos",
    }).ok,
    true
  );
  const crossTenantBlock = assertPartnerOwnsEscrow("studio_shop", {
    escrowId: escAlpha,
    partnerAppId: "pifest_pos",
  });
  assert.equal(crossTenantBlock.ok, false);
  if (!crossTenantBlock.ok) {
    assert.equal(crossTenantBlock.status, 403);
    assert.equal(crossTenantBlock.code, "CROSS_TENANT_ACCESS_DENIED");
  }
  const internalEscrowBlock = assertPartnerOwnsEscrow("pifest_pos", {
    escrowId: "ESC_INTERNAL_01",
    partnerAppId: null,
  });
  assert.equal(internalEscrowBlock.ok, false);

  // 3. Cross-App `G...` Public Key & `@username` Party Anchoring
  const unanchored = validateB2bEscrowParties({
    partnerId: "pifest_pos",
    buyer: { partnerScopedUid: "app_local_uid_only_123" },
    seller: { walletAddress: SELLER_G },
    custodyMode: "ARBITRATION_ONLY",
  });
  assert.equal(unanchored.ok, false);
  if (!unanchored.ok) {
    assert.equal(unanchored.code, "UNANCHORED_BUYER_IDENTITY");
  }

  const selfEscrow = validateB2bEscrowParties({
    partnerId: "pifest_pos",
    buyer: { walletAddress: BUYER_G },
    seller: { walletAddress: BUYER_G },
    custodyMode: "ARBITRATION_ONLY",
  });
  assert.equal(selfEscrow.ok, false);
  if (!selfEscrow.ok) {
    assert.equal(selfEscrow.code, "SELF_ESCROW_FORBIDDEN");
  }

  const validParties = validateB2bEscrowParties({
    partnerId: "pifest_pos",
    buyer: { walletAddress: BUYER_G, piUsername: "Maria_PH" },
    seller: { walletAddress: SELLER_G, piUsername: "@ManilaRoasters" },
    custodyMode: "ARBITRATION_ONLY",
  });
  assert.equal(validParties.ok, true);
  if (validParties.ok) {
    assert.equal(validParties.buyer.piUsername, "@maria_ph");
    assert.equal(validParties.seller.piUsername, "@manilaroasters");
  }

  // 4. Mainnet Safety Cap (HOSTED_HANDOFF <= 0.1 Pi) vs Zero-Custody ARBITRATION_ONLY
  const partnerAlpha = registry.get("pifest_pos")!;
  const hostedOverCap = validateB2bCustodyAndAmount({
    partner: partnerAlpha,
    custodyMode: "HOSTED_HANDOFF",
    amountPi: 5.0,
    network: "mainnet",
    env: {},
  });
  assert.equal(hostedOverCap.ok, false);
  if (!hostedOverCap.ok) {
    assert.equal(hostedOverCap.code, "MAINNET_HOSTED_PILOT_CAP_EXCEEDED");
  }

  const hostedWithinCap = validateB2bCustodyAndAmount({
    partner: partnerAlpha,
    custodyMode: "HOSTED_HANDOFF",
    amountPi: 0.1,
    network: "mainnet",
    env: {},
  });
  assert.equal(hostedWithinCap.ok, true);

  const arbMissingTxid = validateB2bCustodyAndAmount({
    partner: partnerAlpha,
    custodyMode: "ARBITRATION_ONLY",
    amountPi: 45.0,
    network: "mainnet",
    txid: "not-a-64-hex-txid",
    env: {},
  });
  assert.equal(arbMissingTxid.ok, false);
  if (!arbMissingTxid.ok) {
    assert.equal(arbMissingTxid.code, "MISSING_OR_INVALID_HORIZON_TXID");
  }

  const arbValidMainnet = validateB2bCustodyAndAmount({
    partner: partnerAlpha,
    custodyMode: "ARBITRATION_ONLY",
    amountPi: 45.0,
    network: "mainnet",
    txid: VALID_TXID,
    env: {},
  });
  assert.equal(arbValidMainnet.ok, true);
  if (arbValidMainnet.ok) {
    assert.equal(arbValidMainnet.amountStroops, 450_000_000n);
  }

  // 5. Signed Settlement Verdicts & SSRF-Guarded Webhooks
  const verdict = buildSignedB2bSettlementVerdict({
    partner: partnerAlpha,
    escrowId: escAlpha,
    partnerOrderId: "ORDER-42",
    verdict: "RELEASE_TO_SELLER",
    amountPi: 45.0,
    recipientWalletAddress: SELLER_G,
    issuedAtIso: "2026-12-29T22:00:00.000Z",
  });
  assert.equal(verdict.signatureHex.length, 64);

  const hookBody = JSON.stringify({ event: "escrow.released", escrowId: escAlpha });
  const hookSig = signB2bWebhookPayload(partnerAlpha.webhookSecret, NOW_MS, hookBody);
  assert.equal(
    verifyB2bWebhookPayload({
      webhookSecret: partnerAlpha.webhookSecret,
      timestampHeader: String(NOW_MS),
      signatureHeader: hookSig,
      rawJsonBody: hookBody,
      nowMs: NOW_MS + 5_000,
    }),
    true
  );
  assert.equal(
    verifyB2bWebhookPayload({
      webhookSecret: partnerAlpha.webhookSecret,
      timestampHeader: String(NOW_MS),
      signatureHeader: hookSig,
      rawJsonBody: hookBody.replace("released", "refunded"),
      nowMs: NOW_MS + 5_000,
    }),
    false
  );

  // SSRF block on private IP webhook override
  const ssrfBlocked = await dispatchB2bPartnerWebhook({
    partner: partnerAlpha,
    webhookUrlOverride: "https://169.254.169.254/latest/meta-data",
    event: "escrow.created",
    escrowId: escAlpha,
    data: { amountPi: 10 },
  });
  assert.equal(ssrfBlocked.dispatched, false);
  assert.equal(ssrfBlocked.skippedReason, "WEBHOOK_URL_SSRF_BLOCKED");

  // Mocked HTTPS dispatch verifies headers & secret redaction
  let capturedHeaders: Record<string, string> = {};
  let capturedBody = "";
  const mockSent = await dispatchB2bPartnerWebhook({
    partner: partnerAlpha,
    event: "escrow.released",
    escrowId: escAlpha,
    data: {
      amountPi: 45,
      apiKey: "should-be-redacted",
    },
    fetchImpl: (async (_url: unknown, init?: RequestInit) => {
      capturedHeaders = (init?.headers || {}) as Record<string, string>;
      capturedBody = String(init?.body || "");
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch,
  });
  assert.equal(mockSent.dispatched, true);
  assert.equal(capturedHeaders["x-bazaar-webhook-event"], "escrow.released");
  assert.equal(capturedBody.includes("should-be-redacted"), false);
  assert.equal(
    verifyB2bWebhookPayload({
      webhookSecret: partnerAlpha.webhookSecret,
      timestampHeader: capturedHeaders["x-bazaar-webhook-timestamp"],
      signatureHeader: capturedHeaders["x-bazaar-webhook-signature"],
      rawJsonBody: capturedBody,
    }),
    true
  );

  // 6. Middleware & Route Wiring Verification
  const middlewareSrc = fs.readFileSync(
    path.join(process.cwd(), "middleware.ts"),
    "utf8"
  );
  assert.ok(middlewareSrc.includes('pathname.startsWith("/api/b2b/v1/")'));
  assert.ok(middlewareSrc.includes("B2B_SIGNATURE_HEADERS_REQUIRED"));

  for (const rel of [
    "app/api/b2b/v1/escrow/route.ts",
    "app/api/b2b/v1/escrow/transition/route.ts",
  ]) {
    const src = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
    assert.ok(src.includes("verifyB2bPartnerRequest"), `${rel} must verify Partner HMAC`);
    assert.ok(src.includes("assertPartnerOwnsEscrow"), `${rel} must enforce tenant isolation`);
    assert.ok(src.includes("FORBIDDEN_BODY_SECRET_KEY"), `${rel} must reject body secretKey`);
  }

  console.log(
    "[PASS] Multi-Tenant B2B Partner Escrow Gateway Suite #18 verified: WebCrypto/HMAC parity, " +
      "anti-replay nonces, cross-tenant 403 isolation, G-address anchoring, Mainnet caps & SSRF-safe signed webhooks."
  );
}

run().catch((err) => {
  console.error("[FAIL] Suite #18:", err);
  process.exit(1);
});
