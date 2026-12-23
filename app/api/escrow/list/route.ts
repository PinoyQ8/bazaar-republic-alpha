import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  authorizePosAdmin,
  verifySyncWorkerSecret,
} from "@/lib/pos/staff-auth";
import {
  getAuthoritativePioneerByUid,
  readMeshSessionCookie,
} from "@/lib/solohost-auth";
import { resolveMeshNetwork } from "@/lib/pi/paymentEnv";
import {
  getEscrowLifecycleFromMap,
  loadEscrowLifecycleMetaMap,
} from "@/lib/escrow/escrowLifecycle";

export const dynamic = "force-dynamic";

function extractBsonString(val: unknown, fallback: string): string {
  if (!val) return fallback;
  if (typeof val === "string") {
    const trimmed = val.trim();
    return trimmed && trimmed !== "[object Object]" ? trimmed : fallback;
  }
  if (typeof val === "object") {
    const obj = val as Record<string, any>;
    if (typeof obj.$oid === "string") return obj.$oid;
    if (typeof obj.id === "string") return obj.id;
    if (typeof obj._id === "string") return obj._id;
    if (obj._id && typeof obj._id.$oid === "string") return obj._id.$oid;
  }
  const str = String(val).trim();
  return str && str !== "[object Object]" ? str : fallback;
}

function extractBsonDate(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (typeof val === "string") return val;
  if (val instanceof Date) return val.toISOString();
  if (typeof val === "object") {
    const obj = val as Record<string, any>;
    if (obj.$date) {
      if (typeof obj.$date === "string") return obj.$date;
      if (obj.$date.$numberLong) return new Date(Number(obj.$date.$numberLong)).toISOString();
    }
  }
  return new Date().toISOString();
}

