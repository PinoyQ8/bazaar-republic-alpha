// Location: app/api/mesh/wholesale/auto-restock/route.ts
import { NextRequest, NextResponse } from "next/server";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { prisma } from "@/lib/prisma";
import {
  bazaarVaultService,
  BAZAAR_VAULT_CONTRACT_ID,
  SAC_TOKEN_CONTRACT,
} from "@/services/bazaarVaultService";
import { resolveServerSignerSecret } from "@/lib/soroban-config";
import { authorizePosAdmin } from "@/lib/pos/staff-auth";
import { verifyWholesalePasskeyAssertion } from "@/lib/pos/wholesale-restock";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const PROTOCOL_EXIT_TARIFF_BPS = 50; // 0.5% Wholesale Melt Tariff

function safeJson(data: any, status = 200) {
  const sanitized = JSON.parse(
    JSON.stringify(data, (_, v) => (typeof v === "bigint" ? v.toString() : v))
  );
  return NextResponse.json(sanitized, { status });
}

export async function POST(req: NextRequest) {
  try {
    let body: any;
    try {
      body = await req.json();
    } catch {
      return safeJson(
        { success: false, error: "Invalid JSON payload received." },
        400
      );
    }

    const {
      retailerUid,
      supplierAddress,
      sku,
      quantity,
      totalPiAmount,
      channelTicketId,
      passkeyAssertion,
    } = body || {};

    const cleanSku = typeof sku === "string" ? sku.trim().toUpperCase() : "";
    const parsedQuantity = Number.parseInt(String(quantity ?? 0), 10);
    const requestedPi = Number(totalPiAmount);

    if (
      !retailerUid ||
      !supplierAddress ||
      !cleanSku ||
      !Number.isFinite(parsedQuantity) ||
      parsedQuantity <= 0 ||
      !Number.isFinite(requestedPi) ||
      requestedPi <= 0
    ) {
      return safeJson(
        {
          success: false,
          error:
            "Missing retailerUid, supplierAddress, sku, positive integer quantity, or valid totalPiAmount.",
        },
        400
      );
    }

    // Real server-side authorization:
    // 1. Cryptographically verified WebAuthn PasskeyCredential assertion, OR
    // 2. Authenticated OWNER/MANAGER POS session (for counter HTTP LAN tablets where WebAuthn is unavailable)
    let authMethod: "WEBAUTHN_PASSKEY" | "POS_ADMIN_SESSION" = "WEBAUTHN_PASSKEY";
    let authorizedActor = String(retailerUid).trim();

    if (passkeyAssertion) {
      const passkeyRes = await verifyWholesalePasskeyAssertion(
        req,
        passkeyAssertion
      );
      if (!passkeyRes.ok) {
        return safeJson(
          {
            success: false,
            error: passkeyRes.error,
            message:
              "BIOMETRIC_REJECTED: Server-side WebAuthn passkey verification failed.",
          },
          passkeyRes.status
        );
      }
      authorizedActor = passkeyRes.pioneerUid;
    } else {
      const admin = await authorizePosAdmin(req);
      if (!admin.ok) {
        return safeJson(
          {
            success: false,
            error: "PASSKEY_OR_MANAGER_SESSION_REQUIRED",
            message:
              "Provide a valid hardware WebAuthn passkey assertion (on HTTPS/localhost) or sign in as Store Owner/Manager.",
          },
          admin.status
        );
      }
      authMethod = "POS_ADMIN_SESSION";
      authorizedActor = admin.pioneerUid || admin.staffId || authorizedActor;
    }

    const exitTariffPi = (requestedPi * PROTOCOL_EXIT_TARIFF_BPS) / 10000;
    const netSupplierPi = requestedPi - exitTariffPi;

    const amountStroops = BigInt(Math.round(netSupplierPi * 10_000_000));
    const durationSecs = BigInt(72 * 3600);

    const sanitizedSku = cleanSku.replace(/[^a-zA-Z0-9]/g, "").slice(0, 10);
    const escrowId = `ESC_W_${sanitizedSku}_${Date.now().toString(36)}`.slice(
      0,
      32
    );

    const activeSecret = resolveServerSignerSecret();
    if (!activeSecret || !StrKey.isValidEd25519SecretSeed(activeSecret)) {
      return safeJson(
        {
          success: false,
          error: "Relayer signer key not configured in environment.",
        },
        500
      );
    }

    const relayerSigner = Keypair.fromSecret(activeSecret.trim());

    const txResponse: any = await bazaarVaultService.lockFunds(
      {
        escrowId,
        consumerAddress: relayerSigner.publicKey(),
        providerAddress: supplierAddress,
        amount: amountStroops,
        durationSecs,
        tokenContract: SAC_TOKEN_CONTRACT,
      },
      relayerSigner
    );

    const txHash =
      txResponse?.hash || txResponse?.txHash || "SETTLED_ON_CHAIN";

    try {
      const db = prisma as any;
      if (db?.escrowLock) {
        let provider = await db.serviceProvider.findFirst({
          where: {
            OR: [
              { providerUid: supplierAddress },
              { businessName: supplierAddress },
            ],
          },
        });

        if (!provider) {
          provider = await db.serviceProvider.create({
            data: {
              businessName: `Supplier (${String(supplierAddress).slice(0, 8)})`,
              category: "WHOLESALE_LOGISTICS",
              description: `Automated B2B Restock Vendor for SKU: ${cleanSku}`,
              providerUid: supplierAddress,
              sectorLocation: "Sector-02-B2B",
              mbzrRate: 1000.0,
              unitLabel: "mBZR/Pi",
              isVerified: true,
            },
          });
        }

        await db.escrowLock.create({
          data: {
            escrowId,
            consumerUid: authorizedActor,
            providerId: provider.id,
            amount: netSupplierPi,
            token: "PI",
            status: "LOCKED",
            txid: txHash,
            sorobanTxHash: txHash,
            contractId: BAZAAR_VAULT_CONTRACT_ID,
            paymentId: channelTicketId || `TICKET_${escrowId}`,
            serviceDescription: `Wholesale Auto-Restock: ${parsedQuantity}x ${cleanSku} (0.5% Melt Tariff Applied)`,
            timelockExpiresAt: new Date(Date.now() + 72 * 3600 * 1000),
            restockSku: cleanSku,
            restockQty: parsedQuantity,
          },
        });
      }
    } catch (dbErr: any) {
      console.warn("[RESTOCK_DB_SYNC_WARN]:", dbErr.message);
    }

    return safeJson(
      {
        success: true,
        protocol: "PROTOCOL-30-WHOLESALE",
        authMethod,
        escrowId,
        txHash,
        settledAmountPi: netSupplierPi,
        exitTariffPi,
        sku: cleanSku,
        quantity: parsedQuantity,
        status: "Locked",
      },
      200
    );
  } catch (err: any) {
    console.error("[AUTO_RESTOCK_API_ERROR]:", err);
    return safeJson(
      {
        success: false,
        error: err?.message || "Auto-restock transaction failed",
      },
      500
    );
  }
}
