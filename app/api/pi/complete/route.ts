import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getMeshServerEnv } from "@/lib/pi/paymentEnv";
import {
  completePiPayment,
  isPiAlreadyCompletedResponse,
} from "@/lib/pi/piPlatform";
import { checkPioneerPaymentStanding } from "@/lib/pi/settlementHook";

export const dynamic = "force-dynamic";

const PI_COMPLETE_DB_TIMEOUT_MS = 3000;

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

async function settleIdempotently(params: {
  txid: string;
  amount: number;
  requestedUid: string;
  piUserUid?: string;
}) {
  const { txid, amount, requestedUid, piUserUid } = params;
  const db = prisma as any;
  const existingLog = db.ledgerLog
    ? await withDbTimeout<any>(
        db.ledgerLog.findFirst({ where: { txHash: txid } }),
        "ledgerLog_findFirst"
      ).catch(() => null)
    : null;

  const lookupUid = requestedUid || existingLog?.uid || piUserUid || "";
  let updatedNode: any = null;
  let idempotentReplay = Boolean(existingLog);

  try {
    if (!existingLog) {
      await withDbTimeout(
        db.$transaction(async (tx: any) => {
          if (tx.ledgerLog) {
            await tx.ledgerLog.create({
              data: {
                uid: lookupUid || "UNKNOWN_PIONEER",
                amount: String(amount),
                asset: "PI",
                txHash: txid,
                status: "COMPLETED",
              },
            });
          }

          if (lookupUid && Number.isFinite(amount) && amount > 0 && tx.pioneerNode) {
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
    } else if (lookupUid && lookupUid !== "UNKNOWN_PIONEER" && db.pioneerNode) {
      updatedNode = await withDbTimeout(
        db.pioneerNode.findUnique({ where: { uid: lookupUid } }),
        "pioneerNode_findUnique"
      );
    }
  } catch (dbErr: any) {
    console.warn("[PI-COMPLETE DB WARN]", dbErr?.message || dbErr);
  }

  return { idempotentReplay, updatedNode };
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

    const db = prisma as any;

    // 1. Enforce PioneerNode.isFrozen standing check before completing payment
    if (requestedUid) {
      const standing = await checkPioneerPaymentStanding(requestedUid);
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

    // 2. Short-circuit known txid replays before hitting Pi Platform (bounded timeout)
    const existingLog = db.ledgerLog
      ? await withDbTimeout<any>(
          db.ledgerLog.findFirst({ where: { txHash: txid } }),
          "ledgerLog_precheck"
        ).catch(() => null)
      : null;

    if (existingLog) {
      const settled = await settleIdempotently({
        txid,
        amount: Number(existingLog.amount ?? 0),
        requestedUid,
      });
      return NextResponse.json({
        success: true,
        asset: "PI",
        paymentId,
        txid,
        idempotentReplay: true,
        telemetry: settled.updatedNode
          ? {
              pioneerUid: settled.updatedNode.uid,
              stakedPi: settled.updatedNode.stakedPi,
              mbzrBalance: settled.updatedNode.mbzrBalance,
              mintedPiTotal: settled.updatedNode.mintedPiTotal,
            }
          : undefined,
      });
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

    console.log(
      `[PI-COMPLETE] Completing payment ${paymentId} (${env.network}) with txid ${txid}...`
    );

    const piRes = await completePiPayment(env, paymentId, txid);
    const data = piRes.data as any;
    if (!piRes.ok) {
      const alreadyCompleted = isPiAlreadyCompletedResponse(piRes);

      if (alreadyCompleted) {
        const paymentObj = data.payment;
        const settled = await settleIdempotently({
          txid: paymentObj?.transaction?.txid || txid,
          amount: Number(paymentObj?.amount ?? 0),
          requestedUid,
          piUserUid: String(paymentObj?.user_uid || "").trim(),
        });

        return NextResponse.json({
          success: true,
          asset: "PI",
          paymentId,
          txid: paymentObj?.transaction?.txid || txid,
          idempotentReplay: true,
          payment: paymentObj,
          telemetry: settled.updatedNode
            ? {
                pioneerUid: settled.updatedNode.uid,
                stakedPi: settled.updatedNode.stakedPi,
                mbzrBalance: settled.updatedNode.mbzrBalance,
                mintedPiTotal: settled.updatedNode.mintedPiTotal,
              }
            : undefined,
        });
      }

      console.error("[PI-COMPLETE REJECTED]", piRes.status, data);
      return NextResponse.json(
        {
          success: false,
          error: data?.message || "Pi Platform rejected payment completion.",
          details: data,
        },
        { status: piRes.status }
      );
    }

    const verifiedAmount = Number(data?.amount ?? 0);
    const settled = await settleIdempotently({
      txid,
      amount: verifiedAmount,
      requestedUid,
      piUserUid: String(data?.user_uid || "").trim(),
    });

    return NextResponse.json({
      success: true,
      asset: "PI",
      paymentId,
      txid,
      idempotentReplay: settled.idempotentReplay,
      payment: data,
      telemetry: settled.updatedNode
        ? {
            pioneerUid: settled.updatedNode.uid,
            stakedPi: settled.updatedNode.stakedPi,
            mbzrBalance: settled.updatedNode.mbzrBalance,
            mintedPiTotal: settled.updatedNode.mintedPiTotal,
          }
        : undefined,
    });
  } catch (err: any) {
    console.error("[PI-COMPLETE CRASH]", err);
    return NextResponse.json(
      { success: false, error: err?.message || "Internal error completing Pi payment." },
      { status: 500 }
    );
  }
}
