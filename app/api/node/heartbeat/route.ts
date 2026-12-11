// Location: app/api/node/heartbeat/route.ts
import os from "os";
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { notifySlaShield } from "@/lib/telegram_notifier";
import {
  getAuthoritativePioneerByUid,
  readMeshSessionCookie,
} from "@/lib/solohost-auth";
import {
  deriveSoloHostUserId,
  isUnassignedOrPlaceholder,
  isValidSoloHostNodeId,
  looksLikeHostNodeIdentifier,
  resolveHostNodeIdentityFromEnv,
  separateSoloHostIdentities,
  validateSoloHostIdentity,
} from "@/lib/solohost-identity";

export const dynamic = "force-dynamic";

/**
 * POST: INGEST PIONEER & SOLOHOST NODE HEARTBEATS & TELEMETRY
 *
 * Keeps authenticated userId (`BZR-USR-...`) strictly separated from host runtime
 * `soloHostId` / `nodeId`, and never auto-trusts unauthenticated client payloads
 * for payment/payout eligibility or wallet overrides.
 */
export async function POST(req: NextRequest) {
  try {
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
    const protocolVersion = body.protocolVersion || "28";
    const reportedUptime =
      typeof body.uptimeShield === "number" ? body.uptimeShield : 100.0;
    const cpuUsage = body.cpuUsage || "15.0%";
    const ramUsage = body.ramUsage || "3.8GB";
    const activePeers =
      body.activePeers !== undefined ? Number(body.activePeers) : 8;

    // 1. Resolve server-verified session identity (never auto-trust unauthenticated client userId/wallet)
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

    const authenticatedStanding =
      sessionStanding && sessionStanding.ok ? sessionStanding.standing : null;
    const identityAuthenticated = Boolean(authenticatedStanding);

    // 2. Validate host runtime identity separately from user identity
    const hostEnv = resolveHostNodeIdentityFromEnv({ hostName: os.hostname() });
    const isSoloHostRuntime = runtime === "SOLOHOST" || hostEnv.isSoloHost;
    const effectiveRawHostLabel =
      rawNodeLabel || hostEnv.rawNodeLabel || undefined;

    const hostValidation = validateSoloHostIdentity({
      rawSoloHostId: rawSoloHostId || hostEnv.rawSoloHostId,
      rawNodeId: rawNodeId || hostEnv.rawNodeId,
      rawNodeLabel: effectiveRawHostLabel,
      rawUserId: authenticatedStanding?.userId || null,
      rawOperator: authenticatedStanding?.username || null,
      isSoloHost: isSoloHostRuntime,
      expectedNodeId: hostEnv.expectedNodeId,
      hostName: hostEnv.hostName,
      runtimeLabel: hostEnv.runtimeLabel,
    });

    // Reject explicitly malformed / UNASSIGNED / BZR-USR-* values sent in nodeId/soloHostId
    if (
      (rawSoloHostId || rawNodeId) &&
      !isValidSoloHostNodeId(rawSoloHostId || rawNodeId)
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "INVALID_SOLOHOST_NODE_ID",
          identityValid: false,
          identityErrors: hostValidation.identityErrors,
          identityWarnings: hostValidation.identityWarnings,
        },
        { status: 400 }
      );
    }

    const separated = separateSoloHostIdentities({
      // Only trust authenticated session for canonical userId; never trust client userId/wallet for payout identity
      piUid: authenticatedStanding?.uid || null,
      operatorLabel: authenticatedStanding?.username || null,
      soloHostId: rawSoloHostId || null,
      nodeId: rawNodeId || null,
      nodeLabel: rawNodeLabel || null,
      fallbackEnvHost: true,
    });

    const validatedSoloHostId = separated.soloHostId;
    const validatedNodeLabel =
      separated.nodeLabel || validatedSoloHostId || undefined;

    // For unauthenticated telemetry lookup only (never treated as authenticated userId or payout eligible)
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
    let node: any = null;

    if (authenticatedStanding) {
      // Authenticated heartbeat binds strictly to the verified Pioneer record
      node = await db.pioneerNode.findUnique({
        where: { uid: authenticatedStanding.uid },
      });
    } else if (validatedSoloHostId) {
      node = await db.pioneerNode.findFirst({
        where: { nodeId: validatedSoloHostId },
      });
      if (!node && telemetryLookupUid) {
        node = await db.pioneerNode.findUnique({
          where: { uid: telemetryLookupUid },
        });
      }
    } else if (telemetryLookupUid) {
      node = await db.pioneerNode.findUnique({
        where: { uid: telemetryLookupUid },
      });
    }

    // Helper: check whether nodeId can be attached without colliding with another record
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

    // 3. Cold-Onboarding Telemetry Record (never sets walletAddress or payout eligibility from unauthenticated input)
    if (!node) {
      const recordUid = authenticatedStanding
        ? authenticatedStanding.uid
        : telemetryLookupUid || `host:${validatedSoloHostId}`;
      const recordUsername = authenticatedStanding
        ? authenticatedStanding.username
        : telemetryLookupUid || `Host-${validatedSoloHostId}`;
      const attachHost = await canAttachNodeId();

      node = await db.pioneerNode.create({
        data: {
          uid: recordUid,
          username: recordUsername,
          ...(attachHost && validatedSoloHostId
            ? { nodeId: validatedSoloHostId }
            : {}),
          ...(validatedNodeLabel ? { nodeLabel: validatedNodeLabel } : {}),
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

      return NextResponse.json({
        success: true,
        uid: node.uid,
        userId: authenticatedStanding?.userId ?? null,
        soloHostId: node.nodeId ?? validatedSoloHostId ?? null,
        nodeId: node.nodeId ?? validatedSoloHostId ?? null,
        nodeLabel: node.nodeLabel ?? validatedNodeLabel ?? null,
        runtime: node.runtime ?? runtime,
        status: node.status,
        trustScore: node.trustScore,
        uptimeShield: node.uptimeShield,
        lastHeartbeat: node.lastHeartbeat,
        protocolVersion,
        isFirstHeartbeat: true,
        identityAuthenticated,
        paymentEligible: false,
        identityValid: hostValidation.identityValid,
        identityErrors: hostValidation.identityErrors,
        identityWarnings: [
          ...hostValidation.identityWarnings,
          ...separated.conflicts,
        ],
      });
    }

    // 4. RFC-002 Quarantine & Remote Rescue Security Guard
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

    // 5. Alert Telegram if uptime breaches the 90.0% rolling SLA floor
    if (currentUptime < 90.0) {
      notifySlaShield(
        validatedSoloHostId || node.uid,
        currentUptime,
        "WARN",
        90.0
      ).catch(() => {});
    }

    // 6. Sync Telemetry Timestamps & Hardware Metrics without clobbering user/host identity or walletAddress
    const attachHost =
      identityAuthenticated &&
      validatedSoloHostId &&
      (await canAttachNodeId(node.id));

    const updatedNode = await db.pioneerNode.update({
      where: { id: node.id },
      data: {
        ...(attachHost ? { nodeId: validatedSoloHostId } : {}),
        ...(identityAuthenticated && validatedNodeLabel
          ? { nodeLabel: validatedNodeLabel }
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
      updatedNode.nodeId && isValidSoloHostNodeId(updatedNode.nodeId)
        ? updatedNode.nodeId
        : validatedSoloHostId;

    return NextResponse.json({
      success: true,
      uid: updatedNode.uid,
      userId: authenticatedStanding?.userId ?? null,
      soloHostId: resolvedNodeId ?? null,
      nodeId: resolvedNodeId ?? null,
      nodeLabel: updatedNode.nodeLabel ?? validatedNodeLabel ?? null,
      runtime: updatedNode.runtime ?? runtime,
      status: updatedNode.status,
      trustScore: updatedNode.trustScore ?? 100.0,
      uptimeShield: updatedNode.uptimeShield ?? 100.0,
      lastHeartbeat: updatedNode.lastHeartbeat,
      lastActivityTimestamp: updatedNode.lastActivityTimestamp,
      activePeers: updatedNode.activePeers,
      protocolVersion,
      identityAuthenticated,
      paymentEligible: false,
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
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}

/**
 * GET: QUERY HEARTBEAT STATUS FOR CLIENT VIEWPORTS
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const uid = searchParams.get("uid")?.trim();
    const soloHostIdParam =
      searchParams.get("soloHostId")?.trim() ||
      searchParams.get("nodeId")?.trim();
    const walletAddress = searchParams.get("walletAddress")?.trim();

    const conditions: Array<Record<string, unknown>> = [];
    if (uid) conditions.push({ uid });
    if (soloHostIdParam) conditions.push({ nodeId: soloHostIdParam });
    if (walletAddress) conditions.push({ walletAddress });

    const db = prisma as any;
    const node =
      conditions.length > 0
        ? await db.pioneerNode.findFirst({ where: { OR: conditions } })
        : await db.pioneerNode.findFirst({ orderBy: { lastHeartbeat: "desc" } });

    if (!node) {
      return NextResponse.json(
        { success: false, message: "No active heartbeat records found." },
        { status: 404 }
      );
    }

    const isHostOnlyRecord =
      typeof node.uid === "string" && node.uid.startsWith("host:");
    const separated = separateSoloHostIdentities({
      piUid: isHostOnlyRecord ? null : node.uid,
      nodeId: node.nodeId,
      nodeLabel: node.nodeLabel,
      fallbackEnvHost: true,
    });
    const derivedUserId = isHostOnlyRecord
      ? null
      : deriveSoloHostUserId({ piUid: node.uid });

    return NextResponse.json({
      success: true,
      uid: node.uid,
      userId: derivedUserId,
      soloHostId: separated.soloHostId,
      nodeId: separated.nodeId,
      nodeLabel: separated.nodeLabel ?? node.nodeLabel ?? null,
      runtime: node.runtime ?? null,
      status: node.status,
      lastHeartbeat: node.lastHeartbeat,
      lastActivityTimestamp: node.lastActivityTimestamp,
      uptimeShield: node.uptimeShield,
      trustScore: node.trustScore,
      isUnderRemoteRescue: node.isUnderRemoteRescue,
      activePeers: node.activePeers,
      paymentEligible: false,
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to read node heartbeat.";
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}
