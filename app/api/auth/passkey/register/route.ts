// Location: app/api/auth/passkey/register/route.ts
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { readMeshSessionCookie } from "@/lib/solohost-auth";
import { separateSoloHostIdentities } from "@/lib/solohost-identity";

interface RegisterPasskeyRequestBody {
  pioneerUid?: string;
  credentialId?: string;
  publicKey?: string;
  transports?: string[];
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const rawUid = (
      searchParams.get("uid") ||
      searchParams.get("pioneerUid") ||
      req.headers.get("x-pioneer-uid") ||
      ""
    ).trim();

    if (!rawUid) {
      return NextResponse.json(
        { success: false, error: "Missing uid parameter", credentials: [] },
        { status: 400 }
      );
    }

    const node = await prisma.pioneerNode.findFirst({
      where: {
        OR: [{ uid: rawUid }, { username: rawUid }, { walletAddress: rawUid }],
      },
      select: { uid: true },
    });

    const targetUid = node?.uid || rawUid;
    const credentials = await prisma.passkeyCredential.findMany({
      where: { pioneerUid: targetUid },
      orderBy: { createdAt: "desc" },
      select: {
        credentialId: true,
        transports: true,
        counter: true,
        createdAt: true,
      },
    });

    return NextResponse.json({
      success: true,
      pioneerUid: targetUid,
      count: credentials.length,
      credentials: credentials.map((c) => ({
        credentialId: c.credentialId,
        transports: c.transports,
        counter: c.counter,
        createdAt: c.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error("Passkey Lookup Error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to query passkey credentials", credentials: [] },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as RegisterPasskeyRequestBody;

    const sessionUid = readMeshSessionCookie(req);
    const headerUid =
      req.headers.get("x-pioneer-uid") || req.headers.get("x-actor-uid") || "";
    const pioneerUid = String(sessionUid || body.pioneerUid || headerUid || "").trim();
    const credentialId = String(body.credentialId || "").trim();
    const publicKey = String(body.publicKey || "").trim();
    const transports =
      Array.isArray(body.transports) && body.transports.length > 0
        ? body.transports.map((t) => String(t).trim()).filter(Boolean)
        : ["internal"];

    if (!pioneerUid || !credentialId || !publicKey) {
      return NextResponse.json(
        { error: "Missing required passkey registration fields" },
        { status: 400 }
      );
    }

    if (credentialId.length < 8) {
      return NextResponse.json(
        { error: "Invalid passkey credentialId format" },
        { status: 400 }
      );
    }

    // 🛡️ Type-safe assertion bypass for runtime synchronization
    const db = prisma as any;

    const pioneer = await db.pioneerNode.findUnique({
      where: { uid: pioneerUid },
    });

    if (!pioneer) {
      return NextResponse.json(
        { error: "Pioneer node not found in registry" },
        { status: 404 }
      );
    }

    const nodeStatus = String(pioneer.status || "").toUpperCase();
    if (
      pioneer.isFrozen ||
      nodeStatus === "FROZEN" ||
      nodeStatus === "QUARANTINED" ||
      nodeStatus === "SUSPENDED"
    ) {
      return NextResponse.json(
        { error: "Passkey registration is blocked for frozen or suspended nodes" },
        { status: 403 }
      );
    }

    const existingCredential = await db.passkeyCredential.findUnique({
      where: { credentialId },
    });

    if (existingCredential && existingCredential.pioneerUid !== pioneer.uid) {
      return NextResponse.json(
        { error: "Credential is already bound to another Pioneer account" },
        { status: 409 }
      );
    }

    const savedCredential = await db.passkeyCredential.upsert({
      where: { credentialId },
      update: {
        publicKey,
        transports,
        counter: { increment: 1 },
      },
      create: {
        credentialId,
        pioneerUid: pioneer.uid,
        publicKey,
        counter: 0,
        transports,
      },
    });

    const separated = separateSoloHostIdentities({
      piUid: pioneer.uid,
      nodeId: pioneer.nodeId,
      nodeLabel: pioneer.nodeLabel,
      fallbackEnvHost: true,
    });

    await db.auditLog
      ?.create?.({
        data: {
          action: "PASSKEY_REGISTERED",
          nodeId: separated.soloHostId || pioneer.uid,
          payload: JSON.stringify({
            pioneerUid: pioneer.uid,
            userId: separated.userId,
            soloHostId: separated.soloHostId,
            credentialId: savedCredential.credentialId,
            transports: savedCredential.transports,
          }),
        },
      })
      .catch(() => null);

    return NextResponse.json(
      {
        success: true,
        credentialId: savedCredential.credentialId,
        pioneerUid: savedCredential.pioneerUid,
        userId: separated.userId,
        soloHostId: separated.soloHostId,
        nodeId: separated.nodeId,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Passkey Registration Error:", error);
    return NextResponse.json(
      { error: "Internal Server Error during passkey binding" },
      { status: 500 }
    );
  }
}