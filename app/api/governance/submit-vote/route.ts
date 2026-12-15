// Location: app/api/governance/submit-vote/route.ts
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { NextRequest, NextResponse } from "next/server";
import { POST as castCanonicalProposalVote } from "@/app/api/governance/proposals/[id]/route";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  try {
    const body = await req.json().catch(() => ({}));
    const proposalId = String(body?.proposalId || body?.id || "").trim();
    const voterUid = String(
      body?.voterUid || body?.pioneer_id || body?.uid || ""
    ).trim();
    const decision = body?.decision ?? body?.choice ?? body?.vote_decision;

    if (!proposalId || !voterUid || !decision) {
      return NextResponse.json(
        {
          success: false,
          error:
            "INVALID_PARAMETERS: Missing proposalId, voterUid, or decision.",
        },
        { status: 400 }
      );
    }

    const forwarded = new NextRequest(
      new URL(
        `/api/governance/proposals/${encodeURIComponent(proposalId)}`,
        req.url
      ),
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ voterUid, decision }),
      }
    );

    return await castCanonicalProposalVote(forwarded, {
      params: Promise.resolve({ id: proposalId }),
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to record governance vote.";
    console.error("[GOVERNANCE/SUBMIT-VOTE ERROR]:", error);
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}
