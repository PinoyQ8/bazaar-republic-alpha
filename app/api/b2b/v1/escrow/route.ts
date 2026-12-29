// Location: app/api/b2b/v1/escrow/route.ts
// Multi-Tenant B2B Partner Escrow-as-a-Service Gateway for External Pi Network Apps.
//
// POST /api/b2b/v1/escrow
//   -> Creates (or idempotently retrieves) a tenant-isolated 48h Pi Escrow in either
//      `HOSTED_HANDOFF` (Bazaar QR/deep-link U2A lock) or `ARBITRATION_ONLY` (zero cross-app custody) mode,
//      anchoring buyer & seller via Pi `G...` public keys / `@username` handles.
// GET  /api/b2b/v1/escrow?escrowId=... | ?partnerOrderId=...
//   -> Reads live escrow & 48h timelock status strictly isolated to the authenticated Partner App tenant.

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { recordEscrowAuditLog } from "@/lib/escrow/escrowAuth";
import { evaluateEscrowTimelockAction } from "@/lib/escrow/timelockEngine";
import { evaluateCountryAdaptiveTax } from "@/lib/fiscal/countryAdaptiveTaxEngine";
import { isAllowedAlertWebhookUrl } from "@/lib/observability/alerts";
import { resolveMeshNetwork } from "@/lib/pi/paymentEnv";
import {
  enforceRateLimitResponse,
  RATE_LIMIT_POLICIES,
} from "@/lib/security/rateLimit";
import {
  assertPartnerOwnsEscrow,
  buildScopedB2bEscrowId,
  dispatchB2bPartnerWebhook,
  validateB2bCustodyAndAmount,
  validateB2bEscrowParties,
  verifyB2bPartnerRequest,
  type B2bEscrowCustodyMode,
  type CrossAppPartyInput,
} from "@/lib/b2b/partnerEscrowGateway";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function resolveAppOrigin(req: NextRequest): string {
  const proto = (req.headers.get("x-forwarded-proto") || "https").split(",")[0].trim();
  const host = (
    req.headers.get("x-forwarded-host") ||
    req.headers.get("host") ||
    "bazaardao6650.pinet.com"
  )
    .split(",")[0]
    .trim();
  return `${proto}://${host}`;
}

export async function GET(req: NextRequest) {
  const throttled = await enforceRateLimitResponse(
    req,
    RATE_LIMIT_POLICIES.b2bEscrowRead
  );
  if (throttled) return throttled;

  const auth = verifyB2bPartnerRequest({
    headers: req.headers,
    method: "GET",
    pathname: req.nextUrl.pathname,
    rawBody: "",
  });
  if (!auth.ok) {
    return NextResponse.json(
      { success: false, code: auth.code, error: auth.error },
      { status: auth.status }
    );
  }

  const sp = req.nextUrl.searchParams;
  const rawEscrowId = (sp.get("escrowId") || "").trim();
  const rawPartnerOrderId = (sp.get("partnerOrderId") || "").trim();

  if (!rawEscrowId && !rawPartnerOrderId) {
    return NextResponse.json(
      {
        success: false,
        code: "MISSING_LOOKUP_IDENTIFIER",
        error: "Provide either escrowId or partnerOrderId query parameter.",
      },
      { status: 400 }
    );
  }

  const targetEscrowId = rawEscrowId
    ? rawEscrowId
    : buildScopedB2bEscrowId(auth.partner.partnerId, rawPartnerOrderId);

  const db = prisma as any;
  const escrow = db?.escrowLock?.findUnique
    ? await db.escrowLock.findUnique({
        where: { escrowId: targetEscrowId },
        include: { dispute: true },
      })
    : null;

  const ownership = assertPartnerOwnsEscrow(auth.partner.partnerId, escrow);
  if (!ownership.ok) {
    return NextResponse.json(
      { success: false, code: ownership.code, error: ownership.error },
      { status: ownership.status }
    );
  }

  const deliveryLogs: any[] = db?.auditLog?.findMany
    ? await db.auditLog
        .findMany({
          where: { action: "ESCROW_SELLER_DELIVERED" },
          orderBy: { timestamp: "desc" },
          take: 50,
        })
        .catch(() => [])
    : [];

  let sellerDeliveredAt: Date | null = null;
  for (const log of deliveryLogs) {
    try {
      const parsed = JSON.parse(String(log.payload || "{}"));
      if (parsed?.escrowId === escrow.escrowId) {
        sellerDeliveredAt =
          log.timestamp instanceof Date ? log.timestamp : new Date(log.timestamp);
        break;
      }
    } catch {
      // Ignore malformed historical log payload
    }
  }

  const timelock = evaluateEscrowTimelockAction({
    escrowId: escrow.escrowId,
    status: escrow.status,
    hasActiveDispute: Boolean(escrow.dispute),
    timelockExpiresAt: escrow.timelockExpiresAt,
    sellerDeliveredAt,
  });

  return NextResponse.json({
    success: true,
    partnerId: auth.partner.partnerId,
    escrow: {
      escrowId: escrow.escrowId,
      partnerOrderId: escrow.partnerOrderId ?? null,
      custodyMode: escrow.custodyMode ?? "ARBITRATION_ONLY",
      status: escrow.status,
      amountPi: escrow.amount,
      token: escrow.token,
      txid: escrow.txid ?? null,
      buyerWalletAddress: escrow.buyerWalletAddress ?? null,
      sellerWalletAddress: escrow.sellerWalletAddress ?? null,
      timelockExpiresAt: escrow.timelockExpiresAt,
      sellerDeliveredAt,
      timelockDecision: timelock.decision,
      remainingInspectionMs: timelock.remainingMs,
      dispute: escrow.dispute
        ? {
            status: escrow.dispute.status,
            votesForConsumer: escrow.dispute.votesForConsumer,
            votesForMerchant: escrow.dispute.votesForMerchant,
            reason: escrow.dispute.reason,
          }
        : null,
    },
  });
}

