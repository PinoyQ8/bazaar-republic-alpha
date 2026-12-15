// Location: app/api/auth/session/route.ts
import { NextRequest, NextResponse } from 'next/server';
import {
  readMeshSessionCookie,
  getAuthoritativePioneerByUid,
  clearMeshSessionCookie,
} from '@/lib/solohost-auth';
import { DEMO_COOKIE_NAME, verifyDemoSessionCookie } from '@/lib/mainnetDemo';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function buildDemoOrGuestResponse(req: NextRequest, error?: string) {
  const rawDemoCookie = req.cookies.get(DEMO_COOKIE_NAME)?.value;
  const demoSession = verifyDemoSessionCookie(rawDemoCookie);

  if (demoSession) {
    return NextResponse.json(
      {
        authenticated: false,
        isDemo: true,
        readOnly: true,
        role: demoSession.role,
        ...(error ? { error } : {}),
        userId: null,
        soloHostId: null,
        nodeId: null,
        pioneer: null,
      },
      { status: 200 }
    );
  }

  return NextResponse.json(
    {
      authenticated: false,
      isDemo: false,
      readOnly: false,
      ...(error ? { error } : {}),
      userId: null,
      soloHostId: null,
      nodeId: null,
      pioneer: null,
    },
    { status: 200 }
  );
}

/**
 * Verifies the HttpOnly mesh_session cookie directly against MongoDB PioneerNode
 * standing and FOUNDER_PI_UID so SoloHost (web-1 + bzr-db) remains the single source of truth,
 * falling back to a verified read-only Mainnet Judge Demo pass when active.
 */
export async function GET(req: NextRequest) {
  const sessionUid = readMeshSessionCookie(req);
  if (!sessionUid) {
    return buildDemoOrGuestResponse(req);
  }

  const standingRes = await getAuthoritativePioneerByUid(sessionUid);
  if (!standingRes.ok) {
    const res = buildDemoOrGuestResponse(req, standingRes.error);

    if (standingRes.status === 403 || standingRes.status === 404) {
      clearMeshSessionCookie(res, req);
    }

    return res;
  }

  return NextResponse.json(
    {
      authenticated: true,
      isDemo: false,
      readOnly: false,
      userId: standingRes.standing.userId,
      soloHostId: standingRes.standing.soloHostId,
      nodeId: standingRes.standing.nodeId,
      nodeLabel: standingRes.standing.nodeLabel,
      pioneer: standingRes.standing,
    },
    { status: 200 }
  );
}