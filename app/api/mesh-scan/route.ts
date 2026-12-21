import { NextResponse } from 'next/server';
import { rpc as StellarRpc } from '@stellar/stellar-sdk';
import {
  resolveSorobanRpcUrl,
  resolveVaultContractId,
} from '@/lib/soroban-config';
import {
  compareLedgerProgress,
  isProtocol30HostCapable,
  normalizeLedgerTimestampMs,
  type LedgerProgressPoint,
} from '@/lib/protocol30';

export const dynamic = 'force-dynamic';

const RPC_URL = resolveSorobanRpcUrl();
const CONTRACT_ID = resolveVaultContractId() || (process.env.CONTRACT_ID || '').trim();

const RPC_TIMEOUT_MS = 4000;
const FALLBACK_LEDGER = 4255231;

// C88-3: In-process CAP-0088 ledger progression anchor (sequence + millisecond closeTime)
let lastObservedLedger: LedgerProgressPoint | null = null;

function createRpcServer(url: string): StellarRpc.Server {
  return new StellarRpc.Server(url, {
    allowHttp: url.startsWith('http://'),
  });
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label}_TIMEOUT`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function GET() {
  const server = createRpcServer(RPC_URL);

  try {
    const latestLedgerRes = await withTimeout(
      server.getLatestLedger(),
      RPC_TIMEOUT_MS,
      'MESH_SCAN_LATEST_LEDGER'
    );

    const currentLedger = latestLedgerRes?.sequence || FALLBACK_LEDGER;
    const protocolVersion = String(latestLedgerRes?.protocolVersion ?? 'unknown');
    const rawCloseTime =
      (latestLedgerRes as any)?.closeTimeMs ??
      (latestLedgerRes as any)?.ledgerCloseTimeMs ??
      (latestLedgerRes as any)?.closeTime ??
      (latestLedgerRes as any)?.ledgerCloseTime ??
      null;
    const closeTimeMs = normalizeLedgerTimestampMs(rawCloseTime);

    const currentPoint: LedgerProgressPoint = {
      sequence: currentLedger,
      closeTime: closeTimeMs,
    };
    const progress = lastObservedLedger
      ? compareLedgerProgress(lastObservedLedger, currentPoint)
      : null;

    if (progress?.isRegression) {
      console.warn(`[MESH-SCAN][CAP-88] Ledger regression detected: ${progress.reason}`);
    } else if (latestLedgerRes?.sequence) {
      lastObservedLedger = currentPoint;
    }

    const startLedger = Math.max(1, currentLedger - 10);

    let eventsCount = 0;
    try {
      const eventFilter: StellarRpc.Server.GetEventsRequest = {
        startLedger,
        filters: CONTRACT_ID
          ? [
              {
                type: 'contract',
                contractIds: [CONTRACT_ID],
              },
            ]
          : [],
      };
      const eventsResponse = await withTimeout(
        server.getEvents(eventFilter),
        RPC_TIMEOUT_MS,
        'MESH_SCAN_EVENTS'
      );
      eventsCount = eventsResponse?.events?.length || 0;
    } catch {
      console.warn('[MESH-SCAN] Event query lagged; returning ledger pulse only.');
    }

    return NextResponse.json(
      {
        success: true,
        fallbackEngaged: false,
        telemetry: {
          node_status: 'SYNCED',
          latest_ledger: currentLedger,
          protocol_version: protocolVersion,
          uptime_shield: 92,
          events_count: eventsCount,
          monitored_contract: CONTRACT_ID || 'ALL',
          close_time_ms: closeTimeMs !== null ? closeTimeMs.toString() : null,
          same_second_subsecond_advance: progress?.sameSecondSubsecondAdvance ?? false,
        },
        network: {
          rpcUrl: RPC_URL,
          latestLedger: currentLedger,
          protocolVersion,
          cap87HostCapable: isProtocol30HostCapable(latestLedgerRes?.protocolVersion),
          scannedFromLedger: startLedger,
          cap88Progress: progress
            ? {
                status: progress.status,
                valid: progress.valid,
                isRegression: progress.isRegression,
                sameSecondSubsecondAdvance: progress.sameSecondSubsecondAdvance,
                deltaMs: progress.deltaMs !== null ? progress.deltaMs.toString() : null,
                prevCloseTimeMs:
                  progress.prevCloseTimeMs !== null
                    ? progress.prevCloseTimeMs.toString()
                    : null,
                nextCloseTimeMs:
                  progress.nextCloseTimeMs !== null
                    ? progress.nextCloseTimeMs.toString()
                    : null,
                reason: progress.reason,
              }
            : null,
        },
      },
      { status: 200, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (error: any) {
    console.error('[MESH-SCAN ROUTE FAULT]', error?.message || error);

    return NextResponse.json(
      {
        success: false,
        fallbackEngaged: true,
        telemetry: {
          node_status: 'DEGRADED_FALLBACK',
          latest_ledger: FALLBACK_LEDGER,
          protocol_version: 'unknown',
          uptime_shield: 92,
          events_count: 0,
          monitored_contract: CONTRACT_ID || 'ALL',
        },
        network: {
          rpcUrl: RPC_URL,
          latestLedger: FALLBACK_LEDGER,
          protocolVersion: 'unknown',
          scannedFromLedger: Math.max(1, FALLBACK_LEDGER - 10),
        },
        error: 'RPC_UNAVAILABLE',
      },
      { status: 200, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }
}
