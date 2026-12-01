import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

interface ConfirmChallengeBody {
  challengeId?: string;
  shortCode?: string;
  accessToken?: string;
}

export async function POST(req: NextRequest) {
  try {
    let body: ConfirmChallengeBody;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "INVALID_JSON_PAYLOAD" },
        { status: 400 }
      );
    }

    const challengeId = body?.challengeId?.trim();
    const shortCode = body?.shortCode?.trim().toUpperCase();
    const accessToken = body?.accessToken?.trim();

    if (!accessToken) {
      return NextResponse.json(
        { success: false, error: "MISSING_ACCESS_TOKEN" },
        { status: 400 }
      );
    }

    if (!challengeId && !shortCode) {
      return NextResponse.json(
        { success: false, error: "MISSING_CHALLENGE_IDENTIFIER" },
        { status: 400 }
      );
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    let piRes: Response;
    try {
      piRes = await fetch("https://api.minepi.com/v2/me", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        signal: controller.signal,
      });
    } catch (err: any) {
      clearTimeout(timeout);
      console.error("[CHALLENGE_CONFIRM_PI_UNREACHABLE]:", err?.message || err);
      return NextResponse.json(
        { success: false, error: "PI_PLATFORM_UNREACHABLE" },
        { status: 503 }
      );
    } finally {
      clearTimeout(timeout);
    }

    if (!piRes.ok) {
      const details = await piRes.text().catch(() => "");
      console.warn("[CHALLENGE_CONFIRM_PI_REJECTED]:", piRes.status, details);
      return NextResponse.json(
        { success: false, error: "PI_TOKEN_VERIFICATION_FAILED" },
        { status: 401 }
      );
    }

    const piUser: any = await piRes.json().catch(() => null);
    const verifiedUid = typeof piUser?.uid === "string" ? piUser.uid.trim() : "";
    const verifiedUsername =
      typeof piUser?.username === "string" ? piUser.username.trim() : "";

    if (!verifiedUid) {
      return NextResponse.json(
        { success: false, error: "PI_USER_UID_MISSING" },
        { status: 400 }
      );
    }

    const db = prisma as any;
    if (!db?.qrAuthChallenge) {
      return NextResponse.json(
        { success: false, error: "PRISMA_QR_CHALLENGE_MODEL_UNAVAILABLE" },
        { status: 500 }
      );
    }

    const challenge = await db.qrAuthChallenge.findFirst({
      where: {
        OR: [
          ...(challengeId ? [{ challengeId }] : []),
          ...(shortCode ? [{ shortCode }] : []),
        ],
      },
    });

    if (!challenge) {
      return NextResponse.json(
        { success: false, error: "CHALLENGE_NOT_FOUND" },
        { status: 404 }
      );
    }

    if (challenge.expiresAt && new Date(challenge.expiresAt).getTime() <= Date.now()) {
      await db.qrAuthChallenge
        .update({
          where: { id: challenge.id },
          data: { status: "EXPIRED" },
        })
        .catch(() => null);

      return NextResponse.json(
        { success: false, error: "CHALLENGE_EXPIRED" },
        { status: 410 }
      );
    }

    if (challenge.status !== "PENDING") {
      return NextResponse.json(
        {
          success: false,
          error: `CHALLENGE_NOT_PENDING_${String(challenge.status).toUpperCase()}`,
        },
        { status: 409 }
      );
    }

    const updated = await db.qrAuthChallenge.update({
      where: { id: challenge.id },
      data: {
        status: "APPROVED",
        verifiedUid,
        verifiedUsername: verifiedUsername || verifiedUid,
      },
    });

    if (db?.user?.upsert) {
      await db.user
        .upsert({
          where: { walletAddress: verifiedUid },
          update: { updatedAt: new Date() },
          create: {
            walletAddress: verifiedUid,
            nodeType: "SOLOHOST_NODE",
            uptimeShield: 92.0,
          },
        })
        .catch((upsertErr: any) => {
          console.warn("[CHALLENGE_CONFIRM_USER_UPSERT_WARN]:", upsertErr?.message || upsertErr);
        });
    }

    return NextResponse.json(
      {
        success: true,
        challengeId: updated.challengeId,
        shortCode: updated.shortCode,
        status: updated.status,
        pioneer: {
          uid: verifiedUid,
          username: verifiedUsername || verifiedUid,
        },
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error("[CHALLENGE_CONFIRM_ERROR]:", error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || "CHALLENGE_CONFIRM_INTERNAL_ERROR",
      },
      { status: 500 }
    );
  }
}