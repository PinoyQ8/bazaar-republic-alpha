// Location: app/api/founder/succession/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const INACTIVITY_DAYS = 90;
const GRACE_PERIOD_DAYS = 14;

type SuccessionAction = "PING" | "TRIGGER_GRACE" | "RETIRE_FOUNDER";
type SuccessionState =
  | "FOUNDER_ACTIVE"
  | "SUCCESSION_GRACE"
  | "DESCENDANTS_ACTIVE";

interface PiMeResponse {
  uid?: string;
  username?: string;
}

type VerifiedCaller =
  | { ok: true; uid: string; username?: string; via: "PI_V2_ME" | "DEV_LOCAL" }
  | { ok: false; status: number; error: string };

function getConfiguredFounderUid(): string {
  return (process.env.FOUNDER_PI_UID || "").trim();
}

function isFounderAnchor(
  uid: string,
  record?: { tier?: string | null; role?: string | null } | null
): boolean {
  const configuredFounderUid = getConfiguredFounderUid();
  if (configuredFounderUid && uid === configuredFounderUid) {
    return true;
  }

  const tier = String(record?.tier || "").toUpperCase();
  const role = String(record?.role || "").toUpperCase();
  return tier === "BAZAAR_FOUNDER" || role.includes("FOUNDER");
}

