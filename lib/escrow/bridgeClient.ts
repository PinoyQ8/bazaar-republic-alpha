// Location: lib/escrow/bridgeClient.ts
// Lightweight, isomorphic TypeScript client for external Pi utilities integrating with
// Bazaar Republic's Pi U2A/A2U payment routes and Protocol 30 Soroban escrow lifecycle.

import type {
  A2UBatchRequest,
  A2UBatchResponse,
  A2UCompletePaymentRequest,
  A2UCompletePaymentResponse,
  A2UCreatePaymentRequest,
  A2UCreatePaymentResponse,
  B2bPartnerCredentials,
  B2bPartnerEscrowCreateRequest,
  B2bPartnerEscrowCreateResponse,
  B2bPartnerEscrowStatusResponse,
  B2bPartnerEscrowTransitionRequest,
  B2bPartnerEscrowTransitionResponse,
  BazaarEscrowBridgeClientConfig,
  EscrowCreateRequest,
  EscrowCreateResponse,
  EscrowDisputeOpenRequest,
  EscrowDisputeOpenResponse,
  EscrowDisputeResolveRequest,
  EscrowDisputeResolveResponse,
  EscrowInspectionSnapshot,
  EscrowListItem,
  EscrowListResponse,
  EscrowLockRequest,
  EscrowLockResponse,
  EscrowRefundRequest,
  EscrowRefundResponse,
  EscrowReleaseRequest,
  EscrowReleaseResponse,
  PaymentEnvInfoResponse,
  PiIncompletePaymentRequest,
  PiIncompletePaymentResponse,
  PiPaymentApproveRequest,
  PiPaymentApproveResponse,
  PiPaymentCompleteRequest,
  PiPaymentCompleteResponse,
  QrChallengeCreateResponse,
  QrChallengePollResponse,
  QrEscrowChallengeRequest,
  QrPaymentChallengeRequest,
  VaultLookupResponse,
  VerifiedPaymentEscrowResult,
} from "@/types/escrow-bridge";

const SOROBAN_SYMBOL_RE = /^[a-zA-Z0-9_]{1,32}$/;
const STROOPS_PER_PI = 10_000_000;

export class EscrowBridgeError extends Error {
  readonly status: number;
  readonly endpoint: string;
  readonly code: string;
  readonly payload: unknown;

  constructor(params: {
    message: string;
    status: number;
    endpoint: string;
    code?: string;
    payload?: unknown;
  }) {
    super(params.message);
    this.name = "EscrowBridgeError";
    this.status = params.status;
    this.endpoint = params.endpoint;
    this.code = params.code || `HTTP_${params.status}`;
    this.payload = params.payload;
  }
}

/**
 * Normalizes (`-` -> `_`) and validates a Soroban Symbol identifier (1..32 chars, `[a-zA-Z0-9_]+`).
 * Mirrors `normalizeEscrowSymbol` in `lib/soroban-config.ts` without importing server/SDK packages.
 */
export function normalizeBridgeEscrowSymbol(
  rawId: string,
  label = "escrowId"
): string {
  const normalized = String(rawId ?? "")
    .trim()
    .replace(/-/g, "_");

  if (!normalized || !SOROBAN_SYMBOL_RE.test(normalized)) {
    throw new Error(
      `Invalid ${label} "${rawId}": must be 1..32 ASCII chars matching [a-zA-Z0-9_]+ after '-' -> '_' normalization.`
    );
  }
  return normalized;
}

export function isValidBridgeEscrowSymbol(rawId: unknown): boolean {
  if (typeof rawId !== "string") return false;
  const normalized = rawId.trim().replace(/-/g, "_");
  return SOROBAN_SYMBOL_RE.test(normalized);
}

/** Converts a decimal Pi amount to an integer stroop decimal string (1 Pi = 10^7 stroops). */
export function piToStroopsString(amountPi: number | string): string {
  const numeric = typeof amountPi === "number" ? amountPi : Number(amountPi);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    throw new Error(`Invalid Pi amount: ${String(amountPi)}`);
  }
  return BigInt(Math.round(numeric * STROOPS_PER_PI)).toString();
}

