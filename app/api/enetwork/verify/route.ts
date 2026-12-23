import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function retired() {
  return NextResponse.json(
    {
      success: false,
      error: "ENDPOINT_RETIRED",
      message: "Legacy E-Network verify stub retired. Use /api/verify-provider.",
    },
    { status: 410 }
  );
}

export async function GET() {
  return retired();
}

export async function POST() {
  return retired();
}
