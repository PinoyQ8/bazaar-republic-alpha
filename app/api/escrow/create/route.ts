// Location: app/api/escrow/create/route.ts
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyNodeExecution } from "@/lib/rbac/guard";
import { Permission } from "@/lib/rbac/permissions";
import { evaluateCheckoutRailGuard } from "@/lib/compliance/openStandardGuard";
import { normalizeEscrowSymbol, resolveVaultContractId } from "@/lib/soroban-config";
import crypto from "crypto";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      consumerUid,
      providerId,
      amount,
      paymentId,
      txid,
      itemCategory,
      merchantCountry,
      settlementRail,
      kycAnchored,
      kycCountryCode,
      serviceDescription,
      timelockHours = 48,
    } = body || {};

    if (!consumerUid || !amount) {
      return NextResponse.json(
        { error: "MISSING_REQUIRED_FIELDS", details: "consumerUid and amount are mandatory." },
        { status: 400 }
      );
    }

    // 1. RBAC Cryptographic Gate: Enforce Module 01 Clearance
    const rbac = await verifyNodeExecution(consumerUid, Permission.EXECUTE_ESCROW_LOCK);

    if (!rbac.authorized) {
      return NextResponse.json(
        {
          error: rbac.reason,
          quarantined: rbac.quarantined,
          remedialModule: rbac.remedialModule,
          remedialUrl: `/academy/module-${rbac.remedialModule || "01"}`,
        },
        { status: rbac.quarantined ? 423 : 403 }
      );
    }

    // 2. Resolve Service Provider
    const db = prisma as any;
    let targetProvider: any = null;

    if (providerId && typeof providerId === "string" && /^[0-9a-fA-F]{24}$/.test(providerId)) {
      targetProvider = await db.serviceProvider.findUnique({ where: { id: providerId } }).catch(() => null);
    }
    if (!targetProvider) {
      targetProvider = await db.serviceProvider.findFirst().catch(() => null);
    }

    if (!targetProvider) {
      return NextResponse.json(
        { error: "NO_ACTIVE_SERVICE_PROVIDER_FOUND" },
        { status: 404 }
      );
    }

    // 3. Evaluate Open Standard / KYC Rail Guard (non-blocking downgrade to NATIVE_PI_ONLY)
    const pioneerNode = db?.pioneerNode?.findUnique
      ? await db.pioneerNode.findUnique({ where: { uid: String(consumerUid) } }).catch(() => null)
      : null;

    const resolvedKycAnchored =
      typeof pioneerNode?.isKycAnchored === "boolean"
        ? pioneerNode.isKycAnchored
        : Boolean(kycAnchored);

    const resolvedKycCountry =
      pioneerNode?.kycCountryCode ?? pioneerNode?.countryCode ?? kycCountryCode ?? null;

    const resolvedCategory =
      itemCategory || targetProvider.category || "GENERAL_MERCHANDISE";

    const resolvedMerchantCountry =
      merchantCountry || targetProvider.countryCode || "KW";

    const railDecision = evaluateCheckoutRailGuard({
      isKycAnchored: resolvedKycAnchored,
      kycCountryCode: resolvedKycCountry,
      itemCategory: resolvedCategory,
      merchantCountry: resolvedMerchantCountry,
    });

    const effectiveRail =
      settlementRail === "DUAL_OUSD_PI" && railDecision.allowOusdSettlement
        ? "DUAL_OUSD_PI"
        : "NATIVE_PI_ONLY";

    // 4. Compute Deterministic Escrow Lock (PENDING_ONCHAIN until settled on Soroban)
    const escrowId = normalizeEscrowSymbol(`escrow_${crypto.randomBytes(8).toString("hex")}`);
    const timelockExpiresAt = new Date(Date.now() + Number(timelockHours) * 60 * 60 * 1000);
    const railNote =
      effectiveRail === "NATIVE_PI_ONLY" && railDecision.reasons.length > 0
        ? ` [Rail: NATIVE_PI_ONLY (${railDecision.reasons.join(", ")})]`
        : ` [Rail: ${effectiveRail}]`;

    const resolvedPaymentId =
      typeof paymentId === "string" && paymentId.trim()
        ? paymentId.trim()
        : `pay_${crypto.randomBytes(6).toString("hex")}`;
    const resolvedTxid =
      typeof txid === "string" && txid.trim()
        ? txid.trim()
        : null;

    const lock = await db.escrowLock.create({
      data: {
        escrowId,
        paymentId: resolvedPaymentId,
        ...(resolvedTxid ? { txid: resolvedTxid } : {}),
        contractId: resolveVaultContractId(),
        consumerUid,
        providerId: targetProvider.id,
        amount: parseFloat(Number(amount).toFixed(7)),
        token: "PI",
        status: "PENDING_ONCHAIN",
        timelockExpiresAt,
        serviceDescription: `${serviceDescription || "Mesh Marketplace Escrow Settlement"}${railNote}`,
      },
    });

    return NextResponse.json({
      success: true,
      escrowId: lock.escrowId,
      paymentId: lock.paymentId,
      txid: lock.txid,
      status: lock.status,
      timelockExpiresAt: lock.timelockExpiresAt,
      amount: lock.amount,
      token: lock.token,
      settlementRail: effectiveRail,
      railGuard: railDecision,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: "ESCROW_CREATION_FAILED", details: error.message },
      { status: 500 }
    );
  }
}