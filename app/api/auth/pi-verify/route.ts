import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

interface PiUserResponse {
  uid?: string;
  username?: string;
  roles?: string[];
}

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
    const body = await req.json().catch(() => null);
    const authHeader = req.headers.get('authorization');
    const bearerToken = authHeader?.replace(/^Bearer\s+/i, '').trim();
    const accessToken =
      typeof body?.accessToken === 'string' && body.accessToken.trim()
        ? body.accessToken.trim()
        : bearerToken || '';

    if (!accessToken) {
      return NextResponse.json(
        { success: false, error: 'MISSING_PI_ACCESS_TOKEN' },
        { status: 401 }
      );
    }

    let piUserData: PiUserResponse | null;
    try {
      const piPlatformRes = await fetch('https://api.minepi.com/v2/me', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      });

      if (!piPlatformRes.ok) {
        const errorText = await piPlatformRes.text().catch(() => '');
        console.warn(
          `[PI_API_VALIDATION_WARNING] Status: ${piPlatformRes.status} - Payload: ${errorText}`
        );
        return NextResponse.json(
          {
            success: false,
            error: 'PI_TOKEN_VERIFICATION_FAILED',
            details: errorText,
          },
          { status: 401 }
        );
      }

      piUserData = (await piPlatformRes.json().catch(() => null)) as PiUserResponse | null;
    } catch (fetchError: unknown) {
      const message = fetchError instanceof Error ? fetchError.message : String(fetchError);
      console.error('[PI_PLATFORM_FETCH_ERROR]', message);
      return NextResponse.json(
        { success: false, error: 'PI_PLATFORM_UNREACHABLE' },
        { status: 503 }
      );
    }

    const verifiedUid = typeof piUserData?.uid === 'string' ? piUserData.uid.trim() : '';
    const verifiedUsername =
      typeof piUserData?.username === 'string' ? piUserData.username.trim() : '';

    if (!verifiedUid || !verifiedUsername) {
      return NextResponse.json(
        { success: false, error: 'INVALID_PI_USER_PAYLOAD' },
        { status: 502 }
      );
    }

        const rawWalletAddress =
      typeof body?.walletAddress === 'string'
        ? body.walletAddress.trim()
        : typeof body?.wallet_address === 'string'
        ? body.wallet_address.trim()
        : '';
    const normalizedWallet = rawWalletAddress.length > 0 ? rawWalletAddress : undefined;

    let pioneerRecord;
    try {
      const existingByUid = await prisma.pioneerNode.findUnique({
        where: { uid: verifiedUid },
      });

      if (existingByUid?.isFrozen || existingByUid?.status === 'FROZEN') {
        return NextResponse.json(
          { success: false, error: 'NODE_SANCTIONED_FROZEN' },
          { status: 403 }
        );
      }

      const existingByUsername = await prisma.pioneerNode.findUnique({
        where: { username: verifiedUsername },
      });

      if (existingByUsername && existingByUsername.uid !== verifiedUid) {
        if (existingByUsername.isFrozen || existingByUsername.status === 'FROZEN') {
          return NextResponse.json(
            { success: false, error: 'NODE_SANCTIONED_FROZEN' },
            { status: 403 }
          );
        }
      }

      const existingByWallet = normalizedWallet
        ? await prisma.pioneerNode.findFirst({
            where: { walletAddress: normalizedWallet },
          })
        : null;

      if (
        existingByWallet &&
        existingByWallet.uid !== verifiedUid &&
        (!existingByUsername || existingByWallet.id !== existingByUsername.id) &&
        (existingByWallet.isFrozen || existingByWallet.status === 'FROZEN')
      ) {
        return NextResponse.json(
          { success: false, error: 'NODE_SANCTIONED_FROZEN' },
          { status: 403 }
        );
      }

      console.log(`[PI_TESTNET2_VERIFIED] UID: ${verifiedUid} | User: ${verifiedUsername}`);
      const now = new Date();

      const canClaimUsername =
        !existingByUsername || existingByUsername.uid === verifiedUid;

      const walletOwnerIsSelfOrReanchored =
        !existingByWallet ||
        existingByWallet.uid === verifiedUid ||
        (!existingByUid &&
          existingByUsername &&
          existingByUsername.uid !== verifiedUid &&
          existingByWallet.id === existingByUsername.id);

      const safeWalletField =
        normalizedWallet && walletOwnerIsSelfOrReanchored
          ? { walletAddress: normalizedWallet }
          : {};

      if (existingByUid) {
        pioneerRecord = await prisma.pioneerNode.update({
          where: { uid: verifiedUid },
          data: {
            ...(canClaimUsername ? { username: verifiedUsername } : {}),
            ...safeWalletField,
            status: 'ACTIVE',
            lastActivityTimestamp: now,
            lastHeartbeat: now,
          },
        });
      } else if (existingByUsername && existingByUsername.uid !== verifiedUid) {
        pioneerRecord = await prisma.pioneerNode.update({
          where: { id: existingByUsername.id },
          data: {
            uid: verifiedUid,
            username: verifiedUsername,
            ...safeWalletField,
            status: 'ACTIVE',
            lastActivityTimestamp: now,
            lastHeartbeat: now,
          },
        });
      } else {
        pioneerRecord = await prisma.pioneerNode.create({
          data: {
            uid: verifiedUid,
            username: verifiedUsername,
            ...safeWalletField,
            tier: 'CITIZEN',
            status: 'ACTIVE',
            uptimeShield: 92.0,
            lastActivityTimestamp: now,
            lastHeartbeat: now,
          },
        });
      }
    } catch (dbError: any) {
      const prismaCode = dbError?.code || null;
      const prismaMeta = dbError?.meta || null;
      const details = dbError?.message || String(dbError);
      console.error('[PRISMA_WRITE_FAULT]', { prismaCode, prismaMeta, details });
      return NextResponse.json(
        {
          success: false,
          error: 'DATABASE_WRITE_FAULT',
          code: prismaCode,
          meta: prismaMeta,
          details,
        },
        { status: 500 }
      );
    }

    if (pioneerRecord.isFrozen) {
      return NextResponse.json(
        { success: false, error: 'NODE_SANCTIONED_FROZEN' },
        { status: 403 }
      );
    }

    const response = NextResponse.json(
      {
        success: true,
        uid: verifiedUid,
        username: verifiedUsername,
        message: '[STATUS 200] Identity Forged',
        container: 'p27.1 testnet2',
        pioneer: pioneerRecord,
      },
      { status: 200 }
    );

    response.cookies.set('mesh_session', verifiedUid, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 7,
    });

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