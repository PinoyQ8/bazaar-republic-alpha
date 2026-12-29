// Location: lib/escrow/timelockEngine.ts
// Pure, deterministic rules for:
//  1. 48-hour delivered escrow auto-release & undelivered expiry protection
//  2. 72-hour 5-Elder dispute SLA escalation & quorum-ready detection
//  3. DB <-> Pi Horizon ledger reconciliation & drift classification

export const DEFAULT_DELIVERY_AUTORELEASE_MS = 48 * 60 * 60 * 1000; // 48 hours
export const DEFAULT_INSPECTION_REMINDER_THRESHOLD_MS = 12 * 60 * 60 * 1000; // Final 12h of 48h buyer inspection window
export const DEFAULT_DISPUTE_SLA_MS = 72 * 60 * 60 * 1000; // 72 hours
export const DEFAULT_SWEEP_LEASE_MS = 10 * 60 * 1000; // 10 minutes
export const ELDER_QUORUM_THRESHOLD = 3; // 3 of 5 Elders

const HEX_64_TXID_REGEX = /^[0-9a-fA-F]{64}$/;

export type EscrowTimelockDecision =
  | "SKIP_STATUS"
  | "SKIP_DISPUTED"
  | "SKIP_LEASED"
  | "SKIP_NOT_DELIVERED"
  | "FLAG_UNDELIVERED_EXPIRED"
  | "WAIT_TIMELOCK"
  | "ELIGIBLE_AUTO_RELEASE";

export interface EscrowTimelockInput {
  escrowId: string;
  status: string;
  hasActiveDispute: boolean;
  timelockExpiresAt: Date | string | number;
  sellerDeliveredAt?: Date | string | number | null;
  sweepLeaseUntil?: Date | string | number | null;
  nowMs?: number;
  autoReleaseWindowMs?: number;
}

export interface EscrowTimelockEvaluation {
  escrowId: string;
  decision: EscrowTimelockDecision;
  reason: string;
  autoReleaseAtMs: number | null;
  remainingMs: number;
}

