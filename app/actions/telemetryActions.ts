// Location: app/actions/telemetryActions.ts
"use server";

import mongoose from "mongoose";
import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { PioneerNode } from "@/models/PioneerNode";
import { resolveServerRbacByUid } from "@/app/lib/governance/serverRbac";
import { safeEqualSecret } from "@/lib/auth/route-guards";
import { validateToken } from "@/lib/auth/token-validation";
import { verifyMeshSessionCookieValue } from "@/lib/solohost-auth";

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const HEARTBEAT_BOOST_COOLDOWN_MS = 20 * 60 * 60 * 1000; // 20h anti-spam cooldown

async function connectDB() {
  if (mongoose.connection.readyState === 1) return true;
  const uri = process.env.MONGODB_URI || process.env.XXXMONGODB_URI;
  if (!uri) return false;

  try {
    await mongoose.connect(uri, {
      bufferCommands: false,
      serverSelectionTimeoutMS: 3000,
    });
    return true;
  } catch {
    console.warn("[MESH-TELEMETRY] ⚠️ Atlas unreachable.");
    return false;
  }
}

interface ActionCallerAuth {
  authenticated: boolean;
  callerUid: string | null;
  isFounder: boolean;
  isFrozen: boolean;
}

async function resolveServerActionCaller(): Promise<ActionCallerAuth> {
  try {
    const hdrs = await headers();
    const expectedAdmin = (process.env.ADMIN_SECRET || "").trim();
    const providedAdmin = (hdrs.get("x-admin-secret") || "").trim();
    if (
      providedAdmin &&
      expectedAdmin &&
      safeEqualSecret(providedAdmin, expectedAdmin)
    ) {
      return {
        authenticated: true,
        callerUid: "ADMIN_SECRET",
        isFounder: true,
        isFrozen: false,
      };
    }

    let callerUid = "";
    const authHeader = hdrs.get("authorization");
    if (authHeader) {
      const verified = await validateToken({
        authorizationHeader: authHeader,
        token: null,
        kind: "PI_OAUTH_BEARER",
        checkNodeStanding: true,
      });
      if (verified.ok && verified.uid) {
        callerUid = verified.uid.trim();
      }
    }

    if (!callerUid) {
      const cookieStore = await cookies();
      const rawSession = cookieStore.get("mesh_session")?.value ?? null;
      const verifiedCookie = verifyMeshSessionCookieValue(rawSession);
      if (verifiedCookie.valid) {
        callerUid = verifiedCookie.uid;
      }
    }

    if (!callerUid) {
      return {
        authenticated: false,
        callerUid: null,
        isFounder: false,
        isFrozen: false,
      };
    }

    const rbac = await resolveServerRbacByUid(callerUid);
    const configuredFounder = (process.env.FOUNDER_PI_UID || "").trim();
    const isFounder =
      Boolean(rbac?.isFounder) ||
      Boolean(configuredFounder && callerUid === configuredFounder);

    return {
      authenticated: true,
      callerUid: rbac?.uid ?? callerUid,
      isFounder,
      isFrozen: Boolean(rbac?.isFrozen),
    };
  } catch {
    return {
      authenticated: false,
      callerUid: null,
      isFounder: false,
      isFrozen: false,
    };
  }
}

function isCallerOwnerOrFounder(
  caller: ActionCallerAuth,
  node: { uid?: string; username?: string }
): boolean {
  if (!caller.authenticated || caller.isFrozen || !caller.callerUid) {
    return false;
  }
  if (caller.isFounder) return true;
  return caller.callerUid === node.uid || caller.callerUid === node.username;
}

