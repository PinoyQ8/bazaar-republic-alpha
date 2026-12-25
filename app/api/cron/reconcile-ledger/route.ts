// Location: app/api/cron/reconcile-ledger/route.ts
// Scheduled worker (Vercel Cron GET + external/SoloHost POST) for:
//  1. Read-only DB (EscrowLock + MeshLedger) <-> Pi Horizon ledger reconciliation
//  2. Recording AuditLog drift alerts whenever discrepancies are detected
//  3. Optional explicit SoloHost epoch payout dispatch on POST ({ dispatchEpochPayouts: true })

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { safeEqualSecret } from "@/lib/auth/route-guards";
import { resolveMeshNetwork } from "@/lib/pi/paymentEnv";
import {
  CANONICAL_PI_MAINNET_HORIZON_URL,
  CANONICAL_PI_TESTNET_HORIZON_URL,
} from "@/lib/soroban-config";
import { recordEscrowAuditLog } from "@/lib/escrow/escrowAuth";
import {
  isCanonical64HexTxid,
  reconcileEscrowAgainstHorizon,
  type ReconciliationInput,
  type ReconciliationResult,
} from "@/lib/escrow/timelockEngine";
import { runCentralSoloHostEpochPayout } from "@/lib/solohost-epoch-payout";
import {
  dispatchAlertWebhook,
  evaluateOutgoingBalanceAlert,
  logStructuredEvent,
} from "@/lib/observability/alerts";
import {
  evaluateMainnetReadiness,
  probeOutgoingWalletBalancePi,
} from "@/lib/mainnet/readinessChecks";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const DEFAULT_SAMPLE_LIMIT = 25;
const MAX_SAMPLE_LIMIT = 50;
const HORIZON_TIMEOUT_MS = 4_000;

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

