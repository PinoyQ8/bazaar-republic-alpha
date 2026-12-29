// Location: app/api/b2b/v1/escrow/transition/route.ts
// Authenticated B2B Partner Escrow Lifecycle Transitions:
//   - MARK_DELIVERED           -> Starts Buyer's 48h post-delivery inspection countdown
//   - BUYER_RELEASE            -> Finalizes RELEASED & issues signed `RELEASE_TO_SELLER` verdict
//   - OPEN_DISPUTE             -> Freezes 48h auto-release & seats 5-Elder VRF dispute jury
//   - REFUND_EXPIRED_UNDELIVERED -> Finalizes REFUNDED after timelock expiry with zero delivery

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { recordEscrowAuditLog } from "@/lib/escrow/escrowAuth";
import { evaluateEscrowTimelockAction } from "@/lib/escrow/timelockEngine";
import {
  enforceRateLimitResponse,
  RATE_LIMIT_POLICIES,
} from "@/lib/security/rateLimit";
import {
  assertPartnerOwnsEscrow,
  buildScopedB2bEscrowId,
  buildSignedB2bSettlementVerdict,
  dispatchB2bPartnerWebhook,
  verifyB2bPartnerRequest,
} from "@/lib/b2b/partnerEscrowGateway";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type B2bTransitionAction =
  | "MARK_DELIVERED"
  | "BUYER_RELEASE"
  | "OPEN_DISPUTE"
  | "REFUND_EXPIRED_UNDELIVERED";

const VALID_ACTIONS: readonly B2bTransitionAction[] = [
  "MARK_DELIVERED",
  "BUYER_RELEASE",
  "OPEN_DISPUTE",
  "REFUND_EXPIRED_UNDELIVERED",
];

const SEATED_ELDER_FALLBACK_PANEL = [
  "elder_vrf_seat_1",
  "elder_vrf_seat_2",
  "elder_vrf_seat_3",
  "elder_vrf_seat_4",
  "elder_vrf_seat_5",
];

