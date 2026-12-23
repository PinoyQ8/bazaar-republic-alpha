import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { NextRequest, NextResponse } from "next/server";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import {
  bazaarVaultService,
  BAZAAR_VAULT_CONTRACT_ID,
} from "@/services/bazaarVaultService";
import {
  tryNormalizeEscrowSymbol,
  resolveServerSignerSecret,
} from "@/lib/soroban-config";
import { prisma } from "@/lib/prisma";
import { evaluateCheckoutRailGuard } from "@/lib/compliance/openStandardGuard";
import { isTimelockActive, isValidSorobanAddress } from "@/lib/protocol30";
import {
  verifyEscrowCallerOrWorker,
  isBuyerOrSteward,
  isPartyOrSteward,
} from "@/lib/escrow/escrowAuth";
import {
  getEscrowLifecycleFromMap,
  loadEscrowLifecycleMetaMap,
} from "@/lib/escrow/escrowLifecycle";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const STROOPS_PER_PI = 10_000_000;
const DEFAULT_DURATION_SECS = 172_800; // 48 hours
const ALLOWED_ACTIONS = new Set([
  "LOCK",
  "RELEASE",
  "DISPUTE",
  "REFUND",
  "RESOLVE",
]);

function isValidAddress(value: unknown): value is string {
  return isValidSorobanAddress(value);
}

function resolveServerSigner(): Keypair | null {
  const rawSecret = resolveServerSignerSecret();

  if (!rawSecret || !StrKey.isValidEd25519SecretSeed(rawSecret)) {
    return null;
  }
  return Keypair.fromSecret(rawSecret);
}

function parsePositiveAmount(raw: unknown): bigint | string | number | null {
  if (typeof raw === "bigint") {
    return raw > 0n ? raw : null;
  }
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (/^\d+$/.test(trimmed)) {
      const bi = BigInt(trimmed);
      return bi > 0n ? bi : null;
    }
    const num = Number(trimmed);
    return Number.isFinite(num) && num > 0 ? trimmed : null;
  }
  return null;
}

function computeAmountPi(rawAmount: unknown): number {
  if (typeof rawAmount === "bigint") {
    return Number(rawAmount) / STROOPS_PER_PI;
  }
  if (typeof rawAmount === "number") {
    return rawAmount >= 1_000_000 ? rawAmount / STROOPS_PER_PI : rawAmount;
  }
  if (typeof rawAmount === "string") {
    const trimmed = rawAmount.trim();
    if (/^\d+$/.test(trimmed)) {
      return Number(BigInt(trimmed)) / STROOPS_PER_PI;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) {
      return parsed >= 1_000_000 ? parsed / STROOPS_PER_PI : parsed;
    }
  }
  return 0;
}

async function resolveProviderObjectId(
  db: any,
  providerRef?: string
): Promise<string | null> {
  if (!db?.serviceProvider) return null;

  const cleanRef = String(providerRef || "").trim();
  if (cleanRef && /^[0-9a-fA-F]{24}$/.test(cleanRef)) {
    const byId = await db.serviceProvider
      .findUnique({ where: { id: cleanRef } })
      .catch(() => null);
    if (byId?.id) return byId.id;
  }

  if (cleanRef) {
    const byUid = await db.serviceProvider
      .findFirst({ where: { providerUid: cleanRef } })
      .catch(() => null);
    if (byUid?.id) return byUid.id;
  }

  const firstProvider = await db.serviceProvider.findFirst().catch(() => null);
  if (firstProvider?.id) return firstProvider.id;

  const created = await db.serviceProvider
    .create({
      data: {
        businessName: "Vault Default Provider",
        category: "COMPUTE",
        description: "Auto-provisioned service provider for vault sync",
        providerUid: cleanRef || "vault_default_provider",
        sectorLocation: "SECTOR-01",
        mbzrRate: 1000.0,
        unitLabel: "mBZR/Pi",
        isVerified: true,
      },
    })
    .catch(() => null);

  return created?.id || null;
}

