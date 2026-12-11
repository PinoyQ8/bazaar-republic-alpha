// Location: lib/solohost-registry.ts
import { prisma } from "@/lib/prisma";
import {
  deriveSoloHostUserId,
  evaluateCentralBindingPaymentEligibility,
  isStellarSecretSeed,
  isUnassignedOrPlaceholder,
  isValidSoloHostNodeId,
  isValidStellarPublicKey,
  resolveOperatorIdentity,
  separateSoloHostIdentities,
  type CentralNodeRegistryBinding,
  type CentralNodeRegistryOperator,
  type OperatorResolutionSource,
} from "@/lib/solohost-identity";

export type RegistrySanctionCheckResult =
  | { blocked: false }
  | { blocked: true; error: string };

export interface EnrollSoloHostParams {
  verifiedUid: string;
  verifiedUsername?: string | null;
  walletAddress?: string | null;
  targetNodeId?: string | null;
  targetNodeLabel?: string | null;
  isSandbox: boolean;
  now?: Date;
  /** Optional Prisma-compatible client override for testing */
  dbClient?: any;
}

export type EnrollSoloHostResult =
  | {
      ok: true;
      skipped?: boolean;
      skipReason?: string;
      operator: CentralNodeRegistryOperator | null;
      binding: CentralNodeRegistryBinding | null;
      operatorUpserted: boolean;
      nodeBound: boolean;
      nodeBindingSkippedReason: string | null;
      paymentEligible: boolean;
      paymentEligibilityReason: string | null;
    }
  | {
      ok: false;
      status: 400 | 403 | 500;
      error: string;
      details?: string;
    };

function normalizeUpper(raw?: string | null): string {
  return typeof raw === "string" ? raw.trim().toUpperCase() : "";
}

function mapOperatorRecord(op: any): CentralNodeRegistryOperator | null {
  if (!op) return null;
  return {
    userId: op.userId ?? null,
    piUid: op.piUid ?? null,
    username: op.username ?? null,
    walletAddress: op.walletAddress ?? null,
    standing: op.standing ?? null,
    isVerified: Boolean(op.isVerified),
    isFrozen: Boolean(op.isFrozen),
    isUnderRemoteRescue: Boolean(op.isUnderRemoteRescue),
    quarantineStatus: op.quarantineStatus ?? "NONE",
    payoutEligible: Boolean(op.payoutEligible),
    payoutEligibilityReason: op.payoutEligibilityReason ?? null,
  };
}

function mapNodeRecordToCentralBinding(
  record: any
): CentralNodeRegistryBinding | null {
  if (!record || typeof record.nodeId !== "string" || !record.nodeId.trim()) {
    return null;
  }

  const op = record.operator ?? null;

  return {
    nodeId: record.nodeId,
    soloHostId: record.soloHostId ?? record.nodeId,
    nodeLabel: record.nodeLabel ?? null,
    nodeTier: record.nodeTier ?? "SOLOHOST",
    nodeStatus: record.status ?? null,
    bindingStatus: record.bindingStatus ?? "UNBOUND",
    bindingVerified: Boolean(record.bindingVerified),
    nodeFrozen: Boolean(record.isFrozen),
    nodeUnderRemoteRescue: Boolean(record.isUnderRemoteRescue),
    nodeQuarantineStatus: record.quarantineStatus ?? "NONE",
    runtime: record.runtime ?? null,
    lastHeartbeat: record.lastHeartbeat ?? null,
    lastActivityTimestamp: record.lastActivityTimestamp ?? null,
    uptimeShield:
      typeof record.uptimeShield === "number" ? record.uptimeShield : null,
    trustScore:
      typeof record.trustScore === "number" ? record.trustScore : null,
    activePeers:
      typeof record.activePeers === "number" ? record.activePeers : null,
    operator: op
      ? {
          userId: op.userId ?? record.operatorUserId ?? null,
          piUid: op.piUid ?? null,
          username: op.username ?? null,
          walletAddress: op.walletAddress ?? null,
          standing: op.standing ?? null,
          isVerified: Boolean(op.isVerified),
          isFrozen: Boolean(op.isFrozen),
          isUnderRemoteRescue: Boolean(op.isUnderRemoteRescue),
          quarantineStatus: op.quarantineStatus ?? "NONE",
          payoutEligible: Boolean(op.payoutEligible),
          payoutEligibilityReason: op.payoutEligibilityReason ?? null,
        }
      : null,
  };
}

