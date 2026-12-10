import { NextRequest, NextResponse } from "next/server";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import prisma from "@/lib/prisma";
import { authorizeServerSubSection } from "@/app/lib/governance/serverRbac";
import { 
  bazaarVaultService, 
  SAC_TOKEN_CONTRACT,
  BAZAAR_VAULT_CONTRACT_ID 
} from "@/services/bazaarVaultService";
import {
  tryNormalizeEscrowSymbol,
  resolveServerSignerSecret,
} from "@/lib/soroban-config";

export const dynamic = "force-dynamic";

function resolveEscrowSymbol(rawId?: unknown): string | null {
  if (rawId === undefined || rawId === null || String(rawId).trim() === "") {
    return `ESC_${Math.floor(Math.random() * 900000 + 100000)}`;
  }
  return tryNormalizeEscrowSymbol(String(rawId));
}

async function resolveWalletAddress(db: any, candidate: unknown): Promise<string | null> {
  const cleaned = String(candidate ?? "").trim();
  if (!cleaned) return null;
  if (StrKey.isValidEd25519PublicKey(cleaned)) return cleaned;

  if (db?.pioneerNode) {
    const node = await db.pioneerNode
      .findFirst({
        where: { OR: [{ uid: cleaned }, { username: cleaned }] },
        select: { walletAddress: true },
      })
      .catch(() => null);
    const wallet = String(node?.walletAddress || "").trim();
    if (wallet && StrKey.isValidEd25519PublicKey(wallet)) return wallet;
  }

  if (db?.serviceProvider) {
    const provider = /^[0-9a-fA-F]{24}$/.test(cleaned)
      ? await db.serviceProvider
          .findUnique({ where: { id: cleaned }, select: { providerUid: true } })
          .catch(() => null)
      : await db.serviceProvider
          .findFirst({ where: { providerUid: cleaned }, select: { providerUid: true } })
          .catch(() => null);
    const providerUid = String(provider?.providerUid || "").trim();
    if (providerUid) {
      if (StrKey.isValidEd25519PublicKey(providerUid)) return providerUid;
      if (db?.pioneerNode) {
        const providerNode = await db.pioneerNode
          .findFirst({
            where: { OR: [{ uid: providerUid }, { username: providerUid }] },
            select: { walletAddress: true },
          })
          .catch(() => null);
        const wallet = String(providerNode?.walletAddress || "").trim();
        if (wallet && StrKey.isValidEd25519PublicKey(wallet)) return wallet;
      }
    }
  }

  return null;
}

