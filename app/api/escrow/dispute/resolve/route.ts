import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { NextRequest, NextResponse } from "next/server";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { prisma } from "@/lib/prisma";
import { normalizeMbzrBalanceFields } from "@/lib/economics/pioneerBalance";
import {
  tryNormalizeEscrowSymbol,
  resolveServerSignerSecret,
  resolveVaultContractId,
} from "@/lib/soroban-config";
import { isValidSorobanAddress } from "@/lib/protocol30";
import {
  verifyEscrowCallerOrWorker,
  recordEscrowAuditLog,
} from "@/lib/escrow/escrowAuth";
import { resolveMeshNetwork } from "@/lib/pi/paymentEnv";
import { executeEscrowA2USettlement } from "@/lib/pi/escrowA2u";
import {
  applyEscrowTrustScoreDelta,
  ESCROW_TRUST_DELTAS,
} from "@/lib/mesh/trustScoreUpdater";

export const dynamic = "force-dynamic";

const PI_TO_MBZR = 1000;
const DEFAULT_ELDERS = [
  "genesis_elder_01",
  "genesis_elder_02",
  "genesis_elder_03",
  "genesis_elder_04",
  "genesis_elder_05",
];

function unwrapId(val: any): string {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (typeof val === "object" && typeof val.$oid === "string") return val.$oid;
  return String(val);
}

const HEX_OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

function isHexObjectId(val: string): boolean {
  return HEX_OBJECT_ID_REGEX.test(val);
}

function parseExplicitRuling(
  ruling: unknown
): "FAVOR_CONSUMER" | "FAVOR_MERCHANT" | null | "INVALID" {
  const normalized = String(ruling ?? "").trim().toUpperCase();
  if (!normalized) return null;
  if (
    normalized === "FAVOR_CONSUMER" ||
    normalized === "REFUND_CONSUMER" ||
    normalized === "CONSUMER" ||
    normalized === "REFUND"
  ) {
    return "FAVOR_CONSUMER";
  }
  if (
    normalized === "FAVOR_MERCHANT" ||
    normalized === "RELEASE_MERCHANT" ||
    normalized === "MERCHANT" ||
    normalized === "RELEASE"
  ) {
    return "FAVOR_MERCHANT";
  }
  return "INVALID";
}

function resolveRuling(
  ruling: unknown,
  votesForConsumer: number,
  votesForMerchant: number
): "FAVOR_CONSUMER" | "FAVOR_MERCHANT" {
  const parsed = parseExplicitRuling(ruling);
  if (parsed === "FAVOR_CONSUMER" || parsed === "FAVOR_MERCHANT") {
    return parsed;
  }
  return votesForMerchant > votesForConsumer ? "FAVOR_MERCHANT" : "FAVOR_CONSUMER";
}

async function findDisputeDoc(db: any, keys: string[]) {
  const cleanKeys = Array.from(
    new Set(keys.map((k) => unwrapId(k).trim()).filter(Boolean))
  );
  if (cleanKeys.length === 0) return null;

  const orClauses: any[] = [];
  for (const k of cleanKeys) {
    orClauses.push({ escrowId: k });
    if (isHexObjectId(k)) {
      orClauses.push({ _id: { $oid: k } });
      orClauses.push({ _id: k });
      orClauses.push({ escrowLockId: { $oid: k } });
      orClauses.push({ escrowLockId: k });
    }
  }

  for (const col of ["dispute_records", "DisputeRecord"]) {
    const res: any = await db
      .$runCommandRaw({ find: col, filter: { $or: orClauses }, limit: 1 })
      .catch(() => null);
    const doc = res?.cursor?.firstBatch?.[0];
    if (doc) return { col, doc };
  }
  return null;
}

async function findEscrowDoc(db: any, keys: string[]) {
  const cleanKeys = Array.from(
    new Set(keys.map((k) => unwrapId(k).trim()).filter(Boolean))
  );
  if (cleanKeys.length === 0) return null;

  const orClauses: any[] = [];
  for (const k of cleanKeys) {
    orClauses.push({ escrowId: k });
    if (isHexObjectId(k)) {
      orClauses.push({ _id: { $oid: k } });
      orClauses.push({ _id: k });
    }
  }

  for (const col of ["EscrowLock", "escrowvaults"]) {
    const res: any = await db
      .$runCommandRaw({ find: col, filter: { $or: orClauses }, limit: 1 })
      .catch(() => null);
    const doc = res?.cursor?.firstBatch?.[0];
    if (doc) return { col, doc };
  }
  return null;
}

