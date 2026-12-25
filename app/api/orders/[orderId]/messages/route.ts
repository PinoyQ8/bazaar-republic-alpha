// Location: app/api/orders/[orderId]/messages/route.ts
// Order-scoped Buyer <-> Seller messaging + hardened evidence photo attachments
// (Read-only inspection for assigned 5-Elder dispute jurors & Stewards).

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import dbConnect from "@/lib/dbConnect";
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { verifyEscrowCaller } from "@/lib/escrow/escrowAuth";
import { tryNormalizeEscrowSymbol } from "@/lib/soroban-config";
import {
  canAccessOrderMessages,
  validateOrderMessageInput,
} from "@/lib/marketplace/commerceGuards";
import { OrderMessage } from "@/models/OrderMessage";
import { InAppNotification } from "@/models/InAppNotification";
import {
  enforceRateLimitResponse,
  RATE_LIMIT_POLICIES,
} from "@/lib/security/rateLimit";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const HEX_OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

async function findEscrowWithParties(rawOrderId: string) {
  const db = prisma as any;
  if (!db?.escrowLock) return null;

  let escrow: any = null;
  if (HEX_OBJECT_ID_REGEX.test(rawOrderId)) {
    escrow = await db.escrowLock
      .findUnique({
        where: { id: rawOrderId },
        include: { provider: true, dispute: true },
      })
      .catch(() => null);
  }
  const normalizedSymbol = tryNormalizeEscrowSymbol(rawOrderId);
  if (!escrow && normalizedSymbol) {
    escrow = await db.escrowLock
      .findUnique({
        where: { escrowId: normalizedSymbol },
        include: { provider: true, dispute: true },
      })
      .catch(() => null);
  }
  if (!escrow) {
    escrow = await db.escrowLock
      .findUnique({
        where: { escrowId: rawOrderId },
        include: { provider: true, dispute: true },
      })
      .catch(() => null);
  }
  return escrow;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ orderId: string }> }
) {
  try {
    const { orderId } = await context.params;
    const rawOrderId = String(orderId || "").trim();
    if (!rawOrderId) {
      return NextResponse.json(
        { success: false, error: "MISSING_ORDER_ID" },
        { status: 400 }
      );
    }

    const authRes = await verifyEscrowCaller(req, null);
    if (!authRes.ok) {
      return NextResponse.json(
        { success: false, error: authRes.error },
        { status: authRes.status }
      );
    }
    const { caller } = authRes;

    const escrow = await findEscrowWithParties(rawOrderId);
    if (!escrow) {
      return NextResponse.json(
        { success: false, error: "ESCROW_NOT_FOUND" },
        { status: 404 }
      );
    }

    const sellerUid = String(
      escrow.provider?.providerUid || escrow.providerId || ""
    ).trim();
    const isDisputed =
      String(escrow.status || "").toUpperCase() === "DISPUTED" ||
      Boolean(escrow.dispute);
    const selectedElders = Array.isArray(escrow.dispute?.selectedElders)
      ? escrow.dispute.selectedElders
      : [];

    const access = canAccessOrderMessages({
      callerUid: caller.uid,
      callerUsername: caller.username,
      isSteward: caller.isSteward,
      buyerUid: escrow.consumerUid,
      sellerUid,
      isDisputed,
      selectedElders,
    });

    if (!access.canRead) {
      return NextResponse.json(
        { success: false, error: "FORBIDDEN", message: access.reason },
        { status: 403 }
      );
    }

    await dbConnect();
    const messages = await OrderMessage.find({ escrowId: escrow.escrowId })
      .sort({ createdAt: 1 })
      .limit(100)
      .lean();

    return NextResponse.json({
      success: true,
      escrowId: escrow.escrowId,
      escrowStatus: escrow.status,
      accessRole: access.role,
      canWrite: access.canWrite,
      messages: messages.map((m: any) => ({
        id: String(m._id),
        escrowId: m.escrowId,
        senderUid: m.senderUid,
        senderUsername: m.senderUsername || m.senderUid,
        senderRole: m.senderRole,
        body: m.body,
        evidenceImageUrl: m.evidenceImageUrl || "",
        createdAt: m.createdAt,
      })),
    });
  } catch (err: unknown) {
    console.error("[GET /api/orders/[orderId]/messages]:", err);
    return NextResponse.json(
      {
        success: false,
        error: "ORDER_MESSAGES_FETCH_ERROR",
        message: err instanceof Error ? err.message : "Failed to load messages.",
      },
      { status: 500 }
    );
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ orderId: string }> }
) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  const rateLimited = await enforceRateLimitResponse(
    req,
    RATE_LIMIT_POLICIES.orderMessages
  );
  if (rateLimited) return rateLimited;

  try {
    const { orderId } = await context.params;
    const rawOrderId = String(orderId || "").trim();
    if (!rawOrderId) {
      return NextResponse.json(
        { success: false, error: "MISSING_ORDER_ID" },
        { status: 400 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const authRes = await verifyEscrowCaller(req, body);
    if (!authRes.ok) {
      return NextResponse.json(
        { success: false, error: authRes.error },
        { status: authRes.status }
      );
    }
    const { caller } = authRes;

    const validated = validateOrderMessageInput({
      body: body?.body,
      evidenceImageUrl: body?.evidenceImageUrl,
    });
    if (!validated.ok) {
      return NextResponse.json(
        { success: false, error: validated.error },
        { status: 400 }
      );
    }

    const escrow = await findEscrowWithParties(rawOrderId);
    if (!escrow) {
      return NextResponse.json(
        { success: false, error: "ESCROW_NOT_FOUND" },
        { status: 404 }
      );
    }

    const sellerUid = String(
      escrow.provider?.providerUid || escrow.providerId || ""
    ).trim();
    const isDisputed =
      String(escrow.status || "").toUpperCase() === "DISPUTED" ||
      Boolean(escrow.dispute);
    const selectedElders = Array.isArray(escrow.dispute?.selectedElders)
      ? escrow.dispute.selectedElders
      : [];

    const access = canAccessOrderMessages({
      callerUid: caller.uid,
      callerUsername: caller.username,
      isSteward: caller.isSteward,
      buyerUid: escrow.consumerUid,
      sellerUid,
      isDisputed,
      selectedElders,
    });

    if (!access.canWrite || (access.role !== "BUYER" && access.role !== "SELLER")) {
      return NextResponse.json(
        {
          success: false,
          error: "READ_ONLY_OR_FORBIDDEN",
          message: "Only the order buyer or seller may post messages to this order thread.",
        },
        { status: 403 }
      );
    }

    await dbConnect();
    const created = await OrderMessage.create({
      escrowId: escrow.escrowId,
      senderUid: caller.uid,
      senderUsername: caller.username || caller.uid,
      senderRole: access.role,
      body: validated.body,
      evidenceImageUrl: validated.evidenceImageUrl,
    });

    // Notify counterparty via in-app notification inbox
    const counterpartyUid =
      access.role === "BUYER" ? sellerUid : String(escrow.consumerUid || "").trim();
    if (counterpartyUid && counterpartyUid !== caller.uid) {
      await InAppNotification.create({
        recipientUid: counterpartyUid,
        type: "ORDER_MESSAGE",
        title: `New message on Order ${escrow.escrowId}`,
        body: `${caller.username || access.role}: ${validated.body.slice(0, 140)}`,
        subroute: `/orders/${encodeURIComponent(escrow.escrowId)}`,
        escrowId: escrow.escrowId,
      }).catch(() => null);
    }

    return NextResponse.json(
      {
        success: true,
        message: {
          id: String(created._id),
          escrowId: created.escrowId,
          senderUid: created.senderUid,
          senderUsername: created.senderUsername,
          senderRole: created.senderRole,
          body: created.body,
          evidenceImageUrl: created.evidenceImageUrl || "",
          createdAt: created.createdAt,
        },
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    console.error("[POST /api/orders/[orderId]/messages]:", err);
    return NextResponse.json(
      {
        success: false,
        error: "ORDER_MESSAGE_CREATE_ERROR",
        message: err instanceof Error ? err.message : "Failed to send message.",
      },
      { status: 500 }
    );
  }
}
