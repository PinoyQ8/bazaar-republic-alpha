// Location: scripts/verify-p3-security-readiness.ts
// Deterministic offline CI invariant suite #12 for P3:
//   1. Rate limiter allow / throttle / window reset / key isolation / LRU memory bound
//   2. Rate-limit HTTP headers (X-RateLimit-* & Retry-After)
//   3. Observability secret redaction (keys, seeds, bearer tokens, 24-word passphrases)
//   4. Outgoing A2U wallet low-balance alert thresholds (OK / WARN / CRITICAL)
//   5. Alert webhook SSRF URL filtering
//   6. Mainnet readiness evaluator (blocks Testnet contract bleed-through, never leaks secrets)

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildRateLimitHeaders,
  createMemoryRateLimiter,
  RATE_LIMIT_POLICIES,
} from "../lib/security/rateLimit";
import {
  evaluateOutgoingBalanceAlert,
  isAllowedAlertWebhookUrl,
  redactSensitiveData,
  redactSensitiveString,
} from "../lib/observability/alerts";
import { evaluateMainnetReadiness } from "../lib/mainnet/readinessChecks";
import {
  CANONICAL_MESH_VAULTS_CONTRACT_ID,
  CANONICAL_PI_TOKEN_CONTRACT_ID,
  CANONICAL_VAULT_CONTRACT_ID,
} from "../lib/soroban-config";

const SYNTHETIC_SEED = "S" + "A".repeat(55);
const SYNTHETIC_API_KEY = "pi-mainnet-synthetic-secret-value-99999";
const SYNTHETIC_CRON_SECRET = "cron-synthetic-secret-value-88888";
const SYNTHETIC_ADMIN_SECRET = "admin-synthetic-secret-value-77777";
const SYNTHETIC_WEBHOOK = "https://alerts.example.com/hook";

function testRateLimiter() {
  let fakeNow = 1_700_000_000_000;
  const limiter = createMemoryRateLimiter({
    now: () => fakeNow,
    maxEntries: 12,
  });

  // Allow up to limit = 3
  const r1 = limiter.consume("ip1:approve", 3, 60_000);
  const r2 = limiter.consume("ip1:approve", 3, 60_000);
  const r3 = limiter.consume("ip1:approve", 3, 60_000);
  assert.equal(r1.allowed, true);
  assert.equal(r1.remaining, 2);
  assert.equal(r2.allowed, true);
  assert.equal(r2.remaining, 1);
  assert.equal(r3.allowed, true);
  assert.equal(r3.remaining, 0);

  // 4th request must be throttled with Retry-After
  const r4 = limiter.consume("ip1:approve", 3, 60_000);
  assert.equal(r4.allowed, false);
  assert.equal(r4.remaining, 0);
  assert.ok(r4.retryAfterSec >= 1 && r4.retryAfterSec <= 60);

  const throttledHeaders = buildRateLimitHeaders(r4);
  assert.equal(throttledHeaders["X-RateLimit-Limit"], "3");
  assert.equal(throttledHeaders["X-RateLimit-Remaining"], "0");
  assert.ok(Number(throttledHeaders["Retry-After"]) >= 1);

  // Different key must be isolated
  const other = limiter.consume("ip2:approve", 3, 60_000);
  assert.equal(other.allowed, true);
  assert.equal(other.remaining, 2);

  // Window reset restores allowance
  fakeNow += 61_000;
  const afterReset = limiter.consume("ip1:approve", 3, 60_000);
  assert.equal(afterReset.allowed, true);
  assert.equal(afterReset.remaining, 2);

  // Bounded memory: inserting > maxEntries never grows unboundedly
  for (let i = 0; i < 30; i += 1) {
    limiter.consume(`flood:${i}`, 5, 60_000);
  }
  assert.ok(limiter.size() <= 12, `Expected bounded size <= 12, got ${limiter.size()}`);

  // All exported policies have positive bounds
  for (const [name, policy] of Object.entries(RATE_LIMIT_POLICIES)) {
    assert.ok(policy.limit >= 1, `${name} limit must be >= 1`);
    assert.ok(policy.windowMs >= 1_000, `${name} windowMs must be >= 1000`);
  }
}