/** Converts a stroop bigint/string/number into a Pi number (7-decimal precision). */
export function stroopsToPi(stroops: bigint | string | number): number {
  const raw = typeof stroops === "bigint" ? stroops : BigInt(String(stroops).trim());
  return Number(raw) / STROOPS_PER_PI;
}

export interface BridgeRequestOptions {
  /** Overrides client-level Pi OAuth Bearer token for this call. */
  accessToken?: string;
  /** Overrides client-level `x-pioneer-uid` header for this call. */
  pioneerUid?: string;
  /** Overrides client-level `x-sync-worker-secret` header for this call. */
  syncWorkerSecret?: string;
  /** Overrides client-level `x-mesh-signature` HMAC header for this call. */
  meshSignature?: string;
  /** Overrides client-level `x-admin-secret` header for this call. */
  adminSecret?: string;
  /** Extra per-request headers. */
  headers?: Record<string, string>;
  /** Optional AbortSignal for timeout/cancellation. */
  signal?: AbortSignal;
}

export class BazaarEscrowBridgeClient {
  private readonly baseUrl: string;
  private readonly config: BazaarEscrowBridgeClientConfig;

  constructor(config: BazaarEscrowBridgeClientConfig = {}) {
    this.config = config;
    this.baseUrl = (config.baseUrl || "").trim().replace(/\/+$/, "");
  }

  private resolveUrl(path: string): string {
    const cleanPath = path.startsWith("/") ? path : `/${path}`;
    return `${this.baseUrl}${cleanPath}`;
  }

  private async request<T>(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
    opts?: BridgeRequestOptions
  ): Promise<T> {
    const fetchFn = this.config.fetchImpl ?? globalThis.fetch;
    if (typeof fetchFn !== "function") {
      throw new Error("No fetch implementation available in this runtime.");
    }

    const headers: Record<string, string> = {
      ...(this.config.defaultHeaders || {}),
      ...(opts?.headers || {}),
    };

    if (method === "POST") {
      headers["Content-Type"] = headers["Content-Type"] || "application/json";
    }

    const bearer = (opts?.accessToken ?? this.config.accessToken ?? "").trim();
    if (bearer && !headers.Authorization && !headers.authorization) {
      headers.Authorization = `Bearer ${bearer}`;
    }

    const uid = (opts?.pioneerUid ?? this.config.pioneerUid ?? "").trim();
    if (uid && !headers["x-pioneer-uid"]) {
      headers["x-pioneer-uid"] = uid;
    }

    const workerSecret = (
      opts?.syncWorkerSecret ??
      this.config.syncWorkerSecret ??
      ""
    ).trim();
    if (workerSecret && !headers["x-sync-worker-secret"]) {
      headers["x-sync-worker-secret"] = workerSecret;
    }

    const meshSig = (
      opts?.meshSignature ??
      this.config.meshSignature ??
      ""
    ).trim();
    if (meshSig && !headers["x-mesh-signature"]) {
      headers["x-mesh-signature"] = meshSig;
    }

    const adminSecret = (
      opts?.adminSecret ??
      this.config.adminSecret ??
      ""
    ).trim();
    if (adminSecret && !headers["x-admin-secret"]) {
      headers["x-admin-secret"] = adminSecret;
    }

    const init: RequestInit = {
      method,
      headers,
      signal: opts?.signal,
      ...(method === "POST" ? { body: JSON.stringify(body ?? {}) } : {}),
      ...(this.config.credentials
        ? { credentials: this.config.credentials }
        : typeof window !== "undefined"
        ? { credentials: "same-origin" }
        : {}),
    };

    const url = this.resolveUrl(path);
    const res = await fetchFn(url, init);
    const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;

    if (!res.ok || payload.success === false || payload.found === false) {
      const errorText =
        typeof payload.error === "string"
          ? payload.error
          : typeof payload.message === "string"
          ? payload.message
          : `Request to ${path} failed (HTTP ${res.status})`;

      const code =
        typeof payload.code === "string"
          ? payload.code
          : typeof payload.error === "string"
          ? payload.error
          : `HTTP_${res.status}`;

      throw new EscrowBridgeError({
        message: errorText,
        status: res.status,
        endpoint: path,
        code,
        payload,
      });
    }

    return payload as T;
  }

