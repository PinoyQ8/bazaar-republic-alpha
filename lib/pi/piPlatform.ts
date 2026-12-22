import type { ResolvedMeshEnv } from "@/lib/pi/paymentEnv";

export interface PiPaymentNetworkInfo {
  identifier?: string;
  user_uid?: string;
  amount?: number;
  memo?: string;
  metadata?: Record<string, unknown>;
  network?: string;
  transaction?: {
    txid?: string;
    verified?: boolean;
  } | null;
  status?: {
    developer_approved?: boolean;
    transaction_verified?: boolean;
    developer_completed?: boolean;
    cancelled?: boolean;
    user_cancelled?: boolean;
  };
}

function normalizePiNetwork(raw?: string | null): "testnet" | "mainnet" | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  if (v.includes("mainnet") || v === "pi mainnet") return "mainnet";
  if (v.includes("testnet") || v === "pi testnet") return "testnet";
  return null;
}

export function buildPiUrl(baseUrl: string, path: string): string {
  const cleanBase = baseUrl.trim().replace(/\/+$/, "");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  if (cleanBase.endsWith("/v2") && cleanPath.startsWith("/v2/")) {
    return `${cleanBase}${cleanPath.slice(3)}`;
  }
  if (!cleanBase.endsWith("/v2") && !cleanPath.startsWith("/v2/")) {
    return `${cleanBase}/v2${cleanPath}`;
  }
  return `${cleanBase}${cleanPath}`;
}

export const PI_PLATFORM_TIMEOUT_MS = 8000;

export interface PiPlatformResponse {
  ok: boolean;
  status: number;
  timedOut?: boolean;
  data: Record<string, unknown>;
}

function isAbortOrTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = String((err as { name?: unknown }).name || "");
  const message = String((err as { message?: unknown }).message || "").toLowerCase();
  return (
    name === "AbortError" ||
    name === "TimeoutError" ||
    message.includes("aborted") ||
    message.includes("timed out") ||
    message.includes("timeout")
  );
}

export function isPiAlreadyCompletedResponse(res: PiPlatformResponse): boolean {
  const errCode =
    typeof res.data?.error === "string" ? res.data.error.trim().toLowerCase() : "";
  const payment =
    res.data?.payment && typeof res.data.payment === "object"
      ? (res.data.payment as PiPaymentNetworkInfo)
      : null;
  return (
    errCode === "already_completed" ||
    Boolean(payment?.status?.developer_completed)
  );
}

export function isPiAlreadyApprovedResponse(res: PiPlatformResponse): boolean {
  const errCode =
    typeof res.data?.error === "string" ? res.data.error.trim().toLowerCase() : "";
  const payment =
    res.data?.payment && typeof res.data.payment === "object"
      ? (res.data.payment as PiPaymentNetworkInfo)
      : null;
  return (
    errCode === "already_approved" ||
    Boolean(payment?.status?.developer_approved)
  );
}

async function piRequest(
  env: ResolvedMeshEnv,
  path: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<PiPlatformResponse> {
  const isMainnet = env.network === "mainnet";
  const apiKey = env.piApiKey?.trim() || "";
  if (!apiKey) {
    return {
      ok: false,
      status: 503,
      data: {
        code: "PI_API_KEY_NOT_CONFIGURED",
        error: `Missing server Pi API key for ${env.network.toUpperCase()} (${
          isMainnet ? "PI_MAINNET_API_KEY" : "PI_TESTNET_API_KEY"
        }).`,
      },
    };
  }

  const rawBaseUrl = env.piApiBaseUrl?.trim() || "";
  const baseUrl = isMainnet
    ? rawBaseUrl && !/testnet/i.test(rawBaseUrl)
      ? rawBaseUrl
      : "https://api.minepi.com/v2"
    : rawBaseUrl || "https://api.minepi.com/v2";
  const url = buildPiUrl(baseUrl, path);
  const timeoutMs = init?.timeoutMs ?? PI_PLATFORM_TIMEOUT_MS;
  const { timeoutMs: _ignoredTimeout, ...fetchInit } = init || {};
  void _ignoredTimeout;

  try {
    const res = await fetch(url, {
      ...fetchInit,
      headers: {
        Authorization: `Key ${apiKey}`,
        "Content-Type": "application/json",
        ...(fetchInit?.headers || {}),
      },
      signal: fetchInit?.signal ?? AbortSignal.timeout(timeoutMs),
    });

    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, status: res.status, data };
  } catch (err: unknown) {
    const timedOut = isAbortOrTimeoutError(err);
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      status: timedOut ? 504 : 502,
      timedOut,
      data: {
        code: timedOut ? "PI_PLATFORM_TIMEOUT" : "PI_PLATFORM_UNREACHABLE",
        error: timedOut
          ? `Pi Platform request timed out after ${timeoutMs}ms (${path}).`
          : `Pi Platform network request failed (${detail}).`,
      },
    };
  }
}

