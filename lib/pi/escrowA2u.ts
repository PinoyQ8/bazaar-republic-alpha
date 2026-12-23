// Location: lib/pi/escrowA2u.ts
import {
  Asset,
  Horizon,
  Keypair,
  Memo,
  Operation,
  StrKey,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { prisma } from "@/lib/prisma";
import { getMeshServerEnv, type MeshNetwork } from "@/lib/pi/paymentEnv";
import { sendA2UPayment } from "@/lib/pi/a2u";
import {
  completePiPayment,
  isPiAlreadyCompletedResponse,
} from "@/lib/pi/piPlatform";
import { checkPioneerPaymentStanding } from "@/lib/pi/settlementHook";
import {
  CANONICAL_PI_MAINNET_HORIZON_URL,
  CANONICAL_PI_MAINNET_PASSPHRASE,
  CANONICAL_PI_TESTNET_HORIZON_URL,
  CANONICAL_PI_TESTNET_PASSPHRASE,
} from "@/lib/soroban-config";
import { recordEscrowAuditLog } from "@/lib/escrow/escrowAuth";

export type EscrowA2UDirection =
  | "RELEASE_TO_SELLER"
  | "REFUND_TO_BUYER"
  | "DISPUTE_PAYOUT";

export interface EscrowA2USettlementRequest {
  escrowId: string;
  recipientCandidate: string;
  amountPi: number;
  direction: EscrowA2UDirection;
  memo?: string;
  reqHeaders?: { get(name: string): string | null } | null;
  explicitNetwork?: MeshNetwork | null;
}

export interface EscrowA2USettlementResult {
  attempted: boolean;
  ok: boolean;
  alreadyCompleted?: boolean;
  skippedReason?: string;
  stage?: "CONFIG" | "RECIPIENT" | "STANDING" | "CREATE" | "HORIZON" | "COMPLETE";
  network?: MeshNetwork;
  recipientUid?: string;
  toAddress?: string;
  paymentId?: string;
  txid?: string;
  error?: string;
}

const HEX_OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;
const STELLAR_G_ADDRESS_REGEX = /^G[A-Z2-7]{55}$/;
const PI_MIN_BASE_FEE_STROOPS = 100_000;

function isEscrowA2UEnabled(): boolean {
  return String(process.env.ENABLE_ESCROW_A2U_PAYOUT || "")
    .trim()
    .toLowerCase() === "true";
}

function resolveOutgoingWalletSeed(network: MeshNetwork): string {
  if (network === "mainnet") {
    return String(process.env.PI_MAINNET_OUTGOING_WALLET_SEED || "").trim();
  }
  return String(
    process.env.PI_TESTNET_OUTGOING_WALLET_SEED ||
      process.env.PI_APP_WALLET_SEED ||
      ""
  ).trim();
}

function resolveA2UHorizonTarget(network: MeshNetwork): {
  horizonUrl: string;
  networkPassphrase: string;
} {
  if (network === "mainnet") {
    const configured = String(
      process.env.PI_MAINNET_HORIZON_URL ||
        process.env.MAINNET_SOROBAN_RPC_URL ||
        ""
    ).trim();
    const safeUrl =
      configured && !/testnet|stellar\.org|sorobanrpc\.com/i.test(configured)
        ? configured
        : CANONICAL_PI_MAINNET_HORIZON_URL;
    return {
      horizonUrl: safeUrl,
      networkPassphrase:
        String(process.env.MAINNET_NETWORK_PASSPHRASE || "").trim() ||
        CANONICAL_PI_MAINNET_PASSPHRASE,
    };
  }

  const configured = String(
    process.env.PI_TESTNET_HORIZON_URL || process.env.PI_HORIZON_URL || ""
  ).trim();
  const safeUrl =
    configured && !/stellar\.org|mainnet/i.test(configured)
      ? configured
      : CANONICAL_PI_TESTNET_HORIZON_URL;
  return {
    horizonUrl: safeUrl,
    networkPassphrase:
      String(process.env.TESTNET_NETWORK_PASSPHRASE || "").trim() ||
      CANONICAL_PI_TESTNET_PASSPHRASE,
  };
}

/**
 * Resolves a Seller ServiceProvider ObjectId, username, walletAddress, or Pioneer UID
 * into a canonical Pi Platform `uid` eligible for A2U payment creation.
 */
export async function resolveRecipientPiUid(
  candidate?: string | null
): Promise<string | null> {
  const cleaned = String(candidate || "").trim();
  if (!cleaned) return null;

  const db = prisma as any;

  // 1. If ServiceProvider ObjectId, resolve its linked providerUid first
  if (HEX_OBJECT_ID_REGEX.test(cleaned) && db?.serviceProvider?.findUnique) {
    const provider = await db.serviceProvider
      .findUnique({
        where: { id: cleaned },
        select: { providerUid: true },
      })
      .catch(() => null);
    if (provider?.providerUid && String(provider.providerUid).trim()) {
      return resolveRecipientPiUid(String(provider.providerUid).trim());
    }
  }

  // 2. Look up canonical PioneerNode uid (supports uid, username, or Stellar walletAddress)
  if (db?.pioneerNode?.findFirst) {
    const node = await db.pioneerNode
      .findFirst({
        where: {
          OR: [
            { uid: cleaned },
            { username: cleaned },
            { walletAddress: cleaned },
          ],
        },
        select: { uid: true },
      })
      .catch(() => null);
    if (node?.uid && String(node.uid).trim()) {
      return String(node.uid).trim();
    }
  }

  // Raw Stellar G... public keys cannot be passed as Pi Platform user_uid directly
  if (STELLAR_G_ADDRESS_REGEX.test(cleaned) || HEX_OBJECT_ID_REGEX.test(cleaned)) {
    return null;
  }

  return cleaned;
}

async function findExistingCompletedA2U(
  escrowId: string
): Promise<{ paymentId: string; txid: string; recipientUid?: string } | null> {
  const db = prisma as any;
  if (!db?.auditLog?.findMany) return null;

  const rows: Array<{ payload?: unknown }> = await db.auditLog
    .findMany({
      where: { action: "A2U_ESCROW_PAYOUT_COMPLETED" },
      orderBy: { createdAt: "desc" },
      take: 150,
      select: { payload: true },
    })
    .catch(() => []);

  const targetUpper = escrowId.trim().toUpperCase();
  for (const row of rows) {
    let parsed: Record<string, unknown> | null = null;
    if (typeof row.payload === "string") {
      try {
        parsed = JSON.parse(row.payload);
      } catch {
        parsed = null;
      }
    } else if (row.payload && typeof row.payload === "object") {
      parsed = row.payload as Record<string, unknown>;
    }
    if (!parsed) continue;
    const rowEscrow = String(parsed.escrowId || "")
      .trim()
      .toUpperCase();
    if (rowEscrow !== targetUpper) continue;

    const paymentId = String(parsed.a2uPaymentId || parsed.paymentId || "").trim();
    const txid = String(parsed.a2uTxid || parsed.txid || "").trim();
    if (paymentId && txid) {
      return {
        paymentId,
        txid,
        recipientUid:
          typeof parsed.recipientUid === "string" ? parsed.recipientUid : undefined,
      };
    }
  }

  return null;
}

/**
 * Executes an idempotent, feature-gated 3-step Pi Platform A2U settlement:
 *   1. POST /v2/payments (creates A2U payment, receives `identifier` + `to_address`)
 *   2. Submit signed native Pi payment on Pi Horizon with `Memo.text(paymentId)`
 *   3. POST /v2/payments/:paymentId/complete with `{ txid }`
 *
 * Fails closed / non-destructively when `ENABLE_ESCROW_A2U_PAYOUT !== "true"` or when
 * the network-specific outgoing wallet seed is not configured.
 */
export async function executeEscrowA2USettlement(
  req: EscrowA2USettlementRequest
): Promise<EscrowA2USettlementResult> {
  if (!isEscrowA2UEnabled()) {
    return {
      attempted: false,
      ok: false,
      skippedReason: "ENABLE_ESCROW_A2U_PAYOUT_NOT_TRUE",
    };
  }

  const cleanEscrowId = String(req.escrowId || "").trim();
  const amountPi = Number(req.amountPi);
  if (!cleanEscrowId || !Number.isFinite(amountPi) || amountPi <= 0) {
    return {
      attempted: false,
      ok: false,
      stage: "CONFIG",
      skippedReason: "INVALID_ESCROW_OR_AMOUNT",
    };
  }

  let env;
  try {
    env = getMeshServerEnv({
      req: req.reqHeaders ? { headers: req.reqHeaders } : null,
      explicitNetwork: req.explicitNetwork ?? null,
      requireApiKey: true,
    });
  } catch (err: unknown) {
    return {
      attempted: false,
      ok: false,
      stage: "CONFIG",
      skippedReason:
        err instanceof Error ? err.message : "PI_API_KEY_NOT_CONFIGURED",
    };
  }

  const outgoingSeed = resolveOutgoingWalletSeed(env.network);
  if (!outgoingSeed || !StrKey.isValidEd25519SecretSeed(outgoingSeed)) {
    return {
      attempted: false,
      ok: false,
      stage: "CONFIG",
      network: env.network,
      skippedReason:
        env.network === "mainnet"
          ? "PI_MAINNET_OUTGOING_WALLET_SEED_NOT_CONFIGURED"
          : "PI_TESTNET_OUTGOING_WALLET_SEED_NOT_CONFIGURED",
    };
  }

  // 0. Idempotency guard: never dispatch duplicate A2U payout for the same escrow
  const prior = await findExistingCompletedA2U(cleanEscrowId);
  if (prior) {
    return {
      attempted: true,
      ok: true,
      alreadyCompleted: true,
      network: env.network,
      recipientUid: prior.recipientUid,
      paymentId: prior.paymentId,
      txid: prior.txid,
    };
  }

  // 1. Resolve canonical recipient Pi UID & verify standing
  const recipientUid = await resolveRecipientPiUid(req.recipientCandidate);
  if (!recipientUid) {
    return {
      attempted: true,
      ok: false,
      stage: "RECIPIENT",
      network: env.network,
      error: `UNRESOLVED_RECIPIENT_PI_UID: Could not map '${req.recipientCandidate}' to a Pi Platform user UID.`,
    };
  }

  const standing = await checkPioneerPaymentStanding(recipientUid);
  if (!standing.allowed || standing.nodeFrozen) {
    return {
      attempted: true,
      ok: false,
      stage: "STANDING",
      network: env.network,
      recipientUid,
      error:
        "RECIPIENT_FROZEN_OR_SANCTIONED: A2U payout blocked for frozen/quarantined Pioneer.",
    };
  }

  const normalizedAmount = Number(amountPi.toFixed(7));
  const safeMemo = (
    req.memo || `Bazaar Escrow ${cleanEscrowId} (${req.direction})`
  ).slice(0, 120);

  // 2. Step A — Create A2U payment on Pi Platform
  const created = await sendA2UPayment({
    uid: recipientUid,
    amount: normalizedAmount,
    memo: safeMemo,
    network: env.network,
    metadata: {
      escrowId: cleanEscrowId,
      direction: req.direction,
      asset: "PI",
      network: env.network,
    },
  });

  const paymentObj = (created.payment?.payment || created.payment || {}) as Record<
    string,
    unknown
  >;
  const paymentId = String(paymentObj.identifier || "").trim();
  const toAddress = String(paymentObj.to_address || "").trim();

  if (!created.success || !paymentId || !STELLAR_G_ADDRESS_REGEX.test(toAddress)) {
    const errMsg =
      created.error ||
      "Pi Platform A2U create did not return a valid identifier and destination address.";
    await recordEscrowAuditLog({
      action: "A2U_ESCROW_PAYOUT_FAILED",
      nodeId: recipientUid,
      payload: {
        escrowId: cleanEscrowId,
        direction: req.direction,
        stage: "CREATE",
        network: env.network,
        amountPi: normalizedAmount,
        error: errMsg,
        failedAt: new Date().toISOString(),
      },
    });
    return {
      attempted: true,
      ok: false,
      stage: "CREATE",
      network: env.network,
      recipientUid,
      paymentId: paymentId || undefined,
      error: errMsg,
    };
  }

  // 3. Step B — Sign and submit native Pi Horizon transaction with Memo.text(paymentId)
  let txid = "";
  try {
    const { horizonUrl, networkPassphrase } = resolveA2UHorizonTarget(env.network);
    const server = new Horizon.Server(horizonUrl, {
      allowHttp: horizonUrl.startsWith("http://"),
    });
    const signer = Keypair.fromSecret(outgoingSeed);
    const sourceAccount = await server.loadAccount(signer.publicKey());

    let feeStroops = PI_MIN_BASE_FEE_STROOPS;
    try {
      const fetchedFee = await server.fetchBaseFee();
      if (Number.isFinite(fetchedFee) && fetchedFee > feeStroops) {
        feeStroops = fetchedFee;
      }
    } catch {
      // Keep PI_MIN_BASE_FEE_STROOPS fallback
    }

    const tx = new TransactionBuilder(sourceAccount, {
      fee: String(feeStroops),
      networkPassphrase,
    })
      .addOperation(
        Operation.payment({
          destination: toAddress,
          asset: Asset.native(),
          amount: normalizedAmount.toFixed(7),
        })
      )
      .addMemo(Memo.text(paymentId))
      .setTimeout(60)
      .build();

    tx.sign(signer);
    const submitRes: any = await server.submitTransaction(tx);
    txid = String(submitRes?.hash || "").trim();
    if (!txid) {
      throw new Error("PI_HORIZON_SUBMIT_NO_TXID");
    }
  } catch (horizonErr: unknown) {
    const errMsg =
      horizonErr instanceof Error
        ? horizonErr.message
        : "Horizon A2U transaction submission failed.";
    await recordEscrowAuditLog({
      action: "A2U_ESCROW_PAYOUT_FAILED",
      nodeId: recipientUid,
      payload: {
        escrowId: cleanEscrowId,
        direction: req.direction,
        stage: "HORIZON",
        network: env.network,
        a2uPaymentId: paymentId,
        toAddress,
        amountPi: normalizedAmount,
        error: errMsg,
        failedAt: new Date().toISOString(),
      },
    });
    return {
      attempted: true,
      ok: false,
      stage: "HORIZON",
      network: env.network,
      recipientUid,
      toAddress,
      paymentId,
      error: errMsg,
    };
  }

  // 4. Step C — Complete A2U payment on Pi Platform
  const completed = await completePiPayment(env, paymentId, txid);
  if (!completed.ok && !isPiAlreadyCompletedResponse(completed)) {
    const errMsg =
      typeof completed.data?.error === "string"
        ? completed.data.error
        : typeof completed.data?.message === "string"
          ? completed.data.message
          : `Pi Platform A2U complete failed (HTTP ${completed.status}).`;
    await recordEscrowAuditLog({
      action: "A2U_ESCROW_PAYOUT_FAILED",
      nodeId: recipientUid,
      payload: {
        escrowId: cleanEscrowId,
        direction: req.direction,
        stage: "COMPLETE",
        network: env.network,
        a2uPaymentId: paymentId,
        a2uTxid: txid,
        toAddress,
        amountPi: normalizedAmount,
        error: errMsg,
        failedAt: new Date().toISOString(),
      },
    });
    return {
      attempted: true,
      ok: false,
      stage: "COMPLETE",
      network: env.network,
      recipientUid,
      toAddress,
      paymentId,
      txid,
      error: errMsg,
    };
  }

  // 5. Persist idempotent MeshLedger + AuditLog records
  const db = prisma as any;
  if (db?.meshLedger?.create) {
    try {
      const existingLedger = await db.meshLedger
        .findFirst?.({
          where: { OR: [{ txHash: txid }, { txSignature: paymentId }] },
        })
        .catch(() => null);
      if (!existingLedger) {
        await db.meshLedger.create({
          data: {
            txSignature: paymentId,
            txHash: txid,
            txType: "SERVICE_SETTLEMENT",
            fromUid: "APP_TREASURY",
            toUid: recipientUid,
            piAmount: normalizedAmount,
            amount: normalizedAmount,
            status: "COMPLETED",
            description: `[${env.realm}/${env.network}] A2U ${req.direction} (${cleanEscrowId})`,
          },
        });
      }
    } catch (ledgerErr) {
      console.warn("[ESCROW_A2U_LEDGER_WARN]", ledgerErr);
    }
  }

  await recordEscrowAuditLog({
    action: "A2U_ESCROW_PAYOUT_COMPLETED",
    nodeId: recipientUid,
    payload: {
      escrowId: cleanEscrowId,
      direction: req.direction,
      recipientUid,
      toAddress,
      a2uPaymentId: paymentId,
      a2uTxid: txid,
      amountPi: normalizedAmount,
      asset: "PI",
      settlementMode: "A2U",
      network: env.network,
      completedAt: new Date().toISOString(),
    },
  });

  return {
    attempted: true,
    ok: true,
    network: env.network,
    recipientUid,
    toAddress,
    paymentId,
    txid,
  };
}
