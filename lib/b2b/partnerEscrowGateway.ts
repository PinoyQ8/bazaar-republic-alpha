// Location: lib/b2b/partnerEscrowGateway.ts
// Multi-Tenant B2B Partner Escrow-as-a-Service Gateway Engine for External Pi Network Apps.
//
// Solves Pi Network's app-scoped `app_id` wallet & `user_uid` boundaries safely on Mainnet & Testnet:
//   1. Per-Partner Scoped HMAC-SHA256 Request Authentication (`x-bazaar-partner-id`, `x-bazaar-timestamp`,
//      `x-bazaar-nonce`, `x-bazaar-signature`) with ±5m clock-skew guard & bounded anti-replay nonce LRU.
//   2. Strict Multi-Tenant Ownership Isolation (`assertPartnerOwnsEscrow` + tenant-prefixed Soroban symbols)
//      preventing Partner A from ever reading, delivering, releasing, disputing, or refunding Partner B's escrows.
//   3. Cross-App Party Anchoring via Pi Mainnet/Testnet `G...` Ed25519 Public Keys and/or `@username` handles
//      (never relying solely on app-scoped `user_uid`s).
//   4. Dual Custody Modes: `HOSTED_HANDOFF` (Bazaar 3m QR/deep-link U2A lock with 0.1 Pi Mainnet pilot cap)
//      and `ARBITRATION_ONLY` (Zero cross-app custody: Partner App holds U2A funds, Bazaar runs 48h timer +
//      5-Elder VRF dispute court and issues HMAC-signed settlement verdicts).
//   5. Signed, SSRF-Guarded Outbound Partner Webhooks (`escrow.created`, `escrow.delivered`,
//      `escrow.disputed`, `escrow.released`, `escrow.refunded`).

import crypto from "node:crypto";
import { isAllowedAlertWebhookUrl, redactSensitiveData } from "@/lib/observability/alerts";
import { isValidPiPublicKey } from "@/lib/pi/horizonClient";
import { isCanonical64HexTxid } from "@/lib/escrow/timelockEngine";

export const STROOPS_PER_PI_BIGINT = 10_000_000n;
export const MAINNET_B2B_HOSTED_PILOT_CAP_STROOPS = 1_000_000n; // 0.1000000 Pi pre-audit hosted safety ceiling
export const B2B_TIMESTAMP_TOLERANCE_MS = 5 * 60 * 1000; // ±5 minutes
export const B2B_NONCE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const B2B_WEBHOOK_TIMEOUT_MS = 3_500;

const PARTNER_ID_RE = /^[a-z0-9_]{3,24}$/;
const NONCE_RE = /^[A-Za-z0-9._:-]{8,64}$/;
const PI_USERNAME_RE = /^@?[A-Za-z0-9_.]{3,32}$/;
const HEX_SIG_RE = /^(?:sha256=)?([0-9a-fA-F]{64})$/;

export type B2bEscrowCustodyMode = "HOSTED_HANDOFF" | "ARBITRATION_ONLY";

export type B2bWebhookEventType =
  | "escrow.created"
  | "escrow.delivered"
  | "escrow.disputed"
  | "escrow.released"
  | "escrow.refunded";

export interface B2bPartnerTenantConfig {
  partnerId: string;
  name: string;
  hmacSecret: string;
  webhookSecret: string;
  defaultWebhookUrl: string | null;
  allowedModes: readonly B2bEscrowCustodyMode[];
  active: boolean;
}

export interface NonceReplayTracker {
  checkAndRecord: (partnerId: string, nonce: string, nowMs?: number) => boolean;
  size: () => number;
  clear: () => void;
}

/** Creates a bounded LRU anti-replay nonce tracker for `(partnerId, nonce)` pairs. */
export function createNonceReplayTracker(maxEntries = 5_000): NonceReplayTracker {
  const safeMax = Math.max(32, Math.trunc(maxEntries));
  const seen = new Map<string, number>();

  function prune(nowMs: number) {
    if (seen.size < safeMax) return;
    for (const [k, expMs] of seen.entries()) {
      if (expMs <= nowMs) seen.delete(k);
    }
    while (seen.size >= safeMax) {
      const oldest = seen.keys().next().value;
      if (oldest === undefined) break;
      seen.delete(oldest);
    }
  }

  return {
    checkAndRecord(partnerId: string, nonce: string, nowMs = Date.now()): boolean {
      const key = `${partnerId}:${nonce}`;
      const existingExp = seen.get(key);
      if (existingExp !== undefined && existingExp > nowMs) {
        return false; // Replay detected!
      }
      prune(nowMs);
      seen.set(key, nowMs + B2B_NONCE_TTL_MS);
      return true;
    },
    size: () => seen.size,
    clear: () => seen.clear(),
  };
}

