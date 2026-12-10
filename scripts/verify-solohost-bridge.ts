// Location: scripts/verify-solohost-bridge.ts
/**
 * Deterministic end-to-end verification of the Mobile-to-SoloHost authority bridge & Passkey unlock:
 *  1. Phone-reachable QR origin resolution (never 0.0.0.0 or 127.0.0.1 when public/forwarded/LAN host exists)
 *  2. Server-side /v2/me verification, spoofing rejection, isFrozen sanction blocking, and FOUNDER_PI_UID enforcement
 *  3. LOGIN lifecycle: PENDING -> (preview stays PENDING) -> APPROVED -> (preview stays APPROVED) -> CONSUMED + HttpOnly mesh_session -> replay blocked
 *  4. ESCROW_ACTION lifecycle: PENDING -> APPROVED (via canonical escrow route) -> CONSUMED (without setting mesh_session)
 *  5. Passkey verification (GET/POST /api/auth/passkey/verify):
 *     - Unknown credentialId -> 404 PASSKEY_NOT_FOUND
 *     - Frozen/quarantined/suspended node -> 403 (NODE_FROZEN / NODE_QUARANTINED / NODE_SUSPENDED), no counter bump, no mesh_session
 *     - Invalid WebAuthn signature -> 401 PASSKEY_SIGNATURE_INVALID
 *     - Valid SPKI WebAuthn assertion (ignoring spoofed uid/username) -> 200, counter++, live standing, HttpOnly mesh_session (Secure on HTTPS, non-Secure on LAN HTTP)
 *     - /api/auth/session confirms authenticated standing from mesh_session cookie, /api/auth/logout clears it
 */

import assert from "node:assert/strict";
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { prisma } from "../lib/prisma";
import { resolveChallengeOrigin } from "../lib/solohost-auth";
import {
  POST as createChallenge,
  GET as pollChallenge,
} from "../app/api/auth/challenge/route";
import { POST as confirmChallenge } from "../app/api/auth/challenge/confirm/route";
import { GET as getSession } from "../app/api/auth/session/route";
import { POST as logoutSession } from "../app/api/auth/logout/route";
import {
  GET as getPasskeyOptions,
  POST as verifyPasskey,
} from "../app/api/auth/passkey/verify/route";

const TEST_RUN_ID = `verify_${Date.now()}`;
const TEST_FOUNDER_UID = `uid_founder_${TEST_RUN_ID}`;
const TEST_FOUNDER_USER = `Founder_${TEST_RUN_ID}`;
const TEST_FROZEN_UID = `uid_frozen_${TEST_RUN_ID}`;
const TEST_FROZEN_USER = `Frozen_${TEST_RUN_ID}`;
const TEST_SUSPENDED_UID = `uid_suspended_${TEST_RUN_ID}`;
const TEST_SUSPENDED_USER = `Suspended_${TEST_RUN_ID}`;
const TEST_ESCROW_ID = `ESC_VERIFY_${Date.now().toString().slice(-6)}`;

const TEST_FOUNDER_CRED_ID = `cred_founder_${TEST_RUN_ID}`;
const TEST_FROZEN_CRED_ID = `cred_frozen_${TEST_RUN_ID}`;
const TEST_SUSPENDED_CRED_ID = `cred_suspended_${TEST_RUN_ID}`;

const VALID_FOUNDER_TOKEN = `tok_founder_${TEST_RUN_ID}`;
const VALID_FROZEN_TOKEN = `tok_frozen_${TEST_RUN_ID}`;
const INVALID_TOKEN = `tok_invalid_${TEST_RUN_ID}`;

const createdChallengeIds: string[] = [];

