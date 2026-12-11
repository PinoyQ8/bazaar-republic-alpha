// Location: app/api/mesh/escrow/refund/route.ts
import { NextRequest, NextResponse } from "next/server";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { prisma } from "@/lib/prisma";
import {
  bazaarVaultService,
  BAZAAR_VAULT_CONTRACT_ID,
} from "@/services/bazaarVaultService";
import {
  tryNormalizeEscrowSymbol,
  resolveServerSignerSecret,
} from "@/lib/soroban-config";
import {
  verifyEscrowCaller,
  isBuyerOrSteward,
} from "@/lib/escrow/escrowAuth";
import { isTimelockActive, isValidSorobanAddress } from "@/lib/protocol30";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    if (
      body?.secretKey !== undefined &&
      body?.secretKey !== null &&
      String(body.secretKey).trim() !== ""
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Supplying raw secretKey in the HTTP request body is forbidden. Configure server signer env variables instead.",
        },
        { status: 400 }
      );
    }

    const rawEscrowId = String(body?.escrowId || "").trim();
    const reason = String(body?.reason || "48h timelock refund requested")
      .trim()
      .slice(0, 240);

    if (!rawEscrowId) {
      return NextResponse.json(
        { success: false, error: "Missing required escrowId parameter." },
        { status: 400 }
      );
    }

    const escrowId = tryNormalizeEscrowSymbol(rawEscrowId);
    if (!escrowId) {
      return NextResponse.json(
        {
          success: false,
          error:
            "INVALID_ESCROW_ID: escrowId must be a valid Soroban Symbol (1-32 chars matching [a-zA-Z0-9_]+).",
        },
        { status: 400 }
      );
    }

    // 1. Verify authenticated, non-frozen/non-quarantined caller
    const authRes = await verifyEscrowCaller(req, body);
    if (!authRes.ok) {
      return NextResponse.json(
        { success: false, error: authRes.error },
        { status: authRes.status }
      );
    }
    const { caller } = authRes;

    const matchIds = Array.from(new Set([escrowId, rawEscrowId]));
    const lock = await prisma.escrowLock.findFirst({
      where: { escrowId: { in: matchIds } },
    });

    if (!lock || lock.status !== "LOCKED") {
      return NextResponse.json(
        {
          success: false,
          error: `Invalid escrow state for refund (${lock?.status || "NOT_FOUND"}).`,
        },
        { status: 409 }
      );
    }

    const liveVault = await bazaarVaultService
      .getVault(escrowId)
      .catch(() => null);

    const authorized = isBuyerOrSteward(caller, {
      dbConsumerUid: lock.consumerUid,
      onChainConsumer: liveVault?.consumer ?? null,
    });
    if (!authorized) {
      return NextResponse.json(
        {
          success: false,
          error:
            "FORBIDDEN: Only the buyer or a Founding Elder may initiate refund.",
        },
        { status: 403 }
      );
    }

    if (
      lock.timelockExpiresAt &&
      Date.now() < new Date(lock.timelockExpiresAt).getTime()
    ) {
      return NextResponse.json(
        {
          success: false,
          error: `TIMELOCK_ACTIVE: Refund unlocks after ${new Date(
            lock.timelockExpiresAt
          ).toISOString()}.`,
        },
        { status: 409 }
      );
    }

    let onChainTxHash: string | null = null;

    if (liveVault) {
      const onChainStatus = String(liveVault.status || "").toUpperCase();
      if (onChainStatus === "RELEASED" || onChainStatus === "DISPUTED") {
        return NextResponse.json(
          {
            success: false,
            error: `ONCHAIN_STATE_BLOCKED: Cannot refund on-chain escrow in status '${liveVault.status}'.`,
          },
          { status: 409 }
        );
      }

      if (onChainStatus === "LOCKED") {
        const onChainExpiresAt = liveVault.expires_at
          ? BigInt(liveVault.expires_at)
          : 0n;
        const timelock = isTimelockActive(onChainExpiresAt);
        if (timelock.active) {
          return NextResponse.json(
            {
              success: false,
              error: `TIMELOCK_ACTIVE: On-chain refund unlocks after ${
                timelock.expiresAtIso || onChainExpiresAt.toString()
              }.`,
            },
            { status: 409 }
          );
        }

        const rawSecret = resolveServerSignerSecret();
        if (!rawSecret || !StrKey.isValidEd25519SecretSeed(rawSecret)) {
          return NextResponse.json(
            { success: false, error: "SERVER_SIGNER_NOT_CONFIGURED" },
            { status: 503 }
          );
        }

        try {
          const signer = Keypair.fromSecret(rawSecret);
          const callerAddr = isValidSorobanAddress(liveVault.consumer)
            ? liveVault.consumer
            : isValidSorobanAddress(lock.consumerUid)
            ? lock.consumerUid
            : signer.publicKey();
          const chainRes: any = await bazaarVaultService.refundFunds(
            escrowId,
            callerAddr,
            signer
          );
          onChainTxHash = chainRes?.hash || chainRes?.txHash || null;
        } catch (chainErr: any) {
          console.error(
            "[MESH_REFUND_CHAIN_ERROR]:",
            chainErr?.message || chainErr
          );
          return NextResponse.json(
            {
              success: false,
              error: `ONCHAIN_REFUND_FAILED: ${
                chainErr?.message || "On-chain refund failed."
              }`,
            },
            { status: 502 }
          );
        }
      }
    }

    const refundTx = await prisma.$transaction([
      prisma.escrowLock.update({
        where: { id: lock.id },
        data: {
          status: "REFUNDED",
          contractId: BAZAAR_VAULT_CONTRACT_ID,
          ...(onChainTxHash
            ? { sorobanTxHash: onChainTxHash, txid: onChainTxHash }
            : {}),
          updatedAt: new Date(),
        },
      }),
      prisma.auditLog.create({
        data: {
          action: "ESCROW_REFUNDED",
          nodeId: caller.uid,
          payload: JSON.stringify({
            escrowId,
            initiatedByUid: caller.uid,
            reason,
            txHash: onChainTxHash,
            refundedAt: new Date().toISOString(),
          }),
        },
      }),
    ]);

    return NextResponse.json({
      success: true,
      message: "Escrow successfully refunded.",
      txHash: onChainTxHash,
      escrow: refundTx[0],
    });
  } catch (error: any) {
    console.error("[MESH FAULT] Escrow Refund Error:", error);
    return NextResponse.json(
      { success: false, error: "Internal refund transaction failed." },
      { status: 500 }
    );
  }
}
