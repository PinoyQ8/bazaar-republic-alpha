// Location: app/api/pi/network-stats/route.ts
import { NextRequest, NextResponse } from "next/server";
import { resolveMeshNetwork } from "@/lib/pi/paymentEnv";
import {
  getPiHorizonNetworkStats,
  lookupPiHorizonEntity,
  type PiExplorerNetwork,
} from "@/lib/pi/horizonStats";

export const dynamic = "force-dynamic";

function resolveRequestedNetwork(req: NextRequest): PiExplorerNetwork {
  const param = (req.nextUrl.searchParams.get("network") || "")
    .trim()
    .toLowerCase();
  if (param === "mainnet") return "mainnet";
  if (param === "testnet") return "testnet";
  return resolveMeshNetwork({ req });
}

/**
 * Strictly read-only, cached Pi Horizon statistics & TXID/Wallet/Ledger lookup proxy.
 * Zero DB mutations; safe on both Mainnet Republic DAO and Testnet Academy hosts.
 */
export async function GET(req: NextRequest) {
  try {
    const network = resolveRequestedNetwork(req);
    const lookupQuery = (
      req.nextUrl.searchParams.get("lookup") ||
      req.nextUrl.searchParams.get("q") ||
      ""
    ).trim();
    const forceRefresh = req.nextUrl.searchParams.get("refresh") === "1";

    if (lookupQuery) {
      const lookup = await lookupPiHorizonEntity(network, lookupQuery);
      return NextResponse.json(
        {
          success: lookup.ok,
          network,
          lookup,
        },
        {
          status: lookup.ok ? 200 : lookup.status,
          headers: { "Cache-Control": "no-store" },
        }
      );
    }

    const stats = await getPiHorizonNetworkStats(network, { forceRefresh });
    return NextResponse.json(
      {
        success: stats.reachable || stats.stale,
        ...stats,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": forceRefresh
            ? "no-store"
            : "public, s-maxage=10, stale-while-revalidate=20",
        },
      }
    );
  } catch (err: unknown) {
    console.error("[GET /api/pi/network-stats]", err);
    return NextResponse.json(
      {
        success: false,
        error:
          err instanceof Error
            ? err.message
            : "Failed to load Pi Horizon statistics.",
      },
      { status: 500 }
    );
  }
}