/**
 * Enforces freeze, quarantine, suspension, revocation, and remote-rescue checks
 * on an existing central SoloHostOperator record without clearing sanctions.
 */
export function checkCentralOperatorSanction(operator: {
  isFrozen?: boolean | null;
  standing?: string | null;
  quarantineStatus?: string | null;
  isUnderRemoteRescue?: boolean | null;
} | null): RegistrySanctionCheckResult {
  if (!operator) return { blocked: false };

  const standing = normalizeUpper(operator.standing);
  const quarantine = normalizeUpper(operator.quarantineStatus || "NONE");

  if (operator.isFrozen || standing === "FROZEN") {
    return { blocked: true, error: "OPERATOR_SANCTIONED_FROZEN" };
  }
  if (operator.isUnderRemoteRescue) {
    return { blocked: true, error: "OPERATOR_UNDER_REMOTE_RESCUE" };
  }
  if (standing === "QUARANTINED" || quarantine === "QUARANTINED") {
    return { blocked: true, error: "OPERATOR_QUARANTINED" };
  }
  if (standing === "SUSPENDED") {
    return { blocked: true, error: "OPERATOR_SUSPENDED" };
  }
  if (standing === "REVOKED" || quarantine === "REVOKED") {
    return { blocked: true, error: "OPERATOR_REVOKED" };
  }
  return { blocked: false };
}

/**
 * Enforces freeze, quarantine, suspension, revocation, and remote-rescue checks
 * on an existing central SoloHostNode record without clearing sanctions.
 */
export function checkCentralNodeSanction(node: {
  isFrozen?: boolean | null;
  status?: string | null;
  bindingStatus?: string | null;
  quarantineStatus?: string | null;
  isUnderRemoteRescue?: boolean | null;
} | null): RegistrySanctionCheckResult {
  if (!node) return { blocked: false };

  const status = normalizeUpper(node.status);
  const bindingStatus = normalizeUpper(node.bindingStatus);
  const quarantine = normalizeUpper(node.quarantineStatus || "NONE");

  if (node.isFrozen || status === "FROZEN") {
    return { blocked: true, error: "NODE_SANCTIONED_FROZEN" };
  }
  if (node.isUnderRemoteRescue) {
    return { blocked: true, error: "NODE_UNDER_REMOTE_RESCUE" };
  }
  if (status === "QUARANTINED" || quarantine === "QUARANTINED") {
    return { blocked: true, error: "NODE_QUARANTINED" };
  }
  if (status === "SUSPENDED" || bindingStatus === "SUSPENDED") {
    return { blocked: true, error: "NODE_SUSPENDED" };
  }
  if (quarantine === "REVOKED" || bindingStatus === "REVOKED") {
    return { blocked: true, error: "NODE_REVOKED" };
  }
  return { blocked: false };
}

/**
 * Automated central SoloHost operator & node enrollment for verified Pi authentication
 * (e.g. POST /api/auth/challenge/confirm).
 *
 * Guarantees:
 * - Enforces operator & node freeze/quarantine/remote-rescue sanctions (403) before writes
 *   and never clears existing sanctions.
 * - Deterministically derives canonical BZR-USR-... userId from verified Pi uid.
 * - Upserts SoloHostOperator without overwriting an existing verified payoutEligible flag.
 * - Binds SoloHostNode when a valid target nodeId is supplied, preserving COMMAND_CENTER
 *   tier if already set, refusing to hijack a node already bound to a different verified operator,
 *   and keeping machine identity strictly decoupled from userId and walletAddress.
 */
