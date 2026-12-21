// Location: app/api/mesh-admin/quarantine/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authorizeMutatingRoute } from "@/lib/auth/route-guards";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(req: NextRequest) {
  const guard = await authorizeMutatingRoute(req, "ADMIN_MUTATION");
  if (!guard.ok) return guard.response;

  try {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const uid = typeof body?.uid === "string" ? body.uid.trim() : "";
    const reason =
      typeof body?.reason === "string" && body.reason.trim()
        ? body.reason.trim().slice(0, 240)
        : "Protocol violation quarantine";

    if (!uid) {
      return NextResponse.json(
        { success: false, error: "MISSING_UID" },
        { status: 400 }
      );
    }

    const existing = await prisma.pioneerNode.findUnique({
      where: { uid },
      select: { uid: true },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: "PIONEER_NODE_NOT_FOUND" },
        { status: 404 }
      );
    }

    const quarantinedNode = await prisma.pioneerNode.update({
      where: { uid },
      data: {
        status: "QUARANTINED",
        quarantineStatus: "QUARANTINED",
        isFrozen: true,
        freezeReason: reason,
        quarantineReason: reason,
        quarantineDate: new Date(),
      },
      select: {
        uid: true,
        username: true,
        status: true,
        quarantineStatus: true,
        isFrozen: true,
        freezeReason: true,
        quarantineDate: true,
      },
    });

    return NextResponse.json(
      {
        success: true,
        quarantinedBy: guard.callerUid,
        node: quarantinedNode,
      },
      { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error: unknown) {
    console.error("[POST /api/mesh-admin/quarantine]:", error);
    return NextResponse.json(
      { success: false, error: "QUARANTINE_MUTATION_FAILED" },
      { status: 500 }
    );
  }
}
