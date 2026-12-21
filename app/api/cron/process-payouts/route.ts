// Location: app/api/cron/process-payouts/route.ts
import { NextRequest, NextResponse } from "next/server";
import { safeEqualSecret } from "@/lib/auth/route-guards";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function authorizeCron(req: NextRequest): NextResponse | null {
  const cronSecret = (process.env.CRON_SECRET || "").trim();
  const adminSecret = (process.env.ADMIN_SECRET || "").trim();
  const workerSecret = (process.env.SYNC_WORKER_SECRET || "").trim();

  const headerCron = (req.headers.get("x-cron-secret") || "").trim();
  const headerAdmin = (req.headers.get("x-admin-secret") || "").trim();
  const headerWorker = (req.headers.get("x-sync-worker-secret") || "").trim();
  const authHeader = (req.headers.get("authorization") || "").trim();
  const bearer = /^Bearer\s+/i.test(authHeader)
    ? authHeader.replace(/^Bearer\s+/i, "").trim()
    : "";

  const authorized =
    (Boolean(headerCron) &&
      (safeEqualSecret(headerCron, cronSecret) ||
        safeEqualSecret(headerCron, adminSecret))) ||
    (Boolean(headerAdmin) && safeEqualSecret(headerAdmin, adminSecret)) ||
    (Boolean(headerWorker) && safeEqualSecret(headerWorker, workerSecret)) ||
    (Boolean(bearer) &&
      (safeEqualSecret(bearer, cronSecret) ||
        safeEqualSecret(bearer, adminSecret) ||
        safeEqualSecret(bearer, workerSecret)));

  if (!authorized) {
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

  // Fail closed: retired TEST_mBZR and public Stellar Horizon payout paths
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