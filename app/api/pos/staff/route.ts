// Location: app/api/pos/staff/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  authorizePosAdmin,
  hashStaffPin,
  isValidPinFormat,
  setPosStaffCookie,
  toStaffSession,
  type PosStaffRole,
} from "@/lib/pos/staff-auth";

export const dynamic = "force-dynamic";

const ALLOWED_ROLES = new Set<PosStaffRole>(["OWNER", "MANAGER", "CASHIER"]);

export async function GET(req: NextRequest) {
  const admin = await authorizePosAdmin(req);
  if (!admin.ok) {
    return NextResponse.json(
      { success: false, error: admin.error },
      { status: admin.status }
    );
  }

  const db = prisma as any;
  const staffList = await db.staffMember.findMany({
    orderBy: [{ staffRole: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      displayName: true,
      pioneerUid: true,
      staffRole: true,
      maxDiscountBps: true,
      canVoid: true,
      canAdjustStock: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  return NextResponse.json(
    { success: true, count: staffList.length, staff: staffList },
    { status: 200 }
  );
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const displayName =
      typeof body?.displayName === "string" ? body.displayName.trim() : "";
    const pin = typeof body?.pin === "string" ? body.pin.trim() : "";
    const pioneerUid =
      typeof body?.pioneerUid === "string" && body.pioneerUid.trim()
        ? body.pioneerUid.trim()
        : null;
    const requestedRoleRaw = String(body?.staffRole || "CASHIER")
      .trim()
      .toUpperCase() as PosStaffRole;

    if (displayName.length < 2 || displayName.length > 64) {
      return NextResponse.json(
        {
          success: false,
          error: "INVALID_DISPLAY_NAME",
          message: "displayName must be 2 to 64 characters.",
        },
        { status: 400 }
      );
    }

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

    const db = prisma as any;
    const existingCount = await db.staffMember.count();
    const isBootstrap = existingCount === 0;

    let effectiveRole: PosStaffRole = ALLOWED_ROLES.has(requestedRoleRaw)
      ? requestedRoleRaw
      : "CASHIER";

    if (isBootstrap) {
      // Initial node setup creates the first OWNER cleanly without requiring a prior staff session
      effectiveRole = "OWNER";
    } else {
      const admin = await authorizePosAdmin(req);
      if (!admin.ok) {
        return NextResponse.json(
          { success: false, error: admin.error },
          { status: admin.status }
        );
      }

      if (effectiveRole === "OWNER" && admin.role !== "OWNER") {
        return NextResponse.json(
          {
            success: false,
            error: "ONLY_OWNER_CAN_PROVISION_OWNER",
          },
          { status: 403 }
        );
      }

      if (effectiveRole === "MANAGER" && admin.role !== "OWNER") {
        return NextResponse.json(
          {
            success: false,
            error: "ONLY_OWNER_CAN_PROVISION_MANAGER",
          },
          { status: 403 }
        );
      }
    }

    const maxDiscountBpsRaw = Number.parseInt(
      String(body?.maxDiscountBps ?? (effectiveRole === "OWNER" ? 10000 : effectiveRole === "MANAGER" ? 2500 : 0)),
      10
    );
    const maxDiscountBps = Number.isFinite(maxDiscountBpsRaw)
      ? Math.max(0, Math.min(maxDiscountBpsRaw, 10000))
      : 0;

    const canVoid =
      effectiveRole === "OWNER"
        ? true
        : typeof body?.canVoid === "boolean"
        ? body.canVoid
        : effectiveRole === "MANAGER";

    const canAdjustStock =
      effectiveRole === "OWNER" || effectiveRole === "MANAGER"
        ? true
        : Boolean(body?.canAdjustStock);

    const pinHash = hashStaffPin(pin);

    const created = await db.staffMember.create({
      data: {
        displayName,
        pioneerUid,
        staffRole: effectiveRole,
        pinHash,
        maxDiscountBps,
        canVoid,
        canAdjustStock,
        isActive: true,
      },
      select: {
        id: true,
        displayName: true,
        pioneerUid: true,
        staffRole: true,
        maxDiscountBps: true,
        canVoid: true,
        canAdjustStock: true,
        isActive: true,
        createdAt: true,
      },
    });

    const res = NextResponse.json(
      {
        success: true,
        bootstrapped: isBootstrap,
        staff: created,
      },
      { status: 201 }
    );

    if (isBootstrap) {
      await setPosStaffCookie(res, req, toStaffSession(created));
    }

    return res;
  } catch (error: unknown) {
    console.error("[POS_STAFF_CREATE_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "STAFF_CREATE_FAILED" },
      { status: 500 }
    );
  }
}