  // ==========================================================================
  // 1. Pi U2A Payment Bridge (/api/payments/*)
  // ==========================================================================

  async getPaymentEnvironment(
    opts?: BridgeRequestOptions
  ): Promise<PaymentEnvInfoResponse> {
    return this.request<PaymentEnvInfoResponse>("GET", "/api/payments", undefined, opts);
  }

  async approvePiPayment(
    input: PiPaymentApproveRequest,
    opts?: BridgeRequestOptions
  ): Promise<PiPaymentApproveResponse> {
    return this.request<PiPaymentApproveResponse>(
      "POST",
      "/api/payments/approve",
      {
        ...input,
        network: input.network ?? this.config.network,
      },
      opts
    );
  }

  async completePiPayment(
    input: PiPaymentCompleteRequest,
    opts?: BridgeRequestOptions
  ): Promise<PiPaymentCompleteResponse> {
    const normalizedEscrowId = input.escrowId
      ? normalizeBridgeEscrowSymbol(input.escrowId)
      : undefined;

    return this.request<PiPaymentCompleteResponse>(
      "POST",
      "/api/payments/complete",
      {
        ...input,
        ...(normalizedEscrowId ? { escrowId: normalizedEscrowId } : {}),
        network: input.network ?? this.config.network,
      },
      opts
    );
  }

  async recoverIncompletePiPayment(
    input: PiIncompletePaymentRequest,
    opts?: BridgeRequestOptions
  ): Promise<PiIncompletePaymentResponse> {
    return this.request<PiIncompletePaymentResponse>(
      "POST",
      "/api/payments/incomplete",
      {
        ...input,
        network: input.network ?? this.config.network,
      },
      opts
    );
  }

  // ==========================================================================
  // 2. Escrow Creation, Locking & Composite U2A -> Escrow Bridge
  // ==========================================================================

  /**
   * Creates a `PENDING_ONCHAIN` `EscrowLock` draft with RBAC & Open-Standard KYC rail guard.
   * Useful when creating an escrow record prior to Pi payment completion or deferred sweep.
   */
  async createEscrowDraft(
    input: EscrowCreateRequest,
    opts?: BridgeRequestOptions
  ): Promise<EscrowCreateResponse> {
    return this.request<EscrowCreateResponse>(
      "POST",
      "/api/escrow/create",
      input,
      opts
    );
  }

  /**
   * Locks buyer collateral on-chain in Soroban Protocol 30 `BazaarVault` and upserts `EscrowLock` (`LOCKED`).
   * Uses explicit `amountStroops` (or Pi `amount`/`amountPi` with no magnitude heuristic) and optionally
   * links a verified `Payment.paymentId` record.
   */
  async lockEscrowOnChain(
    input: EscrowLockRequest,
    opts?: BridgeRequestOptions
  ): Promise<EscrowLockResponse> {
    const escrowId = input.escrowId
      ? normalizeBridgeEscrowSymbol(input.escrowId)
      : undefined;

    return this.request<EscrowLockResponse>(
      "POST",
      "/api/escrow/lock",
      {
        ...input,
        ...(escrowId ? { escrowId } : {}),
      },
      opts
    );
  }

