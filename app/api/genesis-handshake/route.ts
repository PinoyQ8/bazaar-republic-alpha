// Location: app/api/genesis-handshake/route.ts
import os from 'os';
import { NextResponse } from 'next/server';
import {
  getAuthoritativePioneerByUid,
  readMeshSessionCookie,
} from '@/lib/solohost-auth';
import {
  isValidSoloHostNodeId,
  resolveAndValidateSoloHostRuntimeIdentity,
  separateSoloHostIdentities,
} from '@/lib/solohost-identity';

// Academy Payload
const ACADEMY_PAYLOAD = {
  version: "Protocol 24",
  status: "NEO-SYNC ACTIVE",
  academy_baseline: {
    vision: "The Bazaar Republic is a decentralized, resilient digital ecosystem built to empower Real Pioneers with absolute digital sovereignty. We forge living, programmable infrastructure where community-driven governance and decentralized utility thrive side by side."
  }
};

// Security Config
const MAX_REQUESTS_PER_MINUTE = 5;
const MAX_TIMESTAMP_AGE_MS = 60000; // 60 seconds max age for replay protection

// Basic In-Memory Rate Limiter (For Vercel KV/Redis in Mainnet, Memory for Alpha)
const rateLimitMap = new Map<string, { count: number; startTime: number }>();

function applyRateLimit(ip: string): boolean {
  const currentTime = Date.now();
  const windowData = rateLimitMap.get(ip);

  if (!windowData) {
    rateLimitMap.set(ip, { count: 1, startTime: currentTime });
    return true;
  }

  if (currentTime - windowData.startTime > 60000) {
    rateLimitMap.set(ip, { count: 1, startTime: currentTime });
    return true;
  }

  if (windowData.count >= MAX_REQUESTS_PER_MINUTE) {
    return false; // Rate limit exceeded
  }

  windowData.count++;
  return true;
}

export async function POST(request: Request) {
  try {
    // 1. Extract IP for Rate Limiting
    const ip = request.headers.get('x-forwarded-for') || '127.0.0.1';

    if (!applyRateLimit(ip)) {
      return NextResponse.json(
        { error: "MESH Shield Active: Rate Limit Exceeded. Cool down node." },
        { status: 429 }
      );
    }

    const body = await request.json();
    const { nodeId, soloHostId, masterTS } = body;

    // 2. Strict Data Sanitization & Node Signature Check
    const nodeRegex = /^genesis-(0[0-9]{2}|100)$/;
    const isGenesisSlot = typeof nodeId === 'string' && nodeRegex.test(nodeId);
    const isSoloHostNode =
      typeof nodeId === 'string' &&
      isValidSoloHostNodeId(nodeId) &&
      (/^(Node-|BZR-SH-)/i.test(nodeId) || /SoloHost$/i.test(nodeId));

    if (!nodeId || (!isGenesisSlot && !isSoloHostNode)) {
      return NextResponse.json(
        { error: "Handshake Refused: Invalid Node Signature Key." },
        { status: 401 }
      );
    }

    // 3. Replay Protection via Master Timestamp
    if (!masterTS || typeof masterTS !== 'number') {
      return NextResponse.json(
        { error: "Handshake Refused: Master TS Sync Missing or Invalid." },
        { status: 400 }
      );
    }

    const timeDifference = Math.abs(Date.now() - masterTS);
    if (timeDifference > MAX_TIMESTAMP_AGE_MS) {
      return NextResponse.json(
        { error: "Handshake Refused: Timestamp Expired. Replay Attack Prevented." },
        { status: 401 }
      );
    }

    // 4. Separate verified userId (only from server-verified HttpOnly session) from host soloHostId / nodeId
    const sessionUid = readMeshSessionCookie(request);
    const sessionStanding = sessionUid
      ? await getAuthoritativePioneerByUid(sessionUid)
      : null;
    const authenticatedStanding =
      sessionStanding && sessionStanding.ok ? sessionStanding.standing : null;

    const runtimeIdentity = resolveAndValidateSoloHostRuntimeIdentity({
      hostName: os.hostname(),
    });
    const separated = separateSoloHostIdentities({
      piUid: authenticatedStanding?.uid || null,
      soloHostId:
        typeof soloHostId === 'string'
          ? soloHostId
          : isSoloHostNode
          ? nodeId
          : null,
      fallbackEnvHost: true,
    });

    // 5. Successful Execution (never auto-trust unauthenticated handshake payloads for payment eligibility)
    return NextResponse.json({
      success: true,
      nodeId,
      soloHostId: separated.soloHostId ?? runtimeIdentity.soloHostId,
      nodeLabel: separated.nodeLabel ?? runtimeIdentity.nodeLabel,
      userId: authenticatedStanding?.userId ?? null,
      identityAuthenticated: Boolean(authenticatedStanding),
      paymentEligible: false,
      identityValid: runtimeIdentity.identityValid,
      timestamp: Date.now(),
      message: `Handshake verified. Welcome to the Academy, Node ${nodeId}.`,
      payload: ACADEMY_PAYLOAD
    }, { status: 200 });

  } catch (error) {
    return NextResponse.json(
      { error: "Handshake Fault: Internal Logic Integrity Breached." },
      { status: 500 }
    );
  }
}
