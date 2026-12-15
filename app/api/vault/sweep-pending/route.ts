// Location: app/api/vault/sweep-pending/route.ts
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { NextRequest, NextResponse } from "next/server";
import {
  authorizePosAdmin,
  verifySyncWorkerSecret,
} from "@/lib/pos/staff-auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  let isWorker = false;

  // 1. Authorization guard runs first inside an isolated try/catch before any DB, worker, or body parsing.
  try {
    isWorker = verifySyncWorkerSecret(req);
    if (!isWorker) {
      const admin = await authorizePosAdmin(req);
      if (!admin.ok) {
        if (admin.status === 403) {
          return NextResponse.json(
            {
              ok: false,
              error: admin.error || "FORBIDDEN",
            },
            { status: 403 }
          );
        }
        return NextResponse.json(
          { ok: false, error: "UNAUTHORIZED" },
          { status: 401 }
        );
      }
    }
  } catch (authError) {
    console.warn("[VAULT-SWEEP-AUTH-WARN]", authError);
    return NextResponse.json(
      { ok: false, error: "UNAUTHORIZED" },
      { status: 401 }
    );
  }

  // 2. Parse optional JSON body and execute sweep only after authorization succeeds.
  try {
    const body = await req.json().catch(() => ({}));
    const targetEscrowId =
      typeof body?.escrowId === "string" && body.escrowId.trim()
        ? body.escrowId.trim().replace(/-/g, "_")
        : null;
    const limit = Math.min(Math.max(Number(body?.limit) || 10, 1), 25);
    const rawScope = String(body?.scope || "all")
      .trim()
      .toLowerCase();
    const scope =
      rawScope === "escrows" || rawScope === "pos_batches" ? rawScope : "all";

    const [{ runFullReconnectSweep }, { ensureReconnectWorkerStarted }] =
      await Promise.all([
        import("@/lib/pos/reconnect-sync"),
        import("@/lib/pos/reconnect-worker"),
      ]);

    ensureReconnectWorkerStarted();

    const report = await runFullReconnectSweep({
      scope,
      escrowId: targetEscrowId,
      limit,
      source: isWorker ? "SYNC_WORKER" : "ADMIN_MANUAL",
    });

    return NextResponse.json({ ok: true, ...report }, { status: 200 });
  } catch (error: any) {
    console.error("[VAULT-SWEEP-ERROR]", error);
    return NextResponse.json(
      {
        ok: false,
        success: false,
        error: error?.message || "Failed to execute PENDING_ONCHAIN sweep.",
      },
      { status: 500 }
    );
  }
}