  /**
   * Composite Flow 1 for external Pi utilities:
   * 1. Optionally creates a `PENDING_ONCHAIN` `EscrowLock` draft (`/api/escrow/create`) when no `escrowId` is provided.
   * 2. Completes & verifies the Pi U2A payment (`/api/payments/complete`) and links `paymentId`/`txid` to `escrowId`.
   * 3. Optionally submits the live Soroban Protocol 30 lock (`/api/escrow/lock`) with explicit `amountStroops`
   *    and verified `paymentId` linkage when `lockOnChain` is true.
   */
  async verifyPaymentAndLockEscrow(
    params: {
      paymentId: string;
      txid: string;
      consumerUid: string;
      amountPi: number;
      escrowId?: string;
      consumerAddress?: string;
      providerAddress?: string;
      providerId?: string;
      merchantUid?: string;
      serviceDescription?: string;
      timelockHours?: number;
      lockOnChain?: boolean;
      createDraftIfMissing?: boolean;
    },
    opts?: BridgeRequestOptions
  ): Promise<VerifiedPaymentEscrowResult> {
    let escrowDraft: EscrowCreateResponse | null = null;
    let resolvedEscrowId = params.escrowId
      ? normalizeBridgeEscrowSymbol(params.escrowId)
      : "";

    if (!resolvedEscrowId && params.createDraftIfMissing !== false) {
      escrowDraft = await this.createEscrowDraft(
        {
          consumerUid: params.consumerUid,
          providerId: params.providerId,
          amount: params.amountPi,
          paymentId: params.paymentId,
          txid: params.txid,
          serviceDescription: params.serviceDescription,
          timelockHours: params.timelockHours ?? 48,
        },
        opts
      );
      resolvedEscrowId = escrowDraft.escrowId;
    }

    const payment = await this.completePiPayment(
      {
        paymentId: params.paymentId,
        txid: params.txid,
        escrowId: resolvedEscrowId || undefined,
        pioneerUid: params.consumerUid,
        merchantUid: params.merchantUid,
        amount: params.amountPi,
      },
      opts
    );

    let escrowLock: EscrowLockResponse | null = null;
    if (params.lockOnChain) {
      escrowLock = await this.lockEscrowOnChain(
        {
          escrowId: resolvedEscrowId || undefined,
          consumerUid: params.consumerUid,
          consumerAddress: params.consumerAddress,
          providerAddress: params.providerAddress,
          providerId: params.providerId,
          amountStroops: piToStroopsString(params.amountPi),
          amountPi: params.amountPi,
          paymentId: payment.settlement.persistence.paymentRecorded
            ? params.paymentId
            : undefined,
          timelockHours: params.timelockHours ?? 48,
          description: params.serviceDescription,
        },
        {
          ...opts,
          pioneerUid: opts?.pioneerUid ?? params.consumerUid,
        }
      );
      resolvedEscrowId = escrowLock.escrowId;
    }

    return {
      payment,
      escrowDraft,
      escrowLock,
      escrowId: resolvedEscrowId,
    };
  }

  // ==========================================================================
  // 3. Release & Timeout Refund (/api/escrow/release, /api/escrow/refund)
  // ==========================================================================

  /**
   * Releases a `LOCKED` escrow to the merchant/provider.
   * Requires a live Pi OAuth Bearer token (`Authorization: Bearer <accessToken>` or `accessToken` field)
   * belonging to the buyer or a Tier 5 Founding Elder / Steward.
   */
  async releaseEscrow(
    input: EscrowReleaseRequest,
    opts?: BridgeRequestOptions
  ): Promise<EscrowReleaseResponse> {
    const escrowId = normalizeBridgeEscrowSymbol(input.escrowId);
    return this.request<EscrowReleaseResponse>(
      "POST",
      "/api/escrow/release",
      { ...input, escrowId },
      opts
    );
  }

  /**
   * Claims a timelock timeout refund back to the buyer once `timelockExpiresAt` / `expires_at` has elapsed.
   * Requires a live Pi OAuth Bearer token belonging to the buyer or a Tier 5 Founding Elder / Steward.
   */
  async refundEscrow(
    input: EscrowRefundRequest,
    opts?: BridgeRequestOptions
  ): Promise<EscrowRefundResponse> {
    const escrowId = normalizeBridgeEscrowSymbol(input.escrowId);
    return this.request<EscrowRefundResponse>(
      "POST",
      "/api/escrow/refund",
      { ...input, escrowId },
      opts
    );
  }

  // ==========================================================================
  // 4. Dispute Initiation, Resolution & Inspection
  // ==========================================================================

  /**
   * Opens a 5-Elder VRF dispute on a `LOCKED` escrow (flips Soroban `dispute_escrow` fail-closed
   * and upserts `DisputeRecord` with `status: "VOTING"`).
   * Requires a live Pi OAuth Bearer token belonging to the buyer, provider, or Steward.
   */
  async openDispute(
    input: EscrowDisputeOpenRequest,
    opts?: BridgeRequestOptions
  ): Promise<EscrowDisputeOpenResponse> {
    const escrowId = input.escrowId
      ? normalizeBridgeEscrowSymbol(input.escrowId)
      : undefined;

    return this.request<EscrowDisputeOpenResponse>(
      "POST",
      "/api/escrow/dispute",
      {
        ...input,
        ...(escrowId ? { escrowId } : {}),
      },
      opts
    );
  }

