import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { validateToken } from "@/lib/auth/token-validation";
import { PioneerNode } from "@/models/PioneerNode";
import { attachPassportCookie, isFounderUid } from "@/lib/auth/founderPassport";
import {
  clearDemoSessionCookie,
  isRequestHttps,
  setMeshSessionCookie,
} from "@/lib/solohost-auth";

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
    const founder = isFounderUid(verifiedUid);

    await ensureMongoConnected();

    const now = new Date();
    const setFields: Record<string, unknown> = {
      username: verifiedUsername,
      lastActivityTimestamp: now,
    };

    if (founder) {
      setFields.tier = "BAZAAR_FOUNDER";
      setFields.assignedChamber = "FOUNDER";
      setFields.status = "ACTIVE";
      setFields.isFrozen = false;
    }

    const node: any = await PioneerNode.findOneAndUpdate(
      { uid: verifiedUid },
      {
        $setOnInsert: {
          uid: verifiedUid,
          status: "ACTIVE",
          tier: founder ? "BAZAAR_FOUNDER" : "CITIZEN",
          assignedChamber: founder ? "FOUNDER" : "CITIZEN",
          trustScore: 100,
          stakedPi: 0,
          isFrozen: false,
          createdAt: now,
        },
        $set: setFields,
      },
      { upsert: true, new: true }
    );

    const nodeStatus = String(node?.status || "").toUpperCase();
    const isFrozen =
      Boolean(node?.isFrozen) ||
      nodeStatus === "FROZEN" ||
      nodeStatus === "QUARANTINED" ||
      nodeStatus === "SUSPENDED" ||
      nodeStatus === "REVOKED";

    if (isFrozen) {
      return NextResponse.json(
        { success: false, code: "NODE_SANCTIONED", error: "NODE_SANCTIONED_FROZEN" },
        { status: 403 }
      );
    }

    const resolvedTier = String(node?.tier || (founder ? "BAZAAR_FOUNDER" : "CITIZEN"));
    const resolvedChamber = String(node?.assignedChamber || (founder ? "FOUNDER" : "CITIZEN"));
    const hasActivePassport =
      founder ||
      (nodeStatus === "ACTIVE" && resolvedTier !== "UNREGISTERED");

    const response = NextResponse.json(
      {
        success: true,
        passportIssued: hasActivePassport,
        isFounder: founder,
        user: {
          uid: verifiedUid,
          username: verifiedUsername,
          tier: resolvedTier,
          assignedChamber: resolvedChamber,
          status: node?.status ?? "ACTIVE",
        },
      },
      { status: 200 }
    );

    clearDemoSessionCookie(response, req);
    setMeshSessionCookie(response, req, verifiedUid);

    if (hasActivePassport) {
      attachPassportCookie(
        response,
        {
          uid: verifiedUid,
          username: verifiedUsername,
          tier: resolvedTier,
          chamber: resolvedChamber,
          active: true,
          isFounder: founder,
          issuedAt: Date.now(),
        },
        { crossSiteHttps: isRequestHttps(req) }
      );
    }

    return response;
  } catch (error: any) {
    console.error("[MESH-BRIDGE] AUTH FRACTURE:", error?.message || error);
    return NextResponse.json(
      { success: false, error: "SERVER_PANIC" },
      { status: 500 }
    );
  }
}