const globalForB2bNonce = globalThis as typeof globalThis & {
  __bazaarB2bNonceTracker?: NonceReplayTracker;
};

export const sharedB2bNonceTracker: NonceReplayTracker =
  globalForB2bNonce.__bazaarB2bNonceTracker ?? createNonceReplayTracker(5_000);
if (!globalForB2bNonce.__bazaarB2bNonceTracker) {
  globalForB2bNonce.__bazaarB2bNonceTracker = sharedB2bNonceTracker;
}

function timingSafeEqualHex(hexA: string, hexB: string): boolean {
  const cleanA = hexA.trim().toLowerCase();
  const cleanB = hexB.trim().toLowerCase();
  if (cleanA.length !== 64 || cleanB.length !== 64) return false;
  try {
    return crypto.timingSafeEqual(
      Buffer.from(cleanA, "hex"),
      Buffer.from(cleanB, "hex")
    );
  } catch {
    return false;
  }
}

export function sha256Hex(raw: string): string {
  return crypto.createHash("sha256").update(raw, "utf8").digest("hex");
}

/**
 * Loads configured B2B Partner Tenants from `B2B_PARTNER_APPS_JSON` and/or
 * `B2B_PARTNER_<PARTNER_ID>_SECRET` process environment variables (never touches `.env*` files).
 */
export function loadB2bPartnerRegistry(
  env: Record<string, string | undefined> = process.env
): Map<string, B2bPartnerTenantConfig> {
  const registry = new Map<string, B2bPartnerTenantConfig>();

  const rawJson = String(env.B2B_PARTNER_APPS_JSON || "").trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (!item || typeof item !== "object") continue;
          const partnerId = String(item.partnerId || "")
            .trim()
            .toLowerCase();
          const hmacSecret = String(item.hmacSecret || "").trim();
          if (!PARTNER_ID_RE.test(partnerId) || hmacSecret.length < 16) continue;

          const webhookSecret =
            String(item.webhookSecret || "").trim().length >= 16
              ? String(item.webhookSecret).trim()
              : hmacSecret;
          const defaultWebhookUrl =
            typeof item.defaultWebhookUrl === "string" &&
            isAllowedAlertWebhookUrl(item.defaultWebhookUrl)
              ? item.defaultWebhookUrl.trim()
              : null;

          const modesRaw = Array.isArray(item.allowedModes)
            ? item.allowedModes
            : ["HOSTED_HANDOFF", "ARBITRATION_ONLY"];
          const allowedModes = modesRaw.filter(
            (m: unknown): m is B2bEscrowCustodyMode =>
              m === "HOSTED_HANDOFF" || m === "ARBITRATION_ONLY"
          );

          registry.set(partnerId, {
            partnerId,
            name: String(item.name || partnerId).trim().slice(0, 80),
            hmacSecret,
            webhookSecret,
            defaultWebhookUrl,
            allowedModes:
              allowedModes.length > 0
                ? allowedModes
                : ["HOSTED_HANDOFF", "ARBITRATION_ONLY"],
            active: item.active !== false,
          });
        }
      }
    } catch {
      // Malformed JSON fails closed (0 tenants loaded from JSON)
    }
  }

  // Support individual `B2B_PARTNER_<ID>_SECRET` env variables as well
  for (const [key, val] of Object.entries(env)) {
    const match = /^B2B_PARTNER_([A-Z0-9_]{3,24})_SECRET$/.exec(key);
    if (!match || !val) continue;
    const partnerId = match[1].toLowerCase();
    const secret = val.trim();
    if (!PARTNER_ID_RE.test(partnerId) || secret.length < 16) continue;
    if (registry.has(partnerId)) continue;

    const webhookKey = `B2B_PARTNER_${match[1]}_WEBHOOK_URL`;
    const rawWebhook = String(env[webhookKey] || "").trim();
    registry.set(partnerId, {
      partnerId,
      name: partnerId,
      hmacSecret: secret,
      webhookSecret: secret,
      defaultWebhookUrl: isAllowedAlertWebhookUrl(rawWebhook) ? rawWebhook : null,
      allowedModes: ["HOSTED_HANDOFF", "ARBITRATION_ONLY"],
      active: true,
    });
  }

  return registry;
}

