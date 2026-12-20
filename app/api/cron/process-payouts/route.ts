// Location: app/api/cron/process-payouts/route.ts
import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function safeEqualSecret(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function authorizeCron(req: NextRequest): NextResponse | null {
  const expected = (
    process.env.CRON_SECRET ||
    process.env.ADMIN_SECRET ||
    ""
  ).trim();
  const provided = (
    req.headers.get("x-cron-secret") ||
    req.headers.get("x-admin-secret") ||
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
    ""
  ).trim();

  if (!expected || !provided || !safeEqualSecret(provided, expected)) {
    return NextResponse.json(
      {
        success: false,
        error: "UNAUTHORIZED_CRON_DISPATCH",
        message: "Valid cron or admin secret header is required.",
      },
      { status: 401 }
    );
  }
  return null;
}

export async function GET() {
  return NextResponse.json(
    {
      success: false,
      error: "METHOD_NOT_ALLOWED",
      message:
        "Legacy GET payout trigger and TEST_mBZR/public Horizon execution are disabled. Use authenticated POST /api/node/epoch-payouts.",
    },
    { status: 405, headers: { Allow: "POST" } }
  );
}

export async function POST(req: NextRequest) {
  const denied = authorizeCron(req);
  if (denied) return denied;

  // Fail closed until wired to central SoloHost epoch ledger / Pi Mainnet A2U
  return NextResponse.json(
    {
      success: false,
      error: "LEGACY_PAYOUT_ROUTE_RETIRED",
      message:
        "TEST_mBZR and public Stellar Horizon payouts are retired per Whitepaper v2.1. Dispatch epochs via POST /api/node/epoch-payouts.",
    },
    { status: 410 }
  );
}