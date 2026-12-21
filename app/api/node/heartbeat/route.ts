// Location: app/api/node/heartbeat/route.ts
import os from "os";
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { validateToken } from "@/lib/auth/token-validation";
import { notifySlaShield } from "@/lib/telegram_notifier";
import {
  getAuthoritativePioneerByUid,
  readMeshSessionCookie,
  type AuthoritativePioneerStanding,
} from "@/lib/solohost-auth";
import {
  deriveSoloHostUserId,
  isUnassignedOrPlaceholder,
  isValidSoloHostNodeId,
  looksLikeHostNodeIdentifier,
  resolveHostNodeIdentityFromEnv,
  resolveOperatorIdentity,
  separateSoloHostIdentities,
  validateSoloHostIdentity,
  type BoundOperatorContext,
  type CentralNodeRegistryBinding,
} from "@/lib/solohost-identity";
import {
  findCentralSoloHostBindingByNodeId,
  findCentralSoloHostBindingByOperatorUid,
  listCentralSoloHostFleet,
  syncCentralSoloHostNodeHeartbeat,
} from "@/lib/solohost-registry";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const HEARTBEAT_DB_PING_TIMEOUT_MS = 2000;

function isDatabaseUnavailableError(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof (error as { code?: unknown })?.code === "string"
      ? (error as { code: string }).code
      : "";
  if (code === "P1001" || code === "P1002" || code === "P2010") {
    return true;
  }
  const msg = error instanceof Error ? error.message : String(error);
  return /DB_PING_TIMEOUT|DB_CLIENT_UNAVAILABLE|DB_PING_NON_OK|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|ServerSelection|MongoNetwork|topology|ReplicaSetNoPrimary|Can't reach database server/i.test(
    msg
  );
}