export async function enrollSoloHostOperatorAndNode(
  params: EnrollSoloHostParams
): Promise<EnrollSoloHostResult> {
  const verifiedUid = String(params.verifiedUid || "").trim();
  const verifiedUsername =
    typeof params.verifiedUsername === "string" &&
    params.verifiedUsername.trim() &&
    !isUnassignedOrPlaceholder(params.verifiedUsername)
      ? params.verifiedUsername.trim()
      : verifiedUid;

  const canonicalUserId = deriveSoloHostUserId({ piUid: verifiedUid });
  if (!verifiedUid || !canonicalUserId) {
    return {
      ok: false,
      status: 400,
      error: "INVALID_OPERATOR_IDENTITY",
    };
  }

  const db = params.dbClient ?? (prisma as any);
  if (!db?.soloHostOperator || !db?.soloHostNode) {
    console.warn(
      "[CENTRAL_REGISTRY_ENROLL_WARNING] SoloHostOperator/SoloHostNode Prisma models unavailable; skipping central enrollment."
    );
    return {
      ok: true,
      skipped: true,
      skipReason: "CENTRAL_REGISTRY_MODEL_UNAVAILABLE",
      operator: {
        userId: canonicalUserId,
        piUid: verifiedUid,
        username: verifiedUsername,
        isVerified: true,
        standing: "ACTIVE",
        isFrozen: false,
        isUnderRemoteRescue: false,
        quarantineStatus: "NONE",
        payoutEligible: false,
      },
      binding: null,
      operatorUpserted: false,
      nodeBound: false,
      nodeBindingSkippedReason: "CENTRAL_REGISTRY_MODEL_UNAVAILABLE",
      paymentEligible: false,
      paymentEligibilityReason: "NO_VERIFIED_CENTRAL_BINDING",
    };
  }

  const now = params.now ?? new Date();
  const isSandbox = Boolean(params.isSandbox);
  const validWallet =
    typeof params.walletAddress === "string" &&
    isValidStellarPublicKey(params.walletAddress.trim())
      ? params.walletAddress.trim()
      : null;

  // Separate and validate target machine nodeId strictly (never a userId or walletAddress)
  const separatedTarget = separateSoloHostIdentities({
    piUid: verifiedUid,
    walletPublicKey: validWallet,
    nodeId: params.targetNodeId ?? null,
    nodeLabel: params.targetNodeLabel ?? null,
    fallbackEnvHost: false,
  });
  const targetNodeId =
    separatedTarget.nodeId && isValidSoloHostNodeId(separatedTarget.nodeId)
      ? separatedTarget.nodeId
      : null;

  try {
    // 1. Pre-write sanction check on existing SoloHostOperator
    const existingOperator = await db.soloHostOperator.findFirst({
      where: {
        OR: [{ piUid: verifiedUid }, { userId: canonicalUserId }],
      },
    });

    const opSanction = checkCentralOperatorSanction(existingOperator);
    if (opSanction.blocked) {
      return {
        ok: false,
        status: 403,
        error: opSanction.error,
      };
    }

    // 2. Pre-write sanction check on existing target SoloHostNode (if targetNodeId is valid)
    const existingNode = targetNodeId
      ? await db.soloHostNode.findFirst({
          where: {
            OR: [{ nodeId: targetNodeId }, { soloHostId: targetNodeId }],
          },
          include: { operator: true },
        })
      : null;

    const nodeSanction = checkCentralNodeSanction(existingNode);
    if (nodeSanction.blocked) {
      return {
        ok: false,
        status: 403,
        error: nodeSanction.error,
      };
    }

    // 3. Upsert SoloHostOperator without overwriting existing payoutEligible
    let operatorRecord: any;
    if (existingOperator) {
      operatorRecord = await db.soloHostOperator.update({
        where: { id: existingOperator.id },
        data: {
          userId: canonicalUserId,
          piUid: verifiedUid,
          username: verifiedUsername,
          ...(validWallet && !existingOperator.walletAddress
            ? { walletAddress: validWallet }
            : {}),
          standing: "ACTIVE",
          isVerified: true,
          isFrozen: false,
          isUnderRemoteRescue: false,
          quarantineStatus: "NONE",
          isSandbox,
          ...(existingOperator.verifiedAt ? {} : { verifiedAt: now }),
        },
      });
    } else {
      operatorRecord = await db.soloHostOperator.create({
        data: {
          userId: canonicalUserId,
          piUid: verifiedUid,
          username: verifiedUsername,
          ...(validWallet ? { walletAddress: validWallet } : {}),
          standing: "ACTIVE",
          isVerified: true,
          isFrozen: false,
          isUnderRemoteRescue: false,
          quarantineStatus: "NONE",
          payoutEligible: false,
          isSandbox,
          verifiedAt: now,
        },
      });
    }

    // 4. Bind SoloHostNode when challenge carries a valid target nodeId
    let nodeBound = false;
    let nodeBindingSkippedReason: string | null = null;
    let finalBinding: CentralNodeRegistryBinding | null = null;

    if (!targetNodeId) {
      nodeBindingSkippedReason = params.targetNodeId
        ? "INVALID_TARGET_NODE_ID"
        : "NO_TARGET_NODE_ID";
    } else if (existingNode) {
      const boundToAnotherOperator =
        Boolean(existingNode.bindingVerified) &&
        normalizeUpper(existingNode.bindingStatus) === "BOUND_ACTIVE" &&
        Boolean(existingNode.operatorUserId) &&
        existingNode.operatorUserId !== operatorRecord.userId;

      if (boundToAnotherOperator) {
        // Never allow another user's login challenge to hijack an already-bound node
        nodeBound = false;
        nodeBindingSkippedReason = "NODE_ALREADY_BOUND_TO_ANOTHER_OPERATOR";
        finalBinding = mapNodeRecordToCentralBinding(existingNode);
      } else {
        const preservedTier =
          normalizeUpper(existingNode.nodeTier) === "COMMAND_CENTER"
            ? "COMMAND_CENTER"
            : existingNode.nodeTier || "SOLOHOST";
        const currentNodeStatus = normalizeUpper(existingNode.status);
        const safeNodeStatus =
          currentNodeStatus === "SYNCING" || currentNodeStatus === "ACTIVE" || !currentNodeStatus
            ? "ACTIVE"
            : existingNode.status;

        const updatedNode = await db.soloHostNode.update({
          where: { id: existingNode.id },
          data: {
            soloHostId: existingNode.soloHostId || existingNode.nodeId,
            ...(separatedTarget.nodeLabel && !existingNode.nodeLabel
              ? { nodeLabel: separatedTarget.nodeLabel }
              : {}),
            nodeTier: preservedTier,
            status: safeNodeStatus,
            bindingStatus: "BOUND_ACTIVE",
            bindingVerified: true,
            bindingVerifiedAt: existingNode.bindingVerifiedAt || now,
            operatorId: operatorRecord.id,
            operatorUserId: operatorRecord.userId,
            isSandbox,
            lastHeartbeat: now,
            lastActivityTimestamp: now,
          },
          include: { operator: true },
        });
        nodeBound = true;
        finalBinding = mapNodeRecordToCentralBinding({
          ...updatedNode,
          operator: updatedNode.operator ?? operatorRecord,
        });
      }
    } else {
      const createdNode = await db.soloHostNode.create({
        data: {
          nodeId: targetNodeId,
          soloHostId: targetNodeId,
          nodeLabel: separatedTarget.nodeLabel || targetNodeId,
          runtime: "SOLOHOST",
          nodeTier: "SOLOHOST",
          status: "ACTIVE",
          bindingStatus: "BOUND_ACTIVE",
          bindingVerified: true,
          bindingVerifiedAt: now,
          operatorId: operatorRecord.id,
          operatorUserId: operatorRecord.userId,
          isFrozen: false,
          isUnderRemoteRescue: false,
          quarantineStatus: "NONE",
          lastHeartbeat: now,
          lastActivityTimestamp: now,
          isSandbox,
        },
        include: { operator: true },
      });
      nodeBound = true;
      finalBinding = mapNodeRecordToCentralBinding({
        ...createdNode,
        operator: createdNode.operator ?? operatorRecord,
      });
    }

    const eligibility = evaluateCentralBindingPaymentEligibility(finalBinding, {
      uid: operatorRecord.piUid,
      username: operatorRecord.username,
      userId: operatorRecord.userId,
      verified: true,
      sourceKind: "VERIFIED_SESSION",
      isFrozen: Boolean(operatorRecord.isFrozen),
      isUnderRemoteRescue: Boolean(operatorRecord.isUnderRemoteRescue),
    });

    return {
      ok: true,
      operator: mapOperatorRecord(operatorRecord),
      binding: finalBinding,
      operatorUpserted: true,
      nodeBound,
      nodeBindingSkippedReason,
      paymentEligible: eligibility.paymentEligible,
      paymentEligibilityReason: eligibility.reason,
    };
  } catch (err: unknown) {
    const details = err instanceof Error ? err.message : String(err);
    console.error("[CENTRAL_REGISTRY_ENROLL_ERROR]:", details);
    return {
      ok: false,
      status: 500,
      error: "CENTRAL_REGISTRY_ENROLLMENT_FAULT",
      details,
    };
  }
}

