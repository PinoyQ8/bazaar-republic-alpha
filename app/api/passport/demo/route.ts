import { NextResponse } from "next/server";
import {
  createDemoSessionCookieValue,
  DEMO_COOKIE_NAME,
  DEMO_DEFAULT_TTL_MS,
  isMainnetDemoEnabled,
} from "@/lib/mainnetDemo";
import { isRequestHttps } from "@/lib/solohost-auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(req: Request) {
  if (!isMainnetDemoEnabled()) {
    return NextResponse.json(
      {
        ok: false,
        error: "MAINNET_DEMO_DISABLED",
        message: "Mainnet Judge Demo access is currently disabled.",
      },
      { status: 403 }
    );
  }

  const requiredPasscode = (process.env.JUDGE_DEMO_PASSCODE || "").trim();
  if (requiredPasscode) {
    const body = await req.json().catch(() => ({}));
    const provided = String(
      body?.passcode || req.headers.get("x-judge-demo-passcode") || ""
    ).trim();

    if (provided !== requiredPasscode) {
      return NextResponse.json(
        {
          ok: false,
          error: "INVALID_DEMO_PASSCODE",
          message: "Invalid judge demo passcode.",
        },
        { status: 401 }
      );
    }
  }

  const cookieValue = createDemoSessionCookieValue(DEMO_DEFAULT_TTL_MS);
  if (!cookieValue) {
    return NextResponse.json(
      {
        ok: false,
        error: "MAINNET_DEMO_DISABLED",
        message: "Unable to issue demo session.",
      },
      { status: 403 }
    );
  }

  const res = NextResponse.json(
    {
      ok: true,
      isDemo: true,
      readOnly: true,
      role: "DEMO_READ_ONLY",
      maxAgeSeconds: Math.floor(DEMO_DEFAULT_TTL_MS / 1000),
    },
    { status: 200 }
  );

  const secure = isRequestHttps(req);
  res.cookies.set(DEMO_COOKIE_NAME, cookieValue, {
    httpOnly: true,
    sameSite: secure ? "none" : "lax",
    secure,
    path: "/",
    maxAge: Math.floor(DEMO_DEFAULT_TTL_MS / 1000),
  });

  return res;
}

export async function DELETE(req: Request) {
  const secure = isRequestHttps(req);
  const res = NextResponse.json(
    {
      ok: true,
      isDemo: false,
      readOnly: false,
    },
    { status: 200 }
  );

  res.cookies.set(DEMO_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: secure ? "none" : "lax",
    secure,
    path: "/",
    maxAge: 0,
  });

  return res;
}