// PROJECT BAZAAR DAO - PROTOCOL 30 / CAP-0088 COMPATIBLE
// API ROUTE: NODE HEARTBEAT & TELEMETRY PULSE

import { NextResponse } from 'next/server';
import { resolveSorobanRpcUrl } from '@/lib/soroban-config';
import { isProtocol30HostCapable } from '@/lib/protocol30';

export const dynamic = 'force-dynamic';

const HEARTBEAT_RPC_TIMEOUT_MS = 3000;

interface HeartbeatPayload {
  pioneerId: string;
  clientTimestamp: number;
  nodeVersion?: string;
}

export async function POST(request: Request) {
  const startTime = Date.now();

  try {
    const body = (await request.json().catch(() => null)) as HeartbeatPayload | null;
    const pioneerId = typeof body?.pioneerId === 'string' ? body.pioneerId.trim() : '';
    const clientTimestamp =
      typeof body?.clientTimestamp === 'number' && Number.isFinite(body.clientTimestamp)
        ? body.clientTimestamp
        : Date.now();
    const nodeVersion =
      typeof body?.nodeVersion === 'string' && body.nodeVersion.trim()
        ? body.nodeVersion.trim()
        : 'unknown';

    if (!pioneerId) {
      return NextResponse.json(
        { error: 'MESH REJECT: Pioneer ID missing from heartbeat payload.' },
        { status: 400 }
      );
    }

    // C88-2: Query real Soroban RPC `getLatestLedger` without fabricating synthetic ledger heights.
    let rpcSynced = false;
    let latestLedger: number | null = null;
    let rpcProtocolVersion: number | null = null;
    let ledgerState: 'LIVE' | 'UNAVAILABLE' = 'UNAVAILABLE';

    const rpcUrl = resolveSorobanRpcUrl();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), HEARTBEAT_RPC_TIMEOUT_MS);

    try {
      const rpcCheck = await fetch(rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'getLatestLedger',
        }),
        signal: controller.signal,
      });

      if (rpcCheck.ok) {
        const payload = (await rpcCheck.json().catch(() => null)) as {
          result?: { sequence?: unknown; protocolVersion?: unknown };
        } | null;
        const seq = Number(payload?.result?.sequence);
        const proto = Number(payload?.result?.protocolVersion);

        if (Number.isInteger(seq) && seq > 0) {
          rpcSynced = true;
          latestLedger = seq;
          ledgerState = 'LIVE';
          rpcProtocolVersion = Number.isInteger(proto) && proto > 0 ? proto : null;
        }
      }
    } catch {
      // Explicit UNAVAILABLE state — never fabricate latestLedger from Date.now() / 5000.
      rpcSynced = false;
      latestLedger = null;
      ledgerState = 'UNAVAILABLE';
    } finally {
      clearTimeout(timeout);
    }

    const serverTimestamp = Date.now();
    const latencyMs = serverTimestamp - startTime;

    return NextResponse.json({
      success: true,
      pioneerId,
      status: rpcSynced ? 'SYNCED' : 'DEGRADED',
      ledgerState,
      latencyMs,
      latestLedger,
      rpcProtocolVersion,
      cap87HostCapable: isProtocol30HostCapable(rpcProtocolVersion),
      protocolVersion: rpcProtocolVersion !== null ? String(rpcProtocolVersion) : nodeVersion,
      clientDeltaMs: serverTimestamp - clientTimestamp,
      timestamp: serverTimestamp,
    });
  } catch {
    return NextResponse.json(
      {
        error: 'PULSE FAULT: Heartbeat processing error.',
      },
      { status: 500 }
    );
  }
}
