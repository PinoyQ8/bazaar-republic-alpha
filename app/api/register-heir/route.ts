import { NextRequest, NextResponse } from 'next/server';
import { StrKey } from '@stellar/stellar-sdk';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

interface HeirInput {
  label?: string;
  address?: string;
  percent?: number | string;
}

interface PiMeResponse {
  uid?: string;
  username?: string;
}

type PiTokenVerifyResult =
  | { ok: true; uid: string; username: string }
  | { ok: false; status: number; error: string };

function parseAuditPayload(raw: unknown): { heirs?: unknown[]; sealedAt?: string } | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function verifyPiTokenIdentity(accessToken: string): Promise<PiTokenVerifyResult> {
  let piRes: Response;
  try {
    piRes = await fetch('https://api.minepi.com/v2/me', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[REGISTER_HEIR] Pi /v2/me fetch error:', message);
    return {
      ok: false,
      status: 503,
      error: 'FAULT: Pi Platform identity service unreachable.',
    };
  }

  if (!piRes.ok) {
    const details = await piRes.text().catch(() => '');
    console.warn('[REGISTER_HEIR] Pi /v2/me rejected token:', piRes.status, details);
    return {
      ok: false,
      status: 401,
      error: 'FAULT: Invalid or expired Pi access token.',
    };
  }

  const data = (await piRes.json().catch(() => null)) as PiMeResponse | null;
  const uid = typeof data?.uid === 'string' ? data.uid.trim() : '';
  const username = typeof data?.username === 'string' ? data.username.trim() : '';

  if (!uid) {
    return {
      ok: false,
      status: 502,
      error: 'FAULT: Malformed user identity returned by Pi Platform.',
    };
  }

  return { ok: true, uid, username };
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const citizenUid = (
      searchParams.get('citizen_uid') ||
      searchParams.get('uid') ||
      ''
    ).trim();

    if (!citizenUid) {
      return NextResponse.json(
        { success: false, message: 'citizen_uid query param is required.' },
        { status: 400 }
      );
    }

    const db = prisma as any;
    const citizen = await db.pioneerNode?.findUnique({ where: { uid: citizenUid } });
    if (!citizen) {
      return NextResponse.json(
        { success: false, message: 'Citizen UID not found in MESH.' },
        { status: 404 }
      );
    }

    const nodeIds = Array.from(new Set([citizen.id, citizenUid].filter(Boolean)));
    const latestLog = await db.auditLog?.findFirst({
      where: {
        nodeId: { in: nodeIds },
        action: 'REGISTRY_SEALED',
      },
      orderBy: { timestamp: 'desc' },
    });

    const parsed = parseAuditPayload(latestLog?.payload);
    return NextResponse.json(
      {
        success: true,
        citizenUid,
        heirs: Array.isArray(parsed?.heirs) ? parsed.heirs : [],
        sealedAt:
          parsed?.sealedAt ??
          (latestLog?.timestamp ? new Date(latestLog.timestamp).toISOString() : null),
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('REGISTRY FETCH FRACTURE:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to load sealed heir registry.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const authHeader = (request.headers.get('Authorization') || '').trim();
    const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';

    const allowNonProdOffline =
      process.env.NODE_ENV !== 'production' &&
      (request.headers.get('x-solohost-offline') === '1' ||
        request.headers.get('x-pioneer-local') === '1');

    if (!bearerToken && !allowNonProdOffline) {
      return NextResponse.json(
        { success: false, message: 'FAULT: Unsigned Request. Access Denied.' },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => null);
    const citizenUid =
      typeof body?.citizen_uid === 'string' ? body.citizen_uid.trim() : '';
    const heirs: HeirInput[] = Array.isArray(body?.heirs) ? body.heirs : [];

    if (!citizenUid || heirs.length === 0) {
      return NextResponse.json(
        {
          success: false,
          message: 'FAULT: citizen_uid and a non-empty heirs array are required.',
        },
        { status: 400 }
      );
    }

    let verifiedPiUid: string | null = null;
    if (bearerToken) {
      const verified = await verifyPiTokenIdentity(bearerToken);
      if (!verified.ok) {
        return NextResponse.json(
          { success: false, message: verified.error },
          { status: verified.status }
        );
      }
      verifiedPiUid = verified.uid;

      if (verifiedPiUid !== citizenUid) {
        console.warn('[REGISTER_HEIR] UID mismatch:', {
          verifiedPiUid,
          requestedCitizenUid: citizenUid,
        });
        return NextResponse.json(
          {
            success: false,
            message: 'FAULT: Token subject does not match citizen_uid.',
          },
          { status: 403 }
        );
      }
    }

    const normalizedHeirs = heirs.map((h) => ({
      label: typeof h?.label === 'string' ? h.label.trim() : '',
      address: typeof h?.address === 'string' ? h.address.trim() : '',
      allocationPercent: Number(h?.percent),
    }));

    const hasInvalidHeir = normalizedHeirs.some(
      (h) =>
        !h.label ||
        !StrKey.isValidEd25519PublicKey(h.address) ||
        !Number.isFinite(h.allocationPercent) ||
        h.allocationPercent <= 0
    );

    if (hasInvalidHeir) {
      return NextResponse.json(
        {
          success: false,
          message:
            'FAULT: Each heir requires a label, a valid G... wallet address, and a positive percent.',
        },
        { status: 400 }
      );
    }

    const totalPercent = normalizedHeirs.reduce(
      (sum, h) => sum + h.allocationPercent,
      0
    );
    if (Math.abs(totalPercent - 100) > 0.001) {
      return NextResponse.json(
        {
          success: false,
          message: `FAULT: Total heir allocation must equal 100% (got ${totalPercent}%).`,
        },
        { status: 400 }
      );
    }

    const db = prisma as any;
    const citizen = await db.pioneerNode?.findUnique({
      where: { uid: citizenUid },
    });

    if (!citizen) {
      return NextResponse.json(
        { success: false, message: 'FAULT: Citizen UID not found in MESH.' },
        { status: 404 }
      );
    }

    const sealedAt = new Date().toISOString();
    if (db.auditLog?.create) {
      await db.auditLog.create({
        data: {
          action: 'REGISTRY_SEALED',
          payload: JSON.stringify({
            citizenUid,
            verifiedByPiUid: verifiedPiUid,
            heirs: normalizedHeirs,
            sealedAt,
          }),
          nodeId: citizen.id ?? citizenUid,
          timestamp: new Date(),
        },
      });
    }

    return NextResponse.json(
      {
        success: true,
        message: 'REGISTRY SEALED: Assets secured and synchronized with MESH Ledger.',
        citizenUid,
        heirCount: normalizedHeirs.length,
        heirs: normalizedHeirs,
        sealedAt,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('REGISTRY PERSISTENCE FRACTURE:', error);
    return NextResponse.json(
      { success: false, message: 'INTERNAL VAULT ERROR: Persistence Failed.' },
      { status: 500 }
    );
  }
}