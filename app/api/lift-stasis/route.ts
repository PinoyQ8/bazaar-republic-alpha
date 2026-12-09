// Location: app/api/lift-stasis/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

async function verifyBearerUid(token: string): Promise<string | null> {
  try {
    const res = await fetch("https://api.minepi.com/v2/me", {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as { uid?: string } | null;
    return typeof data?.uid === "string" && data.uid.trim() ? data.uid.trim() : null;
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const citizenUid = String(body?.citizen_uid || body?.uid || "").trim();
    const vector = String(body?.vector || "").trim().toUpperCase();

    if (!citizenUid || (vector !== "PIONEER_RECLAIM" && vector !== "HEIR_TRANSFER")) {
      return NextResponse.json(
        { success: false, message: "Valid citizen_uid and recovery vector are required." },
        { status: 400 }
      );
    }

    const authHeader = (request.headers.get("authorization") || "").trim();
    const bearer = authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : "";

    const allowNonProd = process.env.NODE_ENV !== "production";
    if (bearer) {
      const verifiedUid = await verifyBearerUid(bearer);
      if (!verifiedUid || (vector === "PIONEER_RECLAIM" && verifiedUid !== citizenUid)) {
        return NextResponse.json(
          { success: false, message: "Verified Pi session does not match this account." },
          { status: 403 }
        );
      }
    } else if (!allowNonProd) {
      return NextResponse.json(
        { success: false, message: "Sign in with Pi Browser to authorize account recovery." },
        { status: 401 }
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

    const now = new Date();
    const isReclaim = vector === "PIONEER_RECLAIM";

    if (isReclaim) {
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

      await prisma.auditLog.create({
        data: {
          action: "HEIR_TRANSFER_INITIATED",
          nodeId: node.uid,
          payload: JSON.stringify({
            citizenUid: node.uid,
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
        new_status: newStatus,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error("[STASIS_LIFT_ERROR]:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Account recovery failed." },
      { status: 500 }
    );
  }
}
