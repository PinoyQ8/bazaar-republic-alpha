import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const wallet = (searchParams.get("wallet") || "").trim();
  const uid = (searchParams.get("uid") || "").trim();

  if (!wallet && !uid) {
    return NextResponse.json(
      { active: false, error: "Missing wallet or uid query parameter." },
      { status: 400 }
    );
  }

  try {
    if (!prisma) {
      throw new Error("Prisma client uninitialized");
    }

    const whereClause =
      wallet && uid
        ? { OR: [{ walletAddress: wallet }, { uid }, { username: uid }] }
        : wallet
        ? { walletAddress: wallet }
        : { OR: [{ uid }, { username: uid }, { walletAddress: uid }] };

    const pioneer = await prisma.pioneerNode.findFirst({
      where: whereClause,
      select: {
        id: true,
        uid: true,
        username: true,
        walletAddress: true,
        tier: true,
        assignedChamber: true,
        status: true,
        isFrozen: true,
        trustScore: true,
        uptimeShield: true,
        stakedPi: true,
        mintedPiTotal: true,
        dormancyPiBalance: true,
        mbzrBalance: true,
        mbzrBalanceSubunits: true,
        mbzrBalanceFormatted: true,
        syncState: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!pioneer) {
      return NextResponse.json(
        {
          active: false,
          registered: false,
          message: "Pioneer node not found in state ledger.",
        },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        active: !pioneer.isFrozen,
        registered: true,
        pioneer,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error("[PASSPORT_QUERY_ERROR]:", error);
    return NextResponse.json(
      {
        active: false,
        degraded: true,
        error: "STATE_LEDGER_TEMPORARILY_OFFLINE",
        details: error?.message,
      },
      { status: 500 }
    );
  }
}