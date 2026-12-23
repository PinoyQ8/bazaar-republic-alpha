// Location: app/api/escrow/dispute/respond/route.ts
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
    const rawResponse =
      typeof body?.response === "string"
        ? body.response.trim()
        : typeof body?.message === "string"
          ? body.message.trim()
          : "";
    const rawEvidenceRef =
      typeof body?.evidenceRef === "string"
        ? body.evidenceRef.trim()
        : typeof body?.evidenceHash === "string"
          ? body.evidenceHash.trim()
          : "";

    if (!rawEscrowId) {
      return NextResponse.json(
        { success: false, error: "MISSING_ESCROW_ID: escrowId is required." },
        { status: 400 }
      );
    }

    if (!rawResponse) {
      return NextResponse.json(
        {
          success: false,
          error:
            "MISSING_SELLER_RESPONSE: Provide a delivery/fulfillment response for the 5-Elder panel.",
        },
        { status: 400 }
      );
    }

    const sellerResponse = rawResponse.slice(0, 500);
    const evidenceRef = rawEvidenceRef ? rawEvidenceRef.slice(0, 200) : null;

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
    if (statusUpper !== "DISPUTED") {
      return NextResponse.json(
        {
          success: false,
          error: `ESCROW_NOT_DISPUTED: Seller dispute responses are only accepted when status is DISPUTED (current: '${statusUpper}').`,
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
            "UNAUTHORIZED_CALLER: Only the assigned Seller / SoloHost operator or a Founding Elder may respond to this dispute.",
        },
        { status: 403 }
      );
    }

    const respondedAt = new Date().toISOString();

    await recordEscrowAuditLog({
      action: "ESCROW_SELLER_DISPUTE_RESPONSE",
      nodeId: caller.uid,
      payload: {
        escrowId: escrow.escrowId,
        respondedByUid: caller.uid,
        respondedByUsername: caller.username || null,
        response: sellerResponse,
        evidenceRef,
        respondedAt,
      },
    });

    void notifyEscrowLifecycleEvent({
      event: "SELLER_DISPUTE_RESPONSE",
      escrowId: escrow.escrowId,
      amountPi: Number(escrow.amount || 0),
      recipientCandidates: [escrow.consumerUid],
      excludeUid: caller.uid,
      note: sellerResponse,
      subroute: `/orders/${encodeURIComponent(escrow.escrowId)}`,
      reqHeaders: req.headers,
    });

    return NextResponse.json(
      {
        success: true,
        escrowId: escrow.escrowId,
        status: "DISPUTED",
        sellerDisputeResponse: {
          respondedAt,
          respondedByUid: caller.uid,
          respondedByUsername: caller.username || null,
          response: sellerResponse,
          evidenceRef,
        },
      },
      { status: 200 }
    );
  } catch (err: any) {
    console.error("[API_ESCROW_DISPUTE_RESPOND_ERROR]:", err);
    return NextResponse.json(
      {
        success: false,
        error: err?.message || "Failed to submit Seller dispute response",
      },
      { status: 500 }
    );
  }
}
