// Location: lib/pos/reconnect-sync.ts
import crypto from "crypto";
import {
  Horizon,
  Keypair,
  Memo,
  Operation,
  StrKey,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import prisma from "@/lib/prisma";
import {
  bazaarVaultService,
  BAZAAR_VAULT_CONTRACT_ID,
  PI_BASE_FEE,
  SAC_TOKEN_CONTRACT,
} from "@/services/bazaarVaultService";
import {
  resolveNetworkPassphrase,
  resolvePiHorizonUrl,
  resolveServerSignerSecret,
  tryNormalizeEscrowSymbol,
} from "@/lib/soroban-config";
import {
  checkWanReachableCached,
  parseSoloHostMode,
} from "@/lib/solohost-origin";
import { addStroops } from "@/lib/pos/order-helpers";

export const SWEEP_LEASE_MS = 90_000; // 90s atomic claim lease
export const MAX_SWEEP_ATTEMPTS = 5;
export const BACKOFF_SECONDS = [30, 120, 600, 1800] as const; // 30s -> 2m -> 10m -> 30m

export function computeBackoffSeconds(attemptCount: number): number {
  const idx = Math.max(0, Math.min(attemptCount - 1, BACKOFF_SECONDS.length - 1));
  return BACKOFF_SECONDS[idx];
}

export function computeNextRetryAt(attemptCount: number, nowMs = Date.now()): Date {
  return new Date(nowMs + computeBackoffSeconds(attemptCount) * 1000);
}

/**
 * Deterministic SHA-256 binary Merkle root over leaf hashes (sorted for order independence).
 */
export function computeMerkleRoot(rawHashes: string[]): string {
  const leaves = rawHashes
    .map((h) => String(h || "").trim().toLowerCase())
    .filter(Boolean)
    .sort();

  if (leaves.length === 0) {
    return crypto.createHash("sha256").update("EMPTY_POS_BATCH").digest("hex");
  }

  let level = leaves.map((leaf) =>
    /^[0-9a-f]{64}$/.test(leaf)
      ? leaf
      : crypto.createHash("sha256").update(leaf).digest("hex")
  );

  while (level.length > 1) {
    const nextLevel: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i];
      const right = level[i + 1] ?? left;
      nextLevel.push(
        crypto.createHash("sha256").update(`${left}:${right}`).digest("hex")
      );
    }
    level = nextLevel;
  }

  return level[0];
}

async function resolvePartyWallet(
  db: any,
  candidate: unknown
): Promise<string | null> {
  const val = typeof candidate === "string" ? candidate.trim() : "";
  if (!val) return null;
  if (val.startsWith("G") && val.length === 56 && StrKey.isValidEd25519PublicKey(val)) {
    return val;
  }
  if (db?.pioneerNode) {
    const node = await db.pioneerNode
      .findFirst({
        where: { OR: [{ uid: val }, { username: val }] },
        select: { walletAddress: true },
      })
      .catch(() => null);
    const wallet = String(node?.walletAddress || "").trim();
    if (wallet && StrKey.isValidEd25519PublicKey(wallet)) return wallet;
  }
  if (db?.serviceProvider && /^[0-9a-fA-F]{24}$/.test(val)) {
    const prov = await db.serviceProvider
      .findUnique({ where: { id: val }, select: { providerUid: true } })
      .catch(() => null);
    const pUid = String(prov?.providerUid || "").trim();
    if (pUid) {
      if (StrKey.isValidEd25519PublicKey(pUid)) return pUid;
      if (db?.pioneerNode) {
        const pNode = await db.pioneerNode
          .findFirst({
            where: { OR: [{ uid: pUid }, { username: pUid }] },
            select: { walletAddress: true },
          })
          .catch(() => null);
        const wallet = String(pNode?.walletAddress || "").trim();
        if (wallet && StrKey.isValidEd25519PublicKey(wallet)) return wallet;
      }
    }
  }
  return null;
}

export interface EscrowSweepResultItem {
  escrowId: string;
  status: string;
  attemptCount?: number;
  amountPi?: number;
  txHash?: string;
  source?: string;
  nextRetryAt?: string;
  reason?: string;
  error?: string;
}

/**
 * Atomically claims and sweeps eligible 2-party PENDING_ONCHAIN EscrowLock records
 * onto Soroban using SWEEPING lease locks, exponential backoff, and NEEDS_REVIEW dead-lettering.
 */
