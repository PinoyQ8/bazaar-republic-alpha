// Location: app/actions/academy.ts
"use server";

import { prisma } from "@/lib/prisma";
import { normalizeAcademyModuleId } from "@/lib/governance/academyCurriculum";

export async function logAcademyProgress(
  pioneerUid: string,
  moduleLocked: string,
  status: string = "COMPLETED"
) {
  try {
    const cleanUid = String(pioneerUid || "").trim();
    const canonicalKey =
      normalizeAcademyModuleId(moduleLocked) ||
      String(moduleLocked || "").trim().toUpperCase().replace(/[\s-]+/g, "_");

    if (!cleanUid || !canonicalKey) {
      return { success: false, error: "Missing pioneerUid or moduleKey." };
    }

    const log = await prisma.academyLog.upsert({
      where: {
        pioneerUid_moduleKey: {
          pioneerUid: cleanUid,
          moduleKey: canonicalKey,
        },
      },
      update: {
        status: String(status || "COMPLETED").toUpperCase(),
      },
      create: {
        pioneerUid: cleanUid,
        moduleKey: canonicalKey,
        status: String(status || "COMPLETED").toUpperCase(),
      },
    });

    return { success: true, log };
  } catch (error: any) {
    console.error("[ACADEMY_LOG_ERROR]:", error);
    return { success: false, error: error.message };
  }
}