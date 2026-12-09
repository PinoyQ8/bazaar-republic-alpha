import { NextRequest, NextResponse } from "next/server";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { prisma } from "@/lib/prisma";
import { bazaarVaultService } from "@/services/bazaarVaultService";
import { resolveServerRbacContext } from "@/app/lib/governance/serverRbac";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const escrowId =
      typeof body?.escrowId === "string" ? body.escrowId.trim() : "";
    const rawInitiator =
      typeof body?.initiatorAddress === "string"
        ? body.initiatorAddress.trim()
        : typeof body?.consumerAddress === "string"
        ? body.consumerAddress.trim()
        : "";

    if (!escrowId) {
      return NextResponse.json(
        { success: false, error: "MISSING_ESCROW_ID: escrowId is required." },
        { status: 400 }
      );
    }

    const rbacCtx = await resolveServerRbacContext(req, body);
    if (rbacCtx?.isFrozen) {
      return NextResponse.json(
        { success: false, error: "FROZEN_ACCOUNT: Frozen or suspended accounts cannot trigger escrow refunds." },
        { status: 403 }
      );
    }

    const rawSecret = (
      process.env.STELLAR_DEPLOYER_SECRET ||
      process.env.OPERATOR_STELLAR_SECRET ||
      process.env.STELLAR_VAULT_SEED ||
      ""
    )
      .replace(/["'\r\n]/g, "")
      .trim();

    if (!rawSecret || !StrKey.isValidEd25519SecretSeed(rawSecret)) {
      console.error("[REFUND_ERROR] Server signer secret is missing or invalid.");
      return NextResponse.json(
        { success: false, error: "SERVER_SIGNER_NOT_CONFIGURED" },
        { status: 500 }
      );
    }

    const signer = Keypair.fromSecret(rawSecret);

    const initiatorAddress =
      rawInitiator && StrKey.isValidEd25519PublicKey(rawInitiator)
        ? rawInitiator
        : signer.publicKey();

    const db = prisma as any;
    if (db?.escrowLock) {
      const existing = await db.escrowLock
        .findFirst({ where: { escrowId } })
        .catch(() => null);

      if (existing) {
        const statusUpper = String(existing.status || "").toUpperCase();
        if (statusUpper === "REFUNDED") {
          return NextResponse.json({
            success: true,
            alreadyRefunded: true,
            escrowId,
            asset: "PI",
            txHash: existing.sorobanTxHash || existing.txid || "ALREADY_REFUNDED",
            status: "REFUNDED",
          });
        }
        if (statusUpper === "RELEASED" || statusUpper === "DISPUTED") {
          return NextResponse.json(
            {
              success: false,
              error: `ESCROW_STATE_BLOCKED: Cannot refund escrow in status '${statusUpper}'.`,
            },
            { status: 409 }
          );
        }
        if (
          existing.timelockExpiresAt &&
          Date.now() < new Date(existing.timelockExpiresAt).getTime()
        ) {
          return NextResponse.json(
            {
              success: false,
              error: `TIMELOCK_ACTIVE: 48-hour hold expires at ${new Date(
                existing.timelockExpiresAt
              ).toISOString()}.`,
            },
            { status: 409 }
          );
        }
      }
    }

    const txResult: any = await bazaarVaultService.refundFunds(
      escrowId,
      initiatorAddress,
      signer
    );

    const txHash = txResult?.hash || txResult?.txHash || "SETTLED_ON_CHAIN";

    if (db?.escrowLock) {
      await db.escrowLock
        .updateMany({
          where: { escrowId },
          data: {
            status: "REFUNDED",
            sorobanTxHash: txHash,
            updatedAt: new Date(),
          },
        })
        .catch((dbErr: any) =>
          console.warn("[REFUND_DB_UPDATE_WARN]", dbErr?.message || dbErr)
        );
    }

    return NextResponse.json({
      success: true,
      escrowId,
      asset: "PI",
      txHash,
      status: txResult?.status || "REFUNDED",
    });
  } catch (err: any) {
    console.error("[REFUND_ERROR]", err);
    return NextResponse.json(
      { success: false, error: err?.message || "Refund failed" },
      { status: 500 }
    );
  }
}