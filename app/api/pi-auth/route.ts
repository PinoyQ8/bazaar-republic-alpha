import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { validateToken } from "@/lib/auth/token-validation";
import { PioneerNode } from "@/models/PioneerNode";

export const dynamic = "force-dynamic";

async function ensureMongoConnected() {
  if (mongoose.connection.readyState === 1) return;
  const uri = process.env.MONGODB_URI || process.env.DATABASE_URL;
  if (!uri) {
    throw new Error("Missing MONGODB_URI or DATABASE_URL environment variable.");
  }
  await mongoose.connect(uri, {
    bufferCommands: false,
    serverSelectionTimeoutMS: 5000,
  });
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);

    const auth = await validateToken({
      authorizationHeader: req.headers.get("authorization"),
      token: typeof body?.accessToken === "string" ? body.accessToken : null,
      kind: "PI_OAUTH_BEARER",
      checkNodeStanding: false,
    });

    if (!auth.ok || !auth.uid || !auth.username) {
      const code = auth.code ?? "INVALID_TOKEN";

      if (code === "MISSING_TOKEN" || code === "MALFORMED_TOKEN") {
        return NextResponse.json(
          { success: false, code, error: "ACCESS_TOKEN_MISSING" },
          { status: 401 }
        );
      }

      if (code === "UPSTREAM_UNAVAILABLE") {
        console.error("[MESH-BRIDGE] Pi Platform unreachable.");
        return NextResponse.json(
          { success: false, code, error: "PI_PLATFORM_TIMEOUT" },
          { status: 503 }
        );
      }

      if (auth.httpStatus === 502 || (auth.ok && (!auth.uid || !auth.username))) {
        return NextResponse.json(
          { success: false, code, error: "MALFORMED_PI_USER_PAYLOAD" },
          { status: 502 }
        );
      }

      const status = auth.ok ? 401 : auth.httpStatus || 401;
      console.warn("[MESH-BRIDGE] Pi token rejected:", status, code);
      return NextResponse.json(
        { success: false, code, error: "INVALID_PI_TOKEN" },
        { status }
      );
    }

    const verifiedUid = auth.uid;
    const verifiedUsername = auth.username;

    await ensureMongoConnected();

    const now = new Date();
    const node: any = await PioneerNode.findOneAndUpdate(
      { uid: verifiedUid },
      {
        $setOnInsert: {
          uid: verifiedUid,
          status: "ACTIVE",
          tier: "CITIZEN",
          trustScore: 10,
          stakedPi: 0,
          isFrozen: false,
          createdAt: now,
        },
        $set: {
          username: verifiedUsername,
          lastActivityTimestamp: now,
        },
      },
      { upsert: true, new: true }
    );

    const nodeStatus = String(node?.status || "").toUpperCase();
    if (
      node?.isFrozen ||
      nodeStatus === "FROZEN" ||
      nodeStatus === "QUARANTINED" ||
      nodeStatus === "SUSPENDED"
    ) {
      return NextResponse.json(
        { success: false, code: "NODE_SANCTIONED", error: "NODE_SANCTIONED_FROZEN" },
        { status: 403 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        user: {
          uid: verifiedUid,
          username: verifiedUsername,
          tier: node?.tier ?? "CITIZEN",
          status: node?.status ?? "ACTIVE",
        },
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error("[MESH-BRIDGE] AUTH FRACTURE:", error?.message || error);
    return NextResponse.json(
      { success: false, error: "SERVER_PANIC" },
      { status: 500 }
    );
  }
}