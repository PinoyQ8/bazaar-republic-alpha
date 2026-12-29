// Location: app/api/cron/escrow-timelock/route.ts
// Scheduled worker (Vercel Cron GET + external/SoloHost POST) for:
//  1. Automated 48h post-delivery escrow release (fail-closed on Mainnet without Soroban/A2U settlement)
//  2. Undelivered expired escrow buyer protection alerts
//  3. 72h 5-Elder dispute SLA escalation & quorum-ready alerts

import { NextRequest, NextResponse } from "next/server";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { prisma } from "@/lib/prisma";
import { safeEqualSecret } from "@/lib/auth/route-guards";
import {
  bazaarVaultService,
  hasConfiguredVaultContract,
} from "@/services/bazaarVaultService";
import {
  resolveServerSignerSecret,
  resolveVaultContractId,
  tryNormalizeEscrowSymbol,
} from "@/lib/soroban-config";
import { isValidSorobanAddress } from "@/lib/protocol30";
import { recordEscrowAuditLog } from "@/lib/escrow/escrowAuth";
import { executeEscrowA2USettlement } from "@/lib/pi/escrowA2u";
import {
  notifyEscrowInspectionClosingViaRetentionFlywheel,
  notifyEscrowLifecycleEvent,
} from "@/lib/pi/notifications";
import { resolveMeshNetwork } from "@/lib/pi/paymentEnv";
import {
  applyEscrowTrustScoreDelta,
  ESCROW_TRUST_DELTAS,
} from "@/lib/mesh/trustScoreUpdater";
import { creditWholesaleRestockDeliveryTx } from "@/lib/pos/wholesale-restock";
import {
  canFinalizeAutoRelease,
  DEFAULT_SWEEP_LEASE_MS,
  evaluateDisputeSlaAction,
  evaluateEscrowInspectionReminder,
  evaluateEscrowTimelockAction,
  isCronPiPortalNotificationsEnabled,
} from "@/lib/escrow/timelockEngine";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const MAX_ESCROWS_PER_RUN = 25;
const MAX_DISPUTES_PER_RUN = 25;
const ALERT_DEDUP_WINDOW_MS = 24 * 60 * 60 * 1000;

function authorizeCron(req: NextRequest): NextResponse | null {
  const cronSecret = (process.env.CRON_SECRET || "").trim();
  const adminSecret = (process.env.ADMIN_SECRET || "").trim();
  const workerSecret = (process.env.SYNC_WORKER_SECRET || "").trim();

  const headerCron = (req.headers.get("x-cron-secret") || "").trim();
  const headerAdmin = (req.headers.get("x-admin-secret") || "").trim();
  const headerWorker = (req.headers.get("x-sync-worker-secret") || "").trim();
  const authHeader = (req.headers.get("authorization") || "").trim();
  const bearer = /^Bearer\s+/i.test(authHeader)
    ? authHeader.replace(/^Bearer\s+/i, "").trim()
    : "";

  const authorized =
    (Boolean(headerCron) &&
      (safeEqualSecret(headerCron, cronSecret) ||
        safeEqualSecret(headerCron, adminSecret))) ||
    (Boolean(headerAdmin) && safeEqualSecret(headerAdmin, adminSecret)) ||
    (Boolean(headerWorker) && safeEqualSecret(headerWorker, workerSecret)) ||
    (Boolean(bearer) &&
      (safeEqualSecret(bearer, cronSecret) ||
        safeEqualSecret(bearer, adminSecret) ||
        safeEqualSecret(bearer, workerSecret)));

  if (!authorized) {
    return NextResponse.json(
      {
        success: false,
        error: "UNAUTHORIZED_CRON_DISPATCH",
        message: "Valid CRON_SECRET, SYNC_WORKER_SECRET, or ADMIN_SECRET is required.",
      },
      { status: 401 }
    );
  }
  return null;
}

