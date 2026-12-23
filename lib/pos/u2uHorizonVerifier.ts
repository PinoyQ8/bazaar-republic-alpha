// Location: lib/pos/u2uHorizonVerifier.ts
import { prisma } from "@/lib/prisma";
import { isValidPiPublicKey } from "@/lib/pi/horizonClient";
import type { MeshNetwork } from "@/lib/pi/paymentEnv";
import {
  CANONICAL_PI_MAINNET_HORIZON_URL,
  CANONICAL_PI_TESTNET_HORIZON_URL,
} from "@/lib/soroban-config";
import { parseStroops } from "@/lib/pos/order-helpers";

const HORIZON_TIMEOUT_MS = 9000;
const CLOCK_SKEW_BUFFER_MS = 120_000; // 2-minute tolerance for client/clock skew
const TX_HASH_REGEX = /^[0-9a-fA-F]{64}$/;

export interface U2UHorizonMatch {
  matched: true;
  txHash: string;
  fromAddress: string;
  toAddress: string;
  amountPi: number;
  amountStroops: string;
  memo: string;
  ledger: number | null;
  createdAt: string;
  horizonUrl: string;
  network: MeshNetwork;
}

export interface U2UHorizonPending {
  matched: false;
  checkedCount: number;
  horizonUrl: string;
  network: MeshNetwork;
  message: string;
}

export type U2UHorizonVerificationResult = U2UHorizonMatch | U2UHorizonPending;

export function isValidU2UWalletAddress(address: unknown): address is string {
  return isValidPiPublicKey(address);
}

/**
 * Stellar/Pi Memo.text allows up to 28 UTF-8 bytes.
 * Order numbers (`POS-YYYYMMDD-XXXXXX` = 19 chars) fit cleanly.
 */
export function buildPosU2UMemo(orderNumber: string): string {
  return String(orderNumber || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 28);
}

export function resolvePosU2UHorizonUrl(network: MeshNetwork): string {
  if (network === "mainnet") {
    const envUrl = String(
      process.env.PI_MAINNET_HORIZON_URL ||
        process.env.MAINNET_SOROBAN_RPC_URL ||
        ""
    ).trim();
    if (envUrl && !/testnet|stellar\.org|sorobanrpc\.com/i.test(envUrl)) {
      return envUrl.replace(/\/+$/, "");
    }
    return CANONICAL_PI_MAINNET_HORIZON_URL;
  }

  const envUrl = String(
    process.env.PI_TESTNET_HORIZON_URL || process.env.PI_HORIZON_URL || ""
  ).trim();
  if (envUrl && !/mainnet|stellar\.org/i.test(envUrl)) {
    return envUrl.replace(/\/+$/, "");
  }
  return CANONICAL_PI_TESTNET_HORIZON_URL;
}

function piDecimalToStroopsBigInt(rawAmount: unknown): bigint {
  const str = String(rawAmount ?? "").trim();
  if (!/^\d+(?:\.\d+)?$/.test(str)) return 0n;
  const [wholePart, fracPart = ""] = str.split(".");
  const paddedFrac = (fracPart + "0000000").slice(0, 7);
  return BigInt(wholePart) * 10_000_000n + BigInt(paddedFrac);
}

function normalizeMemo(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .toUpperCase();
}

/**
 * Resolves the authoritative Store Direct U2U Receiving Pi Wallet (`G...`):
 *  1. Latest `POS_U2U_WALLET_CONFIG` AuditLog entry (set by OWNER/MANAGER in /pos/settings)
 *  2. Server env `POS_U2U_MERCHANT_WALLET`
 *  3. Linked `PioneerNode.walletAddress` for active staff or store OWNER
 */
