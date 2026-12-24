// Location: app/api/escrow/lock/route.ts
import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { NextRequest, NextResponse } from "next/server";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import prisma from "@/lib/prisma";
import { resolveServerRbacByUid } from "@/app/lib/governance/serverRbac";
import { canAccessSubSection } from "@/app/lib/governance/tierRbac";
import { verifyEscrowCallerOrWorker } from "@/lib/escrow/escrowAuth";
import { bazaarVaultService } from "@/services/bazaarVaultService";
import {
  tryNormalizeEscrowSymbol,
  resolveServerSignerSecret,
  resolveTokenContractId,
  resolveVaultContractId,
} from "@/lib/soroban-config";
import { resolveMeshNetwork } from "@/lib/pi/paymentEnv";
import { isValidSorobanAddress } from "@/lib/protocol30";

export const dynamic = "force-dynamic";

const STROOPS_PER_PI = 10_000_000;

function resolveEscrowSymbol(rawId?: unknown): string | null {
  if (rawId === undefined || rawId === null || String(rawId).trim() === "") {
    return `ESC_${Math.floor(Math.random() * 900000 + 100000)}`;
  }
  return tryNormalizeEscrowSymbol(String(rawId));
}

function parseStrictPositiveStroops(raw: unknown): bigint | null {
  if (typeof raw === "bigint") {
    return raw > 0n ? raw : null;
  }
  if (typeof raw === "number") {
    if (!Number.isSafeInteger(raw) || raw <= 0) return null;
    return BigInt(raw);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const val = BigInt(trimmed);
    return val > 0n ? val : null;
  }
  return null;
}

/**
 * Parses explicit escrow amount inputs with zero magnitude heuristics:
 *  - `amountStroops` (or `amount` with `amountUnit: "STROOPS"`): strict positive integer stroops
 *  - `amountPi` / `piAmount` / `amount` (default unit `"PI"`): decimal Pi converted via `round(pi * 10^7)`
 */
function parseExplicitEscrowAmount(body: Record<string, unknown>):
  | { ok: true; amountStroops: bigint; amountPi: number }
  | { ok: false; error: string } {
  const hasStroops =
    body.amountStroops !== undefined &&
    body.amountStroops !== null &&
    String(body.amountStroops).trim() !== "";
  const unitRaw = String(body.amountUnit ?? "").trim().toUpperCase();
  const rawPiCandidate = body.amountPi ?? body.piAmount ?? body.amount;
  const hasPiCandidate =
    rawPiCandidate !== undefined &&
    rawPiCandidate !== null &&
    String(rawPiCandidate).trim() !== "";

  if (hasStroops) {
    const stroops = parseStrictPositiveStroops(body.amountStroops);
    if (!stroops) {
      return {
        ok: false,
        error:
          "INVALID_AMOUNT_STROOPS: amountStroops must be a positive base-10 integer string or safe integer.",
      };
    }

    if (hasPiCandidate && unitRaw !== "STROOPS") {
      const piNum = Number(rawPiCandidate);
      if (!Number.isFinite(piNum) || piNum <= 0) {
        return {
          ok: false,
          error: "INVALID_AMOUNT: Supplied Pi amount must be a finite positive number.",
        };
      }
      const expectedStroops = BigInt(Math.round(piNum * STROOPS_PER_PI));
      const diff =
        stroops >= expectedStroops
          ? stroops - expectedStroops
          : expectedStroops - stroops;
      if (diff > 1n) {
        return {
          ok: false,
          error: `AMOUNT_MISMATCH: amountStroops (${stroops.toString()}) does not match Pi amount (${piNum}).`,
        };
      }
    }

    return {
      ok: true,
      amountStroops: stroops,
      amountPi: Number(stroops) / STROOPS_PER_PI,
    };
  }

  if (unitRaw === "STROOPS") {
    const stroops = parseStrictPositiveStroops(body.amount);
    if (!stroops) {
      return {
        ok: false,
        error:
          "INVALID_AMOUNT_STROOPS: When amountUnit is 'STROOPS', amount must be a positive integer.",
      };
    }
    return {
      ok: true,
      amountStroops: stroops,
      amountPi: Number(stroops) / STROOPS_PER_PI,
    };
  }

  if (unitRaw && unitRaw !== "PI") {
    return {
      ok: false,
      error: `INVALID_AMOUNT_UNIT: Unsupported amountUnit '${unitRaw}'. Expected 'PI' or 'STROOPS'.`,
    };
  }

  if (!hasPiCandidate) {
    return {
      ok: false,
      error:
        "MISSING_AMOUNT: Provide explicit amountStroops or a positive Pi amount (amountPi / amount).",
    };
  }

  const numericPi = Number(rawPiCandidate);
  if (!Number.isFinite(numericPi) || numericPi <= 0) {
    return {
      ok: false,
      error: "INVALID_AMOUNT: Pi amount must be a finite positive number.",
    };
  }

  const stroops = BigInt(Math.round(numericPi * STROOPS_PER_PI));
  if (stroops <= 0n) {
    return {
      ok: false,
      error: "INVALID_AMOUNT: Amount is smaller than 1 stroop (0.0000001 Pi).",
    };
  }

  return {
    ok: true,
    amountStroops: stroops,
    amountPi: Number(stroops) / STROOPS_PER_PI,
  };
}

