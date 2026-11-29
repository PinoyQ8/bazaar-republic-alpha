import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const INACTIVITY_DAYS = 90;
const GRACE_PERIOD_DAYS = 14;

type SuccessionAction = "PING" | "TRIGGER_GRACE" | "RETIRE_FOUNDER";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const uid = (searchParams.get("uid") || "BAZAAR_FOUNDER").trim();
    const db = prisma as any;
    const node = await db.pioneerNode?.findUnique({ where: { uid } });

    const latestEvent = node
      ? await db.auditLog?.findFirst({
          where: {
            nodeId: node.id ?? uid,
            action: {
              in: [
                "FOUNDER_HEARTBEAT_PING",
                "SUCCESSION_GRACE_TRIGGERED",
                "FOUNDER_RETIRED_DESCENDANTS_ACTIVE",
              ],
            },
          },
          orderBy: { timestamp: "desc" },
        })
      : null;

    const parsed = latestEvent?.payload ? JSON.parse(latestEvent.payload) : null;
    return NextResponse.json({
      success: true,
      uid,
      state: parsed?.state ?? "FOUNDER_ACTIVE",
      lastCheckIn:
        parsed?.lastCheckIn ??
        node?.lastHeartbeat?.toISOString?.() ??
        new Date().toISOString(),
      graceEndsAt: parsed?.graceEndsAt ?? null,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to load succession status.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const uid = String(body?.uid || "").trim();
    const action = String(body?.action || "PING")
      .trim()
      .toUpperCase() as SuccessionAction;

    if (!uid) {
      return NextResponse.json(
        { success: false, error: "MISSING_FOUNDER_UID" },
        { status: 400 }
      );
    }

    const db = prisma as any;
    const node = await db.pioneerNode.findUnique({ where: { uid } });
    const record = node as {
      id?: string;
      uid: string;
      tier?: string | null;
      status?: string | null;
      isFrozen?: boolean | null;
    } | null;

    const isFounder =
      Boolean(record) && String(record?.tier || "").toUpperCase() === "BAZAAR_FOUNDER";

    if (!isFounder || record?.isFrozen) {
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
        where: { uid },
        data: {
          status: "ACTIVE",
          lastActivityTimestamp: now,
          lastHeartbeat: now,
        },
      });

      if (db.auditLog?.create) {
        await db.auditLog.create({
          data: {
            action: "FOUNDER_HEARTBEAT_PING",
            payload: JSON.stringify({
              uid,
              state: "FOUNDER_ACTIVE",
              lastCheckIn: now.toISOString(),
            }),
            nodeId: record?.id ?? uid,
            timestamp: now,
          },
        }).catch(() => null);
      }

      return NextResponse.json({
        success: true,
        state: "FOUNDER_ACTIVE",
        descendantsStatus: "DORMANT",
        lastCheckIn: now.toISOString(),
        nextInactivityDueAt: new Date(now.getTime() + inactivityMs).toISOString(),
      });
    }

    if (action === "TRIGGER_GRACE") {
      const graceEndsAt = new Date(now.getTime() + graceMs);

      if (db.auditLog?.create) {
        await db.auditLog.create({
          data: {
            action: "SUCCESSION_GRACE_TRIGGERED",
            payload: JSON.stringify({
              uid,
              state: "SUCCESSION_GRACE",
              triggeredAt: now.toISOString(),
              graceEndsAt: graceEndsAt.toISOString(),
            }),
            nodeId: record?.id ?? uid,
            timestamp: now,
          },
        }).catch(() => null);
      }

      return NextResponse.json({
        success: true,
        state: "SUCCESSION_GRACE",
        descendantsStatus: "STANDBY",
        triggeredAt: now.toISOString(),
        graceEndsAt: graceEndsAt.toISOString(),
      });
    }

    if (action === "RETIRE_FOUNDER") {
      await db.pioneerNode.update({
        where: { uid },
        data: {
          lastActivityTimestamp: now,
          lastHeartbeat: now,
        },
      });

      if (db.auditLog?.create) {
        await db.auditLog.create({
          data: {
            action: "FOUNDER_RETIRED_DESCENDANTS_ACTIVE",
            payload: JSON.stringify({
              uid,
              state: "DESCENDANTS_ACTIVE",
              chamber1WeightRetainedPct: 20,
              descendantInternalRulePct: 80,
              retiredAt: now.toISOString(),
            }),
            nodeId: record?.id ?? uid,
            timestamp: now,
          },
        }).catch(() => null);
      }

      return NextResponse.json({
        success: true,
        state: "DESCENDANTS_ACTIVE",
        descendantsStatus: "ACTIVE",
        chamber1WeightRetainedPct: 20,
        descendantInternalRulePct: 80,
        retiredAt: now.toISOString(),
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