async function assertHeartbeatDatabaseConnected(): Promise<void> {
  const db = prisma as any;
  if (!db || typeof db.$runCommandRaw !== "function") {
    throw new Error("DB_CLIENT_UNAVAILABLE");
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const res = await Promise.race([
      db.$runCommandRaw({ ping: 1 }),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("DB_PING_TIMEOUT")),
          HEARTBEAT_DB_PING_TIMEOUT_MS
        );
      }),
    ]);
    if (
      res &&
      typeof res === "object" &&
      "ok" in res &&
      Number((res as { ok?: unknown }).ok) !== 1
    ) {
      throw new Error("DB_PING_NON_OK");
    }
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function buildDbUnavailableHeartbeatResponse(): NextResponse {
  return NextResponse.json(
    {
      success: false,
      status: "DEGRADED",
      database: "DISCONNECTED",
      error: "DATABASE_UNAVAILABLE",
      bindingVerified: false,
      paymentEligible: false,
      paymentEligibilityReason: "DATABASE_DISCONNECTED",
    },
    { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}

function isCentralNodeSanctioned(
  binding: CentralNodeRegistryBinding | null
): boolean {
  if (!binding) return false;
  const status = String(binding.nodeStatus || "").toUpperCase();
  const quarantine = String(binding.nodeQuarantineStatus || "NONE").toUpperCase();
  return (
    Boolean(binding.nodeFrozen) ||
    Boolean(binding.nodeUnderRemoteRescue) ||
    status === "FROZEN" ||
    status === "QUARANTINED" ||
    status === "SUSPENDED" ||
    quarantine === "QUARANTINED" ||
    quarantine === "REVOKED"
  );
}

export async function POST(req: NextRequest) {
  try {
    await assertHeartbeatDatabaseConnected();
    const body = await req.json().catch(() => ({}));
    const rawSoloHostId =
      typeof body.soloHostId === "string" && body.soloHostId.trim()
        ? body.soloHostId.trim()
        : undefined;
    const rawNodeId =
      typeof body.nodeId === "string" && body.nodeId.trim()
        ? body.nodeId.trim()
        : undefined;
    const rawNodeLabel =
      typeof body.nodeLabel === "string" && body.nodeLabel.trim()
        ? body.nodeLabel.trim()
        : undefined;
    const runtime =
      typeof body.runtime === "string" && body.runtime.trim()
        ? body.runtime.trim().toUpperCase()
        : "SOLOHOST";
    const protocolVersion = body.protocolVersion || "30";
    const reportedUptime =
      typeof body.uptimeShield === "number" ? body.uptimeShield : 100.0;
    const cpuUsage = body.cpuUsage || "15.0%";
    const ramUsage = body.ramUsage || "3.8GB";
    const activePeers =
      body.activePeers !== undefined ? Number(body.activePeers) : 8;

    // 1. Verify explicit bearer/session token when supplied (or when auth/operator binding is required);
    // otherwise fall back to verified HttpOnly mesh_session cookie if present.
    const authorizationHeader = req.headers.get("authorization");
    const bodyToken =
      typeof body?.accessToken === "string"
        ? body.accessToken
        : typeof body?.token === "string"
        ? body.token
        : null;
    const requireVerifiedAuth = body?.requireVerifiedAuth === true;
    const requireOperatorBinding = body?.requireOperatorBinding === true;
    const hasTokenInput =
      Boolean(authorizationHeader && authorizationHeader.trim().length > 0) ||
      Boolean(bodyToken && bodyToken.trim().length > 0);

    let authenticatedStanding: AuthoritativePioneerStanding | null = null;
    let verifiedPioneerRecord: any = null;

    if (hasTokenInput || requireVerifiedAuth || requireOperatorBinding) {
      const auth = await validateToken({
        authorizationHeader,
        token: bodyToken,
        kind:
          body?.tokenKind === "SESSION_TOKEN"
            ? "SESSION_TOKEN"
            : "PI_OAUTH_BEARER",
        checkNodeStanding: true,
        requireOperatorNodeId:
          typeof body?.requireOperatorBinding === "boolean" &&
          body.requireOperatorBinding
            ? rawNodeId || rawSoloHostId || null
            : null,
      });

      if (!auth.ok || !auth.uid) {
        return NextResponse.json(
          {
            success: false,
            code: auth.code ?? "INVALID_TOKEN",
            error: auth.message,
          },
          { status: auth.ok ? 401 : auth.httpStatus }
        );
      }

      const tokenStanding = await getAuthoritativePioneerByUid(
        auth.uid,
        auth.username
      );
      if (!tokenStanding.ok && tokenStanding.status === 403) {
        return NextResponse.json(
          {
            success: false,
            code: "NODE_SANCTIONED",
            error: tokenStanding.error,
            message:
              "ACCESS_DENIED: Authenticated Pioneer node is sanctioned or quarantined.",
          },
          { status: 403 }
        );
      }

      if (tokenStanding.ok) {
        verifiedPioneerRecord = tokenStanding.pioneer;
        authenticatedStanding = {
          ...tokenStanding.standing,
          uid: auth.uid,
          username: auth.username || tokenStanding.standing.username,
          userId:
            auth.operatorUserId ||
            tokenStanding.standing.userId ||
            deriveSoloHostUserId({ piUid: auth.uid }),
        };
      } else {
        authenticatedStanding = {
          uid: auth.uid,
          userId:
            auth.operatorUserId || deriveSoloHostUserId({ piUid: auth.uid }),
          username: auth.username || auth.uid,
          soloHostId: auth.operatorNodeId || null,
          nodeId: auth.operatorNodeId || null,
          nodeLabel: null,
          tier: auth.tier || "CITIZEN",
          assignedChamber: auth.role || "CITIZEN",
          status: auth.nodeStatus || "ACTIVE",
          isFrozen: Boolean(auth.isFrozen),
          trustScore: 100,
          walletAddress: null,
          isFounder: Boolean(auth.roles?.includes("FOUNDER")),
        };
      }
    } else {
      const sessionUid = readMeshSessionCookie(req);
      const sessionStanding = sessionUid
        ? await getAuthoritativePioneerByUid(sessionUid)
        : null;

      if (sessionStanding && !sessionStanding.ok && sessionStanding.status === 403) {
        return NextResponse.json(
          {
            success: false,
            error: sessionStanding.error,
            message:
              "ACCESS_DENIED: Authenticated Pioneer node is sanctioned or quarantined.",
          },
          { status: 403 }
        );
      }

      if (sessionStanding && sessionStanding.ok) {
        authenticatedStanding = sessionStanding.standing;
        verifiedPioneerRecord = sessionStanding.pioneer;
      }
    }

    const identityAuthenticated = Boolean(authenticatedStanding);

    const verifiedSession: BoundOperatorContext | null = authenticatedStanding
      ? {
          uid: authenticatedStanding.uid,
          username: authenticatedStanding.username,
          walletAddress: authenticatedStanding.walletAddress,
          userId: authenticatedStanding.userId,
          verified: true,
          sourceKind: "VERIFIED_SESSION",
          status: authenticatedStanding.status,
          isFrozen: authenticatedStanding.isFrozen,
          isUnderRemoteRescue: Boolean(verifiedPioneerRecord?.isUnderRemoteRescue),
          quarantineStatus: verifiedPioneerRecord?.quarantineStatus ?? "NONE",
        }
      : null;

    // 2. Validate host identity separately from operator identity
    const hostEnv = resolveHostNodeIdentityFromEnv({ hostName: os.hostname() });
    const isSoloHostRuntime = runtime === "SOLOHOST" || hostEnv.isSoloHost;

    if (
      (rawSoloHostId || rawNodeId) &&
      !isValidSoloHostNodeId(rawSoloHostId || rawNodeId)
    ) {
      const invalidCheck = validateSoloHostIdentity({
        rawSoloHostId: rawSoloHostId || hostEnv.rawSoloHostId,
        rawNodeId: rawNodeId || hostEnv.rawNodeId,
        rawNodeLabel: rawNodeLabel || hostEnv.rawNodeLabel,
        isSoloHost: isSoloHostRuntime,
        expectedNodeId: hostEnv.expectedNodeId,
        hostName: hostEnv.hostName,
        runtimeLabel: hostEnv.runtimeLabel,
      });
      return NextResponse.json(
        {
          success: false,
          error: "INVALID_SOLOHOST_NODE_ID",
          identityValid: false,
          identityErrors: invalidCheck.identityErrors,
          identityWarnings: invalidCheck.identityWarnings,
        },
        { status: 400 }
      );
    }

    const separated = separateSoloHostIdentities({
      piUid: authenticatedStanding?.uid || null,
      operatorLabel: authenticatedStanding?.username || null,
      soloHostId: rawSoloHostId || null,
      nodeId: rawNodeId || null,
      nodeLabel: rawNodeLabel || null,
      fallbackEnvHost: true,
    });

    const validatedSoloHostId = separated.soloHostId;

    // 3. Query centralized Pi-Node-style SoloHostNode -> SoloHostOperator registry by nodeId
    let centralBinding: CentralNodeRegistryBinding | null = validatedSoloHostId
      ? await findCentralSoloHostBindingByNodeId(validatedSoloHostId)
      : null;

    if (!centralBinding && !validatedSoloHostId && authenticatedStanding?.uid) {
      centralBinding = await findCentralSoloHostBindingByOperatorUid(
        authenticatedStanding.uid
      );
    }

    if (isCentralNodeSanctioned(centralBinding)) {
      return NextResponse.json(
        {
          success: false,
          status: centralBinding?.nodeStatus ?? "QUARANTINED",
          quarantineStatus: centralBinding?.nodeQuarantineStatus ?? "QUARANTINED",
          message:
            "ACCESS_DENIED: Registered SoloHost node is frozen, quarantined, or under remote rescue.",
        },
        { status: 403 }
      );
    }

    const effectiveNodeLabel =
      separated.nodeLabel ||
      centralBinding?.nodeLabel ||
      validatedSoloHostId ||
      undefined;

    const preResolveOp = resolveOperatorIdentity({
      centralBinding,
      verifiedSession,
    });

    const hostValidation = validateSoloHostIdentity({
      rawSoloHostId:
        rawSoloHostId || hostEnv.rawSoloHostId || centralBinding?.soloHostId,
      rawNodeId: rawNodeId || hostEnv.rawNodeId || centralBinding?.nodeId,
      rawNodeLabel:
        rawNodeLabel || hostEnv.rawNodeLabel || centralBinding?.nodeLabel,
      rawUserId:
        preResolveOp.source === "CENTRAL_NODE_REGISTRY" ||
        preResolveOp.source === "VERIFIED_SESSION"
          ? preResolveOp.userId
          : authenticatedStanding?.userId || null,
      rawOperator: preResolveOp.operatorResolved ? preResolveOp.operator : null,
      isSoloHost: isSoloHostRuntime,
      expectedNodeId: hostEnv.expectedNodeId,
      hostName: hostEnv.hostName,
      runtimeLabel: hostEnv.runtimeLabel,
    });

    const rawClientUid =
      (typeof body.uid === "string" && body.uid.trim()) ||
      (typeof body.pioneerId === "string" && body.pioneerId.trim()) ||
      "";
    const telemetryLookupUid =
      !identityAuthenticated &&
      rawClientUid &&
      !isUnassignedOrPlaceholder(rawClientUid) &&
      !looksLikeHostNodeIdentifier(rawClientUid)
        ? rawClientUid
        : null;

    if (!authenticatedStanding && !validatedSoloHostId && !telemetryLookupUid) {
      return NextResponse.json(
        {
          success: false,
          error:
            "MISSING_IDENTIFIER: authenticated session or valid SoloHost nodeId required.",
          identityValid: hostValidation.identityValid,
          identityErrors: hostValidation.identityErrors,
          identityWarnings: hostValidation.identityWarnings,
        },
        { status: 400 }
      );
    }

    const db = prisma as any;
    const now = new Date();

    // 4. Sync telemetry metadata to central SoloHostNode (never mutates bindings or payout flags)
    if (centralBinding?.nodeId) {
      const syncedCentral = await syncCentralSoloHostNodeHeartbeat({
        nodeId: centralBinding.nodeId,
        runtime,
        uptimeShield: reportedUptime,
        cpuUsage,
        ramUsage,
        activePeers,
        protocol: protocolVersion,
        now,
      });
      if (syncedCentral) {
        centralBinding = syncedCentral;
      }
    }

    // 5. Backwards-compatible PioneerNode telemetry sync
    let node: any = null;
    if (authenticatedStanding) {
      node = await db.pioneerNode.findUnique({
        where: { uid: authenticatedStanding.uid },
      });
    } else if (centralBinding?.operator?.piUid) {
      node = await db.pioneerNode.findUnique({
        where: { uid: centralBinding.operator.piUid },
      });
    }

    if (!node && validatedSoloHostId) {
      node = await db.pioneerNode.findFirst({
        where: {
          nodeId: validatedSoloHostId,
          NOT: { uid: { startsWith: "host:" } },
        },
        orderBy: { lastHeartbeat: "desc" },
      });
      if (!node) {
        node = await db.pioneerNode.findFirst({
          where: { nodeId: validatedSoloHostId },
        });
      }
      if (!node && telemetryLookupUid) {
        node = await db.pioneerNode.findUnique({
          where: { uid: telemetryLookupUid },
        });
      }
    } else if (!node && telemetryLookupUid) {
      node = await db.pioneerNode.findUnique({
        where: { uid: telemetryLookupUid },
      });
    }

    const canAttachNodeId = async (targetRecordId?: string): Promise<boolean> => {
      if (!validatedSoloHostId) return false;
      const existingHolder = await db.pioneerNode
        .findFirst({
          where: { nodeId: validatedSoloHostId },
          select: { id: true },
        })
        .catch(() => null);
      return !existingHolder || existingHolder.id === targetRecordId;
    };

    if (!node) {
      const recordUid = authenticatedStanding
        ? authenticatedStanding.uid
        : centralBinding?.operator?.piUid ||
          telemetryLookupUid ||
          `host:${validatedSoloHostId}`;
      const recordUsername = authenticatedStanding
        ? authenticatedStanding.username
        : (centralBinding?.operator?.username &&
            !isUnassignedOrPlaceholder(centralBinding.operator.username)
            ? centralBinding.operator.username
            : null) ||
          telemetryLookupUid ||
          (preResolveOp.operatorResolved &&
          !preResolveOp.operator.startsWith("BZR-USR-")
            ? preResolveOp.operator
            : `Host-${validatedSoloHostId}`);
      const attachHost = await canAttachNodeId();

      node = await db.pioneerNode.create({
        data: {
          uid: recordUid,
          username: recordUsername,
          ...(attachHost && validatedSoloHostId
            ? { nodeId: validatedSoloHostId }
            : {}),
          ...(effectiveNodeLabel ? { nodeLabel: effectiveNodeLabel } : {}),
          runtime,
          status: "ACTIVE",
          tier: "CITIZEN",
          trustScore: 100.0,
          uptimeShield: reportedUptime,
          cpuUsage,
          ramUsage,
          activePeers,
          lastActivityTimestamp: now,
          lastHeartbeat: now,
          protocol: protocolVersion,
        },
      });

      const resolvedOp = resolveOperatorIdentity({
        centralBinding,
        verifiedSession,
        boundPioneer:
          typeof node.uid === "string" && !node.uid.startsWith("host:")
            ? {
                uid: node.uid,
                username:
                  node.username && !node.username.startsWith("Host-")
                    ? node.username
                    : null,
                verified: false,
                sourceKind: "PIONEER_NODE",
              }
            : null,
      });

      const responseUserId =
        resolvedOp.source === "CENTRAL_NODE_REGISTRY" ||
        resolvedOp.source === "VERIFIED_SESSION"
          ? resolvedOp.userId
          : authenticatedStanding?.userId ?? null;

      return NextResponse.json({
        success: true,
        uid: node.uid,
        userId: responseUserId,
        soloHostId: node.nodeId ?? validatedSoloHostId ?? null,
        nodeId: node.nodeId ?? validatedSoloHostId ?? null,
        nodeLabel: node.nodeLabel ?? effectiveNodeLabel ?? null,
        nodeTier: resolvedOp.nodeTier,
        bindingVerified: resolvedOp.bindingVerified,
        operator: resolvedOp.operator,
        operatorSource: resolvedOp.source,
        runtime: node.runtime ?? runtime,
        status: node.status,
        trustScore: node.trustScore,
        uptimeShield: node.uptimeShield,
        lastHeartbeat: node.lastHeartbeat,
        protocolVersion,
        isFirstHeartbeat: true,
        identityAuthenticated,
        paymentEligible: resolvedOp.paymentEligible,
        paymentEligibilityReason: resolvedOp.paymentEligibilityReason,
        identityValid: hostValidation.identityValid,
        identityErrors: hostValidation.identityErrors,
        identityWarnings: [
          ...hostValidation.identityWarnings,
          ...separated.conflicts,
        ],
      });
    }

    const isQuarantined =
      node.isFrozen ||
      node.status === "FROZEN" ||
      node.status === "QUARANTINED" ||
      node.quarantineStatus === "QUARANTINED" ||
      node.isUnderRemoteRescue;

    if (isQuarantined) {
      return NextResponse.json(
        {
          success: false,
          status: node.status,
          quarantineStatus: node.quarantineStatus,
          message:
            "ACCESS_DENIED: Node is quarantined or under remote rescue. Remedial action required.",
        },
        { status: 403 }
      );
    }

    const currentUptime =
      typeof body.uptimeShield === "number"
        ? body.uptimeShield
        : (node.uptimeShield ?? 100.0);

    if (currentUptime < 90.0) {
      notifySlaShield(
        validatedSoloHostId || node.uid,
        currentUptime,
        "WARN",
        90.0
      ).catch(() => {});
    }

    const attachHost =
      identityAuthenticated &&
      validatedSoloHostId &&
      (await canAttachNodeId(node.id));

    const updatedNode = await db.pioneerNode.update({
      where: { id: node.id },
      data: {
        ...(attachHost ? { nodeId: validatedSoloHostId } : {}),
        ...(identityAuthenticated && effectiveNodeLabel
          ? { nodeLabel: effectiveNodeLabel }
          : {}),
        runtime,
        lastActivityTimestamp: now,
        lastHeartbeat: now,
        status: "ACTIVE",
        uptimeShield: currentUptime,
        cpuUsage: cpuUsage ?? node.cpuUsage,
        ramUsage: ramUsage ?? node.ramUsage,
        activePeers: activePeers ?? node.activePeers,
        protocol: protocolVersion,
      },
    });

    const resolvedNodeId =
      centralBinding?.soloHostId ||
      centralBinding?.nodeId ||
      (updatedNode.nodeId && isValidSoloHostNodeId(updatedNode.nodeId)
        ? updatedNode.nodeId
        : validatedSoloHostId);

    const isHostOnlyRecord =
      typeof updatedNode.uid === "string" && updatedNode.uid.startsWith("host:");
    const resolvedOp = resolveOperatorIdentity({
      centralBinding,
      verifiedSession,
      boundPioneer: !isHostOnlyRecord
        ? {
            uid: updatedNode.uid,
            username:
              updatedNode.username &&
              !updatedNode.username.startsWith("Host-") &&
              !isUnassignedOrPlaceholder(updatedNode.username)
                ? updatedNode.username
                : null,
            userId: authenticatedStanding?.userId ?? null,
            verified: false,
            sourceKind: "PIONEER_NODE",
          }
        : null,
    });

    const responseUserId =
      resolvedOp.source === "CENTRAL_NODE_REGISTRY" ||
      resolvedOp.source === "VERIFIED_SESSION"
        ? resolvedOp.userId
        : authenticatedStanding?.userId ?? null;

    return NextResponse.json({
      success: true,
      uid: updatedNode.uid,
      userId: responseUserId,
      soloHostId: resolvedNodeId ?? null,
      nodeId: resolvedNodeId ?? null,
      nodeLabel:
        centralBinding?.nodeLabel ??
        updatedNode.nodeLabel ??
        effectiveNodeLabel ??
        null,
      nodeTier: resolvedOp.nodeTier,
      bindingVerified: resolvedOp.bindingVerified,
      operator: resolvedOp.operator,
      operatorSource: resolvedOp.source,
      runtime: updatedNode.runtime ?? runtime,
      status: updatedNode.status,
      trustScore: updatedNode.trustScore ?? 100.0,
      uptimeShield: updatedNode.uptimeShield ?? 100.0,
      lastHeartbeat: updatedNode.lastHeartbeat,
      lastActivityTimestamp: updatedNode.lastActivityTimestamp,
      activePeers: updatedNode.activePeers,
      protocolVersion,
      identityAuthenticated,
      paymentEligible: resolvedOp.paymentEligible,
      paymentEligibilityReason: resolvedOp.paymentEligibilityReason,
      identityValid: hostValidation.identityValid,
      identityErrors: hostValidation.identityErrors,
      identityWarnings: [
        ...hostValidation.identityWarnings,
        ...separated.conflicts,
      ],
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "Internal server error during heartbeat sync.";
    console.error("[HEARTBEAT-FAIL] Telemetry sync error:", message);
    if (isDatabaseUnavailableError(error)) {
      return buildDbUnavailableHeartbeatResponse();
    }
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  try {
    await assertHeartbeatDatabaseConnected();
    const { searchParams } = new URL(req.url);
    const fleetFlag = searchParams.get("fleet")?.trim().toLowerCase();
    if (fleetFlag === "1" || fleetFlag === "true") {
      const snapshot = await listCentralSoloHostFleet();
      return NextResponse.json(
        {
          success: true,
          timestamp: snapshot.timestamp,
          onlineWindowSeconds: snapshot.onlineWindowSeconds,
          ...snapshot.summary,
          summary: snapshot.summary,
          fleet: snapshot.fleet,
        },
        {
          status: 200,
          headers: {
            "Cache-Control": "no-store, max-age=0",
          },
        }
      );
    }

    const uid = searchParams.get("uid")?.trim();
    const soloHostIdParam =
      searchParams.get("soloHostId")?.trim() ||
      searchParams.get("nodeId")?.trim();
    const walletAddress = searchParams.get("walletAddress")?.trim();

    // 1. Check verified HttpOnly mesh_session if present
    const sessionUid = readMeshSessionCookie(req);
    const sessionStanding = sessionUid
      ? await getAuthoritativePioneerByUid(sessionUid).catch(() => null)
      : null;
    const verifiedSession: BoundOperatorContext | null =
      sessionStanding && sessionStanding.ok
        ? {
            uid: sessionStanding.standing.uid,
            username: sessionStanding.standing.username,
            walletAddress: sessionStanding.standing.walletAddress,
            userId: sessionStanding.standing.userId,
            verified: true,
            sourceKind: "VERIFIED_SESSION",
            status: sessionStanding.standing.status,
            isFrozen: sessionStanding.standing.isFrozen,
            isUnderRemoteRescue: Boolean(
              sessionStanding.pioneer?.isUnderRemoteRescue
            ),
            quarantineStatus: sessionStanding.pioneer?.quarantineStatus ?? "NONE",
          }
        : null;

    // 2. Query centralized SoloHostNode -> SoloHostOperator registry by nodeId (or verified session when nodeId is omitted)
    const hostEnv = resolveHostNodeIdentityFromEnv({ hostName: os.hostname() });
    const targetNodeId =
      soloHostIdParam || hostEnv.rawSoloHostId || hostEnv.rawNodeId || "";

    let centralBinding: CentralNodeRegistryBinding | null = targetNodeId
      ? await findCentralSoloHostBindingByNodeId(targetNodeId)
      : null;

    if (!centralBinding && !soloHostIdParam && (uid || verifiedSession?.uid)) {
      const candidateOperatorUid = uid || verifiedSession?.uid || "";
      const byOperator = await findCentralSoloHostBindingByOperatorUid(
        candidateOperatorUid,
        targetNodeId || null
      );
      if (
        byOperator &&
        (!targetNodeId ||
          byOperator.nodeId === targetNodeId ||
          byOperator.soloHostId === targetNodeId)
      ) {
        centralBinding = byOperator;
      }
    }

    // 3. Query PioneerNode telemetry record (preserving backwards compatibility)
    const conditions: Array<Record<string, unknown>> = [];
    if (uid) conditions.push({ uid });
    if (soloHostIdParam) conditions.push({ nodeId: soloHostIdParam });
    if (walletAddress) conditions.push({ walletAddress });
    if (conditions.length === 0 && centralBinding?.operator?.piUid) {
      conditions.push({ uid: centralBinding.operator.piUid });
    }
    if (conditions.length === 0 && centralBinding?.nodeId) {
      conditions.push({ nodeId: centralBinding.nodeId });
    }

    const db = prisma as any;
    let node: any = null;

    if (db?.pioneerNode?.findFirst) {
      if (conditions.length > 0) {
        node = await db.pioneerNode.findFirst({
          where: {
            OR: conditions,
            NOT: { uid: { startsWith: "host:" } },
          },
          orderBy: { lastHeartbeat: "desc" },
        });
        if (!node) {
          node = await db.pioneerNode.findFirst({
            where: { OR: conditions },
            orderBy: { lastHeartbeat: "desc" },
          });
        }
      } else {
        node = await db.pioneerNode.findFirst({
          where: { NOT: { uid: { startsWith: "host:" } } },
          orderBy: { lastHeartbeat: "desc" },
        });
        if (!node) {
          node = await db.pioneerNode.findFirst({
            orderBy: { lastHeartbeat: "desc" },
          });
        }
      }
    }

    // If PioneerNode was matched with a nodeId and we didn't have a centralBinding yet, look it up by node.nodeId
    if (!centralBinding && node?.nodeId && isValidSoloHostNodeId(node.nodeId)) {
      centralBinding = await findCentralSoloHostBindingByNodeId(node.nodeId);
    }

    if (!node && !centralBinding) {
      return NextResponse.json(
        { success: false, message: "No active heartbeat records found." },
        { status: 404 }
      );
    }

    const isHostOnlyRecord =
      !node ||
      (typeof node.uid === "string" && node.uid.startsWith("host:"));
    const cleanUsername =
      node &&
      !isHostOnlyRecord &&
      typeof node.username === "string" &&
      !node.username.startsWith("Host-") &&
      !isUnassignedOrPlaceholder(node.username)
        ? node.username
        : null;

    const separated = separateSoloHostIdentities({
      piUid:
        centralBinding?.operator?.piUid ||
        (isHostOnlyRecord ? null : node?.uid),
      operatorLabel: centralBinding?.operator?.username || cleanUsername,
      soloHostId: centralBinding?.soloHostId || null,
      nodeId: centralBinding?.nodeId || node?.nodeId || targetNodeId || null,
      nodeLabel: centralBinding?.nodeLabel || node?.nodeLabel || null,
      fallbackEnvHost: true,
    });

    const resolvedOp = resolveOperatorIdentity({
      centralBinding,
      verifiedSession,
      boundPioneer:
        node && !isHostOnlyRecord
          ? {
              uid: node.uid,
              username: cleanUsername,
              walletAddress: node.walletAddress ?? null,
              verified: false,
              sourceKind: "PIONEER_NODE",
            }
          : null,
    });

    const derivedUserId =
      resolvedOp.source === "CENTRAL_NODE_REGISTRY" ||
      resolvedOp.source === "VERIFIED_SESSION"
        ? resolvedOp.userId
        : !isHostOnlyRecord && node?.uid
        ? deriveSoloHostUserId({ piUid: node.uid })
        : resolvedOp.userId;

    return NextResponse.json({
      success: true,
      uid:
        centralBinding?.operator?.piUid ??
        node?.uid ??
        (centralBinding?.nodeId ? `host:${centralBinding.nodeId}` : null),
      userId: derivedUserId,
      soloHostId: separated.soloHostId,
      nodeId: separated.nodeId,
      nodeLabel:
        centralBinding?.nodeLabel ??
        separated.nodeLabel ??
        node?.nodeLabel ??
        null,
      nodeTier: resolvedOp.nodeTier,
      bindingVerified: resolvedOp.bindingVerified,
      operator: resolvedOp.operator,
      operatorSource: resolvedOp.source,
      runtime: centralBinding?.runtime ?? node?.runtime ?? null,
      status: centralBinding?.nodeStatus ?? node?.status ?? "ACTIVE",
      lastHeartbeat:
        centralBinding?.lastHeartbeat ?? node?.lastHeartbeat ?? null,
      lastActivityTimestamp:
        centralBinding?.lastActivityTimestamp ??
        node?.lastActivityTimestamp ??
        null,
      uptimeShield:
        centralBinding?.uptimeShield ?? node?.uptimeShield ?? 100.0,
      trustScore: centralBinding?.trustScore ?? node?.trustScore ?? 100.0,
      isUnderRemoteRescue: Boolean(
        centralBinding?.nodeUnderRemoteRescue ||
          centralBinding?.operator?.isUnderRemoteRescue ||
          node?.isUnderRemoteRescue
      ),
      activePeers: centralBinding?.activePeers ?? node?.activePeers ?? 0,
      paymentEligible: resolvedOp.paymentEligible,
      paymentEligibilityReason: resolvedOp.paymentEligibilityReason,
    });
  } catch (error: unknown) {
    if (isDatabaseUnavailableError(error)) {
      return buildDbUnavailableHeartbeatResponse();
    }
    const message =
      error instanceof Error ? error.message : "Failed to read node heartbeat.";
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}