async function resolveWalletAddress(
  db: any,
  candidate: unknown
): Promise<string | null> {
  const cleaned = String(candidate ?? "").trim();
  if (!cleaned) return null;
  if (isValidSorobanAddress(cleaned)) return cleaned;

  if (db?.pioneerNode) {
    const node = await db.pioneerNode
      .findFirst({
        where: { OR: [{ uid: cleaned }, { username: cleaned }] },
        select: { walletAddress: true },
      })
      .catch(() => null);
    const wallet = String(node?.walletAddress || "").trim();
    if (wallet && isValidSorobanAddress(wallet)) return wallet;
  }

  if (db?.serviceProvider) {
    const provider = /^[0-9a-fA-F]{24}$/.test(cleaned)
      ? await db.serviceProvider
          .findUnique({
            where: { id: cleaned },
            select: { providerUid: true },
          })
          .catch(() => null)
      : await db.serviceProvider
          .findFirst({
            where: { providerUid: cleaned },
            select: { providerUid: true },
          })
          .catch(() => null);
    const providerUid = String(provider?.providerUid || "").trim();
    if (providerUid) {
      if (isValidSorobanAddress(providerUid)) return providerUid;
      if (db?.pioneerNode) {
        const providerNode = await db.pioneerNode
          .findFirst({
            where: { OR: [{ uid: providerUid }, { username: providerUid }] },
            select: { walletAddress: true },
          })
          .catch(() => null);
        const wallet = String(providerNode?.walletAddress || "").trim();
        if (wallet && isValidSorobanAddress(wallet)) return wallet;
      }
    }
  }

  return null;
}

