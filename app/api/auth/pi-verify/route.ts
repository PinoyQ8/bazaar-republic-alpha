// Location: app/api/auth/pi-verify/route.ts
import { NextResponse } from 'next/server';
import {
  extractBearerAccessToken,
  verifyPiBearerIdentity,
  syncAndEnforcePioneerStanding,
  setMeshSessionCookie,
} from '@/lib/solohost-auth';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const dbUrl = (process.env.MONGODB_URI || process.env.DATABASE_URL || '').trim();
  const prefix = dbUrl.slice(0, 15);

  if (!dbUrl.startsWith('mongodb://') && !dbUrl.startsWith('mongodb+srv://')) {
    console.error(`[DB_DIAGNOSTIC_FAULT] Invalid protocol prefix: "${prefix}"`);
    return NextResponse.json(
      {
        success: false,
        error: `INVALID_PROTOCOL_PREFIX: Expected mongo protocol, received "${prefix}"`,
      },
      { status: 500 }
    );
  }

  try {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const accessToken = extractBearerAccessToken(req, body);

    if (!accessToken) {
      return NextResponse.json(
        { success: false, error: 'MISSING_PI_ACCESS_TOKEN' },
        { status: 401 }
      );
    }

    const piVerification = await verifyPiBearerIdentity(accessToken);
    if (!piVerification.ok) {
      if (piVerification.status === 401) {
        console.warn(
          `[PI_API_VALIDATION_WARNING] Status: ${piVerification.status} - Payload: ${piVerification.details || ''}`
        );
      } else {
        console.error('[PI_PLATFORM_FETCH_ERROR]', piVerification.details || piVerification.error);
      }
      return NextResponse.json(
        {
          success: false,
          error:
            piVerification.error === 'PI_USER_UID_MISSING'
              ? 'INVALID_PI_USER_PAYLOAD'
              : piVerification.error,
          ...(piVerification.details ? { details: piVerification.details } : {}),
        },
        { status: piVerification.status }
      );
    }

    const { uid: verifiedUid, username: verifiedUsername } = piVerification.identity;

    const rawWalletAddress =
      typeof body?.walletAddress === 'string'
        ? body.walletAddress.trim()
        : typeof body?.wallet_address === 'string'
        ? body.wallet_address.trim()
        : '';

    const standingRes = await syncAndEnforcePioneerStanding({
      verifiedUid,
      verifiedUsername,
      walletAddress: rawWalletAddress || undefined,
    });

    if (!standingRes.ok) {
      if (standingRes.status === 500) {
        console.error('[PRISMA_WRITE_FAULT]', {
          prismaCode: standingRes.code,
          prismaMeta: standingRes.meta,
          details: standingRes.details,
        });
      }
      return NextResponse.json(
        {
          success: false,
          error: standingRes.error,
          ...(standingRes.code ? { code: standingRes.code } : {}),
          ...(standingRes.meta ? { meta: standingRes.meta } : {}),
          ...(standingRes.details ? { details: standingRes.details } : {}),
        },
        { status: standingRes.status }
      );
    }

    console.log(`[PI_TESTNET2_VERIFIED] UID: ${verifiedUid} | User: ${verifiedUsername}`);

    const response = NextResponse.json(
      {
        success: true,
        uid: standingRes.standing.uid,
        userId: standingRes.standing.userId,
        soloHostId: standingRes.standing.soloHostId,
        nodeId: standingRes.standing.nodeId,
        nodeLabel: standingRes.standing.nodeLabel,
        username: standingRes.standing.username,
        isFounder: standingRes.standing.isFounder,
        message: '[STATUS 200] Identity Forged',
        container: 'p27.1 testnet2',
        pioneer: {
          ...standingRes.pioneer,
          userId: standingRes.standing.userId,
          soloHostId: standingRes.standing.soloHostId,
          nodeId: standingRes.standing.nodeId,
          nodeLabel: standingRes.standing.nodeLabel,
          tier: standingRes.standing.tier,
          assignedChamber: standingRes.standing.assignedChamber,
          status: standingRes.standing.status,
          isFounder: standingRes.standing.isFounder,
        },
        standing: standingRes.standing,
      },
      { status: 200 }
    );

    setMeshSessionCookie(response, req, standingRes.standing.uid);

    return response;
  } catch (error: unknown) {
    console.error('[API_AUTH_VERIFY_ERROR]', error);
    return NextResponse.json(
      {
        success: false,
        error: 'DATABASE_WRITE_FAULT',
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}
