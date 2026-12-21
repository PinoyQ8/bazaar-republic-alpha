// Location: app/api/mesh-economy/route.ts
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function retiredGoldPegResponse(): NextResponse {
  return NextResponse.json(
    {
      success: false,
      error: "LEGACY_GOLD_PEG_RETIRED",
      message:
        "Legacy 1mg gold-peg conversion is retired per Whitepaper v2.1 (§1.1 / §4.2). Live settlement enforces the fixed 1 Pi = 1,000 mBZR peg (10^7 stroops) via /api/swap and /api/redeem; non-settlement R&D modeling remains isolated in app/lib/economics/sim/goldPegFeasibility.ts.",
      canonicalEndpoints: ["/api/swap", "/api/redeem"],
    },
    { status: 410, headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}

export async function GET() {
  return retiredGoldPegResponse();
}

export async function POST() {
  return retiredGoldPegResponse();
}