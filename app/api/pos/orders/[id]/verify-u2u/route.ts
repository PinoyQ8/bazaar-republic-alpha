// Location: app/api/pos/orders/[id]/verify-u2u/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { requireStaffSession } from "@/lib/pos/staff-auth";
import { resolveMeshNetwork } from "@/lib/pi/paymentEnv";
import {
  commitPosOrderPaidTx,
  isValidObjectId,
  PosDomainError,
  stroopsToPiNumber,
} from "@/lib/pos/order-helpers";
import {
  buildPosU2UMemo,
  resolvePosU2UHorizonUrl,
  resolveStoreU2UWalletAddress,
  verifyDirectU2UPaymentOnHorizon,
} from "@/lib/pos/u2uHorizonVerifier";

export const dynamic = "force-dynamic";

async function findPosOrderByIdOrNumber(db: any, rawId: string) {
  const cleanId = (rawId || "").trim();
  if (!cleanId) return null;
  return db.posOrder.findFirst({
    where: isValidObjectId(cleanId)
      ? { id: cleanId }
      : { orderNumber: cleanId },
  });
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaffSession(req);
  if (!auth.ok) {
    return NextResponse.json(
      { success: false, error: auth.error },
      { status: auth.status }
    );
  }

  try {
    const { id } = await context.params;
    const db = prisma as any;
    const order = await findPosOrderByIdOrNumber(db, id);
    if (!order) {
      return NextResponse.json(
        { success: false, error: "ORDER_NOT_FOUND" },
        { status: 404 }
      );
    }

    const network = resolveMeshNetwork({ req });
    const merchantWallet = await resolveStoreU2UWalletAddress(
      auth.staff.pioneerUid
    );
    const memo = buildPosU2UMemo(order.orderNumber);
    const amountPi = stroopsToPiNumber(order.totalPiStroops || "0");

    return NextResponse.json(
      {
        success: true,
        network,
        horizonUrl: resolvePosU2UHorizonUrl(network),
        merchantWallet,
        memo,
        amountPi,
        totalPiStroops: order.totalPiStroops,
        orderId: order.id,
        orderNumber: order.orderNumber,
        receiptToken: order.receiptToken,
        paymentStatus: order.paymentStatus,
        piTxid: order.piTxid || null,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error("[POS_VERIFY_U2U_GET_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "U2U_INSTRUCTIONS_FETCH_FAILED" },
      { status: 500 }
    );
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  const auth = await requireStaffSession(req);
  if (!auth.ok) {
    return NextResponse.json(
      { success: false, error: auth.error },
      { status: auth.status }
    );
  }

  try {
    const { id } = await context.params;
    const cleanId = (id || "").trim();
    if (!cleanId) {
      return NextResponse.json(
        { success: false, error: "MISSING_ORDER_ID" },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const txHashHint =
      typeof body?.txHash === "string" && body.txHash.trim()
        ? body.txHash.trim()
        : null;

    const db = prisma as any;
    const order = await findPosOrderByIdOrNumber(db, cleanId);
    if (!order) {
      return NextResponse.json(
        { success: false, error: "ORDER_NOT_FOUND" },
        { status: 404 }
      );
    }

    if (order.paymentStatus === "PAID") {
      return NextResponse.json(
        {
          success: true,
          verified: true,
          alreadyPaid: true,
          order,
        },
        { status: 200 }
      );
    }

    if (
      order.paymentStatus === "VOIDED" ||
      order.paymentStatus === "REFUNDED"
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "ORDER_TERMINAL_STATE",
          message: `Order ${order.orderNumber} is already ${order.paymentStatus}.`,
        },
        { status: 409 }
      );
    }

    const merchantWallet = await resolveStoreU2UWalletAddress(
      auth.staff.pioneerUid
    );
    if (!merchantWallet) {
      return NextResponse.json(
        {
          success: false,
          error: "U2U_WALLET_NOT_CONFIGURED",
          message:
            "Set your store's Direct U2U receiving Pi Wallet address (G...) in Counter POS Settings (/pos/settings) first.",
        },
        { status: 400 }
      );
    }

    const network = resolveMeshNetwork({ req });
    const expectedMemo = buildPosU2UMemo(order.orderNumber);
    const expectedAmountPi = stroopsToPiNumber(order.totalPiStroops || "0");

    if (!Number.isFinite(expectedAmountPi) || expectedAmountPi <= 0) {
      return NextResponse.json(
        {
          success: false,
          error: "INVALID_ORDER_PI_TOTAL",
          message: "Order total in Pi must be greater than 0.",
        },
        { status: 400 }
      );
    }

    const verification = await verifyDirectU2UPaymentOnHorizon({
      merchantWallet,
      expectedMemo,
      expectedStroops: order.totalPiStroops || "0",
      orderCreatedAt: order.createdAt,
      network,
      txHashHint,
    });

    if (!verification.matched) {
      return NextResponse.json(
        {
          success: true,
          verified: false,
          pending: true,
          network: verification.network,
          horizonUrl: verification.horizonUrl,
          merchantWallet,
          expectedMemo,
          expectedAmountPi,
          checkedCount: verification.checkedCount,
          message: verification.message,
        },
        { status: 200 }
      );
    }

    const u2uPaymentKey = `u2u:${verification.txHash}`;

    const settled = await db.$transaction(async (tx: any) => {
      // Global transaction replay protection across POS orders
      const duplicate = await tx.posOrder.findFirst({
        where: {
          OR: [
            { piTxid: verification.txHash },
            { piPaymentId: u2uPaymentKey },
          ],
          id: { not: order.id },
        },
        select: { id: true, orderNumber: true },
      });

      if (duplicate) {
        throw new PosDomainError(
          "U2U_TX_ALREADY_USED",
          `Transaction ${verification.txHash.slice(0, 12)}... was already applied to order ${duplicate.orderNumber}.`,
          409
        );
      }

      if (order.qrChallengeId) {
        await tx.qrAuthChallenge.updateMany({
          where: {
            challengeId: order.qrChallengeId,
            status: "PENDING",
          },
          data: {
            status: "REJECTED",
            errorMessage: "SETTLED_BY_U2U_HORIZON",
          },
        });
      }

      return commitPosOrderPaidTx(tx, {
        orderId: order.id,
        actorStaffId: auth.staff.staffId,
        tenderType: "PI_QR",
        piPaymentId: u2uPaymentKey,
        piTxid: verification.txHash,
        onChainStatus: "ANCHORED",
      });
    });

    if (db?.auditLog?.create) {
      await db.auditLog
        .create({
          data: {
            action: "POS_U2U_HORIZON_VERIFIED",
            nodeId: auth.staff.staffId,
            payload: JSON.stringify({
              orderId: order.id,
              orderNumber: order.orderNumber,
              txHash: verification.txHash,
              fromAddress: verification.fromAddress,
              toAddress: verification.toAddress,
              amountPi: verification.amountPi,
              amountStroops: verification.amountStroops,
              memo: verification.memo,
              ledger: verification.ledger,
              network: verification.network,
              verifiedAt: new Date().toISOString(),
            }),
          },
        })
        .catch(() => null);
    }

    return NextResponse.json(
      {
        success: true,
        verified: true,
        alreadyPaid: settled.alreadyPaid,
        order: settled.order,
        verification,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    if (error instanceof PosDomainError) {
      return NextResponse.json(
        { success: false, error: error.code, message: error.message },
        { status: error.httpStatus }
      );
    }
    console.error("[POS_VERIFY_U2U_POST_ERROR]:", error);
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "U2U_HORIZON_VERIFICATION_FAILED",
      },
      { status: 502 }
    );
  }
}
