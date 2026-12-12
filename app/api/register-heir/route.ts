import { NextRequest, NextResponse } from 'next/server';
import { StrKey } from '@stellar/stellar-sdk';
import { validateToken } from '@/lib/auth/token-validation';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

interface HeirInput {
  label?: string;
  address?: string;
  percent?: number | string;
}

function parseAuditPayload(raw: unknown): { heirs?: unknown[]; sealedAt?: string } | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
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
    const body = await request.json().catch(() => null);
    const authHeader = request.headers.get('authorization');
    const bodyToken =
      typeof body?.accessToken === 'string' ? body.accessToken : null;
    const hasToken =
      Boolean(authHeader && authHeader.trim().length > 0) ||
      Boolean(bodyToken && bodyToken.trim().length > 0);

    const allowNonProdLocal =
      process.env.NODE_ENV !== 'production' &&
      !hasToken &&
      request.headers.get('x-pioneer-local') === '1';

    if (!hasToken && !allowNonProdLocal) {
      return NextResponse.json(
        {
          success: false,
          code: 'MISSING_TOKEN',
          message: 'FAULT: Unsigned Request. Access Denied.',
        },
        { status: 401 }
      );
    }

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
    if (hasToken) {
      const auth = await validateToken({
        authorizationHeader: authHeader,
        token: bodyToken,
        kind: 'PI_OAUTH_BEARER',
        checkNodeStanding: true,
      });

      if (!auth.ok || !auth.uid) {
        return NextResponse.json(
          {
            success: false,
            code: auth.code ?? 'INVALID_TOKEN',
            message: auth.message,
          },
          { status: auth.ok ? 401 : auth.httpStatus }
        );
      }

      verifiedPiUid = auth.uid;

      if (auth.uid !== citizenUid) {
        console.warn('[REGISTER_HEIR] UID mismatch:', {
          verifiedPiUid: auth.uid,
          requestedCitizenUid: citizenUid,
        });
        return NextResponse.json(
          {
            success: false,
            code: 'TOKEN_UID_MISMATCH',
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