/**
 * Computes canonical HMAC-SHA256 signature for a Partner B2B API call:
 *   `BZR_B2B_V1\n<partnerId>\n<timestampMs>\n<nonce>\n<METHOD>\n<pathname>\n<sha256Hex(rawBody)>`
 */
export function computeB2bRequestSignature(params: {
  partnerId: string;
  hmacSecret: string;
  timestampMs: number | string;
  nonce: string;
  method: string;
  pathname: string;
  rawBody: string;
}): string {
  const canonical = [
    "BZR_B2B_V1",
    String(params.partnerId).trim().toLowerCase(),
    String(params.timestampMs).trim(),
    String(params.nonce).trim(),
    String(params.method).trim().toUpperCase(),
    String(params.pathname).trim(),
    sha256Hex(params.rawBody || ""),
  ].join("\n");

  return crypto
    .createHmac("sha256", params.hmacSecret)
    .update(canonical, "utf8")
    .digest("hex");
}

export type VerifyB2bPartnerResult =
  | { ok: true; partner: B2bPartnerTenantConfig; timestampMs: number; nonce: string }
  | {
      ok: false;
      status: 401 | 403;
      code:
        | "MISSING_B2B_AUTH_HEADERS"
        | "INVALID_PARTNER_ID_FORMAT"
        | "UNKNOWN_OR_INACTIVE_PARTNER"
        | "INVALID_TIMESTAMP"
        | "TIMESTAMP_OUTSIDE_WINDOW"
        | "INVALID_NONCE_FORMAT"
        | "REPLAY_NONCE_DETECTED"
        | "INVALID_HMAC_SIGNATURE";
      error: string;
    };

/**
 * Authenticates an external Pi App backend request using scoped per-partner HMAC-SHA256,
 * timestamp freshness (±5m), and anti-replay nonce tracking.
 */
