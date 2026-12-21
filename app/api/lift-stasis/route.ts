// Location: app/api/lift-stasis/route.ts
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { NextRequest, NextResponse } from "next/server";
import { validateToken } from "@/lib/auth/token-validation";
import { readMeshSessionCookie } from "@/lib/solohost-auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

function extractSealedHeirAddresses(payloadRaw: string): string[] {
  try {
    const parsed = JSON.parse(payloadRaw || "{}");
    if (!Array.isArray(parsed?.heirs)) return [];
    return parsed.heirs
      .map((h: { address?: unknown }) => String(h?.address || "").trim())
      .filter((addr: string) => addr.length > 0);
  } catch {
    return [];
  }
}

export async function POST(request: NextRequest) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(request);
  if (demoBlock) return demoBlock;

  try {
    const body = await request.json().catch(() => ({}));
    const citizenUid = String(body?.citizen_uid || body?.uid || "").trim();
    const vector = String(body?.vector || "").trim().toUpperCase();

    if (
      !citizenUid ||
      (vector !== "PIONEER_RECLAIM" && vector !== "HEIR_TRANSFER")
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Valid citizen_uid and recovery vector are required.",
        },
        { status: 400 }
      );
    }

    const node = await prisma.pioneerNode.findFirst({
      where: {
        OR: [
          { uid: citizenUid },
          { username: citizenUid },
          { walletAddress: citizenUid },
        ],
      },
    });

    if (!node) {
      return NextResponse.json(
        { success: false, message: "Pioneer account not found in bzr-db." },
        { status: 404 }
      );
    }

    // Keep checkNodeStanding: false here so a self-frozen Pioneer calling PIONEER_RECLAIM
    // is not locked out before reclaim/sanction evaluation below.
    const authHeader = request.headers.get("authorization");
    const bodyToken =
      typeof body?.accessToken === "string" ? body.accessToken : null;
    const hasToken =
      Boolean(authHeader && authHeader.trim().length > 0) ||
      Boolean(bodyToken && bodyToken.trim().length > 0);
    const sessionCookieUid = readMeshSessionCookie(request);

    let callerUid = "";

    if (hasToken) {
      const auth = await validateToken({
        authorizationHeader: authHeader,
        token: bodyToken,
        kind: "PI_OAUTH_BEARER",
        checkNodeStanding: false,
      });
      if (!auth.ok || !auth.uid) {
        const code = auth.code ?? "INVALID_TOKEN";
        return NextResponse.json(
          {
            success: false,
            code,
            message:
              code === "UPSTREAM_UNAVAILABLE"
                ? "Pi identity verification service is temporarily unreachable."
                : "Invalid or expired Pi Browser session. Tap Verify with Pi Browser and retry.",
          },
          { status: auth.ok ? 401 : auth.httpStatus }
        );
      }
      callerUid = auth.uid;
    } else {
      const isNonProd = process.env.NODE_ENV !== "production";
      const hasMatchingCookie =
        isNonProd && Boolean(sessionCookieUid) && sessionCookieUid === node.uid;
      const hasExplicitDevOverride =
        isNonProd &&
        process.env.ALLOW_DEV_ROLE_OVERRIDE === "true" &&
        request.headers.get("x-pioneer-local") === "1";

      if (!hasMatchingCookie && !hasExplicitDevOverride) {
        return NextResponse.json(
          {
            success: false,
            code: "MISSING_TOKEN",
            message:
              "Sign in with Pi Browser to authorize account recovery.",
          },
          { status: 401 }
        );
      }
      callerUid = node.uid;
    }

    const now = new Date();
    const isReclaim = vector === "PIONEER_RECLAIM";

    if (isReclaim) {
      // Compare verified Pi UID against canonical node.uid (works even if username/wallet was passed)
      if (callerUid !== node.uid) {
        return NextResponse.json(
          {
            success: false,
            code: "TOKEN_UID_MISMATCH",
            message: "Verified Pi session does not match this account.",
          },
          { status: 403 }
        );
      }

      // Never allow self-unban of administratively quarantined, suspended, or remote-rescue accounts
      const currentStatus = String(node.status || "").toUpperCase();
      const currentQuarantine = String(node.quarantineStatus || "").toUpperCase();
      if (
        currentStatus === "QUARANTINED" ||
        currentStatus === "SUSPENDED" ||
        currentQuarantine === "QUARANTINED" ||
        currentQuarantine === "REVOKED" ||
        node.isUnderRemoteRescue
      ) {
        return NextResponse.json(
          {
            success: false,
            code: "NODE_SANCTIONED",
            message:
              "This account is under administrative quarantine or suspension and cannot be self-unfrozen.",
          },
          { status: 403 }
        );
      }

      await prisma.$transaction([
        prisma.pioneerNode.update({
          where: { id: node.id },
          data: {
            isFrozen: false,
            status: "ACTIVE",
            freezeReason: null,
            lastActivityTimestamp: now,
            lastHeartbeat: now,
          },
        }),
        prisma.auditLog.create({
          data: {
            action: "VAULT_STASIS_LIFTED",
            nodeId: node.uid,
            payload: JSON.stringify({
              citizenUid: node.uid,
              verifiedByUid: callerUid,
              vector,
              liftedAt: now.toISOString(),
            }),
          },
        }),
      ]);
    } else {
      // Verify HEIR_TRANSFER caller is not frozen, quarantined, suspended, or under remote rescue
      const callerNode =
        callerUid === node.uid
          ? node
          : await prisma.pioneerNode.findUnique({
              where: { uid: callerUid },
              select: {
                uid: true,
                walletAddress: true,
                isFrozen: true,
                status: true,
                quarantineStatus: true,
                isUnderRemoteRescue: true,
              },
            });

      const callerStatus = String(callerNode?.status || "").toUpperCase();
      const callerQuarantine = String(
        callerNode?.quarantineStatus || ""
      ).toUpperCase();
      if (
        !callerNode ||
        callerNode.isFrozen === true ||
        callerStatus === "FROZEN" ||
        callerStatus === "QUARANTINED" ||
        callerStatus === "SUSPENDED" ||
        callerQuarantine === "QUARANTINED" ||
        callerQuarantine === "REVOKED" ||
        Boolean(callerNode.isUnderRemoteRescue)
      ) {
        return NextResponse.json(
          {
            success: false,
            code: "NODE_SANCTIONED",
            message:
              "Sanctioned or frozen accounts cannot initiate an heir transfer.",
          },
          { status: 403 }
        );
      }

      const latestHeirSeal = await prisma.auditLog.findFirst({
        where: {
          nodeId: { in: [node.id, node.uid] },
          action: "REGISTRY_SEALED",
        },
        orderBy: { timestamp: "desc" },
      });

      if (!latestHeirSeal) {
        return NextResponse.json(
          {
            success: false,
            message: "No sealed heir registry found for this account.",
          },
          { status: 409 }
        );
      }

      // Require caller to be either the account owner or a designated heir wallet from the sealed registry
      if (callerUid !== node.uid) {
        const sealedAddresses = extractSealedHeirAddresses(
          latestHeirSeal.payload
        );
        const callerWallet = (callerNode.walletAddress || "").trim();
        const isDesignatedHeir =
          Boolean(callerWallet) && sealedAddresses.includes(callerWallet);

        if (!isDesignatedHeir) {
          return NextResponse.json(
            {
              success: false,
              message:
                "Only the account owner or a designated heir from the sealed registry can initiate heir transfer review.",
            },
            { status: 403 }
          );
        }
      }

      await prisma.auditLog.create({
        data: {
          action: "HEIR_TRANSFER_INITIATED",
          nodeId: node.uid,
          payload: JSON.stringify({
            citizenUid: node.uid,
            requestedByUid: callerUid,
            vector,
            heirSealId: latestHeirSeal.id,
            initiatedAt: now.toISOString(),
          }),
        },
      });
    }

    const newStatus = isReclaim ? "ACTIVE" : "HEIR_TRANSFER_PENDING";
    return NextResponse.json(
      {
        success: true,
        message: isReclaim
          ? "Account lock lifted and access restored."
          : "Heir transfer review initiated against sealed registry.",
        uid: node.uid,
        new_status: newStatus,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error("[STASIS_LIFT_ERROR]:", error);
    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error ? error.message : "Account recovery failed.",
      },
      { status: 500 }
    );
  }
}
