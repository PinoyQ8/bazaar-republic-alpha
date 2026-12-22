import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getMeshServerEnv } from "@/lib/pi/paymentEnv";
import {
  completePiPayment,
  extractCompletedPiPayment,
  fetchAndAssertPiPaymentNetwork,
  isPiAlreadyCompletedResponse,
  resolveUpstreamHttpStatus,
  validateInspectedPiPayment,
} from "@/lib/pi/piPlatform";
import { checkPioneerPaymentStanding } from "@/lib/pi/settlementHook";

export const dynamic = "force-dynamic";

const PI_COMPLETE_DB_TIMEOUT_MS = 3500;

async function withDbTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`DB_TIMEOUT:${label} (${PI_COMPLETE_DB_TIMEOUT_MS}ms)`)),
          PI_COMPLETE_DB_TIMEOUT_MS
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function isUniqueConstraintError(err: unknown): boolean {
  const e = err as { code?: string; message?: string };
  return (
    e?.code === "P2002" ||
    /unique constraint|duplicate key|E11000/i.test(String(e?.message || ""))
  );
}

/**
 * Atomically records a confirmed Pi payment and increments `PioneerNode.stakedPi`
 * at most once per `(paymentId, txid)` using `Payment`'s unique indexes (`paymentId`, `txid`).
 * Throws on non-idempotent DB failures so callers never receive a false 200.
 */
async function settleIdempotently(params: {
  paymentId: string;
  txid: string;
  amount: number;
  requestedUid: string;
  piUserUid?: string;
  network: string;
  realm: string;
}) {
  const { paymentId, txid, amount, requestedUid, piUserUid, network, realm } = params;
  const db = prisma;
  const merchantUid = process.env.PI_MERCHANT_UID?.trim() || "bazaar_merchant";

  const existingPayment = await withDbTimeout<any>(
    db.payment.findFirst({
      where: { OR: [{ paymentId }, { txid }] },
    }),
    "payment_idempotency_precheck"
  );

  if (existingPayment) {
    if (existingPayment.paymentId !== paymentId || existingPayment.txid !== txid) {
      const conflictErr = new Error(
        `Payment/txid conflict: existing record belongs to paymentId=${existingPayment.paymentId}.`
      ) as Error & { status?: number };
      conflictErr.status = 409;
      throw conflictErr;
    }

    const lookupUid = piUserUid || requestedUid || existingPayment.payerUid || "";
    const updatedNode =
      lookupUid && lookupUid !== "UNKNOWN_PIONEER"
        ? await withDbTimeout<any>(
            db.pioneerNode.findUnique({ where: { uid: lookupUid } }),
            "pioneerNode_findUnique"
          )
        : null;

    return { idempotentReplay: true, updatedNode };
  }

  const lookupUid = piUserUid || requestedUid || "";

  try {
    let updatedNode: any = null;
    let idempotentReplay = false;

    await withDbTimeout(
      db.$transaction(async (tx: any) => {
        const existingInTx = await tx.payment.findFirst({
          where: { OR: [{ paymentId }, { txid }] },
        });

        if (existingInTx) {
          if (existingInTx.paymentId !== paymentId || existingInTx.txid !== txid) {
            const conflictErr = new Error(
              `Payment/txid conflict: existing record belongs to paymentId=${existingInTx.paymentId}.`
            ) as Error & { status?: number };
            conflictErr.status = 409;
            throw conflictErr;
          }

          idempotentReplay = true;
          if (lookupUid && lookupUid !== "UNKNOWN_PIONEER") {
            updatedNode = await tx.pioneerNode.findUnique({
              where: { uid: lookupUid },
            });
          }
          return;
        }

        // Insert Payment first: unique constraints on paymentId + txid guarantee
        // concurrent retries fail with P2002 before stakedPi can be incremented twice.
        await tx.payment.create({
          data: {
            paymentId,
            txid,
            payerUid: lookupUid || "UNKNOWN_PIONEER",
            merchantUid,
            amount,
            status: "COMPLETED",
          },
        });

        const existingLedger = await tx.meshLedger.findFirst({
          where: { OR: [{ txSignature: txid }, { txHash: txid }] },
          select: { id: true },
        });
        if (!existingLedger) {
          await tx.meshLedger.create({
            data: {
              txSignature: txid,
              txHash: txid,
              txType: "SERVICE_SETTLEMENT",
              fromUid: lookupUid || null,
              toUid: merchantUid,
              piAmount: amount,
              amount,
              status: "CONFIRMED",
              description: `[${realm}/${network}] Pi payment ${paymentId} settled`,
            },
          });
        }

        if (lookupUid && Number.isFinite(amount) && amount > 0) {
          const targetNode = await tx.pioneerNode.findUnique({
            where: { uid: lookupUid },
          });
          if (targetNode) {
            updatedNode = await tx.pioneerNode.update({
              where: { uid: lookupUid },
              data: {
                stakedPi: { increment: amount },
                lastActivityTimestamp: new Date(),
              },
            });
          } else {
            console.warn(
              `[PI-COMPLETE] PioneerNode [${lookupUid}] not found; stakedPi not incremented.`
            );
          }
        }
      }),
      "pi_complete_tx"
    );

    return { idempotentReplay, updatedNode };
  } catch (dbErr: unknown) {
    if (isUniqueConstraintError(dbErr)) {
      const racedPayment = await withDbTimeout<any>(
        db.payment.findFirst({
          where: { OR: [{ paymentId }, { txid }] },
        }),
        "payment_race_lookup"
      );

      if (
        racedPayment &&
        racedPayment.paymentId === paymentId &&
        racedPayment.txid === txid
      ) {
        const replayUid = lookupUid || racedPayment.payerUid || "";
        const updatedNode =
          replayUid && replayUid !== "UNKNOWN_PIONEER"
            ? await withDbTimeout<any>(
                db.pioneerNode.findUnique({ where: { uid: replayUid } }),
                "pioneerNode_race_findUnique"
              )
            : null;
        return { idempotentReplay: true, updatedNode };
      }
    }

    throw dbErr;
  }
}

