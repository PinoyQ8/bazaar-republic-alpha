// Location: app/api/runtime-config/route.ts
import { NextRequest, NextResponse } from "next/server";
import {
  checkWanReachableCached,
  parseSoloHostMode,
  resolveLanEndpoint,
  resolvePublicOrigin,
  type SoloHostOperatingMode,
} from "@/lib/solohost-origin";
import { resolveVaultContractId } from "@/lib/soroban-config";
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
  const vaultContractId = resolveVaultContractId();

  const isSoloHost =
    process.env.SOLOHOST === "true" ||
    Boolean(
      process.env.SOLOHOST_RUNTIME ||
        process.env.SOLOHOST_PUBLIC_URL ||
        process.env.SOLOHOST_LAN_IP
    );
  const posEnabled = parseBooleanFlag(process.env.POS_ENABLED, true);
  const nodeId = process.env.NODE_ID?.trim() || null;
  const nodeLabel = process.env.NODE_LABEL?.trim() || null;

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
      vaultContractId,
      wanReachable: wanStatus.reachable,
      posEnabled,
      isSoloHost,
      nodeId,
      nodeLabel,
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
