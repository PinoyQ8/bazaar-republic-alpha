// Location: app/api/auth/session/route.ts
import { NextRequest, NextResponse } from 'next/server';
import {
  readMeshSessionCookie,
  getAuthoritativePioneerByUid,
  clearMeshSessionCookie,
} from '@/lib/solohost-auth';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * Verifies the HttpOnly mesh_session cookie directly against MongoDB PioneerNode
 * standing and FOUNDER_PI_UID so SoloHost (web-1 + bzr-db) remains the single source of truth.
 */
export async function GET(req: NextRequest) {
  const sessionUid = readMeshSessionCookie(req);
  if (!sessionUid) {
    return NextResponse.json(
      {
        authenticated: false,
        userId: null,
        soloHostId: null,
        nodeId: null,
        pioneer: null,
      },
      { status: 200 }
    );
  }

  const standingRes = await getAuthoritativePioneerByUid(sessionUid);
  if (!standingRes.ok) {
    const res = NextResponse.json(
      {
        authenticated: false,
        error: standingRes.error,
        userId: null,
        soloHostId: null,
        nodeId: null,
        pioneer: null,
      },
      { status: 200 }
    );

    if (standingRes.status === 403 || standingRes.status === 404) {
      clearMeshSessionCookie(res, req);
    }

    return res;
  }

  return NextResponse.json(
    {
      authenticated: true,
      userId: standingRes.standing.userId,
      soloHostId: standingRes.standing.soloHostId,
      nodeId: standingRes.standing.nodeId,
      nodeLabel: standingRes.standing.nodeLabel,
      pioneer: standingRes.standing,
    },
    { status: 200 }
  );
}