  /**
   * Submits a seated Elder's vote (HTTP 202 while < 3 majority votes) or finalizes 3-of-5
   * Schelling resolution + ML-DSA-65 post-quantum Soroban settlement (HTTP 200).
   */
  async voteOrResolveDispute(
    input: EscrowDisputeResolveRequest,
    opts?: BridgeRequestOptions
  ): Promise<EscrowDisputeResolveResponse> {
    const escrowId = input.escrowId
      ? normalizeBridgeEscrowSymbol(input.escrowId)
      : undefined;

    return this.request<EscrowDisputeResolveResponse>(
      "POST",
      "/api/escrow/dispute/resolve",
      {
        ...input,
        ...(escrowId ? { escrowId } : {}),
      },
      opts
    );
  }

  /**
   * Public lookup of live Soroban vault state (falls back to `EscrowLock` DB record if pending).
   */
  async getVaultState(
    escrowId: string,
    opts?: BridgeRequestOptions
  ): Promise<VaultLookupResponse> {
    const normalized = normalizeBridgeEscrowSymbol(escrowId);
    return this.request<VaultLookupResponse>(
      "GET",
      `/api/vault?escrowId=${encodeURIComponent(normalized)}`,
      undefined,
      opts
    );
  }

  /**
   * Lists latest 50 escrows joined with `dispute_records`.
   * Requires `mesh_session` cookie, `pos_staff_session` (OWNER/MANAGER), or `SYNC_WORKER_SECRET`.
   */
  async listEscrows(opts?: BridgeRequestOptions): Promise<EscrowListResponse> {
    return this.request<EscrowListResponse>("GET", "/api/escrow/list", undefined, opts);
  }

  /**
   * Cleanly inspects both on-chain vault state (`/api/vault`) and, when caller credentials allow,
   * off-chain dispute voting metadata (`/api/escrow/list`).
   */
  async inspectEscrowState(
    escrowId: string,
    options?: {
      includeDisputeList?: boolean;
      requestOptions?: BridgeRequestOptions;
    }
  ): Promise<EscrowInspectionSnapshot> {
    const normalized = normalizeBridgeEscrowSymbol(escrowId);
    const reqOpts = options?.requestOptions;

    let vaultLookup: VaultLookupResponse | null = null;
    try {
      vaultLookup = await this.getVaultState(normalized, reqOpts);
    } catch (err: unknown) {
      if (!(err instanceof EscrowBridgeError) || err.status !== 404) {
        throw err;
      }
    }

    let listRecord: EscrowListItem | null = null;
    if (options?.includeDisputeList !== false) {
      try {
        const listRes = await this.listEscrows(reqOpts);
        listRecord =
          listRes.escrows.find(
            (item) =>
              item.escrowId === normalized ||
              item.escrowId.replace(/-/g, "_") === normalized
          ) ?? null;
      } catch (err: unknown) {
        // Unauthenticated or non-cookie callers can still inspect on-chain vault state
        if (
          !(err instanceof EscrowBridgeError) ||
          (err.status !== 401 && err.status !== 403)
        ) {
          throw err;
        }
      }
    }

    const effectiveStatus = String(
      vaultLookup?.vault?.status || listRecord?.status || "NOT_FOUND"
    );
    const isDisputed =
      effectiveStatus.toUpperCase() === "DISPUTED" ||
      Boolean(listRecord?.disputeId || listRecord?.disputeStatus);

    return {
      escrowId: normalized,
      foundOnVault: Boolean(vaultLookup?.found),
      vaultSource: vaultLookup?.source ?? "NOT_FOUND",
      contractId: vaultLookup?.contractId ?? null,
      vault: vaultLookup?.vault ?? null,
      listRecord,
      effectiveStatus,
      isDisputed,
      dispute:
        listRecord &&
        (listRecord.disputeId ||
          listRecord.disputeStatus ||
          isDisputed)
          ? {
              disputeId: listRecord.disputeId ?? null,
              disputeStatus: listRecord.disputeStatus ?? null,
              selectedElders: listRecord.selectedElders ?? [],
              votesForConsumer: listRecord.votesForConsumer ?? 0,
              votesForMerchant: listRecord.votesForMerchant ?? 0,
              bondAmount: listRecord.bondAmount ?? null,
              consumerClaim: listRecord.consumerClaim ?? null,
            }
          : null,
    };
  }

