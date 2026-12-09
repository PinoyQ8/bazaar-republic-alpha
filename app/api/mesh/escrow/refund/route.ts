// Location: app/api/mesh/escrow/refund/route.ts
import { NextResponse } from "next/server";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { prisma } from "@/lib/prisma";
import { resolveServerRbacByUid } from "@/app/lib/governance/serverRbac";
import { bazaarVaultService } from "@/services/bazaarVaultService";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const escrowId = String(body?.escrowId || "").trim();
    const initiatorUid = String(body?.initiatorUid || "").trim();
    const reason = String(body?.reason || "48h timelock refund requested").trim();

    if (!escrowId || !initiatorUid) {
      return NextResponse.json(
        { success: false, error: "Missing required parameters." },
        { status: 400 }
      );
    }

    const rbac = await resolveServerRbacByUid(initiatorUid);
    if (!rbac || rbac.isFrozen) {
      return NextResponse.json(
        { success: false, error: "UNAUTHORIZED_OR_FROZEN: Active non-frozen account required." },
        { status: 403 }
      );
    }

    const lock = await prisma.escrowLock.findUnique({
      where: { escrowId },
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

    const isOwner = lock.consumerUid === rbac.uid || lock.consumerUid === initiatorUid;
    if (!isOwner && !rbac.isFounder && rbac.tier < 5) {
      return NextResponse.json(
        { success: false, error: "FORBIDDEN: Only the buyer or Founding Elder may initiate refund." },
        { status: 403 }
      );
    }

    if (
      lock.timelockExpiresAt &&
      Date.now() < new Date(lock.timelockExpiresAt).getTime() &&
      !rbac.isFounder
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
    const rawSecret = (
      process.env.STELLAR_DEPLOYER_SECRET ||
      process.env.OPERATOR_STELLAR_SECRET ||
      process.env.STELLAR_VAULT_SEED ||
      ""
    )
      .replace(/["'\r\n]/g, "")
      .trim();

    if (rawSecret && StrKey.isValidEd25519SecretSeed(rawSecret)) {
      try {
        const signer = Keypair.fromSecret(rawSecret);
        const callerAddr = StrKey.isValidEd25519PublicKey(lock.consumerUid)
          ? lock.consumerUid
          : signer.publicKey();
        const chainRes: any = await bazaarVaultService.refundFunds(
          escrowId,
          callerAddr,
          signer
        );
        onChainTxHash = chainRes?.hash || chainRes?.txHash || null;
      } catch (chainErr: any) {
        console.warn("[MESH_REFUND_CHAIN_WARN]:", chainErr?.message || chainErr);
      }
    }

    const refundTx = await prisma.$transaction([
      prisma.escrowLock.update({
        where: { escrowId },
        data: {
          status: "REFUNDED",
          ...(onChainTxHash ? { sorobanTxHash: onChainTxHash } : {}),
          updatedAt: new Date(),
        },
      }),
      prisma.auditLog.create({
        data: {
          action: "ESCROW_REFUND",
          nodeId: rbac.uid,
          payload: JSON.stringify({
            escrowId,
            reason,
            onChainTxHash,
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