import { NextResponse } from 'next/server';
import { validateToken } from '@/lib/auth/token-validation';
import prisma from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const auth = await validateToken({
      authorizationHeader: req.headers.get('authorization'),
      kind: 'PI_OAUTH_BEARER',
      checkNodeStanding: true,
    });
    if (!auth.ok || !auth.uid) {
      return NextResponse.json(
        {
          success: false,
          code: auth.code ?? 'INVALID_TOKEN',
          error: auth.message,
        },
        { status: auth.ok ? 401 : auth.httpStatus }
      );
    }

    const founderUid = (process.env.FOUNDER_PI_UID || '').trim();
    if (!founderUid || auth.uid !== founderUid) {
      return NextResponse.json(
        { success: false, error: 'FOUNDER_CLEARANCE_REQUIRED' },
        { status: 403 }
      );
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