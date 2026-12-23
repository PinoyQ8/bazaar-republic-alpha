// Location: app/api/runtime-config/route.ts
import os from "os";
import { NextRequest, NextResponse } from "next/server";
import {
  checkWanReachableCached,
  parseSoloHostMode,
  resolveLanEndpoint,
  resolvePublicOrigin,
  type SoloHostOperatingMode,
} from "@/lib/solohost-origin";
import { resolveAndValidateSoloHostRuntimeIdentity } from "@/lib/solohost-identity";
import {
  buildRuntimeRealmDiagnostics,
  getMeshServerEnv,
} from "@/lib/pi/paymentEnv";
import {
  resolveStakeContractId,
  resolveTokenContractId,
  resolveVaultContractId,
} from "@/lib/soroban-config";
import { ensureReconnectWorkerStarted } from "@/lib/pos/reconnect-worker";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export type { SoloHostOperatingMode };

function parseTaxRateBps(raw?: string | null): number {
  const parsed = Number.parseInt(String(raw ?? "").trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.min(parsed, 5000);
}

function parseBooleanFlag(
  raw: string | undefined,
  defaultValue: boolean
): boolean {
  if (raw === undefined || raw === null || raw.trim() === "") {
    return defaultValue;
  }
  const normalized = raw.trim().toLowerCase();
  if (
    normalized === "false" ||
    normalized === "0" ||
    normalized === "no" ||
    normalized === "off"
  ) {
    return false;
  }
  if (
    normalized === "true" ||
    normalized === "1" ||
    normalized === "yes" ||
    normalized === "on"
  ) {
    return true;
  }
  return defaultValue;
}

/**
 * Returns non-secret SoloHost LAN/Hybrid & SMB POS runtime metadata.
 * Replaces build-time NEXT_PUBLIC_* baking for per-store/per-node settings.
 */
export async function GET(req: NextRequest) {
  ensureReconnectWorkerStarted();
  const mode = parseSoloHostMode(process.env.SOLOHOST_MODE);
  const { lanIp, lanPort, lanOrigin } = resolveLanEndpoint(req);
  const publicOrigin = resolvePublicOrigin(req);
  const wanStatus = await checkWanReachableCached(mode);

  const storeName =
    process.env.STORE_NAME?.trim() ||
    process.env.NODE_LABEL?.trim() ||
    "My Bazaar Store";
  const currency =
    (process.env.STORE_CURRENCY || "PI").trim().toUpperCase() || "PI";
  const taxRateBps = parseTaxRateBps(process.env.POS_TAX_BPS);
  const allowOfflineCash = parseBooleanFlag(
    process.env.POS_ALLOW_OFFLINE_CASH,
    true
  );
  const meshEnv = getMeshServerEnv({ req, requireApiKey: false });
  const isMainnet = meshEnv.network === "mainnet";
  const piSandbox = isMainnet ? false : meshEnv.sandbox;
  const runtimeSorobanEnv = {
    ...process.env,
    NEXT_PUBLIC_PI_SANDBOX: isMainnet ? "false" : "true",
  };
  const vaultContractId = resolveVaultContractId(runtimeSorobanEnv);
  const stakeContractId = resolveStakeContractId(runtimeSorobanEnv);
  const tokenContractId = resolveTokenContractId(runtimeSorobanEnv);
  const realmIsolation = buildRuntimeRealmDiagnostics(meshEnv);

  const identity = resolveAndValidateSoloHostRuntimeIdentity({
    hostName: os.hostname(),
  });
  const isSoloHost = identity.isSoloHost;
  const posEnabled = parseBooleanFlag(process.env.POS_ENABLED, true);
  const nodeId = identity.nodeId || process.env.NODE_ID?.trim() || null;
  const nodeLabel = identity.nodeLabel || process.env.NODE_LABEL?.trim() || null;

  return NextResponse.json(
    {
      mode,
      lanIp,
      lanPort,
      lanOrigin,
      publicOrigin,
      storeName,
      currency,
      taxRateBps,
      allowOfflineCash,
      network: meshEnv.network,
      realm: meshEnv.realm,
      piSandbox,
      sorobanRpcUrl: meshEnv.rpcUrl,
      networkPassphrase: meshEnv.networkPassphrase,
      vaultContractId: vaultContractId || null,
      stakeContractId: stakeContractId || null,
      tokenContractId: tokenContractId || null,
      realmIsolation,
      wanReachable: wanStatus.reachable,
      posEnabled,
      isSoloHost,
      soloHostId: identity.soloHostId,
      nodeId,
      nodeLabel,
      userId: identity.userId,
      operator: identity.operator,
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
      checkedAt: new Date(wanStatus.checkedAt).toISOString(),
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}