export async function POST(req: NextRequest) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  try {
    let body: any = {};
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        {
          success: false,
          error: "INVALID_JSON: Request payload is not valid JSON.",
        },
        { status: 400 }
      );
    }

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

    // 1. Authenticate caller via live Pi Bearer/session or server-to-server worker secret/HMAC
    const authRes = await verifyEscrowCallerOrWorker(req, body);
    if (!authRes.ok) {
      return NextResponse.json(
        { success: false, error: authRes.error },
        { status: authRes.status }
      );
    }

    const db = prisma as any;

    const requestedConsumerUid =
      typeof body?.consumerUid === "string" ? body.consumerUid.trim() : "";
    const requestedConsumerAddress =
      typeof body?.consumerAddress === "string"
        ? body.consumerAddress.trim()
        : "";
    const requestedConsumerFallback =
      typeof body?.consumer === "string" ? body.consumer.trim() : "";

    let verifiedConsumerUid = "";
    let consumerRaw = "";

    if (authRes.kind === "CALLER") {
      const { caller } = authRes;

      // Enforce Tier 2+ ESCROW_EXECUTE clearance using verified caller UID (never unverified headers)
      const rbacCtx = await resolveServerRbacByUid(caller.uid);
      if (!rbacCtx) {
        return NextResponse.json(
          {
            success: false,
            error: "Active Pioneer node registration is required to lock escrow.",
          },
          { status: 403 }
        );
      }

      const sectionCheck = canAccessSubSection("ESCROW_EXECUTE", {
        tier: rbacCtx.tier,
        hasRole: rbacCtx.hasRole,
        hasPassport: rbacCtx.status === "ACTIVE",
        isFrozen: rbacCtx.isFrozen,
        isFounder: rbacCtx.isFounder,
        role: rbacCtx.role,
      });

      if (!sectionCheck.allowed) {
        return NextResponse.json(
          {
            success: false,
            error:
              sectionCheck.reason ||
              `Sub-section ESCROW_EXECUTE requires ${sectionCheck.requiredTierLabel}.`,
          },
          { status: 403 }
        );
      }

      // Reject impersonation of another consumer unless caller is a Steward/Founder
      if (!caller.isSteward) {
        if (
          requestedConsumerUid &&
          requestedConsumerUid !== caller.uid &&
          requestedConsumerUid !== caller.username
        ) {
          return NextResponse.json(
            {
              success: false,
              error:
                "UNAUTHORIZED_CONSUMER: Authenticated caller UID does not match consumerUid.",
            },
            { status: 403 }
          );
        }

        if (
          requestedConsumerAddress &&
          caller.walletAddress &&
          requestedConsumerAddress !== caller.walletAddress
        ) {
          return NextResponse.json(
            {
              success: false,
              error:
                "UNAUTHORIZED_CONSUMER: consumerAddress does not match the caller's bound wallet.",
            },
            { status: 403 }
          );
        }
      }

      verifiedConsumerUid =
        caller.isSteward && requestedConsumerUid
          ? requestedConsumerUid
          : caller.uid;
      consumerRaw =
        caller.isSteward && (requestedConsumerAddress || requestedConsumerUid)
          ? requestedConsumerAddress || requestedConsumerUid
          : requestedConsumerAddress || caller.walletAddress || caller.uid;
    } else {
      // Verified server-to-server worker (SYNC_WORKER_SECRET / explicit HMAC)
      verifiedConsumerUid =
        requestedConsumerUid || requestedConsumerFallback || requestedConsumerAddress;
      consumerRaw =
        requestedConsumerAddress ||
        requestedConsumerUid ||
        requestedConsumerFallback;

      if (verifiedConsumerUid) {
        const targetNode = await resolveServerRbacByUid(verifiedConsumerUid);
        if (targetNode?.isFrozen) {
          return NextResponse.json(
            {
              success: false,
              error: `FROZEN_ACCOUNT: Consumer node '${targetNode.uid}' is frozen or suspended.`,
            },
            { status: 403 }
          );
        }
      }
    }

    const escrowId = resolveEscrowSymbol(body.escrowId);
    if (!escrowId) {
      return NextResponse.json(
        {
          success: false,
          error:
            "INVALID_ESCROW_ID: escrowId must be a valid Soroban Symbol (1-32 chars matching [a-zA-Z0-9_]+).",
        },
        { status: 400 }
      );
    }

    const providerRaw =
      body.providerAddress || body.providerId || body.providerUid || body.provider;
    const timelockHours = Number(body.timelockHours ?? 48);

    if (!consumerRaw || !providerRaw) {
      return NextResponse.json(
        {
          success: false,
          error:
            "MISSING_FIELDS: consumer and provider identifiers/addresses are required.",
          received: { escrowId, consumer: consumerRaw, provider: providerRaw },
        },
        { status: 400 }
      );
    }

    // 2. Explicit amount parsing (no magnitude heuristic between stroops and Pi)
    const parsedAmount = parseExplicitEscrowAmount(body);
    if (!parsedAmount.ok) {
      return NextResponse.json(
        { success: false, error: parsedAmount.error },
        { status: 400 }
      );
    }
    const { amountStroops, amountPi } = parsedAmount;

    // 3. Link & verify Payment.paymentId when supplied (never invent synthetic paymentIds)
    const requestedPaymentId =
      typeof body?.paymentId === "string" ? body.paymentId.trim() : "";
    let verifiedPaymentId: string | null = null;

    if (requestedPaymentId) {
      if (!db?.payment?.findUnique) {
        return NextResponse.json(
          {
            success: false,
            error: "PAYMENT_MODEL_UNAVAILABLE: Cannot verify paymentId.",
          },
          { status: 503 }
        );
      }

      const paymentRecord = await db.payment
        .findUnique({ where: { paymentId: requestedPaymentId } })
        .catch(() => null);

      if (!paymentRecord) {
        return NextResponse.json(
          {
            success: false,
            error: `VERIFIED_PAYMENT_NOT_FOUND: No completed Payment record found for paymentId '${requestedPaymentId}'.`,
          },
          { status: 404 }
        );
      }

      const paymentStatus = String(paymentRecord.status || "").toUpperCase();
      if (paymentStatus !== "COMPLETED") {
        return NextResponse.json(
          {
            success: false,
            error: `PAYMENT_NOT_COMPLETED: Payment '${requestedPaymentId}' has status '${paymentStatus}' (expected COMPLETED).`,
          },
          { status: 409 }
        );
      }

      if (
        authRes.kind === "CALLER" &&
        !authRes.caller.isSteward &&
        paymentRecord.payerUid &&
        paymentRecord.payerUid !== authRes.caller.uid
      ) {
        return NextResponse.json(
          {
            success: false,
            error:
              "PAYMENT_PAYER_MISMATCH: Supplied paymentId belongs to a different Pioneer.",
          },
          { status: 403 }
        );
      }

      const recordedAmount = Number(paymentRecord.amount ?? 0);
      if (
        Number.isFinite(recordedAmount) &&
        recordedAmount > 0 &&
        Math.abs(recordedAmount - amountPi) > 0.000001
      ) {
        return NextResponse.json(
          {
            success: false,
            error: `PAYMENT_AMOUNT_MISMATCH: Verified payment amount (${recordedAmount} Pi) does not match escrow lock amount (${amountPi} Pi).`,
          },
          { status: 409 }
        );
      }

      verifiedPaymentId = paymentRecord.paymentId;
    }

    const isSandbox =
      process.env.NEXT_PUBLIC_PI_SANDBOX === "true" ||
      process.env.NODE_ENV !== "production";
    const durationSecs = body.testDurationSecs
      ? BigInt(body.testDurationSecs)
      : body.isTest || (isSandbox && timelockHours === 0)
      ? BigInt(60)
      : BigInt(Math.max(1, Math.round(timelockHours * 3600)));

    // Host-aware Mainnet safeguard: prevent Mainnet hosts from invoking the Testnet Soroban relayer lock path
    const resolvedNetwork = resolveMeshNetwork({ req });
    const activeVaultContractId = resolveVaultContractId();
    if (resolvedNetwork === "mainnet" && !process.env.MAINNET_VAULT_CONTRACT_ID && !process.env.VAULT_MAINNET_CONTRACT_ID) {
      return NextResponse.json(
        {
          success: false,
          code: "MAINNET_NATIVE_PI_CHECKOUT_REQUIRED",
          error:
            "On Pi Mainnet, create escrows via Native Pi Checkout in /dashboard/marketplace (direct Soroban relayer locks are Testnet/Academy only until Mainnet Soroban launches).",
        },
        { status: 409 }
      );
    }

    if (!activeVaultContractId) {
      return NextResponse.json(
        {
          success: false,
          code: "VAULT_CONTRACT_NOT_CONFIGURED",
          error:
            "On-chain escrow vault contract is not configured for the active network (Mainnet isolation active; vaultContract is null).",
        },
        { status: 503 }
      );
    }

    const effectiveTokenContract = (
      (typeof body.tokenContract === "string" ? body.tokenContract.trim() : "") ||
      resolveTokenContractId()
    ).trim();
    if (!effectiveTokenContract) {
      return NextResponse.json(
        {
          success: false,
          code: "TOKEN_CONTRACT_NOT_CONFIGURED",
          error:
            "On-chain escrow token contract is not configured for the active network.",
        },
        { status: 503 }
      );
    }

    const secretKey = resolveServerSignerSecret();

    if (!secretKey || !StrKey.isValidEd25519SecretSeed(secretKey)) {
      return NextResponse.json(
        {
          success: false,
          error:
            "CONFIGURATION_ERROR: Server-side relayer secret key missing or invalid in environment.",
        },
        { status: 500 }
      );
    }

    const relayerKeypair = Keypair.fromSecret(secretKey);

    // Resolve distinct buyer & provider Soroban addresses without silently substituting the relayer/admin wallet
    const consumerAddress = await resolveWalletAddress(db, consumerRaw);
    const providerAddress = await resolveWalletAddress(db, providerRaw);

    if (!consumerAddress || !providerAddress) {
      return NextResponse.json(
        {
          success: false,
          error:
            "UNRESOLVED_WALLET_ADDRESS: Valid Stellar/Soroban addresses (G..., M..., C..., or W...) are required (or bound on PioneerNode/ServiceProvider) for both consumer and provider to keep buyer escrow funds isolated.",
        },
        { status: 400 }
      );
    }

    if (consumerAddress === providerAddress) {
      return NextResponse.json(
        {
          success: false,
          error: "Consumer and provider wallet addresses must be distinct.",
        },
        { status: 400 }
      );
    }

    console.log(
      `[ESCROW-LOCK] Submitting Soroban lock for ${escrowId} on ${activeVaultContractId}...`
    );

    // 4. Submit on-chain via BazaarVaultService
    const txResponse = await bazaarVaultService.lockFunds(
      {
        escrowId,
        tokenContract: effectiveTokenContract,
        consumerAddress,
        providerAddress,
        amount: amountStroops,
        durationSecs,
      },
      relayerKeypair
    );

    const txHash =
      String((txResponse as any).hash || (txResponse as any).txHash || "").trim() ||
      null;
    const expiresAtDate = new Date(Date.now() + Number(durationSecs) * 1000);

    // 5. Persist to MongoDB (linking only verified Payment.paymentId when present, never overwriting real Pi txid)
    let dbRecord: any = null;
    try {
      if (db?.escrowLock) {
        let validProviderId: string | undefined;

        if (/^[0-9a-fA-F]{24}$/.test(String(providerRaw))) {
          const matchedById = await db.serviceProvider
            ?.findUnique({
              where: { id: String(providerRaw) },
            })
            .catch(() => null);
          if (matchedById?.id) validProviderId = matchedById.id;
        } else if (db.serviceProvider) {
          const matched = await db.serviceProvider
            .findFirst({
              where: { providerUid: String(providerRaw) },
            })
            .catch(() => null);
          if (matched?.id) {
            validProviderId = matched.id;
          } else {
            const firstProvider = await db.serviceProvider
              .findFirst()
              .catch(() => null);
            if (firstProvider?.id) validProviderId = firstProvider.id;
          }
        }

        const priorEscrow = await db.escrowLock
          .findUnique({ where: { escrowId }, select: { txid: true } })
          .catch(() => null);
        const hasExistingPiTxid = Boolean(
          typeof priorEscrow?.txid === "string" && priorEscrow.txid.trim()
        );

        dbRecord = await db.escrowLock.upsert({
          where: { escrowId },
          update: {
            status: "LOCKED",
            amount: amountPi,
            timelockExpiresAt: expiresAtDate,
            ...(verifiedPaymentId ? { paymentId: verifiedPaymentId } : {}),
            ...(txHash ? { sorobanTxHash: txHash } : {}),
            ...(!hasExistingPiTxid && txHash ? { txid: txHash } : {}),
            contractId: activeVaultContractId,
            updatedAt: new Date(),
          },
          create: {
            escrowId,
            consumerUid: verifiedConsumerUid || consumerAddress,
            ...(validProviderId ? { providerId: validProviderId } : {}),
            amount: amountPi,
            token: "PI",
            status: "LOCKED",
            timelockExpiresAt: expiresAtDate,
            ...(verifiedPaymentId ? { paymentId: verifiedPaymentId } : {}),
            serviceDescription:
              body.description || "Project Bazaar E-Network Escrow",
            ...(txHash ? { txid: txHash, sorobanTxHash: txHash } : {}),
            contractId: activeVaultContractId,
          },
        });
      }
    } catch (dbErr: any) {
      console.warn(
        "[ESCROW-LOCK] DB save warning (on-chain lock succeeded):",
        dbErr.message
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: "Escrow successfully locked on-chain (Protocol 30).",
        escrowId,
        txHash,
        consumerAddress,
        providerAddress,
        amountStroops: amountStroops.toString(),
        amountPi: Number.isInteger(amountPi)
          ? amountPi.toFixed(2)
          : amountPi.toFixed(7).replace(/0+$/, ""),
        paymentId: verifiedPaymentId ?? dbRecord?.paymentId ?? null,
        paymentVerified: Boolean(verifiedPaymentId),
        expiresAt: expiresAtDate.toISOString(),
        durationSecs: Number(durationSecs),
        dbSynced: Boolean(dbRecord),
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("[ESCROW-LOCK-ERROR]", error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Internal Server Error during escrow locking.",
      },
      { status: 500 }
    );
  }
}