export async function resolveStoreU2UWalletAddress(
  staffPioneerUid?: string | null
): Promise<string | null> {
  const db = prisma as any;

  if (db?.auditLog?.findFirst) {
    const latestConfig = await db.auditLog
      .findFirst({
        where: { action: "POS_U2U_WALLET_CONFIG" },
        orderBy: { createdAt: "desc" },
        select: { payload: true },
      })
      .catch(() => null);

    if (latestConfig?.payload) {
      let parsed: Record<string, unknown> | null = null;
      if (typeof latestConfig.payload === "string") {
        try {
          parsed = JSON.parse(latestConfig.payload);
        } catch {
          parsed = null;
        }
      } else if (typeof latestConfig.payload === "object") {
        parsed = latestConfig.payload as Record<string, unknown>;
      }
      const configuredWallet =
        typeof parsed?.walletAddress === "string"
          ? parsed.walletAddress.trim()
          : "";
      if (isValidU2UWalletAddress(configuredWallet)) {
        return configuredWallet;
      }
      // Explicitly cleared by admin if payload exists with walletAddress === null
      if (parsed && parsed.walletAddress === null) {
        const envFallback = String(process.env.POS_U2U_MERCHANT_WALLET || "").trim();
        return isValidU2UWalletAddress(envFallback) ? envFallback : null;
      }
    }
  }

  const envWallet = String(process.env.POS_U2U_MERCHANT_WALLET || "").trim();
  if (isValidU2UWalletAddress(envWallet)) {
    return envWallet;
  }

  const candidateUids: string[] = [];
  if (staffPioneerUid && staffPioneerUid.trim()) {
    candidateUids.push(staffPioneerUid.trim());
  }

  if (db?.staffMember?.findFirst) {
    const owner = await db.staffMember
      .findFirst({
        where: { staffRole: "OWNER", isActive: true, pioneerUid: { not: null } },
        select: { pioneerUid: true },
      })
      .catch(() => null);
    if (owner?.pioneerUid && String(owner.pioneerUid).trim()) {
      candidateUids.push(String(owner.pioneerUid).trim());
    }
  }

  if (candidateUids.length > 0 && db?.pioneerNode?.findMany) {
    const nodes = await db.pioneerNode
      .findMany({
        where: { uid: { in: Array.from(new Set(candidateUids)) } },
        select: { walletAddress: true },
      })
      .catch(() => []);
    for (const node of nodes) {
      const addr = String(node?.walletAddress || "").trim();
      if (isValidU2UWalletAddress(addr)) {
        return addr;
      }
    }
  }

  return null;
}

export async function saveStoreU2UWalletAddress(params: {
  walletAddress: string | null;
  actorStaffId: string;
}): Promise<void> {
  const db = prisma as any;
  if (!db?.auditLog?.create) return;
  await db.auditLog.create({
    data: {
      action: "POS_U2U_WALLET_CONFIG",
      nodeId: params.actorStaffId,
      payload: JSON.stringify({
        walletAddress: params.walletAddress,
        updatedByStaffId: params.actorStaffId,
        updatedAt: new Date().toISOString(),
      }),
    },
  });
}

/**
 * Verifies a direct wallet-to-wallet (U2U) native Pi transfer on Pi Horizon
 * (Mainnet or Testnet) matching destination wallet, exact BigInt stroop amount,
 * transaction memo, and timestamp window.
 */