export async function fetchAndAssertPiPaymentNetwork(
  env: ResolvedMeshEnv,
  paymentId: string
): Promise<{
  ok: boolean;
  status: number;
  payment?: PiPaymentNetworkInfo;
  error?: string;
}> {
  const res = await piRequest(env, `/payments/${encodeURIComponent(paymentId)}`, {
    method: "GET",
  });

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error:
        typeof res.data?.error === "string"
          ? res.data.error
          : `Failed to inspect payment ${paymentId} (HTTP ${res.status}).`,
    };
  }

  const payment = res.data as PiPaymentNetworkInfo;
  const reportedNetwork = normalizePiNetwork(payment.network);

  if (reportedNetwork && reportedNetwork !== env.network) {
    return {
      ok: false,
      status: 409,
      payment,
      error: `Network mismatch: payment belongs to ${payment.network}, but request resolved to ${env.network.toUpperCase()}.`,
    };
  }

  return { ok: true, status: 200, payment };
}

export function resolveUpstreamHttpStatus(status: number): number {
  return Number.isInteger(status) && status >= 400 && status < 600
    ? status
    : 502;
}

export function validateInspectedPiPayment(
  payment?: PiPaymentNetworkInfo | null
):
  | { ok: true; amount: number }
  | { ok: false; status: number; error: string } {
  if (!payment || typeof payment !== "object") {
    return {
      ok: false,
      status: 502,
      error: "Pi Platform returned an empty payment payload.",
    };
  }

  if (payment.status?.cancelled || payment.status?.user_cancelled) {
    return {
      ok: false,
      status: 409,
      error: "Payment has been cancelled and cannot be processed.",
    };
  }

  const amount = Number(payment.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return {
      ok: false,
      status: 400,
      error: "Invalid PI payment amount.",
    };
  }

  return { ok: true, amount };
}

export function extractCompletedPiPayment(
  completedData: Record<string, unknown> | null | undefined,
  fallbackPayment?: PiPaymentNetworkInfo | null
): Record<string, unknown> {
  if (
    completedData?.payment &&
    typeof completedData.payment === "object" &&
    !Array.isArray(completedData.payment)
  ) {
    return completedData.payment as Record<string, unknown>;
  }

  if (
    completedData &&
    typeof completedData === "object" &&
    (completedData.identifier !== undefined || completedData.amount !== undefined)
  ) {
    return completedData;
  }

  if (fallbackPayment && typeof fallbackPayment === "object") {
    return fallbackPayment as Record<string, unknown>;
  }

  return (completedData as Record<string, unknown>) || {};
}

export async function approvePiPayment(env: ResolvedMeshEnv, paymentId: string) {
  return piRequest(env, `/payments/${encodeURIComponent(paymentId)}/approve`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function completePiPayment(
  env: ResolvedMeshEnv,
  paymentId: string,
  txid: string
) {
  return piRequest(env, `/payments/${encodeURIComponent(paymentId)}/complete`, {
    method: "POST",
    body: JSON.stringify({ txid }),
  });
}