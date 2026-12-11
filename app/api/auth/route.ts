// Location: app/api/auth/route.ts
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  getAuthoritativePioneerByUid,
  readMeshSessionCookie,
} from '@/lib/solohost-auth';
import {
  isUnassignedOrPlaceholder,
  looksLikeHostNodeIdentifier,
  separateSoloHostIdentities,
} from '@/lib/solohost-identity';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const rawUid = typeof body?.uid === 'string' ? body.uid.trim() : '';

    // Always prefer verified HttpOnly mesh_session over client-supplied identity
    const sessionUid = readMeshSessionCookie(req);
    const sessionStanding = sessionUid
      ? await getAuthoritativePioneerByUid(sessionUid)
      : null;

    if (sessionStanding && !sessionStanding.ok && sessionStanding.status === 403) {
      return NextResponse.json(
        { success: false, error: sessionStanding.error },
        { status: 403 }
      );
    }

    const authenticatedStanding =
      sessionStanding && sessionStanding.ok ? sessionStanding.standing : null;
    const identityAuthenticated = Boolean(authenticatedStanding);

    const targetUid = authenticatedStanding?.uid || rawUid;
    if (!targetUid) {
      return NextResponse.json({ error: 'MISSING_UID' }, { status: 400 });
    }

    if (
      !identityAuthenticated &&
      (isUnassignedOrPlaceholder(targetUid) || looksLikeHostNodeIdentifier(targetUid))
    ) {
      return NextResponse.json(
        {
          success: false,
          error: 'INVALID_USER_UID',
          message: 'Host/node identifiers or unassigned values cannot be used as user UIDs.',
        },
        { status: 400 }
      );
    }

    const separated = separateSoloHostIdentities({
      piUid: authenticatedStanding?.uid || null,
      soloHostId: typeof body?.soloHostId === 'string' ? body.soloHostId : null,
      nodeId: typeof body?.nodeId === 'string' ? body.nodeId : null,
      nodeLabel: typeof body?.nodeLabel === 'string' ? body.nodeLabel : null,
      fallbackEnvHost: true,
    });

    // Do not auto-trust unauthenticated walletAddress overrides or fabricate fake wallets
    const node = await (prisma as any).pioneerNode.upsert({
      where: { uid: targetUid },
      update: { lastHeartbeat: new Date() },
      create: {
        uid: targetUid,
        tier: 'CITIZEN',
        status: 'ACTIVE',
        trustScore: 100.0,
      },
    });

    return NextResponse.json({
      success: true,
      uid: node.uid,
      userId: authenticatedStanding?.userId ?? null,
      soloHostId: separated.soloHostId,
      nodeId: separated.nodeId,
      nodeLabel: separated.nodeLabel,
      identityAuthenticated,
      paymentEligible: false,
      node,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
