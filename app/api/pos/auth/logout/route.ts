// Location: app/api/pos/auth/logout/route.ts
import { NextRequest, NextResponse } from "next/server";
import { clearPosStaffCookie } from "@/lib/pos/staff-auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const res = NextResponse.json({ success: true }, { status: 200 });
  clearPosStaffCookie(res, req);
  return res;
}
