// Location: app/api/health/route.ts
import os from 'os';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { BAZAAR_VAULT_CONTRACT_ID } from '@/services/bazaarVaultService';
import { ensureReconnectWorkerStarted } from '@/lib/pos/reconnect-worker';
import {
  isUnassignedOrPlaceholder,
  isValidSoloHostNodeId,
  resolveAndValidateSoloHostRuntimeIdentity,
  type BoundOperatorContext,
} from '@/lib/solohost-identity';

export const dynamic = 'force-dynamic';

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

export async function GET() {
  ensureReconnectWorkerStarted();
  let dbStatus = 'DISCONNECTED';
  let activeNodes = 0;
  let boundOperator: BoundOperatorContext | null = null;

  const hostName = os.hostname();
  const rawConfiguredNodeId = (
    process.env.SOLOHOST_ID ||
    process.env.NODE_ID ||
    ''
  ).trim();

  try {
    const db = prisma as any;
    await Promise.race([
      db.$runCommandRaw({ ping: 1 }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('DB Timeout')), 2000)),
    ]);
    dbStatus = 'CONNECTED';

    if (db.pioneerNode) {
      activeNodes = await db.pioneerNode.count({
        where: { status: 'ACTIVE' },
      });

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

      if (!matchedPioneer && rawConfiguredNodeId && isValidSoloHostNodeId(rawConfiguredNodeId)) {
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
            matchedPioneer.username && !isUnassignedOrPlaceholder(matchedPioneer.username)
              ? matchedPioneer.username
              : null,
          walletAddress: matchedPioneer.walletAddress,
        };
      }
    }
  } catch (err: any) {
    console.warn('[HEALTH_CHECK_WARNING] Database check degraded:', err?.message || err);
  }

  const identity = resolveAndValidateSoloHostRuntimeIdentity({
    hostName,
    boundPioneer: boundOperator,
  });

  const deviceId = process.env.DEVICE_ID || hostName;
  const nodeId = identity.nodeId || process.env.NODE_ID?.trim() || `UNASSIGNED-${hostName}`;
  const nodeLabel = identity.nodeLabel || process.env.NODE_LABEL?.trim() || nodeId;
  const nodeIp = process.env.NODE_IP || detectLocalIpv4();
  const isSoloHost = identity.isSoloHost;
  const runtimeType = isSoloHost ? 'SOLOHOST' : process.env.RUNTIME_TYPE || 'STANDALONE';
  const runtime = process.env.RUNTIME_LABEL || process.env.SOLOHOST_RUNTIME || `${hostName}-Runtime`;
  const operator = identity.operator;

  return NextResponse.json(
    {
      status: dbStatus === 'CONNECTED' ? 'HEALTHY' : 'DEGRADED',
      timestamp: new Date().toISOString(),
      activeNodes,
      database: dbStatus,
      vaultContract: BAZAAR_VAULT_CONTRACT_ID,
      runtime,
      runtimeType,
      isSoloHost,
      identityValid: identity.identityValid,
      identityErrors: identity.identityErrors,
      identityWarnings: identity.identityWarnings,
      identity: {
        valid: identity.valid,
        soloHostId: identity.soloHostId,
        nodeId: identity.nodeId,
        nodeLabel: identity.nodeLabel,
        userId: identity.userId,
        operator: identity.operator,
        operatorResolved: identity.operatorResolved,
        operatorSource: identity.operatorSource,
        crossHostMismatch: identity.crossHostMismatch,
        errors: identity.errors,
        warnings: identity.warnings,
      },
      node: {
        nodeId,
        soloHostId: identity.soloHostId,
        nodeLabel,
        deviceId,
        ip: nodeIp,
        operator,
        userId: identity.userId,
      },
    },
    { status: 200 }
  );
}