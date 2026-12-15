// Location: app/api/governance/submit-proposal/route.ts
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { NextRequest, NextResponse } from "next/server";
import { POST as createCanonicalProposal } from "@/app/api/governance/proposals/route";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  try {
    const payload = await req.json().catch(() => ({}));
    const proposerUid = String(
      payload?.proposerUid ||
        payload?.authorUid ||
        payload?.pioneer_id ||
        payload?.uid ||
        ""
    ).trim();
    const title = String(payload?.title || "").trim();
    const description = String(payload?.description || "").trim();

    if (!proposerUid || !title || !description) {
      return NextResponse.json(
        {
          success: false,
          status: "LOGIC_BREACH",
          error: "Incomplete proposal payload: proposerUid, title, and description are required.",
        },
        { status: 400 }
      );
    }

    const forwarded = new NextRequest(
      new URL("/api/governance/proposals", req.url),
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...payload,
          proposerUid,
          authorUid: proposerUid,
          title,
          description,
        }),
      }
    );

    return await createCanonicalProposal(forwarded);
  } catch (error: unknown) {
    const errorMessage =
      error instanceof Error ? error.message : "Unknown governance submission failure";
    console.error("[GOVERNANCE/SUBMIT-PROPOSAL ERROR]:", error);
    return NextResponse.json(
      {
        success: false,
        status: "FORGE_FAILED",
        error: errorMessage,
      },
      { status: 500 }
    );
  }
}
