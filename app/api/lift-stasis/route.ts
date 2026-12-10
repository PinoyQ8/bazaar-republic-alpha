// Location: app/api/lift-stasis/route.ts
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
    if (!res.ok) return { ok: false, status: 401 };
    const data = (await res.json().catch(() => null)) as { uid?: string } | null;
    const uid = typeof data?.uid === "string" ? data.uid.trim() : "";
    if (!uid) return { ok: false, status: 502 };
    return { ok: true, uid };
  } catch {
    return { ok: false, status: 503 };
  }
}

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

    const authHeader = (request.headers.get("authorization") || "").trim();
    const bearer = authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : "";
    const sessionCookieUid = (
      request.cookies.get("mesh_session")?.value || ""
    ).trim();

    let callerUid = "";

    if (bearer) {
      const verified = await verifyBearerUid(bearer);
      if (!verified.ok || !verified.uid) {
        return NextResponse.json(
          {
            success: false,
            message:
              verified.status === 503
                ? "Pi identity verification service is temporarily unreachable."
                : "Invalid or expired Pi Browser session. Tap Verify with Pi Browser and retry.",
          },
          { status: verified.status === 503 ? 503 : 401 }
        );
      }
      callerUid = verified.uid;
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
        const callerNode = await prisma.pioneerNode.findUnique({
          where: { uid: callerUid },
          select: { walletAddress: true },
        });
        const callerWallet = (callerNode?.walletAddress || "").trim();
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
