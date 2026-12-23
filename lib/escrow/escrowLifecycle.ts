// Location: lib/escrow/escrowLifecycle.ts
import { prisma } from "@/lib/prisma";
import { tryNormalizeEscrowSymbol } from "@/lib/soroban-config";

export type EscrowSettlementMode =
  | "ON_CHAIN"
  | "ON_CHAIN_VERIFIED"
  | "A2U"
  | "LEDGER_ONLY";

export interface SellerDeliveryRecord {
  delivered: boolean;
  deliveredAt: string;
  deliveredByUid: string;
  deliveredByUsername?: string | null;
  note?: string | null;
}

export interface SellerDisputeResponseRecord {
  respondedAt: string;
  respondedByUid: string;
  respondedByUsername?: string | null;
  response: string;
  evidenceRef?: string | null;
}

export interface EscrowLifecycleMeta {
  sellerDelivery: SellerDeliveryRecord | null;
  sellerDisputeResponse: SellerDisputeResponseRecord | null;
  settlementMode: EscrowSettlementMode | null;
  settlementRef: string | null;
  settledAt: string | null;
  a2uPaymentId: string | null;
  a2uTxid: string | null;
}

const LIFECYCLE_AUDIT_ACTIONS = [
  "ESCROW_SELLER_DELIVERED",
  "ESCROW_SELLER_DISPUTE_RESPONSE",
  "ESCROW_RELEASED",
  "ESCROW_REFUNDED",
  "ESCROW_DISPUTE_RESOLVED",
  "A2U_ESCROW_PAYOUT_COMPLETED",
] as const;

export function normalizeSettlementMode(
  raw?: unknown
): EscrowSettlementMode | null {
  const val = String(raw || "")
    .trim()
    .toUpperCase();
  if (val === "ON_CHAIN") return "ON_CHAIN";
  if (val === "ON_CHAIN_VERIFIED") return "ON_CHAIN_VERIFIED";
  if (val === "A2U" || val === "PI_A2U") return "A2U";
  if (val === "LEDGER_ONLY") return "LEDGER_ONLY";
  return null;
}

function canonicalKey(escrowId?: string | null): string {
  const cleaned = String(escrowId || "").trim();
  if (!cleaned) return "";
  const normalized = tryNormalizeEscrowSymbol(cleaned);
  return (normalized || cleaned).toUpperCase();
}

function parseAuditPayload(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  return null;
}

