// Location: app/api/auth/challenge/confirm/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { POST as executeEscrowRelease } from "@/app/api/escrow/release/route";
import { POST as executeEscrowRefund } from "@/app/api/escrow/refund/route";
import { POST as executeEscrowDispute } from "@/app/api/escrow/dispute/route";
import { validateToken, extractToken } from "@/lib/auth/token-validation";
import {
  syncAndEnforcePioneerStanding,
  setMeshSessionCookie,
  clearDemoSessionCookie,
  isRequestHttps,
  isActiveStandingForPassport,
} from "@/lib/solohost-auth";
import { attachPassportCookie, isFounderUid } from "@/lib/auth/founderPassport";
import {
  deriveSoloHostUserId,
  separateSoloHostIdentities,
} from "@/lib/solohost-identity";
import { enrollSoloHostOperatorAndNode } from "@/lib/solohost-registry";
import { getMeshServerEnv } from "@/lib/pi/paymentEnv";
import { commitPosOrderPaidTx, isValidObjectId } from "@/lib/pos/order-helpers";

export const dynamic = "force-dynamic";

interface ConfirmChallengeBody {
  challengeId?: string;
  shortCode?: string;
  accessToken?: string;
  paymentId?: string;
  txid?: string;
  [key: string]: unknown;
}

// Prevents concurrent confirm calls on the same single-use challenge from double-executing escrow mutations
const inFlightChallengeIds = new Set<string>();

