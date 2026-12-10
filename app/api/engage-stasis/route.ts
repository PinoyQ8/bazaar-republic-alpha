// Location: app/api/engage-stasis/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

async function verifyBearerUid(token: string): Promise<{
  ok: boolean;
  uid?: string;
  status?: number;
}> {
  try {
    const res = await fetch("https://api.minepi.com/v2/me", {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return { ok: false, status: 401 };
    }
    const data = (await res.json().catch(() => null)) as { uid?: string } | null;
    const uid = typeof data?.uid === "string" ? data.uid.trim() : "";
    if (!uid) {
      return { ok: false, status: 502 };
    }
    return { ok: true, uid };
  } catch {
    return { ok: false, status: 503 };
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const citizenUid = String(
      body?.citizen_uid || body?.uid || request.headers.get("x-pioneer-uid") || ""
    ).trim();
    const reason = String(
      body?.reason || "Emergency self-freeze engaged by Pioneer"
    )
      .trim()
      .slice(0, 240);

    if (!citizenUid) {
      return NextResponse.json(
        { success: false, message: "Missing Citizen UID." },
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

    // Authenticate caller and verify ownership of the target PioneerNode
    const authHeader = (request.headers.get("authorization") || "").trim();
    const bearer = authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : "";
    const sessionCookieUid = (
      request.cookies.get("mesh_session")?.value || ""
    ).trim();

    let initiatedByUid = "";

    if (bearer) {
      const verified = await verifyBearerUid(bearer);
      if (!verified.ok || !verified.uid) {
        return NextResponse.json(
          {
            success: false,
            message:
              verified.status === 503
                ? "Pi identity verification service is temporarily unreachable."
                : "Invalid or expired Pi Browser session. Please sign in again.",
          },
          { status: verified.status === 503 ? 503 : 401 }
        );
      }
      if (verified.uid !== node.uid) {
        return NextResponse.json(
          {
            success: false,
            message: "Verified Pi session does not own this account.",
          },
          { status: 403 }
        );
      }
      initiatedByUid = verified.uid;
    } else {
      const isNonProd = process.env.NODE_ENV !== "production";
      const hasMatchingSessionCookie =
        isNonProd && Boolean(sessionCookieUid) && sessionCookieUid === node.uid;
      const hasExplicitDevOverride =
        isNonProd &&
        process.env.ALLOW_DEV_ROLE_OVERRIDE === "true" &&
        request.headers.get("x-pioneer-local") === "1";

      if (!hasMatchingSessionCookie && !hasExplicitDevOverride) {
        return NextResponse.json(
          {
            success: false,
            message:
              "Sign in with Pi Browser to authorize an emergency account lock.",
          },
          { status: 401 }
        );
      }
      initiatedByUid = node.uid;
    }

    // Do not overwrite administrative quarantine, suspension, or remote-rescue locks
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
          message:
            "Account is already under administrative quarantine or suspension.",
        },
        { status: 409 }
      );
    }

    // Idempotent response if self-freeze is already active
    if (node.isFrozen && currentStatus === "FROZEN") {
      return NextResponse.json(
        {
          success: true,
          alreadyFrozen: true,
          message: "Account safety lock is already active.",
          uid: node.uid,
          status: "FROZEN",
        },
        { status: 200 }
      );
    }

    const now = new Date();
    await prisma.$transaction([
      prisma.pioneerNode.update({
        where: { id: node.id },
        data: {
          isFrozen: true,
          status: "FROZEN",
          freezeReason: reason,
          lastActivityTimestamp: now,
        },
      }),
      prisma.auditLog.create({
        data: {
          action: "VAULT_STASIS_ENGAGED",
          nodeId: node.uid,
          payload: JSON.stringify({
            citizenUid: node.uid,
            initiatedByUid,
            previousStatus: node.status,
            reason,
            engagedAt: now.toISOString(),
          }),
        },
      }),
    ]);

    return NextResponse.json(
      {
        success: true,
        message: "Account safety lock engaged. Vault write actions are paused.",
        uid: node.uid,
        status: "FROZEN",
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error("[STASIS_ENGAGE_ERROR]:", error);
    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to engage account lock.",
      },
      { status: 500 }
    );
  }
}
