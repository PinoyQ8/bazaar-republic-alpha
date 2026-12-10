// Location: lib/pos/staff-auth.ts
import crypto from "crypto";
import { SignJWT, jwtVerify } from "jose";
import type { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  getAuthoritativePioneerByUid,
  isRequestHttps,
  readMeshSessionCookie,
} from "@/lib/solohost-auth";

export type PosStaffRole = "OWNER" | "MANAGER" | "CASHIER";

export interface PosStaffSession {
  staffId: string;
  staffRole: PosStaffRole;
  displayName: string;
  canVoid: boolean;
  canAdjustStock: boolean;
  maxDiscountBps: number;
  pioneerUid: string | null;
}

export type StaffAuthResult =
  | { ok: true; staff: PosStaffSession }
  | { ok: false; status: 401 | 403; error: string };

export const POS_STAFF_COOKIE = "pos_staff_session";
const POS_STAFF_MAX_AGE_SECS = 60 * 60 * 12; // 12-hour shift session

const PIN_MAX_FAILURES = 5;
const PIN_LOCKOUT_MS = 5 * 60 * 1000; // 5-minute lockout after 5 failures

interface PinAttemptState {
  failures: number;
  lockedUntil: number;
  lastAttemptAt: number;
}

const pinRateLimitMap = new Map<string, PinAttemptState>();
let warnedFallbackSecret = false;

function getStaffSessionSecretBytes(): Uint8Array {
  const configured = (process.env.STAFF_SESSION_SECRET || "").trim();
  if (configured.length >= 16) {
    return new TextEncoder().encode(configured);
  }

  if (process.env.NODE_ENV === "production" && !warnedFallbackSecret) {
    warnedFallbackSecret = true;
    console.warn(
      "[POS_STAFF_AUTH] STAFF_SESSION_SECRET is missing or <16 chars; using runtime-derived fallback key. Configure STAFF_SESSION_SECRET in SoloHost settings."
    );
  }

  const fallbackSeed = [
    process.env.NODE_ID || "solohost-pos",
    process.env.STORE_NAME || "bazaar-store",
    process.env.MONGODB_URI || "local-mongo",
    "bazaar-pos-staff-v1",
  ].join("|");

  const derived = crypto.createHash("sha256").update(fallbackSeed).digest();
  return new Uint8Array(derived);
}

export function isValidPinFormat(pin: string): boolean {
  return /^\d{4,8}$/.test(pin.trim());
}

