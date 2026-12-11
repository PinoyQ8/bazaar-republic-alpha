// Location: app/api/auth/register/route.ts
import os from "os";
import { NextResponse } from "next/server";
import {
  getAuthoritativePioneerByUid,
  readMeshSessionCookie,
} from "@/lib/solohost-auth";
import {
  resolveAndValidateSoloHostRuntimeIdentity,
  separateSoloHostIdentities,
} from "@/lib/solohost-identity";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);

    if (!body) {
      return NextResponse.json(
        { error: "Empty registration payload" },
        { status: 400 }
      );
    }

    const sessionUid = readMeshSessionCookie(request);
    const sessionStanding = sessionUid
      ? await getAuthoritativePioneerByUid(sessionUid)
      : null;
    const authenticatedStanding =
      sessionStanding && sessionStanding.ok ? sessionStanding.standing : null;

    const runtimeIdentity = resolveAndValidateSoloHostRuntimeIdentity({
      hostName: os.hostname(),
    });
    const separated = separateSoloHostIdentities({
      piUid: authenticatedStanding?.uid || null,
      soloHostId:
        typeof body?.soloHostId === "string" ? body.soloHostId : null,
      nodeId: typeof body?.nodeId === "string" ? body.nodeId : null,
      nodeLabel: typeof body?.nodeLabel === "string" ? body.nodeLabel : null,
      fallbackEnvHost: true,
    });

    const resolvedHostId =
      separated.soloHostId || runtimeIdentity.soloHostId || "pioneer_alpha_x570";

    // MESH Node Registration Handler: keep userId (BZR-USR-*) distinct from host nodeId
    return NextResponse.json({
      success: true,
      message: "Node registration synchronized successfully across sectors.",
      userId: authenticatedStanding?.userId ?? null,
      soloHostId: separated.soloHostId ?? runtimeIdentity.soloHostId,
      nodeId: resolvedHostId,
      nodeLabel: separated.nodeLabel ?? runtimeIdentity.nodeLabel,
      identityAuthenticated: Boolean(authenticatedStanding),
      paymentEligible: false,
      identityValid: runtimeIdentity.identityValid,
      identityErrors: runtimeIdentity.identityErrors,
      identityWarnings: [
        ...runtimeIdentity.identityWarnings,
        ...separated.conflicts,
      ],
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || "Internal registration error" },
      { status: 500 }
    );
  }
}
