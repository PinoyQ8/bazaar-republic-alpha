// Location: app/utils/webauthSupport.ts
export type WebAuthnEnvironmentCode =
  | "OK"
  | "SSR"
  | "INSECURE_CONTEXT"
  | "IP_HOST_UNSUPPORTED"
  | "EMBEDDED_FRAME"
  | "POLICY_BLOCKED"
  | "UNSUPPORTED";

export type WebAuthnOperation = "create" | "get" | "both";

export interface WebAuthnEnvironmentStatus {
  supported: boolean;
  isEmbeddedFrame: boolean;
  isSecureContext: boolean;
  origin: string;
  hostname: string;
  code: WebAuthnEnvironmentCode;
  reason?: string;
}

const RAW_IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;

function isLocalhostHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower === "[::1]" ||
    lower === "::1" ||
    lower.endsWith(".localhost")
  );
}

/**
 * Detects browser WebAuthn errors caused by embedded Pi Sandbox iframes,
 * Permissions Policy restrictions, or unsupported WebViews.
 */
export function isWebAuthnPolicyOrFrameError(err: unknown): boolean {
  const name = err instanceof Error ? err.name : "";
  const msg = (err instanceof Error ? err.message : String(err ?? "")).toLowerCase();
  return (
    name === "SecurityError" ||
    name === "NotSupportedError" ||
    msg.includes("publickey-credentials-create") ||
    msg.includes("publickey-credentials-get") ||
    msg.includes("permissions policy") ||
    msg.includes("feature policy") ||
    msg.includes("cross-origin") ||
    msg.includes("not allowed in this document") ||
    msg.includes("iframe")
  );
}

/**
 * Pure helper evaluating WebAuthn / Samsung Knox passkey readiness for a given browser context.
 * Exported for deterministic unit verification as well as live runtime checks.
 */
export function evaluateWebAuthnEnvironment(ctx: {
  protocol: string;
  hostname: string;
  origin: string;
  isSecureContext: boolean;
  isEmbeddedFrame: boolean;
  hasPublicKeyCredential: boolean;
  hasCredentialsApi: boolean;
  hasCredentialsCreate?: boolean;
  hasCredentialsGet?: boolean;
  operation?: WebAuthnOperation;
  policyAllowsCreate?: boolean;
  policyAllowsGet?: boolean;
}): WebAuthnEnvironmentStatus {
  const hostname = String(ctx.hostname || "").trim();
  const origin = String(ctx.origin || "").trim();
  const protocol = String(ctx.protocol || "").toLowerCase();
  const operation: WebAuthnOperation = ctx.operation || "both";
  const localHost = isLocalhostHost(hostname);
  const secure = Boolean(ctx.isSecureContext) && (protocol === "https:" || localHost);

  if (!secure) {
    return {
      supported: false,
      isEmbeddedFrame: ctx.isEmbeddedFrame,
      isSecureContext: false,
      origin,
      hostname,
      code: "INSECURE_CONTEXT",
      reason: `Biometric passkeys require HTTPS or localhost. Plain HTTP LAN origin (${origin || hostname || "http://..."}) blocks WebAuthn — open the HTTPS tunnel URL in Pi Browser.`,
    };
  }

  // WebAuthn spec forbids non-localhost raw IPv4 literals as rp.id
  if (RAW_IPV4_RE.test(hostname) && !localHost) {
    return {
      supported: false,
      isEmbeddedFrame: ctx.isEmbeddedFrame,
      isSecureContext: true,
      origin,
      hostname,
      code: "IP_HOST_UNSUPPORTED",
      reason: `WebAuthn passkeys require a domain name (not raw IP ${hostname}). Open your HTTPS tunnel domain in Pi Browser.`,
    };
  }

  const canCreate = ctx.hasCredentialsCreate ?? ctx.hasCredentialsApi;
  const canGet = ctx.hasCredentialsGet ?? ctx.hasCredentialsApi;
  const hasRequiredCredentialsMethod =
    operation === "create"
      ? canCreate
      : operation === "get"
        ? canGet
        : canCreate && canGet;

  if (!ctx.hasPublicKeyCredential || !ctx.hasCredentialsApi || !hasRequiredCredentialsMethod) {
    return {
      supported: false,
      isEmbeddedFrame: ctx.isEmbeddedFrame,
      isSecureContext: true,
      origin,
      hostname,
      code: "UNSUPPORTED",
      reason:
        "WebAuthn (PublicKeyCredential) is unavailable in this WebView. Use Pi Browser on HTTPS or continue with Pi Browser sign-in.",
    };
  }

  const blockedByCreatePolicy =
    (operation === "create" || operation === "both") &&
    ctx.policyAllowsCreate === false;
  const blockedByGetPolicy =
    (operation === "get" || operation === "both") &&
    ctx.policyAllowsGet === false;

  if (blockedByCreatePolicy || blockedByGetPolicy) {
    return {
      supported: false,
      isEmbeddedFrame: ctx.isEmbeddedFrame,
      isSecureContext: true,
      origin,
      hostname,
      code: "POLICY_BLOCKED",
      reason: ctx.isEmbeddedFrame
        ? "Pi Developer Sandbox iframe blocks WebAuthn passkeys. Open your direct HTTPS app URL in Pi Browser (top-level) to bind or unlock with biometrics."
        : "WebAuthn Permissions Policy is disabled in this document.",
    };
  }

  if (ctx.isEmbeddedFrame) {
    return {
      supported: false,
      isEmbeddedFrame: true,
      isSecureContext: true,
      origin,
      hostname,
      code: "EMBEDDED_FRAME",
      reason:
        "Running inside an embedded frame — biometric passkeys require opening your direct HTTPS app URL top-level in Pi Browser.",
    };
  }

  return {
    supported: true,
    isEmbeddedFrame: false,
    isSecureContext: true,
    origin,
    hostname,
    code: "OK",
  };
}

