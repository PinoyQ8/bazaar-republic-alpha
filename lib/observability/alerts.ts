// Location: lib/observability/alerts.ts
// Structured JSON event logging with secret redaction, outgoing A2U wallet
// low-balance alerting, and optional HTTPS webhook dispatch.

export type LogSeverity = "INFO" | "WARN" | "ERROR" | "CRITICAL";

export interface BalanceAlertEvaluation {
  severity: "OK" | "WARN" | "CRITICAL";
  network: "mainnet" | "testnet";
  balancePi: number;
  warningThresholdPi: number;
  criticalThresholdPi: number;
  message: string;
}

const SENSITIVE_KEY_PATTERN =
  /(secret|token|password|passphrase|mnemonic|api[_-]?key|seed|private[_-]?key|authorization|cookie|validation[_-]?key|pi_network_verification|webhook[_-]?url)/i;

const STELLAR_SECRET_VALUE_PATTERN = /\bS[A-Z2-7]{55}\b/g;
const BEARER_VALUE_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi;
const MNEMONIC_24_PATTERN = /\b(?:[a-z]{3,8}\s+){23}[a-z]{3,8}\b/gi;

const WEBHOOK_TIMEOUT_MS = 3_000;
const DEFAULT_WARNING_THRESHOLD_PI = 10;
const DEFAULT_CRITICAL_THRESHOLD_PI = 2;

export function redactSensitiveString(input: string): string {
  return input
    .replace(STELLAR_SECRET_VALUE_PATTERN, "[REDACTED_SEED]")
    .replace(BEARER_VALUE_PATTERN, "Bearer [REDACTED_TOKEN]")
    .replace(MNEMONIC_24_PATTERN, "[REDACTED_PASSPHRASE]");
}

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[MAX_DEPTH]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return redactSensitiveString(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactSensitiveString(value.message),
    };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => redactSensitiveData(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactSensitiveData(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export function logStructuredEvent(
  severity: LogSeverity,
  event: string,
  context: Record<string, unknown> = {}
): Record<string, unknown> {
  const entry = {
    ts: new Date().toISOString(),
    severity,
    event,
    ...(redactSensitiveData(context) as Record<string, unknown>),
  };

  const line = JSON.stringify(entry);
  if (severity === "ERROR" || severity === "CRITICAL") {
    console.error(line);
  } else if (severity === "WARN") {
    console.warn(line);
  } else {
    console.info(line);
  }
  return entry;
}

export function evaluateOutgoingBalanceAlert(input: {
  network: "mainnet" | "testnet";
  balancePi: number;
  warningThresholdPi?: number;
  criticalThresholdPi?: number;
}): BalanceAlertEvaluation {
  const warningThresholdPi = Number.isFinite(input.warningThresholdPi)
    ? Math.max(0, Number(input.warningThresholdPi))
    : DEFAULT_WARNING_THRESHOLD_PI;
  const criticalThresholdPi = Number.isFinite(input.criticalThresholdPi)
    ? Math.max(0, Math.min(warningThresholdPi, Number(input.criticalThresholdPi)))
    : Math.min(warningThresholdPi, DEFAULT_CRITICAL_THRESHOLD_PI);

  const balancePi = Number.isFinite(input.balancePi) ? Number(input.balancePi) : 0;
  const label = input.network === "mainnet" ? "MAINNET" : "TESTNET";

  if (balancePi < criticalThresholdPi) {
    return {
      severity: "CRITICAL",
      network: input.network,
      balancePi,
      warningThresholdPi,
      criticalThresholdPi,
      message: `${label} outgoing A2U wallet critically low (${balancePi.toFixed(4)} Pi < ${criticalThresholdPi} Pi).`,
    };
  }
  if (balancePi < warningThresholdPi) {
    return {
      severity: "WARN",
      network: input.network,
      balancePi,
      warningThresholdPi,
      criticalThresholdPi,
      message: `${label} outgoing A2U wallet below warning threshold (${balancePi.toFixed(4)} Pi < ${warningThresholdPi} Pi).`,
    };
  }
  return {
    severity: "OK",
    network: input.network,
    balancePi,
    warningThresholdPi,
    criticalThresholdPi,
    message: `${label} outgoing A2U wallet healthy (${balancePi.toFixed(4)} Pi).`,
  };
}

export function isAllowedAlertWebhookUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  const isLocalhost = host === "localhost" || host === "127.0.0.1";
  if (parsed.protocol === "http:") {
    return isLocalhost;
  }
  if (parsed.protocol !== "https:") {
    return false;
  }

  // Block SSRF targets (loopback/private RFC1918/link-local metadata IPs)
  if (
    host === "0.0.0.0" ||
    host === "[::1]" ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    host.endsWith(".internal")
  ) {
    return false;
  }
  return true;
}

export async function dispatchAlertWebhook(payload: {
  severity: LogSeverity;
  event: string;
  message: string;
  metadata?: Record<string, unknown>;
}): Promise<{ dispatched: boolean; skippedReason?: string; status?: number }> {
  const webhookUrl = String(process.env.ALERT_WEBHOOK_URL || "").trim();
  if (!webhookUrl) {
    return { dispatched: false, skippedReason: "ALERT_WEBHOOK_URL_NOT_SET" };
  }
  if (!isAllowedAlertWebhookUrl(webhookUrl)) {
    return { dispatched: false, skippedReason: "ALERT_WEBHOOK_URL_BLOCKED" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WEBHOOK_TIMEOUT_MS);
  try {
    const body = JSON.stringify({
      source: "bazaar-republic",
      ts: new Date().toISOString(),
      severity: payload.severity,
      event: payload.event,
      message: redactSensitiveString(payload.message),
      metadata: payload.metadata ? redactSensitiveData(payload.metadata) : {},
    });
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      cache: "no-store",
      signal: controller.signal,
    });
    return { dispatched: res.ok, status: res.status };
  } catch (err: unknown) {
    return {
      dispatched: false,
      skippedReason: err instanceof Error ? err.message : "WEBHOOK_FETCH_ERROR",
    };
  } finally {
    clearTimeout(timer);
  }
}
