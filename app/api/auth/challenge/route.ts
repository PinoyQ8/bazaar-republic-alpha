// app/api/auth/challenge/route.ts
import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import {
  resolveChallengeOriginDetails,
  checkWanReachableCached,
  parseSoloHostMode,
  getAuthoritativePioneerByUid,
  setMeshSessionCookie,
  clearDemoSessionCookie,
  isRequestHttps,
  isActiveStandingForPassport,
} from '@/lib/solohost-auth';
import { attachPassportCookie, isFounderUid } from '@/lib/auth/founderPassport';
import {
  deriveSoloHostUserId,
  separateSoloHostIdentities,
} from '@/lib/solohost-identity';
import {
  enforceRateLimitResponse,
  RATE_LIMIT_POLICIES,
} from '@/lib/security/rateLimit';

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

export async function POST(req: NextRequest) {
  const rateLimited = await enforceRateLimitResponse(
    req,
    RATE_LIMIT_POLICIES.authChallenge
  );
  if (rateLimited) return rateLimited;

  try {
    const body = await req.json().catch(() => ({}));
    const rawPurpose =
      typeof body?.purpose === 'string'
        ? body.purpose.trim().toUpperCase()
        : 'LOGIN';
    const purpose = ALLOWED_PURPOSES.has(rawPurpose) ? rawPurpose : 'LOGIN';
    const separatedHost = separateSoloHostIdentities({
      soloHostId: typeof body?.soloHostId === 'string' ? body.soloHostId : null,
      nodeId: typeof body?.nodeId === 'string' ? body.nodeId : null,
      fallbackEnvHost: true,
    });
    const nodeId = separatedHost.soloHostId;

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
      const parsedEscrowId =
        typeof body?.escrowId === 'string' ? body.escrowId.trim() : '';
      const parsedAction =
        typeof body?.action === 'string' ? body.action.trim().toUpperCase() : '';
      const parsedAmountStroops =
        body?.amountStroops !== undefined ? String(body.amountStroops).trim() : '';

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
      nonce =
        typeof body?.nonce === 'string' && body.nonce.trim()
          ? body.nonce.trim()
          : crypto.randomUUID();
      counterpartyAddress =
        typeof body?.counterpartyAddress === 'string'
          ? body.counterpartyAddress.trim()
          : null;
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
            message:
              'Positive numeric amountPi and non-empty memo are required for PAYMENT challenges.',
          },
          { status: 400 }
        );
      }

      paymentAmountPi = parsedAmount;
      paymentMemo = parsedMemo.slice(0, 120);
      paymentOrderId = parsedOrderId;
      escrowId =
        typeof body?.escrowId === 'string' && body.escrowId.trim()
          ? body.escrowId.trim()
          : null;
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

    const mode = parseSoloHostMode(process.env.SOLOHOST_MODE);
    const wanProbe = await checkWanReachableCached(mode);
    const originMeta = resolveChallengeOriginDetails(req, {
      purpose: record.purpose,
      mode,
      wanReachable: wanProbe.reachable,
    });
    const scanUrl = `${originMeta.origin}/scan?c=${encodeURIComponent(record.challengeId)}`;

    return NextResponse.json(
      {
        success: true,
        challengeId: record.challengeId,
        shortCode: record.shortCode,
        purpose: record.purpose,
        status: record.status,
        soloHostId: record.nodeId ?? null,
        nodeId: record.nodeId ?? null,
        expiresAt: record.expiresAt.toISOString(),
        mode: originMeta.mode,
        origin: originMeta.origin,
        originKind: originMeta.originKind,
        lanOrigin: originMeta.lanOrigin,
        publicOrigin: originMeta.publicOrigin,
        wanAvailable: originMeta.wanAvailable,
        wanRequired: originMeta.wanRequired,
        warningCode: originMeta.warningCode,
        warningMessage: originMeta.warningMessage,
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
      {
        success: false,
        error: 'CHALLENGE_CREATE_FAILED',
        details: error?.message,
      },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get('id')?.trim() || '';
    const code = req.nextUrl.searchParams.get('code')?.trim().toUpperCase() || '';
    const isPreview =
      req.nextUrl.searchParams.get('preview') === '1' ||
      req.nextUrl.searchParams.get('preview') === 'true';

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

    if (
      challenge.status === 'PENDING' &&
      new Date(challenge.expiresAt).getTime() <= Date.now()
    ) {
      await db.qrAuthChallenge.updateMany({
        where: { id: challenge.id, status: 'PENDING' },
        data: { status: 'EXPIRED' },
      });
      return NextResponse.json(
        {
          success: true,
          status: 'EXPIRED',
          challengeId: challenge.challengeId,
          shortCode: challenge.shortCode,
          purpose: challenge.purpose,
        },
        { status: 200 }
      );
    }

    // Non-preview desktop polling atomically consumes APPROVED -> CONSUMED
    if (!isPreview && challenge.status === 'APPROVED') {
      if (challenge.purpose === 'LOGIN' && challenge.verifiedUid) {
        // Re-verify authoritative PioneerNode standing in MongoDB before minting session
        const standingRes = await getAuthoritativePioneerByUid(
          challenge.verifiedUid,
          challenge.verifiedUsername || undefined
        );

        if (!standingRes.ok) {
          if (standingRes.status === 403) {
            await db.qrAuthChallenge
              .updateMany({
                where: { id: challenge.id, status: 'APPROVED' },
                data: {
                  status: 'REJECTED',
                  errorMessage: standingRes.error,
                },
              })
              .catch(() => null);

            return NextResponse.json(
              {
                success: true,
                status: 'REJECTED',
                challengeId: challenge.challengeId,
                shortCode: challenge.shortCode,
                purpose: challenge.purpose,
                errorMessage: standingRes.error,
                pioneer: null,
              },
              { status: 200 }
            );
          }

          return NextResponse.json(
            {
              success: false,
              error: standingRes.error,
            },
            { status: standingRes.status }
          );
        }

        const consumedAt = new Date();
        const claim = await db.qrAuthChallenge.updateMany({
          where: { id: challenge.id, status: 'APPROVED' },
          data: { status: 'CONSUMED', consumedAt },
        });

        if (claim.count === 0) {
          // Already consumed by another poll — never re-mint mesh_session
          return NextResponse.json(
            {
              success: true,
              status: 'CONSUMED',
              alreadyConsumed: true,
              challengeId: challenge.challengeId,
              shortCode: challenge.shortCode,
              purpose: challenge.purpose,
              pioneer: null,
            },
            { status: 200 }
          );
        }

        const res = NextResponse.json(
          {
            success: true,
            status: 'CONSUMED',
            consumed: true,
            challengeId: challenge.challengeId,
            shortCode: challenge.shortCode,
            purpose: challenge.purpose,
            userId: standingRes.standing.userId,
            soloHostId: challenge.nodeId ?? standingRes.standing.soloHostId ?? null,
            nodeId: challenge.nodeId ?? standingRes.standing.nodeId ?? null,
            consumedAt: consumedAt.toISOString(),
            pioneer: standingRes.standing,
          },
          { status: 200 }
        );

        setMeshSessionCookie(res, req, standingRes.standing.uid);
        clearDemoSessionCookie(res, req);
        if (isActiveStandingForPassport(standingRes.standing)) {
          attachPassportCookie(
            res,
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
        return res;
      }

      if (challenge.purpose === 'ESCROW_ACTION' && challenge.verifiedUid) {
        const standingRes = await getAuthoritativePioneerByUid(
          challenge.verifiedUid,
          challenge.verifiedUsername || undefined
        );

        const consumedAt = new Date();
        const claim = await db.qrAuthChallenge.updateMany({
          where: { id: challenge.id, status: 'APPROVED' },
          data: { status: 'CONSUMED', consumedAt },
        });

        return NextResponse.json(
          {
            success: true,
            status: 'CONSUMED',
            consumed: claim.count === 1,
            alreadyConsumed: claim.count === 0,
            challengeId: challenge.challengeId,
            shortCode: challenge.shortCode,
            purpose: challenge.purpose,
            userId: standingRes.ok
              ? standingRes.standing.userId
              : deriveSoloHostUserId({ piUid: challenge.verifiedUid }),
            soloHostId:
              challenge.nodeId ??
              (standingRes.ok ? standingRes.standing.soloHostId : null) ??
              null,
            nodeId: challenge.nodeId ?? null,
            consumedAt: consumedAt.toISOString(),
            escrow: {
              escrowId: challenge.escrowId,
              action: challenge.escrowAction,
              amountStroops: challenge.amountStroops,
              nonce: challenge.nonce,
              txHash: challenge.txHash,
            },
            pioneer: standingRes.ok
              ? standingRes.standing
              : {
                  uid: challenge.verifiedUid,
                  username: challenge.verifiedUsername || challenge.verifiedUid,
                },
          },
          { status: 200 }
        );
      }

      if (challenge.purpose === 'PAYMENT') {
        const consumedAt = new Date();
        const claim = await db.qrAuthChallenge.updateMany({
          where: { id: challenge.id, status: 'APPROVED' },
          data: { status: 'CONSUMED', consumedAt },
        });

        return NextResponse.json(
          {
            success: true,
            status: 'CONSUMED',
            consumed: claim.count === 1,
            alreadyConsumed: claim.count === 0,
            challengeId: challenge.challengeId,
            shortCode: challenge.shortCode,
            purpose: challenge.purpose,
            userId: challenge.verifiedUid
              ? deriveSoloHostUserId({ piUid: challenge.verifiedUid })
              : null,
            soloHostId: challenge.nodeId ?? null,
            nodeId: challenge.nodeId ?? null,
            consumedAt: consumedAt.toISOString(),
            payment: {
              amountPi: challenge.paymentAmountPi,
              memo: challenge.paymentMemo,
              orderId: challenge.paymentOrderId,
              escrowId: challenge.escrowId,
              metadata: parsePaymentMetadata(challenge.paymentMetadata),
              paymentId: challenge.paymentId ?? null,
              txid: challenge.txHash ?? null,
            },
            pioneer: challenge.verifiedUid
              ? {
                  uid: challenge.verifiedUid,
                  username: challenge.verifiedUsername || challenge.verifiedUid,
                }
              : null,
          },
          { status: 200 }
        );
      }
    }

    return NextResponse.json(
      {
        success: true,
        challengeId: challenge.challengeId,
        shortCode: challenge.shortCode,
        purpose: challenge.purpose,
        status: challenge.status,
        userId: challenge.verifiedUid
          ? deriveSoloHostUserId({ piUid: challenge.verifiedUid })
          : null,
        soloHostId: challenge.nodeId ?? null,
        nodeId: challenge.nodeId ?? null,
        errorMessage: challenge.errorMessage ?? null,
        expiresAt: challenge.expiresAt,
        consumedAt: challenge.consumedAt ?? null,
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
          ? {
              uid: challenge.verifiedUid,
              username: challenge.verifiedUsername || challenge.verifiedUid,
            }
          : null,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('[QR_CHALLENGE_POLL_ERROR]', error);
    return NextResponse.json(
      {
        success: false,
        error: 'CHALLENGE_POLL_FAILED',
        details: error?.message,
      },
      { status: 500 }
    );
  }
}
