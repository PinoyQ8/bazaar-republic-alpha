import { NextRequest, NextResponse } from "next/server";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import prisma from "@/lib/prisma";
import {
  bazaarVaultService,
  SAC_TOKEN_CONTRACT,
  BAZAAR_VAULT_CONTRACT_ID,
} from "@/services/bazaarVaultService";

export const dynamic = "force-dynamic";

const DEFAULT_MERCHANT_WALLET =
  "GA7UMIANNCXSZK5NQ7GCAWL3BP3GOBGVRHLSRYY5WI2KZG4SRFLZSARW";

function normalizeGAddress(candidate: unknown, fallback: string): string {
  const val = typeof candidate === "string" ? candidate.trim() : "";
  if (val.startsWith("G") && val.length === 56 && StrKey.isValidEd25519PublicKey(val)) {
    return val;
  }
  return fallback;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const targetEscrowId =
      typeof body?.escrowId === "string" && body.escrowId.trim()
        ? body.escrowId.trim().replace(/-/g, "_")
        : null;
    const limit = Math.min(Math.max(Number(body?.limit) || 10, 1), 25);

    const secretKey =
      process.env.STELLAR_DEPLOYER_SECRET || process.env.STELLAR_VAULT_SEED;
    if (!secretKey || !secretKey.trim().startsWith("S")) {
      return NextResponse.json(
        {
          success: false,
          error: "CONFIGURATION_ERROR: Missing relayer secret key.",
        },
        { status: 500 }
      );
    }

    const relayerKeypair = Keypair.fromSecret(secretKey.trim());
    const relayerPublicKey = relayerKeypair.publicKey();
    const db = prisma as any;

    if (!db?.$runCommandRaw) {
      return NextResponse.json(
        { success: false, error: "Database raw command interface unavailable." },
        { status: 500 }
      );
    }

    const matchFilter: Record<string, any> = { status: "PENDING_ONCHAIN" };
    if (targetEscrowId) {
      matchFilter.escrowId = targetEscrowId;
    }

    const rawRes: any = await db.$runCommandRaw({
      aggregate: "EscrowLock",
      pipeline: [
        { $match: matchFilter },
        { $sort: { createdAt: 1 } },
        { $limit: limit },
      ],
      cursor: {},
    });

    const pendingDocs: any[] = rawRes?.cursor?.firstBatch || [];
    if (pendingDocs.length === 0) {
      return NextResponse.json(
        {
          success: true,
          sweptCount: 0,
          message: "No PENDING_ONCHAIN escrows awaiting settlement.",
          results: [],
        },
        { status: 200 }
      );
    }

    const results: Array<Record<string, any>> = [];

    for (const doc of pendingDocs) {
      const escrowId = String(doc.escrowId || "").replace(/-/g, "_");
      if (!escrowId) continue;

      try {
        // Skip if already present on-chain
        const existingOnChain = await bazaarVaultService
          .getVault(escrowId)
          .catch(() => null);

        if (existingOnChain) {
          const onChainStatus =
            String(existingOnChain.status || "LOCKED").toUpperCase();
          await db.$runCommandRaw({
            update: "EscrowLock",
            updates: [
              {
                q: { escrowId },
                u: {
                  $set: {
                    status: onChainStatus,
                    contractId: BAZAAR_VAULT_CONTRACT_ID,
                    updatedAt: new Date(),
                  },
                },
              },
            ],
          });
          results.push({
            escrowId,
            status: onChainStatus,
            source: "ALREADY_ON_CHAIN",
          });
          continue;
        }

        const amountPi = Number(doc.amountPi ?? doc.amount ?? 0);
        const amountStroops = BigInt(Math.round(amountPi * 10_000_000));
        if (amountStroops <= 0n) {
          results.push({
            escrowId,
            status: "SKIPPED",
            reason: "Zero or negative collateral amount",
          });
          continue;
        }

        const expRaw = doc.timelockExpiresAt?.$date || doc.timelockExpiresAt;
        const remainingSecs = expRaw
          ? Math.floor((new Date(expRaw).getTime() - Date.now()) / 1000)
          : 172800;

        if (remainingSecs <= 60) {
          await db.$runCommandRaw({
            update: "EscrowLock",
            updates: [
              {
                q: { escrowId },
                u: {
                  $set: {
                    status: "EXPIRED",
                    updatedAt: new Date(),
                  },
                },
              },
            ],
          });
          results.push({
            escrowId,
            status: "EXPIRED",
            reason: "Timelock window elapsed while offline; marked EXPIRED in DB",
          });
          continue;
        }

        const consumerAddress = normalizeGAddress(
          doc.consumerUid,
          relayerPublicKey
        );
        const providerAddress = normalizeGAddress(
          doc.providerId?.$oid || doc.providerId,
          DEFAULT_MERCHANT_WALLET
        );

        const txResponse = await bazaarVaultService.lockFunds(
          {
            escrowId,
            tokenContract: SAC_TOKEN_CONTRACT,
            consumerAddress,
            providerAddress,
            amount: amountStroops,
            durationSecs: BigInt(remainingSecs),
          },
          relayerKeypair,
          relayerPublicKey
        );

        const txHash =
          (txResponse as any)?.hash ||
          (txResponse as any)?.txHash ||
          "CONFIRMED_ON_CHAIN";

        await db.$runCommandRaw({
          update: "EscrowLock",
          updates: [
            {
              q: { escrowId },
              u: {
                $set: {
                  status: "LOCKED",
                  sorobanTxHash: txHash,
                  contractId: BAZAAR_VAULT_CONTRACT_ID,
                  updatedAt: new Date(),
                },
              },
            },
          ],
        });

        results.push({
          escrowId,
          status: "LOCKED",
          amountPi,
          txHash,
        });
      } catch (itemErr: any) {
        results.push({
          escrowId,
          status: "RETRY_QUEUED",
          error: itemErr?.message || "Transient RPC failure",
        });
      }
    }

    const lockedCount = results.filter((r) => r.status === "LOCKED").length;
    return NextResponse.json(
      {
        success: true,
        sweptCount: lockedCount,
        totalInspected: pendingDocs.length,
        results,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error("[VAULT-SWEEP-ERROR]", error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || "Failed to execute PENDING_ONCHAIN sweep.",
      },
      { status: 500 }
    );
  }
}

