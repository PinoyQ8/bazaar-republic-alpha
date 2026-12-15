import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  DEMO_COOKIE_NAME,
  extractCookieValue,
  verifyDemoSessionCookie,
} from "@/lib/mainnetDemo";

export async function rejectIfMainnetDemoReadOnly(
  req?: Request
): Promise<NextResponse | null> {
  let rawCookie: string | null | undefined = null;

  if (req) {
    rawCookie = extractCookieValue(req.headers.get("cookie"), DEMO_COOKIE_NAME);
  }

  if (!rawCookie) {
    try {
      const cookieStore = await cookies();
      rawCookie = cookieStore.get(DEMO_COOKIE_NAME)?.value ?? null;
    } catch {
      rawCookie = null;
    }
  }

  const demoSession = verifyDemoSessionCookie(rawCookie);
  if (!demoSession) {
    return null;
  }

  return NextResponse.json(
    {
      success: false,
      error: "DEMO_READ_ONLY",
      message:
        "Mainnet Judge Demo is read-only. State mutations, payments, escrow locks, and governance/admin actions are disabled.",
    },
    { status: 403 }
  );
}