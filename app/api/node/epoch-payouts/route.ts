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
    const providedSecret =
      (typeof req.headers.get("x-admin-secret") === "string"
        ? req.headers.get("x-admin-secret")?.trim()
        : "") ||
      (typeof body?.adminSecret === "string" ? body.adminSecret.trim() : "");

    if (providedSecret && expectedAdminSecret && providedSecret !== expectedAdminSecret) {
      return NextResponse.json(
        {
          success: false,
          error: "UNAUTHORIZED_EPOCH_DISPATCH",
          message: "Provided admin secret is invalid.",
        },
        { status: 401 }
      );
    }

    if (
      !dryRun &&
      process.env.REQUIRE_EPOCH_ADMIN_SECRET === "true" &&
      (!expectedAdminSecret || providedSecret !== expectedAdminSecret)
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "UNAUTHORIZED_EPOCH_DISPATCH",
          message: "Valid admin secret is required to commit epoch payouts.",
        },
        { status: 401 }
      );
    }

    // Optional non-secret actor provenance from verified mesh_session cookie
    let initiatedBy: string | null =
      typeof body?.initiatedBy === "string" && body.initiatedBy.trim()
        ? body.initiatedBy.trim()
        : null;
    const sessionUid = readMeshSessionCookie(req);
    if (sessionUid) {
      const sessionRes = await getAuthoritativePioneerByUid(sessionUid).catch(
        () => null
      );
      if (sessionRes && sessionRes.ok) {
        initiatedBy = sessionRes.standing.userId || initiatedBy;
      }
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
