// Location: app/api/auth/login/route.ts
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Legacy password/passkey login endpoint removed for Pi Mainnet compliance.
 * Authentication must use the official Pi Browser SDK (`Pi.authenticate`)
 * verified server-side via `/api/auth/pi-verify`.
 */
export async function POST() {
  return NextResponse.json(
    {
      success: false,
      error: "PI_AUTH_ONLY",
      message:
        "Password/backdoor login has been removed. Authenticate with Pi Browser SDK via /api/auth/pi-verify.",
    },
    { status: 410 }
  );
}
