// Location: scripts/verify-escrow-timelock-reconciliation.ts
// Deterministic verification for P1:
//  - 48h Escrow Auto-Release & Buyer Undelivered-Expiry protection
//  - 72h 5-Elder Dispute SLA escalation & 3-of-5 quorum detection
//  - DB <-> Pi Horizon Ledger Reconciliation & Fail-Closed Mainnet Settlement Gate

import assert from "node:assert/strict";
import {
  canFinalizeAutoRelease,
  DEFAULT_DELIVERY_AUTORELEASE_MS,
  DEFAULT_DISPUTE_SLA_MS,
  DEFAULT_INSPECTION_REMINDER_THRESHOLD_MS,
  evaluateDisputeSlaAction,
  evaluateEscrowInspectionReminder,
  evaluateEscrowTimelockAction,
  isCronPiPortalNotificationsEnabled,
  reconcileEscrowAgainstHorizon,
} from "../lib/escrow/timelockEngine";

const BASE_NOW = Date.UTC(2026, 11, 25, 12, 0, 0);
const VALID_TXID =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

console.log("=== ESCROW 48H TIMELOCK, DISPUTE SLA & LEDGER RECONCILIATION VERIFICATION ===");

// 1. Non-LOCKED escrow must never auto-release
{
  const r = evaluateEscrowTimelockAction({
    escrowId: "ESC_RELEASED",
    status: "RELEASED",
    hasActiveDispute: false,
    timelockExpiresAt: BASE_NOW - 10_000,
    sellerDeliveredAt: BASE_NOW - DEFAULT_DELIVERY_AUTORELEASE_MS - 10_000,
    nowMs: BASE_NOW,
  });
  assert.equal(r.decision, "SKIP_STATUS");
  console.log("  [PASS] 1. Non-LOCKED escrows skipped");
}

// 2. Disputed escrow MUST NEVER auto-release even after 48h
{
  const r = evaluateEscrowTimelockAction({
    escrowId: "ESC_DISPUTED",
    status: "LOCKED",
    hasActiveDispute: true,
    timelockExpiresAt: BASE_NOW - 10_000,
    sellerDeliveredAt: BASE_NOW - DEFAULT_DELIVERY_AUTORELEASE_MS - 10_000,
    nowMs: BASE_NOW,
  });
  assert.equal(r.decision, "SKIP_DISPUTED");
  console.log("  [PASS] 2. Active dispute hard-blocks automated release");
}

// 3. Active concurrency lease blocks duplicate worker sweep
{
  const r = evaluateEscrowTimelockAction({
    escrowId: "ESC_LEASED",
    status: "LOCKED",
    hasActiveDispute: false,
    timelockExpiresAt: BASE_NOW - 10_000,
    sellerDeliveredAt: BASE_NOW - DEFAULT_DELIVERY_AUTORELEASE_MS - 10_000,
    sweepLeaseUntil: BASE_NOW + 60_000,
    nowMs: BASE_NOW,
  });
  assert.equal(r.decision, "SKIP_LEASED");
  console.log("  [PASS] 3. Active concurrency lease blocks double-release");
}

// 4. Seller never delivered -> never auto-release; flag when timelock expires
{
  const active = evaluateEscrowTimelockAction({
    escrowId: "ESC_WAIT_DELIVER",
    status: "LOCKED",
    hasActiveDispute: false,
    timelockExpiresAt: BASE_NOW + 3_600_000,
    sellerDeliveredAt: null,
    nowMs: BASE_NOW,
  });
  assert.equal(active.decision, "SKIP_NOT_DELIVERED");

  const expired = evaluateEscrowTimelockAction({
    escrowId: "ESC_UNDELIVERED_EXPIRED",
    status: "LOCKED",
    hasActiveDispute: false,
    timelockExpiresAt: BASE_NOW - 1_000,
    sellerDeliveredAt: null,
    nowMs: BASE_NOW,
  });
  assert.equal(expired.decision, "FLAG_UNDELIVERED_EXPIRED");
  console.log("  [PASS] 4. Undelivered escrows protected & flagged on expiry");
}

