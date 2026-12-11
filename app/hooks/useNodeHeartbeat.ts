// Location: app/hooks/useNodeHeartbeat.ts
"use client";

/**
 * Re-export of the single canonical heartbeat hook from `hooks/useNodeHeartbeat.ts`
 * so legacy `@/app/hooks/useNodeHeartbeat` imports continue working without duplication.
 */
export {
  useNodeHeartbeat,
  type NodeHeartbeatOptions,
  type HeartbeatTelemetryState,
} from "../../hooks/useNodeHeartbeat";
