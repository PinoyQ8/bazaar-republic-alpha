// Location: app/api/health/route.ts
import os from 'os';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  buildRuntimeRealmDiagnostics,
  getMeshServerEnv,
} from '@/lib/pi/paymentEnv';
import { resolveVaultContractId } from '@/lib/soroban-config';
import { ensureReconnectWorkerStarted } from '@/lib/pos/reconnect-worker';
import {
  getAuthoritativePioneerByUid,
  readMeshSessionCookie,
} from '@/lib/solohost-auth';
import {
  isUnassignedOrPlaceholder,
  isValidSoloHostNodeId,
  resolveAndValidateSoloHostRuntimeIdentity,
  type BoundOperatorContext,
  type CentralNodeRegistryBinding,
} from '@/lib/solohost-identity';
import {
  findCentralSoloHostBindingByNodeId,
  findCentralSoloHostBindingByOperatorUid,
} from '@/lib/solohost-registry';
import { evaluateMainnetReadiness } from '@/lib/mainnet/readinessChecks';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const DB_PING_TIMEOUT_MS = 2000;

function detectLocalIpv4(): string {
  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const iface of entries) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return '127.0.0.1';
}

function isUsablePioneerRecord(record: {
  uid?: string | null;
  username?: string | null;
} | null): boolean {
  if (!record || typeof record.uid !== 'string') return false;
  if (record.uid.startsWith('host:')) return false;
  if (isUnassignedOrPlaceholder(record.uid)) return false;
  if (
    typeof record.username === 'string' &&
    record.username.trim().startsWith('Host-')
  ) {
    return false;
  }
  return true;
}

