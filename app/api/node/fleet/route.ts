// Location: app/api/node/fleet/route.ts
import { NextResponse } from "next/server";
import { listCentralSoloHostFleet } from "@/lib/solohost-registry";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const snapshot = await listCentralSoloHostFleet();
    return NextResponse.json(
      {
        success: true,
        timestamp: snapshot.timestamp,
        onlineWindowSeconds: snapshot.onlineWindowSeconds,
        ...snapshot.summary,
        summary: snapshot.summary,
        fleet: snapshot.fleet,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      }
    );
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to read central SoloHost fleet.";
    console.error("[FLEET_READ_ERROR]:", message);
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}
