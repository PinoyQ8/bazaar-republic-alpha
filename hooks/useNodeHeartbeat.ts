// Location: hooks/useNodeHeartbeat.ts
"use client";

import { useEffect, useRef, useState, useCallback } from "react";

export interface NodeHeartbeatOptions {
  uid?: string;
  walletAddress?: string;
  soloHostId?: string;
  nodeId?: string;
  nodeLabel?: string;
  pioneerId?: string;
  role?: string;
  runtime?: "SOLOHOST" | "LAN" | "CLOUD" | string;
  protocolVersion?: string;
  uptimeShield?: number;
  intervalMs?: number;
  enabled?: boolean;
}

export interface HeartbeatTelemetryState {
  isPulsing: boolean;
  /** Canonical latest heartbeat status (e.g. ACTIVE, STANDBY, QUARANTINED, FROZEN, DEGRADED) */
  status: string;
  /** Alias for status kept for backwards compatibility */
  nodeStatus: string;
  /** Canonical ISO timestamp of the latest accepted heartbeat */
  lastHeartbeat: string | null;
  /** Alias for lastHeartbeat kept for backwards compatibility */
  lastHeartbeatAt: string | null;
  uptimeShield: number;
  trustScore: number;
  paymentEligible: boolean;
  paymentEligibilityReason: string | null;
  operator: string | null;
  operatorSource: string | null;
  userId: string | null;
  nodeTier: string | null;
  bindingVerified: boolean;
  nodeId: string | null;
  soloHostId: string | null;
  nodeLabel: string | null;
  protocolVersion: string;
  /** Latest error message from transport or HTTP rejection */
  error: string | null;
  /** Operational warning (SLA floor alert or heartbeat error) */
  warning: string | null;
  /** True when automatic heartbeat polling is paused (e.g. 403 sanctioned/quarantined) */
  isPaused: boolean;
  /** True when server returned 403 sanctioned/quarantined */
  sanctioned: boolean;
  httpStatus: number | null;
}

interface ResolvedHealthHostIdentity {
  soloHostId: string | null;
  nodeId: string | null;
  nodeLabel: string | null;
  runtime: string | null;
}

const DEFAULT_INTERVAL_MS = 60_000;
const MAX_BACKOFF_MS = 300_000;
const DEFAULT_PROTOCOL_VERSION = "30";
const TARGET_UPTIME_SHIELD = 92.0;
const MINIMUM_SLA_FLOOR = 90.0;

function cleanHostCandidate(raw?: string | null): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^UNASSIGNED(?:[-_\s:].*)?$/i.test(trimmed)) return null;
  return trimmed;
}

