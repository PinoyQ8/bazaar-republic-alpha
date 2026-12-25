import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { prisma } from "@/lib/prisma";
import {
  bazaarVaultService,
  hasConfiguredVaultContract,
} from "@/services/bazaarVaultService";
import {
  tryNormalizeEscrowSymbol,
  resolveServerSignerSecret,
  resolveVaultContractId,
} from "@/lib/soroban-config";
import { isValidSorobanAddress } from "@/lib/protocol30";
import {
  verifyEscrowCaller,
  isPartyOrSteward,
  recordEscrowAuditLog,
} from "@/lib/escrow/escrowAuth";
import { resolveMeshNetwork } from "@/lib/pi/paymentEnv";
import { notifyEscrowLifecycleEvent } from "@/lib/pi/notifications";
import {
  enforceRateLimitResponse,
  RATE_LIMIT_POLICIES,
} from "@/lib/security/rateLimit";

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
  excludedUids: Set<string>,
  allowSyntheticFallback: boolean
): Promise<{
  selected: string[];
  realElderCount: number;
  usedSyntheticFallback: boolean;
}> {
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
  const realElderCount = selected.length;
  let usedSyntheticFallback = false;

  if (allowSyntheticFallback) {
    for (const fallbackUid of FALLBACK_GENESIS_ELDERS) {
      if (selected.length >= ELDER_QUORUM_SIZE) break;
      if (!excludedUids.has(fallbackUid) && !selected.includes(fallbackUid)) {
        selected.push(fallbackUid);
        usedSyntheticFallback = true;
      }
    }
  }

  return { selected, realElderCount, usedSyntheticFallback };
}

