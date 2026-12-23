// Location: app/api/escrow/deliver/route.ts
import { NextRequest, NextResponse } from "next/server";
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { prisma } from "@/lib/prisma";
import {
  bazaarVaultService,
  hasConfiguredVaultContract,
} from "@/services/bazaarVaultService";
import { tryNormalizeEscrowSymbol } from "@/lib/soroban-config";
import {
  verifyEscrowCaller,
  isSellerOrSteward,
  recordEscrowAuditLog,
} from "@/lib/escrow/escrowAuth";
import { notifyEscrowLifecycleEvent } from "@/lib/pi/notifications";

export const dynamic = "force-dynamic";

const HEX_OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

export async function POST(req: NextRequest) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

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
    const rawNote =
      typeof body?.deliveryNote === "string"
        ? body.deliveryNote.trim()
        : typeof body?.note === "string"
          ? body.note.trim()
          : "";
    const deliveryNote = rawNote ? rawNote.slice(0, 280) : null;

    if (!rawEscrowId) {
      return NextResponse.json(
        { success: false, error: "MISSING_ESCROW_ID: escrowId is required." },
        { status: 400 }
      );
    }

    const authRes = await verifyEscrowCaller(req, body);
    if (!authRes.ok) {
      return NextResponse.json(
        { success: false, error: authRes.error },
        { status: authRes.status }
      );
    }
    const { caller } = authRes;

    const db = prisma as any;
    if (!db?.escrowLock) {
      return NextResponse.json(
        { success: false, error: "PRISMA_ESCROW_MODEL_UNAVAILABLE" },
        { status: 500 }
      );
    }

    let escrow: any = null;
    if (HEX_OBJECT_ID_REGEX.test(rawEscrowId)) {
      escrow = await db.escrowLock
        .findUnique({ where: { id: rawEscrowId } })
        .catch(() => null);
    }
    const normalizedSymbol = tryNormalizeEscrowSymbol(rawEscrowId);
    if (!escrow && normalizedSymbol) {
      escrow = await db.escrowLock
        .findUnique({ where: { escrowId: normalizedSymbol } })
        .catch(() => null);
    }
    if (!escrow) {
      escrow = await db.escrowLock
        .findUnique({ where: { escrowId: rawEscrowId } })
        .catch(() => null);
    }

    if (!escrow) {
      return NextResponse.json(
        {
          success: false,
          error: "ESCROW_NOT_FOUND",
          details: `No EscrowLock found matching '${rawEscrowId}'.`,
        },
        { status: 404 }
      );
    }

    const statusUpper = String(escrow.status || "").toUpperCase();
    if (statusUpper !== "LOCKED" && statusUpper !== "PENDING_RELEASE") {
      return NextResponse.json(
        {
          success: false,
          error: `ESCROW_STATE_BLOCKED: Cannot mark delivery for escrow in status '${statusUpper}'.`,
          escrowId: escrow.escrowId,
          status: statusUpper,
        },
        { status: 409 }
      );
    }

    const lookupSymbol = tryNormalizeEscrowSymbol(escrow.escrowId);
    const liveVault =
      lookupSymbol && hasConfiguredVaultContract()
        ? await bazaarVaultService.getVault(lookupSymbol).catch(() => null)
        : null;

    const authorizedSeller = await isSellerOrSteward(caller, {
      dbProviderId: escrow.providerId ?? null,
      onChainProvider: liveVault?.provider ?? null,
    });
    if (!authorizedSeller) {
      return NextResponse.json(
        {
          success: false,
          error:
            "UNAUTHORIZED_CALLER: Only the assigned Seller / SoloHost operator or a Founding Elder may mark this order delivered.",
        },
        { status: 403 }
      );
    }

    const deliveredAt = new Date().toISOString();

    await recordEscrowAuditLog({
      action: "ESCROW_SELLER_DELIVERED",
      nodeId: caller.uid,
      payload: {
        escrowId: escrow.escrowId,
        deliveredByUid: caller.uid,
        deliveredByUsername: caller.username || null,
        note: deliveryNote,
        deliveredAt,
      },
    });

    void notifyEscrowLifecycleEvent({
      event: "SELLER_DELIVERED",
      escrowId: escrow.escrowId,
      amountPi: Number(escrow.amount || 0),
      recipientCandidates: [escrow.consumerUid],
      excludeUid: caller.uid,
      note: deliveryNote,
      subroute: `/orders/${encodeURIComponent(escrow.escrowId)}`,
      reqHeaders: req.headers,
    });

    return NextResponse.json(
      {
        success: true,
        escrowId: escrow.escrowId,
        status: escrow.status,
        sellerDelivery: {
          delivered: true,
          deliveredAt,
          deliveredByUid: caller.uid,
          deliveredByUsername: caller.username || null,
          note: deliveryNote,
        },
      },
      { status: 200 }
    );
  } catch (err: any) {
    console.error("[API_ESCROW_DELIVER_ERROR]:", err);
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to record Seller delivery" },
      { status: 500 }
    );
  }
}