export function verifyB2bPartnerRequest(params: {
  headers: { get(name: string): string | null };
  method: string;
  pathname: string;
  rawBody: string;
  nowMs?: number;
  env?: Record<string, string | undefined>;
  nonceTracker?: NonceReplayTracker;
}): VerifyB2bPartnerResult {
  const nowMs = params.nowMs ?? Date.now();
  const rawPartnerId = (params.headers.get("x-bazaar-partner-id") || "")
    .trim()
    .toLowerCase();
  const rawTs = (params.headers.get("x-bazaar-timestamp") || "").trim();
  const rawNonce = (params.headers.get("x-bazaar-nonce") || "").trim();
  const rawSig = (params.headers.get("x-bazaar-signature") || "").trim();

  if (!rawPartnerId || !rawTs || !rawNonce || !rawSig) {
    return {
      ok: false,
      status: 401,
      code: "MISSING_B2B_AUTH_HEADERS",
      error:
        "Required headers: x-bazaar-partner-id, x-bazaar-timestamp, x-bazaar-nonce, x-bazaar-signature.",
    };
  }

  if (!PARTNER_ID_RE.test(rawPartnerId)) {
    return {
      ok: false,
      status: 401,
      code: "INVALID_PARTNER_ID_FORMAT",
      error: "x-bazaar-partner-id must match [a-z0-9_]{3,24}.",
    };
  }

  if (!NONCE_RE.test(rawNonce)) {
    return {
      ok: false,
      status: 401,
      code: "INVALID_NONCE_FORMAT",
      error: "x-bazaar-nonce must be 8..64 ASCII characters.",
    };
  }

  if (!/^\d{10,15}$/.test(rawTs)) {
    return {
      ok: false,
      status: 401,
      code: "INVALID_TIMESTAMP",
      error: "x-bazaar-timestamp must be Unix epoch milliseconds (or seconds).",
    };
  }

  const parsedNum = Number(rawTs);
  const timestampMs = rawTs.length === 10 ? parsedNum * 1000 : parsedNum;
  if (
    !Number.isFinite(timestampMs) ||
    Math.abs(nowMs - timestampMs) > B2B_TIMESTAMP_TOLERANCE_MS
  ) {
    return {
      ok: false,
      status: 401,
      code: "TIMESTAMP_OUTSIDE_WINDOW",
      error: "Request timestamp is outside the ±5 minute replay protection window.",
    };
  }

  const registry = loadB2bPartnerRegistry(params.env);
  const partner = registry.get(rawPartnerId);
  if (!partner || !partner.active) {
    return {
      ok: false,
      status: 403,
      code: "UNKNOWN_OR_INACTIVE_PARTNER",
      error: `Partner tenant '${rawPartnerId}' is not registered or is inactive.`,
    };
  }

  const sigMatch = HEX_SIG_RE.exec(rawSig);
  const extractedHex = sigMatch ? sigMatch[1] : "";
  const expectedHex = computeB2bRequestSignature({
    partnerId: rawPartnerId,
    hmacSecret: partner.hmacSecret,
    timestampMs: rawTs,
    nonce: rawNonce,
    method: params.method,
    pathname: params.pathname,
    rawBody: params.rawBody,
  });

  if (!extractedHex || !timingSafeEqualHex(extractedHex, expectedHex)) {
    return {
      ok: false,
      status: 401,
      code: "INVALID_HMAC_SIGNATURE",
      error: "Partner HMAC-SHA256 request signature verification failed.",
    };
  }

  const tracker = params.nonceTracker ?? sharedB2bNonceTracker;
  if (!tracker.checkAndRecord(rawPartnerId, rawNonce, nowMs)) {
    return {
      ok: false,
      status: 401,
      code: "REPLAY_NONCE_DETECTED",
      error: "Duplicate x-bazaar-nonce detected within replay protection window.",
    };
  }

  return {
    ok: true,
    partner,
    timestampMs,
    nonce: rawNonce,
  };
}

export interface CrossAppPartyInput {
  walletAddress?: string | null;
  piUsername?: string | null;
  partnerScopedUid?: string | null;
}

export interface NormalizedCrossAppParty {
  walletAddress: string | null;
  piUsername: string | null;
  partnerScopedUid: string | null;
  canonicalConsumerKey: string;
}

/**
 * Validates and normalizes cross-app Pioneer identity so B2B escrows never depend solely
 * on app-scoped `user_uid`s. Requires a valid 56-char `G...` Pi Mainnet/Testnet public key
 * and/or a verified `@username` handle.
 */
export function validateCrossAppPartyAnchor(
  party: CrossAppPartyInput | null | undefined,
  roleLabel: "buyer" | "seller",
  partnerId: string
):
  | { ok: true; party: NormalizedCrossAppParty }
  | { ok: false; code: string; error: string } {
  if (!party || typeof party !== "object") {
    return {
      ok: false,
      code: `MISSING_${roleLabel.toUpperCase()}_PARTY`,
      error: `Missing ${roleLabel} identity object.`,
    };
  }

  const rawWallet = String(party.walletAddress || "").trim();
  const rawUser = String(party.piUsername || "").trim();
  const rawScopedUid = String(party.partnerScopedUid || "").trim();

  let walletAddress: string | null = null;
  if (rawWallet) {
    if (!isValidPiPublicKey(rawWallet)) {
      return {
        ok: false,
        code: `INVALID_${roleLabel.toUpperCase()}_WALLET_ADDRESS`,
        error: `${roleLabel} walletAddress must be a valid 56-character Stellar/Pi 'G...' public key.`,
      };
    }
    walletAddress = rawWallet;
  }

  let piUsername: string | null = null;
  if (rawUser) {
    if (!PI_USERNAME_RE.test(rawUser)) {
      return {
        ok: false,
        code: `INVALID_${roleLabel.toUpperCase()}_PI_USERNAME`,
        error: `${roleLabel} piUsername must match @?[A-Za-z0-9_.]{3,32}.`,
      };
    }
    piUsername = `@${rawUser.replace(/^@/, "").toLowerCase()}`;
  }

  if (!walletAddress && !piUsername) {
    return {
      ok: false,
      code: `UNANCHORED_${roleLabel.toUpperCase()}_IDENTITY`,
      error: `Because Pi user_uid is app-scoped, ${roleLabel} must provide a valid 'G...' walletAddress and/or piUsername.`,
    };
  }

  const partnerScopedUid = rawScopedUid ? rawScopedUid.slice(0, 64) : null;
  const canonicalConsumerKey = walletAddress
    ? walletAddress
    : `piuser:${piUsername!.slice(1)}@${partnerId}`;

  return {
    ok: true,
    party: {
      walletAddress,
      piUsername,
      partnerScopedUid,
      canonicalConsumerKey,
    },
  };
}