export async function sweepPendingEscrows(opts?: {
  escrowId?: string | null;
  limit?: number;
}): Promise<{
  sweptCount: number;
  needsReviewCount: number;
  totalInspected: number;
  results: EscrowSweepResultItem[];
  skippedReason?: string;
}> {
  const targetEscrowId = opts?.escrowId
    ? opts.escrowId.trim().replace(/-/g, "_")
    : null;
  const limit = Math.min(Math.max(Number(opts?.limit) || 10, 1), 25);
  const db = prisma as any;

  const secretKey = resolveServerSignerSecret();
  if (!secretKey || !StrKey.isValidEd25519SecretSeed(secretKey)) {
    return {
      sweptCount: 0,
      needsReviewCount: 0,
      totalInspected: 0,
      results: [],
      skippedReason: "MISSING_RELAYER_SECRET",
    };
  }

  const relayerKeypair = Keypair.fromSecret(secretKey.trim());
  const relayerPublicKey = relayerKeypair.publicKey();
  const now = new Date();

  const eligibilityClause = {
    $or: [
      {
        status: "PENDING_ONCHAIN",
        $or: [
          { nextRetryAt: { $exists: false } },
          { nextRetryAt: null },
          { nextRetryAt: { $lte: now } },
        ],
      },
      {
        status: "SWEEPING",
        sweepLeaseUntil: { $lte: now },
      },
    ],
  };

  const matchFilter: Record<string, unknown> = targetEscrowId
    ? { $and: [{ escrowId: targetEscrowId }, eligibilityClause] }
    : eligibilityClause;

  const rawRes: any = await db.$runCommandRaw({
    aggregate: "EscrowLock",
    pipeline: [
      { $match: matchFilter },
      { $sort: { createdAt: 1 } },
      { $limit: limit },
    ],
    cursor: {},
  });

  const candidates: any[] = rawRes?.cursor?.firstBatch || [];
  if (candidates.length === 0) {
    return {
      sweptCount: 0,
      needsReviewCount: 0,
      totalInspected: 0,
      results: [],
    };
  }

  const results: EscrowSweepResultItem[] = [];

  for (const doc of candidates) {
    const rawEscrowId = String(doc.escrowId || "");
    const leaseUntil = new Date(Date.now() + SWEEP_LEASE_MS);

    // Atomic lease claim: prevents concurrent tabs or worker ticks from double-submitting
    const claimRes: any = await db.$runCommandRaw({
      update: "EscrowLock",
      updates: [
        {
          q: {
            escrowId: rawEscrowId,
            $or: [
              { status: "PENDING_ONCHAIN" },
              { status: "SWEEPING", sweepLeaseUntil: { $lte: now } },
            ],
          },
          u: {
            $set: {
              status: "SWEEPING",
              sweepLeaseUntil: leaseUntil,
              updatedAt: new Date(),
            },
            $inc: { sweepAttemptCount: 1 },
          },
        },
      ],
    });

    const modified = Number(claimRes?.nModified ?? claimRes?.n ?? 0);
    if (modified === 0) {
      continue;
    }

    const attemptCount = Number(doc.sweepAttemptCount || 0) + 1;
    const escrowId = tryNormalizeEscrowSymbol(rawEscrowId);

    const markEscrowState = async (
      nextStatus: string,
      fields: Record<string, unknown> = {}
    ) => {
      await db.$runCommandRaw({
        update: "EscrowLock",
        updates: [
          {
            q: { escrowId: rawEscrowId },
            u: {
              $set: {
                status: nextStatus,
                sweepLeaseUntil: null,
                updatedAt: new Date(),
                ...fields,
              },
            },
          },
        ],
      });
    };

    if (!escrowId) {
      await markEscrowState("NEEDS_REVIEW", {
        lastSyncError: "INVALID_SOROBAN_SYMBOL_ESCROW_ID",
        nextRetryAt: null,
      });
      results.push({
        escrowId: rawEscrowId,
        status: "NEEDS_REVIEW",
        attemptCount,
        reason: "Invalid Soroban Symbol escrowId",
      });
      continue;
    }

    try {
      // 1. Check if already confirmed on-chain
      const existingOnChain = await bazaarVaultService
        .getVault(escrowId)
        .catch(() => null);

      if (existingOnChain) {
        const onChainStatus = String(
          existingOnChain.status || "LOCKED"
        ).toUpperCase();
        await markEscrowState(onChainStatus, {
          contractId: BAZAAR_VAULT_CONTRACT_ID,
          nextRetryAt: null,
          lastSyncError: null,
        });
        results.push({
          escrowId,
          status: onChainStatus,
          attemptCount,
          source: "ALREADY_ON_CHAIN",
        });
        continue;
      }

      // 2. Validate collateral amount & timelock
      const amountPi = Number(doc.amountPi ?? doc.amount ?? 0);
      const amountStroops = BigInt(Math.round(amountPi * 10_000_000));
      if (amountStroops <= 0n) {
        await markEscrowState("NEEDS_REVIEW", {
          lastSyncError: "ZERO_OR_NEGATIVE_COLLATERAL",
          nextRetryAt: null,
        });
        results.push({
          escrowId,
          status: "NEEDS_REVIEW",
          attemptCount,
          reason: "Zero or negative collateral amount",
        });
        continue;
      }

      const expRaw = doc.timelockExpiresAt?.$date || doc.timelockExpiresAt;
      const remainingSecs = expRaw
        ? Math.floor((new Date(expRaw).getTime() - Date.now()) / 1000)
        : 172800;

      if (remainingSecs <= 60) {
        await markEscrowState("EXPIRED", {
          lastSyncError: "TIMELOCK_EXPIRED_OFFLINE",
          nextRetryAt: null,
        });
        results.push({
          escrowId,
          status: "EXPIRED",
          attemptCount,
          reason: "Timelock window elapsed while offline; marked EXPIRED",
        });
        continue;
      }

      // 3. Enforce distinct 2-party Stellar G-addresses (store POS batches use PosSettlementBatch instead)
      const consumerAddress = await resolvePartyWallet(db, doc.consumerUid);
      const providerAddress = await resolvePartyWallet(
        db,
        doc.providerId?.$oid || doc.providerId
      );

      if (
        !consumerAddress ||
        !providerAddress ||
        consumerAddress === providerAddress
      ) {
        const msg =
          "UNRESOLVED_OR_NON_DISTINCT_PARTIES: 2-party EscrowLock requires distinct buyer & provider Stellar G-addresses. Store receipt anchoring uses PosSettlementBatch.";
        await markEscrowState("NEEDS_REVIEW", {
          lastSyncError: msg,
          nextRetryAt: null,
        });
        results.push({
          escrowId,
          status: "NEEDS_REVIEW",
          attemptCount,
          reason: msg,
        });
        continue;
      }

      // 4. Submit Soroban lockFunds
      const txResponse = await bazaarVaultService.lockFunds(
        {
          escrowId,
          tokenContract: SAC_TOKEN_CONTRACT,
          consumerAddress,
          providerAddress,
          amount: amountStroops,
          durationSecs: BigInt(remainingSecs),
        },
        relayerKeypair,
        relayerPublicKey
      );

      const txHash =
        (txResponse as any)?.hash ||
        (txResponse as any)?.txHash ||
        "CONFIRMED_ON_CHAIN";

      await markEscrowState("LOCKED", {
        sorobanTxHash: txHash,
        contractId: BAZAAR_VAULT_CONTRACT_ID,
        nextRetryAt: null,
        lastSyncError: null,
      });

      results.push({
        escrowId,
        status: "LOCKED",
        attemptCount,
        amountPi,
        txHash,
      });
    } catch (itemErr: any) {
      const errMsg = String(itemErr?.message || "Transient RPC failure").slice(
        0,
        300
      );
      if (attemptCount >= MAX_SWEEP_ATTEMPTS) {
        await markEscrowState("NEEDS_REVIEW", {
          lastSyncError: errMsg,
          nextRetryAt: null,
        });
        results.push({
          escrowId,
          status: "NEEDS_REVIEW",
          attemptCount,
          error: errMsg,
        });
      } else {
        const nextRetryAt = computeNextRetryAt(attemptCount);
        await markEscrowState("PENDING_ONCHAIN", {
          lastSyncError: errMsg,
          nextRetryAt,
        });
        results.push({
          escrowId,
          status: "RETRY_QUEUED",
          attemptCount,
          nextRetryAt: nextRetryAt.toISOString(),
          error: errMsg,
        });
      }
    }
  }

  return {
    sweptCount: results.filter(
      (r) => r.status === "LOCKED" || r.source === "ALREADY_ON_CHAIN"
    ).length,
    needsReviewCount: results.filter((r) => r.status === "NEEDS_REVIEW").length,
    totalInspected: candidates.length,
    results,
  };
}