export async function POST(req: NextRequest) {
  try {
    let body: any = {};
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "INVALID_JSON: Request payload is not valid JSON." },
        { status: 400 }
      );
    }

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

    const rbac = await authorizeServerSubSection(req, "ESCROW_EXECUTE", body);
    if (!rbac.ok) {
      return NextResponse.json(
        { success: false, error: rbac.error },
        { status: rbac.httpStatus }
      );
    }

    const escrowId = resolveEscrowSymbol(body.escrowId);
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
    const consumerRaw = body.consumerAddress || body.consumerUid || body.consumer || rbac.ctx.uid;
    const providerRaw = body.providerAddress || body.providerId || body.providerUid || body.provider;
    const rawAmount = body.amount ?? body.amountPi ?? body.piAmount;
    const numericAmount = Number(rawAmount);
    const timelockHours = Number(body.timelockHours || 48);

    if (!consumerRaw || !providerRaw || isNaN(numericAmount) || numericAmount <= 0) {
      return NextResponse.json(
        {
          success: false,
          error: "MISSING_FIELDS: consumer, provider, and a valid amount are required.",
          received: { escrowId, consumer: consumerRaw, provider: providerRaw, amount: rawAmount }
        },
        { status: 400 }
      );
    }

    const amountStroops = numericAmount >= 10_000 
      ? BigInt(Math.round(numericAmount))
      : BigInt(Math.round(numericAmount * 10_000_000));

    const isSandbox = process.env.NEXT_PUBLIC_PI_SANDBOX === "true" || process.env.NODE_ENV !== "production";
    const durationSecs = body.testDurationSecs
      ? BigInt(body.testDurationSecs)
      : (body.isTest || (isSandbox && timelockHours === 0))
        ? BigInt(60)
        : BigInt(timelockHours * 3600);

    const secretKey = resolveServerSignerSecret();

    if (!secretKey || !StrKey.isValidEd25519SecretSeed(secretKey)) {
      return NextResponse.json(
        { 
          success: false, 
          error: "CONFIGURATION_ERROR: Server-side relayer secret key missing or invalid in environment." 
        },
        { status: 500 }
      );
    }

    const relayerKeypair = Keypair.fromSecret(secretKey);
    const db = prisma as any;

    // Resolve distinct buyer & provider G-addresses without silently substituting the relayer/admin wallet
    const consumerAddress = await resolveWalletAddress(db, consumerRaw);
    const providerAddress = await resolveWalletAddress(db, providerRaw);

    if (!consumerAddress || !providerAddress) {
      return NextResponse.json(
        {
          success: false,
          error:
            "UNRESOLVED_WALLET_ADDRESS: Valid Stellar G-addresses are required (or bound on PioneerNode/ServiceProvider) for both consumer and provider to keep buyer escrow funds isolated.",
        },
        { status: 400 }
      );
    }

    if (consumerAddress === providerAddress) {
      return NextResponse.json(
        { success: false, error: "Consumer and provider wallet addresses must be distinct." },
        { status: 400 }
      );
    }

    console.log(`[ESCROW-LOCK] Submitting Soroban lock for ${escrowId} on ${BAZAAR_VAULT_CONTRACT_ID}...`);

    // 1. Submit on-chain via CLI Bridge / Service
    const txResponse = await bazaarVaultService.lockFunds(
      {
        escrowId,
        tokenContract: body.tokenContract || SAC_TOKEN_CONTRACT,
        consumerAddress,
        providerAddress,
        amount: amountStroops,
        durationSecs,
      },
      relayerKeypair
    );

    const txHash = (txResponse as any).hash || txResponse.txHash || `CLI_${escrowId}_${Date.now()}`;
    const expiresAtDate = new Date(Date.now() + Number(durationSecs) * 1000);

    // 2. Persist to MongoDB (Strict Schema v2.7.2 compliance)
    let dbRecord = null;
    try {
      if (db?.escrowLock) {
        let validProviderId: string | undefined;

        if (/^[0-9a-fA-F]{24}$/.test(providerRaw)) {
          const matchedById = await db.serviceProvider?.findUnique({
            where: { id: providerRaw },
          }).catch(() => null);
          if (matchedById?.id) validProviderId = matchedById.id;
        } else if (db.serviceProvider) {
          const matched = await db.serviceProvider.findFirst({
            where: { providerUid: providerRaw },
          }).catch(() => null);
          if (matched?.id) {
            validProviderId = matched.id;
          } else {
            const firstProvider = await db.serviceProvider.findFirst().catch(() => null);
            if (firstProvider?.id) validProviderId = firstProvider.id;
          }
        }

        const distinctPaymentId = `pay_${escrowId.toLowerCase()}_${Date.now()}`;

        // Schema-aligned upsert using txid and paymentId
        dbRecord = await db.escrowLock.upsert({
          where: { escrowId },
          update: {
            status: "LOCKED",
            amount: Number(amountStroops) / 10_000_000,
            timelockExpiresAt: expiresAtDate,
            txid: txHash,
            sorobanTxHash: txHash,
            contractId: BAZAAR_VAULT_CONTRACT_ID,
            updatedAt: new Date(),
          },
          create: {
            escrowId,
            consumerUid: consumerRaw,
            ...(validProviderId ? { providerId: validProviderId } : {}),
            amount: Number(amountStroops) / 10_000_000,
            token: "PI",
            status: "LOCKED",
            timelockExpiresAt: expiresAtDate,
            paymentId: distinctPaymentId,
            serviceDescription: body.description || "Project Bazaar E-Network Escrow",
            txid: txHash,
            sorobanTxHash: txHash,
            contractId: BAZAAR_VAULT_CONTRACT_ID,
          },
        });
      }
    } catch (dbErr: any) {
      console.warn("[ESCROW-LOCK] DB save warning (on-chain lock succeeded):", dbErr.message);
    }

    return NextResponse.json({
      success: true,
      message: "Escrow successfully locked on-chain (Protocol 30).",
      escrowId,
      txHash,
      consumerAddress,
      providerAddress,
      amountPi: (Number(amountStroops) / 10_000_000).toFixed(2),
      expiresAt: expiresAtDate.toISOString(),
      durationSecs: Number(durationSecs),
      dbSynced: Boolean(dbRecord),
    }, { status: 201 });

  } catch (error: any) {
    console.error("[ESCROW-LOCK-ERROR]", error);
    return NextResponse.json(
      { 
        success: false, 
        error: error.message || "Internal Server Error during escrow locking." 
      },
      { status: 500 }
    );
  }
}