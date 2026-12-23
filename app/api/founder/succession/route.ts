// Location: app/api/founder/succession/route.ts
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { NextRequest, NextResponse } from "next/server";
import { validateToken } from "@/lib/auth/token-validation";
import { prisma } from "@/lib/prisma";
import { resolveMeshNetwork } from "@/lib/pi/paymentEnv";
import {
  resolveHeirSuccessionContractId,
  resolvePasskeyAccountContractId,
} from "@/lib/soroban-config";

export const dynamic = "force-dynamic";

const INACTIVITY_DAYS = 90;
const GRACE_PERIOD_DAYS = 14;

type SuccessionAction = "PING" | "TRIGGER_GRACE" | "RETIRE_FOUNDER";
type SuccessionState =
  | "FOUNDER_ACTIVE"
  | "SUCCESSION_GRACE"
  | "DESCENDANTS_ACTIVE";

function getConfiguredFounderUid(): string {
  return (process.env.FOUNDER_PI_UID || "").trim();
}

function isFounderAnchor(
  uid: string,
  record?: { tier?: string | null; assignedChamber?: string | null } | null
): boolean {
  const configuredFounderUid = getConfiguredFounderUid();
  if (configuredFounderUid && uid === configuredFounderUid) {
    return true;
  }

  const tier = String(record?.tier || "").toUpperCase();
  const chamber = String(record?.assignedChamber || "").toUpperCase();
  return tier === "BAZAAR_FOUNDER" || chamber === "FOUNDER";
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

    let state: SuccessionState = "FOUNDER_ACTIVE";

    if (latestEvent?.action === "FOUNDER_RETIRED_DESCENDANTS_ACTIVE") {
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
    const resolvedNetwork = resolveMeshNetwork({ req });
    const heirContractId =
      resolvedNetwork === "testnet" ? resolveHeirSuccessionContractId() : "";
    const passkeyContractId =
      resolvedNetwork === "testnet" ? resolvePasskeyAccountContractId() : "";

    return NextResponse.json(
      {
        success: true,
        uid: requestedUid,
        network: resolvedNetwork,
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
        onChainSuccession: {
          network: resolvedNetwork,
          wasmCrate: "contracts/heir_succession",
          passkeyCrate: "contracts/passkey_account",
          heirContractId: heirContractId || null,
          passkeyContractId: passkeyContractId || null,
          mode:
            resolvedNetwork === "testnet" && heirContractId
              ? "TESTNET_SOROBAN_DEPLOYED"
              : resolvedNetwork === "testnet"
              ? "TESTNET_WASM_READY"
              : "LEDGER_ONLY_AWAITING_MAINNET_SOROBAN",
        },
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
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  try {
    const body = await req.json().catch(() => ({}));

    const allowNonProdOffline =
      process.env.NODE_ENV !== "production" &&
      (req.headers.get("x-solohost-offline") === "1" ||
        req.headers.get("x-pioneer-local") === "1");

    const requestedUid = String(
      body?.uid || body?.targetUid || getConfiguredFounderUid() || ""
    ).trim();

    const auth = await validateToken({
      authorizationHeader: req.headers.get("authorization"),
      token: typeof body?.accessToken === "string" ? body.accessToken : null,
      kind: "PI_OAUTH_BEARER",
      checkNodeStanding: true,
    });

    let callerUid = "";
    if (auth.ok && auth.uid) {
      callerUid = auth.uid;
    } else if (allowNonProdOffline && auth.code === "MISSING_TOKEN") {
      if (!requestedUid) {
        return NextResponse.json(
          { success: false, error: "MISSING_FOUNDER_UID" },
          { status: 400 }
        );
      }
      callerUid = requestedUid;
    } else {
      return NextResponse.json(
        {
          success: false,
          code: auth.code ?? "INVALID_TOKEN",
          error: auth.message,
        },
        { status: auth.ok ? 401 : auth.httpStatus }
      );
    }

    if (requestedUid && requestedUid !== callerUid) {
      return NextResponse.json(
        {
          success: false,
          code: "TOKEN_UID_MISMATCH",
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
      assignedChamber?: string | null;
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