export function hashStaffPin(rawPin: string): string {
  const pin = rawPin.trim();
  if (!isValidPinFormat(pin)) {
    throw new Error("INVALID_PIN_FORMAT: PIN must be 4 to 8 numeric digits.");
  }
  const saltHex = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(pin, saltHex, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$${saltHex}$${derived.toString("hex")}`;
}

export function verifyStaffPin(rawPin: string, storedHash: string): boolean {
  const pin = rawPin.trim();
  if (!pin || !storedHash) return false;

  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }

  const [, saltHex, expectedHex] = parts;
  if (!saltHex || !expectedHex) return false;

  try {
    const expectedBuf = Buffer.from(expectedHex, "hex");
    if (expectedBuf.length === 0) return false;
    const derivedBuf = crypto.scryptSync(pin, saltHex, expectedBuf.length, {
      N: 16384,
      r: 8,
      p: 1,
    });
    if (derivedBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, expectedBuf);
  } catch {
    return false;
  }
}

export function getClientRateLimitKey(
  req: NextRequest | Request,
  staffId?: string | null
): string {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip")?.trim() ||
    "lan-client";
  return staffId ? `${ip}:${staffId}` : ip;
}

export function checkPinRateLimit(key: string): {
  allowed: boolean;
  retryAfterSeconds?: number;
} {
  const now = Date.now();
  const entry = pinRateLimitMap.get(key);
  if (!entry) return { allowed: true };

  if (entry.lockedUntil > now) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000)),
    };
  }

  if (now - entry.lastAttemptAt > PIN_LOCKOUT_MS * 2) {
    pinRateLimitMap.delete(key);
  }
  return { allowed: true };
}

export function recordPinFailure(key: string): {
  locked: boolean;
  remainingAttempts: number;
  retryAfterSeconds?: number;
} {
  const now = Date.now();
  const prev = pinRateLimitMap.get(key);
  const failures =
    prev && now - prev.lastAttemptAt <= PIN_LOCKOUT_MS * 2
      ? prev.failures + 1
      : 1;

  if (failures >= PIN_MAX_FAILURES) {
    pinRateLimitMap.set(key, {
      failures,
      lockedUntil: now + PIN_LOCKOUT_MS,
      lastAttemptAt: now,
    });
    return {
      locked: true,
      remainingAttempts: 0,
      retryAfterSeconds: Math.ceil(PIN_LOCKOUT_MS / 1000),
    };
  }

  pinRateLimitMap.set(key, {
    failures,
    lockedUntil: 0,
    lastAttemptAt: now,
  });

  if (pinRateLimitMap.size > 1000) {
    const oldestKey = pinRateLimitMap.keys().next().value;
    if (oldestKey) pinRateLimitMap.delete(oldestKey);
  }

  return {
    locked: false,
    remainingAttempts: PIN_MAX_FAILURES - failures,
  };
}

export function clearPinFailures(key: string): void {
  pinRateLimitMap.delete(key);
}

export async function signPosStaffToken(
  session: PosStaffSession
): Promise<string> {
  return new SignJWT({
    staffId: session.staffId,
    staffRole: session.staffRole,
    displayName: session.displayName,
    canVoid: session.canVoid,
    canAdjustStock: session.canAdjustStock,
    maxDiscountBps: session.maxDiscountBps,
    pioneerUid: session.pioneerUid ?? null,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(session.staffId)
    .setIssuedAt()
    .setExpirationTime(`${POS_STAFF_MAX_AGE_SECS}s`)
    .sign(getStaffSessionSecretBytes());
}

export async function verifyPosStaffToken(
  token: string
): Promise<PosStaffSession | null> {
  if (typeof token !== "string") return null;
  const clean = token.trim();
  if (!clean) return null;

  try {
    const { payload } = await jwtVerify(clean, getStaffSessionSecretBytes(), {
      algorithms: ["HS256"],
    });

    const staffId =
      typeof payload.staffId === "string"
        ? payload.staffId
        : typeof payload.sub === "string"
        ? payload.sub
        : "";
    const staffRole = String(payload.staffRole || "").toUpperCase();

    if (
      !staffId ||
      (staffRole !== "OWNER" &&
        staffRole !== "MANAGER" &&
        staffRole !== "CASHIER")
    ) {
      return null;
    }

    return {
      staffId,
      staffRole,
      displayName:
        typeof payload.displayName === "string" ? payload.displayName : "Staff",
      canVoid: Boolean(payload.canVoid),
      canAdjustStock: Boolean(payload.canAdjustStock),
      maxDiscountBps:
        typeof payload.maxDiscountBps === "number" ? payload.maxDiscountBps : 0,
      pioneerUid:
        typeof payload.pioneerUid === "string" ? payload.pioneerUid : null,
    };
  } catch {
    return null;
  }
}

export function readPosStaffCookie(req: NextRequest | Request): string {
  try {
    const maybeNext = req as NextRequest;
    if (maybeNext?.cookies && typeof maybeNext.cookies.get === "function") {
      return (maybeNext.cookies.get(POS_STAFF_COOKIE)?.value || "").trim();
    }

    const cookieHeader = req?.headers?.get?.("cookie") || "";
    for (const part of cookieHeader.split(";")) {
      const [rawKey, ...rest] = part.trim().split("=");
      if (rawKey === POS_STAFF_COOKIE) {
        try {
          return decodeURIComponent(rest.join("=")).trim();
        } catch {
          return rest.join("=").trim();
        }
      }
    }
    return "";
  } catch {
    return "";
  }
}

export async function setPosStaffCookie(
  res: NextResponse,
  req: NextRequest | Request,
  session: PosStaffSession
): Promise<void> {
  const token = await signPosStaffToken(session);
  res.cookies.set(POS_STAFF_COOKIE, token, {
    httpOnly: true,
    secure: isRequestHttps(req),
    sameSite: "lax",
    path: "/",
    maxAge: POS_STAFF_MAX_AGE_SECS,
  });
}

export function clearPosStaffCookie(
  res: NextResponse,
  req: NextRequest | Request
): void {
  res.cookies.set(POS_STAFF_COOKIE, "", {
    httpOnly: true,
    secure: isRequestHttps(req),
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export function toStaffSession(record: {
  id: string;
  staffRole: string;
  displayName: string;
  canVoid: boolean;
  canAdjustStock: boolean;
  maxDiscountBps: number;
  pioneerUid?: string | null;
}): PosStaffSession {
  const roleUpper = String(record.staffRole || "CASHIER").toUpperCase();
  const staffRole: PosStaffRole =
    roleUpper === "OWNER" || roleUpper === "MANAGER" ? roleUpper : "CASHIER";
  return {
    staffId: record.id,
    staffRole,
    displayName: record.displayName,
    canVoid: staffRole === "OWNER" || Boolean(record.canVoid),
    canAdjustStock:
      staffRole === "OWNER" ||
      staffRole === "MANAGER" ||
      Boolean(record.canAdjustStock),
    maxDiscountBps:
      staffRole === "OWNER"
        ? Math.max(record.maxDiscountBps || 0, 10000)
        : Math.max(0, Math.min(record.maxDiscountBps || 0, 10000)),
    pioneerUid: record.pioneerUid ?? null,
  };
}

/**
 * Verifies the counter `pos_staff_session` cookie against MongoDB `StaffMember.isActive`.
 * Intentionally decoupled from DAO Academy tiers and `PioneerNode.uptimeShield` so WAN outages
 * never lock store cashiers out of the local POS register.
 */
export async function requireStaffSession(
  req: NextRequest | Request,
  opts?: {
    roles?: PosStaffRole[];
    requireCanVoid?: boolean;
    requireCanAdjustStock?: boolean;
  }
): Promise<StaffAuthResult> {
  const token = readPosStaffCookie(req);
  if (!token) {
    return { ok: false, status: 401, error: "STAFF_AUTH_REQUIRED" };
  }

  const parsed = await verifyPosStaffToken(token);
  if (!parsed) {
    return { ok: false, status: 401, error: "INVALID_OR_EXPIRED_STAFF_SESSION" };
  }

  let liveRecord: any = null;
  try {
    const db = prisma as any;
    if (!db?.staffMember?.findUnique) {
      return { ok: false, status: 401, error: "STAFF_ACCOUNT_UNAVAILABLE" };
    }
    liveRecord = await db.staffMember.findUnique({
      where: { id: parsed.staffId },
      select: {
        id: true,
        displayName: true,
        pioneerUid: true,
        staffRole: true,
        canVoid: true,
        canAdjustStock: true,
        maxDiscountBps: true,
        isActive: true,
      },
    });
  } catch {
    liveRecord = null;
  }

  if (!liveRecord || !liveRecord.isActive) {
    return { ok: false, status: 401, error: "STAFF_ACCOUNT_INACTIVE" };
  }

  const staff = toStaffSession(liveRecord);

  if (opts?.roles && opts.roles.length > 0 && !opts.roles.includes(staff.staffRole)) {
    return { ok: false, status: 403, error: "INSUFFICIENT_STAFF_ROLE" };
  }

  if (opts?.requireCanVoid && !staff.canVoid && staff.staffRole !== "OWNER" && staff.staffRole !== "MANAGER") {
    return { ok: false, status: 403, error: "VOID_PERMISSION_REQUIRED" };
  }

  if (opts?.requireCanAdjustStock && !staff.canAdjustStock && staff.staffRole !== "OWNER" && staff.staffRole !== "MANAGER") {
    return { ok: false, status: 403, error: "INVENTORY_ADJUST_PERMISSION_REQUIRED" };
  }

  return { ok: true, staff };
}

/**
 * Checks whether the request carries the server-side `SYNC_WORKER_SECRET` via
 * `Authorization: Bearer <secret>` or `x-sync-worker-secret` header using timing-safe comparison.
 */
export function verifySyncWorkerSecret(req: NextRequest | Request): boolean {
  try {
    const expected = (process.env.SYNC_WORKER_SECRET || "").trim();
    if (!expected) return false;

    const authHeader = (req?.headers?.get?.("authorization") || "").trim();
    const bearer = /^Bearer\s+/i.test(authHeader)
      ? authHeader.replace(/^Bearer\s+/i, "").trim()
      : "";
    const headerSecret = (req?.headers?.get?.("x-sync-worker-secret") || "").trim();
    const supplied = bearer || headerSecret;
    if (!supplied) return false;

    const a = Buffer.from(supplied, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * Resolves OWNER / MANAGER authority from either:
 *  1. Active `pos_staff_session` (OWNER or MANAGER), OR
 *  2. Verified `mesh_session` Pioneer who is Founder or bound to an active OWNER/MANAGER StaffMember.
 */
export async function authorizePosAdmin(
  req: NextRequest | Request
): Promise<
  | {
      ok: true;
      source: "STAFF_SESSION" | "MESH_SESSION";
      role: "OWNER" | "MANAGER";
      staffId?: string;
      pioneerUid?: string;
    }
  | { ok: false; status: 401 | 403; error: string }
> {
  try {
    const staffRes = await requireStaffSession(req);
    if (staffRes.ok) {
      if (
        staffRes.staff.staffRole === "OWNER" ||
        staffRes.staff.staffRole === "MANAGER"
      ) {
        return {
          ok: true,
          source: "STAFF_SESSION",
          role: staffRes.staff.staffRole,
          staffId: staffRes.staff.staffId,
          pioneerUid: staffRes.staff.pioneerUid ?? undefined,
        };
      }
      return { ok: false, status: 403, error: "OWNER_OR_MANAGER_REQUIRED" };
    }

    let meshUid = "";
    try {
      meshUid = readMeshSessionCookie(req);
    } catch {
      meshUid = "";
    }

    if (meshUid) {
      let standingRes: Awaited<ReturnType<typeof getAuthoritativePioneerByUid>> | null =
        null;
      try {
        standingRes = await getAuthoritativePioneerByUid(meshUid);
      } catch {
        standingRes = null;
      }

      if (standingRes?.ok) {
        if (standingRes.standing.isFounder) {
          return {
            ok: true,
            source: "MESH_SESSION",
            role: "OWNER",
            pioneerUid: standingRes.standing.uid,
          };
        }

        let linkedStaff: { id: string; staffRole: string } | null = null;
        try {
          const db = prisma as any;
          if (db?.staffMember?.findFirst) {
            linkedStaff = await db.staffMember.findFirst({
              where: {
                pioneerUid: standingRes.standing.uid,
                isActive: true,
                staffRole: { in: ["OWNER", "MANAGER"] },
              },
              select: { id: true, staffRole: true },
            });
          }
        } catch {
          linkedStaff = null;
        }

        if (linkedStaff) {
          return {
            ok: true,
            source: "MESH_SESSION",
            role: linkedStaff.staffRole === "OWNER" ? "OWNER" : "MANAGER",
            staffId: linkedStaff.id,
            pioneerUid: standingRes.standing.uid,
          };
        }
        return { ok: false, status: 403, error: "OWNER_OR_MANAGER_REQUIRED" };
      }

      if (standingRes && standingRes.status === 403) {
        return { ok: false, status: 403, error: standingRes.error };
      }
    }

    return { ok: false, status: 401, error: "UNAUTHORIZED" };
  } catch {
    return { ok: false, status: 401, error: "UNAUTHORIZED" };
  }
}
