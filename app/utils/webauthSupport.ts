// Location: app/utils/webauthSupport.ts
export type WebAuthnEnvironmentCode =
  | "OK"
  | "SSR"
  | "INSECURE_CONTEXT"
  | "IP_HOST_UNSUPPORTED"
  | "EMBEDDED_FRAME"
  | "POLICY_BLOCKED"
  | "UNSUPPORTED";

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
  policyAllowsCreate?: boolean;
  policyAllowsGet?: boolean;
}): WebAuthnEnvironmentStatus {
  const hostname = String(ctx.hostname || "").trim();
  const origin = String(ctx.origin || "").trim();
  const protocol = String(ctx.protocol || "").toLowerCase();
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

  if (!ctx.hasPublicKeyCredential || !ctx.hasCredentialsApi) {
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

  if (ctx.policyAllowsCreate === false || ctx.policyAllowsGet === false) {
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

export function getWebAuthnEnvironmentStatus(): WebAuthnEnvironmentStatus {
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

  const policyAllowsCreate = policy?.allowsFeature
    ? policy.allowsFeature("publickey-credentials-create")
    : undefined;
  const policyAllowsGet = policy?.allowsFeature
    ? policy.allowsFeature("publickey-credentials-get")
    : undefined;

  return evaluateWebAuthnEnvironment({
    protocol: window.location.protocol,
    hostname: window.location.hostname,
    origin: window.location.origin,
    isSecureContext: Boolean(window.isSecureContext),
    isEmbeddedFrame,
    hasPublicKeyCredential: typeof window.PublicKeyCredential !== "undefined",
    hasCredentialsApi: Boolean(
      typeof navigator !== "undefined" &&
        navigator.credentials &&
        typeof navigator.credentials.create === "function"
    ),
    policyAllowsCreate,
    policyAllowsGet,
  });
}
