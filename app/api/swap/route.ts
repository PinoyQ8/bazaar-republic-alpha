import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import { getStakingDb } from "@/app/lib/db/stakingDbHelper";
import {
  BPS_DENOMINATOR,
  computeSwapAndFeeSplit,
  format7Decimals,
  parseDecimalTo7Decimals,
  SwapDirection,
} from "@/app/lib/economics/liquidityPoolMath";
import { accumulateEpochFee } from "@/app/lib/economics/epochSettlementHelper";
import {
  findPioneerNodeByIdentifier,
  isPioneerNodeSanctioned,
  LIFETIME_MINT_CAP_PI,
  normalizeMbzrBalanceFields,
  PioneerBalanceSnapshot,
  toPioneerBalanceSnapshot,
} from "@/lib/economics/pioneerBalance";

export const dynamic = "force-dynamic";

interface SwapRequestBody {
  direction?: SwapDirection;
  amount?: string | number;
  amountUnits?: string | number;
  rebateBps?: string | number;
  exactPeg?: boolean;
  feeFree?: boolean;
  uid?: string;
  pioneerUid?: string;
  txHash?: string;
}

const ANONYMOUS_SWAP_IDS = new Set([
  "",
  "anonymous",
  "mesh_swap_testnet",
  "mesh_swap_mainnet",
]);

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as SwapRequestBody;

    const direction: SwapDirection =
      body.direction === "MBZR_TO_PI" ? "MBZR_TO_PI" : "PI_TO_MBZR";

    let grossInputUnits: bigint;
    if (
      body.amountUnits !== undefined &&
      body.amountUnits !== null &&
      `${body.amountUnits}`.trim() !== ""
    ) {
      grossInputUnits = BigInt(`${body.amountUnits}`.trim());
    } else if (
      body.amount !== undefined &&
      body.amount !== null &&
      `${body.amount}`.trim() !== ""
    ) {
      grossInputUnits = parseDecimalTo7Decimals(body.amount);
    } else {
      return NextResponse.json(
        { success: false, error: "amount or amountUnits is required." },
        { status: 400 }
      );
    }

    if (grossInputUnits <= 0n) {
      return NextResponse.json(
        { success: false, error: "Swap amount must be greater than 0." },
        { status: 400 }
      );
    }

    let rebateBps = 0n;
    if (body.exactPeg || body.feeFree) {
      rebateBps = BPS_DENOMINATOR;
    } else if (
      body.rebateBps !== undefined &&
      body.rebateBps !== null &&
      `${body.rebateBps}`.trim() !== ""
    ) {
      rebateBps = BigInt(`${body.rebateBps}`.trim());
    }

    const swapCalc = computeSwapAndFeeSplit(grossInputUnits, direction, rebateBps);

    const nowMs = Date.now();
    const rawIdentifier = String(body.pioneerUid || body.uid || "").trim();
    const isAuthenticatedSwap =
      rawIdentifier.length > 0 && !ANONYMOUS_SWAP_IDS.has(rawIdentifier.toLowerCase());

    const swapTxHash =
      body.txHash?.trim() ||
      `swap_${direction.toLowerCase()}_${nowMs}_${randomUUID().slice(0, 8)}`;

    let pioneerBalances: PioneerBalanceSnapshot | null = null;
    let resolvedUid = rawIdentifier || "anonymous";

    if (isAuthenticatedSwap) {
      const node = await findPioneerNodeByIdentifier(rawIdentifier);
      if (!node) {
        return NextResponse.json(
          {
            success: false,
            error: `Pioneer node [${rawIdentifier}] not found. Sign in with Pi first.`,
          },
          { status: 404 }
        );
      }

      if (isPioneerNodeSanctioned(node)) {
        return NextResponse.json(
          {
            success: false,
            error: "SECURITY_HALT: Account is frozen or quarantined. Swaps are disabled.",
          },
          { status: 403 }
        );
      }

      resolvedUid = String(node.uid);
      const grossInputFloat = Number(format7Decimals(grossInputUnits));
      const netOutputFloat = Number(format7Decimals(swapCalc.netOutputUnits));

      if (direction === "MBZR_TO_PI") {
        const availableMbzr = Number(node.mbzrBalance ?? 0);
        if (availableMbzr < grossInputFloat) {
          return NextResponse.json(
            {
              success: false,
              error: `Insufficient mBZR balance. Available: ${availableMbzr.toLocaleString()} mBZR, Requested: ${grossInputFloat.toLocaleString()} mBZR.`,
              availableMbzrBalance: availableMbzr,
            },
            { status: 400 }
          );
        }

        const updatedNode = await prisma.$transaction(async (tx: any) => {
          const guarded = await tx.pioneerNode.updateMany({
            where: {
              id: node.id,
              mbzrBalance: { gte: grossInputFloat },
            },
            data: {
              mbzrBalance: { decrement: grossInputFloat },
              dormancyPiBalance: { increment: netOutputFloat },
              lastActivityTimestamp: new Date(nowMs),
            },
          });

          if (!guarded || guarded.count === 0) {
            throw new Error("INSUFFICIENT_MBZR_BALANCE");
          }

          const refreshed = await tx.pioneerNode.findUnique({
            where: { id: node.id },
          });
          const normalized = normalizeMbzrBalanceFields(
            Number(refreshed?.mbzrBalance ?? 0)
          );
          const nextDormancyPi = Number(
            Number(refreshed?.dormancyPiBalance ?? 0).toFixed(7)
          );

          const saved = await tx.pioneerNode.update({
            where: { id: node.id },
            data: {
              mbzrBalance: normalized.mbzrBalance,
              mbzrBalanceSubunits: normalized.mbzrBalanceSubunits,
              mbzrBalanceFormatted: normalized.mbzrBalanceFormatted,
              dormancyPiBalance: nextDormancyPi,
            },
          });

          await tx.meshLedger.create({
            data: {
              walletId: resolvedUid,
              txHash: swapTxHash,
              txSignature: `swap_redeem_${swapTxHash}`,
              fromUid: resolvedUid,
              toUid: "MINT_TREASURY_VAULT",
              amount: netOutputFloat,
              piAmount: netOutputFloat,
              mbzrAmount: grossInputFloat,
              txType: "EARLY_REDEEM",
              description: `Swap ${grossInputFloat} mBZR -> ${netOutputFloat} Test-Pi`,
              status: "CONFIRMED",
              timestamp: new Date(nowMs),
            },
          });

          return saved;
        });

        pioneerBalances = toPioneerBalanceSnapshot(updatedNode);
      } else {
        const currentMinted = Number(node.mintedPiTotal ?? 0);
        if (currentMinted + grossInputFloat > LIFETIME_MINT_CAP_PI) {
          const remaining = Math.max(0, LIFETIME_MINT_CAP_PI - currentMinted);
          return NextResponse.json(
            {
              success: false,
              error: `Exceeds 1,000 Pi lifetime conversion cap. Remaining quota: ${remaining.toFixed(2)} Pi.`,
            },
            { status: 422 }
          );
        }

        const updatedNode = await prisma.$transaction(async (tx: any) => {
          const fresh = await tx.pioneerNode.findUnique({
            where: { id: node.id },
          });
          const freshMinted = Number(fresh?.mintedPiTotal ?? 0);
          if (freshMinted + grossInputFloat > LIFETIME_MINT_CAP_PI) {
            throw new Error("CAP_EXCEEDED");
          }

          const normalized = normalizeMbzrBalanceFields(
            Number(fresh?.mbzrBalance ?? 0) + netOutputFloat
          );

          const saved = await tx.pioneerNode.update({
            where: { id: node.id },
            data: {
              mintedPiTotal: Number((freshMinted + grossInputFloat).toFixed(7)),
              mbzrBalance: normalized.mbzrBalance,
              mbzrBalanceSubunits: normalized.mbzrBalanceSubunits,
              mbzrBalanceFormatted: normalized.mbzrBalanceFormatted,
              lastActivityTimestamp: new Date(nowMs),
            },
          });

          await tx.meshLedger.create({
            data: {
              walletId: resolvedUid,
              txHash: swapTxHash,
              txSignature: `swap_mint_${swapTxHash}`,
              fromUid: "MINT_TREASURY_VAULT",
              toUid: resolvedUid,
              amount: grossInputFloat,
              piAmount: grossInputFloat,
              mbzrAmount: netOutputFloat,
              txType: "GENESIS_MINT",
              description: `Swap ${grossInputFloat} Test-Pi -> ${netOutputFloat} mBZR`,
              status: "CONFIRMED",
              timestamp: new Date(nowMs),
            },
          });

          return saved;
        });

        pioneerBalances = toPioneerBalanceSnapshot(updatedNode);
      }
    }

    let feeAccrual = {
      recorded: false,
      duplicate: false,
      epochNumber: 1,
      addedMbzrSubunits: "0",
    };

    if (swapCalc.feeMbzrSubunits > 0n) {
      const db = await getStakingDb();
      feeAccrual = await accumulateEpochFee(
        {
          eventId: `swap_${swapTxHash}`,
          source: "SWAP_030_BPS",
          feeMbzrSubunits: swapCalc.feeMbzrSubunits,
          metadata: {
            direction,
            pioneerUid: resolvedUid,
            grossInputUnits: grossInputUnits.toString(),
            effectiveFeeBps: swapCalc.effectiveFeeBps.toString(),
            swapTxHash,
          },
        },
        db
      );
    }

    return NextResponse.json({
      success: true,
      swapTxHash,
      direction,
      grossInputUnits: grossInputUnits.toString(),
      grossInputFormatted: format7Decimals(grossInputUnits),
      feeInputUnits: swapCalc.feeInputUnits.toString(),
      netInputUnits: swapCalc.netInputUnits.toString(),
      netOutputUnits: swapCalc.netOutputUnits.toString(),
      netOutputFormatted: format7Decimals(swapCalc.netOutputUnits),
      feeSplit: {
        feeMbzrSubunits: swapCalc.feeMbzrSubunits.toString(),
        stakerShare70MbzrSubunits: swapCalc.stakerShareMbzrSubunits.toString(),
        polShare30MbzrSubunits: swapCalc.polShareMbzrSubunits.toString(),
      },
      feeAccrual,
      ...(pioneerBalances ? { pioneerBalances } : {}),
    });
  } catch (err: unknown) {
    if (err instanceof Error && err.message === "INSUFFICIENT_MBZR_BALANCE") {
      return NextResponse.json(
        {
          success: false,
          error: "Insufficient mBZR balance. Swap rejected to prevent overdraw.",
        },
        { status: 400 }
      );
    }
    if (err instanceof Error && err.message === "CAP_EXCEEDED") {
      return NextResponse.json(
        {
          success: false,
          error: "Exceeds 1,000 Pi lifetime conversion cap.",
        },
        { status: 422 }
      );
    }
    const message = err instanceof Error ? err.message : "Failed to execute swap.";
    console.error("[POST /api/swap]", err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}