export interface PosBatchAnchorResultItem {
  batchKey: string;
  orderCount: number;
  merkleRoot: string;
  status: string;
  attemptCount?: number;
  anchorTxHash?: string;
  nextRetryAt?: string;
  error?: string;
}

/**
 * Anchors a PosSettlementBatch SHA-256 Merkle root onto the Pi/Stellar ledger via
 * Horizon `manageData` + `Memo.hash(merkleRoot)` using the store's configured signer key.
 */
async function submitMerkleRootAnchor(
  batchKey: string,
  merkleRoot: string,
  signer: Keypair
): Promise<string> {
  const horizonUrl = resolvePiHorizonUrl();
  const networkPassphrase = resolveNetworkPassphrase();
  const server = new Horizon.Server(horizonUrl, {
    allowHttp: horizonUrl.startsWith("http://"),
  });

  const account = await server.loadAccount(signer.publicKey());
  const dataName = batchKey.slice(0, 64);
  const merkleBytes = Buffer.from(merkleRoot, "hex");

  const tx = new TransactionBuilder(account, {
    fee: PI_BASE_FEE,
    networkPassphrase,
  })
    .addOperation(
      Operation.manageData({
        name: dataName,
        value: merkleBytes,
      })
    )
    .addMemo(Memo.hash(merkleRoot))
    .setTimeout(30)
    .build();

  tx.sign(signer);
  const response: any = await server.submitTransaction(tx);
  const hash = String(response?.hash || "").trim();
  if (!hash) {
    throw new Error("HORIZON_ANCHOR_NO_TX_HASH");
  }
  return hash;
}

