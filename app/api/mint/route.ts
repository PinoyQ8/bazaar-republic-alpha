// Location: app/api/mint/route.ts
import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import { rejectOnMainnetListingHost } from "@/lib/mainnetListingGuard";
import {
  findPioneerNodeByIdentifier,
  isPioneerNodeSanctioned,
  LIFETIME_MINT_CAP_PI,
  normalizeMbzrBalanceFields,
  PI_TO_MBZR_PEG,
  toPioneerBalanceSnapshot,
} from "@/lib/economics/pioneerBalance";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const mainnetBlock = rejectOnMainnetListingHost(
    req,
    "MAINNET_MBZR_MINT_DISABLED",
    "PI-to-mBZR minting mutations are disabled on Mainnet listing hosts. Mainnet transactions are Pi-only."
  );
  if (mainnetBlock) return mainnetBlock;

  try {
    const body = await req.json().catch(() => ({}));
    const { uid, pioneerUid, senderWallet, amount, piAmount, lockedPiAmount, l1TxSignature } =
      body || {};

    const targetUid = String(uid || pioneerUid || senderWallet || "").trim();
    const numericAmount = Number(amount ?? piAmount ?? lockedPiAmount);

    if (!targetUid || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      return NextResponse.json(
        {
          success: false,
          error: "MALFORMED_PAYLOAD: Valid pioneer UID and positive amount required.",
        },
        { status: 400 }
      );
    }

    const cleanPiAmount = Number(numericAmount.toFixed(7));
    const node = await findPioneerNodeByIdentifier(targetUid);

    if (!node) {
      return NextResponse.json(
        { success: false, error: `NODE_NOT_FOUND: Pioneer [${targetUid}] not registered.` },
        { status: 404 }
      );
    }

    if (isPioneerNodeSanctioned(node)) {
      return NextResponse.json(
        {
          success: false,
          error: "SECURITY_HALT: Node is quarantined or frozen. Remedial action required.",
        },
        { status: 403 }
      );
    }

    const currentMintedTotal = Number(node.mintedPiTotal || 0);

    if (currentMintedTotal + cleanPiAmount > LIFETIME_MINT_CAP_PI) {
      const remainingQuota = Math.max(0, LIFETIME_MINT_CAP_PI - currentMintedTotal);
      return NextResponse.json(
        {
          success: false,
          error: `CAP_EXCEEDED: Exceeds 1,000 Pi lifetime cap. Remaining quota: ${remainingQuota.toFixed(2)} Pi.`,
          remainingQuota,
        },
        { status: 422 }
      );
    }

    const mbzrOutput = Number((cleanPiAmount * PI_TO_MBZR_PEG).toFixed(7));
    const nowMs = Date.now();
    const uniqueSuffix = `${nowMs}_${randomUUID().slice(0, 8)}`;
    const canonicalUid = String(node.uid);
    const txHash = `mint_${canonicalUid}_${uniqueSuffix}`;

    const providedSig =
      typeof l1TxSignature === "string" && l1TxSignature.trim().length > 0
        ? l1TxSignature.trim()
        : `l1_mint_${canonicalUid}`;
    const uniqueTxSignature = `${providedSig}_${uniqueSuffix}`;

    const result = await prisma.$transaction(async (tx: any) => {
      const freshNode = await tx.pioneerNode.findUnique({
        where: { id: node.id },
      });

      if (!freshNode) {
        throw new Error("NODE_NOT_FOUND");
      }

      const freshMinted = Number(freshNode.mintedPiTotal || 0);
      if (freshMinted + cleanPiAmount > LIFETIME_MINT_CAP_PI) {
        throw new Error("CAP_EXCEEDED");
      }

      const nextMbzr = normalizeMbzrBalanceFields(
        Number(freshNode.mbzrBalance ?? 0) + mbzrOutput
      );

      const updatedNode = await tx.pioneerNode.update({
        where: { id: node.id },
        data: {
          mintedPiTotal: Number((freshMinted + cleanPiAmount).toFixed(7)),
          mbzrBalance: nextMbzr.mbzrBalance,
          mbzrBalanceSubunits: nextMbzr.mbzrBalanceSubunits,
          mbzrBalanceFormatted: nextMbzr.mbzrBalanceFormatted,
          lastActivityTimestamp: new Date(nowMs),
        },
      });

      const ledgerEntry = await tx.meshLedger.create({
        data: {
          walletId: canonicalUid,
          txHash,
          txSignature: uniqueTxSignature,
          fromUid: "MINT_TREASURY_VAULT",
          toUid: canonicalUid,
          amount: cleanPiAmount,
          piAmount: cleanPiAmount,
          mbzrAmount: mbzrOutput,
          txType: "GENESIS_MINT",
          description: `Fixed 1:1,000 peg conversion: ${cleanPiAmount} Test-Pi -> ${mbzrOutput} mBZR`,
          status: "CONFIRMED",
          timestamp: new Date(nowMs),
        },
      });

      return { updatedNode, ledgerEntry };
    });

    const pioneerBalances = toPioneerBalanceSnapshot(result.updatedNode);

    return NextResponse.json({
      success: true,
      message: "mBZR successfully minted to pioneer node balance.",
      txHash,
      txSignature: uniqueTxSignature,
      pioneerBalances,
      telemetry: {
        pioneerUid: canonicalUid,
        pegRatio: PI_TO_MBZR_PEG,
        mintedPi: cleanPiAmount,
        newlyMintedMbzr: mbzrOutput,
        newMintedTotal: pioneerBalances.mintedPiTotal,
        newMbzrBalance: pioneerBalances.mbzrBalance,
        newMbzrBalanceSubunits: pioneerBalances.mbzrBalanceSubunits,
        newMbzrBalanceFormatted: pioneerBalances.mbzrBalanceFormatted,
        dormancyPiBalance: pioneerBalances.dormancyPiBalance,
        stakedPi: pioneerBalances.stakedPi,
        remainingQuota: Number(
          Math.max(0, LIFETIME_MINT_CAP_PI - pioneerBalances.mintedPiTotal).toFixed(7)
        ),
      },
    });
  } catch (error: any) {
    if (error?.message === "CAP_EXCEEDED") {
      return NextResponse.json(
        {
          success: false,
          error: "CAP_EXCEEDED: Exceeds 1,000 Pi lifetime cap.",
        },
        { status: 422 }
      );
    }
    console.error("[API/MINT ERROR]:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to execute minting pipeline." },
      { status: 500 }
    );
  }
}
