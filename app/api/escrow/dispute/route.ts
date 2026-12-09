import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const PI_TO_MBZR = 1000;
const DEFAULT_BOND_RATE = 0.1; // 10% collateral mBZR bond (within 5-10% spec)
const MIN_BOND_MBZR = 100;
const ELDER_QUORUM_SIZE = 5;
const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

const FALLBACK_GENESIS_ELDERS = [
  "genesis_elder_01",
  "genesis_elder_02",
  "genesis_elder_03",
  "genesis_elder_04",
  "genesis_elder_05",
];

function isHexObjectId(value: unknown): value is string {
  return typeof value === "string" && OBJECT_ID_REGEX.test(value.trim());
}

async function selectVrfElders(
  db: any,
  seed: string,
  excludedUids: Set<string>
): Promise<string[]> {
  let candidateUids: string[] = [];

  if (db?.pioneerNode?.findMany) {
    const eligibleNodes = await db.pioneerNode
      .findMany({
        where: {
          isFrozen: false,
          status: "ACTIVE",
          NOT: {
            OR: [
              { tier: "BAZAAR_FOUNDER" },
              { assignedChamber: "FOUNDER" },
              { isUnderRemoteRescue: true },
              {
                quarantineStatus: {
                  in: ["QUARANTINED", "REVOKED", "FROZEN", "SUSPENDED"],
                },
              },
            ],
          },
          OR: [
            { isElderEligible: true },
            { tier: "GENESIS" },
            { assignedChamber: "GENESIS" },
          ],
        },
        select: {
          uid: true,
          tier: true,
          assignedChamber: true,
          isElderEligible: true,
          isFrozen: true,
          isUnderRemoteRescue: true,
          status: true,
          quarantineStatus: true,
        },
        take: 100,
      })
      .catch(() => []);

    candidateUids = eligibleNodes
      .filter((node: any) => {
        const tier = String(node?.tier || "").trim().toUpperCase();
        const chamber = String(node?.assignedChamber || "").trim().toUpperCase();
        const status = String(node?.status || "").trim().toUpperCase();
        const qStatus = String(node?.quarantineStatus || "NONE").trim().toUpperCase();
        if (tier === "BAZAAR_FOUNDER" || chamber === "FOUNDER") return false;
        if (node?.isFrozen === true || node?.isUnderRemoteRescue === true) return false;
        if (status !== "ACTIVE") return false;
        if (["QUARANTINED", "REVOKED", "FROZEN", "SUSPENDED"].includes(qStatus)) {
          return false;
        }
        return (
          node?.isElderEligible === true ||
          tier === "GENESIS" ||
          chamber === "GENESIS"
        );
      })
      .map((node: { uid?: unknown }) =>
        typeof node?.uid === "string" ? node.uid.trim() : ""
      )
      .filter((uid: string) => Boolean(uid) && !excludedUids.has(uid));
  }

  const uniqueCandidates = Array.from(new Set(candidateUids));

  // Deterministic VRF-seeded ranking using SHA-256(seed:uid)
  const ranked = uniqueCandidates
    .map((uid) => ({
      uid,
      score: crypto.createHash("sha256").update(`${seed}:${uid}`).digest("hex"),
    }))
    .sort((a, b) => a.score.localeCompare(b.score))
    .map((entry) => entry.uid);

  const selected: string[] = ranked.slice(0, ELDER_QUORUM_SIZE);

  for (const fallbackUid of FALLBACK_GENESIS_ELDERS) {
    if (selected.length >= ELDER_QUORUM_SIZE) break;
    if (!excludedUids.has(fallbackUid) && !selected.includes(fallbackUid)) {
      selected.push(fallbackUid);
    }
  }

  return selected;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const rawEscrowId =
      typeof body?.escrowId === "string" ? body.escrowId.trim() : "";
    const rawDisputeId =
      typeof body?.disputeId === "string" ? body.disputeId.trim() : "";
    const rawInitiatorUid =
      typeof body?.initiatorUid === "string"
        ? body.initiatorUid.trim()
        : typeof body?.consumerUid === "string"
        ? body.consumerUid.trim()
        : typeof body?.pioneerUid === "string"
        ? body.pioneerUid.trim()
        : "";
    const rawReason =
      typeof body?.reason === "string" ? body.reason.trim() : "";
    const rawEvidenceHash =
      typeof body?.evidenceHash === "string" ? body.evidenceHash.trim() : "";
    const rawBondAmount = body?.bondAmount;

    const targetKey = rawEscrowId || rawDisputeId;
    if (!targetKey) {
      return NextResponse.json(
        { success: false, error: "MISSING_ESCROW_ID" },
        { status: 400 }
      );
    }

    const db = prisma as any;
    if (!db?.escrowLock || !db?.disputeRecord) {
      return NextResponse.json(
        { success: false, error: "PRISMA_ESCROW_MODELS_UNAVAILABLE" },
        { status: 500 }
      );
    }

    // 1. Locate EscrowLock safely (24-hex ObjectId vs string escrowId)
    let escrow: any = null;
    if (isHexObjectId(targetKey)) {
      escrow = await db.escrowLock
        .findUnique({ where: { id: targetKey } })
        .catch(() => null);
    }
    if (!escrow) {
      escrow = await db.escrowLock
        .findUnique({ where: { escrowId: targetKey } })
        .catch(() => null);
    }
    if (!escrow && rawDisputeId && isHexObjectId(rawDisputeId)) {
      const existingDispute = await db.disputeRecord
        .findUnique({ where: { id: rawDisputeId } })
        .catch(() => null);
      if (existingDispute?.escrowLockId && isHexObjectId(existingDispute.escrowLockId)) {
        escrow = await db.escrowLock
          .findUnique({ where: { id: existingDispute.escrowLockId } })
          .catch(() => null);
      }
    }

    if (!escrow) {
      return NextResponse.json(
        {
          success: false,
          error: "ESCROW_NOT_FOUND",
          details: `No EscrowLock found matching '${targetKey}'.`,
        },
        { status: 404 }
      );
    }

    const currentStatus = String(escrow.status || "").toUpperCase();
    if (currentStatus === "RELEASED" || currentStatus === "REFUNDED") {
      return NextResponse.json(
        {
          success: false,
          error: `ESCROW_ALREADY_FINALIZED_${currentStatus}`,
          escrowId: escrow.escrowId,
          status: currentStatus,
        },
        { status: 409 }
      );
    }

    const initiatorUid =
      rawInitiatorUid || String(escrow.consumerUid || "").trim();
    if (!initiatorUid) {
      return NextResponse.json(
        { success: false, error: "MISSING_INITIATOR_UID" },
        { status: 400 }
      );
    }

    const numericEscrowPi = Number(escrow.amount ?? 0);
    const parsedBond = Number(rawBondAmount);
    const bondAmount =
      Number.isFinite(parsedBond) && parsedBond > 0
        ? Number(parsedBond.toFixed(2))
        : Math.max(
            Number((numericEscrowPi * PI_TO_MBZR * DEFAULT_BOND_RATE).toFixed(2)),
            MIN_BOND_MBZR
          );

    const baseReason = rawReason || "Escrow dispute initiated by Pioneer";
    const reason = rawEvidenceHash
      ? `${baseReason} [Evidence: ${rawEvidenceHash}]`
      : baseReason;

    // 2. Select 5 VRF Elders (excluding parties to the escrow)
    const excludedUids = new Set<string>(
      [initiatorUid, escrow.consumerUid, escrow.providerId]
        .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
        .map((v) => v.trim())
    );
    const vrfSeed = `${escrow.escrowId}:${escrow.id}:${initiatorUid}:${Date.now()}`;
    const selectedElders = await selectVrfElders(db, vrfSeed, excludedUids);

    // 3. Upsert DisputeRecord with schema-aligned fields only
    const dispute = await db.disputeRecord.upsert({
      where: { escrowId: escrow.escrowId },
      update: {
        initiatorUid,
        bondAmount,
        selectedElders,
        status: "VOTING",
        reason,
      },
      create: {
        escrowId: escrow.escrowId,
        escrowLockId: escrow.id,
        initiatorUid,
        bondAmount,
        selectedElders,
        votesForConsumer: 0,
        votesForMerchant: 0,
        status: "VOTING",
        reason,
      },
    });

    // 4. Mark EscrowLock as DISPUTED (schema-aligned fields only)
    await db.escrowLock.update({
      where: { id: escrow.id },
      data: {
        status: "DISPUTED",
      },
    });

    return NextResponse.json(
      {
        success: true,
        escrowId: escrow.escrowId,
        disputeId: dispute.id,
        status: "DISPUTED",
        disputeStatus: dispute.status,
        initiatorUid: dispute.initiatorUid,
        selectedElders: dispute.selectedElders,
        bondAmount: dispute.bondAmount,
        reason: dispute.reason,
      },
      { status: 200 }
    );
  } catch (err: any) {
    console.error("[API_ESCROW_DISPUTE_INIT_ERROR]:", err);
    return NextResponse.json(
      { success: false, error: err?.message || "Internal Server Error" },
      { status: 500 }
    );
  }
}
