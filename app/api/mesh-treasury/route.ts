// Location: app/api/mesh-treasury/route.ts
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function retiredGoldTreasuryResponse(): NextResponse {
  return NextResponse.json(
    {
      success: false,
      error: "LEGACY_GOLD_TREASURY_RETIRED",
      message:
        "Legacy 5% gold-reserve routing and unauthenticated placeholder burn exits are retired per Whitepaper v2.1 (§1.1 / §4.3). Use authenticated POST /api/redeem (50 bps BigInt melt tariff) and /api/staking/pool.",
      canonicalEndpoints: ["/api/redeem", "/api/swap", "/api/staking/pool"],
    },
    { status: 410, headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}

export async function GET() {
  return retiredGoldTreasuryResponse();
}

export async function POST() {
  return retiredGoldTreasuryResponse();
}