// Location: app/api/reclaim/route.ts
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import {
  authorizeMutatingRoute,
  isNodeBlockedForSelfReclaim,
} from "@/lib/auth/route-guards";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(req: NextRequest) {
  try {
    const guard = await authorizeMutatingRoute(req, "SELF_RECLAIM");
    if (!guard.ok) return guard.response;

    const body = await req.json().catch(() => ({}));
    const requestedUid =
      typeof body?.uid === "string" ? body.uid.trim() : "";

    // Never trust a client-supplied UID override on non-admin reclaim
    if (
      requestedUid &&
      !guard.isFounder &&
      guard.authSource !== "ADMIN_SECRET" &&
      requestedUid !== guard.callerUid
    ) {
      return NextResponse.json(
        {
          success: false,
          code: "TOKEN_UID_MISMATCH",
          error: "Reclaim target UID does not match verified caller.",
        },
        { status: 403 }
      );
    }

    if (guard.authSource === "ADMIN_SECRET" && !requestedUid) {
      return NextResponse.json(
        {
          success: false,
          code: "MISSING_TARGET_UID",
          error: "Admin reclaim requests must specify a target uid.",
        },
        { status: 400 }
      );
    }

    const targetUid =
      (guard.isFounder || guard.authSource === "ADMIN_SECRET") && requestedUid
        ? requestedUid
        : guard.callerUid;

    const node = await prisma.pioneerNode.findUnique({
      where: { uid: targetUid },
      select: {
        uid: true,
        username: true,
        status: true,
        quarantineStatus: true,
        isFrozen: true,
        isUnderRemoteRescue: true,
      },
    });

    if (!node) {
      return NextResponse.json(
        { success: false, error: "PIONEER_NODE_NOT_FOUND" },
        { status: 404 }
      );
    }

    // Block admin sanctions (QUARANTINED / SUSPENDED / REVOKED) and active remote rescue
    if (isNodeBlockedForSelfReclaim(node)) {
      return NextResponse.json(
        {
          success: false,
          code: "NODE_SANCTIONED",
          error: "RECLAIM_BLOCKED_BY_SANCTION",
        },
        { status: 403 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        uid: node.uid,
        username: node.username,
        authSource: guard.authSource,
        message: "IDENTITY_VERIFIED: Reclaim sequence authorized.",
      },
      { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error: unknown) {
    console.error("[API /api/reclaim] Fracture:", error);
    return NextResponse.json(
      { success: false, error: "SYSTEM_FRACTURE: Internal Logic Error" },
      { status: 500 }
    );
  }
}