export async function POST(req: NextRequest) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  const throttled = await enforceRateLimitResponse(
    req,
    RATE_LIMIT_POLICIES.b2bEscrowCreate
  );
  if (throttled) return throttled;

  const rawBody = await req.text();
  const auth = verifyB2bPartnerRequest({
    headers: req.headers,
    method: "POST",
    pathname: req.nextUrl.pathname,
    rawBody,
  });
  if (!auth.ok) {
    return NextResponse.json(
      { success: false, code: auth.code, error: auth.error },
      { status: auth.status }
    );
  }

  let body: Record<string, any> | null = null;
  try {
    const parsed = JSON.parse(rawBody || "{}");
    body = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    body = null;
  }

  if (!body) {
    return NextResponse.json(
      { success: false, code: "INVALID_JSON", error: "Request body must be a JSON object." },
      { status: 400 }
    );
  }

  if (body.secretKey !== undefined && body.secretKey !== null && String(body.secretKey).trim() !== "") {
    return NextResponse.json(
      {
        success: false,
        code: "FORBIDDEN_BODY_SECRET_KEY",
        error: "Supplying raw secretKey in HTTP request bodies is strictly forbidden.",
      },
      { status: 400 }
    );
  }

  const partnerOrderId = String(body.partnerOrderId || "").trim();
  if (!partnerOrderId || partnerOrderId.length > 64) {
    return NextResponse.json(
      {
        success: false,
        code: "INVALID_PARTNER_ORDER_ID",
        error: "partnerOrderId is required (1..64 characters).",
      },
      { status: 400 }
    );
  }

  const custodyMode: B2bEscrowCustodyMode =
    body.custodyMode === "HOSTED_HANDOFF" ? "HOSTED_HANDOFF" : "ARBITRATION_ONLY";

  const network = resolveMeshNetwork({
    hostOrOrigin:
      req.headers.get("x-forwarded-host") ||
      req.headers.get("host") ||
      req.headers.get("origin") ||
      req.url,
  });

  const partiesRes = validateB2bEscrowParties({
    partnerId: auth.partner.partnerId,
    buyer: body.buyer as CrossAppPartyInput | undefined,
    seller: body.seller as CrossAppPartyInput | undefined,
    custodyMode,
  });
  if (!partiesRes.ok) {
    return NextResponse.json(
      { success: false, code: partiesRes.code, error: partiesRes.error },
      { status: 400 }
    );
  }

  const custodyCheck = validateB2bCustodyAndAmount({
    partner: auth.partner,
    custodyMode,
    amountPi: Number(body.amountPi ?? body.amount),
    network,
    txid: typeof body.txid === "string" ? body.txid : null,
  });
  if (!custodyCheck.ok) {
    return NextResponse.json(
      { success: false, code: custodyCheck.code, error: custodyCheck.error },
      { status: custodyCheck.status }
    );
  }

  const webhookOverride =
    typeof body.webhookUrl === "string" && body.webhookUrl.trim()
      ? body.webhookUrl.trim()
      : null;
  if (webhookOverride && !isAllowedAlertWebhookUrl(webhookOverride)) {
    return NextResponse.json(
      {
        success: false,
        code: "WEBHOOK_URL_SSRF_BLOCKED",
        error: "webhookUrl must be a public HTTPS endpoint (private/loopback IPs blocked).",
      },
      { status: 400 }
    );
  }

  const escrowId = buildScopedB2bEscrowId(auth.partner.partnerId, partnerOrderId);
  const db = prisma as any;

  // Idempotent order check within the same Partner Tenant
  const existing = db?.escrowLock?.findUnique
    ? await db.escrowLock.findUnique({ where: { escrowId } })
    : null;
  if (existing) {
    const owns = assertPartnerOwnsEscrow(auth.partner.partnerId, existing);
    if (!owns.ok) {
      return NextResponse.json(
        { success: false, code: owns.code, error: owns.error },
        { status: owns.status }
      );
    }
    return NextResponse.json({
      success: true,
      idempotentReplay: true,
      partnerId: auth.partner.partnerId,
      escrowId: existing.escrowId,
      partnerOrderId: existing.partnerOrderId ?? partnerOrderId,
      custodyMode: existing.custodyMode ?? custodyMode,
      status: existing.status,
      amountPi: existing.amount,
      timelockExpiresAt: existing.timelockExpiresAt,
    });
  }

  const timelockHours = Math.max(
    1,
    Math.min(168, Number(body.timelockHours ?? 48) || 48)
  );
  const timelockExpiresAt = new Date(Date.now() + timelockHours * 3_600_000);
  const initialStatus =
    custodyMode === "ARBITRATION_ONLY" ? "LOCKED" : "PENDING_ONCHAIN";
  const cleanTxid =
    custodyMode === "ARBITRATION_ONLY" ? String(body.txid).trim() : null;
  const description = String(
    body.description || `B2B Order ${partnerOrderId} (${auth.partner.name})`
  )
    .trim()
    .slice(0, 240);

  const fiscalQuote =
    typeof body.merchantCountry === "string" && body.merchantCountry.trim()
      ? evaluateCountryAdaptiveTax({
          amountPi: custodyCheck.amountPi,
          merchantCountry: body.merchantCountry,
          buyerCountry:
            typeof body.buyerCountry === "string" ? body.buyerCountry : undefined,
          category:
            typeof body.itemCategory === "string"
              ? (body.itemCategory as any)
              : "DIGITAL_SERVICES",
        })
      : null;

  const created = await db.escrowLock.create({
    data: {
      escrowId,
      consumerUid: partiesRes.buyer.canonicalConsumerKey,
      amount: custodyCheck.amountPi,
      token: "PI",
      status: initialStatus,
      txid: cleanTxid,
      timelockExpiresAt,
      serviceDescription: description,
      partnerAppId: auth.partner.partnerId,
      partnerOrderId,
      buyerWalletAddress: partiesRes.buyer.walletAddress,
      sellerWalletAddress: partiesRes.seller.walletAddress,
      partnerWebhookUrl: webhookOverride ?? auth.partner.defaultWebhookUrl,
      custodyMode,
    },
  });

  await recordEscrowAuditLog({
    action: "B2B_ESCROW_CREATED",
    nodeId: `B2B_${auth.partner.partnerId.toUpperCase()}`,
    payload: {
      escrowId,
      partnerId: auth.partner.partnerId,
      partnerOrderId,
      custodyMode,
      network,
      amountPi: custodyCheck.amountPi,
      buyerWallet: partiesRes.buyer.walletAddress,
      sellerWallet: partiesRes.seller.walletAddress,
    },
  });

  const hostedHandoffUrl =
    custodyMode === "HOSTED_HANDOFF"
      ? `${resolveAppOrigin(req)}/scan?escrowId=${encodeURIComponent(
          escrowId
        )}&partner=${encodeURIComponent(
          auth.partner.partnerId
        )}&amountPi=${encodeURIComponent(String(custodyCheck.amountPi))}`
      : null;

  const webhookResult = await dispatchB2bPartnerWebhook({
    partner: auth.partner,
    webhookUrlOverride: webhookOverride,
    event: "escrow.created",
    escrowId,
    data: {
      partnerOrderId,
      custodyMode,
      status: created.status,
      amountPi: custodyCheck.amountPi,
      timelockExpiresAt: created.timelockExpiresAt,
      hostedHandoffUrl,
    },
  });

  return NextResponse.json(
    {
      success: true,
      idempotentReplay: false,
      network,
      partnerId: auth.partner.partnerId,
      escrowId,
      partnerOrderId,
      custodyMode,
      status: created.status,
      amountPi: custodyCheck.amountPi,
      amountStroops: custodyCheck.amountStroops.toString(),
      timelockExpiresAt: created.timelockExpiresAt,
      hostedHandoffUrl,
      parties: {
        buyer: partiesRes.buyer,
        seller: partiesRes.seller,
      },
      fiscalQuote: fiscalQuote
        ? {
            jurisdictionCode: fiscalQuote.profile.countryCode,
            taxLabel: fiscalQuote.profile.taxAuthorityLabel,
            effectiveTaxRateBps: fiscalQuote.effectiveCountryTaxBps,
            merchantTaxReservePi:
              Number(fiscalQuote.merchantTaxReservePiStroops) / 10_000_000,
            effectiveProtocolFeeBps:
              fiscalQuote.protocolLevy.effectiveProtocolLevyBps,
          }
        : null,
      webhook: {
        dispatched: webhookResult.dispatched,
        webhookId: webhookResult.webhookId,
      },
    },
    { status: 201 }
  );
}
