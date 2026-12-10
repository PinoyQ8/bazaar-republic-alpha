// Location: lib/pos/reconnect-worker.ts
import prisma from "@/lib/prisma";
import {
  checkWanReachableCached,
  parseSoloHostMode,
} from "@/lib/solohost-origin";
import { runFullReconnectSweep } from "@/lib/pos/reconnect-sync";

interface ReconnectWorkerState {
  started: boolean;
  timer: ReturnType<typeof setInterval> | null;
  isRunning: boolean;
  lastWanReachable: boolean | null;
  lastRunAt: number | null;
}

const globalForWorker = globalThis as unknown as {
  __bzrReconnectWorkerState?: ReconnectWorkerState;
};

function getWorkerState(): ReconnectWorkerState {
  if (!globalForWorker.__bzrReconnectWorkerState) {
    globalForWorker.__bzrReconnectWorkerState = {
      started: false,
      timer: null,
      isRunning: false,
      lastWanReachable: null,
      lastRunAt: null,
    };
  }
  return globalForWorker.__bzrReconnectWorkerState;
}

function resolveWorkerIntervalMs(): number {
  const parsed = Number.parseInt(
    process.env.POS_SYNC_INTERVAL_MS || "60000",
    10
  );
  if (!Number.isFinite(parsed) || parsed < 15_000) {
    return 60_000;
  }
  return Math.min(parsed, 3_600_000);
}

async function hasPendingOnChainWork(): Promise<boolean> {
  try {
    const db = prisma as any;
    const now = new Date();
    const [pendingEscrows, pendingOrders, pendingBatches] = await Promise.all([
      db.escrowLock
        ?.count?.({
          where: {
            OR: [
              {
                status: "PENDING_ONCHAIN",
                OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
              },
              { status: "SWEEPING", sweepLeaseUntil: { lte: now } },
            ],
          },
        })
        .catch(() => 0),
      db.posOrder
        ?.count?.({
          where: {
            paymentStatus: "PAID",
            onChainStatus: "PENDING_ONCHAIN",
            settlementBatchId: null,
          },
        })
        .catch(() => 0),
      db.posSettlementBatch
        ?.count?.({
          where: {
            OR: [
              {
                status: "PENDING_ONCHAIN",
                OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
              },
              { status: "SWEEPING", sweepLeaseUntil: { lte: now } },
            ],
          },
        })
        .catch(() => 0),
    ]);

    return (
      Number(pendingEscrows || 0) +
        Number(pendingOrders || 0) +
        Number(pendingBatches || 0) >
      0
    );
  } catch {
    return false;
  }
}

async function runWorkerTick(): Promise<void> {
  const state = getWorkerState();
  if (state.isRunning) return;

  const mode = parseSoloHostMode(process.env.SOLOHOST_MODE);
  if (mode === "lan_only") {
    state.lastWanReachable = false;
    return;
  }

  state.isRunning = true;
  try {
    const probe = await checkWanReachableCached(mode);
    const wanRecovered =
      state.lastWanReachable === false && probe.reachable === true;
    state.lastWanReachable = probe.reachable;

    if (!probe.reachable) return;

    const hasWork = await hasPendingOnChainWork();
    if (!hasWork) return;

    state.lastRunAt = Date.now();
    await runFullReconnectSweep({
      scope: "all",
      limit: 10,
      source: wanRecovered ? "WAN_RECOVERY_TRANSITION" : "BACKGROUND_PERIODIC",
    });
  } catch (err) {
    console.warn("[POS_RECONNECT_WORKER_WARN]:", err);
  } finally {
    state.isRunning = false;
  }
}

/**
 * Starts the lightweight server-side WAN-transition & periodic reconnect sync loop once per process.
 * Guarded on `globalThis` so Next.js dev/HMR reloads never create duplicate intervals.
 */
export function ensureReconnectWorkerStarted(): void {
  if (typeof window !== "undefined") return;
  if (process.env.POS_SYNC_WORKER_ENABLED === "false") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;

  const state = getWorkerState();
  if (state.started && state.timer) return;

  state.started = true;
  const intervalMs = resolveWorkerIntervalMs();
  const timer = setInterval(() => {
    void runWorkerTick();
  }, intervalMs);

  // Do not block graceful process shutdown
  if (typeof (timer as any).unref === "function") {
    (timer as any).unref();
  }
  state.timer = timer;
}

export function getReconnectWorkerStatus() {
  const state = getWorkerState();
  return {
    started: state.started,
    isRunning: state.isRunning,
    lastWanReachable: state.lastWanReachable,
    lastRunAt: state.lastRunAt ? new Date(state.lastRunAt).toISOString() : null,
  };
}
