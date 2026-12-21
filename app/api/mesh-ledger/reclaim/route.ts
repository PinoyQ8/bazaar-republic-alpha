// Location: app/api/mesh-ledger/reclaim/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  authorizeMutatingRoute,
  isNodeBlockedForStandardMutation,
} from "@/lib/auth/route-guards";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(req: NextRequest) {
  const guard = await authorizeMutatingRoute(req, "ADMIN_MUTATION");
  if (!guard.ok) return guard.response;

  try {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const activeUid = typeof body?.activeUid === "string" ? body.activeUid.trim() : "";
    const quarantinedUid =
      typeof body?.quarantinedUid === "string" ? body.quarantinedUid.trim() : "";

    if (!activeUid || !quarantinedUid || activeUid === quarantinedUid) {
      return NextResponse.json(
        { success: false, error: "INVALID_RECLAIM_TARGET_PAIR" },
        { status: 400 }
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const [qNode, activeNode] = await Promise.all([
        tx.pioneerNode.findUnique({
          where: { uid: quarantinedUid },
          select: {
            uid: true,
            mbzrBalance: true,
            status: true,
            quarantineStatus: true,
            isFrozen: true,
          },
        }),
        tx.pioneerNode.findUnique({
          where: { uid: activeUid },
          select: {
            uid: true,
            status: true,
            quarantineStatus: true,
            isFrozen: true,
            isUnderRemoteRescue: true,
          },
        }),
      ]);

      if (!qNode) {
        throw new Error("QUARANTINED_NODE_NOT_FOUND");
      }
      if (!activeNode) {
        throw new Error("ACTIVE_NODE_NOT_FOUND");
      }
      if (isNodeBlockedForStandardMutation(activeNode)) {
        throw new Error("DESTINATION_NODE_SANCTIONED");
      }

      const reclaimAmount = Number(qNode.mbzrBalance || 0);
      if (!Number.isFinite(reclaimAmount) || reclaimAmount <= 0) {
        return { reclaimed: 0 };
      }

      await tx.pioneerNode.update({
        where: { uid: quarantinedUid },
        data: { mbzrBalance: 0, status: "FROZEN", isFrozen: true },
      });

      await tx.pioneerNode.update({
        where: { uid: activeUid },
        data: { mbzrBalance: { increment: reclaimAmount } },
      });

      return { reclaimed: reclaimAmount };
    });

    return NextResponse.json(
      {
        success: true,
        authorizedBy: guard.callerUid,
        result,
      },
      { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error: unknown) {
    const code = error instanceof Error ? error.message : "";
    if (code === "QUARANTINED_NODE_NOT_FOUND" || code === "ACTIVE_NODE_NOT_FOUND") {
      return NextResponse.json({ success: false, error: code }, { status: 404 });
    }
    if (code === "DESTINATION_NODE_SANCTIONED") {
      return NextResponse.json({ success: false, error: code }, { status: 403 });
    }
    console.error("[POST /api/mesh-ledger/reclaim]:", error);
    return NextResponse.json(
      { success: false, error: "LEDGER_RECLAIM_FAILED" },
      { status: 500 }
    );
  }
}