// 5. Buyer gets full 48h post-delivery window; eligible only after both 48h & timelock
{
  const stillInspecting = evaluateEscrowTimelockAction({
    escrowId: "ESC_INSPECTING",
    status: "LOCKED",
    hasActiveDispute: false,
    timelockExpiresAt: BASE_NOW - 3_600_000,
    sellerDeliveredAt: BASE_NOW - (DEFAULT_DELIVERY_AUTORELEASE_MS - 60_000),
    nowMs: BASE_NOW,
  });
  assert.equal(stillInspecting.decision, "WAIT_TIMELOCK");
  assert.equal(stillInspecting.remainingMs, 60_000);

  const ready = evaluateEscrowTimelockAction({
    escrowId: "ESC_READY",
    status: "LOCKED",
    hasActiveDispute: false,
    timelockExpiresAt: BASE_NOW - 3_600_000,
    sellerDeliveredAt: BASE_NOW - DEFAULT_DELIVERY_AUTORELEASE_MS,
    nowMs: BASE_NOW,
  });
  assert.equal(ready.decision, "ELIGIBLE_AUTO_RELEASE");
  console.log("  [PASS] 5. 48h post-delivery inspection window & auto-release boundary verified");
}

// 6. Dispute 72h SLA & 3-of-5 Elder quorum detection
{
  const within = evaluateDisputeSlaAction({
    escrowId: "ESC_D1",
    status: "VOTING",
    createdAt: BASE_NOW - 10_000,
    votesForConsumer: 1,
    votesForMerchant: 1,
    nowMs: BASE_NOW,
  });
  assert.equal(within.decision, "WITHIN_SLA");

  const overdue = evaluateDisputeSlaAction({
    escrowId: "ESC_D2",
    status: "VOTING",
    createdAt: BASE_NOW - DEFAULT_DISPUTE_SLA_MS,
    votesForConsumer: 2,
    votesForMerchant: 1,
    nowMs: BASE_NOW,
  });
  assert.equal(overdue.decision, "ESCALATE_OVERDUE_DISPUTE");

  const quorumBuyer = evaluateDisputeSlaAction({
    escrowId: "ESC_D3",
    status: "VOTING",
    createdAt: BASE_NOW - 60_000,
    votesForConsumer: 3,
    votesForMerchant: 1,
    nowMs: BASE_NOW,
  });
  assert.equal(quorumBuyer.decision, "READY_QUORUM_FINALIZE");
  assert.equal(quorumBuyer.winningSide, "BUYER");
  console.log("  [PASS] 6. 72h 5-Elder dispute SLA escalation & 3-of-5 quorum verified");
}

// 7. DB <-> Pi Horizon reconciliation & drift classification
{
  assert.equal(
    reconcileEscrowAgainstHorizon({
      escrowId: "ESC_R1",
      dbStatus: "LOCKED",
      txid: null,
      sorobanTxHash: null,
      meshLedgerRecorded: false,
    }).status,
    "MISSING_TXID"
  );

  assert.equal(
    reconcileEscrowAgainstHorizon({
      escrowId: "ESC_R2",
      dbStatus: "LOCKED",
      txid: "bad_hash",
      meshLedgerRecorded: false,
    }).status,
    "INVALID_TXID_FORMAT"
  );

  assert.equal(
    reconcileEscrowAgainstHorizon({
      escrowId: "ESC_R3",
      dbStatus: "LOCKED",
      txid: VALID_TXID,
      meshLedgerRecorded: true,
      horizonCheck: { state: "NOT_FOUND" },
    }).status,
    "HORIZON_TX_NOT_FOUND"
  );

  assert.equal(
    reconcileEscrowAgainstHorizon({
      escrowId: "ESC_R4",
      dbStatus: "LOCKED",
      txid: VALID_TXID,
      meshLedgerRecorded: true,
      horizonCheck: { state: "FOUND", successful: false },
    }).status,
    "HORIZON_TX_FAILED"
  );

  assert.equal(
    reconcileEscrowAgainstHorizon({
      escrowId: "ESC_R5",
      dbStatus: "RELEASED",
      txid: VALID_TXID,
      meshLedgerRecorded: false,
      horizonCheck: { state: "FOUND", successful: true },
    }).status,
    "LEDGER_DRIFT"
  );

  const ok = reconcileEscrowAgainstHorizon({
    escrowId: "ESC_R6",
    dbStatus: "RELEASED",
    txid: VALID_TXID,
    meshLedgerRecorded: true,
    horizonCheck: { state: "FOUND", successful: true },
  });
  assert.equal(ok.status, "RECONCILED_OK");
  assert.equal(ok.driftDetected, false);
  console.log("  [PASS] 7. DB <-> Pi Horizon drift classification verified");
}