function makeReq(
  url: string,
  opts?: {
    method?: string;
    headers?: Record<string, string>;
    body?: Record<string, unknown>;
  }
): NextRequest {
  const headers = new Headers(opts?.headers || {});
  if (opts?.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  return new NextRequest(url, {
    method: opts?.method || (opts?.body ? "POST" : "GET"),
    headers,
    body: opts?.body ? JSON.stringify(opts.body) : undefined,
  });
}

function extractCookiePair(setCookieHeader: string | null, name: string): string {
  if (!setCookieHeader) return "";
  const match = setCookieHeader.match(new RegExp(`${name}=([^;]+)`));
  return match ? `${name}=${match[1]}` : "";
}

async function verifyOriginResolution() {
  const savedEnv = {
    SOLOHOST_PUBLIC_URL: process.env.SOLOHOST_PUBLIC_URL,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    SOLOHOST_FALLBACK_HOST: process.env.SOLOHOST_FALLBACK_HOST,
    NODE_IP: process.env.NODE_IP,
  };

  try {
    process.env.SOLOHOST_PUBLIC_URL = "https://solohost.pinet.com";
    process.env.NEXT_PUBLIC_APP_URL = "";
    process.env.SOLOHOST_FALLBACK_HOST = "192.168.8.108";
    const o1 = resolveChallengeOrigin(
      makeReq("http://0.0.0.0:3000/api/auth/challenge", {
        headers: { host: "0.0.0.0:3000" },
      })
    );
    assert.equal(o1, "https://solohost.pinet.com");

    process.env.SOLOHOST_PUBLIC_URL = "http://0.0.0.0:3000";
    process.env.NEXT_PUBLIC_APP_URL = "http://127.0.0.1:3000";
    const o2 = resolveChallengeOrigin(
      makeReq("http://127.0.0.1:3000/api/auth/challenge", {
        headers: {
          host: "127.0.0.1:3000",
          "x-forwarded-host": "dhqbw81n0kf8.solohost.pinet.com",
          "x-forwarded-proto": "https",
        },
      })
    );
    assert.equal(o2, "https://dhqbw81n0kf8.solohost.pinet.com");

    process.env.SOLOHOST_PUBLIC_URL = "";
    process.env.NEXT_PUBLIC_APP_URL = "";
    process.env.SOLOHOST_FALLBACK_HOST = "192.168.8.108";
    const o3 = resolveChallengeOrigin(
      makeReq("http://127.0.0.1:3000/api/auth/challenge", {
        headers: { host: "127.0.0.1:3000" },
      })
    );
    assert.equal(o3, "http://192.168.8.108:3000");

    const o4 = resolveChallengeOrigin(
      makeReq("http://0.0.0.0:3000/api/auth/challenge", {
        headers: { host: "0.0.0.0:3000" },
      })
    );
    assert.equal(o4, "http://192.168.8.108:3000");

    process.env.SOLOHOST_FALLBACK_HOST = "";
    process.env.NODE_IP = "";
    const o5 = resolveChallengeOrigin(
      makeReq("http://192.168.8.108:3000/api/auth/challenge", {
        headers: { host: "192.168.8.108:3000" },
      })
    );
    assert.equal(o5, "http://192.168.8.108:3000");

    console.log("[PASS] Phone-reachable QR origin resolution matrix (5/5)");
  } finally {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

async function main() {
  await verifyOriginResolution();

  const db = prisma as any;
  const originalFetch = globalThis.fetch;
  const savedFounderEnv = process.env.FOUNDER_PI_UID;
  const savedFallbackEnv = process.env.SOLOHOST_FALLBACK_HOST;
  const savedPublicEnv = process.env.SOLOHOST_PUBLIC_URL;

  process.env.FOUNDER_PI_UID = TEST_FOUNDER_UID;
  process.env.SOLOHOST_FALLBACK_HOST = "192.168.8.108";
  process.env.SOLOHOST_PUBLIC_URL = "";

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === "string" ? input : input.toString();
    if (urlStr === "https://api.minepi.com/v2/me") {
      const headers = new Headers(init?.headers || {});
      const auth = headers.get("authorization") || "";
      if (auth === `Bearer ${VALID_FOUNDER_TOKEN}`) {
        return new Response(
          JSON.stringify({ uid: TEST_FOUNDER_UID, username: TEST_FOUNDER_USER }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (auth === `Bearer ${VALID_FROZEN_TOKEN}`) {
        return new Response(
          JSON.stringify({ uid: TEST_FROZEN_UID, username: TEST_FROZEN_USER }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ error: "unauthorized" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      });
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  try {
    // Seed temporary frozen node, suspended node & released escrow fixture
    await db.pioneerNode.create({
      data: {
        uid: TEST_FROZEN_UID,
        username: TEST_FROZEN_USER,
        nodeId: `Node-${TEST_FROZEN_UID}`,
        tier: "CITIZEN",
        assignedChamber: "CITIZEN",
        status: "FROZEN",
        isFrozen: true,
      },
    });

    await db.pioneerNode.create({
      data: {
        uid: TEST_SUSPENDED_UID,
        username: TEST_SUSPENDED_USER,
        nodeId: `Node-${TEST_SUSPENDED_UID}`,
        tier: "CITIZEN",
        assignedChamber: "CITIZEN",
        status: "SUSPENDED",
        isFrozen: false,
      },
    });

    await db.escrowLock.create({
      data: {
        escrowId: TEST_ESCROW_ID,
        consumerUid: TEST_FOUNDER_UID,
        amount: 5.0,
        token: "PI",
        status: "RELEASED",
        sorobanTxHash: `tx_verified_${TEST_RUN_ID}`,
        timelockExpiresAt: new Date(Date.now() + 86_400_000),
        serviceDescription: "SoloHost QR Bridge Verification Fixture",
      },
    });

    // === TEST A: Frozen node rejection on QR LOGIN ===
    const frozenMintRes = await createChallenge(
      makeReq("http://127.0.0.1:3000/api/auth/challenge", {
        headers: { host: "127.0.0.1:3000" },
        body: { purpose: "LOGIN" },
      })
    );
    assert.equal(frozenMintRes.status, 201);
    const frozenMint = await frozenMintRes.json();
    createdChallengeIds.push(frozenMint.challengeId);
    assert.ok(
      frozenMint.qrPayload.startsWith("http://192.168.8.108:3000/scan?c="),
      `Expected LAN qrPayload, got ${frozenMint.qrPayload}`
    );

    const frozenConfirmRes = await confirmChallenge(
      makeReq("http://192.168.8.108:3000/api/auth/challenge/confirm", {
        headers: { authorization: `Bearer ${VALID_FROZEN_TOKEN}` },
        body: {
          challengeId: frozenMint.challengeId,
          uid: TEST_FOUNDER_UID,
          username: "PinoyQ8",
        },
      })
    );
    assert.equal(frozenConfirmRes.status, 403);
    const frozenConfirm = await frozenConfirmRes.json();
    assert.equal(frozenConfirm.error, "NODE_SANCTIONED_FROZEN");

    const frozenPollRes = await pollChallenge(
      makeReq(
        `http://192.168.8.108:3000/api/auth/challenge?id=${encodeURIComponent(
          frozenMint.challengeId
        )}`
      )
    );
    const frozenPoll = await frozenPollRes.json();
    assert.equal(frozenPoll.status, "REJECTED");
    assert.equal(frozenPoll.errorMessage, "NODE_SANCTIONED_FROZEN");
    assert.equal(frozenPollRes.headers.get("set-cookie"), null);
    console.log("[PASS] Frozen PioneerNode sanction & spoof rejection (QR LOGIN)");

    // === TEST B: LOGIN lifecycle PENDING -> APPROVED -> CONSUMED + HttpOnly mesh_session ===
    const loginMintRes = await createChallenge(
      makeReq("http://0.0.0.0:3000/api/auth/challenge", {
        headers: {
          host: "0.0.0.0:3000",
          "x-forwarded-host": "solohost.pinet.com",
          "x-forwarded-proto": "https",
        },
        body: { purpose: "LOGIN", nodeId: "Node-001-X570-Taichi" },
      })
    );
    assert.equal(loginMintRes.status, 201);
    const loginMint = await loginMintRes.json();
    createdChallengeIds.push(loginMint.challengeId);
    assert.equal(loginMint.status, "PENDING");
    assert.equal(loginMint.shortCode.length, 6);
    assert.ok(
      loginMint.qrPayload.startsWith("https://solohost.pinet.com/scan?c="),
      `Expected tunnel qrPayload, got ${loginMint.qrPayload}`
    );

    const badConfirmRes = await confirmChallenge(
      makeReq("http://192.168.8.108:3000/api/auth/challenge/confirm", {
        headers: { authorization: `Bearer ${INVALID_TOKEN}` },
        body: { shortCode: loginMint.shortCode, uid: TEST_FOUNDER_UID },
      })
    );
    assert.equal(badConfirmRes.status, 401);

    const previewPendingRes = await pollChallenge(
      makeReq(
        `http://192.168.8.108:3000/api/auth/challenge?code=${loginMint.shortCode}&preview=1`
      )
    );
    const previewPending = await previewPendingRes.json();
    assert.equal(previewPending.status, "PENDING");
    assert.equal(previewPendingRes.headers.get("set-cookie"), null);

    const loginConfirmRes = await confirmChallenge(
      makeReq("http://192.168.8.108:3000/api/auth/challenge/confirm", {
        headers: { authorization: `Bearer ${VALID_FOUNDER_TOKEN}` },
        body: {
          shortCode: loginMint.shortCode,
          uid: "spoofed_attacker_uid",
          username: "spoofed_attacker",
        },
      })
    );
    assert.equal(loginConfirmRes.status, 200);
    const loginConfirm = await loginConfirmRes.json();
    assert.equal(loginConfirm.status, "APPROVED");
    assert.equal(loginConfirm.pioneer.uid, TEST_FOUNDER_UID);
    assert.equal(loginConfirm.pioneer.tier, "BAZAAR_FOUNDER");
    assert.equal(loginConfirm.pioneer.assignedChamber, "FOUNDER");
    assert.equal(loginConfirm.pioneer.isFounder, true);

    const previewApprovedRes = await pollChallenge(
      makeReq(
        `http://192.168.8.108:3000/api/auth/challenge?id=${encodeURIComponent(
          loginMint.challengeId
        )}&preview=1`
      )
    );
    const previewApproved = await previewApprovedRes.json();
    assert.equal(previewApproved.status, "APPROVED");
    assert.equal(previewApprovedRes.headers.get("set-cookie"), null);

    const loginConsumeRes = await pollChallenge(
      makeReq(
        `http://192.168.8.108:3000/api/auth/challenge?id=${encodeURIComponent(
          loginMint.challengeId
        )}`,
        { headers: { host: "192.168.8.108:3000" } }
      )
    );
    assert.equal(loginConsumeRes.status, 200);
    const loginConsume = await loginConsumeRes.json();
    assert.equal(loginConsume.status, "CONSUMED");
    assert.equal(loginConsume.consumed, true);
    assert.equal(loginConsume.pioneer.uid, TEST_FOUNDER_UID);
    assert.equal(loginConsume.pioneer.isFounder, true);

    const setCookie = loginConsumeRes.headers.get("set-cookie") || "";
    assert.ok(setCookie.includes(`mesh_session=${TEST_FOUNDER_UID}`));
    assert.ok(/httponly/i.test(setCookie));
    assert.ok(!/;\s*secure/i.test(setCookie));

    const loginReplayRes = await pollChallenge(
      makeReq(
        `http://192.168.8.108:3000/api/auth/challenge?id=${encodeURIComponent(
          loginMint.challengeId
        )}`
      )
    );
    const loginReplay = await loginReplayRes.json();
    assert.equal(loginReplay.status, "CONSUMED");
    assert.equal(loginReplayRes.headers.get("set-cookie"), null);

    console.log(
      "[PASS] QR LOGIN lifecycle PENDING -> APPROVED -> CONSUMED + HttpOnly mesh_session"
    );

    // === TEST C: ESCROW_ACTION lifecycle PENDING -> APPROVED -> CONSUMED (NO mesh_session) ===
    const escrowMintRes = await createChallenge(
      makeReq("http://127.0.0.1:3000/api/auth/challenge", {
        headers: { host: "127.0.0.1:3000" },
        body: {
          purpose: "ESCROW_ACTION",
          escrowId: TEST_ESCROW_ID,
          action: "RELEASE",
          amountStroops: "50000000",
        },
      })
    );
    assert.equal(escrowMintRes.status, 201);
    const escrowMint = await escrowMintRes.json();
    createdChallengeIds.push(escrowMint.challengeId);

    const escrowConfirmRes = await confirmChallenge(
      makeReq("http://192.168.8.108:3000/api/auth/challenge/confirm", {
        headers: { authorization: `Bearer ${VALID_FOUNDER_TOKEN}` },
        body: { challengeId: escrowMint.challengeId },
      })
    );
    assert.equal(escrowConfirmRes.status, 200);
    const escrowConfirm = await escrowConfirmRes.json();
    assert.equal(escrowConfirm.status, "APPROVED");
    assert.equal(escrowConfirm.txHash, `tx_verified_${TEST_RUN_ID}`);

    const escrowConsumeRes = await pollChallenge(
      makeReq(
        `http://192.168.8.108:3000/api/auth/challenge?id=${encodeURIComponent(
          escrowMint.challengeId
        )}`
      )
    );
    assert.equal(escrowConsumeRes.status, 200);
    const escrowConsume = await escrowConsumeRes.json();
    assert.equal(escrowConsume.status, "CONSUMED");
    assert.equal(escrowConsumeRes.headers.get("set-cookie"), null);
    console.log(
      "[PASS] ESCROW_ACTION lifecycle PENDING -> APPROVED -> CONSUMED (no mesh_session cookie)"
    );

    // === TEST D: Passkey Verification (GET/POST /api/auth/passkey/verify) ===
    // 1. Unknown passkey -> 404 PASSKEY_NOT_FOUND
    const unknownPkRes = await verifyPasskey(
      makeReq("https://solohost.pinet.com/api/auth/passkey/verify", {
        headers: {
          "x-forwarded-host": "solohost.pinet.com",
          "x-forwarded-proto": "https",
        },
        body: {
          credentialId: "cred_nonexistent_12345678",
          pioneerUid: TEST_FOUNDER_UID, // Spoof attempt — must be ignored!
        },
      })
    );
    assert.equal(unknownPkRes.status, 404);
    const unknownPk = await unknownPkRes.json();
    assert.equal(unknownPk.code, "PASSKEY_NOT_FOUND");

    // 2. Seed PasskeyCredentials (real P-256 SPKI key for Founder, plus frozen & suspended creds)
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", {
      namedCurve: "P-256",
    });
    const spkiBase64Url = (
      publicKey.export({ format: "der", type: "spki" }) as Buffer
    ).toString("base64url");

    await db.passkeyCredential.create({
      data: {
        credentialId: TEST_FOUNDER_CRED_ID,
        pioneerUid: TEST_FOUNDER_UID,
        publicKey: spkiBase64Url,
        counter: 0,
        transports: ["internal"],
      },
    });
    await db.passkeyCredential.create({
      data: {
        credentialId: TEST_FROZEN_CRED_ID,
        pioneerUid: TEST_FROZEN_UID,
        publicKey: spkiBase64Url,
        counter: 0,
        transports: ["internal"],
      },
    });
    await db.passkeyCredential.create({
      data: {
        credentialId: TEST_SUSPENDED_CRED_ID,
        pioneerUid: TEST_SUSPENDED_UID,
        publicKey: spkiBase64Url,
        counter: 0,
        transports: ["internal"],
      },
    });

    // 3. Frozen node passkey verify -> 403 NODE_FROZEN, counter stays 0, no mesh_session minted
    const frozenPkRes = await verifyPasskey(
      makeReq("https://solohost.pinet.com/api/auth/passkey/verify", {
        headers: {
          "x-forwarded-host": "solohost.pinet.com",
          "x-forwarded-proto": "https",
          "x-pioneer-uid": TEST_FOUNDER_UID,
        },
        body: {
          credentialId: TEST_FROZEN_CRED_ID,
          uid: TEST_FOUNDER_UID,
          username: TEST_FOUNDER_USER,
        },
      })
    );
    assert.equal(frozenPkRes.status, 403);
    const frozenPk = await frozenPkRes.json();
    assert.equal(frozenPk.code, "NODE_FROZEN");
    assert.equal(frozenPk.isFrozen, true);
    const frozenCredAfter = await db.passkeyCredential.findUnique({
      where: { credentialId: TEST_FROZEN_CRED_ID },
    });
    assert.equal(frozenCredAfter?.counter, 0);

    // 4. Suspended node passkey verify -> 403 NODE_SUSPENDED, counter stays 0
    const suspendedPkRes = await verifyPasskey(
      makeReq("https://solohost.pinet.com/api/auth/passkey/verify", {
        headers: {
          "x-forwarded-host": "solohost.pinet.com",
          "x-forwarded-proto": "https",
        },
        body: { credentialId: TEST_SUSPENDED_CRED_ID },
      })
    );
    assert.equal(suspendedPkRes.status, 403);
    const suspendedPk = await suspendedPkRes.json();
    assert.equal(suspendedPk.code, "NODE_SUSPENDED");

    // 5. Server options + bad signature -> 401 PASSKEY_SIGNATURE_INVALID
    const optRes1 = await getPasskeyOptions(
      makeReq("http://127.0.0.1:3000/api/auth/passkey/verify", {
        headers: {
          "x-forwarded-host": "solohost.pinet.com",
          "x-forwarded-proto": "https",
        },
      })
    );
    assert.equal(optRes1.status, 200);
    const opt1 = await optRes1.json();
    assert.equal(opt1.options.rpId, "solohost.pinet.com");
    const challengeCookie1 = extractCookiePair(
      optRes1.headers.get("set-cookie"),
      "passkey_challenge"
    );
    assert.ok(challengeCookie1.startsWith("passkey_challenge="));

    const badClientData = Buffer.from(
      JSON.stringify({
        type: "webauthn.get",
        challenge: opt1.options.challenge,
        origin: "https://solohost.pinet.com",
      })
    );
    const authData = crypto.randomBytes(37);
    const badSigRes = await verifyPasskey(
      makeReq("http://127.0.0.1:3000/api/auth/passkey/verify", {
        headers: {
          "x-forwarded-host": "solohost.pinet.com",
          "x-forwarded-proto": "https",
          cookie: challengeCookie1,
        },
        body: {
          credentialId: TEST_FOUNDER_CRED_ID,
          response: {
            clientDataJSON: badClientData.toString("base64url"),
            authenticatorData: authData.toString("base64url"),
            signature: crypto.randomBytes(64).toString("base64url"),
          },
        },
      })
    );
    assert.equal(badSigRes.status, 401);
    const badSigBody = await badSigRes.json();
    assert.equal(badSigBody.code, "PASSKEY_SIGNATURE_INVALID");

    // 6. Valid SPKI WebAuthn assertion over HTTPS -> 200, counter=1, Secure+HttpOnly mesh_session
    const optRes2 = await getPasskeyOptions(
      makeReq("http://127.0.0.1:3000/api/auth/passkey/verify", {
        headers: {
          "x-forwarded-host": "solohost.pinet.com",
          "x-forwarded-proto": "https",
        },
      })
    );
    const opt2 = await optRes2.json();
    const challengeCookie2 = extractCookiePair(
      optRes2.headers.get("set-cookie"),
      "passkey_challenge"
    );

    const validClientData = Buffer.from(
      JSON.stringify({
        type: "webauthn.get",
        challenge: opt2.options.challenge,
        origin: "https://solohost.pinet.com",
      })
    );
    const clientDataHash = crypto
      .createHash("sha256")
      .update(validClientData)
      .digest();
    const validSignature = crypto.sign(
      "sha256",
      Buffer.concat([authData, clientDataHash]),
      privateKey
    );

    const validPkHttpsRes = await verifyPasskey(
      makeReq("http://127.0.0.1:3000/api/auth/passkey/verify", {
        headers: {
          "x-forwarded-host": "solohost.pinet.com",
          "x-forwarded-proto": "https",
          cookie: challengeCookie2,
        },
        body: {
          credentialId: TEST_FOUNDER_CRED_ID,
          uid: "spoofed_evil_uid", // Must be ignored!
          username: "spoofed_evil_user",
          response: {
            clientDataJSON: validClientData.toString("base64url"),
            authenticatorData: authData.toString("base64url"),
            signature: validSignature.toString("base64url"),
          },
        },
      })
    );
    assert.equal(validPkHttpsRes.status, 200);
    const validPkHttps = await validPkHttpsRes.json();
    assert.equal(validPkHttps.success, true);
    assert.equal(validPkHttps.uid, TEST_FOUNDER_UID);
    assert.equal(validPkHttps.username, TEST_FOUNDER_USER);
    assert.equal(validPkHttps.tier, "BAZAAR_FOUNDER");
    assert.equal(validPkHttps.status, "ACTIVE");
    assert.equal(validPkHttps.isFrozen, false);
    assert.equal(validPkHttps.isFounder, true);
    assert.equal(validPkHttps.counter, 1);

    const httpsCookieHeader = validPkHttpsRes.headers.get("set-cookie") || "";
    assert.ok(httpsCookieHeader.includes(`mesh_session=${TEST_FOUNDER_UID}`));
    assert.ok(/httponly/i.test(httpsCookieHeader));
    assert.ok(/;\s*secure/i.test(httpsCookieHeader), `Expected Secure on HTTPS, got: ${httpsCookieHeader}`);
    assert.ok(/samesite=lax/i.test(httpsCookieHeader));

    // 7. Passkey verify over plain LAN HTTP -> counter=2, HttpOnly non-Secure mesh_session
    const validPkLanRes = await verifyPasskey(
      makeReq("http://192.168.8.108:3000/api/auth/passkey/verify", {
        headers: { host: "192.168.8.108:3000" },
        body: { credentialId: TEST_FOUNDER_CRED_ID },
      })
    );
    assert.equal(validPkLanRes.status, 200);
    const validPkLan = await validPkLanRes.json();
    assert.equal(validPkLan.counter, 2);
    const lanCookieHeader = validPkLanRes.headers.get("set-cookie") || "";
    assert.ok(lanCookieHeader.includes(`mesh_session=${TEST_FOUNDER_UID}`));
    assert.ok(/httponly/i.test(lanCookieHeader));
    assert.ok(!/;\s*secure/i.test(lanCookieHeader), `Expected non-Secure on LAN HTTP, got: ${lanCookieHeader}`);

    // 8. /api/auth/session confirms authenticated Founder standing from passkey mesh_session cookie
    const sessionRes = await getSession(
      makeReq("https://solohost.pinet.com/api/auth/session", {
        headers: {
          "x-forwarded-host": "solohost.pinet.com",
          "x-forwarded-proto": "https",
          cookie: `mesh_session=${TEST_FOUNDER_UID}`,
        },
      })
    );
    const sessionData = await sessionRes.json();
    assert.equal(sessionData.authenticated, true);
    assert.equal(sessionData.pioneer.uid, TEST_FOUNDER_UID);
    assert.equal(sessionData.pioneer.tier, "BAZAAR_FOUNDER");
    assert.equal(sessionData.pioneer.isFounder, true);

    // 9. /api/auth/logout clears mesh_session cleanly
    const logoutRes = await logoutSession(
      makeReq("http://192.168.8.108:3000/api/auth/logout", {
        method: "POST",
        headers: { host: "192.168.8.108:3000" },
      })
    );
    assert.equal(logoutRes.status, 200);
    const logoutCookies = logoutRes.headers.get("set-cookie") || "";
    assert.ok(/mesh_session=;\s*Path=\/;\s*Max-Age=0/i.test(logoutCookies));

    console.log(
      "[PASS] Passkey verify -> counter++ -> HttpOnly mesh_session (HTTPS+LAN) -> /api/auth/session -> /api/auth/logout + 403/404/401 guards"
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (savedFounderEnv === undefined) delete process.env.FOUNDER_PI_UID;
    else process.env.FOUNDER_PI_UID = savedFounderEnv;
    if (savedFallbackEnv === undefined) delete process.env.SOLOHOST_FALLBACK_HOST;
    else process.env.SOLOHOST_FALLBACK_HOST = savedFallbackEnv;
    if (savedPublicEnv === undefined) delete process.env.SOLOHOST_PUBLIC_URL;
    else process.env.SOLOHOST_PUBLIC_URL = savedPublicEnv;

    if (createdChallengeIds.length > 0) {
      await db.qrAuthChallenge
        .deleteMany({ where: { challengeId: { in: createdChallengeIds } } })
        .catch(() => null);
    }
    await db.passkeyCredential
      .deleteMany({
        where: {
          credentialId: {
            in: [
              TEST_FOUNDER_CRED_ID,
              TEST_FROZEN_CRED_ID,
              TEST_SUSPENDED_CRED_ID,
            ],
          },
        },
      })
      .catch(() => null);
    await db.auditLog
      .deleteMany({
        where: {
          nodeId: {
            in: [TEST_FOUNDER_UID, TEST_FROZEN_UID, TEST_SUSPENDED_UID],
          },
        },
      })
      .catch(() => null);
    await db.escrowLock
      .deleteMany({ where: { escrowId: TEST_ESCROW_ID } })
      .catch(() => null);
    await db.pioneerNode
      .deleteMany({
        where: {
          uid: { in: [TEST_FOUNDER_UID, TEST_FROZEN_UID, TEST_SUSPENDED_UID] },
        },
      })
      .catch(() => null);
    await prisma.$disconnect();
  }

  console.log("\nALL SOLOHOST BRIDGE + PASSKEY VERIFICATION CHECKS PASSED.");
}

main().catch((err) => {
  console.error("[VERIFY_SOLOHOST_BRIDGE_FAILED]", err);
  process.exit(1);
});