export async function POST(req: NextRequest) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  const throttled = await enforceRateLimitResponse(
    req,
    RATE_LIMIT_POLICIES.b2bEscrowTransition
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

  const action = String(body.action || "").trim().toUpperCase() as B2bTransitionAction;
  if (!VALID_ACTIONS.includes(action)) {
    return NextResponse.json(
      {
        success: false,
        code: "INVALID_TRANSITION_ACTION",
        error: `action must be one of: ${VALID_ACTIONS.join(", ")}.`,
      },
      { status: 400 }
    );
  }

  const rawEscrowId = String(body.escrowId || "").trim();
  const rawPartnerOrderId = String(body.partnerOrderId || "").trim();
  if (!rawEscrowId && !rawPartnerOrderId) {
    return NextResponse.json(
      {
        success: false,
        code: "MISSING_ESCROW_IDENTIFIER",
        error: "Supply either escrowId or partnerOrderId.",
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

  if (escrow.status !== "LOCKED") {
    return NextResponse.json(
      {
        success: false,
        code: "ESCROW_NOT_IN_LOCKED_STATE",
        error: `Escrow '${escrow.escrowId}' is in state '${escrow.status}', expected 'LOCKED'.`,
      },
      { status: 409 }
    );
  }

  const now = new Date();
  const nodeActor = `B2B_${auth.partner.partnerId.toUpperCase()}`;

  if (action === "MARK_DELIVERED") {
    if (escrow.dispute) {
      return NextResponse.json(
        {
          success: false,
          code: "DISPUTED_ESCROW_FROZEN",
          error: "Cannot mark delivery while an active 5-Elder dispute is open.",
        },
        { status: 409 }
      );
    }

    const deliveryProof = String(body.deliveryProof || "").trim().slice(0, 200);
    await recordEscrowAuditLog({
      action: "ESCROW_SELLER_DELIVERED",
      nodeId: nodeActor,
      payload: {
        escrowId: escrow.escrowId,
        partnerId: auth.partner.partnerId,
        deliveredAt: now.toISOString(),
        deliveryProof: deliveryProof || null,
      },
    });
    await recordEscrowAuditLog({
      action: "B2B_ESCROW_DELIVERED",
      nodeId: nodeActor,
      payload: {
        escrowId: escrow.escrowId,
        partnerId: auth.partner.partnerId,
        deliveredAt: now.toISOString(),
      },
    });

    const inspectionEndsIso = new Date(now.getTime() + 48 * 3_600_000).toISOString();
    const wh = await dispatchB2bPartnerWebhook({
      partner: auth.partner,
      webhookUrlOverride: escrow.partnerWebhookUrl,
      event: "escrow.delivered",
      escrowId: escrow.escrowId,
      data: {
        partnerOrderId: escrow.partnerOrderId ?? null,
        status: "LOCKED",
        deliveredAt: now.toISOString(),
        autoReleaseEligibleAt: inspectionEndsIso,
        deliveryProof: deliveryProof || null,
      },
    });

    return NextResponse.json({
      success: true,
      escrowId: escrow.escrowId,
      action,
      status: "LOCKED",
      deliveredAt: now.toISOString(),
      autoReleaseEligibleAt: inspectionEndsIso,
      webhook: wh,
    });
  }

  if (action === "BUYER_RELEASE") {
    if (escrow.dispute) {
      return NextResponse.json(
        {
          success: false,
          code: "DISPUTED_ESCROW_FROZEN",
          error: "Disputed escrows can only be finalized by 3-of-5 Elder quorum.",
        },
        { status: 409 }
      );
    }

    await db.escrowLock.update({
      where: { id: escrow.id },
      data: { status: "RELEASED", updatedAt: now },
    });

    const verdict = buildSignedB2bSettlementVerdict({
      partner: auth.partner,
      escrowId: escrow.escrowId,
      partnerOrderId: escrow.partnerOrderId ?? null,
      verdict: "RELEASE_TO_SELLER",
      amountPi: Number(escrow.amount || 0),
      recipientWalletAddress: escrow.sellerWalletAddress ?? null,
      issuedAtIso: now.toISOString(),
    });

    await recordEscrowAuditLog({
      action: "B2B_ESCROW_RELEASED",
      nodeId: nodeActor,
      payload: {
        escrowId: escrow.escrowId,
        partnerId: auth.partner.partnerId,
        amountPi: escrow.amount,
        verdictSignatureHex: verdict.signatureHex,
      },
    });

    const wh = await dispatchB2bPartnerWebhook({
      partner: auth.partner,
      webhookUrlOverride: escrow.partnerWebhookUrl,
      event: "escrow.released",
      escrowId: escrow.escrowId,
      data: {
        partnerOrderId: escrow.partnerOrderId ?? null,
        status: "RELEASED",
        settlementVerdict: verdict,
      },
    });

    return NextResponse.json({
      success: true,
      escrowId: escrow.escrowId,
      action,
      status: "RELEASED",
      settlementVerdict: verdict,
      webhook: wh,
    });
  }

  if (action === "OPEN_DISPUTE") {
    if (escrow.dispute) {
      return NextResponse.json(
        {
          success: false,
          code: "DISPUTE_ALREADY_OPEN",
          error: "A 5-Elder dispute is already active for this escrow.",
        },
        { status: 409 }
      );
    }

    const reason = String(body.reason || "Partner B2B Buyer/Seller Dispute")
      .trim()
      .slice(0, 360);

    const dispute = await db.disputeRecord.create({
      data: {
        escrowId: escrow.escrowId,
        escrowLockId: escrow.id,
        initiatorUid: escrow.consumerUid,
        bondAmount: Number(((Number(escrow.amount || 0) * 1000) * 0.05).toFixed(2)),
        selectedElders: SEATED_ELDER_FALLBACK_PANEL,
        status: "VOTING",
        reason,
      },
    });

    await db.escrowLock.update({
      where: { id: escrow.id },
      data: { status: "DISPUTED", updatedAt: now },
    });

    await recordEscrowAuditLog({
      action: "B2B_ESCROW_DISPUTED",
      nodeId: nodeActor,
      payload: {
        escrowId: escrow.escrowId,
        partnerId: auth.partner.partnerId,
        disputeId: dispute.id,
        reason,
      },
    });

    const wh = await dispatchB2bPartnerWebhook({
      partner: auth.partner,
      webhookUrlOverride: escrow.partnerWebhookUrl,
      event: "escrow.disputed",
      escrowId: escrow.escrowId,
      data: {
        partnerOrderId: escrow.partnerOrderId ?? null,
        status: "DISPUTED",
        disputeStatus: "VOTING",
        selectedEldersCount: 5,
        reason,
      },
    });

    return NextResponse.json({
      success: true,
      escrowId: escrow.escrowId,
      action,
      status: "DISPUTED",
      disputeStatus: "VOTING",
      selectedElders: dispute.selectedElders,
      webhook: wh,
    });
  }

  // REFUND_EXPIRED_UNDELIVERED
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
      // Ignore malformed payload
    }
  }

  const timelockEval = evaluateEscrowTimelockAction({
    escrowId: escrow.escrowId,
    status: escrow.status,
    hasActiveDispute: Boolean(escrow.dispute),
    timelockExpiresAt: escrow.timelockExpiresAt,
    sellerDeliveredAt,
    nowMs: now.getTime(),
  });

  if (timelockEval.decision !== "FLAG_UNDELIVERED_EXPIRED") {
    return NextResponse.json(
      {
        success: false,
        code: "TIMELOCK_OR_DELIVERY_BLOCKS_DIRECT_REFUND",
        error: `Direct undelivered refund requires FLAG_UNDELIVERED_EXPIRED, current state: ${timelockEval.decision}. Open a 5-Elder dispute instead.`,
      },
      { status: 409 }
    );
  }

  await db.escrowLock.update({
    where: { id: escrow.id },
    data: { status: "REFUNDED", updatedAt: now },
  });

  const verdict = buildSignedB2bSettlementVerdict({
    partner: auth.partner,
    escrowId: escrow.escrowId,
    partnerOrderId: escrow.partnerOrderId ?? null,
    verdict: "REFUND_TO_BUYER",
    amountPi: Number(escrow.amount || 0),
    recipientWalletAddress: escrow.buyerWalletAddress ?? null,
    issuedAtIso: now.toISOString(),
  });

  await recordEscrowAuditLog({
    action: "B2B_ESCROW_REFUNDED",
    nodeId: nodeActor,
    payload: {
      escrowId: escrow.escrowId,
      partnerId: auth.partner.partnerId,
      amountPi: escrow.amount,
      verdictSignatureHex: verdict.signatureHex,
    },
  });

  const wh = await dispatchB2bPartnerWebhook({
    partner: auth.partner,
    webhookUrlOverride: escrow.partnerWebhookUrl,
    event: "escrow.refunded",
    escrowId: escrow.escrowId,
    data: {
      partnerOrderId: escrow.partnerOrderId ?? null,
      status: "REFUNDED",
      settlementVerdict: verdict,
    },
  });

  return NextResponse.json({
    success: true,
    escrowId: escrow.escrowId,
    action,
    status: "REFUNDED",
    settlementVerdict: verdict,
    webhook: wh,
  });
}
