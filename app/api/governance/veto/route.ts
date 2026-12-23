// @deprecated Legacy Mongoose veto endpoint quarantined.
// Use POST /api/governance/proposals/:id/founder-hold with action: "SOFT_VETO".
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  return NextResponse.json(
    {
      success: false,
      code: "ENDPOINT_DEPRECATED",
      error:
        "Legacy /api/governance/veto has been quarantined. Use POST /api/governance/proposals/:id/founder-hold with action 'SOFT_VETO'.",
      replacement: "/api/governance/proposals/[id]/founder-hold",
    },
    { status: 410 }
  );
}