/**
 * Queries the centralized SoloHostNode -> SoloHostOperator registry by nodeId or soloHostId.
 * Returns null gracefully if the Prisma model is unavailable or no matching node is registered.
 */
export async function findCentralSoloHostBindingByNodeId(
  rawNodeId?: string | null
): Promise<CentralNodeRegistryBinding | null> {
  const nodeId = typeof rawNodeId === "string" ? rawNodeId.trim() : "";
  if (!nodeId || !isValidSoloHostNodeId(nodeId)) {
    return null;
  }

  const db = prisma as any;
  if (!db?.soloHostNode?.findFirst) {
    return null;
  }

  try {
    const record = await db.soloHostNode.findFirst({
      where: {
        OR: [{ nodeId }, { soloHostId: nodeId }],
      },
      include: { operator: true },
    });
    return mapNodeRecordToCentralBinding(record);
  } catch (err: unknown) {
    console.warn(
      "[CENTRAL_REGISTRY_LOOKUP_WARNING] Failed to query SoloHostNode by nodeId:",
      err instanceof Error ? err.message : String(err)
    );
    return null;
  }
}

/**
 * Queries the centralized SoloHostNode -> SoloHostOperator registry for a verified operator's piUid.
 * Prefers a matching preferredNodeId if provided, otherwise falls back to the operator's primary/latest bound node.
 */
