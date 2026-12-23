// Location: app/api/mesh/health/route.ts
import os from "os";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  buildRuntimeRealmDiagnostics,
  getMeshServerEnv,
} from "@/lib/pi/paymentEnv";
import { resolveVaultContractId } from "@/lib/soroban-config";
import {
  getAuthoritativePioneerByUid,
  readMeshSessionCookie,
} from "@/lib/solohost-auth";
import {
  isValidSoloHostNodeId,
  resolveAndValidateSoloHostRuntimeIdentity,
  type BoundOperatorContext,
  type CentralNodeRegistryBinding,
} from "@/lib/solohost-identity";
import {
  findCentralSoloHostBindingByNodeId,
  findCentralSoloHostBindingByOperatorUid,
} from "@/lib/solohost-registry";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const DB_PING_TIMEOUT_MS = 5000;

async function pingDatabase(db: any): Promise<void> {
  if (!db || typeof db.$runCommandRaw !== "function") {
    throw new Error("DB_CLIENT_UNAVAILABLE");
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const res = await Promise.race([
      db.$runCommandRaw({ ping: 1 }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("DB_PING_TIMEOUT")), DB_PING_TIMEOUT_MS);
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

export async function GET(req?: NextRequest) {
  const startTime = Date.now();
  let dbStatus: "CONNECTED" | "DISCONNECTED" = "DISCONNECTED";
  let dbLatencyMs = -1;
  let activeLocked = 0;
  let activeDisputed = 0;
  let totalSettled = 0;
  let dbError: string | null = null;
  let centralBinding: CentralNodeRegistryBinding | null = null;
  let verifiedSession: BoundOperatorContext | null = null;

  const hostName = os.hostname();
  const rawConfiguredNodeId = (
    process.env.SOLOHOST_ID ||
    process.env.NODE_ID ||
    ""
  ).trim();

  try {
    const db = prisma as any;
    const dbPingStart = Date.now();
    await pingDatabase(db);
    dbLatencyMs = Date.now() - dbPingStart;
    dbStatus = "CONNECTED";

    const sessionUid = req ? readMeshSessionCookie(req) : "";
    if (sessionUid) {
      const sessionRes = await getAuthoritativePioneerByUid(sessionUid).catch(() => null);
      if (sessionRes && sessionRes.ok) {
        verifiedSession = {
          uid: sessionRes.standing.uid,
          username: sessionRes.standing.username,
          walletAddress: sessionRes.standing.walletAddress,
          userId: sessionRes.standing.userId,
          verified: true,
          sourceKind: "VERIFIED_SESSION",
          status: sessionRes.standing.status,
          isFrozen: sessionRes.standing.isFrozen,
          isUnderRemoteRescue: Boolean(sessionRes.pioneer?.isUnderRemoteRescue),
          quarantineStatus: sessionRes.pioneer?.quarantineStatus ?? "NONE",
        };
      }
    }

    if (rawConfiguredNodeId && isValidSoloHostNodeId(rawConfiguredNodeId)) {
      centralBinding = await findCentralSoloHostBindingByNodeId(rawConfiguredNodeId);
    }
    if (!centralBinding && !rawConfiguredNodeId && verifiedSession?.uid) {
      centralBinding = await findCentralSoloHostBindingByOperatorUid(verifiedSession.uid);
    }

    if (db.escrowLock && typeof db.escrowLock.count === "function") {
      try {
        const [lockedCount, disputedCount, settledCount] = await Promise.all([
          db.escrowLock.count({ where: { status: "LOCKED" } }).catch(() => 0),
          db.escrowLock.count({ where: { status: "DISPUTED" } }).catch(() => 0),
          db.escrowLock.count({ where: { status: { in: ["RELEASED", "REFUNDED"] } } }).catch(() => 0),
        ]);
        activeLocked = lockedCount;
        activeDisputed = disputedCount;
        totalSettled = settledCount;
      } catch (countErr: any) {
        console.warn("[HEALTH_WARN] Escrow count skipped:", countErr?.message || countErr);
      }
    }
  } catch (err: any) {
    dbError = err?.message || "Database connection unreachable";
    dbStatus = "DISCONNECTED";
  }

  const identity = resolveAndValidateSoloHostRuntimeIdentity({
    hostName,
    centralBinding,
    verifiedSession,
    boundPioneer: null,
  });

  const meshEnv = getMeshServerEnv({ req, requireApiKey: false });
  const isMainnet = meshEnv.network === "mainnet";
  const piSandbox = isMainnet ? false : meshEnv.sandbox;
  const vaultContract =
    resolveVaultContractId({
      ...process.env,
      NEXT_PUBLIC_PI_SANDBOX: isMainnet ? "false" : "true",
    }) || null;
  const realmIsolation = buildRuntimeRealmDiagnostics(meshEnv);

  const memoryUsage = process.memoryUsage();
  const nodeId = identity.nodeId || rawConfiguredNodeId || "Node-001-X570-Taichi";
  const isHealthy = dbStatus === "CONNECTED";

  return NextResponse.json(
    {
      status: isHealthy ? "HEALTHY" : "DEGRADED",
      database: dbStatus,
      network: meshEnv.network,
      realm: meshEnv.realm,
      piSandbox,
      vaultContract,
      realmIsolation,
      operatorSource: identity.operatorSource,
      bindingVerified: isHealthy ? identity.bindingVerified : false,
      paymentEligible: isHealthy ? identity.paymentEligible : false,
      paymentEligibilityReason: isHealthy
        ? identity.paymentEligibilityReason
        : "DATABASE_DISCONNECTED",
      node: {
        id: nodeId,
        nodeId: identity.nodeId,
        soloHostId: identity.soloHostId,
        nodeTier: identity.nodeTier,
        operatorSource: identity.operatorSource,
        bindingVerified: isHealthy ? identity.bindingVerified : false,
        paymentEligible: isHealthy ? identity.paymentEligible : false,
        paymentEligibilityReason: isHealthy
          ? identity.paymentEligibilityReason
          : "DATABASE_DISCONNECTED",
        role: nodeId.includes("001") ? "PRIMARY_VALIDATOR" : "SECONDARY_RELAY",
        uptimeSeconds: Math.floor(process.uptime()),
        environment: process.env.NODE_ENV || "development",
        timestamp: new Date().toISOString(),
      },
      identity: {
        valid: identity.valid,
        soloHostId: identity.soloHostId,
        nodeId: identity.nodeId,
        nodeTier: identity.nodeTier,
        userId: identity.userId,
        operator: identity.operator,
        operatorSource: identity.operatorSource,
        bindingVerified: isHealthy ? identity.bindingVerified : false,
        paymentEligible: isHealthy ? identity.paymentEligible : false,
        paymentEligibilityReason: isHealthy
          ? identity.paymentEligibilityReason
          : "DATABASE_DISCONNECTED",
      },
      meshLedger: {
        dbStatus,
        dbLatencyMs,
        activeLocks: activeLocked,
        pendingDisputes: activeDisputed,
        settledContracts: totalSettled,
        dbError,
      },
      system: {
        heapUsedMB: Number((memoryUsage.heapUsed / 1024 / 1024).toFixed(2)),
        heapTotalMB: Number((memoryUsage.heapTotal / 1024 / 1024).toFixed(2)),
        rssMB: Number((memoryUsage.rss / 1024 / 1024).toFixed(2)),
      },
      responseTimeMs: Date.now() - startTime,
    },
    {
      status: isHealthy ? 200 : 503,
      headers: { "Cache-Control": "no-store, max-age=0" },
    }
  );
}