export async function loadEscrowLifecycleMetaMap(
  escrows: Array<{
    escrowId: string;
    status?: string | null;
    sorobanTxHash?: string | null;
  }>
): Promise<Map<string, EscrowLifecycleMeta>> {
  const result = new Map<string, EscrowLifecycleMeta>();
  const targetKeys = new Set<string>();

  for (const item of escrows) {
    const key = canonicalKey(item.escrowId);
    if (!key) continue;
    targetKeys.add(key);
    if (!result.has(key)) {
      result.set(key, {
        sellerDelivery: null,
        sellerDisputeResponse: null,
        settlementMode: null,
        settlementRef: null,
        settledAt: null,
        a2uPaymentId: null,
        a2uTxid: null,
      });
    }
  }

  if (targetKeys.size === 0) {
    return result;
  }

  const db = prisma as any;
  const rows: Array<{
    action?: string;
    nodeId?: string;
    payload?: unknown;
    createdAt?: Date | string;
  }> = db?.auditLog?.findMany
    ? await db.auditLog
        .findMany({
          where: {
            action: { in: [...LIFECYCLE_AUDIT_ACTIONS] },
          },
          orderBy: { createdAt: "desc" },
          take: 500,
          select: {
            action: true,
            nodeId: true,
            payload: true,
            createdAt: true,
          },
        })
        .catch(() => [])
    : [];

  for (const row of rows) {
    const payload = parseAuditPayload(row.payload);
    if (!payload) continue;
    const key = canonicalKey(
      typeof payload.escrowId === "string" ? payload.escrowId : ""
    );
    if (!key || !targetKeys.has(key)) continue;

    const entry = result.get(key);
    if (!entry) continue;

    const fallbackIso = row.createdAt
      ? new Date(row.createdAt).toISOString()
      : new Date().toISOString();

    if (row.action === "ESCROW_SELLER_DELIVERED" && !entry.sellerDelivery) {
      entry.sellerDelivery = {
        delivered: true,
        deliveredAt:
          typeof payload.deliveredAt === "string" && payload.deliveredAt
            ? payload.deliveredAt
            : fallbackIso,
        deliveredByUid:
          typeof payload.deliveredByUid === "string" && payload.deliveredByUid
            ? payload.deliveredByUid
            : String(row.nodeId || "seller"),
        deliveredByUsername:
          typeof payload.deliveredByUsername === "string" &&
          payload.deliveredByUsername.trim()
            ? payload.deliveredByUsername.trim()
            : null,
        note:
          typeof payload.note === "string" && payload.note.trim()
            ? payload.note.trim()
            : null,
      };
    } else if (
      row.action === "ESCROW_SELLER_DISPUTE_RESPONSE" &&
      !entry.sellerDisputeResponse
    ) {
      const responseText =
        typeof payload.response === "string" ? payload.response.trim() : "";
      if (responseText) {
        entry.sellerDisputeResponse = {
          respondedAt:
            typeof payload.respondedAt === "string" && payload.respondedAt
              ? payload.respondedAt
              : fallbackIso,
          respondedByUid:
            typeof payload.respondedByUid === "string" && payload.respondedByUid
              ? payload.respondedByUid
              : String(row.nodeId || "seller"),
          respondedByUsername:
            typeof payload.respondedByUsername === "string" &&
            payload.respondedByUsername.trim()
              ? payload.respondedByUsername.trim()
              : null,
          response: responseText,
          evidenceRef:
            typeof payload.evidenceRef === "string" && payload.evidenceRef.trim()
              ? payload.evidenceRef.trim()
              : null,
        };
      }
    } else if (row.action === "A2U_ESCROW_PAYOUT_COMPLETED") {
      entry.settlementMode = "A2U";
      if (typeof payload.a2uPaymentId === "string" && payload.a2uPaymentId.trim()) {
        entry.a2uPaymentId = payload.a2uPaymentId.trim();
      }
      if (typeof payload.a2uTxid === "string" && payload.a2uTxid.trim()) {
        entry.a2uTxid = payload.a2uTxid.trim();
      }
      if (!entry.settledAt) {
        entry.settledAt =
          (typeof payload.completedAt === "string" && payload.completedAt) ||
          fallbackIso;
      }
    } else if (
      (row.action === "ESCROW_RELEASED" ||
        row.action === "ESCROW_REFUNDED" ||
        row.action === "ESCROW_DISPUTE_RESOLVED") &&
      !entry.settlementMode
    ) {
      const parsedMode = normalizeSettlementMode(payload.settlementMode);
      if (parsedMode) {
        entry.settlementMode = parsedMode;
      }
      if (!entry.a2uPaymentId && typeof payload.a2uPaymentId === "string" && payload.a2uPaymentId.trim()) {
        entry.a2uPaymentId = payload.a2uPaymentId.trim();
      }
      if (!entry.a2uTxid && typeof payload.a2uTxid === "string" && payload.a2uTxid.trim()) {
        entry.a2uTxid = payload.a2uTxid.trim();
      }
      const refCandidate =
        (typeof payload.releaseRef === "string" && payload.releaseRef) ||
        (typeof payload.refundRef === "string" && payload.refundRef) ||
        (typeof payload.resolutionRef === "string" && payload.resolutionRef) ||
        null;
      if (refCandidate) {
        entry.settlementRef = refCandidate;
      }
      entry.settledAt =
        (typeof payload.releasedAt === "string" && payload.releasedAt) ||
        (typeof payload.refundedAt === "string" && payload.refundedAt) ||
        (typeof payload.resolvedAt === "string" && payload.resolvedAt) ||
        fallbackIso;
    }
  }

  // Deterministic fallback for finalized escrows predating AuditLog settlementMode entries
  for (const item of escrows) {
    const key = canonicalKey(item.escrowId);
    const entry = result.get(key);
    if (!entry) continue;
    const statusUpper = String(item.status || "").toUpperCase();
    const isFinalized = statusUpper === "RELEASED" || statusUpper === "REFUNDED";
    if (isFinalized && !entry.settlementMode) {
      entry.settlementMode =
        typeof item.sorobanTxHash === "string" && item.sorobanTxHash.trim()
          ? "ON_CHAIN"
          : "LEDGER_ONLY";
    }
  }

  return result;
}

export function getEscrowLifecycleFromMap(
  map: Map<string, EscrowLifecycleMeta>,
  escrowId?: string | null
): EscrowLifecycleMeta {
  const key = canonicalKey(escrowId);
  return (
    map.get(key) || {
      sellerDelivery: null,
      sellerDisputeResponse: null,
      settlementMode: null,
      settlementRef: null,
      settledAt: null,
      a2uPaymentId: null,
      a2uTxid: null,
    }
  );
}