function isNodeSanctioned(node: any): boolean {
  if (!node) return false;
  const qStatus = String(node?.quarantineStatus || "").toUpperCase();
  const nStatus = String(node?.status || "").toUpperCase();
  return (
    node?.isFrozen === true ||
    node?.isUnderRemoteRescue === true ||
    nStatus === "FROZEN" ||
    nStatus === "SUSPENDED" ||
    nStatus === "REVOKED" ||
    nStatus === "QUARANTINED" ||
    qStatus === "QUARANTINED" ||
    qStatus === "REVOKED" ||
    qStatus === "FROZEN" ||
    qStatus === "SUSPENDED"
  );
}

function isFounderNode(node: any): boolean {
  if (!node) return false;
  const tier = String(node?.tier || "").trim().toUpperCase();
  const chamber = String(node?.assignedChamber || "").trim().toUpperCase();
  return tier === "BAZAAR_FOUNDER" || chamber === "FOUNDER";
}

function hasElderStanding(node: any): boolean {
  if (!node || isFounderNode(node) || isNodeSanctioned(node)) return false;
  const tier = String(node?.tier || "").trim().toUpperCase();
  const chamber = String(node?.assignedChamber || "").trim().toUpperCase();
  const status = String(node?.status || "").trim().toUpperCase();
  if (status && status !== "ACTIVE") return false;
  return (
    node?.isElderEligible === true ||
    tier === "GENESIS" ||
    chamber === "GENESIS"
  );
}

async function filterEligibleVrfElders(
  db: any,
  candidateUids: string[],
  conflictedUids: Set<string>
): Promise<string[]> {
  const uniqueCandidates = Array.from(
    new Set(
      (candidateUids || [])
        .map((u) => String(u || "").trim())
        .filter((u) => u.length > 0 && !conflictedUids.has(u))
    )
  );

  if (uniqueCandidates.length === 0) return [];

  const ineligible = new Set<string>();
  for (const col of ["PioneerNode", "pioneernodes"]) {
    const res: any = await db
      .$runCommandRaw({
        find: col,
        filter: { uid: { $in: uniqueCandidates } },
      })
      .catch(() => null);

    const docs: any[] = res?.cursor?.firstBatch || [];
    for (const node of docs) {
      const uid = String(node?.uid || "").trim();
      if (
        uid &&
        (isNodeSanctioned(node) || isFounderNode(node) || !hasElderStanding(node))
      ) {
        ineligible.add(uid);
      }
    }
  }

  return uniqueCandidates.filter((u) => !ineligible.has(u));
}

async function validateVoterNode(
  db: any,
  voterUid: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  for (const col of ["PioneerNode", "pioneernodes"]) {
    const res: any = await db
      .$runCommandRaw({
        find: col,
        filter: { uid: voterUid },
        limit: 1,
      })
      .catch(() => null);
    const node = res?.cursor?.firstBatch?.[0];
    if (!node) continue;

    if (isNodeSanctioned(node)) {
      return {
        ok: false,
        error: `Voter '${voterUid}' is frozen, suspended, or quarantined and cannot adjudicate.`,
      };
    }
    if (isFounderNode(node)) {
      return {
        ok: false,
        error: `Founder node '${voterUid}' is segregated from 5-Elder dispute adjudication.`,
      };
    }
    if (!hasElderStanding(node)) {
      return {
        ok: false,
        error: `Voter '${voterUid}' lacks active GENESIS / Elder eligibility standing.`,
      };
    }
    return { ok: true };
  }
  return {
    ok: false,
    error: `Voter node '${voterUid}' not found in bzr-db.`,
  };
}

async function resolvePioneerWalletAddress(
  db: any,
  uidOrAddress: string
): Promise<string | null> {
  const cleaned = String(uidOrAddress || "").trim();
  if (!cleaned) return null;
  if (isValidSorobanAddress(cleaned)) return cleaned;

  const node = await prisma.pioneerNode
    .findFirst({
      where: { OR: [{ uid: cleaned }, { username: cleaned }] },
      select: { walletAddress: true },
    })
    .catch(() => null);

  if (node?.walletAddress && isValidSorobanAddress(node.walletAddress)) {
    return node.walletAddress;
  }

  for (const col of ["PioneerNode", "pioneernodes"]) {
    const res: any = await db
      .$runCommandRaw({
        find: col,
        filter: { uid: cleaned },
        limit: 1,
      })
      .catch(() => null);
    const doc = res?.cursor?.firstBatch?.[0];
    const wallet = String(doc?.walletAddress || "").trim();
    if (wallet && isValidSorobanAddress(wallet)) {
      return wallet;
    }
  }
  return null;
}