/**
 * Packages unbatched PAID `PENDING_ONCHAIN` PosOrder records by shift into `PosSettlementBatch`
 * records (Merkle root of receipt hashes), then atomically leases and anchors eligible batches
 * with exponential backoff and NEEDS_REVIEW dead-letter handling.
 */
export async function sweepPendingPosReceiptBatches(opts?: {
  limit?: number;
}): Promise<{
  batchedOrderCount: number;
  anchoredCount: number;
  needsReviewCount: number;
  results: PosBatchAnchorResultItem[];
}> {
  const limit = Math.min(Math.max(Number(opts?.limit) || 10, 1), 25);
  const db = prisma as any;
  let batchedOrderCount = 0;

  // 1. Package unbatched PAID PENDING_ONCHAIN PosOrders into shift-scoped PosSettlementBatches
  const unbatchedOrders = await db.posOrder
    .findMany({
      where: {
        paymentStatus: "PAID",
        onChainStatus: "PENDING_ONCHAIN",
        settlementBatchId: null,
      },
      orderBy: { createdAt: "asc" },
      take: 200,
    })
    .catch(() => []);

  if (unbatchedOrders.length > 0) {
    const byShift = new Map<string, any[]>();
    for (const order of unbatchedOrders) {
      const key = String(order.shiftId || "UNASSIGNED");
      const list = byShift.get(key) || [];
      list.push(order);
      byShift.set(key, list);
    }

    for (const [shiftKey, orders] of byShift.entries()) {
      const orderIds = orders.map((o: any) => o.id);
      const merkleRoot = computeMerkleRoot(
        orders.map((o: any) => String(o.receiptHash || o.id))
      );
      let totalPi = "0";
      let totalCash = 0;
      for (const o of orders) {
        totalPi = addStroops(totalPi, o.totalPiStroops || "0");
        if (o.tenderType === "CASH") {
          totalCash += Number(o.totalFiatMinor || 0);
        }
      }

      const dayStamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
      const batchKey = `POSB_${dayStamp}_${shiftKey.slice(-6)}_${rand}`;

      try {
        await db.$transaction(async (tx: any) => {
          const batch = await tx.posSettlementBatch.create({
            data: {
              batchKey,
              shiftId: /^[0-9a-fA-F]{24}$/.test(shiftKey) ? shiftKey : null,
              orderIds,
              orderCount: orders.length,
              merkleRoot,
              totalPiStroops: totalPi,
              totalCashMinor: totalCash,
              status: "PENDING_ONCHAIN",
            },
          });

          const linked = await tx.posOrder.updateMany({
            where: {
              id: { in: orderIds },
              settlementBatchId: null,
              onChainStatus: "PENDING_ONCHAIN",
            },
            data: {
              settlementBatchId: batch.id,
            },
          });

          batchedOrderCount += linked.count;
        });
      } catch (batchErr) {
        console.warn("[POS_BATCH_CREATE_WARN]:", batchErr);
      }
    }
  }

  // 2. Claim & anchor eligible PosSettlementBatch records
  const now = new Date();
  const eligibleBatches = await db.posSettlementBatch
    .findMany({
      where: {
        OR: [
          {
            status: "PENDING_ONCHAIN",
            OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
          },
          {
            status: "SWEEPING",
            sweepLeaseUntil: { lte: now },
          },
        ],
      },
      orderBy: { createdAt: "asc" },
      take: limit,
    })
    .catch(() => []);

  if (eligibleBatches.length === 0) {
    return {
      batchedOrderCount,
      anchoredCount: 0,
      needsReviewCount: 0,
      results: [],
    };
  }

  const secretKey = resolveServerSignerSecret();
  const hasValidSigner = Boolean(
    secretKey && StrKey.isValidEd25519SecretSeed(secretKey)
  );
  const signer = hasValidSigner ? Keypair.fromSecret(secretKey.trim()) : null;

  const results: PosBatchAnchorResultItem[] = [];

  for (const batch of eligibleBatches) {
    const leaseUntil = new Date(Date.now() + SWEEP_LEASE_MS);

    // Atomic conditional lease claim
    const claim = await db.posSettlementBatch.updateMany({
      where: {
        id: batch.id,
        OR: [
          { status: "PENDING_ONCHAIN" },
          { status: "SWEEPING", sweepLeaseUntil: { lte: now } },
        ],
      },
      data: {
        status: "SWEEPING",
        sweepLeaseUntil: leaseUntil,
        sweepAttemptCount: { increment: 1 },
      },
    });

    if (claim.count === 0) continue;

    const attemptCount = Number(batch.sweepAttemptCount || 0) + 1;

    await db.posOrder.updateMany({
      where: { settlementBatchId: batch.id },
      data: { onChainStatus: "SWEEPING" },
    });

    if (!signer) {
      const errMsg =
        "SIGNER_NOT_CONFIGURED: Configure OPERATOR_STELLAR_SECRET (or STELLAR_DEPLOYER_SECRET) to anchor POS receipt Merkle roots on-chain.";
      await db.$transaction(async (tx: any) => {
        await tx.posSettlementBatch.update({
          where: { id: batch.id },
          data: {
            status: "NEEDS_REVIEW",
            sweepLeaseUntil: null,
            nextRetryAt: null,
            lastSyncError: errMsg,
          },
        });
        await tx.posOrder.updateMany({
          where: { settlementBatchId: batch.id },
          data: {
            onChainStatus: "NEEDS_REVIEW",
            lastSyncError: errMsg,
          },
        });
      });

      results.push({
        batchKey: batch.batchKey,
        orderCount: batch.orderCount,
        merkleRoot: batch.merkleRoot,
        status: "NEEDS_REVIEW",
        attemptCount,
        error: errMsg,
      });
      continue;
    }

    try {
      const anchorTxHash = await submitMerkleRootAnchor(
        batch.batchKey,
        batch.merkleRoot,
        signer
      );
      const anchoredAt = new Date();

      await db.$transaction(async (tx: any) => {
        await tx.posSettlementBatch.update({
          where: { id: batch.id },
          data: {
            status: "ANCHORED",
            anchorTxHash,
            anchoredAt,
            sweepLeaseUntil: null,
            nextRetryAt: null,
            lastSyncError: null,
          },
        });
        await tx.posOrder.updateMany({
          where: { settlementBatchId: batch.id },
          data: {
            onChainStatus: "ANCHORED",
            lastSyncError: null,
            nextRetryAt: null,
          },
        });
        await tx.auditLog.create({
          data: {
            action: "POS_BATCH_ANCHORED",
            nodeId: process.env.NODE_ID?.trim() || "SOLOHOST_POS",
            payload: JSON.stringify({
              batchKey: batch.batchKey,
              shiftId: batch.shiftId,
              orderCount: batch.orderCount,
              merkleRoot: batch.merkleRoot,
              anchorTxHash,
            }),
          },
        });
      });

      results.push({
        batchKey: batch.batchKey,
        orderCount: batch.orderCount,
        merkleRoot: batch.merkleRoot,
        status: "ANCHORED",
        attemptCount,
        anchorTxHash,
      });
    } catch (anchorErr: any) {
      const errMsg = String(anchorErr?.message || "Horizon anchor failed").slice(
        0,
        300
      );

      if (attemptCount >= MAX_SWEEP_ATTEMPTS) {
        await db.$transaction(async (tx: any) => {
          await tx.posSettlementBatch.update({
            where: { id: batch.id },
            data: {
              status: "NEEDS_REVIEW",
              sweepLeaseUntil: null,
              nextRetryAt: null,
              lastSyncError: errMsg,
            },
          });
          await tx.posOrder.updateMany({
            where: { settlementBatchId: batch.id },
            data: {
              onChainStatus: "NEEDS_REVIEW",
              lastSyncError: errMsg,
              nextRetryAt: null,
            },
          });
        });
        results.push({
          batchKey: batch.batchKey,
          orderCount: batch.orderCount,
          merkleRoot: batch.merkleRoot,
          status: "NEEDS_REVIEW",
          attemptCount,
          error: errMsg,
        });
      } else {
        const nextRetryAt = computeNextRetryAt(attemptCount);
        await db.$transaction(async (tx: any) => {
          await tx.posSettlementBatch.update({
            where: { id: batch.id },
            data: {
              status: "PENDING_ONCHAIN",
              sweepLeaseUntil: null,
              nextRetryAt,
              lastSyncError: errMsg,
            },
          });
          await tx.posOrder.updateMany({
            where: { settlementBatchId: batch.id },
            data: {
              onChainStatus: "PENDING_ONCHAIN",
              lastSyncError: errMsg,
              nextRetryAt,
              sweepAttemptCount: attemptCount,
            },
          });
        });
        results.push({
          batchKey: batch.batchKey,
          orderCount: batch.orderCount,
          merkleRoot: batch.merkleRoot,
          status: "RETRY_QUEUED",
          attemptCount,
          nextRetryAt: nextRetryAt.toISOString(),
          error: errMsg,
        });
      }
    }
  }

  return {
    batchedOrderCount,
    anchoredCount: results.filter((r) => r.status === "ANCHORED").length,
    needsReviewCount: results.filter((r) => r.status === "NEEDS_REVIEW").length,
    results,
  };
}

