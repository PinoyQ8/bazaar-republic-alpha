import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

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

export async function GET(_req: NextRequest) {
  try {
    const db = prisma as any;

    const rawRes: any = await db.$runCommandRaw({
      aggregate: "EscrowLock",
      pipeline: [
        { $sort: { createdAt: -1, _id: -1 } },
        { $limit: 50 },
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
            createdAt: 1,
            updatedAt: 1,
          },
        },
      ],
      cursor: {},
    }).catch(() => null);

    const rawBatch = rawRes?.cursor?.firstBatch || [];

    const formatted = rawBatch.map((doc: any) => {
      const amountPi = Number(doc.amount || 0);
      const amountMbzr = amountPi * 1000;
      const rawId = extractBsonString(doc._id, "");

      return {
        id: rawId,
        escrowId: doc.escrowId || `ESC_${rawId.slice(-6)}`,
        consumerUid: extractBsonString(doc.consumerUid, "usr_pioneer"),
        providerId: extractBsonString(doc.providerId, "usr_provider"),
        amountPi,
        amountMbzr,
        token: doc.token || "PI",
        status: doc.status || "LOCKED",
        expiresAt: extractBsonDate(doc.timelockExpiresAt),
        createdAt: extractBsonDate(doc.createdAt),
        serviceDescription: doc.serviceDescription || "E-Network Merchant Escrow Lock",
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