export function validateB2bEscrowParties(params: {
  partnerId: string;
  buyer: CrossAppPartyInput | null | undefined;
  seller: CrossAppPartyInput | null | undefined;
  custodyMode: B2bEscrowCustodyMode;
}):
  | {
      ok: true;
      buyer: NormalizedCrossAppParty;
      seller: NormalizedCrossAppParty;
    }
  | { ok: false; code: string; error: string } {
  const b = validateCrossAppPartyAnchor(params.buyer, "buyer", params.partnerId);
  if (!b.ok) return b;
  const s = validateCrossAppPartyAnchor(params.seller, "seller", params.partnerId);
  if (!s.ok) return s;

  if (
    (b.party.walletAddress &&
      s.party.walletAddress &&
      b.party.walletAddress === s.party.walletAddress) ||
    (b.party.piUsername &&
      s.party.piUsername &&
      b.party.piUsername === s.party.piUsername)
  ) {
    return {
      ok: false,
      code: "SELF_ESCROW_FORBIDDEN",
      error: "Buyer and seller cannot resolve to the same walletAddress or piUsername.",
    };
  }

  if (params.custodyMode === "HOSTED_HANDOFF" && !s.party.walletAddress && !s.party.piUsername) {
    return {
      ok: false,
      code: "MISSING_SELLER_PAYOUT_ANCHOR",
      error: "HOSTED_HANDOFF requires a valid seller walletAddress or piUsername for A2U settlement.",
    };
  }

  return {
    ok: true,
    buyer: b.party,
    seller: s.party,
  };
}

/**
 * Generates a deterministic, tenant-namespaced Soroban-compatible `escrowId` (`<= 32` chars `[A-Z0-9_]+`)
 * from `(partnerId, partnerOrderId)` so partner order retries are idempotent and tenant-isolated.
 */
export function buildScopedB2bEscrowId(
  partnerId: string,
  partnerOrderId: string
): string {
  const cleanPartner = partnerId
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 10);
  const digest14 = sha256Hex(`${partnerId.toLowerCase()}:${partnerOrderId.trim()}`)
    .slice(0, 14)
    .toUpperCase();
  return `B2B_${cleanPartner}_${digest14}`; // Max 4 + 10 + 1 + 14 = 29 chars <= 32 Soroban Symbol limit
}

/**
 * Strict multi-tenant guard: ensures a Partner App can ONLY read or mutate its own B2B escrows,
 * never another Partner App's escrows or Bazaar Republic's first-party marketplace escrows.
 */
export function assertPartnerOwnsEscrow(
  partnerId: string,
  escrowRecord: {
    escrowId?: string | null;
    partnerAppId?: string | null;
  } | null
): { ok: true } | { ok: false; status: 403 | 404; code: string; error: string } {
  if (!escrowRecord) {
    return {
      ok: false,
      status: 404,
      code: "ESCROW_NOT_FOUND",
      error: "No matching B2B escrow record found.",
    };
  }

  const normalizedCaller = partnerId.trim().toLowerCase();
  const recordOwner = String(escrowRecord.partnerAppId || "")
    .trim()
    .toLowerCase();

  if (!recordOwner || recordOwner !== normalizedCaller) {
    return {
      ok: false,
      status: 403,
      code: "CROSS_TENANT_ACCESS_DENIED",
      error: "Partner tenant is not authorized to access or mutate this escrow record.",
    };
  }

  return { ok: true };
}

/**
 * Validates custody mode permissions, Mainnet 0.1 Pi hosted pilot cap, and `ARBITRATION_ONLY`
 * 64-hex Pi Horizon `txid` proof.
 */
