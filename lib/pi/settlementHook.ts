import type { AppRealm, MeshNetwork } from "@/lib/pi/paymentEnv";
import { prisma as appPrisma } from "@/lib/prisma";

const globalForPrisma = globalThis as unknown as {
  __bzrSettlementPrisma?: any;
};

type DynamicRequireFn = (id: string) => unknown;

function getIndirectRequire(): DynamicRequireFn | null {
  try {
    // eslint-disable-next-line no-new-func
    const fn = new Function(
      "return typeof require === 'function' ? require : null;"
    ) as () => unknown;
    const req = fn();
    return typeof req === "function" ? (req as DynamicRequireFn) : null;
  } catch {
    return null;
  }
}

function getSettlementPrisma(): any {
  if (appPrisma) {
    return appPrisma;
  }

  if (globalForPrisma.__bzrSettlementPrisma) {
    return globalForPrisma.__bzrSettlementPrisma;
  }

  const nodeRequire = getIndirectRequire();
  if (!nodeRequire) {
    return null;
  }

  for (const specifier of ["@prisma/client", "bzr-db"]) {
    try {
      const mod = nodeRequire(specifier) as
        | { PrismaClient?: unknown; default?: { PrismaClient?: unknown } }
        | null;
      const PrismaClientCtor = mod?.PrismaClient ?? mod?.default?.PrismaClient;
      if (typeof PrismaClientCtor === "function") {
        globalForPrisma.__bzrSettlementPrisma = new (PrismaClientCtor as new () => unknown)();
        return globalForPrisma.__bzrSettlementPrisma;
      }
    } catch {
      // Fallback if client module is unavailable
    }
  }

  return null;
}

const STANDING_DB_TIMEOUT_MS = 2500;
const SETTLEMENT_DB_TIMEOUT_MS = 3500;

const inFlightSettlementAudits = new Set<string>();

export const HARD_PERSISTENCE_WARNING_PREFIXES = [
  "PRISMA_CLIENT_UNAVAILABLE",
  "PAYMENT_UPSERT_FAILED:",
  "ESCROW_UPDATE_FAILED:",
  "MESH_LEDGER_FAILED:",
  "AUDIT_LOG_FAILED:",
] as const;

export function hasHardSettlementPersistenceFailure(settlement: {
  warnings?: string[];
}): boolean {
  const warnings = Array.isArray(settlement?.warnings) ? settlement.warnings : [];
  return warnings.some((w) =>
    HARD_PERSISTENCE_WARNING_PREFIXES.some((prefix) => w.startsWith(prefix))
  );
}

async function withDbTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`DB_TIMEOUT:${label} (${timeoutMs}ms)`)),
          timeoutMs
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface SettlePiPaymentInput {
  paymentId: string;
  txid: string;
  network: MeshNetwork;
  realm: AppRealm;
  escrowId?: string | null;
  pioneerUid?: string | null;
  merchantUid?: string | null;
  amount?: number | string | null;
  rawPayment?: Record<string, unknown>;
  /** Optional already-verified standing check from the same request to avoid duplicate DB round-trips. */
  precheckedStanding?: PioneerPaymentStandingResult | null;
}

function isUniqueConstraintError(err: unknown): boolean {
  const e = err as { code?: string; message?: string };
  return (
    e?.code === "P2002" ||
    /unique constraint|duplicate key/i.test(String(e?.message || ""))
  );
}

function normalizePositiveAmount(amount: number | string | null | undefined): number {
  const numeric =
    typeof amount === "number"
      ? amount
      : typeof amount === "string" && amount.trim() !== ""
      ? Number(amount.trim())
      : NaN;

  if (!Number.isFinite(numeric) || numeric <= 0) {
    throw new Error(
      `[SETTLEMENT_HOOK] Invalid payment amount: ${String(amount)}`
    );
  }

  return numeric;
}

const SANCTIONED_NODE_STATUSES = new Set([
  "FROZEN",
  "SUSPENDED",
  "QUARANTINED",
  "REVOKED",
]);