async function verifyPiBearerToken(accessToken: string): Promise<VerifiedCaller> {
  try {
    const res = await fetch("https://api.minepi.com/v2/me", {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      return {
        ok: false,
        status: 401,
        error: "INVALID_PI_ACCESS_TOKEN",
      };
    }

    const payload = (await res.json().catch(() => null)) as PiMeResponse | null;
    const verifiedUid = typeof payload?.uid === "string" ? payload.uid.trim() : "";
    const username =
      typeof payload?.username === "string" ? payload.username.trim() : undefined;

    if (!verifiedUid) {
      return {
        ok: false,
        status: 502,
        error: "MALFORMED_PI_ME_RESPONSE",
      };
    }

    return {
      ok: true,
      uid: verifiedUid,
      username,
      via: "PI_V2_ME",
    };
  } catch {
    return {
      ok: false,
      status: 503,
      error: "PI_IDENTITY_SERVICE_UNAVAILABLE",
    };
  }
}

async function writeSuccessionAudit(
  db: any,
  params: {
    action: string;
    uid: string;
    nodeId?: string | null;
    details: Record<string, unknown>;
  }
) {
  if (!db?.auditLog?.create) return;
  try {
    await db.auditLog.create({
      data: {
        action: params.action,
        payload: JSON.stringify({
          uid: params.uid,
          ...params.details,
        }),
        nodeId: params.nodeId ?? params.uid,
        timestamp: new Date(),
      },
    });
  } catch (auditErr) {
    console.warn("[FOUNDER_SUCCESSION_AUDIT_WARN]:", auditErr);
  }
}

function parseAuditJson(raw: unknown): Record<string, any> | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const configuredFounderUid = getConfiguredFounderUid();
    const requestedUid = (
      searchParams.get("uid") ||
      configuredFounderUid ||
      "BAZAAR_FOUNDER"
    ).trim();

    const db = prisma as any;
    const node = await db.pioneerNode?.findUnique({
      where: { uid: requestedUid },
    });

    const nodeIds = Array.from(new Set([node?.id, requestedUid].filter(Boolean)));
    const latestEvent =
      db.auditLog?.findFirst && nodeIds.length > 0
        ? await db.auditLog.findFirst({
            where: {
              nodeId: { in: nodeIds },
              action: {
                in: [
                  "FOUNDER_HEARTBEAT_PING",
                  "FOUNDER_SUCCESSION_GRACE_TRIGGERED",
                  "FOUNDER_RETIRED_DESCENDANTS_ACTIVE",
                ],
              },
            },
            orderBy: { timestamp: "desc" },
          })
        : null;

    const latestPayload = parseAuditJson(latestEvent?.payload);
    const now = Date.now();
    const inactivityMs = INACTIVITY_DAYS * 24 * 60 * 60 * 1000;

    const roleUpper = String(node?.role || "").toUpperCase();
    let state: SuccessionState = "FOUNDER_ACTIVE";

    if (roleUpper === "FOUNDER_RETIRED") {
      state = "DESCENDANTS_ACTIVE";
    } else if (
      latestEvent?.action === "FOUNDER_SUCCESSION_GRACE_TRIGGERED" &&
      latestPayload?.graceEndsAt &&
      new Date(String(latestPayload.graceEndsAt)).getTime() > now
    ) {
      state = "SUCCESSION_GRACE";
    }

    const lastCheckInDate =
      node?.lastHeartbeat ||
      node?.lastActivityTimestamp ||
      latestEvent?.timestamp ||
      new Date();
    const lastCheckInIso = new Date(lastCheckInDate).toISOString();

    return NextResponse.json(
      {
        success: true,
        uid: requestedUid,
        state,
        descendantsStatus:
          state === "DESCENDANTS_ACTIVE"
            ? "ACTIVE"
            : state === "SUCCESSION_GRACE"
            ? "STANDBY"
            : "DORMANT",
        lastCheckIn: lastCheckInIso,
        nextInactivityDueAt: new Date(
          new Date(lastCheckInIso).getTime() + inactivityMs
        ).toISOString(),
        graceEndsAt:
          state === "SUCCESSION_GRACE" && latestPayload?.graceEndsAt
            ? String(latestPayload.graceEndsAt)
            : null,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    console.error("[FOUNDER_SUCCESSION_GET_ERROR]:", err);
    return NextResponse.json(
      { success: false, error: "FAILED_TO_LOAD_SUCCESSION_STATE" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));

    const authHeader = (req.headers.get("authorization") || "").trim();
    const headerToken = authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : "";
    const accessToken =
      typeof body?.accessToken === "string" && body.accessToken.trim()
        ? body.accessToken.trim()
        : headerToken;

    const allowNonProdOffline =
      process.env.NODE_ENV !== "production" &&
      (req.headers.get("x-solohost-offline") === "1" ||
        req.headers.get("x-pioneer-local") === "1");

    const requestedUid = String(
      body?.uid || body?.targetUid || getConfiguredFounderUid() || ""
    ).trim();

    let callerUid = "";
    if (accessToken) {
      const verified = await verifyPiBearerToken(accessToken);
      if (!verified.ok) {
        return NextResponse.json(
          { success: false, error: verified.error },
          { status: verified.status }
        );
      }
      callerUid = verified.uid;
    } else if (allowNonProdOffline) {
      if (!requestedUid) {
        return NextResponse.json(
          { success: false, error: "MISSING_FOUNDER_UID" },
          { status: 400 }
        );
      }
      callerUid = requestedUid;
    } else {
      return NextResponse.json(
        { success: false, error: "MISSING_PI_ACCESS_TOKEN" },
        { status: 401 }
      );
    }

    if (requestedUid && requestedUid !== callerUid) {
      return NextResponse.json(
        {
          success: false,
          error: "FORBIDDEN: Caller identity does not match target Founder UID.",
        },
        { status: 403 }
      );
    }

    const configuredFounderUid = getConfiguredFounderUid();
    if (configuredFounderUid && callerUid !== configuredFounderUid) {
      return NextResponse.json(
        {
          success: false,
          error: "FORBIDDEN: Verified caller is not the configured Founder UID.",
        },
        { status: 403 }
      );
    }

    const action = String(body?.action || "PING")
      .trim()
      .toUpperCase() as SuccessionAction;

    const db = prisma as any;
    const node = await db.pioneerNode?.findUnique({
      where: { uid: callerUid },
    });

    const record = node as {
      id?: string;
      uid?: string;
      tier?: string | null;
      role?: string | null;
      status?: string | null;
      isFrozen?: boolean | null;
    } | null;

    if (!record || record.isFrozen || !isFounderAnchor(callerUid, record)) {
      return NextResponse.json(
        { success: false, error: "FORBIDDEN: Active Founder anchor required." },
        { status: 403 }
      );
    }

    const now = new Date();
    const inactivityMs = INACTIVITY_DAYS * 24 * 60 * 60 * 1000;
    const graceMs = GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000;

    if (action === "PING") {
      await db.pioneerNode.update({
        where: { uid: callerUid },
        data: {
          status: "ACTIVE",
          role: "BAZAAR_FOUNDER",
          lastActivityTimestamp: now,
          lastHeartbeat: now,
        },
      });

      const nextInactivityDueAt = new Date(
        now.getTime() + inactivityMs
      ).toISOString();

      await writeSuccessionAudit(db, {
        action: "FOUNDER_HEARTBEAT_PING",
        uid: callerUid,
        nodeId: record.id,
        details: {
          state: "FOUNDER_ACTIVE",
          descendantsStatus: "DORMANT",
          lastCheckIn: now.toISOString(),
          nextInactivityDueAt,
        },
      });

      return NextResponse.json({
        success: true,
        uid: callerUid,
        state: "FOUNDER_ACTIVE" satisfies SuccessionState,
        descendantsStatus: "DORMANT",
        lastCheckIn: now.toISOString(),
        nextInactivityDueAt,
      });
    }

    if (action === "TRIGGER_GRACE") {
      const graceEndsAt = new Date(now.getTime() + graceMs).toISOString();

      await db.pioneerNode.update({
        where: { uid: callerUid },
        data: {
          lastActivityTimestamp: now,
        },
      });

      await writeSuccessionAudit(db, {
        action: "FOUNDER_SUCCESSION_GRACE_TRIGGERED",
        uid: callerUid,
        nodeId: record.id,
        details: {
          state: "SUCCESSION_GRACE",
          descendantsStatus: "STANDBY",
          triggeredAt: now.toISOString(),
          graceEndsAt,
        },
      });

      return NextResponse.json({
        success: true,
        uid: callerUid,
        state: "SUCCESSION_GRACE" satisfies SuccessionState,
        descendantsStatus: "STANDBY",
        triggeredAt: now.toISOString(),
        graceEndsAt,
      });
    }

    if (action === "RETIRE_FOUNDER") {
      const retiredAt = now.toISOString();

      await db.pioneerNode.update({
        where: { uid: callerUid },
        data: {
          role: "FOUNDER_RETIRED",
          lastActivityTimestamp: now,
        },
      });

      await writeSuccessionAudit(db, {
        action: "FOUNDER_RETIRED_DESCENDANTS_ACTIVE",
        uid: callerUid,
        nodeId: record.id,
        details: {
          state: "DESCENDANTS_ACTIVE",
          descendantsStatus: "ACTIVE",
          retiredAt,
        },
      });

      return NextResponse.json({
        success: true,
        uid: callerUid,
        state: "DESCENDANTS_ACTIVE" satisfies SuccessionState,
        descendantsStatus: "ACTIVE",
        retiredAt,
      });
    }

    return NextResponse.json(
      { success: false, error: "UNSUPPORTED_SUCCESSION_ACTION" },
      { status: 400 }
    );
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to process succession action.";
    console.error("[FOUNDER_SUCCESSION_ERROR]:", err);
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}