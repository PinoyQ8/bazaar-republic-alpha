// Location: lib/pi/piOAuth.ts
"use client";

import {
  isMainnetHost,
  resolvePiClientId,
  resolvePiOAuthHandoff,
} from "@/lib/pi/piClientEnv";

export const PI_OAUTH_AUTHORIZE_URL = "https://accounts.pinet.com/oauth/authorize";
export const PI_OAUTH_DEFAULT_SCOPES = ["username", "wallet_address"] as const;
export const PI_OAUTH_HANDOFF_PARAM = "pi_oauth_start";

function createCryptographicState(): string {
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function getPiOAuthClientId(): string {
  return resolvePiClientId();
}

export interface StartPiOAuthOptions {
  nextPath?: string;
  scopes?: readonly string[];
}

export interface StartPiOAuthResult {
  ok: boolean;
  error?: string;
}

/**
 * Initiates Pi Sign-In using the official OAuth 2.0 Implicit Flow (`response_type=token`)
 * against `https://accounts.pinet.com/oauth/authorize` and returns to `/signin/callback`.
 */
export function startPiOAuthSignIn(
  options?: StartPiOAuthOptions
): StartPiOAuthResult {
  if (typeof window === "undefined") {
    return { ok: false, error: "Pi Sign-In must run in a browser context." };
  }

  const clientId = resolvePiClientId({ hostname: window.location.hostname });
  if (!clientId) {
    const expectedEnv = isMainnetHost(window.location.hostname)
      ? "NEXT_PUBLIC_PI_MAINNET_CLIENT_ID"
      : "NEXT_PUBLIC_PI_TESTNET_CLIENT_ID";
    return {
      ok: false,
      error: `Pi OAuth Client ID is not configured (${expectedEnv}). Use SoloHost QR Sign-In below or set the env var and redeploy.`,
    };
  }

  const nextPath =
    options?.nextPath &&
    options.nextPath.startsWith("/") &&
    !options.nextPath.startsWith("//")
      ? options.nextPath
      : "/dashboard";

  // Pi Developer Portal only allows the verified frontend_url (not *.pinet.com)
  // as an OAuth redirect_uri. Hand off to the verified origin BEFORE storing
  // sessionStorage.pi_oauth_state so CSRF state matches on /signin/callback.
  const handoff = resolvePiOAuthHandoff(window.location.origin);
  if (handoff.needsHandoff) {
    const handoffUrl = new URL("/", handoff.targetOrigin);
    handoffUrl.searchParams.set(PI_OAUTH_HANDOFF_PARAM, "1");
    handoffUrl.searchParams.set("next", nextPath);
    window.location.assign(handoffUrl.toString());
    return { ok: true };
  }

  const state = createCryptographicState();
  sessionStorage.setItem("pi_oauth_state", state);
  sessionStorage.setItem("pi_oauth_next", nextPath);

  const scopes =
    options?.scopes && options.scopes.length > 0
      ? options.scopes
      : PI_OAUTH_DEFAULT_SCOPES;
  const redirectUri = handoff.redirectUri;

  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "token",
    scope: scopes.join(" "),
    redirect_uri: redirectUri,
    state,
  });

  window.location.href = `${PI_OAUTH_AUTHORIZE_URL}?${params.toString()}`;
  return { ok: true };
}