export async function findCentralSoloHostBindingByOperatorUid(
  rawPiUid?: string | null,
  preferredNodeId?: string | null
): Promise<CentralNodeRegistryBinding | null> {
  const piUid = typeof rawPiUid === "string" ? rawPiUid.trim() : "";
  if (!piUid) return null;

  const db = prisma as any;
  if (!db?.soloHostOperator?.findUnique) {
    return null;
  }

  try {
    const operator = await db.soloHostOperator.findUnique({
      where: { piUid },
      include: {
        nodes: {
          orderBy: [{ isPrimaryNode: "desc" }, { updatedAt: "desc" }],
        },
      },
    });

    if (!operator || !Array.isArray(operator.nodes) || operator.nodes.length === 0) {
      return null;
    }

    const cleanPreferred =
      typeof preferredNodeId === "string" ? preferredNodeId.trim() : "";
    const matchedNode =
      (cleanPreferred
        ? operator.nodes.find(
            (n: any) =>
              n.nodeId === cleanPreferred || n.soloHostId === cleanPreferred
          )
        : null) || operator.nodes[0];

    return mapNodeRecordToCentralBinding({
      ...matchedNode,
      operator,
    });
  } catch (err: unknown) {
    console.warn(
      "[CENTRAL_REGISTRY_LOOKUP_WARNING] Failed to query SoloHostOperator by piUid:",
      err instanceof Error ? err.message : String(err)
    );
    return null;
  }
}

/**
 * Updates machine heartbeat telemetry on an existing central SoloHostNode record
 * WITHOUT ever mutating operator bindings, verification state, payout eligibility,
 * or sanctioned/frozen/rescue statuses.
 */