// 8. Fail-closed Mainnet settlement gate
{
  const mainnetNoSettlement = canFinalizeAutoRelease({
    network: "mainnet",
    hasLiveSorobanVault: false,
    sorobanReleased: false,
    a2uEnabled: false,
    a2uAttempted: false,
    a2uOk: false,
  });
  assert.equal(mainnetNoSettlement.allowed, false);

  const mainnetA2uFailed = canFinalizeAutoRelease({
    network: "mainnet",
    hasLiveSorobanVault: false,
    sorobanReleased: false,
    a2uEnabled: true,
    a2uAttempted: true,
    a2uOk: false,
  });
  assert.equal(mainnetA2uFailed.allowed, false);

  const mainnetA2uVerified = canFinalizeAutoRelease({
    network: "mainnet",
    hasLiveSorobanVault: false,
    sorobanReleased: false,
    a2uEnabled: true,
    a2uAttempted: true,
    a2uOk: true,
  });
  assert.equal(mainnetA2uVerified.allowed, true);

  const sorobanFailed = canFinalizeAutoRelease({
    network: "testnet",
    hasLiveSorobanVault: true,
    sorobanReleased: false,
    a2uEnabled: false,
    a2uAttempted: false,
    a2uOk: false,
  });
  assert.equal(sorobanFailed.allowed, false);
  console.log("  [PASS] 8. Fail-closed Mainnet & Soroban settlement gate verified");
}

// 9. Opt-in Pi Notification Center webhook gate & 48h closing-window inspection reminder
{
  assert.equal(isCronPiPortalNotificationsEnabled({}), false);
  assert.equal(
    isCronPiPortalNotificationsEnabled({ ENABLE_CRON_PI_NOTIFICATIONS: "false" }),
    false
  );
  assert.equal(
    isCronPiPortalNotificationsEnabled({ ENABLE_CRON_PI_NOTIFICATIONS: "true" }),
    true
  );

  // Outside 12h closing threshold (e.g. 30h remaining) -> no reminder
  const earlyWait = evaluateEscrowTimelockAction({
    escrowId: "ESC_EARLY_WAIT",
    status: "LOCKED",
    hasActiveDispute: false,
    timelockExpiresAt: BASE_NOW - 1_000,
    sellerDeliveredAt: BASE_NOW - (DEFAULT_DELIVERY_AUTORELEASE_MS - 30 * 3_600_000),
    nowMs: BASE_NOW,
  });
  const earlyReminder = evaluateEscrowInspectionReminder({
    evaluation: earlyWait,
    alreadyRemindedWithinWindow: false,
    cronPiNotificationsEnabled: true,
  });
  assert.equal(earlyReminder.shouldRemindInApp, false);
  assert.equal(earlyReminder.shouldDispatchPiPortalWebhook, false);
  assert.equal(earlyReminder.reason, "SKIP_OUTSIDE_CLOSING_THRESHOLD");

  // Inside 12h closing threshold with flag disabled -> local inbox only, zero Pi Portal webhook
  const closingWait = evaluateEscrowTimelockAction({
    escrowId: "ESC_CLOSING_WAIT",
    status: "LOCKED",
    hasActiveDispute: false,
    timelockExpiresAt: BASE_NOW - 1_000,
    sellerDeliveredAt:
      BASE_NOW -
      (DEFAULT_DELIVERY_AUTORELEASE_MS - DEFAULT_INSPECTION_REMINDER_THRESHOLD_MS + 60_000),
    nowMs: BASE_NOW,
  });
  const localOnlyReminder = evaluateEscrowInspectionReminder({
    evaluation: closingWait,
    alreadyRemindedWithinWindow: false,
    cronPiNotificationsEnabled: false,
  });
  assert.equal(localOnlyReminder.shouldRemindInApp, true);
  assert.equal(localOnlyReminder.shouldDispatchPiPortalWebhook, false);

  // Inside 12h closing threshold with opt-in flag enabled -> both local inbox & Pi Portal webhook eligible
  const liveWebhookReminder = evaluateEscrowInspectionReminder({
    evaluation: closingWait,
    alreadyRemindedWithinWindow: false,
    cronPiNotificationsEnabled: true,
  });
  assert.equal(liveWebhookReminder.shouldRemindInApp, true);
  assert.equal(liveWebhookReminder.shouldDispatchPiPortalWebhook, true);
  assert.equal(liveWebhookReminder.remainingHours, 12);

  // Deduplicated within 24h audit window -> suppressed
  const dedupSuppressed = evaluateEscrowInspectionReminder({
    evaluation: closingWait,
    alreadyRemindedWithinWindow: true,
    cronPiNotificationsEnabled: true,
  });
  assert.equal(dedupSuppressed.shouldRemindInApp, false);
  assert.equal(dedupSuppressed.shouldDispatchPiPortalWebhook, false);
  assert.equal(dedupSuppressed.reason, "SKIP_ALREADY_REMINDED_RECENTLY");

  console.log(
    "  [PASS] 9. Opt-in Pi Notification Center cron gate & 12h closing inspection reminder verified"
  );
}

console.log("\nALL 9 ESCROW TIMELOCK & RECONCILIATION TESTS PASSED.");
