// Location: app/api/engage-stasis/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const citizenUid = String(
      body?.citizen_uid || body?.uid || request.headers.get("x-pioneer-uid") || ""
    ).trim();
    const reason = String(body?.reason || "Emergency self-freeze engaged by Pioneer").trim();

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
  } catch (error: any) {
    console.error("[STASIS_ENGAGE_ERROR]:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to engage account lock." },
      { status: 500 }
    );
  }
}