async function probeHorizonTransaction(
  horizonBaseUrl: string,
  txid: string
): Promise<ReconciliationInput["horizonCheck"]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HORIZON_TIMEOUT_MS);
  try {
    const res = await fetch(
      `${horizonBaseUrl.replace(/\/+$/, "")}/transactions/${encodeURIComponent(txid)}`,
      {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: controller.signal,
      }
    );

    if (res.status === 404) {
      return { state: "NOT_FOUND" };
    }
    if (!res.ok) {
      return { state: "ERROR", message: `HTTP_${res.status}` };
    }
    const payload = (await res.json().catch(() => null)) as {
      successful?: boolean;
    } | null;
    return {
      state: "FOUND",
      successful: payload?.successful !== false,
    };
  } catch (err: unknown) {
    return {
      state: "ERROR",
      message: err instanceof Error ? err.message : "FETCH_ERROR",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function runReconciliation(
  req: NextRequest,
  options: {
    limit: number;
    skipHorizon: boolean;
    dryRun: boolean;
    dispatchEpochPayouts?: boolean;
    epochId?: string;
    poolPi?: string | number;
  }
) {
  const db = prisma as any;
  const now = new Date();
  const network = resolveMeshNetwork({
    hostOrOrigin:
      req.headers.get("x-forwarded-host") ||
      req.headers.get("host") ||
      req.headers.get("origin") ||
      req.url,
  });

  const horizonBaseUrl =
    network === "mainnet"
      ? CANONICAL_PI_MAINNET_HORIZON_URL
      : CANONICAL_PI_TESTNET_HORIZON_URL;

  const escrows: any[] = db?.escrowLock?.findMany
    ? await db.escrowLock.findMany({
        where: {
          status: { in: ["LOCKED", "RELEASED", "REFUNDED"] },
        },
        orderBy: { updatedAt: "desc" },
        take: options.limit,
      })
    : [];

  const hashesToCheck = Array.from(
    new Set(
      escrows
        .flatMap((e) => [e.txid, e.sorobanTxHash, e.paymentId])
        .map((v) => String(v || "").trim())
        .filter(Boolean)
    )
  );

  const ledgerRows: any[] =
    hashesToCheck.length > 0 && db?.meshLedger?.findMany
      ? await db.meshLedger
          .findMany({
            where: {
              OR: [
                { txHash: { in: hashesToCheck } },
                { txSignature: { in: hashesToCheck } },
              ],
            },
            select: { txHash: true, txSignature: true },
          })
          .catch(() => [])
      : [];

  const knownLedgerRefs = new Set<string>();
  for (const row of ledgerRows) {
    if (row.txHash) knownLedgerRefs.add(String(row.txHash).trim());
    if (row.txSignature) knownLedgerRefs.add(String(row.txSignature).trim());
  }

  const results: ReconciliationResult[] = [];
  for (const escrow of escrows) {
    const eid = String(escrow.escrowId || "").trim();
    const txid = String(escrow.txid || "").trim();
    const sorobanHash = String(escrow.sorobanTxHash || "").trim();
    const paymentId = String(escrow.paymentId || "").trim();

    const meshLedgerRecorded = Boolean(
      (txid && knownLedgerRefs.has(txid)) ||
        (sorobanHash && knownLedgerRefs.has(sorobanHash)) ||
        (paymentId && knownLedgerRefs.has(paymentId))
    );

    let horizonCheck: ReconciliationInput["horizonCheck"] = { state: "SKIPPED" };
    if (!options.skipHorizon && isCanonical64HexTxid(txid)) {
      horizonCheck = await probeHorizonTransaction(horizonBaseUrl, txid);
    }

    results.push(
      reconcileEscrowAgainstHorizon({
        escrowId: eid,
        dbStatus: escrow.status,
        txid: txid || null,
        sorobanTxHash: sorobanHash || null,
        meshLedgerRecorded,
        horizonCheck,
      })
    );
  }

  const driftItems = results.filter((r) => r.driftDetected);
  const reconciledCount = results.length - driftItems.length;

  const readiness = evaluateMainnetReadiness({
    ...process.env,
    NEXT_PUBLIC_PI_SANDBOX: network === "mainnet" ? "false" : "true",
  });

  let walletAlert: Record<string, unknown> | null = null;
  if (!options.skipHorizon) {
    const balanceProbe = await probeOutgoingWalletBalancePi(
      horizonBaseUrl,
      network
    );
    if (balanceProbe.ok && typeof balanceProbe.balancePi === "number") {
      const evaluation = evaluateOutgoingBalanceAlert({
        network,
        balancePi: balanceProbe.balancePi,
      });
      walletAlert = {
        ...evaluation,
        publicKey: balanceProbe.publicKey,
      };
      if (evaluation.severity === "WARN" || evaluation.severity === "CRITICAL") {
        logStructuredEvent(evaluation.severity, "A2U_WALLET_LOW_BALANCE", {
          network,
          publicKey: balanceProbe.publicKey,
          balancePi: evaluation.balancePi,
          warningThresholdPi: evaluation.warningThresholdPi,
          criticalThresholdPi: evaluation.criticalThresholdPi,
        });
        if (!options.dryRun) {
          await dispatchAlertWebhook({
            severity: evaluation.severity,
            event: "A2U_WALLET_LOW_BALANCE",
            message: evaluation.message,
            metadata: {
              network,
              publicKey: balanceProbe.publicKey,
              balancePi: evaluation.balancePi,
            },
          });
        }
      }
    } else if (!balanceProbe.skipped) {
      walletAlert = {
        severity: "WARN",
        network,
        error: balanceProbe.error || "BALANCE_PROBE_FAILED",
      };
    }
  }

  if (!options.dryRun && driftItems.length > 0) {
    await recordEscrowAuditLog({
      action: "LEDGER_RECONCILIATION_DRIFT_REPORT",
      nodeId: "CRON_RECONCILE_LEDGER",
      payload: {
        network,
        horizonBaseUrl,
        checkedCount: results.length,
        reconciledCount,
        driftCount: driftItems.length,
        driftSample: driftItems.slice(0, 10),
      },
    });
    logStructuredEvent("WARN", "LEDGER_RECONCILIATION_DRIFT", {
      network,
      checkedCount: results.length,
      driftCount: driftItems.length,
    });
    await dispatchAlertWebhook({
      severity: "WARN",
      event: "LEDGER_RECONCILIATION_DRIFT",
      message: `Detected ${driftItems.length} escrow ledger drift item(s) on ${network.toUpperCase()}.`,
      metadata: {
        network,
        checkedCount: results.length,
        driftCount: driftItems.length,
      },
    });
  }

  let epochDispatch: Record<string, unknown> | null = null;
  if (options.dispatchEpochPayouts) {
    const targetEpochId =
      options.epochId?.trim() ||
      `EPOCH-${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;

    if (options.poolPi !== undefined && options.poolPi !== null) {
      const payoutRes = await runCentralSoloHostEpochPayout({
        epochId: targetEpochId,
        poolPi: options.poolPi,
        dryRun: options.dryRun,
        isSandbox: network === "testnet",
        initiatedBy: "CRON_RECONCILE_LEDGER",
        notes: "Scheduled SoloHost epoch payout dispatch via reconcile-ledger cron",
      });
      epochDispatch = {
        dispatched: true,
        epochId: targetEpochId,
        dryRun: options.dryRun,
        result: payoutRes,
      };
    } else {
      epochDispatch = {
        dispatched: false,
        skippedReason: "POOL_PI_REQUIRED_FOR_EPOCH_DISPATCH",
      };
    }
  }

  return NextResponse.json({
    success: true,
    network,
    horizonBaseUrl,
    dryRun: options.dryRun,
    skipHorizon: options.skipHorizon,
    timestamp: now.toISOString(),
    summary: {
      checkedCount: results.length,
      reconciledCount,
      driftCount: driftItems.length,
    },
    readiness: {
      status: readiness.status,
      network: readiness.network,
      summary: readiness.summary,
    },
    ...(walletAlert ? { walletAlert } : {}),
    driftItems,
    ...(epochDispatch ? { epochDispatch } : {}),
  });
}

export async function GET(req: NextRequest) {
  const denied = authorizeCron(req);
  if (denied) return denied;

  try {
    const { searchParams } = new URL(req.url);
    const rawLimit = Number(searchParams.get("limit") || DEFAULT_SAMPLE_LIMIT);
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(MAX_SAMPLE_LIMIT, Math.trunc(rawLimit)))
      : DEFAULT_SAMPLE_LIMIT;
    const skipHorizon = searchParams.get("skipHorizon")?.toLowerCase() === "true";
    const dryRun = searchParams.get("dryRun")?.toLowerCase() === "true";

    return await runReconciliation(req, { limit, skipHorizon, dryRun });
  } catch (err: unknown) {
    console.error("[CRON_RECONCILE_LEDGER_GET_ERROR]", err);
    return NextResponse.json(
      {
        success: false,
        error: "CRON_RECONCILE_LEDGER_FAULT",
        message: err instanceof Error ? err.message : "Ledger reconciliation failed.",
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
    const { searchParams } = new URL(req.url);
    const rawLimit = Number(
      body?.limit ?? searchParams.get("limit") ?? DEFAULT_SAMPLE_LIMIT
    );
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(MAX_SAMPLE_LIMIT, Math.trunc(rawLimit)))
      : DEFAULT_SAMPLE_LIMIT;
    const skipHorizon =
      body?.skipHorizon === true ||
      searchParams.get("skipHorizon")?.toLowerCase() === "true";
    const dryRun =
      body?.dryRun === true ||
      searchParams.get("dryRun")?.toLowerCase() === "true";

    return await runReconciliation(req, {
      limit,
      skipHorizon,
      dryRun,
      dispatchEpochPayouts: body?.dispatchEpochPayouts === true,
      epochId: typeof body?.epochId === "string" ? body.epochId : undefined,
      poolPi:
        typeof body?.poolPi === "string" || typeof body?.poolPi === "number"
          ? body.poolPi
          : undefined,
    });
  } catch (err: unknown) {
    console.error("[CRON_RECONCILE_LEDGER_POST_ERROR]", err);
    return NextResponse.json(
      {
        success: false,
        error: "CRON_RECONCILE_LEDGER_FAULT",
        message: err instanceof Error ? err.message : "Ledger reconciliation failed.",
      },
      { status: 500 }
    );
  }
}
