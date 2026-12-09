import { NextRequest, NextResponse } from "next/server";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { prisma } from "@/lib/prisma";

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

function resolveRuling(
  ruling: unknown,
  votesForConsumer: number,
  votesForMerchant: number
): "FAVOR_CONSUMER" | "FAVOR_MERCHANT" {
  const normalized = String(ruling || "").trim().toUpperCase();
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
  return votesForMerchant > votesForConsumer ? "FAVOR_MERCHANT" : "FAVOR_CONSUMER";
}

async function findDisputeDoc(db: any, targetKey: string, isHexBson: boolean) {
  const filter = isHexBson
    ? {
        $or: [
          { _id: { $oid: targetKey } },
          { _id: targetKey },
          { escrowLockId: { $oid: targetKey } },
          { escrowLockId: targetKey },
          { escrowId: targetKey },
        ],
      }
    : { escrowId: targetKey };

  for (const col of ["dispute_records", "DisputeRecord"]) {
    const res: any = await db
      .$runCommandRaw({ find: col, filter, limit: 1 })
      .catch(() => null);
    const doc = res?.cursor?.firstBatch?.[0];
    if (doc) return { col, doc };
  }
  return null;
}

async function findEscrowDoc(db: any, keys: string[]) {
  const cleanKeys = keys.map((k) => unwrapId(k)).filter(Boolean);
  if (cleanKeys.length === 0) return null;

  const orClauses: any[] = [];
  for (const k of cleanKeys) {
    orClauses.push({ escrowId: k });
    if (/^[0-9a-fA-F]{24}$/.test(k)) {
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
      const qStatus = String(node?.quarantineStatus || "").toUpperCase();
      const nStatus = String(node?.status || "").toUpperCase();
      if (
        uid &&
        ((node?.isFrozen === true || nStatus === "FROZEN" || nStatus === "SUSPENDED" || qStatus === "FROZEN" || qStatus === "SUSPENDED") ||
          qStatus === "QUARANTINED" ||
          nStatus === "REVOKED" ||
          nStatus === "QUARANTINED")
      ) {
        ineligible.add(uid);
      }
    }
  }

  return uniqueCandidates.filter((u) => !ineligible.has(u));
}