export async function verifyDirectU2UPaymentOnHorizon(params: {
  merchantWallet: string;
  expectedMemo: string;
  expectedStroops: string | bigint;
  orderCreatedAt: Date | string;
  network: MeshNetwork;
  txHashHint?: string | null;
}): Promise<U2UHorizonVerificationResult> {
  const horizonUrl = resolvePosU2UHorizonUrl(params.network);
  const targetWallet = params.merchantWallet.trim();
  const targetMemoUpper = normalizeMemo(params.expectedMemo);
  const minStroops = parseStroops(params.expectedStroops);
  const orderCreatedMs = new Date(params.orderCreatedAt).getTime();
  const minCreatedMs = Number.isFinite(orderCreatedMs)
    ? orderCreatedMs - CLOCK_SKEW_BUFFER_MS
    : 0;

  // Optional direct transaction hash verification path
  const cleanHint = String(params.txHashHint || "").trim();
  if (cleanHint && TX_HASH_REGEX.test(cleanHint)) {
    const txRes = await fetch(
      `${horizonUrl}/transactions/${encodeURIComponent(cleanHint)}`,
      {
        method: "GET",
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(HORIZON_TIMEOUT_MS),
      }
    );

    if (txRes.ok) {
      const txDoc: any = await txRes.json().catch(() => null);
      const txSuccessful = txDoc?.successful !== false;
      const txMemoUpper = normalizeMemo(txDoc?.memo);
      const txCreatedMs = txDoc?.created_at
        ? new Date(txDoc.created_at).getTime()
        : 0;

      if (
        txDoc &&
        txSuccessful &&
        txMemoUpper === targetMemoUpper &&
        (!minCreatedMs || !txCreatedMs || txCreatedMs >= minCreatedMs)
      ) {
        const opsRes = await fetch(
          `${horizonUrl}/transactions/${encodeURIComponent(cleanHint)}/operations?limit=20`,
          {
            method: "GET",
            headers: { Accept: "application/json" },
            cache: "no-store",
            signal: AbortSignal.timeout(HORIZON_TIMEOUT_MS),
          }
        );
        const opsDoc: any = opsRes.ok ? await opsRes.json().catch(() => null) : null;
        const ops: any[] = Array.isArray(opsDoc?._embedded?.records)
          ? opsDoc._embedded.records
          : [];

        for (const op of ops) {
          if (op?.type !== "payment") continue;
          if (op?.asset_type !== "native") continue;
          if (String(op?.to || "").trim() !== targetWallet) continue;
          const opStroops = piDecimalToStroopsBigInt(op?.amount);
          if (opStroops < minStroops) continue;

          return {
            matched: true,
            txHash: String(txDoc.hash || cleanHint),
            fromAddress: String(op?.from || txDoc.source_account || ""),
            toAddress: targetWallet,
            amountPi: Number(opStroops) / 10_000_000,
            amountStroops: opStroops.toString(),
            memo: String(txDoc.memo || params.expectedMemo).trim(),
            ledger: Number.isFinite(Number(txDoc.ledger))
              ? Number(txDoc.ledger)
              : null,
            createdAt: String(txDoc.created_at || new Date().toISOString()),
            horizonUrl,
            network: params.network,
          };
        }
      }
    }
  }

  // Standard scan of recent incoming payments on merchant wallet with embedded transaction memo
  const url = `${horizonUrl}/accounts/${encodeURIComponent(
    targetWallet
  )}/payments?order=desc&limit=30&join=transactions`;

  const res = await fetch(url, {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(HORIZON_TIMEOUT_MS),
  });

  if (res.status === 404) {
    return {
      matched: false,
      checkedCount: 0,
      horizonUrl,
      network: params.network,
      message: `Merchant wallet not yet funded/active on Pi ${params.network.toUpperCase()} Horizon.`,
    };
  }

  if (!res.ok) {
    throw new Error(
      `Pi Horizon query failed (HTTP ${res.status}) on ${horizonUrl}.`
    );
  }

  const data: any = await res.json().catch(() => null);
  const records: any[] = Array.isArray(data?._embedded?.records)
    ? data._embedded.records
    : [];

  for (const rec of records) {
    if (rec?.type !== "payment") continue;
    if (rec?.asset_type !== "native") continue;
    if (rec?.transaction_successful === false) continue;
    if (String(rec?.to || "").trim() !== targetWallet) continue;

    const txObj = rec?.transaction && typeof rec.transaction === "object"
      ? rec.transaction
      : null;
    if (txObj && txObj.successful === false) continue;

    const recStroops = piDecimalToStroopsBigInt(rec?.amount);
    if (recStroops < minStroops) continue;

    const recCreatedMs = rec?.created_at ? new Date(rec.created_at).getTime() : 0;
    if (minCreatedMs && recCreatedMs && recCreatedMs < minCreatedMs) {
      continue;
    }

    const recMemoUpper = normalizeMemo(txObj?.memo);
    if (recMemoUpper !== targetMemoUpper) continue;

    const txHash = String(rec?.transaction_hash || txObj?.hash || "").trim();
    if (!TX_HASH_REGEX.test(txHash)) continue;

    return {
      matched: true,
      txHash,
      fromAddress: String(rec?.from || txObj?.source_account || ""),
      toAddress: targetWallet,
      amountPi: Number(recStroops) / 10_000_000,
      amountStroops: recStroops.toString(),
      memo: String(txObj?.memo || params.expectedMemo).trim(),
      ledger: Number.isFinite(Number(txObj?.ledger))
        ? Number(txObj.ledger)
        : null,
      createdAt: String(rec?.created_at || new Date().toISOString()),
      horizonUrl,
      network: params.network,
    };
  }

  return {
    matched: false,
    checkedCount: records.length,
    horizonUrl,
    network: params.network,
    message: `No matching Pi transfer with memo "${params.expectedMemo}" found yet (checked ${records.length} recent wallet payments).`,
  };
}