function toEpochMs(value: Date | string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    const t = value.getTime();
    return Number.isFinite(t) ? t : null;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Evaluates whether a LOCKED escrow is eligible for automated 48h post-delivery release,
 * needs an undelivered-expiry buyer alert, or must be skipped for safety.
 *
 * Non-negotiable safety invariants:
 *  - NEVER auto-release any escrow with an active DisputeRecord or non-LOCKED status.
 *  - NEVER auto-release to a seller who never logged delivery (ESCROW_SELLER_DELIVERED).
 *  - NEVER double-process an escrow currently held by an active concurrency sweep lease.
 */
export function evaluateEscrowTimelockAction(
  input: EscrowTimelockInput
): EscrowTimelockEvaluation {
  const nowMs = Number.isFinite(input.nowMs) ? Number(input.nowMs) : Date.now();
  const windowMs =
    typeof input.autoReleaseWindowMs === "number" && input.autoReleaseWindowMs > 0
      ? input.autoReleaseWindowMs
      : DEFAULT_DELIVERY_AUTORELEASE_MS;

  const statusUpper = String(input.status || "").trim().toUpperCase();
  if (statusUpper !== "LOCKED") {
    return {
      escrowId: input.escrowId,
      decision: "SKIP_STATUS",
      reason: `Status is '${statusUpper}', not LOCKED.`,
      autoReleaseAtMs: null,
      remainingMs: 0,
    };
  }

  if (input.hasActiveDispute) {
    return {
      escrowId: input.escrowId,
      decision: "SKIP_DISPUTED",
      reason: "Active dispute record blocks automated release.",
      autoReleaseAtMs: null,
      remainingMs: 0,
    };
  }

  const leaseUntilMs = toEpochMs(input.sweepLeaseUntil);
  if (leaseUntilMs !== null && leaseUntilMs > nowMs) {
    return {
      escrowId: input.escrowId,
      decision: "SKIP_LEASED",
      reason: "Escrow currently holds an active sweep lease.",
      autoReleaseAtMs: null,
      remainingMs: leaseUntilMs - nowMs,
    };
  }

  const timelockMs = toEpochMs(input.timelockExpiresAt);
  const deliveredMs = toEpochMs(input.sellerDeliveredAt);

  if (deliveredMs === null) {
    if (timelockMs !== null && nowMs >= timelockMs) {
      return {
        escrowId: input.escrowId,
        decision: "FLAG_UNDELIVERED_EXPIRED",
        reason:
          "Timelock elapsed without seller delivery confirmation; flag for buyer refund/dispute review.",
        autoReleaseAtMs: null,
        remainingMs: 0,
      };
    }

    return {
      escrowId: input.escrowId,
      decision: "SKIP_NOT_DELIVERED",
      reason: "Seller has not yet marked order delivered.",
      autoReleaseAtMs: null,
      remainingMs: timelockMs !== null ? Math.max(0, timelockMs - nowMs) : 0,
    };
  }

  // Buyer always gets at least the full 48h inspection window AFTER seller marks delivered,
  // and never releases before timelockExpiresAt if that is later.
  const deliveryWindowEndsMs = deliveredMs + windowMs;
  const autoReleaseAtMs =
    timelockMs !== null
      ? Math.max(deliveryWindowEndsMs, timelockMs)
      : deliveryWindowEndsMs;

  if (nowMs < autoReleaseAtMs) {
    return {
      escrowId: input.escrowId,
      decision: "WAIT_TIMELOCK",
      reason: "Buyer 48h post-delivery inspection window is still active.",
      autoReleaseAtMs,
      remainingMs: autoReleaseAtMs - nowMs,
    };
  }

  return {
    escrowId: input.escrowId,
    decision: "ELIGIBLE_AUTO_RELEASE",
    reason:
      "Seller delivered and 48h buyer inspection window elapsed with zero disputes.",
    autoReleaseAtMs,
    remainingMs: 0,
  };
}

export type DisputeSlaDecision =
  | "SKIP_NOT_VOTING"
  | "WITHIN_SLA"
  | "READY_QUORUM_FINALIZE"
  | "ESCALATE_OVERDUE_DISPUTE";

export interface DisputeSlaInput {
  escrowId: string;
  status: string;
  createdAt: Date | string | number;
  votesForConsumer: number;
  votesForMerchant: number;
  nowMs?: number;
  slaWindowMs?: number;
}

export interface DisputeSlaEvaluation {
  escrowId: string;
  decision: DisputeSlaDecision;
  winningSide: "BUYER" | "SELLER" | null;
  elapsedMs: number;
  reason: string;
}

/**
 * Evaluates a 5-Elder DisputeRecord against the 72-hour adjudication SLA.
 */
export function evaluateDisputeSlaAction(
  input: DisputeSlaInput
): DisputeSlaEvaluation {
  const nowMs = Number.isFinite(input.nowMs) ? Number(input.nowMs) : Date.now();
  const slaMs =
    typeof input.slaWindowMs === "number" && input.slaWindowMs > 0
      ? input.slaWindowMs
      : DEFAULT_DISPUTE_SLA_MS;

  const statusUpper = String(input.status || "").trim().toUpperCase();
  if (statusUpper !== "VOTING") {
    return {
      escrowId: input.escrowId,
      decision: "SKIP_NOT_VOTING",
      winningSide: null,
      elapsedMs: 0,
      reason: `Dispute status is '${statusUpper}', not VOTING.`,
    };
  }

  const createdMs = toEpochMs(input.createdAt) ?? nowMs;
  const elapsedMs = Math.max(0, nowMs - createdMs);
  const consumerVotes = Math.max(0, Number(input.votesForConsumer || 0));
  const merchantVotes = Math.max(0, Number(input.votesForMerchant || 0));

  if (consumerVotes >= ELDER_QUORUM_THRESHOLD) {
    return {
      escrowId: input.escrowId,
      decision: "READY_QUORUM_FINALIZE",
      winningSide: "BUYER",
      elapsedMs,
      reason: `5-Elder quorum reached for BUYER (${consumerVotes}-${merchantVotes}).`,
    };
  }

  if (merchantVotes >= ELDER_QUORUM_THRESHOLD) {
    return {
      escrowId: input.escrowId,
      decision: "READY_QUORUM_FINALIZE",
      winningSide: "SELLER",
      elapsedMs,
      reason: `5-Elder quorum reached for SELLER (${merchantVotes}-${consumerVotes}).`,
    };
  }

  if (elapsedMs >= slaMs) {
    return {
      escrowId: input.escrowId,
      decision: "ESCALATE_OVERDUE_DISPUTE",
      winningSide: null,
      elapsedMs,
      reason: `Dispute open ${Math.round(elapsedMs / 3_600_000)}h without 3-of-5 Elder quorum; escalating to Stewards & Elder jury.`,
    };
  }

  return {
    escrowId: input.escrowId,
    decision: "WITHIN_SLA",
    winningSide: null,
    elapsedMs,
    reason: "Dispute is within the 72h 5-Elder adjudication window.",
  };
}

export type ReconciliationStatus =
  | "RECONCILED_OK"
  | "MISSING_TXID"
  | "INVALID_TXID_FORMAT"
  | "HORIZON_TX_NOT_FOUND"
  | "HORIZON_TX_FAILED"
  | "HORIZON_UNREACHABLE"
  | "LEDGER_DRIFT";

export interface ReconciliationInput {
  escrowId: string;
  dbStatus: string;
  txid?: string | null;
  sorobanTxHash?: string | null;
  meshLedgerRecorded: boolean;
  horizonCheck?:
    | { state: "SKIPPED" }
    | { state: "FOUND"; successful: boolean }
    | { state: "NOT_FOUND" }
    | { state: "ERROR"; message: string };
}

export interface ReconciliationResult {
  escrowId: string;
  status: ReconciliationStatus;
  driftDetected: boolean;
  detail: string;
}

export function isCanonical64HexTxid(value: unknown): boolean {
  return typeof value === "string" && HEX_64_TXID_REGEX.test(value.trim());
}

/**
 * Classifies DB <-> Pi Horizon <-> MeshLedger consistency for an escrow record.
 */
export function reconcileEscrowAgainstHorizon(
  input: ReconciliationInput
): ReconciliationResult {
  const statusUpper = String(input.dbStatus || "").trim().toUpperCase();
  const primaryHash = String(input.txid || input.sorobanTxHash || "").trim();

  if (!primaryHash) {
    return {
      escrowId: input.escrowId,
      status: "MISSING_TXID",
      driftDetected: true,
      detail: `Escrow in status '${statusUpper}' has neither a Pi TXID nor a Soroban tx hash.`,
    };
  }

  if (!isCanonical64HexTxid(primaryHash)) {
    return {
      escrowId: input.escrowId,
      status: "INVALID_TXID_FORMAT",
      driftDetected: true,
      detail: `Recorded hash '${primaryHash.slice(0, 16)}...' is not a canonical 64-hex ledger TXID.`,
    };
  }

  if (input.horizonCheck && input.horizonCheck.state !== "SKIPPED") {
    if (input.horizonCheck.state === "NOT_FOUND") {
      return {
        escrowId: input.escrowId,
        status: "HORIZON_TX_NOT_FOUND",
        driftDetected: true,
        detail: "Recorded TXID was not found on configured Pi Horizon endpoint.",
      };
    }
    if (input.horizonCheck.state === "ERROR") {
      return {
        escrowId: input.escrowId,
        status: "HORIZON_UNREACHABLE",
        driftDetected: true,
        detail: `Pi Horizon lookup failed: ${input.horizonCheck.message}`,
      };
    }
    if (input.horizonCheck.state === "FOUND" && !input.horizonCheck.successful) {
      return {
        escrowId: input.escrowId,
        status: "HORIZON_TX_FAILED",
        driftDetected: true,
        detail: "Pi Horizon reports transaction failed (successful=false).",
      };
    }
  }

  if (
    (statusUpper === "RELEASED" || statusUpper === "REFUNDED") &&
    !input.meshLedgerRecorded
  ) {
    return {
      escrowId: input.escrowId,
      status: "LEDGER_DRIFT",
      driftDetected: true,
      detail: `Escrow is '${statusUpper}' in EscrowLock but missing a matching MeshLedger settlement record.`,
    };
  }

  return {
    escrowId: input.escrowId,
    status: "RECONCILED_OK",
    driftDetected: false,
    detail: "EscrowLock, TXID format, Horizon check, and MeshLedger are consistent.",
  };
}

/**
 * Fail-closed settlement gate for automated timelock release:
 *  - On Mainnet, requires EITHER verified on-chain Soroban release OR verified A2U payout.
 *    Never flips a Mainnet escrow to RELEASED without real settlement proof.
 *  - On Testnet/sandbox, permits release when Soroban succeeded, A2U succeeded, OR no live vault exists and A2U is explicitly disabled.
 */
export function canFinalizeAutoRelease(params: {
  network: "mainnet" | "testnet";
  hasLiveSorobanVault: boolean;
  sorobanReleased: boolean;
  a2uEnabled: boolean;
  a2uAttempted: boolean;
  a2uOk: boolean;
}): { allowed: boolean; reason: string } {
  if (params.hasLiveSorobanVault && !params.sorobanReleased) {
    return {
      allowed: false,
      reason: "DEFERRED_SOROBAN_RELEASE_FAILED",
    };
  }

  if (params.a2uEnabled && (!params.a2uAttempted || !params.a2uOk)) {
    return {
      allowed: false,
      reason: "DEFERRED_A2U_PAYOUT_FAILED",
    };
  }

  if (
    params.network === "mainnet" &&
    !params.sorobanReleased &&
    !(params.a2uAttempted && params.a2uOk)
  ) {
    return {
      allowed: false,
      reason: "DEFERRED_MAINNET_REQUIRES_ONCHAIN_OR_A2U_SETTLEMENT",
    };
  }

  return {
    allowed: true,
    reason: "SETTLEMENT_VERIFIED",
  };
}

export interface EscrowInspectionReminderEvaluation {
  shouldRemindInApp: boolean;
  shouldDispatchPiPortalWebhook: boolean;
  remainingHours: number;
  reason:
    | "ELIGIBLE_CLOSING_INSPECTION_REMINDER"
    | "SKIP_NOT_IN_INSPECTION_WINDOW"
    | "SKIP_OUTSIDE_CLOSING_THRESHOLD"
    | "SKIP_ALREADY_REMINDED_RECENTLY";
}

/**
 * Opt-in server feature flag controlling whether scheduled cron workers dispatch
 * outbound `POST https://api.minepi.com/v2/in_app_notifications/notify` webhooks.
 * Defaults to `false` (local inbox & audit seal only) unless `ENABLE_CRON_PI_NOTIFICATIONS="true"`.
 */
export function isCronPiPortalNotificationsEnabled(
  env?: Record<string, string | undefined>
): boolean {
  const source = env ?? process.env;
  return (
    String(source.ENABLE_CRON_PI_NOTIFICATIONS || "")
      .trim()
      .toLowerCase() === "true"
  );
}

/**
 * Evaluates whether a Buyer currently inside the 48h post-delivery `WAIT_TIMELOCK` window
 * should receive a proactive closing-window inspection reminder (default: final 12 hours),
 * deduplicated across a 24h audit window and gated by `ENABLE_CRON_PI_NOTIFICATIONS`.
 */
export function evaluateEscrowInspectionReminder(params: {
  evaluation: EscrowTimelockEvaluation;
  alreadyRemindedWithinWindow: boolean;
  cronPiNotificationsEnabled: boolean;
  reminderThresholdMs?: number;
}): EscrowInspectionReminderEvaluation {
  const thresholdMs =
    typeof params.reminderThresholdMs === "number" && params.reminderThresholdMs > 0
      ? params.reminderThresholdMs
      : DEFAULT_INSPECTION_REMINDER_THRESHOLD_MS;

  if (params.evaluation.decision !== "WAIT_TIMELOCK" || params.evaluation.remainingMs <= 0) {
    return {
      shouldRemindInApp: false,
      shouldDispatchPiPortalWebhook: false,
      remainingHours: 0,
      reason: "SKIP_NOT_IN_INSPECTION_WINDOW",
    };
  }

  const remainingHours = Math.max(
    1,
    Math.ceil(params.evaluation.remainingMs / 3_600_000)
  );

  if (params.evaluation.remainingMs > thresholdMs) {
    return {
      shouldRemindInApp: false,
      shouldDispatchPiPortalWebhook: false,
      remainingHours,
      reason: "SKIP_OUTSIDE_CLOSING_THRESHOLD",
    };
  }

  if (params.alreadyRemindedWithinWindow) {
    return {
      shouldRemindInApp: false,
      shouldDispatchPiPortalWebhook: false,
      remainingHours,
      reason: "SKIP_ALREADY_REMINDED_RECENTLY",
    };
  }

  return {
    shouldRemindInApp: true,
    shouldDispatchPiPortalWebhook: Boolean(params.cronPiNotificationsEnabled),
    remainingHours,
    reason: "ELIGIBLE_CLOSING_INSPECTION_REMINDER",
  };
}