export async function runFullReconnectSweep(opts?: {
  scope?: "all" | "escrows" | "pos_batches";
  escrowId?: string | null;
  limit?: number;
  source?: string;
}) {
  const scope = opts?.scope || "all";
  const mode = parseSoloHostMode(process.env.SOLOHOST_MODE);
  const wanProbe = await checkWanReachableCached(mode);

  if (!wanProbe.reachable) {
    return {
      success: true,
      wanReachable: false,
      mode,
      source: opts?.source || "MANUAL",
      sweptCount: 0,
      totalInspected: 0,
      results: [] as EscrowSweepResultItem[],
      posBatches: {
        batchedOrderCount: 0,
        anchoredCount: 0,
        needsReviewCount: 0,
        results: [] as PosBatchAnchorResultItem[],
      },
      message:
        mode === "lan_only"
          ? "SoloHost is in lan_only mode; on-chain sweep deferred."
          : "WAN is currently offline; pending records remain safely queued in MongoDB.",
    };
  }

  const escrowResult =
    scope === "all" || scope === "escrows"
      ? await sweepPendingEscrows({
          escrowId: opts?.escrowId,
          limit: opts?.limit,
        })
      : {
          sweptCount: 0,
          needsReviewCount: 0,
          totalInspected: 0,
          results: [] as EscrowSweepResultItem[],
        };

  const posBatches =
    scope === "all" || scope === "pos_batches"
      ? await sweepPendingPosReceiptBatches({ limit: opts?.limit })
      : {
          batchedOrderCount: 0,
          anchoredCount: 0,
          needsReviewCount: 0,
          results: [] as PosBatchAnchorResultItem[],
        };

  return {
    success: true,
    wanReachable: true,
    mode,
    source: opts?.source || "MANUAL",
    sweptCount: escrowResult.sweptCount,
    needsReviewCount:
      escrowResult.needsReviewCount + posBatches.needsReviewCount,
    totalInspected: escrowResult.totalInspected,
    results: escrowResult.results,
    posBatches,
    ...(escrowResult.skippedReason
      ? { escrowSkippedReason: escrowResult.skippedReason }
      : {}),
  };
}