export async function POST(req: NextRequest) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  try {
    const body = await req.json().catch(() => ({}));
    if (
      body?.secretKey !== undefined &&
      body?.secretKey !== null &&
      String(body.secretKey).trim() !== ""
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Supplying raw secretKey in the HTTP request body is forbidden. Configure server signer env variables instead.",
        },
        { status: 400 }
      );
    }

    const rawEscrowId =
      typeof body?.escrowId === "string" ? body.escrowId.trim() : "";
    const rawDisputeId =
      typeof body?.disputeId === "string" ? body.disputeId.trim() : "";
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

    // 0. Verify authenticated, non-frozen/non-quarantined caller
    const rateLimited = await enforceRateLimitResponse(
      req,
      RATE_LIMIT_POLICIES.escrowDispute
    );
    if (rateLimited) return rateLimited;

    const authRes = await verifyEscrowCaller(req, body);
    if (!authRes.ok) {
      return NextResponse.json(
        { success: false, error: authRes.error },
        { status: authRes.status }
      );
    }
    const { caller } = authRes;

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
    const normalizedTargetSymbol = tryNormalizeEscrowSymbol(targetKey);
    if (!escrow && normalizedTargetSymbol) {
      escrow = await db.escrowLock
        .findUnique({ where: { escrowId: normalizedTargetSymbol } })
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

    // Derive initiator strictly from verified caller identity
    const initiatorUid = caller.uid;

    // Synchronize on-chain Soroban dispute flag before flipping DB status (skip non-blockingly when Mainnet vaultContract is null)
    let chainDisputeHash: string | null = null;
    const activeVaultContractId = resolveVaultContractId();
    const normalizedEscrowId = tryNormalizeEscrowSymbol(escrow.escrowId);
    const liveVault =
      normalizedEscrowId && hasConfiguredVaultContract()
        ? await bazaarVaultService.getVault(normalizedEscrowId).catch(() => null)
        : null;

    // Enforce buyer/seller/steward authorization on this escrow
    const authorizedParty = await isPartyOrSteward(caller, {
      dbConsumerUid: escrow.consumerUid ?? null,
      dbProviderId: escrow.providerId ?? null,
      onChainConsumer: liveVault?.consumer ?? null,
      onChainProvider: liveVault?.provider ?? null,
    });
    if (!authorizedParty) {
      return NextResponse.json(
        {
          success: false,
          error:
            "UNAUTHORIZED_CALLER: Only the buyer, merchant, or a Founding Elder may open a dispute on this escrow.",
        },
        { status: 403 }
      );
    }

    if (liveVault) {
      const onChainStatus = String(liveVault.status || "").toUpperCase();
      if (onChainStatus === "RELEASED" || onChainStatus === "REFUNDED") {
        return NextResponse.json(
          {
            success: false,
            error: `ONCHAIN_ESCROW_ALREADY_FINALIZED_${onChainStatus}`,
            escrowId: escrow.escrowId,
            status: onChainStatus,
          },
          { status: 409 }
        );
      }

      if (onChainStatus === "LOCKED") {
        const rawSecret = resolveServerSignerSecret();
        if (!rawSecret || !StrKey.isValidEd25519SecretSeed(rawSecret)) {
          return NextResponse.json(
            {
              success: false,
              error:
                "SERVER_SIGNER_NOT_CONFIGURED: Cannot flag active on-chain escrow as DISPUTED.",
            },
            { status: 503 }
          );
        }
        try {
          const signer = Keypair.fromSecret(rawSecret);
          const claimantAddr = isValidSorobanAddress(liveVault.consumer)
            ? liveVault.consumer
            : isValidSorobanAddress(escrow.consumerUid)
            ? escrow.consumerUid
            : signer.publicKey();
          const chainRes: any = await bazaarVaultService.disputeEscrow(
            normalizedEscrowId!,
            claimantAddr,
            signer
          );
          chainDisputeHash = chainRes?.hash || chainRes?.txHash || null;
        } catch (chainErr: any) {
          console.error(
            "[API_ESCROW_DISPUTE_CHAIN_ERROR]:",
            chainErr?.message || chainErr
          );
          return NextResponse.json(
            {
              success: false,
              error: `ONCHAIN_DISPUTE_FAILED: ${
                chainErr?.message || "Failed to flag escrow DISPUTED on Soroban."
              }`,
            },
            { status: 502 }
          );
        }
      }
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
    // On Mainnet, synthetic fallback elders (genesis_elder_01..05) are disabled by default
    // unless explicitly opted in via ALLOW_SYNTHETIC_ELDER_FALLBACK=true.
    const resolvedNetwork = resolveMeshNetwork({ req });
    const allowSyntheticFallback =
      resolvedNetwork === "mainnet"
        ? String(process.env.ALLOW_SYNTHETIC_ELDER_FALLBACK || "")
            .trim()
            .toLowerCase() === "true"
        : String(process.env.ALLOW_SYNTHETIC_ELDER_FALLBACK || "true")
            .trim()
            .toLowerCase() !== "false";

    const excludedUids = new Set<string>(
      [initiatorUid, escrow.consumerUid, escrow.providerId]
        .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
        .map((v) => v.trim())
    );
    const vrfSeed = `${escrow.escrowId}:${escrow.id}:${initiatorUid}:${Date.now()}`;
    const elderSelection = await selectVrfElders(
      db,
      vrfSeed,
      excludedUids,
      allowSyntheticFallback
    );
    const selectedElders = elderSelection.selected;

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
        contractId: activeVaultContractId || escrow.contractId || null,
        ...(chainDisputeHash ? { sorobanTxHash: chainDisputeHash } : {}),
      },
    });

    await recordEscrowAuditLog({
      action: "ESCROW_DISPUTE_OPENED",
      nodeId: caller.uid,
      payload: {
        escrowId: escrow.escrowId,
        disputeId: dispute.id,
        initiatedByUid: caller.uid,
        txHash: chainDisputeHash,
        bondAmount: dispute.bondAmount,
        selectedElders: dispute.selectedElders,
        reason: dispute.reason,
        openedAt: new Date().toISOString(),
      },
    });

    void notifyEscrowLifecycleEvent({
      event: "DISPUTE_OPENED",
      escrowId: escrow.escrowId,
      amountPi: Number(escrow.amount || 0),
      recipientCandidates: [
        escrow.providerId,
        escrow.consumerUid,
        ...selectedElders,
      ],
      excludeUid: caller.uid,
      note: dispute.reason,
      subroute: "/mesh/escrow",
      reqHeaders: req.headers,
    });

    return NextResponse.json(
      {
        success: true,
        network: resolvedNetwork,
        escrowId: escrow.escrowId,
        disputeId: dispute.id,
        txHash: chainDisputeHash,
        status: "DISPUTED",
        disputeStatus: dispute.status,
        initiatorUid: dispute.initiatorUid,
        selectedElders: dispute.selectedElders,
        realElderCount: elderSelection.realElderCount,
        usedSyntheticFallback: elderSelection.usedSyntheticFallback,
        ...(elderSelection.realElderCount < ELDER_QUORUM_SIZE
          ? {
              elderPoolWarning:
                "FEWER_THAN_5_REAL_ELDERS: Onboard additional verified Genesis Elders to reach full 5-Elder VRF quorum.",
            }
          : {}),
        ...(resolvedNetwork === "mainnet" ? {} : { bondAmount: dispute.bondAmount }),
        reason: dispute.reason,
      },
      { status: 200 }
    );
  } catch (err: any) {
    console.error("[API_ESCROW_DISPUTE_INIT_ERROR]:", err);
    return NextResponse.json(
      { success: false, error: "ESCROW_DISPUTE_INIT_FAILED" },
      { status: 500 }
    );
  }
}