  // ==========================================================================
  // 5. QR Handoff Bridge (/api/auth/challenge)
  // ==========================================================================

  async createQrPaymentChallenge(
    input: Omit<QrPaymentChallengeRequest, "purpose">,
    opts?: BridgeRequestOptions
  ): Promise<QrChallengeCreateResponse> {
    return this.request<QrChallengeCreateResponse>(
      "POST",
      "/api/auth/challenge",
      { ...input, purpose: "PAYMENT" },
      opts
    );
  }

  async createQrEscrowChallenge(
    input: Omit<QrEscrowChallengeRequest, "purpose">,
    opts?: BridgeRequestOptions
  ): Promise<QrChallengeCreateResponse> {
    const escrowId = normalizeBridgeEscrowSymbol(input.escrowId);
    return this.request<QrChallengeCreateResponse>(
      "POST",
      "/api/auth/challenge",
      { ...input, escrowId, purpose: "ESCROW_ACTION" },
      opts
    );
  }

  async pollQrChallenge(
    identifier: { challengeId?: string; shortCode?: string; preview?: boolean },
    opts?: BridgeRequestOptions
  ): Promise<QrChallengePollResponse> {
    const qs = new URLSearchParams();
    if (identifier.challengeId) qs.set("id", identifier.challengeId);
    if (identifier.shortCode) qs.set("code", identifier.shortCode);
    if (identifier.preview) qs.set("preview", "1");
    return this.request<QrChallengePollResponse>(
      "GET",
      `/api/auth/challenge?${qs.toString()}`,
      undefined,
      opts
    );
  }

  // ==========================================================================
  // 6. Server-to-Server Pi A2U Payout Helpers (/api/payments/a2u*)
  // ==========================================================================

  async createA2UPayout(
    input: A2UCreatePaymentRequest,
    opts?: BridgeRequestOptions
  ): Promise<A2UCreatePaymentResponse> {
    return this.request<A2UCreatePaymentResponse>(
      "POST",
      "/api/payments/a2u",
      {
        ...input,
        network: input.network ?? this.config.network,
        step: "create",
      },
      opts
    );
  }

  async completeA2UPayout(
    input: A2UCompletePaymentRequest,
    opts?: BridgeRequestOptions
  ): Promise<A2UCompletePaymentResponse> {
    return this.request<A2UCompletePaymentResponse>(
      "POST",
      "/api/payments/a2u",
      {
        ...input,
        network: input.network ?? this.config.network,
        step: "complete",
      },
      opts
    );
  }

  async dispatchA2UBatch(
    input: A2UBatchRequest,
    opts?: BridgeRequestOptions
  ): Promise<A2UBatchResponse> {
    return this.request<A2UBatchResponse>(
      "POST",
      "/api/payments/a2u/batch",
      input,
      opts
    );
  }

  // ==========================================================================
  // 7. Multi-Tenant B2B Partner Escrow-as-a-Service (/api/b2b/v1/escrow*)
  // ==========================================================================

  private resolveB2bPartner(override?: B2bPartnerCredentials): B2bPartnerCredentials {
    const creds = override ?? this.config.b2bPartner;
    if (!creds?.partnerId || !creds?.hmacSecret) {
      throw new Error(
        "Missing B2B Partner credentials (partnerId + hmacSecret) on BazaarEscrowBridgeClient."
      );
    }
    return creds;
  }

  async createB2bPartnerEscrow(
    input: B2bPartnerEscrowCreateRequest,
    opts?: BridgeRequestOptions & { b2bPartner?: B2bPartnerCredentials }
  ): Promise<B2bPartnerEscrowCreateResponse> {
    const creds = this.resolveB2bPartner(opts?.b2bPartner);
    const path = "/api/b2b/v1/escrow";
    const rawBody = JSON.stringify(input);
    const signedHeaders = await buildB2bPartnerSignedHeaders({
      partnerId: creds.partnerId,
      hmacSecret: creds.hmacSecret,
      method: "POST",
      pathname: path,
      rawBody,
    });
    return this.request<B2bPartnerEscrowCreateResponse>("POST", path, input, {
      ...opts,
      headers: { ...(opts?.headers || {}), ...signedHeaders },
    });
  }