export function validateB2bCustodyAndAmount(params: {
  partner: B2bPartnerTenantConfig;
  custodyMode: B2bEscrowCustodyMode;
  amountPi: number;
  network: "mainnet" | "testnet";
  txid?: string | null;
  env?: Record<string, string | undefined>;
}):
  | { ok: true; amountStroops: bigint; amountPi: number }
  | { ok: false; status: 400 | 403; code: string; error: string } {
  if (!params.partner.allowedModes.includes(params.custodyMode)) {
    return {
      ok: false,
      status: 403,
      code: "CUSTODY_MODE_NOT_ENABLED_FOR_PARTNER",
      error: `Custody mode '${params.custodyMode}' is not enabled for partner '${params.partner.partnerId}'.`,
    };
  }

  if (!Number.isFinite(params.amountPi) || params.amountPi <= 0) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_AMOUNT_PI",
      error: "amountPi must be a finite positive number.",
    };
  }

  const amountStroops = BigInt(
    Math.round(params.amountPi * Number(STROOPS_PER_PI_BIGINT))
  );
  if (amountStroops <= 0n) {
    return {
      ok: false,
      status: 400,
      code: "AMOUNT_TOO_SMALL",
      error: "amountPi must be at least 0.0000001 Pi (1 stroop).",
    };
  }

  const env = params.env ?? process.env;
  const postAuditUnlocked =
    String(env.ENABLE_POST_AUDIT_MAINNET_PRICING || "")
      .trim()
      .toLowerCase() === "true";

  if (
    params.network === "mainnet" &&
    params.custodyMode === "HOSTED_HANDOFF" &&
    !postAuditUnlocked &&
    amountStroops > MAINNET_B2B_HOSTED_PILOT_CAP_STROOPS
  ) {
    return {
      ok: false,
      status: 403,
      code: "MAINNET_HOSTED_PILOT_CAP_EXCEEDED",
      error:
        "Mainnet HOSTED_HANDOFF escrows are capped at 0.1 Pi pre-audit. Use ARBITRATION_ONLY (zero cross-app custody) for larger Mainnet orders.",
    };
  }

  if (params.custodyMode === "ARBITRATION_ONLY") {
    const cleanTxid = String(params.txid || "").trim();
    if (!isCanonical64HexTxid(cleanTxid)) {
      return {
        ok: false,
        status: 400,
        code: "MISSING_OR_INVALID_HORIZON_TXID",
        error:
          "ARBITRATION_ONLY mode requires a canonical 64-hex Pi Horizon txid proving funds are locked in the Partner App's Pi Wallet.",
      };
    }
  }

  return {
    ok: true,
    amountStroops,
    amountPi: Number(amountStroops) / Number(STROOPS_PER_PI_BIGINT),
  };
}

export interface SignedB2bSettlementVerdict {
  escrowId: string;
  partnerId: string;
  partnerOrderId: string | null;
  verdict: "RELEASE_TO_SELLER" | "REFUND_TO_BUYER";
  amountPi: number;
  recipientWalletAddress: string | null;
  issuedAtIso: string;
  signatureHex: string;
}

/**
 * Produces an HMAC-SHA256 signed settlement authorization for `ARBITRATION_ONLY` partners
 * so their backend can safely verify Bazaar Republic's 48h timelock / 5-Elder verdict before
 * releasing A2U funds from the Partner App's own Pi Wallet.
 */
export function buildSignedB2bSettlementVerdict(params: {
  partner: B2bPartnerTenantConfig;
  escrowId: string;
  partnerOrderId: string | null;
  verdict: "RELEASE_TO_SELLER" | "REFUND_TO_BUYER";
  amountPi: number;
  recipientWalletAddress: string | null;
  issuedAtIso?: string;
}): SignedB2bSettlementVerdict {
  const issuedAtIso = params.issuedAtIso ?? new Date().toISOString();
  const canonical = [
    "BZR_B2B_VERDICT_V1",
    params.partner.partnerId,
    params.escrowId,
    params.partnerOrderId || "",
    params.verdict,
    params.amountPi.toFixed(7),
    params.recipientWalletAddress || "",
    issuedAtIso,
  ].join("|");

  const signatureHex = crypto
    .createHmac("sha256", params.partner.webhookSecret)
    .update(canonical, "utf8")
    .digest("hex");

  return {
    escrowId: params.escrowId,
    partnerId: params.partner.partnerId,
    partnerOrderId: params.partnerOrderId,
    verdict: params.verdict,
    amountPi: params.amountPi,
    recipientWalletAddress: params.recipientWalletAddress,
    issuedAtIso,
    signatureHex,
  };
}