export async function syncCentralSoloHostNodeHeartbeat(params: {
  nodeId?: string | null;
  runtime?: string | null;
  uptimeShield?: number;
  cpuUsage?: string;
  ramUsage?: string;
  activePeers?: number;
  protocol?: string;
  now?: Date;
}): Promise<CentralNodeRegistryBinding | null> {
  const nodeId = typeof params.nodeId === "string" ? params.nodeId.trim() : "";
  if (!nodeId || !isValidSoloHostNodeId(nodeId)) {
    return null;
  }

  const db = prisma as any;
  if (!db?.soloHostNode?.findFirst || !db?.soloHostNode?.update) {
    return null;
  }

  try {
    const existing = await db.soloHostNode.findFirst({
      where: {
        OR: [{ nodeId }, { soloHostId: nodeId }],
      },
      include: { operator: true },
    });

    if (!existing) {
      return null;
    }

    const nodeSanction = checkCentralNodeSanction(existing);
    if (nodeSanction.blocked) {
      return mapNodeRecordToCentralBinding(existing);
    }

    const currentStatus = normalizeUpper(existing.status);
    const now = params.now ?? new Date();
    const safeStatusUpdate =
      currentStatus === "SYNCING" || currentStatus === "ACTIVE"
        ? { status: "ACTIVE" }
        : {};

    const updated = await db.soloHostNode.update({
      where: { id: existing.id },
      data: {
        ...safeStatusUpdate,
        ...(params.runtime ? { runtime: params.runtime } : {}),
        ...(typeof params.uptimeShield === "number"
          ? { uptimeShield: params.uptimeShield }
          : {}),
        ...(params.cpuUsage ? { cpuUsage: params.cpuUsage } : {}),
        ...(params.ramUsage ? { ramUsage: params.ramUsage } : {}),
        ...(typeof params.activePeers === "number"
          ? { activePeers: params.activePeers }
          : {}),
        ...(params.protocol ? { protocol: params.protocol } : {}),
        lastHeartbeat: now,
        lastActivityTimestamp: now,
      },
      include: { operator: true },
    });

    return mapNodeRecordToCentralBinding(updated);
  } catch (err: unknown) {
    console.warn(
      "[CENTRAL_REGISTRY_SYNC_WARNING] Failed to update SoloHostNode heartbeat:",
      err instanceof Error ? err.message : String(err)
    );
    return null;
  }
}

export const FLEET_ONLINE_WINDOW_SECONDS = 180;

export interface SanitizedFleetNode {
  nodeId: string;
  soloHostId: string;
  nodeLabel: string | null;
  nodeTier: string;
  bindingStatus: string;
  bindingVerified: boolean;
  operator: string;
  operatorSource: OperatorResolutionSource;
  userId: string | null;
  paymentEligible: boolean;
  paymentEligibilityReason: string | null;
  status: string;
  uptimeShield: number;
  trustScore: number;
  lastHeartbeat: string | null;
  isOnline: boolean;
  runtime: string;
  activePeers: number;
  protocol: string;
}

export interface CentralSoloHostFleetSummary {
  totalNodes: number;
  onlineNodes: number;
  commandCenters: number;
  payoutEligibleNodes: number;
}

export interface CentralSoloHostFleetSnapshot {
  timestamp: string;
  onlineWindowSeconds: number;
  summary: CentralSoloHostFleetSummary;
  fleet: SanitizedFleetNode[];
}

function sanitizePublicString(raw?: string | null): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (isStellarSecretSeed(trimmed)) return null;
  return trimmed;
}

function toIsoTimestamp(raw?: Date | string | null): {
  iso: string | null;
  ms: number | null;
} {
  if (!raw) return { iso: null, ms: null };
  const date = raw instanceof Date ? raw : new Date(raw);
  const ms = date.getTime();
  if (Number.isNaN(ms)) return { iso: null, ms: null };
  return { iso: date.toISOString(), ms };
}

/**
 * Queries SoloHostNode (with linked SoloHostOperator) in bzr-db and returns a
 * strictly sanitized fleet list (zero secret fields, no piUid/walletAddress/keys)
 * plus summary counts for the Command Center Fleet View.
 */