export interface PioneerPaymentStandingResult {
  allowed: boolean;
  nodeFrozen: boolean;
  reason?: string;
  status?: string;
  warning?: string;
}

/**
 * Checks PioneerNode sanction/freeze standing BEFORE calling Pi Platform approve/complete
 * so funds are never captured on Pi Servers for frozen, suspended, or quarantined accounts.
 */
export async function checkPioneerPaymentStanding(
  pioneerUid: string | null | undefined
): Promise<PioneerPaymentStandingResult> {
  const cleanUid = typeof pioneerUid === "string" ? pioneerUid.trim() : "";
  if (!cleanUid) {
    return { allowed: true, nodeFrozen: false };
  }

  const prisma = getSettlementPrisma();
  if (!prisma?.pioneerNode?.findUnique) {
    return {
      allowed: true,
      nodeFrozen: false,
      warning: "PRISMA_CLIENT_UNAVAILABLE_FOR_STANDING_CHECK",
    };
  }

  try {
    const node = await withDbTimeout<any>(
      prisma.pioneerNode.findUnique({
        where: { uid: cleanUid },
        select: {
          uid: true,
          status: true,
          isFrozen: true,
          isUnderRemoteRescue: true,
          quarantineStatus: true,
        },
      }),
      STANDING_DB_TIMEOUT_MS,
      "pioneer_standing"
    );

    if (!node) {
      return { allowed: true, nodeFrozen: false };
    }

    const statusUpper = String(node.status || "").trim().toUpperCase();
    const quarantineUpper = String(node.quarantineStatus || "NONE")
      .trim()
      .toUpperCase();

    if (
      node.isFrozen ||
      node.isUnderRemoteRescue ||
      SANCTIONED_NODE_STATUSES.has(statusUpper) ||
      SANCTIONED_NODE_STATUSES.has(quarantineUpper)
    ) {
      return {
        allowed: false,
        nodeFrozen: true,
        status: statusUpper || "FROZEN",
        reason: `NODE_FROZEN:${cleanUid}`,
      };
    }

    return { allowed: true, nodeFrozen: false, status: statusUpper || "ACTIVE" };
  } catch (err) {
    return {
      allowed: true,
      nodeFrozen: false,
      warning: `NODE_SANCTION_CHECK_FAILED:${(err as Error)?.message || "unknown"}`,
    };
  }
}