export function useNodeHeartbeat(
  optionsOrNodeId: NodeHeartbeatOptions | string = {},
  legacyIntervalMs: number = DEFAULT_INTERVAL_MS
): HeartbeatTelemetryState & { triggerPulse: () => Promise<void> } {
  const options: NodeHeartbeatOptions =
    typeof optionsOrNodeId === "string"
      ? {
          nodeId: cleanHostCandidate(optionsOrNodeId) ?? undefined,
          soloHostId: cleanHostCandidate(optionsOrNodeId) ?? undefined,
          intervalMs: legacyIntervalMs,
        }
      : optionsOrNodeId;

  const {
    uid,
    walletAddress,
    soloHostId: propSoloHostId,
    nodeId: propNodeId,
    nodeLabel: propNodeLabel,
    pioneerId,
    role = "SOLOHOST_OPERATOR",
    runtime: propRuntime = "SOLOHOST",
    protocolVersion = DEFAULT_PROTOCOL_VERSION,
    uptimeShield = TARGET_UPTIME_SHIELD,
    intervalMs = DEFAULT_INTERVAL_MS,
    enabled = true,
  } = options;

  const explicitSoloHostId = cleanHostCandidate(propSoloHostId);
  const explicitNodeId = cleanHostCandidate(propNodeId);
  const explicitNodeLabel = cleanHostCandidate(propNodeLabel);
  const resolvedUid = cleanHostCandidate(uid) || cleanHostCandidate(pioneerId);

  const [healthHost, setHealthHost] = useState<ResolvedHealthHostIdentity | null>(
    null
  );
  const [healthLookupDone, setHealthLookupDone] = useState<boolean>(
    Boolean(explicitSoloHostId || explicitNodeId)
  );

  // Dynamically hydrate nodeId / soloHostId from /api/health when not provided via props
  useEffect(() => {
    if (explicitSoloHostId || explicitNodeId) {
      setHealthLookupDone(true);
      return;
    }
    if (!enabled) return;

    let cancelled = false;
    setHealthLookupDone(false);

    fetch("/api/health", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        const resolvedSolo =
          cleanHostCandidate(data?.identity?.soloHostId) ||
          cleanHostCandidate(data?.node?.soloHostId) ||
          cleanHostCandidate(data?.identity?.nodeId) ||
          cleanHostCandidate(data?.node?.nodeId);
        const resolvedNode =
          cleanHostCandidate(data?.identity?.nodeId) ||
          cleanHostCandidate(data?.node?.nodeId) ||
          resolvedSolo;
        const resolvedLabel =
          cleanHostCandidate(data?.identity?.nodeLabel) ||
          cleanHostCandidate(data?.node?.nodeLabel);
        const resolvedRuntime =
          typeof data?.runtimeType === "string" && data.runtimeType.trim()
            ? data.runtimeType.trim()
            : null;

        setHealthHost({
          soloHostId: resolvedSolo,
          nodeId: resolvedNode,
          nodeLabel: resolvedLabel,
          runtime: resolvedRuntime,
        });
        setHealthLookupDone(true);
      })
      .catch(() => {
        if (!cancelled) {
          setHealthLookupDone(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [explicitSoloHostId, explicitNodeId, enabled]);

  const effectiveSoloHostId =
    explicitSoloHostId || explicitNodeId || healthHost?.soloHostId || null;
  const effectiveNodeId =
    explicitNodeId || explicitSoloHostId || healthHost?.nodeId || null;
  const effectiveNodeLabel =
    explicitNodeLabel || healthHost?.nodeLabel || undefined;
  const effectiveRuntime = propRuntime || healthHost?.runtime || "SOLOHOST";

  const targetIdentifier =
    effectiveSoloHostId ||
    effectiveNodeId ||
    resolvedUid ||
    cleanHostCandidate(walletAddress);

  const safeIntervalMs =
    typeof intervalMs === "number" && Number.isFinite(intervalMs) && intervalMs >= 5000
      ? intervalMs
      : DEFAULT_INTERVAL_MS;

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef<boolean>(false);
  const pausedRef = useRef<boolean>(false);
  const failureCountRef = useRef<number>(0);
  const mountedRef = useRef<boolean>(true);

  const [state, setState] = useState<HeartbeatTelemetryState>({
    isPulsing: false,
    status: "STANDBY",
    nodeStatus: "STANDBY",
    lastHeartbeat: null,
    lastHeartbeatAt: null,
    uptimeShield,
    trustScore: 100,
    paymentEligible: false,
    paymentEligibilityReason: null,
    operator: null,
    operatorSource: null,
    userId: null,
    nodeTier: null,
    bindingVerified: false,
    nodeId: effectiveNodeId,
    soloHostId: effectiveSoloHostId,
    nodeLabel: effectiveNodeLabel ?? null,
    protocolVersion,
    error: null,
    warning: null,
    isPaused: false,
    sanctioned: false,
    httpStatus: null,
  });

  const clearScheduledTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const runPulse = useCallback(
    async (isManual: boolean) => {
      if (!targetIdentifier) return;
      if (inFlightRef.current) return;
      if (!isManual && (pausedRef.current || !enabled)) return;

      clearScheduledTimer();
      inFlightRef.current = true;

      if (mountedRef.current) {
        setState((prev) => ({
          ...prev,
          isPulsing: true,
          nodeId: effectiveNodeId ?? prev.nodeId,
          soloHostId: effectiveSoloHostId ?? prev.soloHostId,
          nodeLabel: effectiveNodeLabel ?? prev.nodeLabel,
        }));
      }

      let shouldPause = false;
      let nextDelayMs = safeIntervalMs;

      try {
        const payload: Record<string, unknown> = {
          role,
          runtime: effectiveRuntime,
          protocolVersion,
          uptimeShield,
        };
        if (effectiveSoloHostId) payload.soloHostId = effectiveSoloHostId;
        if (effectiveNodeId) payload.nodeId = effectiveNodeId;
        if (effectiveNodeLabel) payload.nodeLabel = effectiveNodeLabel;
        if (resolvedUid) payload.uid = resolvedUid;
        if (walletAddress) payload.walletAddress = walletAddress;

        const response = await fetch("/api/node/heartbeat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify(payload),
        });

        const data = await response.json().catch(() => ({}));

        if (response.status === 403) {
          shouldPause = true;
          pausedRef.current = true;
          const sanctionStatus =
            String(data?.status || data?.quarantineStatus || "QUARANTINED");
          const msg =
            data?.message ||
            data?.error ||
            "ACCESS_DENIED: Node or operator is sanctioned or quarantined (HTTP 403).";

          if (mountedRef.current) {
            setState((prev) => ({
              ...prev,
              isPulsing: false,
              status: sanctionStatus,
              nodeStatus: sanctionStatus,
              paymentEligible: false,
              paymentEligibilityReason:
                data?.error || data?.quarantineStatus || "SANCTIONED_OR_QUARANTINED",
              error: msg,
              warning: msg,
              isPaused: true,
              sanctioned: true,
              httpStatus: 403,
            }));
          }
          return;
        }

        if (!response.ok) {
          failureCountRef.current += 1;
          nextDelayMs = Math.min(
            safeIntervalMs * Math.pow(2, Math.min(failureCountRef.current, 3)),
            MAX_BACKOFF_MS
          );
          const errStatus = String(data?.status || "DEGRADED");
          const msg = data?.message || data?.error || `HTTP ${response.status}`;

          if (mountedRef.current) {
            setState((prev) => ({
              ...prev,
              isPulsing: false,
              status: errStatus,
              nodeStatus: errStatus,
              error: msg,
              warning: msg,
              httpStatus: response.status,
            }));
          }
          return;
        }

        // 200 OK — clear any prior pause or backoff
        pausedRef.current = false;
        failureCountRef.current = 0;

        const resolvedShield =
          typeof data?.uptimeShield === "number" &&
          Number.isFinite(data.uptimeShield)
            ? data.uptimeShield
            : uptimeShield;
        const resolvedStatus = String(data?.status || "ACTIVE");
        const resolvedHeartbeat =
          typeof data?.lastHeartbeat === "string" && data.lastHeartbeat
            ? data.lastHeartbeat
            : new Date().toISOString();
        const belowFloorWarning =
          resolvedShield < MINIMUM_SLA_FLOOR
            ? `SLA Floor Alert: ${resolvedShield.toFixed(1)}% < ${MINIMUM_SLA_FLOOR.toFixed(1)}% floor`
            : null;

        if (mountedRef.current) {
          setState({
            isPulsing: false,
            status: resolvedStatus,
            nodeStatus: resolvedStatus,
            lastHeartbeat: resolvedHeartbeat,
            lastHeartbeatAt: resolvedHeartbeat,
            uptimeShield: resolvedShield,
            trustScore:
              typeof data?.trustScore === "number" &&
              Number.isFinite(data.trustScore)
                ? data.trustScore
                : 100,
            paymentEligible: Boolean(data?.paymentEligible),
            paymentEligibilityReason:
              typeof data?.paymentEligibilityReason === "string"
                ? data.paymentEligibilityReason
                : null,
            operator: typeof data?.operator === "string" ? data.operator : null,
            operatorSource:
              typeof data?.operatorSource === "string"
                ? data.operatorSource
                : null,
            userId: typeof data?.userId === "string" ? data.userId : null,
            nodeTier: typeof data?.nodeTier === "string" ? data.nodeTier : null,
            bindingVerified: Boolean(data?.bindingVerified),
            nodeId:
              typeof data?.nodeId === "string"
                ? data.nodeId
                : effectiveNodeId,
            soloHostId:
              typeof data?.soloHostId === "string"
                ? data.soloHostId
                : effectiveSoloHostId,
            nodeLabel:
              typeof data?.nodeLabel === "string"
                ? data.nodeLabel
                : effectiveNodeLabel ?? null,
            protocolVersion:
              typeof data?.protocolVersion === "string"
                ? data.protocolVersion
                : protocolVersion,
            error: null,
            warning: belowFloorWarning,
            isPaused: false,
            sanctioned: false,
            httpStatus: response.status,
          });
        }
      } catch (err: unknown) {
        failureCountRef.current += 1;
        nextDelayMs = Math.min(
          safeIntervalMs * Math.pow(2, Math.min(failureCountRef.current, 3)),
          MAX_BACKOFF_MS
        );
        const errMsg =
          err instanceof Error ? err.message : "Heartbeat transport error";
        if (mountedRef.current) {
          setState((prev) => ({
            ...prev,
            isPulsing: false,
            error: errMsg,
            warning: errMsg,
            httpStatus: null,
          }));
        }
      } finally {
        inFlightRef.current = false;
        if (mountedRef.current && enabled && !shouldPause && !pausedRef.current) {
          timerRef.current = setTimeout(() => {
            void runPulse(false);
          }, nextDelayMs);
        }
      }
    },
    [
      targetIdentifier,
      enabled,
      clearScheduledTimer,
      effectiveSoloHostId,
      effectiveNodeId,
      effectiveNodeLabel,
      effectiveRuntime,
      resolvedUid,
      walletAddress,
      role,
      protocolVersion,
      uptimeShield,
      safeIntervalMs,
    ]
  );

  const triggerPulse = useCallback(async () => {
    await runPulse(true);
  }, [runPulse]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearScheduledTimer();
    };
  }, [clearScheduledTimer]);

  // Reset pause/backoff state when node identity changes
  useEffect(() => {
    pausedRef.current = false;
    failureCountRef.current = 0;
  }, [effectiveSoloHostId, effectiveNodeId, resolvedUid]);

  // Kick off initial pulse and 60-second schedule once identity is ready
  useEffect(() => {
    clearScheduledTimer();
    if (!enabled) return;
    if (!healthLookupDone) return;
    if (!targetIdentifier) return;
    if (pausedRef.current) return;

    void runPulse(false);

    return () => {
      clearScheduledTimer();
    };
  }, [enabled, healthLookupDone, targetIdentifier, runPulse, clearScheduledTimer]);

  return {
    ...state,
    triggerPulse,
  };
}
