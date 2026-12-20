// Location: app/api/redeem/route.ts
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { rejectOnMainnetListingHost } from "@/lib/mainnetListingGuard";
import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import { authorizeMutatingRoute } from "@/lib/auth/route-guards";
import {
  findPioneerNodeByIdentifier,
  isPioneerNodeSanctioned,
  normalizeMbzrBalanceFields,
  PI_TO_MBZR_PEG,
  toPioneerBalanceSnapshot,
} from "@/lib/economics/pioneerBalance";
import {
  parseDecimalTo7Decimals,
  format7Decimals,
  piStroopsToMbzrSubunits,
  mbzrSubunitsToPiStroops,
} from "@/app/lib/economics/liquidityPoolMath";
import { getStakingDb } from "@/app/lib/db/stakingDbHelper";
import { accumulateEpochFee } from "@/app/lib/economics/epochSettlementHelper";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const MONTHLY_PENALTY_DECAY = 0.025; // Aligned with app/alpha-track/page.tsx:54
const MAX_PENALTY_BPS = 10_000n;
const MELT_BURN_SHARE_BPS = 5_000n; // 50% of penalty burned, 50% routed to staking yield

function computeServerPenaltyRate(node: any, body: any): number {
  // Derive tier penalty server-side when possible; ignore spoofed client decay beyond clamped bounds
  const tierKey = String(node?.tier || "").toUpperCase();
  const serverBasePenalty =
    tierKey === "GENESIS_ELDER" || tierKey === "BAZAAR_FOUNDER"
      ? 0
      : tierKey === "MESH_GUARDIAN"
        ? 0.05
        : Number.isFinite(Number(body?.tierBasePenalty))
          ? Math.max(0, Math.min(0.5, Number(body.tierBasePenalty)))
          : 0.05;

  const monthsElapsed = Math.max(
    0,
    Math.min(120, Number.isFinite(Number(body?.monthsElapsed)) ? Number(body.monthsElapsed) : 0)
  );

  return Math.max(0, Math.min(1, serverBasePenalty - monthsElapsed * MONTHLY_PENALTY_DECAY));
}