// ----------------------------------------------------------------------
// 1. 📡 DYNAMIC TRUSTSCORE BOOST / DECAY EVALUATOR (SESSION & COOLDOWN GUARDED)
// ----------------------------------------------------------------------
export async function evaluateNodeTelemetry(pioneerId: string) {
  const cleanTarget = String(pioneerId || "").trim();
  if (!cleanTarget) {
    return { success: false, message: "INVALID_PIONEER_ID" };
  }

  const caller = await resolveServerActionCaller();
  if (!caller.authenticated) {
    return { success: false, message: "UNAUTHORIZED: Active Pioneer session required." };
  }

  const now = Date.now();

  try {
    const isConnected = await connectDB();
    if (!isConnected) return { success: false, message: "DB_OFFLINE" };

    const node: any = await PioneerNode.findOne({
      $or: [{ username: cleanTarget }, { uid: cleanTarget }],
    });

    if (!node) {
      return { success: false, message: "NODE_NOT_FOUND" };
    }

    if (!isCallerOwnerOrFounder(caller, node)) {
      return {
        success: false,
        message: "FORBIDDEN: Cannot mutate TrustScore telemetry for another Pioneer node.",
      };
    }

    const lastTs = typeof node.last_active_ts === "number" ? node.last_active_ts : 0;
    const elapsedMs = lastTs > 0 ? now - lastTs : HEARTBEAT_BOOST_COOLDOWN_MS;

    // Rate-limit heartbeat boost so repeated calls inside 20h cannot farm TrustScore
    if (lastTs > 0 && elapsedMs < HEARTBEAT_BOOST_COOLDOWN_MS) {
      return {
        success: true,
        message: "HEARTBEAT_COOLDOWN_ACTIVE: Telemetry already recorded for current window.",
        trustScore: node.trust_score ?? node.trustScore ?? 50,
        delta: 0,
      };
    }

    let trustScoreDelta = 0;
    let logMessage = "";

    if (lastTs > 0 && elapsedMs > ONE_DAY_MS) {
      const missedDays = Math.floor(elapsedMs / ONE_DAY_MS);
      trustScoreDelta = -(missedDays * 2);
      logMessage = `DECAY APPLIED: -${Math.abs(trustScoreDelta)} TS (${missedDays}d inactive).`;
    } else {
      trustScoreDelta = 1.5;
      logMessage = "HEARTBEAT BOOST: +1.5 TS logged.";
    }

    const currentTs = Number(node.trust_score ?? node.trustScore ?? 50);
    const newTrustScore = Math.max(10, Math.min(100, currentTs + trustScoreDelta));

    node.trust_score = parseFloat(newTrustScore.toFixed(2));
    node.trustScore = node.trust_score;
    node.last_active_ts = now;
    await node.save();

    revalidatePath("/dashboard");
    return {
      success: true,
      message: logMessage,
      trustScore: node.trust_score,
      delta: trustScoreDelta,
    };
  } catch (error: any) {
    console.error("[MESH-TELEMETRY ERROR]:", error.message);
    return { success: false, message: `EVALUATION_FAILED: ${error.message}` };
  }
}

