// Location: app/api/auth/pi-verify/route.ts
import { NextResponse } from 'next/server';
import { validateToken } from '@/lib/auth/token-validation';
import {
  syncAndEnforcePioneerStanding,
  setMeshSessionCookie,
  clearDemoSessionCookie,
  isRequestHttps,
  isActiveStandingForPassport,
} from '@/lib/solohost-auth';
import { attachPassportCookie, isFounderUid } from '@/lib/auth/founderPassport';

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

    const auth = await validateToken({
      authorizationHeader: req.headers.get('authorization'),
      token: typeof body?.accessToken === 'string' ? body.accessToken : null,
      kind: 'PI_OAUTH_BEARER',
      checkNodeStanding: false,
    });

    if (!auth.ok || !auth.uid || !auth.username) {
      const code = auth.code ?? 'INVALID_TOKEN';

      if (code === 'MISSING_TOKEN' || code === 'MALFORMED_TOKEN') {
        return NextResponse.json(
          { success: false, code, error: 'MISSING_PI_ACCESS_TOKEN' },
          { status: 401 }
        );
      }

      if (code === 'UPSTREAM_UNAVAILABLE') {
        console.error('[PI_PLATFORM_FETCH_ERROR] Pi identity verification service unavailable.');
        return NextResponse.json(
          { success: false, code, error: 'PI_PLATFORM_UNREACHABLE' },
          { status: 503 }
        );
      }

      if (auth.httpStatus === 502 || (auth.ok && (!auth.uid || !auth.username))) {
        console.warn('[PI_API_VALIDATION_WARNING] Status: 502 - Incomplete Pi user payload.');
        return NextResponse.json(
          { success: false, code, error: 'INVALID_PI_USER_PAYLOAD' },
          { status: 502 }
        );
      }

      const status = auth.ok ? 401 : auth.httpStatus || 401;
      console.warn(`[PI_API_VALIDATION_WARNING] Status: ${status} - Code: ${code}`);
      return NextResponse.json(
        { success: false, code, error: 'PI_TOKEN_VERIFICATION_FAILED' },
        { status }
      );
    }

    const verifiedUid = auth.uid;
    const verifiedUsername = auth.username;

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
    clearDemoSessionCookie(response, req);

    if (isActiveStandingForPassport(standingRes.standing)) {
      attachPassportCookie(
        response,
        {
          uid: standingRes.standing.uid,
          username: standingRes.standing.username,
          tier: standingRes.standing.tier,
          chamber: standingRes.standing.assignedChamber,
          active: true,
          isFounder:
            Boolean(standingRes.standing.isFounder) ||
            isFounderUid(standingRes.standing.uid),
          issuedAt: Date.now(),
        },
        { crossSiteHttps: isRequestHttps(req) }
      );
    }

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
