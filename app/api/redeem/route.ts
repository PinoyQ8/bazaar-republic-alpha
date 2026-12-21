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
  BPS_DENOMINATOR,
  MELT_TARIFF_BPS,
  STAKER_SHARE_BPS,
  computeMeltExit,
  parseDecimalTo7Decimals,
  format7Decimals,
} from "@/app/lib/economics/liquidityPoolMath";
import { getStakingDb } from "@/app/lib/db/stakingDbHelper";
import { accumulateEpochFee } from "@/app/lib/economics/epochSettlementHelper";
import {
  LIQUIDITY_POOL_COLLECTIONS,
  LIQUIDITY_POOL_ID,
  type LiquidityPoolConfigRecord,
} from "@/app/lib/db/liquidityPoolSeed";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const MAX_MELT_TARIFF_BPS = 300n; // Aligned with tokenomics/schema.ts meltExitTariffBps.max (3.00%)

/**
 * Resolves the authoritative melt exit tariff strictly server-side in BigInt basis points.
 * Client-supplied `tierBasePenalty` and `monthsElapsed` fields are unconditionally ignored.
 * Per Whitepaper v2.1 §4.3:
 * - Default Exit Tariff: 50 bps (0.50%), split 35 bps (70%) SoloHost/LP + 15 bps (30%) DAO Treasury.
 * - Sandbox Exemption: 0 bps ONLY when `FEE_FREE_SANDBOX=true` outside production.
 */
async function resolveServerMeltTariffBps(): Promise<{
  tariffBps: bigint;
  feeFreeSandbox: boolean;
}> {
  const isProduction =
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL_ENV === "production";
  const feeFreeSandbox =
    !isProduction && process.env.FEE_FREE_SANDBOX === "true";

  if (feeFreeSandbox) {
    return { tariffBps: 0n, feeFreeSandbox: true };
  }

  let tariffBps = MELT_TARIFF_BPS;
  try {
    const stakingDb = await getStakingDb().catch(() => null);
    if (stakingDb) {
      const pool = (await stakingDb
        .collection<LiquidityPoolConfigRecord>(LIQUIDITY_POOL_COLLECTIONS.config)
        .findOne(
          { poolId: LIQUIDITY_POOL_ID },
          { projection: { meltExitTariffBps: 1 } }
        )) as Pick<LiquidityPoolConfigRecord, "meltExitTariffBps"> | null;
      const configured = pool?.meltExitTariffBps;
      if (typeof configured === "number" && Number.isInteger(configured)) {
        const candidate = BigInt(configured);
        if (candidate >= MELT_TARIFF_BPS && candidate <= MAX_MELT_TARIFF_BPS) {
          tariffBps = candidate;
        }
      }
    }
  } catch {
    // Fall back safely to canonical 50 bps v2.1 floor
  }

  return { tariffBps, feeFreeSandbox: false };
}

function parseNodeBalanceSubunits(node: {
  mbzrBalanceSubunits?: string | null;
  mbzrBalance?: number | null;
}): bigint {
  if (
    typeof node.mbzrBalanceSubunits === "string" &&
    /^\d+$/.test(node.mbzrBalanceSubunits.trim())
  ) {
    return BigInt(node.mbzrBalanceSubunits.trim());
  }
  const numeric = Number(node.mbzrBalance ?? 0);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0n;
  return parseDecimalTo7Decimals(numeric.toFixed(7));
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

    if (guard.authSource === "ADMIN_SECRET" && !requestedUid) {
      return NextResponse.json(
        {
          success: false,
          code: "MISSING_TARGET_UID",
          error: "Admin redemption requests must specify a target uid.",
        },
        { status: 400 }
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

    // Pure BigInt 10^7 stroop/subunit melt tariff math (ignores client tierBasePenalty/monthsElapsed)
    const { tariffBps, feeFreeSandbox } = await resolveServerMeltTariffBps();
    const meltResult = computeMeltExit(amountSubunits, tariffBps);
    const totalPenaltySubunits = meltResult.tariffMbzrSubunits;
    const stakingYieldSubunits =
      (totalPenaltySubunits * STAKER_SHARE_BPS) / BPS_DENOMINATOR; // 70% = 35 bps to SoloHost/LP
    const daoTreasurySubunits = totalPenaltySubunits - stakingYieldSubunits; // 30% = 15 bps to DAO Treasury
    const netRedeemableSubunits = meltResult.netMbzrSubunits;
    const piStroops = meltResult.netPiStroops;

    const effectivePenaltyRate = Number(tariffBps) / Number(BPS_DENOMINATOR);
    const piEquivalent = Number(format7Decimals(piStroops));
    const daoTreasuryMbzr = Number(format7Decimals(daoTreasurySubunits));
    const stakingYieldMbzr = Number(format7Decimals(stakingYieldSubunits));
    const totalPenaltyMbzr = Number(format7Decimals(totalPenaltySubunits));
    const netRedeemableMbzr = Number(format7Decimals(netRedeemableSubunits));

    const currentBalanceSubunits = parseNodeBalanceSubunits(existing);
    const currentBalance = Number(format7Decimals(currentBalanceSubunits));
    if (currentBalanceSubunits < amountSubunits) {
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
          meltBurnAmount: daoTreasuryMbzr,
          yieldAmount: stakingYieldMbzr,
          txType: "EARLY_REDEEM",
          description: `Fixed 1:1,000 peg redemption (${tariffBps.toString()} bps melt tariff): ${format7Decimals(amountSubunits)} mBZR -> ${format7Decimals(piStroops)} Pi`,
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
              tariffBps: tariffBps.toString(),
              daoTreasurySubunits: daoTreasurySubunits.toString(),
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
          tariffBps: tariffBps.toString(),
          feeFreeSandbox,
          effectivePenaltyRate,
          totalPenaltySubunits: totalPenaltySubunits.toString(),
          meltBurnMbzr: daoTreasuryMbzr,
          daoTreasuryMbzr,
          daoTreasurySubunits: daoTreasurySubunits.toString(),
          stakingYieldMbzr,
          stakingYieldSubunits: stakingYieldSubunits.toString(),
          netRedeemableMbzr,
          netRedeemableSubunits: netRedeemableSubunits.toString(),
          piEquivalent,
          piStroops: piStroops.toString(),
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