// ----------------------------------------------------------------------
// 2. ⚡ 15% EARLY-EXIT REWARD SLASHING EXECUTOR (PRINCIPAL PROTECTED & AUTH GUARDED)
// ----------------------------------------------------------------------
export async function executeEarlyWithdrawalSlash(
  pioneerId: string,
  requestedWithdrawalAmount: number
) {
  const cleanTarget = String(pioneerId || "").trim();
  const cleanAmount = Number(requestedWithdrawalAmount);
  if (!cleanTarget || !Number.isFinite(cleanAmount) || cleanAmount <= 0) {
    return { success: false, message: "INVALID_WITHDRAWAL_PAYLOAD" };
  }

  const caller = await resolveServerActionCaller();
  if (!caller.authenticated) {
    return { success: false, message: "UNAUTHORIZED: Active Pioneer session required." };
  }

  try {
    const isConnected = await connectDB();
    if (!isConnected) return { success: false, message: "DB_OFFLINE" };

    const node: any = await PioneerNode.findOne({
      $or: [{ username: cleanTarget }, { uid: cleanTarget }],
    });

    if (!node) {
      return { success: false, message: "NODE_NOT_FOUND" };
    }

    if (!isCallerOwnerOrFounder(caller, node)) {
      return {
        success: false,
        message: "FORBIDDEN: Cannot execute withdrawal slash on another Pioneer node.",
      };
    }

    const availableYield = Number(node.activeFuel || 0);
    const requiredPenalty = parseFloat((cleanAmount * 0.15).toFixed(4));

    let actualDeductedYield = 0;
    let deficitPenalty = 0;
    let tsPenalty = 0;

    if (availableYield >= requiredPenalty) {
      actualDeductedYield = requiredPenalty;
      node.activeFuel = parseFloat((availableYield - actualDeductedYield).toFixed(4));
    } else {
      actualDeductedYield = availableYield;
      deficitPenalty = requiredPenalty - availableYield;
      node.activeFuel = 0;
      tsPenalty = 25;
      node.trust_score = Math.max(10, Number(node.trust_score ?? 50) - tsPenalty);
      node.trustScore = node.trust_score;
    }

    node.slashed_amount = Number(node.slashed_amount || 0) + actualDeductedYield;
    node.is_slashed = true;

    await node.save();

    console.log(
      `[MESH-ADJUDICATOR] 🛡️ HARMONIZED REWARD SLASH: ${cleanTarget} | Protocol Reward Deducted: -${actualDeductedYield} | Deficit TS Penalty: -${tsPenalty} TS.`
    );

    revalidatePath("/dashboard");
    return {
      success: true,
      message:
        deficitPenalty > 0
          ? `DEFICIT REWARD SLASH APPLIED: Covered -${actualDeductedYield} Accrued Reward. Deficit triggered -${tsPenalty} TS TrustScore Quarantine. Staked Principal remains 100% protected.`
          : `REWARD SLASH EXECUTED: -${actualDeductedYield} Accrued Reward deducted. Staked Principal remains 100% protected.`,
      deductedYield: actualDeductedYield,
      trustScoreDeduction: tsPenalty,
      capitalPreserved: node.stake_amount,
    };
  } catch (error: any) {
    console.error("[MESH-SLASH ERROR]:", error.message);
    return { success: false, message: `SLASH_FAILED: ${error.message}` };
  }
}

// ----------------------------------------------------------------------
// 3. 📡 COMMAND CENTER TELEMETRY & FOUNDER-GATED BOOTSTRAP UPGRADE
// ----------------------------------------------------------------------
export async function getMeshTelemetry() {
  try {
    const isConnected = await connectDB();
    if (!isConnected) {
      return {
        success: false,
        data: { totalNodes: 0, activeNodes: 0, status: "OFFLINE" },
      };
    }

    const totalNodes = await PioneerNode.countDocuments();
    const activeNodes = await PioneerNode.countDocuments({ status: "ACTIVE" });
    const totalStake = await PioneerNode.aggregate([
      { $group: { _id: null, total: { $sum: "$stake_amount" } } },
    ]);

    return {
      success: true,
      data: {
        totalNodes,
        activeNodes,
        totalStaked: totalStake[0]?.total || 0,
        status: "SYNCED",
        protocol_version: "26.1",
      },
    };
  } catch (error) {
    console.error("[MESH-TELEMETRY ERROR]:", error);
    return {
      success: false,
      data: { totalNodes: 0, activeNodes: 0, status: "FRACTURED" },
    };
  }
}

export async function upgradeBootstrapNodes(_forceBypass?: boolean) {
  const caller = await resolveServerActionCaller();
  if (!caller.authenticated || !caller.isFounder) {
    return {
      success: false,
      message: "FORBIDDEN: Founder clearance required to upgrade bootstrap nodes.",
    };
  }

  try {
    const isConnected = await connectDB();
    if (!isConnected) return { success: false, message: "DB_OFFLINE" };

    const result = await PioneerNode.updateMany(
      { tier: "NEW_PIONEER" },
      { $set: { tier: "CITIZEN" } }
    );

    revalidatePath("/dashboard/command");
    return {
      success: true,
      message: `Bootstrap protocol executed. ${result.modifiedCount} nodes upgraded.`,
    };
  } catch (error: any) {
    return { success: false, message: `UPGRADE_FAILED: ${error.message}` };
  }
}
