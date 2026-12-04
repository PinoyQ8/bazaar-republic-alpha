"use client";

export interface PioneerUser {
  username: string;
  uid: string;
  accessToken?: string;
}

export interface PiAuthResult {
  user: PioneerUser;
  accessToken: string;
}

export interface PiPaymentTransaction {
  txid?: string;
  verified?: boolean;
}

export interface PiIncompletePayment {
  identifier?: string;
  user_uid?: string;
  amount?: number;
  transaction?: PiPaymentTransaction | null;
}

export type IncompletePaymentCallback = (
  payment: PiIncompletePayment
) => void | Promise<void>;

export interface SafePiAuthOptions {
  scopes?: string[];
  onIncompletePayment?: IncompletePaymentCallback;
  timeoutMs?: number;
  requirePaymentScopes?: boolean;
}

export async function recoverIncompletePaymentOnServer(
  payment: PiIncompletePayment
): Promise<void> {
  const paymentId = payment?.identifier?.trim();
  if (!paymentId) return;

  const txid = payment?.transaction?.txid?.trim();

  const res = await fetch("/api/payments/incomplete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      paymentId,
      ...(txid ? { txid } : {}),
      ...(payment?.user_uid ? { uid: payment.user_uid } : {}),
    }),
  });

  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: unknown };
    throw new Error(
      typeof data?.error === "string"
        ? data.error
        : `Incomplete payment recovery failed (HTTP ${res.status})`
    );
  }
}

function ensurePiInitialized(pi: NonNullable<Window["Pi"]>): void {
  const isPiBrowser =
    typeof navigator !== "undefined" && /PiBrowser/i.test(navigator.userAgent);
  const win = window as unknown as { __BZR_PI_SDK_INITIALIZED__?: boolean };

  if (!win.__BZR_PI_SDK_INITIALIZED__) {
    try {
      pi.init({ version: "2.0", sandbox: !isPiBrowser });
    } catch {
      // Ignore if already initialized on this window
    }
    win.__BZR_PI_SDK_INITIALIZED__ = true;
  }
}

export async function safePiAuthenticate(
  scopesOrOptions: string[] | SafePiAuthOptions = ["username"],
  onIncompletePayment?: IncompletePaymentCallback,
  timeoutMs = 20_000
): Promise<PiAuthResult> {
  if (typeof window === "undefined" || !window.Pi) {
    throw new Error("Pi SDK missing. Open inside Pi Browser.");
  }

  const options: SafePiAuthOptions = Array.isArray(scopesOrOptions)
    ? { scopes: scopesOrOptions, onIncompletePayment, timeoutMs }
    : scopesOrOptions || {};

  const requestedScopes =
    options.scopes && options.scopes.length > 0
      ? options.scopes
      : ["username"];

  const activeScopes = options.requirePaymentScopes
    ? Array.from(new Set([...requestedScopes, "username", "payments"]))
    : Array.from(new Set(requestedScopes));

  const effectiveTimeoutMs = options.timeoutMs ?? timeoutMs;
  const incompleteCb = options.onIncompletePayment ?? onIncompletePayment;

  ensurePiInitialized(window.Pi);

  const incompleteHandler = async (payment: PiIncompletePayment): Promise<void> => {
    try {
      if (incompleteCb) {
        await incompleteCb(payment);
      } else {
        await recoverIncompletePaymentOnServer(payment);
      }
    } catch (err: unknown) {
      console.warn("[PI_INCOMPLETE_RECOVERY_WARN]", err);
    }
  };

  let timerId: ReturnType<typeof setTimeout> | undefined;

  try {
    const authPromise = Promise.resolve(
      window.Pi.authenticate(activeScopes, incompleteHandler)
    );

    const timeoutPromise = new Promise<never>((_, reject) => {
      timerId = setTimeout(() => {
        reject(new Error("PI_SDK_AUTH_TIMEOUT_25S"));
      }, effectiveTimeoutMs);
    });

    const result = await Promise.race([authPromise, timeoutPromise]);

    if (!result?.accessToken || !result?.user?.uid) {
      throw new Error("PI_AUTH_INCOMPLETE_RESULT");
    }

    return result as PiAuthResult;
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}