export async function POST(req: NextRequest) {
  let lockedChallengeId: string | null = null;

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
    const paymentId =
      typeof body?.paymentId === "string" ? body.paymentId.trim() : "";
    const txid = typeof body?.txid === "string" ? body.txid.trim() : "";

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

    if (
      challenge.expiresAt &&
      new Date(challenge.expiresAt).getTime() <= Date.now()
    ) {
      await db.qrAuthChallenge
        .updateMany({
          where: { id: challenge.id, status: "PENDING" },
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

    if (inFlightChallengeIds.has(challenge.challengeId)) {
      return NextResponse.json(
        { success: false, error: "CHALLENGE_CONFIRM_IN_PROGRESS" },
        { status: 409 }
      );
    }
    inFlightChallengeIds.add(challenge.challengeId);
    lockedChallengeId = challenge.challengeId;

    const now = new Date();

    // 2A. PAYMENT challenge confirmation (verified via Pi Platform /v2/payments/{paymentId})
    if (challenge.purpose === "PAYMENT") {
      if (!paymentId || !txid) {
        return NextResponse.json(
          { success: false, error: "MISSING_PAYMENT_ID_OR_TXID" },
          { status: 400 }
        );
      }

      const meshEnv = getMeshServerEnv({
        hostOrOrigin: req.headers.get("x-forwarded-host") || req.headers.get("host"),
        requireApiKey: false,
      });
      const apiKey = (meshEnv.piApiKey || process.env.PI_API_KEY || "").trim();
      if (!apiKey) {
        return NextResponse.json(
          { success: false, error: "SERVER_PI_API_KEY_MISSING" },
          { status: 500 }
        );
      }

      let piPayRes: Response;
      try {
        piPayRes = await fetch(
          `https://api.minepi.com/v2/payments/${encodeURIComponent(paymentId)}`,
          {
            method: "GET",
            headers: { Authorization: `Key ${apiKey}` },
            cache: "no-store",
            signal: AbortSignal.timeout(8000),
          }
        );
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
          {
            success: false,
            error: "PI_PAYMENT_NOT_COMPLETED_OR_TXID_MISMATCH",
          },
          { status: 409 }
        );
      }

      const payerUid =
        typeof piPayment?.user_uid === "string"
          ? piPayment.user_uid.trim()
          : null;

      const updatedCount = await db.qrAuthChallenge.updateMany({
        where: { id: challenge.id, status: "PENDING" },
        data: {
          status: "APPROVED",
          paymentId,
          txHash: txid,
          ...(payerUid ? { verifiedUid: payerUid } : {}),
          approvedAt: now,
        },
      });

      if (updatedCount.count === 0) {
        return NextResponse.json(
          { success: false, error: "CHALLENGE_ALREADY_PROCESSED" },
          { status: 409 }
        );
      }

      // If this PAYMENT challenge belongs to a POS order, atomically settle the PosOrder & commit inventory
      let posOrderResult: { orderId: string; orderNumber: string; paymentStatus: string } | null =
        null;
      try {
        let metaPosOrderId: string | null = null;
        if (typeof challenge.paymentMetadata === "string" && challenge.paymentMetadata.trim()) {
          const parsedMeta = JSON.parse(challenge.paymentMetadata) as Record<string, unknown>;
          if (typeof parsedMeta?.posOrderId === "string" && isValidObjectId(parsedMeta.posOrderId)) {
            metaPosOrderId = parsedMeta.posOrderId.trim();
          }
        }

        const linkedPosOrder =
          (metaPosOrderId
            ? await db.posOrder.findUnique({ where: { id: metaPosOrderId } })
            : null) ||
          (await db.posOrder.findFirst({
            where: { qrChallengeId: challenge.challengeId },
          }));

        if (linkedPosOrder) {
          const settled = await db.$transaction(async (tx: any) =>
            commitPosOrderPaidTx(tx, {
              orderId: linkedPosOrder.id,
              tenderType: "PI_QR",
              piPaymentId: paymentId,
              piTxid: txid,
              customerUid: payerUid,
              onChainStatus: "ANCHORED",
            })
          );
          if (settled?.order) {
            posOrderResult = {
              orderId: settled.order.id,
              orderNumber: settled.order.orderNumber,
              paymentStatus: settled.order.paymentStatus,
            };
          }
        }
      } catch (posErr: unknown) {
        console.error("[CHALLENGE_CONFIRM_POS_ORDER_SYNC_ERROR]:", posErr);
      }

      const payerUserId = payerUid
        ? deriveSoloHostUserId({ piUid: payerUid })
        : null;
      const separatedHost = separateSoloHostIdentities({
        nodeId: challenge.nodeId,
        fallbackEnvHost: true,
      });

      return NextResponse.json(
        {
          success: true,
          purpose: "PAYMENT",
          challengeId: challenge.challengeId,
          shortCode: challenge.shortCode,
          status: "APPROVED",
          userId: payerUserId,
          soloHostId: separatedHost.soloHostId,
          nodeId: challenge.nodeId ?? separatedHost.nodeId ?? null,
          pioneer: payerUid ? { uid: payerUid, userId: payerUserId } : null,
          payment: {
            orderId: challenge.paymentOrderId ?? null,
            escrowId: challenge.escrowId ?? null,
            amountPi: challenge.paymentAmountPi ?? null,
            memo: challenge.paymentMemo ?? null,
            paymentId,
            txid,
          },
          ...(posOrderResult ? { posOrder: posOrderResult } : {}),
        },
        { status: 200 }
      );
    }

    // 2B. LOGIN & ESCROW_ACTION: Never trust client uid/username; verify bearer token & Pioneer standing via Token Validation Engine
    const auth = await validateToken({
      authorizationHeader: req.headers.get("authorization"),
      token: typeof body?.accessToken === "string" ? body.accessToken : null,
      kind: "PI_OAUTH_BEARER",
      checkNodeStanding: true,
    });

    if (!auth.ok || !auth.uid || !auth.username) {
      const code = auth.code ?? "INVALID_TOKEN";

      if (code === "MISSING_TOKEN" || code === "MALFORMED_TOKEN") {
        return NextResponse.json(
          { success: false, code, error: "MISSING_ACCESS_TOKEN" },
          { status: 401 }
        );
      }

      if (code === "NODE_SANCTIONED") {
        const sanctionError =
          auth.isFrozen || auth.nodeStatus === "FROZEN"
            ? "NODE_SANCTIONED_FROZEN"
            : auth.nodeStatus === "QUARANTINED"
            ? "NODE_QUARANTINED"
            : auth.nodeStatus === "SUSPENDED"
            ? "NODE_SUSPENDED"
            : "NODE_SANCTIONED";

        await db.qrAuthChallenge
          .updateMany({
            where: { id: challenge.id, status: "PENDING" },
            data: {
              status: "REJECTED",
              ...(auth.uid ? { verifiedUid: auth.uid } : {}),
              ...(auth.username ? { verifiedUsername: auth.username } : {}),
              errorMessage: sanctionError,
            },
          })
          .catch(() => null);

        return NextResponse.json(
          { success: false, code, error: sanctionError },
          { status: 403 }
        );
      }

      if (code === "UPSTREAM_UNAVAILABLE") {
        console.error("[CHALLENGE_CONFIRM_PI_ERROR]: UPSTREAM_UNAVAILABLE");
        return NextResponse.json(
          { success: false, code, error: "PI_PLATFORM_UNREACHABLE" },
          { status: 503 }
        );
      }

      if (auth.httpStatus === 502 || (auth.ok && (!auth.uid || !auth.username))) {
        console.warn("[CHALLENGE_CONFIRM_PI_ERROR]: 502 incomplete Pi user payload");
        return NextResponse.json(
          { success: false, code, error: "PI_USER_UID_MISSING" },
          { status: 502 }
        );
      }

      const status = auth.ok ? 401 : auth.httpStatus || 401;
      console.warn("[CHALLENGE_CONFIRM_PI_REJECTED]:", status, code);
      return NextResponse.json(
        { success: false, code, error: "PI_TOKEN_VERIFICATION_FAILED" },
        { status }
      );
    }

    const verifiedUid = auth.uid;
    const verifiedUsername = auth.username;

    // 3. Enforce PioneerNode standing (isFrozen, quarantine/suspension, tier, FOUNDER_PI_UID) in MongoDB
    const standingRes = await syncAndEnforcePioneerStanding({
      verifiedUid,
      verifiedUsername,
    });

    if (!standingRes.ok) {
      if (standingRes.status === 403) {
        await db.qrAuthChallenge
          .updateMany({
            where: { id: challenge.id, status: "PENDING" },
            data: {
              status: "REJECTED",
              verifiedUid,
              verifiedUsername,
              errorMessage: standingRes.error,
            },
          })
          .catch(() => null);
      }

      return NextResponse.json(
        { success: false, error: standingRes.error },
        { status: standingRes.status }
      );
    }

    const authoritativeStanding = standingRes.standing;

    // 3B. Automated central SoloHost operator & node enrollment (enforces operator/node sanctions before writes)
    const meshEnv = getMeshServerEnv({
      hostOrOrigin: req.headers.get("x-forwarded-host") || req.headers.get("host"),
      requireApiKey: false,
    });
    const enrollmentRes = await enrollSoloHostOperatorAndNode({
      verifiedUid: authoritativeStanding.uid,
      verifiedUsername: authoritativeStanding.username,
      walletAddress: authoritativeStanding.walletAddress,
      targetNodeId: challenge.nodeId ?? null,
      isSandbox: meshEnv.sandbox,
      now,
    });

    if (!enrollmentRes.ok) {
      if (enrollmentRes.status === 403) {
        await db.qrAuthChallenge
          .updateMany({
            where: { id: challenge.id, status: "PENDING" },
            data: {
              status: "REJECTED",
              verifiedUid: authoritativeStanding.uid,
              verifiedUsername: authoritativeStanding.username,
              errorMessage: enrollmentRes.error,
            },
          })
          .catch(() => null);
      }

      return NextResponse.json(
        { success: false, error: enrollmentRes.error },
        { status: enrollmentRes.status }
      );
    }

    // 4. For ESCROW_ACTION, execute the canonical escrow mutation before transitioning PENDING -> APPROVED
    let escrowTxHash: string | null = null;
    if (challenge.purpose === "ESCROW_ACTION") {
      const action = String(challenge.escrowAction || "").trim().toUpperCase();
      const targetEscrowId = String(challenge.escrowId || "").trim();

      if (
        !targetEscrowId ||
        !["RELEASE", "REFUND", "DISPUTE"].includes(action)
      ) {
        await db.qrAuthChallenge
          .updateMany({
            where: { id: challenge.id, status: "PENDING" },
            data: {
              status: "REJECTED",
              verifiedUid: authoritativeStanding.uid,
              verifiedUsername: authoritativeStanding.username,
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

      const extractedForForward = extractToken({
        authorizationHeader: req.headers.get("authorization"),
        token: typeof body?.accessToken === "string" ? body.accessToken : null,
      });
      if (!extractedForForward.ok) {
        return NextResponse.json(
          {
            success: false,
            code: extractedForForward.code,
            error: "MISSING_ACCESS_TOKEN",
          },
          { status: 401 }
        );
      }

      const forwardedReq = new NextRequest(new URL(routePath, req.url), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${extractedForForward.token}`,
        },
        body: JSON.stringify({
          escrowId: targetEscrowId,
          initiatorUid: authoritativeStanding.uid,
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
          .updateMany({
            where: { id: challenge.id, status: "PENDING" },
            data: {
              status: "REJECTED",
              verifiedUid: authoritativeStanding.uid,
              verifiedUsername: authoritativeStanding.username,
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

    // 5. Atomically transition PENDING -> APPROVED
    const approveClaim = await db.qrAuthChallenge.updateMany({
      where: { id: challenge.id, status: "PENDING" },
      data: {
        status: "APPROVED",
        verifiedUid: authoritativeStanding.uid,
        verifiedUsername: authoritativeStanding.username,
        ...(escrowTxHash ? { txHash: escrowTxHash } : {}),
        approvedAt: now,
      },
    });

    if (approveClaim.count === 0) {
      return NextResponse.json(
        { success: false, error: "CHALLENGE_ALREADY_PROCESSED" },
        { status: 409 }
      );
    }

    const resolvedUserId =
      enrollmentRes.operator?.userId ?? authoritativeStanding.userId;
    const resolvedSoloHostId =
      enrollmentRes.binding?.soloHostId ??
      challenge.nodeId ??
      authoritativeStanding.soloHostId ??
      null;
    const resolvedNodeId =
      enrollmentRes.binding?.nodeId ??
      challenge.nodeId ??
      authoritativeStanding.nodeId ??
      null;

    const response = NextResponse.json(
      {
        success: true,
        purpose: challenge.purpose,
        challengeId: challenge.challengeId,
        shortCode: challenge.shortCode,
        status: "APPROVED",
        userId: resolvedUserId,
        soloHostId: resolvedSoloHostId,
        nodeId: resolvedNodeId,
        nodeTier: enrollmentRes.binding?.nodeTier ?? null,
        bindingVerified: Boolean(enrollmentRes.binding?.bindingVerified),
        paymentEligible: enrollmentRes.paymentEligible,
        paymentEligibilityReason: enrollmentRes.paymentEligibilityReason,
        enrollment: {
          operatorUpserted: enrollmentRes.operatorUpserted,
          nodeBound: enrollmentRes.nodeBound,
          nodeBindingSkippedReason: enrollmentRes.nodeBindingSkippedReason,
          nodeTier: enrollmentRes.binding?.nodeTier ?? null,
          bindingStatus: enrollmentRes.binding?.bindingStatus ?? null,
          bindingVerified: Boolean(enrollmentRes.binding?.bindingVerified),
          isSandbox: meshEnv.sandbox,
        },
        escrowId: challenge.escrowId ?? null,
        action: challenge.escrowAction ?? null,
        txHash: escrowTxHash ?? challenge.txHash ?? null,
        pioneer: {
          ...authoritativeStanding,
          userId: resolvedUserId,
          soloHostId: resolvedSoloHostId,
          nodeId: resolvedNodeId,
        },
      },
      { status: 200 }
    );

    if (
      challenge.purpose === "LOGIN" &&
      isActiveStandingForPassport(authoritativeStanding)
    ) {
      setMeshSessionCookie(response, req, authoritativeStanding.uid);
      clearDemoSessionCookie(response, req);
      attachPassportCookie(
        response,
        {
          uid: authoritativeStanding.uid,
          username: authoritativeStanding.username,
          tier: authoritativeStanding.tier,
          chamber: authoritativeStanding.assignedChamber,
          active: true,
          isFounder:
            Boolean(authoritativeStanding.isFounder) ||
            isFounderUid(authoritativeStanding.uid),
          issuedAt: Date.now(),
        },
        { crossSiteHttps: isRequestHttps(req) }
      );
    }

    return response;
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
  } finally {
    if (lockedChallengeId) {
      inFlightChallengeIds.delete(lockedChallengeId);
    }
  }
}
