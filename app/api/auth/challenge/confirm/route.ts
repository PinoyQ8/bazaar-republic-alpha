import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { POST as executeEscrowRelease } from "@/app/api/escrow/release/route";
import { POST as executeEscrowRefund } from "@/app/api/escrow/refund/route";
import { POST as executeEscrowDispute } from "@/app/api/escrow/dispute/route";

export const dynamic = "force-dynamic";

interface ConfirmChallengeBody {
  challengeId?: string;
  shortCode?: string;
  accessToken?: string;
  paymentId?: string;
  txid?: string;
}

interface PiMePayload {
  uid?: unknown;
  username?: unknown;
}

export async function POST(req: NextRequest) {
  try {
    let body: ConfirmChallengeBody;
    try {
      body = (await req.json()) as ConfirmChallengeBody;
    } catch {
      return NextResponse.json(
        { success: false, error: "INVALID_JSON_PAYLOAD" },
        { status: 400 }
      );
    }

    const challengeId =
      typeof body?.challengeId === "string" ? body.challengeId.trim() : "";
    const shortCode =
      typeof body?.shortCode === "string"
        ? body.shortCode.trim().toUpperCase()
        : "";
    const accessToken =
      typeof body?.accessToken === "string" ? body.accessToken.trim() : "";
    const paymentId =
      typeof body?.paymentId === "string" ? body.paymentId.trim() : "";
    const txid =
      typeof body?.txid === "string" ? body.txid.trim() : "";

    if (!challengeId && !shortCode) {
      return NextResponse.json(
        { success: false, error: "MISSING_CHALLENGE_IDENTIFIER" },
        { status: 400 }
      );
    }

    const db = prisma as any;
    if (!db?.qrAuthChallenge || !db?.pioneerNode) {
      return NextResponse.json(
        { success: false, error: "PRISMA_QR_CHALLENGE_MODEL_UNAVAILABLE" },
        { status: 500 }
      );
    }

    // 1. Locate & validate single-use PENDING challenge
    const challenge = await db.qrAuthChallenge.findFirst({
      where: {
        OR: [
          ...(challengeId ? [{ challengeId }] : []),
          ...(shortCode ? [{ shortCode }] : []),
        ],
      },
    });

    if (!challenge) {
      return NextResponse.json(
        { success: false, error: "CHALLENGE_NOT_FOUND" },
        { status: 404 }
      );
    }

    if (challenge.expiresAt && new Date(challenge.expiresAt).getTime() <= Date.now()) {
      await db.qrAuthChallenge
        .update({
          where: { id: challenge.id },
          data: { status: "EXPIRED" },
        })
        .catch(() => null);

      return NextResponse.json(
        { success: false, error: "CHALLENGE_EXPIRED" },
        { status: 410 }
      );
    }

    if (challenge.status !== "PENDING") {
      return NextResponse.json(
        {
          success: false,
          error: `CHALLENGE_NOT_PENDING_${String(challenge.status).toUpperCase()}`,
        },
        { status: 409 }
      );
    }

    const now = new Date();

    // 2A. PAYMENT challenge confirmation (verified via Pi Platform /v2/payments/{paymentId})
    if (challenge.purpose === "PAYMENT") {
      if (!paymentId || !txid) {
        return NextResponse.json(
          { success: false, error: "MISSING_PAYMENT_ID_OR_TXID" },
          { status: 400 }
        );
      }

      const apiKey = process.env.PI_API_KEY?.trim();
      if (!apiKey) {
        return NextResponse.json(
          { success: false, error: "SERVER_PI_API_KEY_MISSING" },
          { status: 500 }
        );
      }

      let piPayRes: Response;
      try {
        piPayRes = await fetch(`https://api.minepi.com/v2/payments/${encodeURIComponent(paymentId)}`, {
          method: "GET",
          headers: { Authorization: `Key ${apiKey}` },
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error("[CHALLENGE_CONFIRM_PAYMENT_UNREACHABLE]:", msg);
        return NextResponse.json(
          { success: false, error: "PI_PLATFORM_UNREACHABLE" },
          { status: 503 }
        );
      }

      if (!piPayRes.ok) {
        return NextResponse.json(
          { success: false, error: "PI_PAYMENT_LOOKUP_FAILED" },
          { status: 401 }
        );
      }

      const piPayment = (await piPayRes.json().catch(() => null)) as any;
      const chainTxid = String(piPayment?.transaction?.txid || "").trim();
      const isCompleted = Boolean(piPayment?.status?.developer_completed);

      if (!isCompleted || (chainTxid && chainTxid !== txid)) {
        return NextResponse.json(
          { success: false, error: "PI_PAYMENT_NOT_COMPLETED_OR_TXID_MISMATCH" },
          { status: 409 }
        );
      }

      const payerUid = typeof piPayment?.user_uid === "string" ? piPayment.user_uid.trim() : null;

      const updatedPayment = await db.qrAuthChallenge.update({
        where: { id: challenge.id },
        data: {
          status: "APPROVED",
          paymentId,
          txHash: txid,
          ...(payerUid ? { verifiedUid: payerUid } : {}),
          approvedAt: now,
        },
      });

      return NextResponse.json(
        {
          success: true,
          purpose: "PAYMENT",
          challengeId: updatedPayment.challengeId,
          shortCode: updatedPayment.shortCode,
          status: updatedPayment.status,
          pioneer: payerUid ? { uid: payerUid } : null,
          payment: {
            orderId: updatedPayment.paymentOrderId ?? null,
            escrowId: updatedPayment.escrowId ?? null,
            amountPi: updatedPayment.paymentAmountPi ?? null,
            memo: updatedPayment.paymentMemo ?? null,
            paymentId,
            txid,
          },
        },
        { status: 200 }
      );
    }

    // 2B. LOGIN & ESCROW_ACTION require bearer accessToken verified against /v2/me
    if (!accessToken) {
      return NextResponse.json(
        { success: false, error: "MISSING_ACCESS_TOKEN" },
        { status: 400 }
      );
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    let piRes: Response;
    try {
      piRes = await fetch("https://api.minepi.com/v2/me", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        cache: "no-store",
        signal: controller.signal,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[CHALLENGE_CONFIRM_PI_UNREACHABLE]:", msg);
      return NextResponse.json(
        { success: false, error: "PI_PLATFORM_UNREACHABLE" },
        { status: 503 }
      );
    } finally {
      clearTimeout(timeout);
    }

    if (!piRes.ok) {
      const details = await piRes.text().catch(() => "");
      console.warn("[CHALLENGE_CONFIRM_PI_REJECTED]:", piRes.status, details);
      return NextResponse.json(
        { success: false, error: "PI_TOKEN_VERIFICATION_FAILED" },
        { status: 401 }
      );
    }

    const piUser = (await piRes.json().catch(() => null)) as PiMePayload | null;
    const verifiedUid =
      typeof piUser?.uid === "string" ? piUser.uid.trim() : "";
    const verifiedUsername =
      typeof piUser?.username === "string" ? piUser.username.trim() : "";

    if (!verifiedUid) {
      return NextResponse.json(
        { success: false, error: "PI_USER_UID_MISSING" },
        { status: 400 }
      );
    }

    // 3. Enforce freeze & quarantine checks without overwriting status back to ACTIVE
    const resolvedUsername = verifiedUsername || verifiedUid;
    const existingNode = await db.pioneerNode.findUnique({
      where: { uid: verifiedUid },
    });

    if (existingNode) {
      if (existingNode.isFrozen || existingNode.status === "FROZEN") {
        await db.qrAuthChallenge
          .update({
            where: { id: challenge.id },
            data: {
              status: "REJECTED",
              errorMessage: "NODE_SANCTIONED_FROZEN",
            },
          })
          .catch(() => null);
        return NextResponse.json(
          { success: false, error: "NODE_SANCTIONED_FROZEN" },
          { status: 403 }
        );
      }

      if (
        existingNode.status === "QUARANTINED" ||
        existingNode.quarantineStatus === "QUARANTINED" ||
        existingNode.isUnderRemoteRescue
      ) {
        return NextResponse.json(
          { success: false, error: "NODE_QUARANTINED" },
          { status: 403 }
        );
      }

      await db.pioneerNode.update({
        where: { uid: verifiedUid },
        data: {
          username: resolvedUsername,
          lastActivityTimestamp: now,
          lastHeartbeat: now,
        },
      });
    } else {
      await db.pioneerNode.create({
        data: {
          uid: verifiedUid,
          username: resolvedUsername,
          nodeId: `Node-${verifiedUid}`,
          tier: "CITIZEN",
          status: "ACTIVE",
          uptimeShield: 92.0,
          lastActivityTimestamp: now,
          lastHeartbeat: now,
        },
      });
    }

    // 4. For ESCROW_ACTION, actually execute the canonical escrow mutation before marking APPROVED
    let escrowTxHash: string | null = null;
    if (challenge.purpose === "ESCROW_ACTION") {
      const action = String(challenge.escrowAction || "").trim().toUpperCase();
      const targetEscrowId = String(challenge.escrowId || "").trim();

      if (!targetEscrowId || !["RELEASE", "REFUND", "DISPUTE"].includes(action)) {
        await db.qrAuthChallenge
          .update({
            where: { id: challenge.id },
            data: {
              status: "REJECTED",
              errorMessage: "UNSUPPORTED_ESCROW_ACTION",
            },
          })
          .catch(() => null);
        return NextResponse.json(
          { success: false, error: "UNSUPPORTED_ESCROW_ACTION" },
          { status: 400 }
        );
      }

      const routePath =
        action === "RELEASE"
          ? "/api/escrow/release"
          : action === "REFUND"
          ? "/api/escrow/refund"
          : "/api/escrow/dispute";

      const forwardedReq = new NextRequest(new URL(routePath, req.url), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${accessToken}`,
          "x-pioneer-uid": verifiedUid,
        },
        body: JSON.stringify({
          escrowId: targetEscrowId,
          initiatorUid: verifiedUid,
          reason: `Approved via SoloHost QR handoff (${action})`,
        }),
      });

      const execRes =
        action === "RELEASE"
          ? await executeEscrowRelease(forwardedReq)
          : action === "REFUND"
          ? await executeEscrowRefund(forwardedReq)
          : await executeEscrowDispute(forwardedReq);

      const execData = (await execRes.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
        txHash?: string | null;
      };

      if (!execRes.ok || execData?.success === false) {
        const errMsg = execData?.error || `ESCROW_${action}_FAILED`;
        await db.qrAuthChallenge
          .update({
            where: { id: challenge.id },
            data: {
              status: "REJECTED",
              verifiedUid,
              verifiedUsername: resolvedUsername,
              errorMessage: errMsg,
            },
          })
          .catch(() => null);

        return NextResponse.json(
          { success: false, error: errMsg },
          { status: execRes.status || 400 }
        );
      }

      escrowTxHash =
        typeof execData?.txHash === "string" && execData.txHash.trim()
          ? execData.txHash.trim()
          : null;
    }

    // 5. Approve challenge
    const updated = await db.qrAuthChallenge.update({
      where: { id: challenge.id },
      data: {
        status: "APPROVED",
        verifiedUid,
        verifiedUsername: resolvedUsername,
        ...(escrowTxHash ? { txHash: escrowTxHash } : {}),
        approvedAt: now,
      },
    });

    return NextResponse.json(
      {
        success: true,
        purpose: updated.purpose,
        challengeId: updated.challengeId,
        shortCode: updated.shortCode,
        status: updated.status,
        escrowId: updated.escrowId ?? null,
        action: updated.escrowAction ?? null,
        txHash: updated.txHash ?? escrowTxHash,
        pioneer: {
          uid: verifiedUid,
          username: resolvedUsername,
        },
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[CHALLENGE_CONFIRM_ERROR]:", message);
    return NextResponse.json(
      {
        success: false,
        error: "CHALLENGE_CONFIRM_INTERNAL_ERROR",
      },
      { status: 500 }
    );
  }
}
