// Location: app/api/pos/auth/pin/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  checkPinRateLimit,
  clearPinFailures,
  getClientRateLimitKey,
  isValidPinFormat,
  recordPinFailure,
  setPosStaffCookie,
  toStaffSession,
  verifyStaffPin,
} from "@/lib/pos/staff-auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const pin = typeof body?.pin === "string" ? body.pin.trim() : "";
    const staffId =
      typeof body?.staffId === "string" && body.staffId.trim()
        ? body.staffId.trim()
        : null;

    if (!isValidPinFormat(pin)) {
      return NextResponse.json(
        {
          success: false,
          error: "INVALID_PIN_FORMAT",
          message: "PIN must be 4 to 8 numeric digits.",
        },
        { status: 400 }
      );
    }

    const rateKey = getClientRateLimitKey(req, staffId);
    const rate = checkPinRateLimit(rateKey);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: "PIN_LOCKED_TEMPORARILY",
          retryAfterSeconds: rate.retryAfterSeconds ?? 300,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(rate.retryAfterSeconds ?? 300),
          },
        }
      );
    }

    const db = prisma as any;
    let matchedRecord: any = null;

    if (staffId) {
      if (!/^[0-9a-fA-F]{24}$/.test(staffId)) {
        return NextResponse.json(
          { success: false, error: "INVALID_STAFF_ID" },
          { status: 400 }
        );
      }

      const staff = await db.staffMember.findUnique({
        where: { id: staffId },
      });

      if (staff && staff.isActive && verifyStaffPin(pin, staff.pinHash)) {
        matchedRecord = staff;
      }
    } else {
      const activeStaff = await db.staffMember.findMany({
        where: { isActive: true },
        take: 100,
      });

      const matches = activeStaff.filter((s: any) =>
        verifyStaffPin(pin, s.pinHash)
      );

      if (matches.length > 1) {
        return NextResponse.json(
          {
            success: false,
            error: "AMBIGUOUS_PIN_SELECT_STAFF",
            message: "Multiple staff share this PIN. Select your staff profile.",
          },
          { status: 409 }
        );
      }
      if (matches.length === 1) {
        matchedRecord = matches[0];
      }
    }

    if (!matchedRecord) {
      const failure = recordPinFailure(rateKey);
      return NextResponse.json(
        {
          success: false,
          error: failure.locked ? "PIN_LOCKED_TEMPORARILY" : "INVALID_STAFF_PIN",
          remainingAttempts: failure.remainingAttempts,
          ...(failure.retryAfterSeconds
            ? { retryAfterSeconds: failure.retryAfterSeconds }
            : {}),
        },
        { status: failure.locked ? 429 : 401 }
      );
    }

    clearPinFailures(rateKey);
    const session = toStaffSession(matchedRecord);

    const res = NextResponse.json(
      {
        success: true,
        staff: session,
      },
      { status: 200 }
    );

    await setPosStaffCookie(res, req, session);
    return res;
  } catch (error: unknown) {
    console.error("[POS_PIN_LOGIN_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "POS_PIN_LOGIN_FAILED" },
      { status: 500 }
    );
  }
}