export async function POST(req: NextRequest) {
  const mainnetBlock = rejectOnMainnetListingHost(
    req,
    "MAINNET_MBZR_REDEEM_DISABLED",
    "mBZR-to-PI redemption mutations are disabled on Mainnet listing hosts. Mainnet transactions are Pi-only."
  );
  if (mainnetBlock) return mainnetBlock;

  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  const guard = await authorizeMutatingRoute(req, "OWNER_OR_ADMIN");
  if (!guard.ok) return guard.response;

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { success: false, error: "INVALID_JSON" },
        { status: 400 }
      );
    }

    const rawUid = body?.uid ?? body?.sender ?? body?.pioneerUid ?? "";
    const requestedUid = typeof rawUid === "string" ? rawUid.trim() : "";
    const privileged = guard.isFounder || guard.authSource === "ADMIN_SECRET";

    if (requestedUid && !privileged && requestedUid !== guard.callerUid) {
      return NextResponse.json(
        {
          success: false,
          code: "TOKEN_UID_MISMATCH",
          error: "Redemption target does not match authenticated caller.",
        },
        { status: 403 }
      );
    }

    const lookupId = privileged && requestedUid ? requestedUid : guard.callerUid;
    const rawAmount = body?.mbzrAmount ?? body?.amountMbzr ?? body?.amount;

    let amountSubunits: bigint;
    try {
      amountSubunits = parseDecimalTo7Decimals(rawAmount);
    } catch {
      amountSubunits = 0n;
    }

    if (amountSubunits <= 0n) {
      return NextResponse.json(
        {
          success: false,
          error: "Positive mbzrAmount / amountMbzr is required.",
        },
        { status: 400 }
      );
    }

    const cleanMbzrAmount = Number(format7Decimals(amountSubunits));
    const db = prisma as any;
    const existing = await findPioneerNodeByIdentifier(lookupId, db);
    if (!existing) {
      return NextResponse.json(
        { success: false, error: `Pioneer node [${lookupId}] not found.` },
        { status: 404 }
      );
    }

    if (isPioneerNodeSanctioned(existing)) {
      return NextResponse.json(
        {
          success: false,
          error: "SECURITY_HALT: Node is quarantined or frozen. Redemption blocked.",
        },
        { status: 403 }
      );
    }

    const effectivePenaltyRate = computeServerPenaltyRate(existing, body);
    const penaltyBps = BigInt(Math.round(effectivePenaltyRate * 10_000));
    const totalPenaltySubunits = (amountSubunits * penaltyBps) / MAX_PENALTY_BPS;
    const meltBurnSubunits = (totalPenaltySubunits * MELT_BURN_SHARE_BPS) / MAX_PENALTY_BPS;
    const stakingYieldSubunits = totalPenaltySubunits - meltBurnSubunits;
    const netRedeemableSubunits = amountSubunits - totalPenaltySubunits;

    const piStroops = mbzrSubunitsToPiStroops(netRedeemableSubunits);
    const piEquivalent = Number(format7Decimals(piStroops));
    const meltBurnMbzr = Number(format7Decimals(meltBurnSubunits));
    const stakingYieldMbzr = Number(format7Decimals(stakingYieldSubunits));
    const totalPenaltyMbzr = Number(format7Decimals(totalPenaltySubunits));
    const netRedeemableMbzr = Number(format7Decimals(netRedeemableSubunits));

    const currentBalance = Number(existing?.mbzrBalance ?? 0);
    if (currentBalance < cleanMbzrAmount) {
      return NextResponse.json(
        {
          success: false,
          error: "INSUFFICIENT_MBZR_BALANCE",
          availableMbzrBalance: currentBalance,
        },
        { status: 400 }
      );
    }

    const nowMs = Date.now();
    const canonicalUid = String(existing.uid);
    const uniqueSuffix = `${nowMs}_${randomUUID().slice(0, 8)}`;
    const txHash = `redeem_${canonicalUid}_${uniqueSuffix}`;
    const txSignature = `l2_redeem_${canonicalUid}_${uniqueSuffix}`;

    const result = await db.$transaction(async (tx: any) => {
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
        throw new Error("INSUFFICIENT_MBZR_BALANCE");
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
          toUid: "MINT_TREASURY_VAULT",
          amount: piEquivalent,
          piAmount: piEquivalent,
          mbzrAmount: cleanMbzrAmount,
          penaltyApplied: totalPenaltyMbzr,
          meltBurnAmount: meltBurnMbzr,
          yieldAmount: stakingYieldMbzr,
          txType: "EARLY_REDEEM",
          description: `Fixed 1:1,000 peg redemption: ${cleanMbzrAmount} mBZR -> ${piEquivalent} Test-Pi`,
          status: "CONFIRMED",
          timestamp: new Date(nowMs),
        },
      });

      return { node, ledgerEntry };
    });

        if (totalPenaltySubunits > 0n) {
      const stakingDb = await getStakingDb().catch(() => null);
      if (stakingDb) {
        await accumulateEpochFee(
          {
            eventId: `redeem_melt_${txHash}`,
            source: "MELT_EXIT_TARIFF",
            feeMbzrSubunits: totalPenaltySubunits,
            metadata: {
              uid: canonicalUid,
              actorUid: guard.callerUid,
              meltBurnSubunits: meltBurnSubunits.toString(),
              stakingYieldSubunits: stakingYieldSubunits.toString(),
            },
          },
          stakingDb
        ).catch((err) => {
          console.error("[API/REDEEM EPOCH FEE ACCRUAL WARN]:", err);
        });
      }
    }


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
          actorUid: guard.callerUid,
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
      { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error: any) {
    if (error?.message === "INSUFFICIENT_MBZR_BALANCE") {
      return NextResponse.json(
        {
          success: false,
          error:
            "Insufficient mBZR balance for redemption. Refresh your balance and try again.",
        },
        { status: 400 }
      );
    }
    console.error("[API/REDEEM ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "REDEEM_TRANSACTION_FAILED" },
      { status: 500 }
    );
  }
}
