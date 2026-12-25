// Location: app/api/escrow/create/route.ts
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyNodeExecution } from "@/lib/rbac/guard";
import { Permission } from "@/lib/rbac/permissions";
import { evaluateCheckoutRailGuard } from "@/lib/compliance/openStandardGuard";
import { normalizeEscrowSymbol, resolveVaultContractId } from "@/lib/soroban-config";
import { verifyEscrowCallerOrWorker } from "@/lib/escrow/escrowAuth";
import { notifyEscrowLifecycleEvent } from "@/lib/pi/notifications";
import {
  enforceRateLimitResponse,
  RATE_LIMIT_POLICIES,
} from "@/lib/security/rateLimit";
import crypto from "crypto";

export async function POST(req: Request) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  const rateLimited = await enforceRateLimitResponse(
    req,
    RATE_LIMIT_POLICIES.escrowCreate
  );
  if (rateLimited) return rateLimited;

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "INVALID_JSON", details: "Request body must be valid JSON." },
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
          error:
            "Supplying raw secretKey in the HTTP request body is forbidden. Configure server signer env variables instead.",
        },
        { status: 400 }
      );
    }

    // 0. Enforce authenticated caller (Pi Bearer/session) or server worker (SYNC_WORKER_SECRET / HMAC)
    const authRes = await verifyEscrowCallerOrWorker(req, body);
    if (!authRes.ok) {
      return NextResponse.json(
        { error: authRes.error },
        { status: authRes.status }
      );
    }

    const {
      escrowId: rawEscrowId,
      consumerUid: rawConsumerUid,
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

    const requestedConsumerUid =
      typeof rawConsumerUid === "string" ? rawConsumerUid.trim() : "";

    let consumerUid = "";
    if (authRes.kind === "CALLER") {
      if (
        requestedConsumerUid &&
        requestedConsumerUid !== authRes.caller.uid &&
        !authRes.caller.isSteward
      ) {
        return NextResponse.json(
          {
            error: "UNAUTHORIZED_CONSUMER_UID",
            details:
              "Authenticated caller UID does not match consumerUid. Only a Founding Elder/Steward or server worker may create escrows for another Pioneer.",
          },
          { status: 403 }
        );
      }
      consumerUid =
        authRes.caller.isSteward && requestedConsumerUid
          ? requestedConsumerUid
          : authRes.caller.uid;
    } else {
      consumerUid = requestedConsumerUid;
    }

    const numericAmount = Number(amount);
    if (!consumerUid || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      return NextResponse.json(
        {
          error: "MISSING_REQUIRED_FIELDS",
          details: "consumerUid and a positive numeric amount are mandatory.",
        },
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

    // 2. Resolve Service Provider (by ObjectId, providerUid, or fallback active provider)
    const db = prisma as any;
    let targetProvider: any = null;

    if (providerId && typeof providerId === "string" && /^[0-9a-fA-F]{24}$/.test(providerId)) {
      targetProvider = await db.serviceProvider.findUnique({ where: { id: providerId } }).catch(() => null);
    }
    if (!targetProvider && typeof providerId === "string" && providerId.trim()) {
      targetProvider = await db.serviceProvider
        .findFirst({ where: { providerUid: providerId.trim() } })
        .catch(() => null);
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

    // 4. Preserve caller-supplied escrowId or generate a deterministic symbol (never fabricate fake payment/tx IDs)
    const cleanRequestedEscrowId =
      typeof rawEscrowId === "string" && rawEscrowId.trim()
        ? normalizeEscrowSymbol(rawEscrowId.trim())
        : null;
    const escrowId =
      cleanRequestedEscrowId ||
      normalizeEscrowSymbol(`ESC_${crypto.randomBytes(6).toString("hex").toUpperCase()}`);
    const timelockExpiresAt = new Date(Date.now() + Number(timelockHours) * 60 * 60 * 1000);
    const railNote =
      effectiveRail === "NATIVE_PI_ONLY" && railDecision.reasons.length > 0
        ? ` [Rail: NATIVE_PI_ONLY (${railDecision.reasons.join(", ")})]`
        : ` [Rail: ${effectiveRail}]`;

    const resolvedPaymentId =
      typeof paymentId === "string" && paymentId.trim()
        ? paymentId.trim()
        : null;
    const resolvedTxid =
      typeof txid === "string" && txid.trim()
        ? txid.trim()
        : null;

    // If a confirmed Pi paymentId + on-chain txid were already verified via /api/payments/complete,
    // record the escrow directly as LOCKED so Buyer delivery confirmation & Dispute flows activate immediately.
    const initialStatus =
      resolvedPaymentId && resolvedTxid ? "LOCKED" : "PENDING_ONCHAIN";

    // Idempotent check: if this confirmed paymentId/txid already created an EscrowLock, return it without overwriting
    if (resolvedPaymentId || resolvedTxid) {
      const existingByPayment = await db.escrowLock
        .findFirst({
          where: {
            OR: [
              ...(resolvedPaymentId ? [{ paymentId: resolvedPaymentId }] : []),
              ...(resolvedTxid ? [{ txid: resolvedTxid }] : []),
              { escrowId },
            ],
          },
        })
        .catch(() => null);

      if (existingByPayment) {
        return NextResponse.json({
          success: true,
          idempotentReplay: true,
          escrowId: existingByPayment.escrowId,
          paymentId: existingByPayment.paymentId,
          txid: existingByPayment.txid,
          status: existingByPayment.status,
          timelockExpiresAt: existingByPayment.timelockExpiresAt,
          amount: existingByPayment.amount,
          token: existingByPayment.token,
          settlementRail: effectiveRail,
          railGuard: railDecision,
        });
      }
    }

    const lock = await db.escrowLock.create({
      data: {
        escrowId,
        ...(resolvedPaymentId ? { paymentId: resolvedPaymentId } : {}),
        ...(resolvedTxid ? { txid: resolvedTxid } : {}),
        contractId: resolveVaultContractId() || null,
        consumerUid,
        providerId: targetProvider.id,
        amount: parseFloat(Number(amount).toFixed(7)),
        token: "PI",
        status: initialStatus,
        timelockExpiresAt,
        serviceDescription: `${serviceDescription || "Mesh Marketplace Escrow Settlement"}${railNote}`,
      },
    });

    if (initialStatus === "LOCKED") {
      void notifyEscrowLifecycleEvent({
        event: "ORDER_LOCKED",
        escrowId: lock.escrowId,
        amountPi: Number(lock.amount),
        recipientCandidates: [targetProvider.providerUid, targetProvider.id],
        excludeUid: consumerUid,
        subroute: "/mesh/node",
        reqHeaders: req.headers,
      });
    }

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