async function syncEscrowLockRecord(params: {
  db: any;
  existingRecord: any | null;
  escrowId: string;
  status: "LOCKED" | "RELEASED" | "REFUNDED" | "DISPUTED";
  txHash: string;
  consumerUid?: string;
  providerId?: string;
  amountPi?: number;
  durationSecs?: unknown;
  description?: string;
}): Promise<{ dbSynced: boolean; dbSyncWarning?: string }> {
  const { db, existingRecord, escrowId, status, txHash } = params;
  if (!db?.escrowLock) {
    return {
      dbSynced: false,
      dbSyncWarning: "PRISMA_ESCROW_LOCK_MODEL_UNAVAILABLE",
    };
  }

  const parsedDuration = Number(params.durationSecs);
  const effectiveDuration =
    Number.isFinite(parsedDuration) && parsedDuration > 0
      ? parsedDuration
      : DEFAULT_DURATION_SECS;
  const timelockExpiresAt = new Date(Date.now() + effectiveDuration * 1000);
  const now = new Date();

  try {
    if (existingRecord?.id) {
      const hasExistingPiTxid = Boolean(
        typeof existingRecord.txid === "string" && existingRecord.txid.trim()
      );
      await db.escrowLock.update({
        where: { id: existingRecord.id },
        data: {
          status,
          ...(typeof params.amountPi === "number" && params.amountPi > 0
            ? { amount: params.amountPi }
            : {}),
          ...(status === "LOCKED" ? { timelockExpiresAt } : {}),
          ...(!hasExistingPiTxid && txHash ? { txid: txHash } : {}),
          ...(txHash ? { sorobanTxHash: txHash } : {}),
          contractId: BAZAAR_VAULT_CONTRACT_ID,
          updatedAt: now,
        },
      });
      return { dbSynced: true };
    }

    const resolvedProviderId = await resolveProviderObjectId(db, params.providerId);

    await db.escrowLock.create({
      data: {
        escrowId,
        consumerUid: params.consumerUid || "UNKNOWN_CONSUMER",
        ...(resolvedProviderId
          ? { provider: { connect: { id: resolvedProviderId } } }
          : {}),
        amount:
          typeof params.amountPi === "number" && params.amountPi > 0
            ? params.amountPi
            : 0,
        status,
        timelockExpiresAt,
        serviceDescription:
          params.description || `Project Bazaar Vault Escrow (${escrowId})`,
        txid: txHash,
        sorobanTxHash: txHash,
        contractId: BAZAAR_VAULT_CONTRACT_ID,
        createdAt: now,
        updatedAt: now,
      },
    });
    return { dbSynced: true };
  } catch (err: any) {
    const warning = err?.message || "Failed to sync EscrowLock record";
    console.warn("[API_VAULT_ESCROW_LOCK_SYNC_WARN]:", warning);
    return { dbSynced: false, dbSyncWarning: warning };
  }
}

const STATIC_ALLOWED_ORIGINS = new Set([
  "https://bazaarrepublic3496.pinet.com",
  "https://bazaardao6650.pinet.com",
  "https://mesh-academy-alpha.vercel.app",
  "https://project-bazaar-mainnet.vercel.app",
  "https://solohost.pinet.com",
]);

function resolveAllowedVaultOrigin(req: NextRequest): string | null {
  const rawOrigin = (req.headers.get("origin") || "").trim();
  if (!rawOrigin) return null;

  let parsed: URL;
  try {
    parsed = new URL(rawOrigin);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }

  const normalizedOrigin = parsed.origin.toLowerCase();

  if (STATIC_ALLOWED_ORIGINS.has(normalizedOrigin)) {
    return parsed.origin;
  }

  // Same-origin match against request host
  const reqHost = (
    req.headers.get("x-forwarded-host")?.split(",")[0] ||
    req.headers.get("host") ||
    ""
  )
    .trim()
    .toLowerCase();
  if (reqHost && parsed.host.toLowerCase() === reqHost) {
    return parsed.origin;
  }

  // Configured public app domain
  const appDomain = (process.env.NEXT_PUBLIC_APP_DOMAIN || "").trim().toLowerCase();
  if (appDomain) {
    const domainOrigin = appDomain.startsWith("http")
      ? appDomain.replace(/\/+$/, "")
      : `https://${appDomain.replace(/\/+$/, "")}`;
    if (normalizedOrigin === domainOrigin) {
      return parsed.origin;
    }
  }

  // Explicit operator allowlist (comma-separated origins)
  const extraOrigins = (process.env.ALLOWED_BRIDGE_ORIGINS || "")
    .split(",")
    .map((o) => o.trim().toLowerCase().replace(/\/+$/, ""))
    .filter(Boolean);
  if (extraOrigins.includes(normalizedOrigin)) {
    return parsed.origin;
  }

  // Localhost / loopback in non-production environments only
  if (
    process.env.NODE_ENV !== "production" &&
    parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
  ) {
    return parsed.origin;
  }

  return null;
}

