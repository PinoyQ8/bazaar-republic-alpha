// app/api/auth/challenge/route.ts
import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

const CHALLENGE_TTL_MS = 180_000; // 3 minutes for phone scan + Pi Wallet approval
const ALLOWED_ESCROW_ACTIONS = new Set(['LOCK', 'RELEASE', 'REFUND', 'DISPUTE']);
const ALLOWED_PURPOSES = new Set(['LOGIN', 'ESCROW_ACTION', 'PAYMENT']);

function generateShortCode(): string {
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function parsePaymentMetadata(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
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
      // Ignore malformed env URL
    }
  }

  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const hostHeader = forwardedHost || req.headers.get('host')?.trim() || '';

  let candidateOrigin = req.nextUrl.origin;
  if (hostHeader) {
    const protocol = forwardedProto || req.nextUrl.protocol.replace(':', '') || 'http';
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
    const purpose = ALLOWED_PURPOSES.has(rawPurpose) ? rawPurpose : 'LOGIN';
    const nodeId = typeof body?.nodeId === 'string' ? body.nodeId.trim() : null;

    let escrowId: string | null = null;
    let escrowAction: string | null = null;
    let amountStroops: string | null = null;
    let nonce: string | null = null;
    let counterpartyAddress: string | null = null;

    let paymentAmountPi: number | null = null;
    let paymentMemo: string | null = null;
    let paymentOrderId: string | null = null;
    let paymentMetadata: string | null = null;

    if (purpose === 'ESCROW_ACTION') {
      const parsedEscrowId = typeof body?.escrowId === 'string' ? body.escrowId.trim() : '';
      const parsedAction = typeof body?.action === 'string' ? body.action.trim().toUpperCase() : '';
      const parsedAmountStroops =
        body?.amountStroops !== undefined ? String(body.amountStroops).trim() : '';

      if (!parsedEscrowId || !ALLOWED_ESCROW_ACTIONS.has(parsedAction) || !/^\d+$/.test(parsedAmountStroops)) {
        return NextResponse.json(
          {
            success: false,
            error: 'INVALID_ESCROW_CHALLENGE_PARAMS',
            message: 'escrowId, valid action (LOCK|RELEASE|REFUND|DISPUTE), and integer amountStroops are required.',
          },
          { status: 400 }
        );
      }

      escrowId = parsedEscrowId;
      escrowAction = parsedAction;
      amountStroops = parsedAmountStroops;
      nonce = typeof body?.nonce === 'string' && body.nonce.trim() ? body.nonce.trim() : crypto.randomUUID();
      counterpartyAddress =
        typeof body?.counterpartyAddress === 'string' ? body.counterpartyAddress.trim() : null;
    }

    if (purpose === 'PAYMENT') {
      const parsedAmount = Number(body?.amountPi ?? body?.amount);
      const parsedMemo = typeof body?.memo === 'string' ? body.memo.trim() : '';
      const parsedOrderId =
        typeof body?.orderId === 'string' && body.orderId.trim()
          ? body.orderId.trim()
          : `ORD_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

      if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || !parsedMemo) {
        return NextResponse.json(
          {
            success: false,
            error: 'INVALID_PAYMENT_CHALLENGE_PARAMS',
            message: 'Positive numeric amountPi and non-empty memo are required for PAYMENT challenges.',
          },
          { status: 400 }
        );
      }

      paymentAmountPi = parsedAmount;
      paymentMemo = parsedMemo.slice(0, 120);
      paymentOrderId = parsedOrderId;
      escrowId = typeof body?.escrowId === 'string' && body.escrowId.trim() ? body.escrowId.trim() : null;
      if (typeof body?.metadata === 'string') {
        paymentMetadata = body.metadata.trim() || null;
      } else if (body?.metadata && typeof body.metadata === 'object') {
        paymentMetadata = JSON.stringify(body.metadata);
      } else {
        paymentMetadata = null;
      }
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
        paymentAmountPi,
        paymentMemo,
        paymentOrderId,
        paymentMetadata,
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
        payment:
          record.purpose === 'PAYMENT'
            ? {
                orderId: record.paymentOrderId,
                escrowId: record.escrowId,
                amountPi: record.paymentAmountPi,
                memo: record.paymentMemo,
                metadata: parsePaymentMetadata(record.paymentMetadata),
              }
            : null,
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

    if (challenge.status === 'PENDING' && new Date(challenge.expiresAt).getTime() <= Date.now()) {
      await db.qrAuthChallenge.update({
        where: { id: challenge.id },
        data: { status: 'EXPIRED' },
      });
      return NextResponse.json(
        { success: true, status: 'EXPIRED', challengeId: challenge.challengeId },
        { status: 200 }
      );
    }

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
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 60 * 60 * 24 * 7,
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
        errorMessage: challenge.errorMessage ?? null,
        expiresAt: challenge.expiresAt,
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
        payment:
          challenge.purpose === 'PAYMENT'
            ? {
                amountPi: challenge.paymentAmountPi,
                memo: challenge.paymentMemo,
                orderId: challenge.paymentOrderId,
                escrowId: challenge.escrowId,
                metadata: parsePaymentMetadata(challenge.paymentMetadata),
                paymentId: challenge.paymentId ?? null,
                txid: challenge.txHash ?? null,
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