async function creditPioneerMbzrWithLedger(
  db: any,
  uid: string,
  deltaMbzr: number,
  ledgerType: string,
  memo: string,
  txHash: string
): Promise<void> {
  if (!uid || !Number.isFinite(deltaMbzr) || deltaMbzr <= 0) return;

  const existing = await prisma.pioneerNode
    .findUnique({ where: { uid }, select: { id: true, mbzrBalance: true } })
    .catch(() => null);

  if (existing) {
    const nextFields = normalizeMbzrBalanceFields(
      Number(existing.mbzrBalance ?? 0) + deltaMbzr
    );
    await prisma.pioneerNode
      .update({
        where: { uid },
        data: {
          mbzrBalance: nextFields.mbzrBalance,
          mbzrBalanceSubunits: nextFields.mbzrBalanceSubunits,
          mbzrBalanceFormatted: nextFields.mbzrBalanceFormatted,
        },
      })
      .catch(() => null);
  } else {
    for (const col of ["PioneerNode", "pioneernodes"]) {
      const foundRes: any = await db
        .$runCommandRaw({ find: col, filter: { uid }, limit: 1 })
        .catch(() => null);
      const doc = foundRes?.cursor?.firstBatch?.[0];
      if (!doc) continue;
      const nextFields = normalizeMbzrBalanceFields(
        Number(doc?.mbzrBalance ?? 0) + deltaMbzr
      );
      await db
        .$runCommandRaw({
          update: col,
          updates: [
            {
              q: { uid },
              u: {
                $set: {
                  mbzrBalance: nextFields.mbzrBalance,
                  mbzrBalanceSubunits: nextFields.mbzrBalanceSubunits,
                  mbzrBalanceFormatted: nextFields.mbzrBalanceFormatted,
                },
              },
              multi: true,
            },
          ],
        })
        .catch(() => null);
    }
  }

  await prisma.meshLedger
    .create({
      data: {
        toUid: uid,
        txType: ledgerType as any,
        mbzrAmount: Number(deltaMbzr.toFixed(7)),
        amount: Number(deltaMbzr.toFixed(7)),
        status: "CONFIRMED",
        txHash,
        description: memo,
      },
    })
    .catch((err: any) => {
      console.warn("[DISPUTE_MESH_LEDGER_CREDIT_WARN]:", err?.message || err);
      return null;
    });
}

async function debitLoserBondWithLedger(
  db: any,
  loserUid: string,
  bondMbzr: number,
  memo: string,
  txHash: string
): Promise<void> {
  if (!loserUid || !Number.isFinite(bondMbzr) || bondMbzr <= 0) return;

  const existing = await prisma.pioneerNode
    .findUnique({ where: { uid: loserUid }, select: { id: true, mbzrBalance: true } })
    .catch(() => null);

  if (existing) {
    const nextBalance = Math.max(0, Number(existing.mbzrBalance ?? 0) - bondMbzr);
    const nextFields = normalizeMbzrBalanceFields(nextBalance);
    await prisma.pioneerNode
      .update({
        where: { uid: loserUid },
        data: {
          mbzrBalance: nextFields.mbzrBalance,
          mbzrBalanceSubunits: nextFields.mbzrBalanceSubunits,
          mbzrBalanceFormatted: nextFields.mbzrBalanceFormatted,
        },
      })
      .catch(() => null);
  }

  await prisma.meshLedger
    .create({
      data: {
        fromUid: loserUid,
        txType: "SLASH_PENALTY",
        mbzrAmount: Number(bondMbzr.toFixed(7)),
        amount: Number(bondMbzr.toFixed(7)),
        penaltyApplied: Number(bondMbzr.toFixed(7)),
        status: "CONFIRMED",
        txHash,
        description: memo,
      },
    })
    .catch((err: any) => {
      console.warn("[DISPUTE_MESH_LEDGER_SLASH_WARN]:", err?.message || err);
      return null;
    });
}

async function resolveProviderUidFromObjectId(
  db: any,
  providerObjectId: string
): Promise<string> {
  if (!isHexObjectId(providerObjectId)) return "";
  const res: any = await db
    .$runCommandRaw({
      find: "ServiceProvider",
      filter: { $or: [{ _id: { $oid: providerObjectId } }, { _id: providerObjectId }] },
      limit: 1,
    })
    .catch(() => null);
  const doc = res?.cursor?.firstBatch?.[0];
  return typeof doc?.providerUid === "string" ? doc.providerUid.trim() : "";
}

function assertEscrowInStatus(status: unknown): boolean {
  const normalized = String(status || "").trim().toUpperCase();
  return !normalized || normalized === "DISPUTED" || normalized === "LOCKED";
}

