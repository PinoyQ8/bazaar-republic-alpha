import { NextResponse } from 'next/server';
import { validateToken } from '@/lib/auth/token-validation';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);

    const auth = await validateToken({
      authorizationHeader: request.headers.get('authorization'),
      token: typeof body?.accessToken === 'string' ? body.accessToken : null,
      kind: 'PI_OAUTH_BEARER',
      checkNodeStanding: false,
    });

    if (!auth.ok || !auth.uid) {
      const code = auth.code ?? 'INVALID_TOKEN';
      const status = auth.ok ? 401 : auth.httpStatus;
      return NextResponse.json(
        {
          success: false,
          code,
          error:
            code === 'MISSING_TOKEN' || code === 'MALFORMED_TOKEN'
              ? 'HANDSHAKE_FAILED: Missing Pioneer Access Token'
              : code === 'UPSTREAM_UNAVAILABLE'
              ? 'UPSTREAM_TIMEOUT: Failed to reach Pi Platform API'
              : status === 502
              ? 'HANDSHAKE_FAILED: Missing verified UID from Pi Platform'
              : 'HANDSHAKE_FAILED: Invalid Pioneer Token',
        },
        { status }
      );
    }

    const verifiedUid = auth.uid;
    console.log(`[MESH-SCAN]: Verified Reclaim Request for: ${verifiedUid}`);

    return NextResponse.json(
      {
        success: true,
        uid: verifiedUid,
        message: 'IDENTITY_VERIFIED: Reclaim sequence initiated.',
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('[MESH-SCAN] API Fracture:', error);
    return NextResponse.json(
      { error: 'SYSTEM_FRACTURE: Internal Logic Error' },
      { status: 500 }
    );
  }
}