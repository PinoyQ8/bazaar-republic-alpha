// Location: app/api/redeem/route.ts
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { rejectOnMainnetListingHost } from "@/lib/mainnetListingGuard";
import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { prisma } from '@/lib/prisma';
import {
  findPioneerNodeByIdentifier,
  isPioneerNodeSanctioned,
  normalizeMbzrBalanceFields,
  PI_TO_MBZR_PEG,
  toPioneerBalanceSnapshot,
} from '@/lib/economics/pioneerBalance';

export const dynamic = 'force-dynamic';

const MONTHLY_PENALTY_DECAY = 0.025; // Aligned with app/alpha-track/page.tsx:54

export async function POST(req: Request) {
  const mainnetBlock = rejectOnMainnetListingHost(
    req,
    "MAINNET_MBZR_REDEEM_DISABLED",
    "mBZR-to-PI redemption mutations are disabled on Mainnet listing hosts. Mainnet transactions are Pi-only."
  );
  if (mainnetBlock) return mainnetBlock;

  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  try {
    const body = await req.json().catch(() => null);
    const rawUid = body?.uid ?? body?.sender ?? body?.pioneerUid ?? '';
    const rawAmount = body?.mbzrAmount ?? body?.amountMbzr ?? body?.amount;

    const uid = typeof rawUid === 'string' ? rawUid.trim() : '';
    const amount = Number(rawAmount);
    const basePenalty = Number(body?.tierBasePenalty ?? 0);
    const monthsElapsed = Math.max(0, Number(body?.monthsElapsed ?? 0));

    if (!uid || !Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json(
        {
          success: false,
          error: `Valid sender/uid and positive amountMbzr/mbzrAmount are required. Received uid="${uid}", amount=${rawAmount}`,
        },
        { status: 400 }
      );
    }

    const cleanMbzrAmount = Number(amount.toFixed(7));
    const db = prisma as any;
    const existing = await findPioneerNodeByIdentifier(uid, db);
    if (!existing) {
      return NextResponse.json(
        { success: false, error: `Pioneer node [${uid}] not found.` },
        { status: 404 }
      );
    }

    if (isPioneerNodeSanctioned(existing)) {
      return NextResponse.json(
        {
          success: false,
          error: 'SECURITY_HALT: Node is quarantined or frozen. Redemption blocked.',
        },
        { status: 403 }
      );
    }

    const currentBalance = Number(existing?.mbzrBalance ?? 0);
    if (currentBalance < cleanMbzrAmount) {
      return NextResponse.json(
        {
          success: false,
          error: `Insufficient mBZR balance. Available: ${currentBalance.toLocaleString()} mBZR, Requested: ${cleanMbzrAmount.toLocaleString()} mBZR.`,
          availableMbzrBalance: currentBalance,
        },
        { status: 400 }
      );
    }

    // Aligned with page.tsx:54 -> Math.max(0, currentTier.basePenalty - (monthsElapsed * 0.025))
    const effectivePenaltyRate = Math.max(
      0,
      Math.min(1, basePenalty - monthsElapsed * MONTHLY_PENALTY_DECAY)
    );
    const totalPenaltyMbzr = Number((cleanMbzrAmount * effectivePenaltyRate).toFixed(7));
    const meltBurnMbzr = Number((totalPenaltyMbzr * 0.5).toFixed(7));
    const stakingYieldMbzr = Number((totalPenaltyMbzr - meltBurnMbzr).toFixed(7));
    const netRedeemableMbzr = Number((cleanMbzrAmount - totalPenaltyMbzr).toFixed(7));
    const piEquivalent = Number((netRedeemableMbzr / PI_TO_MBZR_PEG).toFixed(7));

    const nowMs = Date.now();
    const canonicalUid = String(existing.uid);
    const uniqueSuffix = `${nowMs}_${randomUUID().slice(0, 8)}`;
    const txHash = `redeem_${canonicalUid}_${uniqueSuffix}`;
    const txSignature = `l2_redeem_${canonicalUid}_${uniqueSuffix}`;

    const result = await db.$transaction(async (tx: any) => {
      // Atomic conditional decrement guarantees mBZR balance can never be overdrawn
      const guardedUpdate = await tx.pioneerNode.updateMany({
        where: {
          id: existing.id,
          mbzrBalance: { gte: cleanMbzrAmount },
        },
        data: {
          mbzrBalance: { decrement: cleanMbzrAmount },
          dormancyPiBalance: { increment: piEquivalent },
          lastActivityTimestamp: new Date(nowMs),
        },
      });

      if (!guardedUpdate || guardedUpdate.count === 0) {
        throw new Error('INSUFFICIENT_MBZR_BALANCE');
      }

      const refreshed = await tx.pioneerNode.findUnique({
        where: { id: existing.id },
      });

      const normalized = normalizeMbzrBalanceFields(
        Number(refreshed?.mbzrBalance ?? 0)
      );
      const nextDormancyPi = Number(
        Number(refreshed?.dormancyPiBalance ?? 0).toFixed(7)
      );

      const node = await tx.pioneerNode.update({
        where: { id: existing.id },
        data: {
          mbzrBalance: normalized.mbzrBalance,
          mbzrBalanceSubunits: normalized.mbzrBalanceSubunits,
          mbzrBalanceFormatted: normalized.mbzrBalanceFormatted,
          dormancyPiBalance: nextDormancyPi,
        },
      });

      const ledgerEntry = await tx.meshLedger.create({
        data: {
          walletId: canonicalUid,
          txHash,
          txSignature,
          fromUid: canonicalUid,
          toUid: 'MINT_TREASURY_VAULT',
          amount: piEquivalent,
          piAmount: piEquivalent,
          mbzrAmount: cleanMbzrAmount,
          penaltyApplied: totalPenaltyMbzr,
          meltBurnAmount: meltBurnMbzr,
          yieldAmount: stakingYieldMbzr,
          txType: 'EARLY_REDEEM',
          description: `Fixed 1:1,000 peg redemption: ${cleanMbzrAmount} mBZR -> ${piEquivalent} Test-Pi`,
          status: 'CONFIRMED',
          timestamp: new Date(nowMs),
        },
      });

      return { node, ledgerEntry };
    });

    const pioneerBalances = toPioneerBalanceSnapshot(result.node);

    return NextResponse.json(
      {
        success: true,
        txHash,
        txSignature,
        convertedMbzr: cleanMbzrAmount,
        dormancyPiAdded: piEquivalent,
        node: result.node,
        pioneerBalances,
        telemetry: {
          pioneerUid: canonicalUid,
          pegRatio: PI_TO_MBZR_PEG,
          effectivePenaltyRate,
          meltBurnMbzr,
          stakingYieldMbzr,
          netRedeemableMbzr,
          piEquivalent,
          newMbzrBalance: pioneerBalances.mbzrBalance,
          newMbzrBalanceSubunits: pioneerBalances.mbzrBalanceSubunits,
          newMbzrBalanceFormatted: pioneerBalances.mbzrBalanceFormatted,
          newDormancyPiBalance: pioneerBalances.dormancyPiBalance,
        },
      },
      { status: 200 }
    );
  } catch (error: any) {
    if (error?.message === 'INSUFFICIENT_MBZR_BALANCE') {
      return NextResponse.json(
        {
          success: false,
          error: 'Insufficient mBZR balance for redemption. Refresh your balance and try again.',
        },
        { status: 400 }
      );
    }
    console.error('[API/REDEEM ERROR]:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to process redemption.' },
      { status: 500 }
    );
  }
}