export async function settleConfirmedPiPayment(input: SettlePiPaymentInput) {
  const paymentId = String(input.paymentId || "").trim();
  const txid = String(input.txid || "").trim();

  if (!paymentId || !txid) {
    throw new Error("[SETTLEMENT_HOOK] Both paymentId and txid are required.");
  }

  const rawPayment = input.rawPayment;
  const rawMeta =
    rawPayment?.metadata && typeof rawPayment.metadata === "object"
      ? (rawPayment.metadata as Record<string, unknown>)
      : null;

  const fallbackAmount =
    input.amount ??
    (typeof rawPayment?.amount === "number" ||
    typeof rawPayment?.amount === "string"
      ? rawPayment.amount
      : null);

  const numericAmount = normalizePositiveAmount(fallbackAmount);
  const prisma = getSettlementPrisma();
  const cleanPioneerUid =
    input.pioneerUid?.trim() ||
    (typeof rawPayment?.user_uid === "string" ? rawPayment.user_uid.trim() : "") ||
    (typeof rawMeta?.pioneer_uid === "string" ? rawMeta.pioneer_uid.trim() : "") ||
    null;
  const merchantUid =
    input.merchantUid?.trim() ||
    (typeof rawMeta?.merchantUid === "string" ? rawMeta.merchantUid.trim() : "") ||
    process.env.PI_MERCHANT_UID?.trim() ||
    "bazaar_merchant";
  const cleanEscrowId =
    input.escrowId?.trim() ||
    (typeof rawMeta?.escrowId === "string" ? rawMeta.escrowId.trim() : "") ||
    null;

  let paymentRecorded = false;
  let escrowUpdated = false;
  let ledgerRecorded = false;
  let auditRecorded = false;
  let nodeFrozen = false;
  const warnings: string[] = [];

  if (!prisma) {
    warnings.push("PRISMA_CLIENT_UNAVAILABLE");
  }

  const standing =
    input.precheckedStanding && !input.precheckedStanding.warning
      ? input.precheckedStanding
      : await checkPioneerPaymentStanding(cleanPioneerUid);
  if (standing.warning) {
    warnings.push(standing.warning);
  }
  if (!standing.allowed || standing.nodeFrozen) {
    nodeFrozen = true;
    warnings.push(standing.reason || `NODE_FROZEN:${cleanPioneerUid || "UNKNOWN"}`);
  }

  // Run independent post-completion persistence writes concurrently under bounded timeouts
  // so Pi Browser's onReadyForServerCompletion callback never stalls on serial slow DB writes.
  const writeTasks: Array<Promise<void>> = [];

  // Block settlement ledger/payment/escrow mutations when node is frozen/sanctioned
  if (!nodeFrozen && prisma?.payment?.upsert) {
    if (!cleanPioneerUid) {
      warnings.push("MISSING_PIONEER_UID_FOR_PAYMENT_UPSERT");
    } else {
      writeTasks.push(
        (async () => {
          try {
            await withDbTimeout(
              prisma.payment.upsert({
                where: { paymentId },
                update: {
                  txid,
                  amount: numericAmount,
                  status: "COMPLETED",
                },
                create: {
                  paymentId,
                  txid,
                  payerUid: cleanPioneerUid,
                  merchantUid,
                  amount: numericAmount,
                  status: "COMPLETED",
                },
              }),
              SETTLEMENT_DB_TIMEOUT_MS,
              "payment_upsert"
            );
            paymentRecorded = true;
          } catch (err) {
            if (isUniqueConstraintError(err) && prisma?.payment?.findFirst) {
              try {
                const existingPayment = await withDbTimeout<any>(
                  prisma.payment.findFirst({
                    where: { OR: [{ paymentId }, { txid }] },
                    select: { paymentId: true, txid: true },
                  }),
                  STANDING_DB_TIMEOUT_MS,
                  "payment_idempotency_lookup"
                );
                if (
                  existingPayment &&
                  existingPayment.paymentId === paymentId &&
                  existingPayment.txid === txid
                ) {
                  paymentRecorded = true;
                  return;
                }
              } catch {
                // Fall through to report original persistence warning
              }
            }
            const msg = (err as Error)?.message || String(err);
            console.warn("[SETTLEMENT_HOOK] Payment upsert skipped/failed:", err);
            warnings.push(`PAYMENT_UPSERT_FAILED:${msg}`);
          }
        })()
      );
    }
  }

  if (!nodeFrozen && cleanEscrowId && prisma?.escrowLock?.updateMany) {
    writeTasks.push(
      (async () => {
        try {
          const updateResult = await withDbTimeout<any>(
            prisma.escrowLock.updateMany({
              where: {
                escrowId: cleanEscrowId,
                status: { in: ["PENDING_ONCHAIN", "LOCKED"] },
              },
              data: {
                paymentId,
                txid,
              },
            }),
            SETTLEMENT_DB_TIMEOUT_MS,
            "escrow_update"
          );
          if (typeof updateResult?.count === "number" && updateResult.count === 0) {
            warnings.push(`ESCROW_NOT_ELIGIBLE_OR_MISSING:${cleanEscrowId}`);
          } else {
            escrowUpdated = true;
          }
        } catch (err) {
          const msg = (err as Error)?.message || String(err);
          console.warn("[SETTLEMENT_HOOK] EscrowLock update skipped/failed:", err);
          warnings.push(`ESCROW_UPDATE_FAILED:${msg}`);
        }
      })()
    );
  }

  if (!nodeFrozen && prisma?.meshLedger?.findFirst && prisma?.meshLedger?.create) {
    writeTasks.push(
      (async () => {
        try {
          const existing = await withDbTimeout<any>(
            prisma.meshLedger.findFirst({
              where: {
                OR: [{ txSignature: txid }, { txHash: txid }],
              },
            }),
            SETTLEMENT_DB_TIMEOUT_MS,
            "mesh_ledger_lookup"
          );

          if (!existing) {
            await withDbTimeout(
              prisma.meshLedger.create({
                data: {
                  txSignature: txid,
                  txHash: txid,
                  txType: "SERVICE_SETTLEMENT",
                  fromUid: cleanPioneerUid,
                  toUid: merchantUid,
                  piAmount: numericAmount,
                  amount: numericAmount,
                  status: "CONFIRMED",
                  description: `[${input.realm}/${input.network}] Pi payment ${paymentId} settled`,
                },
              }),
              SETTLEMENT_DB_TIMEOUT_MS,
              "mesh_ledger_create"
            );
          }
          ledgerRecorded = true;
        } catch (err) {
          if (isUniqueConstraintError(err)) {
            ledgerRecorded = true;
          } else {
            const msg = (err as Error)?.message || String(err);
            console.warn("[SETTLEMENT_HOOK] MeshLedger write skipped/failed:", err);
            warnings.push(`MESH_LEDGER_FAILED:${msg}`);
          }
        }
      })()
    );
  }

  if (prisma?.auditLog?.create) {
    const auditNodeId = cleanPioneerUid || input.realm;
    const auditDedupeKey = `${paymentId}:${txid}`;
    writeTasks.push(
      (async () => {
        if (inFlightSettlementAudits.has(auditDedupeKey)) {
          auditRecorded = true;
          return;
        }
        inFlightSettlementAudits.add(auditDedupeKey);
        try {
          const existingAudit = prisma?.auditLog?.findFirst
            ? await withDbTimeout<any>(
                prisma.auditLog.findFirst({
                  where: {
                    action: "PI_PAYMENT_SETTLED",
                    nodeId: auditNodeId,
                    OR: [
                      { payload: { contains: `"paymentId":${JSON.stringify(paymentId)}` } },
                      { payload: { contains: `"txid":${JSON.stringify(txid)}` } },
                    ],
                  },
                  select: { id: true },
                }),
                SETTLEMENT_DB_TIMEOUT_MS,
                "audit_log_lookup"
              )
            : null;

          if (!existingAudit) {
            await withDbTimeout(
              prisma.auditLog.create({
                data: {
                  action: "PI_PAYMENT_SETTLED",
                  nodeId: auditNodeId,
                  payload: JSON.stringify({
                    paymentId,
                    txid,
                    network: input.network,
                    realm: input.realm,
                    escrowId: cleanEscrowId,
                    merchantUid,
                    amount: numericAmount,
                    nodeFrozen,
                  }),
                },
              }),
              SETTLEMENT_DB_TIMEOUT_MS,
              "audit_log_create"
            );
          }
          auditRecorded = true;
        } catch (err) {
          const msg = (err as Error)?.message || String(err);
          console.warn("[SETTLEMENT_HOOK] AuditLog write skipped/failed:", err);
          warnings.push(`AUDIT_LOG_FAILED:${msg}`);
        } finally {
          inFlightSettlementAudits.delete(auditDedupeKey);
        }
      })()
    );
  }

  if (writeTasks.length > 0) {
    await Promise.all(writeTasks);
  }

  return {
    settledAt: new Date().toISOString(),
    paymentId,
    txid,
    network: input.network,
    realm: input.realm,
    escrowId: cleanEscrowId,
    nodeFrozen,
    partialFailure: warnings.length > 0,
    warnings,
    persistence: {
      paymentRecorded,
      escrowUpdated,
      ledgerRecorded,
      auditRecorded,
    },
  };
}