export async function POST(req: NextRequest) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  try {
    const body = await req.json().catch(() => null);
    const paymentId =
      typeof body?.paymentId === "string" ? body.paymentId.trim() : "";
    const txid = typeof body?.txid === "string" ? body.txid.trim() : "";
    const requestedUid =
      typeof (body?.uid ?? body?.pioneerUid) === "string"
        ? String(body.uid ?? body.pioneerUid).trim()
        : "";

    if (!paymentId || !txid) {
      return NextResponse.json(
        { success: false, error: "Both paymentId and txid are required." },
        { status: 400 }
      );
    }

    const env = getMeshServerEnv({ requireApiKey: false, req });
    if (!env.piApiKey) {
      return NextResponse.json(
        {
          success: false,
          code: "PI_API_KEY_NOT_CONFIGURED",
          error: `Missing server Pi API key for ${env.network.toUpperCase()} (${
            env.network === "mainnet"
              ? "PI_MAINNET_API_KEY"
              : "PI_TESTNET_API_KEY"
          }).`,
        },
        { status: 503 }
      );
    }

    // 1. Phase 1 inspection: verify payment exists, matches network, is not cancelled, and has valid amount
    const inspectRes = await fetchAndAssertPiPaymentNetwork(env, paymentId);
    if (!inspectRes.ok || !inspectRes.payment) {
      console.error("[PI-COMPLETE INSPECT FAILED]", inspectRes.status, inspectRes.error);
      return NextResponse.json(
        {
          success: false,
          network: env.network,
          realm: env.realm,
          error: inspectRes.error || "Failed to inspect payment with Pi Platform.",
        },
        { status: resolveUpstreamHttpStatus(inspectRes.status) }
      );
    }

    const paymentValidation = validateInspectedPiPayment(inspectRes.payment);
    if (!paymentValidation.ok) {
      return NextResponse.json(
        {
          success: false,
          network: env.network,
          realm: env.realm,
          error: paymentValidation.error,
        },
        { status: paymentValidation.status }
      );
    }

    const inspectedTxid =
      typeof inspectRes.payment.transaction?.txid === "string"
        ? inspectRes.payment.transaction.txid.trim()
        : "";
    if (inspectedTxid && inspectedTxid !== txid) {
      return NextResponse.json(
        {
          success: false,
          network: env.network,
          realm: env.realm,
          error: "Provided txid does not match Pi Platform payment transaction.",
        },
        { status: 409 }
      );
    }

    const piUserUid =
      typeof inspectRes.payment.user_uid === "string" &&
      inspectRes.payment.user_uid.trim()
        ? inspectRes.payment.user_uid.trim()
        : "";
    const authoritativeUid = piUserUid || requestedUid;

    // 2. Enforce PioneerNode standing check using authoritative Pi UID before completing payment
    if (authoritativeUid) {
      const standing = await checkPioneerPaymentStanding(authoritativeUid);
      if (!standing.allowed || standing.nodeFrozen) {
        return NextResponse.json(
          {
            success: false,
            nodeFrozen: true,
            error: "Payment completion blocked: Pioneer node is frozen or sanctioned.",
            reason: standing.reason,
          },
          { status: 403 }
        );
      }
    }

    // 3. Complete payment with Pi Platform (or handle already-completed replay)
    let piAlreadyCompleted = Boolean(inspectRes.payment.status?.developer_completed);
    let completedPayment: Record<string, unknown> =
      inspectRes.payment as Record<string, unknown>;

    if (!piAlreadyCompleted) {
      console.log(
        `[PI-COMPLETE] Completing payment ${paymentId} (${env.network}) with txid ${txid}...`
      );
      const piRes = await completePiPayment(env, paymentId, txid);
      if (!piRes.ok) {
        if (isPiAlreadyCompletedResponse(piRes)) {
          piAlreadyCompleted = true;
          completedPayment = extractCompletedPiPayment(
            piRes.data,
            inspectRes.payment
          );
        } else {
          console.error("[PI-COMPLETE REJECTED]", piRes.status);
          return NextResponse.json(
            {
              success: false,
              network: env.network,
              realm: env.realm,
              error:
                (typeof piRes.data?.message === "string" && piRes.data.message) ||
                (typeof piRes.data?.error === "string" && piRes.data.error) ||
                "Pi Platform rejected payment completion.",
              details: piRes.data,
            },
            { status: resolveUpstreamHttpStatus(piRes.status) }
          );
        }
      } else {
        completedPayment = extractCompletedPiPayment(
          piRes.data,
          inspectRes.payment
        );
      }
    }

    const completedAmount = Number(completedPayment?.amount);
    const verifiedAmount =
      Number.isFinite(completedAmount) && completedAmount > 0
        ? completedAmount
        : paymentValidation.amount;
    const completedTxid =
      (typeof (completedPayment?.transaction as { txid?: unknown } | undefined)
        ?.txid === "string" &&
      String(
        (completedPayment.transaction as { txid?: string }).txid
      ).trim()) ||
      txid;
    const completedUid =
      (typeof completedPayment?.user_uid === "string" &&
        completedPayment.user_uid.trim()) ||
      piUserUid;

    // 4. Persist payment & increment stakedPi atomically; surface DB errors instead of swallowing them
    let settled: { idempotentReplay: boolean; updatedNode: any };
    try {
      settled = await settleIdempotently({
        paymentId,
        txid: completedTxid,
        amount: verifiedAmount,
        requestedUid,
        piUserUid: completedUid,
        network: env.network,
        realm: env.realm,
      });
    } catch (dbErr: unknown) {
      const errWithStatus = dbErr as { status?: number; message?: string };
      const status =
        typeof errWithStatus?.status === "number" ? errWithStatus.status : 502;
      const detail =
        dbErr instanceof Error ? dbErr.message : "Database persistence error.";
      console.error("[PI-COMPLETE DB PERSISTENCE FAILED]", detail);
      return NextResponse.json(
        {
          success: false,
          network: env.network,
          realm: env.realm,
          paymentId,
          txid: completedTxid,
          error:
            status === 409
              ? detail
              : "Payment completed with Pi Platform, but local ledger/balance persistence failed.",
          details: detail,
        },
        { status }
      );
    }

    return NextResponse.json({
      success: true,
      asset: "PI",
      paymentId,
      txid: completedTxid,
      idempotentReplay: piAlreadyCompleted || settled.idempotentReplay,
      payment: completedPayment,
      telemetry: settled.updatedNode
        ? {
            pioneerUid: settled.updatedNode.uid,
            stakedPi: settled.updatedNode.stakedPi,
            mbzrBalance: settled.updatedNode.mbzrBalance,
            mintedPiTotal: settled.updatedNode.mintedPiTotal,
          }
        : undefined,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Internal error completing Pi payment.";
    console.error("[PI-COMPLETE CRASH]", message);
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}