export function getWebAuthnEnvironmentStatus(
  operation: WebAuthnOperation = "both"
): WebAuthnEnvironmentStatus {
  if (typeof window === "undefined") {
    return {
      supported: false,
      isEmbeddedFrame: false,
      isSecureContext: false,
      origin: "",
      hostname: "",
      code: "SSR",
    };
  }

  let isEmbeddedFrame = false;
  try {
    isEmbeddedFrame = window.self !== window.top;
  } catch {
    isEmbeddedFrame = true;
  }

  const docWithPolicy = document as unknown as {
    permissionsPolicy?: { allowsFeature?: (feature: string) => boolean };
    featurePolicy?: { allowsFeature?: (feature: string) => boolean };
  };
  const policy = docWithPolicy.permissionsPolicy || docWithPolicy.featurePolicy;

  const checkPolicyFeature = (feature: string): boolean | undefined => {
    if (!policy?.allowsFeature) return undefined;
    try {
      return Boolean(policy.allowsFeature(feature));
    } catch {
      return false;
    }
  };

  const policyAllowsCreate = checkPolicyFeature("publickey-credentials-create");
  const policyAllowsGet = checkPolicyFeature("publickey-credentials-get");

  const hasCredentialsCreate = Boolean(
    typeof navigator !== "undefined" &&
      navigator.credentials &&
      typeof navigator.credentials.create === "function"
  );
  const hasCredentialsGet = Boolean(
    typeof navigator !== "undefined" &&
      navigator.credentials &&
      typeof navigator.credentials.get === "function"
  );

  return evaluateWebAuthnEnvironment({
    protocol: window.location.protocol,
    hostname: window.location.hostname,
    origin: window.location.origin,
    isSecureContext: Boolean(window.isSecureContext),
    isEmbeddedFrame,
    hasPublicKeyCredential: typeof window.PublicKeyCredential !== "undefined",
    hasCredentialsApi: hasCredentialsCreate || hasCredentialsGet,
    hasCredentialsCreate,
    hasCredentialsGet,
    operation,
    policyAllowsCreate,
    policyAllowsGet,
  });
}
