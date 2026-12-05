import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

export const dynamic = 'force-dynamic';

interface PiMeResponse {
  uid?: string;
}

async function verifyFounderRequest(req: Request): Promise<
  | { ok: true; uid: string }
  | { ok: false; status: number; error: string }
> {
  const authHeader = req.headers.get('authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();

  if (!token) {
    return { ok: false, status: 401, error: 'MISSING_PI_ACCESS_TOKEN' };
  }

  let piUid = '';
  try {
    const piRes = await fetch('https://api.minepi.com/v2/me', {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });

    if (!piRes.ok) {
      return { ok: false, status: 401, error: 'INVALID_PI_ACCESS_TOKEN' };
    }

    const piData = (await piRes.json().catch(() => null)) as PiMeResponse | null;
    piUid = typeof piData?.uid === 'string' ? piData.uid.trim() : '';
  } catch {
    return { ok: false, status: 503, error: 'PI_VERIFY_UNAVAILABLE' };
  }

  const founderUid = (process.env.FOUNDER_PI_UID || '').trim();
  if (!piUid || !founderUid || piUid !== founderUid) {
    return { ok: false, status: 403, error: 'FOUNDER_CLEARANCE_REQUIRED' };
  }

  const callerNode = await prisma.pioneerNode.findUnique({
    where: { uid: piUid },
    select: { status: true },
  });

  if (callerNode && String(callerNode.status || '').toUpperCase() === 'FROZEN') {
    return { ok: false, status: 403, error: 'FOUNDER_NODE_FROZEN' };
  }

  return { ok: true, uid: piUid };
}

export async function GET(req: Request) {
  try {
    const auth = await verifyFounderRequest(req);
    if (!auth.ok) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const [syncState, quarantinedNodes, recentSweeps, activeShields, recentEvents] = await Promise.all([
      prisma.relayerSyncState.findUnique({
        where: { network: 'pi-testnet' },
      }),
      prisma.pioneerNode.findMany({
        where: { isUnderRemoteRescue: true },
        select: {
          uid: true,
          username: true,
          walletAddress: true,
          status: true,
          quarantineStatus: true,
          quarantineReason: true,
          vaultAddress: true,
          isElderEligible: true,
          isContributorUnlocked: true,
        },
      }),
      prisma.meshLedger.findMany({
        where: { txType: 'SHIELD_SWEEP' },
        orderBy: { createdAt: 'desc' },
        take: 8,
        select: {
          id: true,
          piAmount: true,
          txHash: true,
          status: true,
          createdAt: true,
        },
      }),
      prisma.shieldAccount.findMany({
        where: { status: 'NEUTRALIZED_REVOKED' },
        select: {
          targetAddress: true,
          recoveryVault: true,
          currentBalance: true,
          reservedBuffer: true,
          updatedAt: true,
        },
      }),
      prisma.shieldEvent.findMany({
        orderBy: { createdAt: 'desc' },
        take: 12,
        select: {
          id: true,
          shieldAccountId: true,
          eventType: true,
          txHash: true,
          details: true,
          createdAt: true,
        },
      }),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        syncState: syncState || {
          totalPiEvacuated: 0,
          lastLedger: 0,
          activeShields: 0,
        },
        quarantinedNodes,
        recentSweeps,
        activeShields,
        recentEvents,
      },
    });
  } catch (error: any) {
    console.error('[API /api/mesh/guardian] Failed to fetch telemetry:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to retrieve telemetry' },
      { status: 500 }
    );
  }
}