export async function listCentralSoloHostFleet(opts?: {
  now?: Date;
  onlineWindowSeconds?: number;
  dbClient?: any;
}): Promise<CentralSoloHostFleetSnapshot> {
  const now = opts?.now ?? new Date();
  const onlineWindowSeconds =
    typeof opts?.onlineWindowSeconds === "number" &&
    Number.isFinite(opts.onlineWindowSeconds) &&
    opts.onlineWindowSeconds > 0
      ? opts.onlineWindowSeconds
      : FLEET_ONLINE_WINDOW_SECONDS;
  const onlineWindowMs = onlineWindowSeconds * 1000;
  const db = opts?.dbClient ?? (prisma as any);

  if (!db?.soloHostNode?.findMany) {
    return {
      timestamp: now.toISOString(),
      onlineWindowSeconds,
      summary: {
        totalNodes: 0,
        onlineNodes: 0,
        commandCenters: 0,
        payoutEligibleNodes: 0,
      },
      fleet: [],
    };
  }

  const records: any[] = await db.soloHostNode.findMany({
    include: { operator: true },
    orderBy: [{ isPrimaryNode: "desc" }, { lastHeartbeat: "desc" }, { updatedAt: "desc" }],
  });

  const mapped: Array<{
    node: SanitizedFleetNode;
    isPrimary: boolean;
    lastHeartbeatMs: number | null;
  }> = [];

  for (const record of records) {
    const binding = mapNodeRecordToCentralBinding(record);
    if (!binding) continue;

    // Pass minimal ProcessEnv without operator vars so unbound fleet nodes never inherit the local host's env operator
    const resolvedOp = resolveOperatorIdentity({
      centralBinding: binding,
      env: { NODE_ENV: process.env.NODE_ENV },
    });

    const { iso: lastHeartbeatIso, ms: lastHeartbeatMs } = toIsoTimestamp(
      binding.lastHeartbeat
    );
    const ageMs = lastHeartbeatMs !== null ? now.getTime() - lastHeartbeatMs : null;
    const isOnline =
      ageMs !== null && ageMs <= onlineWindowMs && ageMs >= -60_000;

    const safeNodeId = sanitizePublicString(binding.nodeId);
    if (!safeNodeId) continue;

    const safeSoloHostId =
      sanitizePublicString(binding.soloHostId) || safeNodeId;
    const safeNodeLabel = sanitizePublicString(binding.nodeLabel);
    const safeOperator =
      sanitizePublicString(resolvedOp.operator) || "UNASSIGNED";
    const safeUserId = sanitizePublicString(resolvedOp.userId);
    const safeNodeTier =
      sanitizePublicString(binding.nodeTier)?.toUpperCase() || "SOLOHOST";
    const safeBindingStatus =
      sanitizePublicString(binding.bindingStatus)?.toUpperCase() || "UNBOUND";
    const safeStatus =
      sanitizePublicString(binding.nodeStatus)?.toUpperCase() || "SYNCING";

    mapped.push({
      isPrimary: Boolean(record.isPrimaryNode),
      lastHeartbeatMs,
      node: {
        nodeId: safeNodeId,
        soloHostId: safeSoloHostId,
        nodeLabel: safeNodeLabel,
        nodeTier: safeNodeTier,
        bindingStatus: safeBindingStatus,
        bindingVerified: resolvedOp.bindingVerified,
        operator: safeOperator,
        operatorSource: resolvedOp.source,
        userId: safeUserId,
        paymentEligible: resolvedOp.paymentEligible,
        paymentEligibilityReason: resolvedOp.paymentEligibilityReason,
        status: safeStatus,
        uptimeShield:
          typeof binding.uptimeShield === "number" &&
          Number.isFinite(binding.uptimeShield)
            ? binding.uptimeShield
            : 100.0,
        trustScore:
          typeof binding.trustScore === "number" &&
          Number.isFinite(binding.trustScore)
            ? binding.trustScore
            : 100.0,
        lastHeartbeat: lastHeartbeatIso,
        isOnline,
        runtime: sanitizePublicString(binding.runtime) || "SOLOHOST",
        activePeers:
          typeof binding.activePeers === "number" &&
          Number.isFinite(binding.activePeers)
            ? binding.activePeers
            : 0,
        protocol: sanitizePublicString(record.protocol) || "30",
      },
    });
  }

  mapped.sort((a, b) => {
    const aIsCmd = a.node.nodeTier === "COMMAND_CENTER" ? 1 : 0;
    const bIsCmd = b.node.nodeTier === "COMMAND_CENTER" ? 1 : 0;
    if (aIsCmd !== bIsCmd) return bIsCmd - aIsCmd;
    if (a.node.isOnline !== b.node.isOnline) return a.node.isOnline ? -1 : 1;
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    const aMs = a.lastHeartbeatMs ?? -1;
    const bMs = b.lastHeartbeatMs ?? -1;
    if (aMs !== bMs) return bMs - aMs;
    return a.node.nodeId.localeCompare(b.node.nodeId);
  });

  const fleet = mapped.map((entry) => entry.node);
  const summary: CentralSoloHostFleetSummary = {
    totalNodes: fleet.length,
    onlineNodes: fleet.filter((n) => n.isOnline).length,
    commandCenters: fleet.filter((n) => n.nodeTier === "COMMAND_CENTER").length,
    payoutEligibleNodes: fleet.filter((n) => n.paymentEligible).length,
  };

  return {
    timestamp: now.toISOString(),
    onlineWindowSeconds,
    summary,
    fleet,
  };
}