function parseJsonSafe(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

async function runEscrowTimelockSweep(req: NextRequest, dryRun: boolean) {
  const db = prisma as any;
  const now = new Date();
  const nowMs = now.getTime();
  const network = resolveMeshNetwork({
    hostOrOrigin:
      req.headers.get("x-forwarded-host") ||
      req.headers.get("host") ||
      req.headers.get("origin") ||
      req.url,
  });
  const a2uEnabled =
    String(process.env.ENABLE_ESCROW_A2U_PAYOUT || "")
      .trim()
      .toLowerCase() === "true";
  const cronPiNotificationsEnabled = isCronPiPortalNotificationsEnabled();
  const activeVaultContractId = resolveVaultContractId();

  // 1. Load LOCKED escrows and recent delivery/alert audit logs
  const lockedEscrows: any[] = db?.escrowLock?.findMany
    ? await db.escrowLock.findMany({
        where: { status: "LOCKED" },
        include: { dispute: true },
        orderBy: { timelockExpiresAt: "asc" },
        take: MAX_ESCROWS_PER_RUN,
      })
    : [];

  const deliveredLogs: any[] = db?.auditLog?.findMany
    ? await db.auditLog
        .findMany({
          where: {
            action: {
              in: [
                "ESCROW_SELLER_DELIVERED",
                "ESCROW_INSPECTION_CLOSING_ALERT",
                "ESCROW_UNDELIVERED_EXPIRED_ALERT",
                "ESCROW_DISPUTE_SLA_ESCALATED",
                "ESCROW_DISPUTE_QUORUM_READY",
              ],
            },
          },
          orderBy: { timestamp: "desc" },
          take: 250,
        })
        .catch(() => [])
    : [];

  const deliveredAtByEscrow = new Map<string, number>();
  const recentAlertByKey = new Set<string>();

  for (const log of deliveredLogs) {
    const payload = parseJsonSafe(log.payload);
    const eid = typeof payload?.escrowId === "string" ? payload.escrowId.trim() : "";
    if (!eid) continue;

    const tsMs =
      log.timestamp instanceof Date
        ? log.timestamp.getTime()
        : Date.parse(String(log.timestamp || ""));

    if (log.action === "ESCROW_SELLER_DELIVERED") {
      const explicitDelivered =
        typeof payload?.deliveredAt === "string"
          ? Date.parse(payload.deliveredAt)
          : NaN;
      const effectiveMs = Number.isFinite(explicitDelivered)
        ? explicitDelivered
        : Number.isFinite(tsMs)
          ? tsMs
          : null;
      if (effectiveMs !== null && !deliveredAtByEscrow.has(eid)) {
        deliveredAtByEscrow.set(eid, effectiveMs);
      }
    } else if (Number.isFinite(tsMs) && nowMs - tsMs < ALERT_DEDUP_WINDOW_MS) {
      recentAlertByKey.add(`${log.action}:${eid}`);
    }
  }

  const escrowResults: Array<Record<string, unknown>> = [];
  let releasedCount = 0;
  let deferredCount = 0;
  let undeliveredFlaggedCount = 0;
  let inspectionRemindersCount = 0;
  let piPortalDeliveredCount = 0;

  for (const escrow of lockedEscrows) {
    const eid = String(escrow.escrowId || "").trim();
    const evaluation = evaluateEscrowTimelockAction({
      escrowId: eid,
      status: escrow.status,
      hasActiveDispute: Boolean(escrow.dispute),
      timelockExpiresAt: escrow.timelockExpiresAt,
      sellerDeliveredAt: deliveredAtByEscrow.get(eid) ?? null,
      sweepLeaseUntil: escrow.sweepLeaseUntil ?? null,
      nowMs,
    });

    if (evaluation.decision === "FLAG_UNDELIVERED_EXPIRED") {
      undeliveredFlaggedCount += 1;
      const dedupKey = `ESCROW_UNDELIVERED_EXPIRED_ALERT:${eid}`;
      if (!dryRun && !recentAlertByKey.has(dedupKey)) {
        await db.escrowLock
          .update({
            where: { id: escrow.id },
            data: {
              lastSyncError: "UNDELIVERED_PAST_TIMELOCK",
              updatedAt: new Date(),
            },
          })
          .catch(() => null);

        await recordEscrowAuditLog({
          action: "ESCROW_UNDELIVERED_EXPIRED_ALERT",
          nodeId: "CRON_ESCROW_TIMELOCK",
          payload: {
            escrowId: eid,
            timelockExpiresAt: escrow.timelockExpiresAt,
            reason: evaluation.reason,
          },
        });

        const notifyRes = await notifyEscrowLifecycleEvent({
          event: "ORDER_LOCKED",
          escrowId: eid,
          amountPi: Number(escrow.amount || 0),
          recipientCandidates: [escrow.consumerUid, escrow.providerId],
          note: "48h timelock elapsed without delivery confirmation — review or open dispute.",
          subroute: `/orders/${encodeURIComponent(eid)}`,
          reqHeaders: req.headers,
          explicitNetwork: network,
          piPortalEnabled: cronPiNotificationsEnabled,
        });
        piPortalDeliveredCount += notifyRes.deliveredCount;
      }
      escrowResults.push({
        escrowId: eid,
        decision: evaluation.decision,
        dryRun,
        reason: evaluation.reason,
      });
      continue;
    }

    if (evaluation.decision === "WAIT_TIMELOCK") {
      const reminderDedupKey = `ESCROW_INSPECTION_CLOSING_ALERT:${eid}`;
      const reminder = evaluateEscrowInspectionReminder({
        evaluation,
        alreadyRemindedWithinWindow: recentAlertByKey.has(reminderDedupKey),
        cronPiNotificationsEnabled,
      });

      if (reminder.shouldRemindInApp) {
        inspectionRemindersCount += 1;
        if (!dryRun) {
          recentAlertByKey.add(reminderDedupKey);
          await recordEscrowAuditLog({
            action: "ESCROW_INSPECTION_CLOSING_ALERT",
            nodeId: "CRON_ESCROW_TIMELOCK",
            payload: {
              escrowId: eid,
              remainingHours: reminder.remainingHours,
              piPortalDispatched: reminder.shouldDispatchPiPortalWebhook,
            },
          });

          const reminderNotifyRes =
            await notifyEscrowInspectionClosingViaRetentionFlywheel({
              escrowId: eid,
              amountPi: Number(escrow.amount || 0),
              buyerCandidate: escrow.consumerUid,
              remainingHours: reminder.remainingHours,
              subroute: `/orders/${encodeURIComponent(eid)}`,
              piPortalEnabled: cronPiNotificationsEnabled,
              explicitNetwork: network,
              reqHeaders: req.headers,
            });
          piPortalDeliveredCount += reminderNotifyRes.deliveredCount;
        }
      }

      escrowResults.push({
        escrowId: eid,
        decision: evaluation.decision,
        remainingMs: evaluation.remainingMs,
        inspectionReminderQueued: reminder.shouldRemindInApp,
        piPortalWebhookEligible: reminder.shouldDispatchPiPortalWebhook,
      });
      continue;
    }

    if (evaluation.decision !== "ELIGIBLE_AUTO_RELEASE") {
      escrowResults.push({
        escrowId: eid,
        decision: evaluation.decision,
        remainingMs: evaluation.remainingMs,
      });
      continue;
    }

    if (dryRun) {
      escrowResults.push({
        escrowId: eid,
        decision: "DRY_RUN_ELIGIBLE_AUTO_RELEASE",
        amountPi: escrow.amount,
      });
      continue;
    }

    // Acquire atomic concurrency lease before touching Soroban / A2U
    const leaseUntil = new Date(nowMs + DEFAULT_SWEEP_LEASE_MS);
    const leaseRes = await db.escrowLock
      .updateMany({
        where: {
          id: escrow.id,
          status: "LOCKED",
          OR: [{ sweepLeaseUntil: null }, { sweepLeaseUntil: { lt: now } }],
        },
        data: {
          sweepLeaseUntil: leaseUntil,
          sweepAttemptCount: { increment: 1 },
        },
      })
      .catch(() => ({ count: 0 }));

    if (!leaseRes || leaseRes.count === 0) {
      escrowResults.push({
        escrowId: eid,
        decision: "SKIP_LEASE_CONTENTION",
      });
      continue;
    }

    const normalizedSymbol = tryNormalizeEscrowSymbol(eid);
    const liveVault =
      normalizedSymbol && hasConfiguredVaultContract()
        ? await bazaarVaultService.getVault(normalizedSymbol).catch(() => null)
        : null;

    let sorobanReleased = false;
    let onChainTxHash: string | null = null;
    let releaseError: string | null = null;

    if (liveVault) {
      const onChainStatus = String(liveVault.status || "").toUpperCase();
      if (onChainStatus === "RELEASED") {
        sorobanReleased = true;
      } else if (onChainStatus === "LOCKED") {
        const rawSecret = resolveServerSignerSecret();
        if (!rawSecret || !StrKey.isValidEd25519SecretSeed(rawSecret)) {
          releaseError = "SERVER_SIGNER_NOT_CONFIGURED";
        } else {
          try {
            const signer = Keypair.fromSecret(rawSecret);
            const onChainConsumer = String(liveVault.consumer || "").trim();
            const callerAddr =
              onChainConsumer && isValidSorobanAddress(onChainConsumer)
                ? onChainConsumer
                : signer.publicKey();
            const txResult: any = await bazaarVaultService.releaseFunds(
              normalizedSymbol!,
              callerAddr,
              signer
            );
            onChainTxHash = String(txResult?.hash || txResult?.txHash || "").trim() || null;
            sorobanReleased = Boolean(onChainTxHash);
          } catch (err: unknown) {
            releaseError =
              err instanceof Error ? err.message : "SOROBAN_RELEASE_FAILED";
          }
        }
      } else {
        releaseError = `ONCHAIN_STATUS_${onChainStatus}`;
      }
    }

    const amountPi = Number(escrow.amount || 0);
    const sellerRecipient = String(
      escrow.providerId || liveVault?.provider || ""
    ).trim();

    const a2uPayout =
      !releaseError && amountPi > 0 && sellerRecipient
        ? await executeEscrowA2USettlement({
            escrowId: eid,
            recipientCandidate: sellerRecipient,
            amountPi,
            direction: "RELEASE_TO_SELLER",
            memo: `Bazaar 48h Auto-Release ${eid}`,
            reqHeaders: req.headers,
            explicitNetwork: network,
          })
        : {
            attempted: false,
            ok: false,
            skippedReason: releaseError || "MISSING_SELLER_OR_AMOUNT",
          };

    const gate = canFinalizeAutoRelease({
      network,
      hasLiveSorobanVault: Boolean(liveVault),
      sorobanReleased,
      a2uEnabled,
      a2uAttempted: Boolean(a2uPayout.attempted),
      a2uOk: Boolean(a2uPayout.ok),
    });

    if (!gate.allowed) {
      deferredCount += 1;
      const reasonCode = releaseError || gate.reason;
      await db.escrowLock
        .update({
          where: { id: escrow.id },
          data: {
            sweepLeaseUntil: null,
            lastSyncError: reasonCode.slice(0, 240),
            updatedAt: new Date(),
          },
        })
        .catch(() => null);

      await recordEscrowAuditLog({
        action: "ESCROW_AUTORELEASE_DEFERRED",
        nodeId: "CRON_ESCROW_TIMELOCK",
        payload: {
          escrowId: eid,
          network,
          reason: reasonCode,
          a2uSkippedReason: a2uPayout.skippedReason || null,
        },
      });

      escrowResults.push({
        escrowId: eid,
        decision: "DEFERRED_FAIL_CLOSED",
        reason: reasonCode,
      });
      continue;
    }

    // Verified release — finalize DB, wholesale restock, TrustScore, AuditLog & notifications
    const existingPiTxid =
      typeof escrow.txid === "string" && escrow.txid.trim()
        ? escrow.txid.trim()
        : null;

    await db.escrowLock.update({
      where: { id: escrow.id },
      data: {
        status: "RELEASED",
        sweepLeaseUntil: null,
        lastSyncError: null,
        ...(onChainTxHash ? { sorobanTxHash: onChainTxHash } : {}),
        ...(!existingPiTxid && onChainTxHash ? { txid: onChainTxHash } : {}),
        contractId: activeVaultContractId || escrow.contractId || null,
        updatedAt: new Date(),
      },
    });

    if (db?.$transaction && escrow.restockSku && Number(escrow.restockQty || 0) > 0) {
      await db
        .$transaction(async (tx: any) =>
          creditWholesaleRestockDeliveryTx(tx, {
            escrowId: eid,
            note: `48h timelock auto-release (${onChainTxHash || a2uPayout.txid || "CRON"})`,
          })
        )
        .catch((err: unknown) =>
          console.warn("[CRON_WHOLESALE_RESTOCK_WARN]", err)
        );
    }

    if (network === "testnet") {
      await applyEscrowTrustScoreDelta({
        identifier: escrow.consumerUid,
        baseDelta: ESCROW_TRUST_DELTAS.RELEASE_REWARD,
        event: "ESCROW_RELEASED",
        refId: eid,
        network,
      }).catch(() => null);
    }

    await recordEscrowAuditLog({
      action: "ESCROW_TIMELOCK_AUTORELEASED",
      nodeId: "CRON_ESCROW_TIMELOCK",
      payload: {
        escrowId: eid,
        network,
        amountPi,
        sorobanTxHash: onChainTxHash,
        a2uTxid: a2uPayout.txid || null,
      },
    });

    const releaseNotifyRes = await notifyEscrowLifecycleEvent({
      event: "ESCROW_RELEASED",
      escrowId: eid,
      amountPi,
      recipientCandidates: [escrow.consumerUid, escrow.providerId],
      note: "48h post-delivery timelock elapsed with zero disputes — funds auto-released.",
      subroute: `/orders/${encodeURIComponent(eid)}`,
      reqHeaders: req.headers,
      explicitNetwork: network,
      piPortalEnabled: cronPiNotificationsEnabled,
    });
    piPortalDeliveredCount += releaseNotifyRes.deliveredCount;

    releasedCount += 1;
    escrowResults.push({
      escrowId: eid,
      decision: "AUTO_RELEASED",
      sorobanTxHash: onChainTxHash,
      a2uTxid: a2uPayout.txid || null,
    });
  }

  // 2. Evaluate open 5-Elder DisputeRecord rows against 72h SLA
  const openDisputes: any[] = db?.disputeRecord?.findMany
    ? await db.disputeRecord.findMany({
        where: { status: "VOTING" },
        include: { escrowLock: true },
        orderBy: { createdAt: "asc" },
        take: MAX_DISPUTES_PER_RUN,
      })
    : [];

  const disputeResults: Array<Record<string, unknown>> = [];
  let escalatedDisputesCount = 0;
  let quorumReadyCount = 0;

  for (const dispute of openDisputes) {
    const eid = String(dispute.escrowId || "").trim();
    const sla = evaluateDisputeSlaAction({
      escrowId: eid,
      status: dispute.status,
      createdAt: dispute.createdAt,
      votesForConsumer: dispute.votesForConsumer,
      votesForMerchant: dispute.votesForMerchant,
      nowMs,
    });

    if (sla.decision === "ESCALATE_OVERDUE_DISPUTE") {
      escalatedDisputesCount += 1;
      const dedupKey = `ESCROW_DISPUTE_SLA_ESCALATED:${eid}`;
      if (!dryRun && !recentAlertByKey.has(dedupKey)) {
        await recordEscrowAuditLog({
          action: "ESCROW_DISPUTE_SLA_ESCALATED",
          nodeId: "CRON_ESCROW_TIMELOCK",
          payload: {
            escrowId: eid,
            elapsedHours: Math.round(sla.elapsedMs / 3_600_000),
            votesForConsumer: dispute.votesForConsumer,
            votesForMerchant: dispute.votesForMerchant,
            selectedElders: dispute.selectedElders || [],
          },
        });

        const escalateNotifyRes = await notifyEscrowLifecycleEvent({
          event: "DISPUTE_OPENED",
          escrowId: eid,
          amountPi: Number(dispute.escrowLock?.amount || 0),
          recipientCandidates: [
            ...(Array.isArray(dispute.selectedElders) ? dispute.selectedElders : []),
            dispute.escrowLock?.consumerUid,
            dispute.escrowLock?.providerId,
          ],
          note: "72h 5-Elder dispute SLA elapsed — Steward/Elder vote required.",
          subroute: `/orders/${encodeURIComponent(eid)}`,
          reqHeaders: req.headers,
          explicitNetwork: network,
          piPortalEnabled: cronPiNotificationsEnabled,
        });
        piPortalDeliveredCount += escalateNotifyRes.deliveredCount;
      }
    } else if (sla.decision === "READY_QUORUM_FINALIZE") {
      quorumReadyCount += 1;
      const dedupKey = `ESCROW_DISPUTE_QUORUM_READY:${eid}`;
      if (!dryRun && !recentAlertByKey.has(dedupKey)) {
        await recordEscrowAuditLog({
          action: "ESCROW_DISPUTE_QUORUM_READY",
          nodeId: "CRON_ESCROW_TIMELOCK",
          payload: {
            escrowId: eid,
            winningSide: sla.winningSide,
            votesForConsumer: dispute.votesForConsumer,
            votesForMerchant: dispute.votesForMerchant,
          },
        });

        const quorumNotifyRes = await notifyEscrowLifecycleEvent({
          event: "DISPUTE_QUORUM_READY",
          escrowId: eid,
          amountPi: Number(dispute.escrowLock?.amount || 0),
          recipientCandidates: [
            dispute.escrowLock?.consumerUid,
            dispute.escrowLock?.providerId,
          ],
          note: `3-of-5 Elder quorum reached for ${sla.winningSide}.`,
          subroute: `/orders/${encodeURIComponent(eid)}`,
          reqHeaders: req.headers,
          explicitNetwork: network,
          piPortalEnabled: cronPiNotificationsEnabled,
        });
        piPortalDeliveredCount += quorumNotifyRes.deliveredCount;
      }
    }

    disputeResults.push({
      escrowId: eid,
      decision: sla.decision,
      winningSide: sla.winningSide,
      elapsedHours: Math.round(sla.elapsedMs / 3_600_000),
    });
  }

  return NextResponse.json({
    success: true,
    network,
    dryRun,
    timestamp: now.toISOString(),
    summary: {
      scannedEscrows: lockedEscrows.length,
      releasedCount,
      deferredCount,
      undeliveredFlaggedCount,
      inspectionRemindersCount,
      scannedDisputes: openDisputes.length,
      escalatedDisputesCount,
      quorumReadyCount,
      cronPiNotificationsEnabled,
      piPortalDeliveredCount,
    },
    escrows: escrowResults,
    disputes: disputeResults,
  });
}

export async function GET(req: NextRequest) {
  const denied = authorizeCron(req);
  if (denied) return denied;

  try {
    const dryRun =
      new URL(req.url).searchParams.get("dryRun")?.toLowerCase() === "true";
    return await runEscrowTimelockSweep(req, dryRun);
  } catch (err: unknown) {
    console.error("[CRON_ESCROW_TIMELOCK_GET_ERROR]", err);
    return NextResponse.json(
      {
        success: false,
        error: "CRON_ESCROW_TIMELOCK_FAULT",
        message: err instanceof Error ? err.message : "Escrow timelock sweep failed.",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const denied = authorizeCron(req);
  if (denied) return denied;

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const urlDryRun =
      new URL(req.url).searchParams.get("dryRun")?.toLowerCase() === "true";
    const dryRun = urlDryRun || body?.dryRun === true;
    return await runEscrowTimelockSweep(req, dryRun);
  } catch (err: unknown) {
    console.error("[CRON_ESCROW_TIMELOCK_POST_ERROR]", err);
    return NextResponse.json(
      {
        success: false,
        error: "CRON_ESCROW_TIMELOCK_FAULT",
        message: err instanceof Error ? err.message : "Escrow timelock sweep failed.",
      },
      { status: 500 }
    );
  }
}