function testObservabilityRedactionAndAlerts() {
  const mnemonic = Array.from({ length: 24 }, (_, i) => `word${"abcdef"[i % 6]}`).join(" ");
  const rawInput = `seed=${SYNTHETIC_SEED} auth=Bearer abcdef1234567890 phrase=${mnemonic}`;
  const redactedStr = redactSensitiveString(rawInput);

  assert.equal(redactedStr.includes(SYNTHETIC_SEED), false);
  assert.equal(redactedStr.includes("abcdef1234567890"), false);
  assert.equal(redactedStr.includes(mnemonic), false);
  assert.ok(redactedStr.includes("[REDACTED_SEED]"));
  assert.ok(redactedStr.includes("[REDACTED_TOKEN]"));
  assert.ok(redactedStr.includes("[REDACTED_PASSPHRASE]"));

  const redactedObj = redactSensitiveData({
    event: "test",
    apiKey: SYNTHETIC_API_KEY,
    validation_key: "super-secret-val",
    pi_network_verification: "super-secret-ver",
    nested: {
      passphrase: "never-log-this",
      safeField: "ok",
    },
  }) as Record<string, any>;

  assert.equal(redactedObj.apiKey, "[REDACTED]");
  assert.equal(redactedObj.validation_key, "[REDACTED]");
  assert.equal(redactedObj.pi_network_verification, "[REDACTED]");
  assert.equal(redactedObj.nested.passphrase, "[REDACTED]");
  assert.equal(redactedObj.nested.safeField, "ok");

  // Low-balance thresholds
  assert.equal(
    evaluateOutgoingBalanceAlert({ network: "mainnet", balancePi: 25 }).severity,
    "OK"
  );
  assert.equal(
    evaluateOutgoingBalanceAlert({ network: "mainnet", balancePi: 9.5 }).severity,
    "WARN"
  );
  assert.equal(
    evaluateOutgoingBalanceAlert({ network: "mainnet", balancePi: 1.5 }).severity,
    "CRITICAL"
  );

  // Webhook SSRF filtering
  assert.equal(isAllowedAlertWebhookUrl("https://hooks.slack.com/services/T/B/X"), true);
  assert.equal(isAllowedAlertWebhookUrl("http://localhost:3000/alert"), true);
  assert.equal(isAllowedAlertWebhookUrl("http://alerts.example.com/hook"), false);
  assert.equal(isAllowedAlertWebhookUrl("https://169.254.169.254/latest/meta-data"), false);
  assert.equal(isAllowedAlertWebhookUrl("https://10.0.0.5/hook"), false);
  assert.equal(isAllowedAlertWebhookUrl("https://192.168.1.1/hook"), false);
  assert.equal(isAllowedAlertWebhookUrl("file:///etc/passwd"), false);
}