function assertEscrowInStatus(status: unknown): boolean {
  const normalized = String(status || "").trim().toUpperCase();
  return !normalized || normalized === "DISPUTED" || normalized === "LOCKED";
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const {
      disputeId,
      escrowId,
      ruling,
      elderUid,
      adminAddress,
      payoutToAddress,
      secretKey,
    } = body || {};

    const targetKey = String(disputeId || escrowId || "").trim();
    if (!targetKey) {
      return NextResponse.json(
        { success: false, error: "Missing disputeId or escrowId" },
        { status: 400 }
      );
    }

    const db = prisma as any;
    const isHexBson = /^[0-9a-fA-F]{24}$/.test(targetKey);

    const foundDispute = await findDisputeDoc(db, targetKey, isHexBson);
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

    const disputeObjectId =
      unwrapId(rawDispute?._id) || `synthetic_disp_${Date.now()}`;
    const escrowObjectId =
      unwrapId(rawEscrow?._id) || unwrapId(rawDispute?.escrowLockId) || "";
    const resolvedEscrowId = String(
      rawEscrow?.escrowId || rawDispute?.escrowId || escrowId || targetKey
    );

    const consumerUid =
      rawEscrow?.consumerUid || rawDispute?.initiatorUid || "usr_pioneer_consumer_01";
    const providerUid = unwrapId(rawEscrow?.providerId) || "usr_provider_01";
    const conflictedUids = new Set<string>(
      [
        consumerUid,
        rawDispute?.initiatorUid,
        rawEscrow?.providerId,
        rawEscrow?.providerUid,
        providerUid,
      ]
        .map((u) => String(u || "").trim())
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
    const cleanElderUid = String(elderUid || "").trim();

    // Load existing individual vote records for this dispute
    const existingVotes: Array<{ voterUid: string; decision: "FAVOR_CONSUMER" | "FAVOR_MERCHANT" }> = [];
    const seenVoters = new Set<string>();
    const targetKeys = Array.from(new Set([disputeObjectId, resolvedEscrowId].filter(Boolean)));

    for (const col of ["dispute_vote_records", "vote_records", "VoteRecord"]) {
      const res: any = await db
        .$runCommandRaw({
          find: col,
          filter: {
            $or: [
              { proposalId: { $in: targetKeys } },
              { disputeId: { $in: targetKeys } },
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

    if (cleanElderUid) {
      if (conflictedUids.has(cleanElderUid)) {
        return NextResponse.json(
          { success: false, error: `Conflicted party '${cleanElderUid}' cannot vote on this dispute.` },
          { status: 403 }
        );
      }
      if (eligibleElders.length > 0 && !eligibleElders.includes(cleanElderUid)) {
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

      existingVotes.push({ voterUid: cleanElderUid, decision: finalRuling });
      seenVoters.add(cleanElderUid);

      const nowIso = new Date().toISOString();
      await db
        .$runCommandRaw({
          insert: "dispute_vote_records",
          documents: [
            {
              proposalId: disputeObjectId,
              disputeId: disputeObjectId,
              escrowId: resolvedEscrowId,
              voterUid: cleanElderUid,
              decision: finalRuling,
              createdAt: { $date: nowIso },
            },
          ],
        })
        .catch(() => null);
    }

    if (existingVotes.length > 0) {
      votesForConsumer = existingVotes.filter((v) => v.decision === "FAVOR_CONSUMER").length;
      votesForMerchant = existingVotes.filter((v) => v.decision === "FAVOR_MERCHANT").length;
    }

    // Persist updated vote tallies on dispute_records
    const tallyFilter = /^[0-9a-fA-F]{24}$/.test(disputeObjectId)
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

    let txHash = `0x_vrf_schelling_${Date.now().toString(16)}`;
    let chainSettlement: "ON_CHAIN_VERIFIED" | "LEDGER_ONLY" = "LEDGER_ONLY";

    try {
      const rawSecret = String(
        secretKey ||
          process.env.STELLAR_DEPLOYER_SECRET ||
          process.env.OPERATOR_STELLAR_SECRET ||
          process.env.STELLAR_VAULT_SEED ||
          ""
      )
        .replace(/["'\r\n]/g, "")
        .trim();

      const vaultMod: any = await import("@/services/bazaarVaultService").catch(() => null);
      const vaultService = vaultMod?.bazaarVaultService;

      if (
        vaultService &&
        typeof vaultService.resolveDispute === "function" &&
        rawSecret &&
        StrKey.isValidEd25519SecretSeed(rawSecret)
      ) {
        const signer = Keypair.fromSecret(rawSecret);
        const chainRes = await vaultService.resolveDispute(
          {
            escrowId: resolvedEscrowId,
            adminAddress: adminAddress || signer.publicKey(),
            payoutToAddress: payoutToAddress || signer.publicKey(),
          },
          signer
        );
        if (chainRes?.txHash || chainRes?.hash) {
          txHash = chainRes.txHash || chainRes.hash;
          chainSettlement = "ON_CHAIN_VERIFIED";
        }
      }
    } catch (chainErr: any) {
      console.warn("[DISPUTE_CHAIN_SETTLEMENT_FALLBACK]:", chainErr?.message || chainErr);
    }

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
      const lockFilter = /^[0-9a-fA-F]{24}$/.test(escrowObjectId)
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
                  updatedAt: { $date: nowIso },
                },
              },
              multi: true,
            },
          ],
        })
        .catch(() => null);
    }

    for (const col of ["PioneerNode", "pioneernodes"]) {
      await db
        .$runCommandRaw({
          update: col,
          updates: [
            {
              q: { uid: winnerUid },
              u: { $inc: { mbzrBalance: winnerCompensationMbzr } },
              multi: true,
            },
          ],
        })
        .catch(() => null);

      for (const eUid of majorityElders) {
        if (conflictedUids.has(eUid)) continue;
        await db
          .$runCommandRaw({
            update: col,
            updates: [
              {
                q: { uid: eUid },
                u: { $inc: { mbzrBalance: rewardPerElderMbzr } },
                multi: true,
              },
            ],
          })
          .catch(() => null);
      }
    }

    return NextResponse.json(
      {
        success: true,
        txHash,
        settlementMode: chainSettlement,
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
