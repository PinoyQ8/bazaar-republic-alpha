// Location: components/PasskeyEnrollmentCard.tsx
"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, Fingerprint, Loader2, ShieldAlert } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { safePiAuthenticate } from "@/app/utils/safePi";
import {
  getWebAuthnEnvironmentStatus,
  isWebAuthnPolicyOrFrameError,
} from "@/app/utils/webauthSupport";

function toBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export default function PasskeyEnrollmentCard() {
  const { pioneer, login } = useAuth();
  const [isEnrolling, setIsEnrolling] = useState(false);
  const [isSigningInWithPi, setIsSigningInWithPi] = useState(false);
  const [enrolledId, setEnrolledId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [envStatus, setEnvStatus] = useState<{
    supported: boolean;
    isEmbeddedFrame: boolean;
    reason?: string;
  }>({ supported: false, isEmbeddedFrame: false });

  useEffect(() => {
    setEnvStatus(getWebAuthnEnvironmentStatus("create"));
    const activeUid =
      (pioneer?.uid || "").trim() ||
      (typeof window !== "undefined"
        ? (window.localStorage.getItem("mesh_pioneer_uid") || "").trim()
        : "");

    if (typeof window !== "undefined") {
      const existing = window.localStorage.getItem("mesh_passkey_id");
      if (existing) setEnrolledId(existing);
    }

    if (!activeUid) return;
    let active = true;
    (async () => {
      try {
        const res = await fetch(
          `/api/auth/passkey/register?uid=${encodeURIComponent(activeUid)}`,
          { cache: "no-store", credentials: "include" }
        );
        if (!res.ok) return;
        const data = await res.json();
        if (
          active &&
          data?.success &&
          Array.isArray(data.credentials) &&
          data.credentials.length > 0
        ) {
          const latestId = String(data.credentials[0].credentialId || "");
          if (latestId) {
            setEnrolledId(latestId);
          }
        }
      } catch {
        // Keep local cache if offline
      }
    })();

    return () => {
      active = false;
    };
  }, [pioneer?.uid]);

  const handlePiSignInFallback = async () => {
    setErrorMessage(null);
    setIsSigningInWithPi(true);
    try {
      const authResult = await safePiAuthenticate(["username", "payments"]);
      if (authResult?.user?.uid) {
        login({
          uid: authResult.user.uid,
          username: authResult.user.username,
          status: "ACTIVE",
          tier: pioneer.tier || "CITIZEN",
          isAuthenticated: true,
        });
      } else {
        setErrorMessage("Pi Browser sign-in did not return a Pioneer UID.");
      }
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : "Pi Browser authentication failed."
      );
    } finally {
      setIsSigningInWithPi(false);
    }
  };

  const handleEnrollPasskey = async () => {
    setErrorMessage(null);

    const status = getWebAuthnEnvironmentStatus("create");
    setEnvStatus(status);

    if (!status.supported) {
      setErrorMessage(
        status.reason ||
          "Biometric passkey creation is unavailable here. Open your direct app URL in Pi Browser or sign in with Pi Browser."
      );
      return;
    }

    const activeUid =
      pioneer?.uid ||
      (typeof window !== "undefined"
        ? window.localStorage.getItem("mesh_pioneer_uid")
        : null);

    if (!activeUid) {
      setErrorMessage("Authenticate with Pi Browser first before binding a passkey.");
      return;
    }

    setIsEnrolling(true);
    try {
      const challenge = new Uint8Array(32);
      window.crypto.getRandomValues(challenge);

      const userIdBytes = new TextEncoder().encode(activeUid);
      const rpId = window.location.hostname;

      const credential = (await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: {
            name: "Bazaar Republic",
            id: rpId,
          },
          user: {
            id: userIdBytes,
            name: pioneer?.username || activeUid,
            displayName: pioneer?.username || `Pioneer (${activeUid.slice(0, 8)})`,
          },
          pubKeyCredParams: [
            { alg: -7, type: "public-key" },
            { alg: -257, type: "public-key" },
          ],
          authenticatorSelection: {
            authenticatorAttachment: "platform",
            userVerification: "preferred",
          },
          timeout: 60000,
        },
      })) as PublicKeyCredential | null;

      if (!credential) {
        throw new Error("Passkey enrollment was cancelled.");
      }

      const credentialId = credential.id || toBase64Url(credential.rawId);
      const attestation = credential.response as AuthenticatorAttestationResponse;
      const rawPubKey =
        typeof attestation.getPublicKey === "function"
          ? attestation.getPublicKey()
          : null;
      const publicKey = rawPubKey
        ? toBase64Url(rawPubKey)
        : toBase64Url(attestation.attestationObject);
      const transports =
        typeof attestation.getTransports === "function"
          ? attestation.getTransports()
          : ["internal"];

      const res = await fetch("/api/auth/passkey/register", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "x-pioneer-uid": activeUid,
        },
        body: JSON.stringify({
          pioneerUid: activeUid,
          credentialId,
          publicKey,
          transports,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || "Failed to register passkey on server.");
      }

      window.localStorage.setItem("mesh_passkey_id", credentialId);
      window.localStorage.setItem("mesh_pioneer_uid", activeUid);
      setEnrolledId(credentialId);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Passkey enrollment failed.";
      if (isWebAuthnPolicyOrFrameError(err)) {
        const frameMsg =
          "This frame/sandbox blocks passkey creation. Open your direct app URL in Pi Browser to enroll biometrics, or continue with Pi Browser sign-in.";
        setEnvStatus((prev) => ({
          ...prev,
          supported: false,
          reason: frameMsg,
        }));
        setErrorMessage(frameMsg);
      } else {
        setErrorMessage(msg);
      }
    } finally {
      setIsEnrolling(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 space-y-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-emerald-300 min-w-0">
          <Fingerprint className="h-4 w-4 shrink-0 text-emerald-400" />
          <span className="truncate">Device Passkey Enclave</span>
        </div>
        {enrolledId && (
          <span className="inline-flex items-center gap-1 rounded-md border border-emerald-800/70 bg-emerald-950/60 px-2 py-0.5 text-[10px] font-mono font-semibold text-emerald-300 shrink-0 whitespace-nowrap">
            <CheckCircle2 className="h-3 w-3 shrink-0" />
            <span>Bound</span>
          </span>
        )}
      </div>

      <p className="text-xs text-slate-400 leading-relaxed">
        Bind your device fingerprint or face passkey for fast, passphraseless sign-in.
      </p>

      {!envStatus.supported && envStatus.reason && (
        <div className="rounded-xl border border-amber-800/70 bg-amber-950/30 p-2.5 text-[11px] text-amber-200 flex items-start gap-2">
          <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
          <span className="min-w-0 leading-snug">{envStatus.reason}</span>
        </div>
      )}

      {errorMessage && (
        <div className="rounded-xl border border-rose-800/70 bg-rose-950/40 p-2.5 text-[11px] text-rose-200 break-words">
          {errorMessage}
        </div>
      )}

      <div className="space-y-2">
        <button
          type="button"
          onClick={handleEnrollPasskey}
          disabled={isEnrolling || !envStatus.supported}
          className="w-full min-h-11 rounded-xl border border-emerald-700/80 bg-emerald-950/60 hover:bg-emerald-900/60 disabled:opacity-45 px-3 py-2.5 text-xs font-semibold text-emerald-200 flex items-center justify-center gap-1.5 transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
        >
          {isEnrolling ? (
            <>
              <Loader2 className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" />
              <span>Enrolling Passkey...</span>
            </>
          ) : (
            <>
              <Fingerprint className="h-4 w-4 shrink-0" />
              <span>
                {!envStatus.supported
                  ? envStatus.isEmbeddedFrame
                    ? "Unavailable in Embedded Frame"
                    : "Passkey Unavailable Here"
                  : enrolledId
                    ? "Re-Bind Device Passkey"
                    : "Bind Biometric Passkey"}
              </span>
            </>
          )}
        </button>

        {(!envStatus.supported || !pioneer?.isAuthenticated) && (
          <button
            type="button"
            onClick={handlePiSignInFallback}
            disabled={isSigningInWithPi}
            className="w-full min-h-11 rounded-xl border border-slate-700 bg-slate-950 hover:border-slate-600 disabled:opacity-50 px-3 py-2.5 text-xs font-semibold text-slate-200 flex items-center justify-center gap-1.5 transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
          >
            {isSigningInWithPi ? (
              <>
                <Loader2 className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" />
                <span>Signing In with Pi...</span>
              </>
            ) : (
              <span>Sign In with Pi Browser</span>
            )}
          </button>
        )}
      </div>
    </div>
  );
}