async function pingDatabase(db: any): Promise<void> {
  if (!db || typeof db.$runCommandRaw !== 'function') {
    throw new Error('DB_CLIENT_UNAVAILABLE');
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const res = await Promise.race([
      db.$runCommandRaw({ ping: 1 }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('DB Timeout')), DB_PING_TIMEOUT_MS);
      }),
    ]);
    if (res && typeof res === 'object' && 'ok' in res && Number((res as { ok?: unknown }).ok) !== 1) {
      throw new Error('DB Ping Returned Non-OK');
    }
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function GET(req?: NextRequest) {
  ensureReconnectWorkerStarted();
  let dbStatus: 'CONNECTED' | 'DISCONNECTED' = 'DISCONNECTED';
  let dbError: string | null = null;
  let activeNodes = 0;
  let centralBinding: CentralNodeRegistryBinding | null = null;
  let verifiedSession: BoundOperatorContext | null = null;
  let boundOperator: BoundOperatorContext | null = null;

  const hostName = os.hostname();
  const rawConfiguredNodeId = (
    process.env.SOLOHOST_ID ||
    process.env.NODE_ID ||
    ''
  ).trim();

  try {
    const db = prisma as any;
    await pingDatabase(db);
    dbStatus = 'CONNECTED';

    // 1. Resolve verified HttpOnly mesh_session if present on the request
    const sessionUid = req ? (readMeshSessionCookie(req) || '').trim() : '';
    if (sessionUid) {
      const sessionRes = await getAuthoritativePioneerByUid(sessionUid).catch(() => null);
      if (sessionRes && sessionRes.ok) {
        verifiedSession = {
          uid: sessionRes.standing.uid,
          username: sessionRes.standing.username,
          walletAddress: sessionRes.standing.walletAddress,
          userId: sessionRes.standing.userId,
          verified: true,
          sourceKind: 'VERIFIED_SESSION',
          status: sessionRes.standing.status,
          isFrozen: sessionRes.standing.isFrozen,
          isUnderRemoteRescue: Boolean(sessionRes.pioneer?.isUnderRemoteRescue),
          quarantineStatus: sessionRes.pioneer?.quarantineStatus ?? 'NONE',
        };
      }
    }

    // 2. Query central Pi-Node-style SoloHostNode -> SoloHostOperator registry by nodeId
    if (rawConfiguredNodeId && isValidSoloHostNodeId(rawConfiguredNodeId)) {
      centralBinding = await findCentralSoloHostBindingByNodeId(rawConfiguredNodeId);
    }

    // Only look up central binding by verified session when no explicit nodeId is configured
    // (prevents one machine from inheriting a different machine's node binding)
    if (!centralBinding && !rawConfiguredNodeId && verifiedSession?.uid) {
      centralBinding = await findCentralSoloHostBindingByOperatorUid(
        verifiedSession.uid
      );
    }

    if (db.pioneerNode) {
      activeNodes = await db.pioneerNode.count({
        where: { status: 'ACTIVE' },
      });

      // 3. Backwards-compatible fallback to legacy PioneerNode only when central registry has no bound operator
      if (!centralBinding?.operator && !verifiedSession) {
        const configuredUid = (
          process.env.SOLOHOST_OPERATOR_UID ||
          process.env.FOUNDER_PI_UID ||
          ''
        ).trim();

        let matchedPioneer: {
          uid: string;
          username: string | null;
          walletAddress: string | null;
        } | null = null;

        if (configuredUid) {
          matchedPioneer = await db.pioneerNode
            .findUnique({
              where: { uid: configuredUid },
              select: { uid: true, username: true, walletAddress: true },
            })
            .catch(() => null);
        }

        if (
          !matchedPioneer &&
          rawConfiguredNodeId &&
          isValidSoloHostNodeId(rawConfiguredNodeId)
        ) {
          const nodeMatch = await db.pioneerNode
            .findFirst({
              where: {
                nodeId: rawConfiguredNodeId,
                NOT: { uid: { startsWith: 'host:' } },
              },
              orderBy: { lastHeartbeat: 'desc' },
              select: { uid: true, username: true, walletAddress: true },
            })
            .catch(() => null);

          if (isUsablePioneerRecord(nodeMatch)) {
            matchedPioneer = nodeMatch;
          }
        }

        if (!matchedPioneer && db.pioneerNode?.findFirst) {
          const latestActivePioneer = await db.pioneerNode
            .findFirst({
              where: {
                status: 'ACTIVE',
                NOT: { uid: { startsWith: 'host:' } },
              },
              orderBy: { lastHeartbeat: 'desc' },
              select: { uid: true, username: true, walletAddress: true },
            })
            .catch(() => null);

          if (isUsablePioneerRecord(latestActivePioneer)) {
            matchedPioneer = latestActivePioneer;
          }
        }

        if (matchedPioneer) {
          boundOperator = {
            uid: matchedPioneer.uid,
            username:
              matchedPioneer.username &&
              !isUnassignedOrPlaceholder(matchedPioneer.username)
                ? matchedPioneer.username
                : null,
            walletAddress: matchedPioneer.walletAddress,
            verified: false,
            sourceKind: 'PIONEER_NODE',
          };
        }
      }
    }
  } catch (err: any) {
    dbStatus = 'DISCONNECTED';
    dbError = err?.message || 'Database connection unreachable';
    console.warn('[HEALTH_CHECK_WARNING] Database check degraded:', dbError);
  }

  const identity = resolveAndValidateSoloHostRuntimeIdentity({
    hostName,
    centralBinding,
    verifiedSession,
    boundPioneer: boundOperator,
  });

  const meshEnv = getMeshServerEnv({ req, requireApiKey: false });
  const isMainnet = meshEnv.network === 'mainnet';
  const piSandbox = isMainnet ? false : meshEnv.sandbox;
  const resolvedVaultContract = resolveVaultContractId({
    ...process.env,
    NEXT_PUBLIC_PI_SANDBOX: isMainnet ? 'false' : 'true',
  });
  const readinessReport = evaluateMainnetReadiness({
    ...process.env,
    NEXT_PUBLIC_PI_SANDBOX: isMainnet ? 'false' : 'true',
  });
  const vaultContract = resolvedVaultContract || null;
  const realmIsolation = buildRuntimeRealmDiagnostics(meshEnv);

  const deviceId = process.env.DEVICE_ID || hostName;
  const nodeId = identity.nodeId || process.env.NODE_ID?.trim() || `UNASSIGNED-${hostName}`;
  const nodeLabel = identity.nodeLabel || process.env.NODE_LABEL?.trim() || nodeId;
  const nodeIp = process.env.NODE_IP || detectLocalIpv4();
  const isSoloHost = identity.isSoloHost;
  const runtimeType = isSoloHost ? 'SOLOHOST' : process.env.RUNTIME_TYPE || 'STANDALONE';
  const runtime = process.env.RUNTIME_LABEL || process.env.SOLOHOST_RUNTIME || `${hostName}-Runtime`;
  const operator = identity.operator;
  const isHealthy = dbStatus === 'CONNECTED';
  const effectiveBindingVerified = isHealthy ? identity.bindingVerified : false;
  const effectivePaymentEligible = isHealthy ? identity.paymentEligible : false;
  const effectivePaymentEligibilityReason = isHealthy
    ? identity.paymentEligibilityReason
    : 'DATABASE_DISCONNECTED';

  return NextResponse.json(
    {
      status: isHealthy ? 'HEALTHY' : 'DEGRADED',
      timestamp: new Date().toISOString(),
      activeNodes,
      database: dbStatus,
      ...(dbError ? { dbError } : {}),
      network: meshEnv.network,
      realm: meshEnv.realm,
      piSandbox,
      vaultContract,
      realmIsolation,
      readiness: {
        status: readinessReport.status,
        network: readinessReport.network,
        summary: readinessReport.summary,
      },
      runtime,
      runtimeType,
      isSoloHost,
      identityValid: identity.identityValid,
      identityErrors: identity.identityErrors,
      identityWarnings: identity.identityWarnings,
      bindingVerified: effectiveBindingVerified,
      paymentEligible: effectivePaymentEligible,
      paymentEligibilityReason: effectivePaymentEligibilityReason,
      identity: {
        valid: identity.valid,
        soloHostId: identity.soloHostId,
        nodeId: identity.nodeId,
        nodeLabel: identity.nodeLabel,
        nodeTier: identity.nodeTier,
        bindingVerified: effectiveBindingVerified,
        userId: identity.userId,
        operator: identity.operator,
        operatorResolved: identity.operatorResolved,
        operatorSource: identity.operatorSource,
        paymentEligible: effectivePaymentEligible,
        paymentEligibilityReason: effectivePaymentEligibilityReason,
        crossHostMismatch: identity.crossHostMismatch,
        errors: identity.errors,
        warnings: identity.warnings,
      },
      node: {
        nodeId,
        soloHostId: identity.soloHostId,
        nodeLabel,
        nodeTier: identity.nodeTier,
        bindingVerified: effectiveBindingVerified,
        deviceId,
        ip: nodeIp,
        operator,
        operatorSource: identity.operatorSource,
        userId: identity.userId,
        paymentEligible: effectivePaymentEligible,
        paymentEligibilityReason: effectivePaymentEligibilityReason,
      },
    },
    {
      status: isHealthy ? 200 : 503,
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    }
  );
}
