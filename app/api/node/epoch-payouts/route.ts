// Location: app/api/node/epoch-payouts/route.ts
import { NextRequest, NextResponse } from "next/server";
import {
  listCentralSoloHostEpochPayouts,
  runCentralSoloHostEpochPayout,
} from "@/lib/solohost-epoch-payout";
import {
  getAuthoritativePioneerByUid,
  readMeshSessionCookie,
} from "@/lib/solohost-auth";
import {
  BLOCKED_STANDING,
  hasBlockedQuarantineStatus,
  safeEqualSecret,
} from "@/lib/auth/route-guards";
import { isValidSoloHostUserId } from "@/lib/solohost-identity";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function parseOptionalBoolean(raw: string | null): boolean | null {
  if (raw === null) return null;
  const norm = raw.trim().toLowerCase();
  if (norm === "true" || norm === "1") return true;
  if (norm === "false" || norm === "0") return false;
  return null;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const epochId = searchParams.get("epochId")?.trim() || null;
    const userId = searchParams.get("userId")?.trim() || null;
    const batchId = searchParams.get("batchId")?.trim() || null;
    const isSandboxParam = searchParams.get("isSandbox");
    const limitParam = searchParams.get("limit");

    if (userId && !isValidSoloHostUserId(userId)) {
      return NextResponse.json(
        {
          success: false,
          error: "INVALID_USER_ID_FILTER",
          message: "userId filter must be a canonical BZR-USR-* identifier.",
        },
        { status: 400 }
      );
    }

    const parsedLimit = limitParam ? Number(limitParam) : undefined;
    const result = await listCentralSoloHostEpochPayouts({
      epochId,
      userId,
      batchId,
      isSandbox: parseOptionalBoolean(isSandboxParam),
      limit:
        typeof parsedLimit === "number" && Number.isFinite(parsedLimit)
          ? parsedLimit
          : undefined,
    });

    return NextResponse.json(
      {
        success: true,
        ...result,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store, max-age=0" },
      }
    );
  } catch (err: unknown) {
    const message =
      err instanceof Error
        ? err.message
        : "Failed to query epoch payout batches and ledger entries.";
    console.error("[GET /api/node/epoch-payouts]:", message);
    return NextResponse.json(
      { success: false, error: "EPOCH_LEDGER_READ_FAULT", message },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        {
          success: false,
          error: "INVALID_JSON",
          message: "Request body must be valid JSON.",
        },
        { status: 400 }
      );
    }

    const dryRun = Boolean(body?.dryRun);
    const expectedAdminSecret = process.env.ADMIN_SECRET?.trim() || "";
    const providedHeaderSecret = req.headers.get("x-admin-secret")?.trim() || "";

    let authorizedByAdminSecret = false;
    if (providedHeaderSecret) {
      if (!expectedAdminSecret || !safeEqualSecret(providedHeaderSecret, expectedAdminSecret)) {
        return NextResponse.json(
          {
            success: false,
            error: "UNAUTHORIZED_EPOCH_DISPATCH",
            message: "Provided admin secret is invalid.",
          },
          { status: 401 }
        );
      }
      authorizedByAdminSecret = true;
    }

    // Derive actor provenance strictly from verified credentials (never accept body.adminSecret or body.initiatedBy)
    let initiatedBy: string | null = authorizedByAdminSecret ? "ADMIN_SECRET" : null;
    let authorizedBySession = false;

    const sessionUid = readMeshSessionCookie(req);
    if (sessionUid) {
      const sessionRes = await getAuthoritativePioneerByUid(sessionUid).catch(
        () => null
      );
      if (sessionRes && sessionRes.ok) {
        const standing = sessionRes.standing;
        const pioneerRecord = sessionRes.pioneer as {
          isUnderRemoteRescue?: boolean | null;
          quarantineStatus?: string | null;
        } | null;
        const statusUpper = String(standing.status || "").trim().toUpperCase();
        if (
          standing.isFrozen ||
          Boolean(pioneerRecord?.isUnderRemoteRescue) ||
          hasBlockedQuarantineStatus(pioneerRecord?.quarantineStatus) ||
          BLOCKED_STANDING.has(statusUpper)
        ) {
          return NextResponse.json(
            {
              success: false,
              error: "NODE_SANCTIONED",
              message:
                "Caller node is frozen, quarantined, suspended, revoked, or under remote rescue.",
            },
            { status: 403 }
          );
        }
        if (!authorizedByAdminSecret && !standing.isFounder) {
          return NextResponse.json(
            {
              success: false,
              error: "FOUNDER_CLEARANCE_REQUIRED",
              message:
                "Epoch payout dispatch requires Founder standing or valid x-admin-secret header.",
            },
            { status: 403 }
          );
        }
        initiatedBy = standing.userId || sessionUid;
        authorizedBySession = true;
      }
    }

    if (!authorizedByAdminSecret && !authorizedBySession) {
      return NextResponse.json(
        {
          success: false,
          error: "UNAUTHORIZED_EPOCH_DISPATCH",
          message:
            "Valid x-admin-secret header or verified active Founder session is required.",
        },
        { status: 401 }
      );
    }

    const result = await runCentralSoloHostEpochPayout({
      epochId: typeof body?.epochId === "string" ? body.epochId : "",
      batchId: typeof body?.batchId === "string" ? body.batchId : undefined,
      dryRun,
      isSandbox:
        typeof body?.isSandbox === "boolean" ? body.isSandbox : undefined,
      poolPiStroops: body?.poolPiStroops as string | number | bigint | undefined,
      poolPi: body?.poolPi as string | number | undefined,
      poolMbzr: body?.poolMbzr as string | number | undefined,
      poolMbzrSubunits: body?.poolMbzrSubunits as
        | string
        | number
        | bigint
        | undefined,
      recipientUserIds: Array.isArray(body?.recipientUserIds)
        ? (body.recipientUserIds as string[])
        : undefined,
      notes: typeof body?.notes === "string" ? body.notes : undefined,
      initiatedBy,
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          success: false,
          error: result.error,
          message: result.message,
        },
        { status: result.status }
      );
    }

    return NextResponse.json(
      {
        success: true,
        ...result,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store, max-age=0" },
      }
    );
  } catch (err: unknown) {
    const message =
      err instanceof Error
        ? err.message
        : "Unexpected server fault executing epoch payout batch.";
    console.error("[POST /api/node/epoch-payouts]:", message);
    return NextResponse.json(
      { success: false, error: "EPOCH_PAYOUT_ROUTE_FAULT", message },
      { status: 500 }
    );
  }
}