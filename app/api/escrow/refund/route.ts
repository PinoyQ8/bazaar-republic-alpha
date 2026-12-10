import { NextRequest, NextResponse } from "next/server";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { prisma } from "@/lib/prisma";
import { bazaarVaultService, BAZAAR_VAULT_CONTRACT_ID } from "@/services/bazaarVaultService";
import { resolveServerRbacContext } from "@/app/lib/governance/serverRbac";
import {
  tryNormalizeEscrowSymbol,
  resolveServerSignerSecret,
} from "@/lib/soroban-config";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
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

    const rawEscrowId =
      typeof body?.escrowId === "string" ? body.escrowId.trim() : "";
    const rawInitiator =
      typeof body?.initiatorAddress === "string"
        ? body.initiatorAddress.trim()
        : typeof body?.consumerAddress === "string"
        ? body.consumerAddress.trim()
        : "";

    if (!rawEscrowId) {
      return NextResponse.json(
        { success: false, error: "MISSING_ESCROW_ID: escrowId is required." },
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

    const rbacCtx = await resolveServerRbacContext(req, body);
    if (rbacCtx?.isFrozen) {
      return NextResponse.json(
        { success: false, error: "FROZEN_ACCOUNT: Frozen or suspended accounts cannot trigger escrow refunds." },
        { status: 403 }
      );
    }

    const rawSecret = resolveServerSignerSecret();
    if (!rawSecret || !StrKey.isValidEd25519SecretSeed(rawSecret)) {
      console.error("[REFUND_ERROR] Server signer secret is missing or invalid.");
      return NextResponse.json(
        { success: false, error: "SERVER_SIGNER_NOT_CONFIGURED" },
        { status: 500 }
      );
    }

    const signer = Keypair.fromSecret(rawSecret);

    const db = prisma as any;
    const matchIds = Array.from(new Set([escrowId, rawEscrowId]));
    if (db?.escrowLock) {
      const existing = await db.escrowLock
        .findFirst({ where: { escrowId: { in: matchIds } } })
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
      }
    }

    // Authoritative on-chain state & timelock expiry verification
    const liveVault = await bazaarVaultService.getVault(escrowId);
    if (!liveVault) {
      return NextResponse.json(
        { success: false, error: `Escrow '${escrowId}' not found on-chain.` },
        { status: 404 }
      );
    }

    const onChainStatus = String(liveVault.status || "").toUpperCase();
    if (onChainStatus !== "LOCKED") {
      return NextResponse.json(
        {
          success: false,
          error: `ESCROW_STATE_BLOCKED: On-chain escrow status is '${liveVault.status}' (expected Locked).`,
        },
        { status: 409 }
      );
    }

    const onChainExpiresAt = liveVault.expires_at ? BigInt(liveVault.expires_at) : 0n;
    const nowUnix = BigInt(Math.floor(Date.now() / 1000));
    if (onChainExpiresAt > 0n && nowUnix < onChainExpiresAt) {
      return NextResponse.json(
        {
          success: false,
          error: `TIMELOCK_ACTIVE: On-chain timelock expires at ${new Date(
            Number(onChainExpiresAt) * 1000
          ).toISOString()}.`,
        },
        { status: 409 }
      );
    }

    const onChainConsumer = String(liveVault.consumer || "").trim();
    const initiatorAddress =
      rawInitiator && StrKey.isValidEd25519PublicKey(rawInitiator)
        ? rawInitiator
        : onChainConsumer && StrKey.isValidEd25519PublicKey(onChainConsumer)
        ? onChainConsumer
        : signer.publicKey();

    if (
      onChainConsumer &&
      StrKey.isValidEd25519PublicKey(onChainConsumer) &&
      initiatorAddress !== onChainConsumer &&
      initiatorAddress !== signer.publicKey()
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "UNAUTHORIZED_CALLER: Initiator address is not authorized to refund this escrow.",
        },
        { status: 403 }
      );
    }

    const txResult: any = await bazaarVaultService.refundFunds(
      escrowId,
      initiatorAddress,
      signer
    );

    const txHash = txResult?.hash || txResult?.txHash || "SETTLED_ON_CHAIN";

    let dbSynced = false;
    if (db?.escrowLock) {
      const updated = await db.escrowLock
        .updateMany({
          where: { escrowId: { in: matchIds } },
          data: {
            status: "REFUNDED",
            sorobanTxHash: txHash,
            txid: txHash,
            contractId: BAZAAR_VAULT_CONTRACT_ID,
            updatedAt: new Date(),
          },
        })
        .catch((dbErr: any) => {
          console.warn("[REFUND_DB_UPDATE_WARN]", dbErr?.message || dbErr);
          return null;
        });
      dbSynced = Boolean(updated && updated.count > 0);
    }

    return NextResponse.json({
      success: true,
      escrowId,
      asset: "PI",
      txHash,
      status: "REFUNDED",
      dbSynced,
    });
  } catch (err: any) {
    console.error("[REFUND_ERROR]", err);
    return NextResponse.json(
      { success: false, error: err?.message || "Refund failed" },
      { status: 500 }
    );
  }
}