  async getB2bPartnerEscrow(
    query: { escrowId?: string; partnerOrderId?: string },
    opts?: BridgeRequestOptions & { b2bPartner?: B2bPartnerCredentials }
  ): Promise<B2bPartnerEscrowStatusResponse> {
    const creds = this.resolveB2bPartner(opts?.b2bPartner);
    const pathname = "/api/b2b/v1/escrow";
    const qs = new URLSearchParams();
    if (query.escrowId) qs.set("escrowId", query.escrowId);
    if (query.partnerOrderId) qs.set("partnerOrderId", query.partnerOrderId);
    const signedHeaders = await buildB2bPartnerSignedHeaders({
      partnerId: creds.partnerId,
      hmacSecret: creds.hmacSecret,
      method: "GET",
      pathname,
      rawBody: "",
    });
    return this.request<B2bPartnerEscrowStatusResponse>(
      "GET",
      `${pathname}?${qs.toString()}`,
      undefined,
      {
        ...opts,
        headers: { ...(opts?.headers || {}), ...signedHeaders },
      }
    );
  }

  async transitionB2bPartnerEscrow(
    input: B2bPartnerEscrowTransitionRequest,
    opts?: BridgeRequestOptions & { b2bPartner?: B2bPartnerCredentials }
  ): Promise<B2bPartnerEscrowTransitionResponse> {
    const creds = this.resolveB2bPartner(opts?.b2bPartner);
    const path = "/api/b2b/v1/escrow/transition";
    const rawBody = JSON.stringify(input);
    const signedHeaders = await buildB2bPartnerSignedHeaders({
      partnerId: creds.partnerId,
      hmacSecret: creds.hmacSecret,
      method: "POST",
      pathname: path,
      rawBody,
    });
    return this.request<B2bPartnerEscrowTransitionResponse>("POST", path, input, {
      ...opts,
      headers: { ...(opts?.headers || {}), ...signedHeaders },
    });
  }
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

/**
 * Isomorphic WebCrypto helper (Node 20+ & Edge/Browser) that generates the 4 cryptographic
 * B2B Partner request headers (`x-bazaar-partner-id`, `x-bazaar-timestamp`, `x-bazaar-nonce`, `x-bazaar-signature`)
 * matching `verifyB2bPartnerRequest` in `lib/b2b/partnerEscrowGateway.ts`.
 */
export async function buildB2bPartnerSignedHeaders(params: {
  partnerId: string;
  hmacSecret: string;
  method: "GET" | "POST";
  pathname: string;
  rawBody: string;
  timestampMs?: number;
  nonce?: string;
}): Promise<Record<string, string>> {
  const enc = new TextEncoder();
  const partnerId = params.partnerId.trim().toLowerCase();
  const timestampMs = params.timestampMs ?? Date.now();
  const nonce =
    params.nonce ??
    `n_${timestampMs}_${bytesToHex(globalThis.crypto.getRandomValues(new Uint8Array(8)))}`;

  const bodyHashBuf = await globalThis.crypto.subtle.digest(
    "SHA-256",
    enc.encode(params.rawBody || "")
  );
  const bodyHashHex = bytesToHex(new Uint8Array(bodyHashBuf));

  const canonical = [
    "BZR_B2B_V1",
    partnerId,
    String(timestampMs),
    nonce,
    params.method.toUpperCase(),
    params.pathname.trim(),
    bodyHashHex,
  ].join("\n");

  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    enc.encode(params.hmacSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    enc.encode(canonical)
  );

  return {
    "x-bazaar-partner-id": partnerId,
    "x-bazaar-timestamp": String(timestampMs),
    "x-bazaar-nonce": nonce,
    "x-bazaar-signature": bytesToHex(new Uint8Array(sigBuf)),
  };
}

export function createEscrowBridgeClient(
  config?: BazaarEscrowBridgeClientConfig
): BazaarEscrowBridgeClient {
  return new BazaarEscrowBridgeClient(config);
}