export async function POST(req: NextRequest) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  try {
    const body = await req.json().catch(() => ({}));
    if (body && typeof body.secretKey === "string" && body.secretKey.trim().length > 0) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Supplying raw secretKey in the HTTP request body is forbidden. Use server-managed vault signers.",
        },
        { status: 400 }
      );
    }

    // Enforce authenticated Elder/Steward caller (Pi Bearer/session) or verified server worker
    const authRes = await verifyEscrowCallerOrWorker(req, body);
    if (!authRes.ok) {
      return NextResponse.json(
        { success: false, error: authRes.error },
        { status: authRes.status }
      );
    }

    const {
      disputeId,
      escrowId,
      ruling,
      elderUid,
      adminAddress,
      payoutToAddress,
      nonce,
      contractId,
      amountStroops,
    } = body || {};

    const targetKey = String(disputeId || escrowId || "").trim();
    if (!targetKey) {
      return NextResponse.json(
        { success: false, error: "Missing disputeId or escrowId" },
        { status: 400 }
      );
    }

    const explicitRuling = parseExplicitRuling(ruling);
    if (explicitRuling === "INVALID") {
      return NextResponse.json(
        {
          success: false,
          error: `Invalid ruling '${String(ruling)}'. Expected FAVOR_CONSUMER, FAVOR_MERCHANT, REFUND_CONSUMER, or RELEASE_MERCHANT.`,
        },
        { status: 400 }
      );
    }

    const db = prisma as any;
    const disputeLookupKeys = [disputeId, escrowId].map((k) => String(k || "").trim()).filter(Boolean);
    const foundDispute = await findDisputeDoc(db, disputeLookupKeys);
    const rawDispute = foundDispute?.doc || null;

    const lookupKeys = [
      rawDispute?.escrowId,
      rawDispute?.escrowLockId,
      escrowId,
      targetKey,
    ].filter(Boolean);

    const foundEscrow = await findEscrowDoc(db, lookupKeys);
    const rawEscrow = foundEscrow?.doc || null;

    if (!rawDispute && !rawEscrow) {
      return NextResponse.json(
        {
          success: false,
          error: `Dispute or escrow record for '${targetKey}' not found.`,
        },
        { status: 404 }
      );
    }

    const currentDisputeStatus = String(rawDispute?.status || "").toUpperCase();
    if (
      currentDisputeStatus === "RESOLVED_CONSUMER" ||
      currentDisputeStatus === "RESOLVED_MERCHANT"
    ) {
      return NextResponse.json(
        {
          success: false,
          error: `Dispute is already finalized (${currentDisputeStatus}).`,
        },
        { status: 409 }
      );
    }

    if (rawEscrow && !assertEscrowInStatus(rawEscrow.status)) {
      return NextResponse.json(
        {
          success: false,
          error: `Escrow '${String(rawEscrow.escrowId || targetKey)}' is already finalized (${String(rawEscrow.status).toUpperCase()}).`,
        },
        { status: 409 }
      );
    }

    const disputeObjectId =
      unwrapId(rawDispute?._id) || `synthetic_disp_${Date.now()}`;
    const escrowObjectId =
      unwrapId(rawEscrow?._id) || unwrapId(rawDispute?.escrowLockId) || "";
    const resolvedEscrowId = String(
      rawEscrow?.escrowId || rawDispute?.escrowId || escrowId || targetKey
    );

    const consumerUid =
      rawEscrow?.consumerUid || rawDispute?.initiatorUid || "usr_pioneer_consumer_01";
    const providerObjectId = unwrapId(rawEscrow?.providerId);
    const resolvedProviderUid =
      (typeof rawEscrow?.providerUid === "string" && rawEscrow.providerUid.trim()) ||
      (await resolveProviderUidFromObjectId(db, providerObjectId)) ||
      providerObjectId ||
      "usr_provider_01";
    const providerUid = resolvedProviderUid;

    const conflictedUids = new Set<string>(
      [
        consumerUid,
        rawDispute?.initiatorUid,
        providerObjectId,
        rawEscrow?.providerUid,
        resolvedProviderUid,
      ]
        .map((u) => unwrapId(u).trim())
        .filter(Boolean)
    );

    const rawPanel: string[] =
      Array.isArray(rawDispute?.selectedElders) && rawDispute.selectedElders.length > 0
        ? rawDispute.selectedElders
        : DEFAULT_ELDERS;
    const eligibleElders = await filterEligibleVrfElders(db, rawPanel, conflictedUids);

    let votesForConsumer = Number(rawDispute?.votesForConsumer ?? 0);
    let votesForMerchant = Number(rawDispute?.votesForMerchant ?? 0);
    const finalRuling = resolveRuling(ruling, votesForConsumer, votesForMerchant);
    const isFavorConsumer = finalRuling === "FAVOR_CONSUMER";
    const requestedElderUid = String(elderUid || "").trim();

    let cleanElderUid = "";
    if (authRes.kind === "CALLER") {
      if (requestedElderUid && requestedElderUid !== authRes.caller.uid) {
        return NextResponse.json(
          {
            success: false,
            error:
              "FORBIDDEN_ELDER_IMPERSONATION: Authenticated caller UID does not match elderUid.",
          },
          { status: 403 }
        );
      }

      if (authRes.caller.isFounder) {
        if (requestedElderUid) {
          return NextResponse.json(
            {
              success: false,
              error: `Founder node '${authRes.caller.uid}' is segregated from 5-Elder dispute adjudication.`,
            },
            { status: 403 }
          );
        }
        // Founder may only trigger finalization if 3/5 quorum is already recorded (cannot vote)
        cleanElderUid = "";
      } else {
        // Bind vote strictly to the verified caller's UID (never trust spoofed body.elderUid)
        cleanElderUid = authRes.caller.uid;
      }
    } else {
      // Verified server-to-server worker (SYNC_WORKER_SECRET / explicit HMAC)
      cleanElderUid = requestedElderUid;
    }

    // Load existing individual vote records for this dispute (matching both ObjectId & legacy string disputeId)
    const existingVotes: Array<{ voterUid: string; decision: "FAVOR_CONSUMER" | "FAVOR_MERCHANT" }> = [];
    const seenVoters = new Set<string>();
    const targetKeys = Array.from(new Set([disputeObjectId, resolvedEscrowId].filter(Boolean)));
    const disputeIdFilterValues: any[] = [...targetKeys];
    if (isHexObjectId(disputeObjectId)) {
      disputeIdFilterValues.push({ $oid: disputeObjectId });
    }

    for (const col of ["dispute_vote_records", "vote_records", "VoteRecord"]) {
      const res: any = await db
        .$runCommandRaw({
          find: col,
          filter: {
            $or: [
              { proposalId: { $in: disputeIdFilterValues } },
              { disputeId: { $in: disputeIdFilterValues } },
              { escrowId: resolvedEscrowId },
            ],
          },
        })
        .catch(() => null);

      for (const row of res?.cursor?.firstBatch || []) {
        const vUid = String(row?.voterUid || row?.voterId || "").trim();
        const rawDec = String(row?.decision || row?.ruling || "").trim().toUpperCase();
        if (!vUid || seenVoters.has(vUid)) continue;
        seenVoters.add(vUid);
        const mapped: "FAVOR_CONSUMER" | "FAVOR_MERCHANT" =
          rawDec === "NO" || rawDec === "FAVOR_MERCHANT" || rawDec === "RELEASE_MERCHANT" || rawDec === "MERCHANT"
            ? "FAVOR_MERCHANT"
            : "FAVOR_CONSUMER";
        existingVotes.push({ voterUid: vUid, decision: mapped });
      }
    }

    const priorRecordedVotes = existingVotes.length;

    if (cleanElderUid) {
      if (conflictedUids.has(cleanElderUid)) {
        return NextResponse.json(
          { success: false, error: `Conflicted party '${cleanElderUid}' cannot vote on this dispute.` },
          { status: 403 }
        );
      }
      const voterCheck = await validateVoterNode(db, cleanElderUid);
      if (!voterCheck.ok) {
        return NextResponse.json(
          { success: false, error: voterCheck.error },
          { status: 403 }
        );
      }
      if (!eligibleElders.includes(cleanElderUid)) {
        return NextResponse.json(
          { success: false, error: `Voter '${cleanElderUid}' is not seated on the eligible 5-Elder panel.` },
          { status: 403 }
        );
      }
      if (seenVoters.has(cleanElderUid)) {
        return NextResponse.json(
          { success: false, error: `Elder '${cleanElderUid}' has already cast a vote on this dispute.` },
          { status: 409 }
        );
      }

      const nowIso = new Date().toISOString();
      const bsonDisputeId = isHexObjectId(disputeObjectId)
        ? { $oid: disputeObjectId }
        : disputeObjectId;

      const insertRes: any = await db
        .$runCommandRaw({
          insert: "dispute_vote_records",
          documents: [
            {
              disputeId: bsonDisputeId,
              escrowId: resolvedEscrowId,
              voterUid: cleanElderUid,
              decision: finalRuling,
              createdAt: { $date: nowIso },
            },
          ],
        })
        .catch((err: any) => ({ _error: err }));

      const writeErrCode = insertRes?.writeErrors?.[0]?.code;
      const errMsg = String(insertRes?._error?.message || "");
      if (writeErrCode === 11000 || /E11000|duplicate key/i.test(errMsg)) {
        return NextResponse.json(
          { success: false, error: `Elder '${cleanElderUid}' has already cast a vote on this dispute.` },
          { status: 409 }
        );
      }

      existingVotes.push({ voterUid: cleanElderUid, decision: finalRuling });
      seenVoters.add(cleanElderUid);
    }

    if (priorRecordedVotes > 0) {
      votesForConsumer = existingVotes.filter((v) => v.decision === "FAVOR_CONSUMER").length;
      votesForMerchant = existingVotes.filter((v) => v.decision === "FAVOR_MERCHANT").length;
    } else if (cleanElderUid) {
      if (isFavorConsumer) {
        votesForConsumer += 1;
      } else {
        votesForMerchant += 1;
      }
    }

    // Persist updated vote tallies on dispute_records
    const tallyFilter = isHexObjectId(disputeObjectId)
      ? { $or: [{ _id: { $oid: disputeObjectId } }, { escrowId: resolvedEscrowId }] }
      : { escrowId: resolvedEscrowId };

    await db
      .$runCommandRaw({
        update: foundDispute?.col || "dispute_records",
        updates: [
          {
            q: tallyFilter,
            u: {
              $set: {
                votesForConsumer,
                votesForMerchant,
                updatedAt: { $date: new Date().toISOString() },
              },
            },
            multi: true,
          },
        ],
      })
      .catch(() => null);

    const quorumCount = isFavorConsumer ? votesForConsumer : votesForMerchant;
    if (quorumCount < 3) {
      return NextResponse.json(
        {
          success: true,
          pendingQuorum: true,
          code: "VOTE_RECORDED_PENDING_QUORUM",
          escrowId: resolvedEscrowId,
          disputeId: disputeObjectId,
          ruling: finalRuling,
          votesForConsumer,
          votesForMerchant,
          quorumRequired: 3,
          message: `Vote recorded (${quorumCount}/3 majority votes for ${finalRuling}; ${3 - quorumCount} more needed).`,
        },
        { status: 202 }
      );
    }

    const recordedMajorityVoters = existingVotes
      .filter((v) => v.decision === finalRuling && eligibleElders.includes(v.voterUid))
      .map((v) => v.voterUid);

    const majorityElders =
      recordedMajorityVoters.length > 0
        ? recordedMajorityVoters
        : eligibleElders.slice(0, Math.min(quorumCount, Math.max(1, eligibleElders.length)));

    const finalEscrowStatus = isFavorConsumer ? "REFUNDED" : "RELEASED";
    const finalDisputeStatus = isFavorConsumer ? "RESOLVED_CONSUMER" : "RESOLVED_MERCHANT";

    const principalEscrowPi = Number(rawEscrow?.amount ?? 50);
    const principalMbzr = principalEscrowPi * PI_TO_MBZR;
    const totalLoserBondMbzr = Number(rawDispute?.bondAmount ?? 5000);
    const winnerCompensationMbzr = Number((totalLoserBondMbzr * 0.75).toFixed(4));
    const elderPoolTotalMbzr = Number((totalLoserBondMbzr * 0.25).toFixed(4));
    const participatingMajorityElders = Math.max(1, majorityElders.length);
    const rewardPerElderMbzr = Number(
      (elderPoolTotalMbzr / participatingMajorityElders).toFixed(4)
    );

    const winnerUid = isFavorConsumer ? consumerUid : providerUid;
    const loserUid = isFavorConsumer ? providerUid : consumerUid;

    const resolutionRef = `DISPUTE_RES_${resolvedEscrowId}_${Date.now().toString(36).toUpperCase()}`;
    let onChainTxHash: string | null = null;
    let chainSettlement: "ON_CHAIN_VERIFIED" | "LEDGER_ONLY" = "LEDGER_ONLY";

    const activeVaultContractId = resolveVaultContractId();
    const normalizedSymbolId = tryNormalizeEscrowSymbol(resolvedEscrowId);
    const vaultMod: any = activeVaultContractId
      ? await import("@/services/bazaarVaultService").catch(() => null)
      : null;
    const vaultService = vaultMod?.bazaarVaultService;
    const liveVault =
      activeVaultContractId && vaultService && normalizedSymbolId
        ? await vaultService.getVault(normalizedSymbolId).catch(() => null)
        : null;

    if (liveVault) {
      const onChainStatus = String(liveVault.status || "").toUpperCase();
      const expectedSettled = isFavorConsumer ? "REFUNDED" : "RELEASED";

      if (onChainStatus === expectedSettled) {
        chainSettlement = "ON_CHAIN_VERIFIED";
        const priorHash = String(rawEscrow?.sorobanTxHash || rawEscrow?.txid || "").trim();
        onChainTxHash = priorHash || null;
      } else if (onChainStatus === "REFUNDED" || onChainStatus === "RELEASED") {
        return NextResponse.json(
          {
            success: false,
            error: `ONCHAIN_STATE_CONFLICT: Escrow '${normalizedSymbolId}' is already finalized on-chain as '${liveVault.status}' (conflicts with ruling '${finalRuling}').`,
          },
          { status: 409 }
        );
      } else {
        const rawSecret = resolveServerSignerSecret();
        if (!rawSecret || !StrKey.isValidEd25519SecretSeed(rawSecret)) {
          return NextResponse.json(
            {
              success: false,
              error:
                "SERVER_SIGNER_NOT_CONFIGURED: Cannot settle active on-chain escrow dispute.",
            },
            { status: 503 }
          );
        }

        const signer = Keypair.fromSecret(rawSecret);
        const onChainWinnerWallet = isFavorConsumer
          ? String(liveVault.consumer || "").trim()
          : String(liveVault.provider || "").trim();

        const resolvedWinnerWallet =
          (typeof payoutToAddress === "string" &&
          isValidSorobanAddress(payoutToAddress.trim())
            ? payoutToAddress.trim()
            : null) ||
          (isValidSorobanAddress(onChainWinnerWallet)
            ? onChainWinnerWallet
            : null) ||
          (await resolvePioneerWalletAddress(db, winnerUid));

        if (!resolvedWinnerWallet) {
          return NextResponse.json(
            {
              success: false,
              error:
                "UNRESOLVED_PAYOUT_WALLET: Cannot determine winner Stellar/Soroban address (G..., M..., C..., or W...) for on-chain dispute payout.",
            },
            { status: 400 }
          );
        }

        try {
          const chainRes = await vaultService.resolveDispute(
            {
              escrowId: normalizedSymbolId!,
              adminAddress:
                typeof adminAddress === "string" &&
                isValidSorobanAddress(adminAddress.trim())
                  ? adminAddress.trim()
                  : signer.publicKey(),
              payoutToAddress: resolvedWinnerWallet,
              ...(nonce !== undefined && nonce !== null && String(nonce).trim() !== ""
                ? { nonce }
                : {}),
              ...(typeof contractId === "string" && contractId.trim()
                ? { contractId: contractId.trim() }
                : {}),
              ...(amountStroops !== undefined && amountStroops !== null
                ? { amountStroops }
                : {}),
            },
            signer
          );
          const resolvedHash = chainRes?.txHash || chainRes?.hash;
          if (!resolvedHash) {
            throw new Error("On-chain resolveDispute returned no transaction hash.");
          }
          onChainTxHash = resolvedHash;
          chainSettlement = "ON_CHAIN_VERIFIED";
        } catch (chainErr: any) {
          console.error("[DISPUTE_CHAIN_SETTLEMENT_ERROR]:", chainErr?.message || chainErr);
          return NextResponse.json(
            {
              success: false,
              error: `ONCHAIN_RESOLVE_FAILED: ${chainErr?.message || "Failed to settle dispute on Soroban."}`,
            },
            { status: 502 }
          );
        }
      }
    }

    const existingPiTxid =
      typeof rawEscrow?.txid === "string" && rawEscrow.txid.trim()
        ? rawEscrow.txid.trim()
        : null;
    const ledgerAuditRef = onChainTxHash || existingPiTxid || resolutionRef;

    const nowIso = new Date().toISOString();

    for (const col of ["dispute_records", "DisputeRecord"]) {
      await db
        .$runCommandRaw({
          update: col,
          updates: [
            {
              q: tallyFilter,
              u: {
                $set: {
                  status: finalDisputeStatus,
                  votesForConsumer,
                  votesForMerchant,
                  selectedElders: eligibleElders,
                  reason: `Adjudicated by 5-Elder VRF Panel (${participatingMajorityElders} majority): ${finalRuling}`,
                  updatedAt: { $date: nowIso },
                },
              },
              multi: true,
            },
          ],
        })
        .catch(() => null);
    }

    if (foundEscrow?.col) {
      const lockFilter = isHexObjectId(escrowObjectId)
        ? { $or: [{ _id: { $oid: escrowObjectId } }, { escrowId: resolvedEscrowId }] }
        : { escrowId: resolvedEscrowId };

      await db
        .$runCommandRaw({
          update: foundEscrow.col,
          updates: [
            {
              q: lockFilter,
              u: {
                $set: {
                  status: finalEscrowStatus,
                  contractId: activeVaultContractId || rawEscrow?.contractId || null,
                  ...(chainSettlement === "ON_CHAIN_VERIFIED" && onChainTxHash
                    ? {
                        sorobanTxHash: onChainTxHash,
                        ...(!existingPiTxid ? { txid: onChainTxHash } : {}),
                      }
                    : {}),
                  updatedAt: { $date: nowIso },
                },
              },
              multi: true,
            },
          ],
        })
        .catch(() => null);
    }

    const resolvedNetwork = resolveMeshNetwork({ req });
    const isMainnet = resolvedNetwork === "mainnet";

    const a2uPayout =
      principalEscrowPi > 0 && winnerUid
        ? await executeEscrowA2USettlement({
            escrowId: resolvedEscrowId,
            recipientCandidate: winnerUid,
            amountPi: principalEscrowPi,
            direction: "DISPUTE_PAYOUT",
            memo: `Bazaar Dispute ${resolvedEscrowId} (${finalRuling})`,
            reqHeaders: req.headers,
            explicitNetwork: resolvedNetwork,
          })
        : {
            attempted: false,
            ok: false,
            skippedReason: "MISSING_WINNER_OR_AMOUNT",
          };

    const effectiveSettlementMode:
      | "ON_CHAIN_VERIFIED"
      | "A2U"
      | "LEDGER_ONLY" =
      a2uPayout.attempted && a2uPayout.ok && a2uPayout.txid
        ? "A2U"
        : chainSettlement;

    await recordEscrowAuditLog({
      action: "ESCROW_DISPUTE_RESOLVED",
      nodeId: cleanElderUid || winnerUid || "5_elder_panel",
      payload: {
        escrowId: resolvedEscrowId,
        disputeId: disputeObjectId,
        ruling: finalRuling,
        winningOutcome: finalDisputeStatus,
        escrowStatus: finalEscrowStatus,
        asset: "PI",
        principalEscrowPi,
        settlementMode: effectiveSettlementMode,
        resolutionRef,
        txHash: onChainTxHash,
        piTxid: existingPiTxid,
        a2uPaymentId: a2uPayout.paymentId || null,
        a2uTxid: a2uPayout.txid || null,
        network: resolvedNetwork,
        resolvedAt: nowIso,
      },
    });

    // Mainnet uses native Pi (PI) accounting only; legacy mBZR bond slashing/crediting
    // and live TrustScore dispute adjustments remain active exclusively in Testnet/Academy Sandbox mode.
    if (!isMainnet) {
      await Promise.all([
        loserUid
          ? applyEscrowTrustScoreDelta({
              identifier: loserUid,
              baseDelta: ESCROW_TRUST_DELTAS.DISPUTE_LOSER_PENALTY,
              event: "DISPUTE_LOST",
              refId: resolvedEscrowId,
              network: "testnet",
            })
          : Promise.resolve(),
        winnerUid && winnerUid !== loserUid
          ? applyEscrowTrustScoreDelta({
              identifier: winnerUid,
              baseDelta: ESCROW_TRUST_DELTAS.DISPUTE_WINNER_RECOVERY,
              event: "DISPUTE_WON",
              refId: resolvedEscrowId,
              network: "testnet",
            })
          : Promise.resolve(),
      ]);

      await debitLoserBondWithLedger(
        db,
        loserUid,
        totalLoserBondMbzr,
        `Dispute ${resolvedEscrowId} ruling (${finalRuling}): 100% bond slashed`,
        ledgerAuditRef
      );

      await creditPioneerMbzrWithLedger(
        db,
        winnerUid,
        winnerCompensationMbzr,
        "SLASH_SETTLEMENT",
        `Dispute ${resolvedEscrowId} ruling (${finalRuling}): 75% bond compensation`,
        ledgerAuditRef
      );

      for (const eUid of majorityElders) {
        if (conflictedUids.has(eUid)) continue;
        await creditPioneerMbzrWithLedger(
          db,
          eUid,
          rewardPerElderMbzr,
          "SLASH_REWARD",
          `Dispute ${resolvedEscrowId} 5-Elder adjudication reward (25% pool split)`,
          ledgerAuditRef
        );
      }
    }

    return NextResponse.json(
      {
        success: true,
        asset: "PI",
        network: resolvedNetwork,
        txHash: a2uPayout.txid || onChainTxHash || existingPiTxid,
        piTxid: existingPiTxid,
        sorobanTxHash: onChainTxHash || rawEscrow?.sorobanTxHash || null,
        a2uPaymentId: a2uPayout.paymentId || null,
        a2uTxid: a2uPayout.txid || null,
        a2uPayout: a2uPayout.attempted
          ? {
              ok: a2uPayout.ok,
              alreadyCompleted: Boolean(a2uPayout.alreadyCompleted),
              paymentId: a2uPayout.paymentId || null,
              txid: a2uPayout.txid || null,
              error: a2uPayout.error || null,
            }
          : undefined,
        resolutionRef,
        settlementMode: effectiveSettlementMode,
        escrowId: resolvedEscrowId,
        disputeId: disputeObjectId,
        ruling: finalRuling,
        winningOutcome: finalDisputeStatus,
        escrowStatus: finalEscrowStatus,
        votesForConsumer,
        votesForMerchant,
        winnerUid,
        eligibleVrfElders: eligibleElders,
        majorityElderUids: majorityElders,
        ...(isMainnet
          ? {
              settlement: {
                asset: "PI",
                principalEscrowPi,
                settlementMode: effectiveSettlementMode,
                a2uPaymentId: a2uPayout.paymentId || null,
                a2uTxid: a2uPayout.txid || null,
                participatingMajorityElders,
              },
            }
          : {
              settlementLedger: {
                principalEscrowPi,
                principalMbzr,
                totalLoserBondMbzr,
                winnerCompensationMbzr,
                totalWinnerCreditMbzr: principalMbzr + winnerCompensationMbzr,
                elderPoolTotalMbzr,
                participatingMajorityElders,
                rewardPerElderMbzr,
              },
            }),
      },
      { status: 200 }
    );
  } catch (err: any) {
    console.error("[API_DISPUTE_RESOLVE_CRASH]:", err);
    return NextResponse.json(
      { success: false, error: err?.message || "Internal error" },
      { status: 500 }
    );
  }
}
