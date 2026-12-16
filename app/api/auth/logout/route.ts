// Location: app/api/auth/logout/route.ts
import { NextRequest, NextResponse } from "next/server";
import {
  clearDemoSessionCookie,
  clearMeshSessionCookie,
  isRequestHttps,
} from "@/lib/solohost-auth";
import { clearPassportCookie } from "@/lib/auth/founderPassport";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const secure = isRequestHttps(req);
    const response = NextResponse.json(
      {
        success: true,
        message: "RAM FLUSHED. PERIMETER SECURED.",
      },
      { status: 200 }
    );

    clearMeshSessionCookie(response, req);
    clearPassportCookie(response, { crossSiteHttps: secure });
    clearDemoSessionCookie(response, req);

    response.cookies.set({
      name: "MESH_AUTH_TOKEN",
      value: "",
      httpOnly: true,
      secure,
      sameSite: secure ? "none" : "lax",
      path: "/",
      maxAge: 0,
    });

    response.cookies.set({
      name: "pioneer_uid",
      value: "",
      httpOnly: true,
      secure,
      sameSite: secure ? "none" : "lax",
      path: "/",
      maxAge: 0,
    });

    console.log("[MESH-BRIDGE] Node disconnected. Session cookies cleared.");
    return response;
  } catch (error) {
    console.error("[MESH-BRIDGE] Logout route fracture:", error);
    return NextResponse.json(
      { success: false, message: "FATAL: Internal forge error." },
      { status: 500 }
    );
  }
}
