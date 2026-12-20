import { NextResponse } from 'next/server';
import { rpc as StellarRpc } from '@stellar/stellar-sdk';

export const dynamic = 'force-dynamic';

const RPC_URL = (
  process.env.SOROBAN_RPC_URL ||
  process.env.PI_RPC_URL ||
  process.env.NEXT_PUBLIC_PI_RPC_URL ||
  process.env.NEXT_PUBLIC_SOROBAN_RPC_URL ||
  'https://rpc.testnet.minepi.com'
).trim();

const CONTRACT_ID = (
  process.env.BAZAAR_VAULT_CONTRACT_ID ||
  process.env.NEXT_PUBLIC_BAZAAR_VAULT_CONTRACT_ID ||
  process.env.NEXT_PUBLIC_ESCROW_CONTRACT_ID ||
  process.env.CONTRACT_ID ||
  ''
).trim();

const RPC_TIMEOUT_MS = 4000;
const FALLBACK_LEDGER = 4255231;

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
        },
        network: {
          rpcUrl: RPC_URL,
          latestLedger: currentLedger,
          protocolVersion,
          scannedFromLedger: startLedger,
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
