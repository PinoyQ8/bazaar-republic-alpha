import { NextRequest, NextResponse } from "next/server";
import { authorizeMutatingRoute } from "@/lib/auth/route-guards";
import { getStakingDb } from "@/app/lib/db/stakingDbHelper";
import {
  settleEpochFees,
  SettleEpochInput,
} from "@/app/lib/economics/epochSettlementHelper";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(req: NextRequest) {
  const guard = await authorizeMutatingRoute(req, "ADMIN_MUTATION");
  if (!guard.ok) return guard.response;

  try {
    const body = (await req.json().catch(() => ({}))) as SettleEpochInput;
    const db = await getStakingDb();
    const result = await settleEpochFees(body, db);

    return NextResponse.json(
      {
        success: true,
        settledBy: guard.callerUid,
        ...result,
      },
      { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (err: unknown) {
    console.error("[POST /api/staking/settle-epoch]", err);
    return NextResponse.json(
      { success: false, error: "EPOCH_SETTLEMENT_FAILED" },
      { status: 500 }
    );
  }
}