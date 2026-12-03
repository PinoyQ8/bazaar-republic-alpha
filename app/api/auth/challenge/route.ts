// app/api/auth/challenge/route.ts
import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

const CHALLENGE_TTL_MS = 120_000; // 2 minutes
const ALLOWED_ESCROW_ACTIONS = new Set(['LOCK', 'RELEASE', 'REFUND', 'DISPUTE']);
const SESSION_COOKIE_MAX_AGE_SEC = 60 * 60 * 24 * 7; // 7 days

function generateShortCode(): string {
  return crypto.randomBytes(3).toString('hex').toUpperCase(); // 6-char fallback code
}

function getEffectiveProtocol(req: NextRequest): 'http' | 'https' {
  const forwardedProto = req.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim()
    .toLowerCase();

  if (forwardedProto === 'https' || forwardedProto === 'http') {
    return forwardedProto;
  }

  return req.nextUrl.protocol === 'https:' ? 'https' : 'http';
}

function resolveChallengeOrigin(req: NextRequest): string {
  const configuredBase =
    process.env.SOLOHOST_PUBLIC_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    '';

  if (configuredBase) {
    try {
      const parsedConfigured = new URL(configuredBase);
      if (parsedConfigured.hostname !== '0.0.0.0') {
        return parsedConfigured.origin;
      }
    } catch {
      // Ignore malformed configured URL and fall back to request headers
    }
  }

  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const hostHeader = forwardedHost || req.headers.get('host')?.trim() || '';
  const protocol = getEffectiveProtocol(req);

  let candidateOrigin = req.nextUrl.origin;
  if (hostHeader) {
    candidateOrigin = `${protocol}://${hostHeader}`;
  }

  try {
    const url = new URL(candidateOrigin);
    if (url.hostname === '0.0.0.0') {
      url.hostname = process.env.SOLOHOST_FALLBACK_HOST?.trim() || '127.0.0.1';
    }
    return url.origin;
  } catch {
    return 'http://127.0.0.1:3000';
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const rawPurpose = typeof body?.purpose === 'string' ? body.purpose.trim().toUpperCase() : 'LOGIN';
    const purpose = rawPurpose === 'ESCROW_ACTION' ? 'ESCROW_ACTION' : 'LOGIN';
    const nodeId = typeof body?.nodeId === 'string' && body.nodeId.trim() ? body.nodeId.trim() : null;

    let escrowId: string | null = null;
    let escrowAction: string | null = null;
    let amountStroops: string | null = null;
    let nonce: string | null = null;
    let counterpartyAddress: string | null = null;

    if (purpose === 'ESCROW_ACTION') {
      const parsedEscrowId = typeof body?.escrowId === 'string' ? body.escrowId.trim() : '';
      const parsedAction = typeof body?.action === 'string' ? body.action.trim().toUpperCase() : '';
      const parsedAmountStroops =
        body?.amountStroops !== undefined && body?.amountStroops !== null
          ? String(body.amountStroops).trim()
          : '';
      const parsedNonce =
        typeof body?.nonce === 'string' && body.nonce.trim()
          ? body.nonce.trim()
          : crypto.randomUUID();
      const parsedCounterpartyAddress =
        typeof body?.counterpartyAddress === 'string' && body.counterpartyAddress.trim()
          ? body.counterpartyAddress.trim()
          : null;

      if (
        !parsedEscrowId ||
        !ALLOWED_ESCROW_ACTIONS.has(parsedAction) ||
        !/^\d+$/.test(parsedAmountStroops)
      ) {
        return NextResponse.json(
          {
            success: false,
            error: 'INVALID_ESCROW_CHALLENGE_PARAMS',
            message:
              'escrowId, valid action (LOCK|RELEASE|REFUND|DISPUTE), and integer amountStroops are required.',
          },
          { status: 400 }
        );
      }

      escrowId = parsedEscrowId;
      escrowAction = parsedAction;
      amountStroops = parsedAmountStroops;
      nonce = parsedNonce;
      counterpartyAddress = parsedCounterpartyAddress;
    }

    const challengeId = `chl_${crypto.randomBytes(16).toString('hex')}`;
    const shortCode = generateShortCode();
    const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);

    const record = await (prisma as any).qrAuthChallenge.create({
      data: {
        challengeId,
        shortCode,
        purpose,
        status: 'PENDING',
        expiresAt,
        nodeId,
        escrowId,
        escrowAction,
        amountStroops,
        nonce,
        counterpartyAddress,
      },
    });

    const origin = resolveChallengeOrigin(req);
    const scanUrl = `${origin}/scan?c=${encodeURIComponent(record.challengeId)}`;

    return NextResponse.json(
      {
        success: true,
        challengeId: record.challengeId,
        shortCode: record.shortCode,
        purpose: record.purpose,
        expiresAt: record.expiresAt.toISOString(),
        qrPayload: scanUrl,
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error('[QR_CHALLENGE_CREATE_ERROR]', error);
    return NextResponse.json(
      { success: false, error: 'CHALLENGE_CREATE_FAILED', details: error?.message },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get('id')?.trim() || '';
    const code = req.nextUrl.searchParams.get('code')?.trim().toUpperCase() || '';

    if (!id && !code) {
      return NextResponse.json(
        { success: false, error: 'MISSING_CHALLENGE_IDENTIFIER' },
        { status: 400 }
      );
    }

    const db = prisma as any;
    const challenge = await db.qrAuthChallenge.findUnique({
      where: id ? { challengeId: id } : { shortCode: code },
    });

    if (!challenge) {
      return NextResponse.json(
        { success: false, error: 'CHALLENGE_NOT_FOUND' },
        { status: 404 }
      );
    }

    const expiresAtDate = new Date(challenge.expiresAt);

    // Expire stale PENDING challenges automatically
    if (challenge.status === 'PENDING' && expiresAtDate.getTime() <= Date.now()) {
      await db.qrAuthChallenge.update({
        where: { id: challenge.id },
        data: { status: 'EXPIRED' },
      });
      return NextResponse.json(
        { success: true, status: 'EXPIRED', challengeId: challenge.challengeId },
        { status: 200 }
      );
    }

    // If LOGIN challenge was approved by phone, consume it once and bind desktop session cookie
    if (challenge.purpose === 'LOGIN' && challenge.status === 'APPROVED' && challenge.verifiedUid) {
      await db.qrAuthChallenge.update({
        where: { id: challenge.id },
        data: { status: 'CONSUMED', consumedAt: new Date() },
      });

      const res = NextResponse.json(
        {
          success: true,
          status: 'APPROVED',
          challengeId: challenge.challengeId,
          purpose: challenge.purpose,
          pioneer: {
            uid: challenge.verifiedUid,
            username: challenge.verifiedUsername,
          },
        },
        { status: 200 }
      );

      res.cookies.set('mesh_session', challenge.verifiedUid, {
        httpOnly: true,
        secure: getEffectiveProtocol(req) === 'https',
        sameSite: 'lax',
        path: '/',
        maxAge: SESSION_COOKIE_MAX_AGE_SEC,
      });

      return res;
    }

    return NextResponse.json(
      {
        success: true,
        challengeId: challenge.challengeId,
        shortCode: challenge.shortCode,
        purpose: challenge.purpose,
        status: challenge.status,
        expiresAt: expiresAtDate.toISOString(),
        escrow:
          challenge.purpose === 'ESCROW_ACTION'
            ? {
                escrowId: challenge.escrowId,
                action: challenge.escrowAction,
                amountStroops: challenge.amountStroops,
                nonce: challenge.nonce,
                txHash: challenge.txHash,
              }
            : null,
        pioneer: challenge.verifiedUid
          ? { uid: challenge.verifiedUid, username: challenge.verifiedUsername }
          : null,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('[QR_CHALLENGE_POLL_ERROR]', error);
    return NextResponse.json(
      { success: false, error: 'CHALLENGE_POLL_FAILED', details: error?.message },
      { status: 500 }
    );
  }
}