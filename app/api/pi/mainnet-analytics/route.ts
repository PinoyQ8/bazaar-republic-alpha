// Location: app/api/pi/mainnet-analytics/route.ts
// Stateless, read-only Pi Network Mainnet On-Chain Data Analytics API.
//
// GET  /api/pi/mainnet-analytics[?refresh=1][&lockupRatioPct=54]
//   -> Queries live `https://api.mainnet.minepi.com` across all 10 Genesis & Migration Distributor
//      vaults, recent ledgers, fee_stats, 100 recent operations, and 60 claimable balances
//      (falling back deterministically to the verified Ledger #30,529,195 snapshot if offline).
// POST /api/pi/mainnet-analytics
//   -> Runs deterministic Pi Mainnet macro-liquidity, protocol-reserve & ledger-capacity simulations.

import { NextRequest, NextResponse } from "next/server";
import {
  enforceRateLimitResponse,
  type RateLimitPolicy,
} from "@/lib/security/rateLimit";
import {
  fetchLivePiMainnetAnalytics,
  simulatePiMainnetMacroScenario,
} from "@/lib/pi/mainnetAnalyticsEngine";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const MAINNET_ANALYTICS_GET_POLICY: RateLimitPolicy = {
  scope: "pi_mainnet_analytics_get",
  limit: 45,
  windowMs: 60_000,
};

const MAINNET_ANALYTICS_POST_POLICY: RateLimitPolicy = {
  scope: "pi_mainnet_analytics_post",
  limit: 60,
  windowMs: 60_000,
};

export async function GET(req: NextRequest) {
  const throttled = await enforceRateLimitResponse(req, MAINNET_ANALYTICS_GET_POLICY);
  if (throttled) return throttled;

  const url = new URL(req.url);
  const forceRefresh =
    url.searchParams.get("refresh") === "1" ||
    url.searchParams.get("refresh")?.toLowerCase() === "true";
  const rawLockup = url.searchParams.get("lockupRatioPct");
  const parsedLockup =
    rawLockup !== null && rawLockup.trim() !== "" ? Number(rawLockup) : 54;

  const report = await fetchLivePiMainnetAnalytics({
    forceRefresh,
    assumedLockupRatioPct: Number.isFinite(parsedLockup) ? parsedLockup : 54,
  });

  return NextResponse.json({
    ok: true,
    report,
  });
}

export async function POST(req: NextRequest) {
  const throttled = await enforceRateLimitResponse(req, MAINNET_ANALYTICS_POST_POLICY);
  if (throttled) return throttled;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const projection = simulatePiMainnetMacroScenario({
    migratedPioneersMillions: Number(body.migratedPioneersMillions ?? 15.8),
    avgMigratedBalancePerPioneerPi: Number(
      body.avgMigratedBalancePerPioneerPi ?? 731.94
    ),
    voluntaryLockupRatioPct: Number(body.voluntaryLockupRatioPct ?? 54),
    avgSubentriesPerWallet: Number(body.avgSubentriesPerWallet ?? 0.4),
    dailyActiveCommerceSharePct: Number(body.dailyActiveCommerceSharePct ?? 3.5),
    opsPerActiveWalletPerDay: Number(body.opsPerActiveWalletPerDay ?? 1.8),
    ledgerCloseSec:
      body.ledgerCloseSec !== undefined ? Number(body.ledgerCloseSec) : undefined,
    maxTxSetSize:
      body.maxTxSetSize !== undefined ? Number(body.maxTxSetSize) : undefined,
  });

  return NextResponse.json({
    ok: true,
    projection,
  });
}
