// Location: app/api/pos/auth/me/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { clearPosStaffCookie, requireStaffSession } from "@/lib/pos/staff-auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: NextRequest) {
  const db = prisma as any;
  const totalStaff = await db.staffMember.count().catch(() => 0);
  const bootstrapped = totalStaff > 0;

  const auth = await requireStaffSession(req);
  if (!auth.ok) {
    const res = NextResponse.json(
      {
        authenticated: false,
        bootstrapped,
        staff: null,
        error: auth.error,
      },
      { status: 200 }
    );
    if (auth.error === "STAFF_ACCOUNT_INACTIVE" || auth.error === "INVALID_OR_EXPIRED_STAFF_SESSION") {
      clearPosStaffCookie(res, req);
    }
    return res;
  }

  return NextResponse.json(
    {
      authenticated: true,
      bootstrapped,
      staff: auth.staff,
    },
    { status: 200 }
  );
}