export async function GET(req: NextRequest) {
  try {
    let scopeAll = false;
    let scopedPioneerUid: string | null = null;
    let scopedWalletAddress: string | null = null;

    if (verifySyncWorkerSecret(req)) {
      scopeAll = true;
    } else {
      const admin = await authorizePosAdmin(req);
      if (admin.ok) {
        scopeAll = true;
      } else {
        const meshUid = readMeshSessionCookie(req);
        if (!meshUid) {
          return NextResponse.json(
            {
              success: false,
              error: "AUTHENTICATION_REQUIRED",
              message:
                "Sign in with Pioneer session, OWNER/MANAGER staff session, or SYNC_WORKER_SECRET to view escrows.",
            },
            { status: 401 }
          );
        }

        const standingRes = await getAuthoritativePioneerByUid(meshUid);
        if (!standingRes.ok) {
          return NextResponse.json(
            { success: false, error: standingRes.error },
            { status: standingRes.status === 403 ? 403 : 401 }
          );
        }

        if (standingRes.standing.isFounder) {
          scopeAll = true;
        } else {
          scopedPioneerUid = standingRes.standing.uid;
          scopedWalletAddress = standingRes.standing.walletAddress;
        }
      }
    }

    const db = prisma as any;

    const matchStages: Record<string, unknown>[] = [];
    if (!scopeAll && scopedPioneerUid) {
      const candidateUids = [scopedPioneerUid];
      if (scopedWalletAddress) candidateUids.push(scopedWalletAddress);

      const ownedProviders = db?.serviceProvider
        ? await db.serviceProvider
            .findMany({
              where: { providerUid: { in: candidateUids } },
              select: { id: true },
            })
            .catch(() => [])
        : [];
      const ownedProviderIds: string[] = ownedProviders
        .map((p: any) => String(p?.id || "").trim())
        .filter(Boolean);

      const orClauses: Record<string, unknown>[] = [
        { consumerUid: { $in: candidateUids } },
      ];
      if (ownedProviderIds.length > 0) {
        orClauses.push({
          $expr: {
            $in: [{ $toString: "$providerId" }, ownedProviderIds],
          },
        });
      }
      matchStages.push({ $match: { $or: orClauses } });
    }

    const rawRes: any = await db.$runCommandRaw({
      aggregate: "EscrowLock",
      pipeline: [
        ...matchStages,
        { $sort: { createdAt: -1, _id: -1 } },
        { $limit: 50 },
        {
          $lookup: {
            from: "dispute_records",
            localField: "escrowId",
            foreignField: "escrowId",
            as: "disputeDocs",
          },
        },
        {
          $project: {
            _id: 1,
            escrowId: 1,
            consumerUid: 1,
            providerId: 1,
            amount: 1,
            token: 1,
            status: 1,
            timelockExpiresAt: 1,
            serviceDescription: 1,
            txid: 1,
            paymentId: 1,
            sorobanTxHash: 1,
            createdAt: 1,
            updatedAt: 1,
            disputeDocs: 1,
          },
        },
      ],
      cursor: {},
    }).catch(() => null);

    const rawBatch = rawRes?.cursor?.firstBatch || [];
    const nowMs = Date.now();
    const isMainnet = resolveMeshNetwork({ req }) === "mainnet";

    const lifecycleMap = await loadEscrowLifecycleMetaMap(
      rawBatch.map((doc: any) => {
        const rawId = extractBsonString(doc._id, "");
        return {
          escrowId: doc.escrowId || `ESC_${rawId.slice(-6)}`,
          status: doc.status || "LOCKED",
          sorobanTxHash:
            typeof doc.sorobanTxHash === "string" ? doc.sorobanTxHash : null,
        };
      })
    );

    const formatted = rawBatch.map((doc: any) => {
      const amountPi = Number(doc.amount || 0);
      const amountMbzr = amountPi * 1000;
      const rawId = extractBsonString(doc._id, "");
      const resolvedEscrowId = doc.escrowId || `ESC_${rawId.slice(-6)}`;
      const consumer = extractBsonString(doc.consumerUid, "usr_pioneer");
      const provider = extractBsonString(doc.providerId, "usr_provider");
      const expiresAt = extractBsonDate(doc.timelockExpiresAt);
      const timelockRemainingSeconds = Math.max(
        0,
        Math.floor((new Date(expiresAt).getTime() - nowMs) / 1000)
      );
      const dispute = Array.isArray(doc.disputeDocs) ? doc.disputeDocs[0] : null;
      const lifecycle = getEscrowLifecycleFromMap(lifecycleMap, resolvedEscrowId);

      return {
        id: rawId,
        escrowId: resolvedEscrowId,
        txid:
          typeof doc.txid === "string" && doc.txid.trim()
            ? doc.txid.trim()
            : null,
        paymentId:
          typeof doc.paymentId === "string" && doc.paymentId.trim()
            ? doc.paymentId.trim()
            : null,
        sorobanTxHash:
          typeof doc.sorobanTxHash === "string" && doc.sorobanTxHash.trim()
            ? doc.sorobanTxHash.trim()
            : null,
        consumer,
        consumerUid: consumer,
        provider,
        providerId: provider,
        amount: amountPi,
        amountPi,
        ...(isMainnet ? {} : { amountMbzr }),
        token: doc.token || "PI",
        status: doc.status || "LOCKED",
        expiresAt,
        timelockRemainingSeconds,
        createdAt: extractBsonDate(doc.createdAt),
        serviceDescription: doc.serviceDescription || "E-Network Merchant Escrow Lock",
        sellerDelivery: lifecycle.sellerDelivery,
        sellerDisputeResponse: lifecycle.sellerDisputeResponse,
        settlementMode: lifecycle.settlementMode,
        settlementRef: lifecycle.settlementRef,
        a2uPaymentId: lifecycle.a2uPaymentId,
        a2uTxid: lifecycle.a2uTxid,
        ...(dispute
          ? {
              disputeId: extractBsonString(dispute._id, ""),
              disputeStatus: String(dispute.status || "VOTING"),
              selectedElders: Array.isArray(dispute.selectedElders)
                ? dispute.selectedElders
                : [],
              votesForConsumer: Number(dispute.votesForConsumer ?? 0),
              votesForMerchant: Number(dispute.votesForMerchant ?? 0),
              ...(isMainnet ? {} : { bondAmount: Number(dispute.bondAmount ?? 0) }),
              consumerClaim: typeof dispute.reason === "string" ? dispute.reason : undefined,
            }
          : {}),
      };
    });

    return NextResponse.json(
      {
        success: true,
        count: formatted.length,
        escrows: formatted,
      },
      { status: 200 }
    );
  } catch (err: any) {
    console.error("[ESCROW_LIST_CRASH]:", err);
    return NextResponse.json({ success: true, count: 0, escrows: [] }, { status: 200 });
  }
}