function testMainnetReadinessEvaluator() {
  // Case 1: Mainnet env accidentally pointing at Testnet contract defaults -> BLOCKED
  const bleedReport = evaluateMainnetReadiness({
    NEXT_PUBLIC_PI_SANDBOX: "false",
    PI_MAINNET_API_KEY: SYNTHETIC_API_KEY,
    ENABLE_ESCROW_A2U_PAYOUT: "true",
    PI_MAINNET_OUTGOING_WALLET_SEED: SYNTHETIC_SEED,
    BAZAAR_VAULT_MAINNET_CONTRACT_ID: CANONICAL_VAULT_CONTRACT_ID,
    PI_MAINNET_TOKEN_CONTRACT: CANONICAL_PI_TOKEN_CONTRACT_ID,
    STAKE_MAINNET_CONTRACT_ID: CANONICAL_MESH_VAULTS_CONTRACT_ID,
    STELLAR_DEPLOYER_SECRET: SYNTHETIC_SEED,
    CRON_SECRET: SYNTHETIC_CRON_SECRET,
    ADMIN_SECRET: SYNTHETIC_ADMIN_SECRET,
  });

  assert.equal(bleedReport.status, "BLOCKED");
  assert.equal(bleedReport.isMainnet, true);
  assert.ok(bleedReport.summary.blocked >= 3, "Expected Testnet contract bleed-through to block all 3 Soroban checks");

  const bleedJson = JSON.stringify(bleedReport);
  for (const secret of [
    SYNTHETIC_SEED,
    SYNTHETIC_API_KEY,
    SYNTHETIC_CRON_SECRET,
    SYNTHETIC_ADMIN_SECRET,
  ]) {
    assert.equal(bleedJson.includes(secret), false, "Readiness report must NEVER leak env secret values");
  }

  // Case 2: Fully configured synthetic Mainnet env -> READY
  const readyReport = evaluateMainnetReadiness({
    NEXT_PUBLIC_PI_SANDBOX: "false",
    PI_MAINNET_API_KEY: SYNTHETIC_API_KEY,
    ENABLE_ESCROW_A2U_PAYOUT: "true",
    PI_MAINNET_OUTGOING_WALLET_SEED: SYNTHETIC_SEED,
    BAZAAR_VAULT_MAINNET_CONTRACT_ID: "C" + "M".repeat(55),
    PI_MAINNET_TOKEN_CONTRACT: "C" + "T".repeat(55),
    STAKE_MAINNET_CONTRACT_ID: "C" + "K".repeat(55),
    STELLAR_DEPLOYER_SECRET: SYNTHETIC_SEED,
    CRON_SECRET: SYNTHETIC_CRON_SECRET,
    ADMIN_SECRET: SYNTHETIC_ADMIN_SECRET,
    ALERT_WEBHOOK_URL: SYNTHETIC_WEBHOOK,
    UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
    UPSTASH_REDIS_REST_TOKEN: "synthetic-upstash-token",
  });

  assert.equal(readyReport.status, "READY");
  assert.equal(readyReport.summary.blocked, 0);
  assert.equal(readyReport.summary.warned, 0);
  assert.ok(readyReport.externalLaunchGates.length >= 3);

  const readyJson = JSON.stringify(readyReport);
  for (const secret of [
    SYNTHETIC_SEED,
    SYNTHETIC_API_KEY,
    SYNTHETIC_CRON_SECRET,
    SYNTHETIC_ADMIN_SECRET,
    SYNTHETIC_WEBHOOK,
    "synthetic-upstash-token",
  ]) {
    assert.equal(readyJson.includes(secret), false, "Ready report must NEVER leak secret or webhook values");
  }
}

function testProtectedRouteWiring() {
  const routes = [
    "app/api/auth/challenge/route.ts",
    "app/api/payments/approve/route.ts",
    "app/api/payments/complete/route.ts",
    "app/api/escrow/create/route.ts",
    "app/api/escrow/dispute/route.ts",
    "app/api/orders/[orderId]/messages/route.ts",
    "app/api/marketplace/reviews/route.ts",
  ];
  for (const rel of routes) {
    const content = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
    assert.ok(
      content.includes("enforceRateLimitResponse"),
      `Expected ${rel} to enforce rate limiting`
    );
  }
}

testRateLimiter();
console.log("[PASS] Rate limiter allow/throttle/reset/isolation/bound invariants");
testObservabilityRedactionAndAlerts();
console.log("[PASS] Observability secret redaction, low-balance alerts & webhook SSRF guard");
testMainnetReadinessEvaluator();
console.log("[PASS] Mainnet readiness evaluator (no bleed-through, zero secret leakage)");
testProtectedRouteWiring();
console.log("[PASS] All 7 high-value mutation routes wired with rate limiting");
console.log("P3 security & Mainnet readiness verification passed.");