export async function OPTIONS(req: NextRequest) {
  const rawOrigin = (req.headers.get("origin") || "").trim();
  const allowedOrigin = resolveAllowedVaultOrigin(req);

  if (rawOrigin && !allowedOrigin) {
    return NextResponse.json(
      { success: false, error: "CORS_ORIGIN_NOT_ALLOWED" },
      { status: 403, headers: { Vary: "Origin" } }
    );
  }

  return new NextResponse(null, {
    status: 204,
    headers: {
      Allow: "GET, POST, OPTIONS",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers":
        "Content-Type, Authorization, x-pioneer-uid, x-sync-worker-secret, x-mesh-signature",
      Vary: "Origin",
      ...(allowedOrigin
        ? {
            "Access-Control-Allow-Origin": allowedOrigin,
            "Access-Control-Allow-Credentials": "true",
          }
        : {}),
    },
  });
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const rawId = (
      searchParams.get("escrowId") ||
      searchParams.get("id") ||
      ""
    ).trim();

    if (!rawId) {
      return NextResponse.json(
        { found: false, error: "Missing escrowId parameter" },
        { status: 400 }
      );
    }

    let targetEscrowId = rawId;
    const db = prisma as any;

    if (/^[0-9a-fA-F]{24}$/.test(rawId) && db?.escrowLock) {
      const dbRecord = await db.escrowLock
        .findUnique({ where: { id: rawId } })
        .catch(() => null);

      if (dbRecord?.escrowId) {
        targetEscrowId = dbRecord.escrowId;
      }
    }

    const normalizedTargetId = tryNormalizeEscrowSymbol(targetEscrowId);
    if (!normalizedTargetId) {
      return NextResponse.json(
        {
          found: false,
          error:
            "Invalid escrowId format: Soroban Symbol requires 1-32 chars matching [a-zA-Z0-9_]+.",
        },
        { status: 400 }
      );
    }
    targetEscrowId = normalizedTargetId;

    const vault: any = await bazaarVaultService.getVault(targetEscrowId).catch(() => null);

    // Always look up DB metadata (dispute status, vote tallies, original Pi paymentId/txid)
    // without fabricating or double-prefixing escrow IDs.
    let dbDoc: any = null;
    if (db?.$runCommandRaw) {
      const cleanRaw = rawId.trim();
      const prefixedCandidate = cleanRaw.startsWith("ESC_")
        ? cleanRaw
        : tryNormalizeEscrowSymbol(`ESC_${cleanRaw}`);
      const strippedCandidate = cleanRaw.startsWith("ESC_")
        ? tryNormalizeEscrowSymbol(cleanRaw.slice(4))
        : null;
      const matchCandidates = Array.from(
        new Set(
          [
            targetEscrowId,
            cleanRaw,
            prefixedCandidate,
            strippedCandidate,
          ].filter((v): v is string => Boolean(v))
        )
      );

      const rawRes: any = await db
        .$runCommandRaw({
          aggregate: "EscrowLock",
          pipeline: [
            {
              $match: {
                $or: [
                  { escrowId: { $in: matchCandidates } },
                  { txid: cleanRaw },
                  { paymentId: cleanRaw },
                ],
              },
            },
            { $limit: 1 },
            {
              $lookup: {
                from: "dispute_records",
                localField: "escrowId",
                foreignField: "escrowId",
                as: "disputeDocs",
              },
            },
          ],
          cursor: {},
        })
        .catch(() => null);

      dbDoc = rawRes?.cursor?.firstBatch?.[0] ?? null;
    }

    const dbDispute =
      Array.isArray(dbDoc?.disputeDocs) && dbDoc.disputeDocs.length > 0
        ? dbDoc.disputeDocs[0]
        : null;
    const disputePayload = dbDispute
      ? {
          id: String(dbDispute._id?.$oid || dbDispute._id || ""),
          status: String(dbDispute.status || "VOTING"),
          votesForConsumer: Number(dbDispute.votesForConsumer ?? 0),
          votesForMerchant: Number(dbDispute.votesForMerchant ?? 0),
          reason: typeof dbDispute.reason === "string" ? dbDispute.reason : "",
          selectedElders: Array.isArray(dbDispute.selectedElders)
            ? dbDispute.selectedElders
            : [],
        }
      : null;

    const resolvedIdForLifecycle = dbDoc?.escrowId || targetEscrowId;
    const lifecycleMap =
      vault || dbDoc
        ? await loadEscrowLifecycleMetaMap([
            {
              escrowId: resolvedIdForLifecycle,
              status: vault?.status || dbDoc?.status || "LOCKED",
              sorobanTxHash: dbDoc?.sorobanTxHash || null,
            },
          ])
        : new Map();
    const lifecycle = getEscrowLifecycleFromMap(
      lifecycleMap,
      resolvedIdForLifecycle
    );

    if (vault) {
      return NextResponse.json(
        {
          found: true,
          source: "ON_CHAIN",
          escrowId: targetEscrowId,
          contractId: BAZAAR_VAULT_CONTRACT_ID,
          vault: {
            ...vault,
            escrow_id: dbDoc?.escrowId || targetEscrowId,
            amount: vault.amount ? vault.amount.toString() : "0",
            expires_at: vault.expires_at ? vault.expires_at.toString() : null,
            pi_txid: dbDoc?.txid || null,
            payment_id: dbDoc?.paymentId || null,
            soroban_tx_hash: dbDoc?.sorobanTxHash || null,
            service_description: dbDoc?.serviceDescription || null,
            seller_delivery: lifecycle.sellerDelivery,
            seller_dispute_response: lifecycle.sellerDisputeResponse,
            settlement_mode:
              lifecycle.settlementMode ||
              (String(vault.status || "").toUpperCase() === "RELEASED" ||
              String(vault.status || "").toUpperCase() === "REFUNDED"
                ? "ON_CHAIN"
                : null),
            settlement_ref: lifecycle.settlementRef,
            a2u_payment_id: lifecycle.a2uPaymentId,
            a2u_txid: lifecycle.a2uTxid,
            dispute: disputePayload,
          },
        },
        { status: 200 }
      );
    }

    if (dbDoc) {
      const amountPi = Number(dbDoc.amountPi ?? dbDoc.amount ?? 0);
      const stroops = Math.round(amountPi * STROOPS_PER_PI).toString();
      const rawStatus = String(dbDoc.status || "PENDING_ONCHAIN").toUpperCase();
      const normalizedStatus =
        rawStatus === "PENDING_ONCHAIN"
          ? "PendingOnChain"
          : rawStatus === "RELEASED"
          ? "Released"
          : rawStatus === "REFUNDED"
          ? "Refunded"
          : rawStatus === "DISPUTED"
          ? "Disputed"
          : "Locked";

      const expRaw = dbDoc.timelockExpiresAt?.$date || dbDoc.timelockExpiresAt;
      const expiresUnix = expRaw
        ? Math.floor(new Date(expRaw).getTime() / 1000).toString()
        : null;

      return NextResponse.json(
        {
          found: true,
          source:
            rawStatus === "PENDING_ONCHAIN"
              ? "DATABASE_PENDING"
              : "DATABASE_LEDGER",
          escrowId: dbDoc.escrowId,
          contractId: dbDoc.contractId || BAZAAR_VAULT_CONTRACT_ID,
          vault: {
            escrow_id: dbDoc.escrowId,
            consumer: dbDoc.consumerUid || "",
            provider: dbDoc.providerId
              ? String(dbDoc.providerId?.$oid || dbDoc.providerId)
              : "",
            amount: stroops,
            status: normalizedStatus,
            protocol_version: 30,
            expires_at: expiresUnix,
            pi_txid: dbDoc.txid || null,
            payment_id: dbDoc.paymentId || null,
            soroban_tx_hash: dbDoc.sorobanTxHash || null,
            service_description: dbDoc.serviceDescription || null,
            seller_delivery: lifecycle.sellerDelivery,
            seller_dispute_response: lifecycle.sellerDisputeResponse,
            settlement_mode: lifecycle.settlementMode,
            settlement_ref: lifecycle.settlementRef,
            a2u_payment_id: lifecycle.a2uPaymentId,
            a2u_txid: lifecycle.a2uTxid,
            dispute: disputePayload,
          },
        },
        { status: 200 }
      );
    }

    return NextResponse.json(
      {
        found: false,
        escrowId: targetEscrowId,
        error: `Escrow '${targetEscrowId}' not found on ledger or database.`,
      },
      { status: 404 }
    );
  } catch (error: any) {
    console.error("[API_VAULT_GET_ERROR]:", error);
    return NextResponse.json(
      { found: false, error: error?.message || "Failed to query vault ledger" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  try {
    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON payload in request body." },
        { status: 400 }
      );
    }

    const {
      action,
      escrowId,
      consumerAddress,
      providerAddress,
      amount,
      durationSecs,
      timelockHours,
      pioneerUid,
      description,
      adminAddress,
      payoutToAddress,
      nonce,
      contractId,
      amountStroops,
      itemCategory,
      merchantCountry,
      settlementRail,
      kycAnchored,
      kycCountryCode,
      secretKey,
    } = body || {};

    if (
      secretKey !== undefined &&
      secretKey !== null &&
      String(secretKey).trim() !== ""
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

    // Reject disallowed cross-origin browser requests explicitly
    const requestOrigin = (req.headers.get("origin") || "").trim();
    if (requestOrigin && !resolveAllowedVaultOrigin(req)) {
      return NextResponse.json(
        { success: false, error: "CORS_ORIGIN_NOT_ALLOWED" },
        { status: 403, headers: { Vary: "Origin" } }
      );
    }

    // Enforce authenticated Pioneer caller (Pi Bearer/session) or verified server worker
    const authRes = await verifyEscrowCallerOrWorker(req, body);
    if (!authRes.ok) {
      return NextResponse.json(
        { success: false, error: authRes.error },
        { status: authRes.status }
      );
    }

    const normalizedAction = String(action || "").trim().toUpperCase();
    const rawEscrowId = String(escrowId || "").trim();

    if (!normalizedAction || !rawEscrowId) {
      return NextResponse.json(
        { success: false, error: "Missing action or escrowId." },
        { status: 400 }
      );
    }

    const normalizedEscrowId = tryNormalizeEscrowSymbol(rawEscrowId);
    if (!normalizedEscrowId) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Invalid escrowId: must be a valid Soroban Symbol (1-32 chars matching [a-zA-Z0-9_]+).",
        },
        { status: 400 }
      );
    }

    if (!ALLOWED_ACTIONS.has(normalizedAction)) {
      return NextResponse.json(
        { success: false, error: `Unsupported vault action: ${action}` },
        { status: 400 }
      );
    }

    const signer = resolveServerSigner();
    if (!signer) {
      return NextResponse.json(
        {
          success: false,
          error: "Server Ed25519 signing key is not configured.",
        },
        { status: 503 }
      );
    }

    const db = prisma as any;
    const requestedCallerUid = String(
      pioneerUid || req.headers.get("x-pioneer-uid") || ""
    ).trim();

    if (
      authRes.kind === "CALLER" &&
      requestedCallerUid &&
      requestedCallerUid !== authRes.caller.uid &&
      !authRes.caller.isSteward
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            "UNAUTHORIZED_CALLER_UID: Authenticated caller UID does not match pioneerUid.",
        },
        { status: 403 }
      );
    }

    const callerUid =
      authRes.kind === "CALLER" ? authRes.caller.uid : requestedCallerUid;

    const node = db?.pioneerNode
      ? await db.pioneerNode
          .findFirst({
            where: {
              OR: [
                ...(callerUid ? [{ uid: callerUid }] : []),
                ...(isValidAddress(consumerAddress)
                  ? [{ walletAddress: consumerAddress.trim() }]
                  : []),
              ],
            },
          })
          .catch(() => null)
      : null;

    const nodeStatus = String(node?.status || "").toUpperCase();
    if (
      node?.isFrozen ||
      nodeStatus === "FROZEN" ||
      nodeStatus === "SUSPENDED"
    ) {
      return NextResponse.json(
        {
          success: false,
          error: `Account/node status is ${nodeStatus || "FROZEN"}. Vault mutations are blocked.`,
        },
        { status: 403 }
      );
    }

    const dbEscrow = db?.escrowLock
      ? await db.escrowLock
          .findFirst({
            where: {
              OR: [
                { escrowId: normalizedEscrowId },
                { escrowId: String(escrowId).trim() },
              ],
            },
          })
          .catch(() => null)
      : null;

    let txResponse: any;

    switch (normalizedAction) {
      case "LOCK": {
        if (
          !isValidAddress(consumerAddress) ||
          !isValidAddress(providerAddress)
        ) {
          return NextResponse.json(
            {
              success: false,
              error:
                "Valid Stellar/Soroban consumerAddress and providerAddress are required for LOCK.",
            },
            { status: 400 }
          );
        }

        if (consumerAddress.trim() === providerAddress.trim()) {
          return NextResponse.json(
            {
              success: false,
              error: "consumerAddress and providerAddress must be distinct.",
            },
            { status: 400 }
          );
        }

        if (
          authRes.kind === "CALLER" &&
          !authRes.caller.isSteward &&
          (!authRes.caller.walletAddress ||
            authRes.caller.walletAddress !== consumerAddress.trim())
        ) {
          return NextResponse.json(
            {
              success: false,
              error:
                "UNAUTHORIZED_CALLER: Only the consumer wallet owner or a Founding Elder/Steward may lock funds.",
            },
            { status: 403 }
          );
        }

        const validAmount = parsePositiveAmount(amount);
        if (validAmount === null) {
          return NextResponse.json(
            {
              success: false,
              error: "LOCK amount must be a finite positive value (> 0).",
            },
            { status: 400 }
          );
        }

        const railDecision = evaluateCheckoutRailGuard({
          isKycAnchored:
            typeof node?.isKycAnchored === "boolean"
              ? node.isKycAnchored
              : Boolean(kycAnchored),
          kycCountryCode:
            node?.kycCountryCode ?? node?.countryCode ?? kycCountryCode ?? null,
          itemCategory: itemCategory || "GENERAL_MERCHANDISE",
          merchantCountry: merchantCountry || "KW",
        });

        const effectiveRail: "DUAL_OUSD_PI" | "NATIVE_PI_ONLY" =
          settlementRail === "DUAL_OUSD_PI" && railDecision.allowOusdSettlement
            ? "DUAL_OUSD_PI"
            : "NATIVE_PI_ONLY";

        const trimmedConsumer = consumerAddress.trim();
        const trimmedProvider = providerAddress.trim();
        const effectiveDurationSecs =
          durationSecs !== undefined && durationSecs !== null && String(durationSecs).trim() !== ""
            ? durationSecs
            : timelockHours !== undefined && Number.isFinite(Number(timelockHours)) && Number(timelockHours) > 0
              ? Math.round(Number(timelockHours) * 3600)
              : undefined;

        txResponse = await bazaarVaultService.lockFunds(
          {
            escrowId: normalizedEscrowId,
            consumerAddress: trimmedConsumer,
            providerAddress: trimmedProvider,
            amount: validAmount,
            ...(effectiveDurationSecs !== undefined
              ? { durationSecs: effectiveDurationSecs }
              : {}),
          },
          signer
        );

        const txHash = String(
          txResponse?.hash || txResponse?.txHash || ""
        ).trim();
        if (!txHash) {
          throw new Error("On-chain LOCK succeeded without a transaction hash.");
        }

        const syncResult = await syncEscrowLockRecord({
          db,
          existingRecord: dbEscrow,
          escrowId: normalizedEscrowId,
          status: "LOCKED",
          txHash,
          consumerUid: callerUid || trimmedConsumer,
          providerId: trimmedProvider,
          amountPi: computeAmountPi(validAmount),
          durationSecs,
          description,
        });

        return NextResponse.json(
          {
            success: true,
            txHash,
            status: "LOCKED",
            settlementRail: effectiveRail,
            railGuard: railDecision,
            ...syncResult,
            result: txResponse,
          },
          { status: 200 }
        );
      }

      case "RELEASE":
      case "REFUND": {
        if (consumerAddress && !isValidAddress(consumerAddress)) {
          return NextResponse.json(
            {
              success: false,
              error: "Invalid consumerAddress format.",
            },
            { status: 400 }
          );
        }

        const dbStatus = String(dbEscrow?.status || "").toUpperCase();
        if (
          dbStatus &&
          ["RELEASED", "REFUNDED", "DISPUTED"].includes(dbStatus)
        ) {
          return NextResponse.json(
            {
              success: false,
              error: `Escrow '${normalizedEscrowId}' cannot be ${normalizedAction.toLowerCase()}d while in status '${dbStatus}'.`,
            },
            { status: 409 }
          );
        }

        const liveVault = await bazaarVaultService.getVault(normalizedEscrowId);
        if (!liveVault) {
          return NextResponse.json(
            {
              success: false,
              error: `Escrow '${normalizedEscrowId}' not found on-chain.`,
            },
            { status: 404 }
          );
        }

        const onChainStatus = String(liveVault.status || "").toUpperCase();
        if (onChainStatus !== "LOCKED") {
          return NextResponse.json(
            {
              success: false,
              error: `Escrow '${normalizedEscrowId}' is in on-chain status '${liveVault.status}' (expected Locked).`,
            },
            { status: 409 }
          );
        }

        if (
          authRes.kind === "CALLER" &&
          !isBuyerOrSteward(authRes.caller, {
            dbConsumerUid: dbEscrow?.consumerUid ?? null,
            onChainConsumer: liveVault.consumer ?? null,
          })
        ) {
          return NextResponse.json(
            {
              success: false,
              error:
                "UNAUTHORIZED_CALLER: Only the escrow buyer or a Founding Elder/Steward may release or refund funds.",
            },
            { status: 403 }
          );
        }

        const expectedConsumer = String(
          liveVault.consumer ||
            (isValidAddress(dbEscrow?.consumerUid) ? dbEscrow.consumerUid : "") ||
            ""
        ).trim();
        const requestedCaller = String(
          consumerAddress || expectedConsumer || signer.publicKey()
        ).trim();

        if (
          expectedConsumer &&
          isValidAddress(expectedConsumer) &&
          requestedCaller !== expectedConsumer &&
          requestedCaller !== signer.publicKey()
        ) {
          return NextResponse.json(
            {
              success: false,
              error: "Caller address is not authorized to mutate this escrow.",
            },
            { status: 403 }
          );
        }

        if (normalizedAction === "REFUND") {
          const onChainExpiresAt = liveVault.expires_at
            ? BigInt(liveVault.expires_at)
            : 0n;
          const timelock = isTimelockActive(onChainExpiresAt);
          if (timelock.active) {
            return NextResponse.json(
              {
                success: false,
                error: `TIMELOCK_ACTIVE: On-chain escrow timelock expires at ${
                  timelock.expiresAtIso || onChainExpiresAt.toString()
                }.`,
              },
              { status: 409 }
            );
          }
        }

        txResponse =
          normalizedAction === "RELEASE"
            ? await bazaarVaultService.releaseFunds(
                normalizedEscrowId,
                requestedCaller,
                signer
              )
            : await bazaarVaultService.refundFunds(
                normalizedEscrowId,
                requestedCaller,
                signer
              );

        const txHash = String(
          txResponse?.hash || txResponse?.txHash || ""
        ).trim();
        if (!txHash) {
          throw new Error(
            `On-chain ${normalizedAction} succeeded without a transaction hash.`
          );
        }

        const nextDbStatus: "RELEASED" | "REFUNDED" =
          normalizedAction === "RELEASE" ? "RELEASED" : "REFUNDED";

        const syncResult = await syncEscrowLockRecord({
          db,
          existingRecord: dbEscrow,
          escrowId: normalizedEscrowId,
          status: nextDbStatus,
          txHash,
          consumerUid: callerUid || expectedConsumer || requestedCaller,
          providerId: String(
            liveVault.provider || dbEscrow?.providerId || "UNKNOWN_PROVIDER"
          ),
          amountPi: computeAmountPi(liveVault.amount),
          description,
        });

        return NextResponse.json(
          {
            success: true,
            txHash,
            status: nextDbStatus,
            ...syncResult,
            result: txResponse,
          },
          { status: 200 }
        );
      }

      case "DISPUTE": {
        const liveVault = await bazaarVaultService.getVault(normalizedEscrowId);
        if (!liveVault) {
          return NextResponse.json(
            {
              success: false,
              error: `Escrow '${normalizedEscrowId}' not found on-chain.`,
            },
            { status: 404 }
          );
        }

        const onChainStatus = String(liveVault.status || "").toUpperCase();
        if (onChainStatus !== "LOCKED") {
          return NextResponse.json(
            {
              success: false,
              error: `Escrow '${normalizedEscrowId}' is in on-chain status '${liveVault.status}' (expected Locked).`,
            },
            { status: 409 }
          );
        }

        if (
          authRes.kind === "CALLER" &&
          !(await isPartyOrSteward(authRes.caller, {
            dbConsumerUid: dbEscrow?.consumerUid ?? null,
            dbProviderId: dbEscrow?.providerId ?? null,
            onChainConsumer: liveVault.consumer ?? null,
            onChainProvider: liveVault.provider ?? null,
          }))
        ) {
          return NextResponse.json(
            {
              success: false,
              error:
                "UNAUTHORIZED_CALLER: Only the buyer, merchant, or a Founding Elder/Steward may open a dispute.",
            },
            { status: 403 }
          );
        }

        const claimant = String(
          consumerAddress || liveVault.consumer || signer.publicKey()
        ).trim();
        if (!isValidAddress(claimant)) {
          return NextResponse.json(
            { success: false, error: "Invalid claimant/consumer address." },
            { status: 400 }
          );
        }

        txResponse = await bazaarVaultService.disputeEscrow(
          normalizedEscrowId,
          claimant,
          signer
        );
        const txHash = String(
          txResponse?.hash || txResponse?.txHash || ""
        ).trim();
        if (!txHash) {
          throw new Error(
            "On-chain DISPUTE succeeded without a transaction hash."
          );
        }

        const syncResult = await syncEscrowLockRecord({
          db,
          existingRecord: dbEscrow,
          escrowId: normalizedEscrowId,
          status: "DISPUTED",
          txHash,
          consumerUid: callerUid || dbEscrow?.consumerUid || claimant,
          providerId: String(dbEscrow?.providerId || liveVault.provider || "UNKNOWN_PROVIDER"),
          amountPi: computeAmountPi(liveVault.amount),
          description,
        });

        // Keep DisputeRecord synchronized with DISPUTED EscrowLock
        if (db?.disputeRecord && db?.escrowLock) {
          const syncedLock = await db.escrowLock
            .findUnique({ where: { escrowId: normalizedEscrowId } })
            .catch(() => dbEscrow);
          if (syncedLock?.id) {
            await db.disputeRecord
              .upsert({
                where: { escrowId: normalizedEscrowId },
                update: {
                  status: "VOTING",
                  reason: description || "Escrow disputed via vault API",
                },
                create: {
                  escrowId: normalizedEscrowId,
                  escrowLockId: syncedLock.id,
                  initiatorUid: callerUid || syncedLock.consumerUid || claimant,
                  bondAmount: Math.max(
                    Number((computeAmountPi(liveVault.amount) * 1000 * 0.1).toFixed(2)),
                    100
                  ),
                  selectedElders: [],
                  votesForConsumer: 0,
                  votesForMerchant: 0,
                  status: "VOTING",
                  reason: description || "Escrow disputed via vault API",
                },
              })
              .catch((e: any) =>
                console.warn("[API_VAULT_DISPUTE_RECORD_SYNC_WARN]:", e?.message || e)
              );
          }
        }

        return NextResponse.json(
          {
            success: true,
            txHash,
            status: "DISPUTED",
            ...syncResult,
            result: txResponse,
          },
          { status: 200 }
        );
      }

      case "RESOLVE": {
        if (authRes.kind === "CALLER" && !authRes.caller.isSteward) {
          return NextResponse.json(
            {
              success: false,
              error:
                "UNAUTHORIZED_RESOLVER: Only a Founding Elder/Steward or verified server worker may invoke vault RESOLVE.",
            },
            { status: 403 }
          );
        }

        if (!isValidAddress(adminAddress) || !isValidAddress(payoutToAddress)) {
          return NextResponse.json(
            {
              success: false,
              error:
                "Valid adminAddress and payoutToAddress are required for RESOLVE.",
            },
            { status: 400 }
          );
        }

        const liveVault = await bazaarVaultService.getVault(normalizedEscrowId);
        if (!liveVault) {
          return NextResponse.json(
            {
              success: false,
              error: `Escrow '${normalizedEscrowId}' not found on-chain.`,
            },
            { status: 404 }
          );
        }

        txResponse = await bazaarVaultService.resolveDispute(
          {
            escrowId: normalizedEscrowId,
            adminAddress: adminAddress.trim(),
            payoutToAddress: payoutToAddress.trim(),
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
        const txHash = String(
          txResponse?.hash || txResponse?.txHash || ""
        ).trim();
        if (!txHash) {
          throw new Error(
            "On-chain RESOLVE succeeded without a transaction hash."
          );
        }

        const onChainConsumer = String(liveVault.consumer || "").trim();
        const isConsumerRefund =
          (onChainConsumer && payoutToAddress.trim() === onChainConsumer) ||
          (dbEscrow?.consumerUid &&
            isValidAddress(dbEscrow.consumerUid) &&
            payoutToAddress.trim() === String(dbEscrow.consumerUid).trim());

        const resolvedStatus: "RELEASED" | "REFUNDED" = isConsumerRefund
          ? "REFUNDED"
          : "RELEASED";

        const syncResult = await syncEscrowLockRecord({
          db,
          existingRecord: dbEscrow,
          escrowId: normalizedEscrowId,
          status: resolvedStatus,
          txHash,
          consumerUid: callerUid || dbEscrow?.consumerUid || onChainConsumer || "UNKNOWN_CONSUMER",
          providerId: String(dbEscrow?.providerId || liveVault.provider || "UNKNOWN_PROVIDER"),
          amountPi: computeAmountPi(liveVault.amount),
          description,
        });

        if (db?.disputeRecord) {
          const finalDisputeStatus = isConsumerRefund
            ? "RESOLVED_CONSUMER"
            : "RESOLVED_MERCHANT";
          await db.disputeRecord
            .updateMany({
              where: { escrowId: normalizedEscrowId },
              data: {
                status: finalDisputeStatus,
                updatedAt: new Date(),
              },
            })
            .catch((e: any) =>
              console.warn("[API_VAULT_DISPUTE_RESOLVE_SYNC_WARN]:", e?.message || e)
            );
        }

        return NextResponse.json(
          {
            success: true,
            txHash,
            status: resolvedStatus,
            ...syncResult,
            result: txResponse,
          },
          { status: 200 }
        );
      }

      default:
        return NextResponse.json(
          { success: false, error: `Unsupported vault action: ${action}` },
          { status: 400 }
        );
    }
  } catch (error: any) {
    console.error("[API_VAULT_POST_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "Vault transaction failed" },
      { status: 500 }
    );
  }
}