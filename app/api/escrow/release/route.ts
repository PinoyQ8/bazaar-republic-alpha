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
    const rawCaller =
      typeof body?.callerAddress === "string"
        ? body.callerAddress.trim()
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
        { success: false, error: "FROZEN_ACCOUNT: Frozen or suspended accounts cannot release escrows." },
        { status: 403 }
      );
    }

    const rawSecret = resolveServerSignerSecret();
    if (!rawSecret || !StrKey.isValidEd25519SecretSeed(rawSecret)) {
      console.error("[RELEASE_ERROR] Server signer secret is missing or invalid.");
      return NextResponse.json(
        { success: false, error: "SERVER_SIGNER_NOT_CONFIGURED" },
        { status: 500 }
      );
    }

    const signer = Keypair.fromSecret(rawSecret);

    // Check existing DB state with a 2s fail-fast timeout to prevent duplicate releases
    const db = prisma as any;
    const matchIds = Array.from(new Set([escrowId, rawEscrowId]));
    if (db?.escrowLock) {
      try {
        const existing = await Promise.race([
          db.escrowLock.findFirst({ where: { escrowId: { in: matchIds } } }),
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error("DB_TIMEOUT")), 2000)
          ),
        ]);

        if (existing) {
          const existingStatus = String(existing.status || "").toUpperCase();
          if (existingStatus === "RELEASED") {
            return NextResponse.json({
              success: true,
              alreadyReleased: true,
              escrowId,
              asset: "PI",
              txHash: existing.sorobanTxHash || existing.txid || "ALREADY_RELEASED",
              status: "RELEASED",
            });
          }
          if (existingStatus === "DISPUTED" || existingStatus === "REFUNDED") {
            return NextResponse.json(
              {
                success: false,
                error: `ESCROW_STATE_BLOCKED: Cannot release escrow in status '${existingStatus}'.`,
              },
              { status: 409 }
            );
          }
        }
      } catch (dbCheckErr: any) {
        console.warn("[RELEASE_DB_PRECHECK_WARN]", dbCheckErr?.message || dbCheckErr);
      }
    }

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

    const onChainConsumer = String(liveVault.consumer || "").trim();
    const callerAddress =
      rawCaller && StrKey.isValidEd25519PublicKey(rawCaller)
        ? rawCaller
        : onChainConsumer && StrKey.isValidEd25519PublicKey(onChainConsumer)
        ? onChainConsumer
        : signer.publicKey();

    if (
      onChainConsumer &&
      StrKey.isValidEd25519PublicKey(onChainConsumer) &&
      callerAddress !== onChainConsumer &&
      callerAddress !== signer.publicKey()
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "UNAUTHORIZED_CALLER: Caller address does not match on-chain escrow consumer.",
        },
        { status: 403 }
      );
    }

    const txResult: any = await bazaarVaultService.releaseFunds(
      escrowId,
      callerAddress,
      signer
    );

    const txHash = txResult?.hash || txResult?.txHash || "SETTLED_ON_CHAIN";

    let dbSynced = false;
    if (db?.escrowLock) {
      const updated = await db.escrowLock
        .updateMany({
          where: { escrowId: { in: matchIds } },
          data: {
            status: "RELEASED",
            sorobanTxHash: txHash,
            txid: txHash,
            contractId: BAZAAR_VAULT_CONTRACT_ID,
            updatedAt: new Date(),
          },
        })
        .catch((e: any) => {
          console.warn("[RELEASE_DB_UPDATE_WARN]", e?.message);
          return null;
        });
      dbSynced = Boolean(updated && updated.count > 0);
    }

    return NextResponse.json({
      success: true,
      escrowId,
      asset: "PI",
      txHash,
      status: "RELEASED",
      dbSynced,
    });
  } catch (err: any) {
    console.error("[RELEASE_ERROR]", err);
    return NextResponse.json(
      { success: false, error: err?.message || "Release failed" },
      { status: 500 }
    );
  }
}