export function signB2bWebhookPayload(
  webhookSecret: string,
  timestampMs: number | string,
  rawJsonBody: string
): string {
  const hex = crypto
    .createHmac("sha256", webhookSecret)
    .update(`${String(timestampMs)}.${rawJsonBody}`, "utf8")
    .digest("hex");
  return `sha256=${hex}`;
}

export function verifyB2bWebhookPayload(params: {
  webhookSecret: string;
  timestampHeader: string;
  signatureHeader: string;
  rawJsonBody: string;
  nowMs?: number;
}): boolean {
  const nowMs = params.nowMs ?? Date.now();
  const tsRaw = String(params.timestampHeader || "").trim();
  if (!/^\d{10,15}$/.test(tsRaw)) return false;
  const tsNum = Number(tsRaw);
  const tsMs = tsRaw.length === 10 ? tsNum * 1000 : tsNum;
  if (!Number.isFinite(tsMs) || Math.abs(nowMs - tsMs) > B2B_TIMESTAMP_TOLERANCE_MS) {
    return false;
  }

  const sigMatch = HEX_SIG_RE.exec(String(params.signatureHeader || "").trim());
  if (!sigMatch) return false;

  const expected = signB2bWebhookPayload(
    params.webhookSecret,
    tsRaw,
    params.rawJsonBody
  ).replace(/^sha256=/, "");

  return timingSafeEqualHex(sigMatch[1], expected);
}

/**
 * Dispatches an HMAC-signed, SSRF-guarded outbound HTTPS webhook to the Partner Pi App.
 * Fails open (never throws) so escrow state transitions never abort on partner endpoint downtime.
 */
export async function dispatchB2bPartnerWebhook(params: {
  partner: B2bPartnerTenantConfig;
  webhookUrlOverride?: string | null;
  event: B2bWebhookEventType;
  escrowId: string;
  data: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}): Promise<{
  dispatched: boolean;
  status?: number;
  skippedReason?: string;
  webhookId: string;
}> {
  const webhookId = `wh_${crypto.randomBytes(10).toString("hex")}`;
  const targetUrl = String(
    params.webhookUrlOverride || params.partner.defaultWebhookUrl || ""
  ).trim();

  if (!targetUrl) {
    return {
      dispatched: false,
      skippedReason: "NO_WEBHOOK_URL_CONFIGURED",
      webhookId,
    };
  }

  if (!isAllowedAlertWebhookUrl(targetUrl)) {
    return {
      dispatched: false,
      skippedReason: "WEBHOOK_URL_SSRF_BLOCKED",
      webhookId,
    };
  }

  const timestampMs = Date.now();
  const safePayload = {
    webhookId,
    event: params.event,
    partnerId: params.partner.partnerId,
    escrowId: params.escrowId,
    timestamp: new Date(timestampMs).toISOString(),
    data: redactSensitiveData(params.data),
  };
  const rawBody = JSON.stringify(safePayload);
  const signature = signB2bWebhookPayload(
    params.partner.webhookSecret,
    timestampMs,
    rawBody
  );

  const fetchFn = params.fetchImpl ?? globalThis.fetch;
  try {
    const res = await fetchFn(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-bazaar-webhook-id": webhookId,
        "x-bazaar-webhook-event": params.event,
        "x-bazaar-webhook-timestamp": String(timestampMs),
        "x-bazaar-webhook-signature": signature,
      },
      body: rawBody,
      cache: "no-store",
      signal: AbortSignal.timeout(B2B_WEBHOOK_TIMEOUT_MS),
    });
    return {
      dispatched: res.ok,
      status: res.status,
      webhookId,
    };
  } catch (err: unknown) {
    return {
      dispatched: false,
      skippedReason:
        err instanceof Error ? err.message : "PARTNER_WEBHOOK_NETWORK_ERROR",
      webhookId,
    };
  }
}
