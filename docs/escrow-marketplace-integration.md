# Bazaar Republic — Escrow & Marketplace Payment Bridge Integration Spec

- **Repository:** `bazaar-republic-alpha`
- **Protocol Target:** Pi Network Platform API v2 + Soroban Protocol 30 ("Bell") `BazaarVault`
- **Canonical Vault Contract (Pi Testnet):** `CAQMHSA6M2LSDJIHDLPCFJMXC2DQNTNZHV6QMWD3IR6FW3FLR4J7EGEV`
- **Canonical Pi SAC Token Contract (Pi Testnet):** `CDG6ZM2SHXIHD5HZ2E62B7D76RY5DUHDNQVPSHRVDNN7W4EW47FXLEXQ`
- **Companion TypeScript Helpers:** [`types/escrow-bridge.ts`](../types/escrow-bridge.ts) and [`lib/escrow/bridgeClient.ts`](../lib/escrow/bridgeClient.ts)

> **Scope & Safety:** This document maps the current audited behavior of `bazaar-republic-alpha` without modifying production secrets or breaking existing routes. External Pi utilities should integrate strictly against the **Canonical** routes listed below and avoid the legacy/parallel endpoints noted in Section 2.5.

---

## 1. Architecture Overview

Bazaar Republic coordinates three settlement layers across two realms (**ACADEMY / Testnet** and **REPUBLIC / Mainnet**):

1. **Pi Platform API v2 (U2A & A2U):**
   - **U2A (User-to-App):** Pi Browser SDK (`window.Pi.createPayment`) produces a `paymentId` -> server approves (`POST /api/payments/approve`) -> Pioneer signs in Pi Wallet producing `txid` -> server completes (`POST /api/payments/complete`) and invokes `settleConfirmedPiPayment()` in `lib/pi/settlementHook.ts`.
   - **A2U (App-to-User):** Server creates and completes Pi payouts via `/api/payments/a2u` or `/api/payments/a2u/batch` (and internal accounting batches via `/api/payments/a2u/epoch`).
2. **Soroban Protocol 30 ("Bell") Escrow Vault (`services/bazaarVaultService.ts`):**
   - Server-relayed Ed25519 signing (`resolveServerSignerSecret()`) submits `lock_funds`, `release_funds`, `refund_funds`, `dispute_escrow`, and post-quantum **ML-DSA-65 (FIPS 204)** `resolve_dispute_with_pq` (`lib/pqEscrowAuth.ts`) to `BazaarVault`.
   - Supports Protocol 30 **CAP-84** addresses (`G...`, `M...`, `C...`, `W...`) and **CAP-88** millisecond/second timelock normalization (`lib/protocol30.ts`).
   - All `escrowId` values on Soroban **must** be valid Soroban Symbols (`1..32` chars, `[a-zA-Z0-9_]+`; hyphens `-` are normalized to `_` via `normalizeEscrowSymbol`).
3. **MongoDB Ledger & State Store (`prisma/schema.prisma` + legacy `models/*.ts`):**
   - Primary Prisma models: `EscrowLock`, `DisputeRecord` (`dispute_records`), `VoteRecord` (`dispute_vote_records`), `Payment`, `MeshLedger`, `AuditLog`, `PioneerNode`, `ServiceProvider`, `QrAuthChallenge`, `PosOrder`, `PosSettlementBatch`.
   - Mainnet edge gate (`middleware.ts`): on Mainnet hosts (`bazaardao6650.pinet.com`, `project-bazaar-mainnet.vercel.app`, and subdomains), all `/api/*` routes **except** `/api/health`, `/api/runtime-config`, `/api/pi-auth*`, `/api/auth*`, and `/api/passport*` require a valid active HMAC-SHA256 `bzr_passport` cookie (`403 MAINNET_PASSPORT_REQUIRED`).

---

## 2. Endpoint Map & Request/Response Contracts

### 2.1 Canonical Pi U2A Payment Routes

| Method & Path | Source File | Auth / Guard | Request Body | Success Response | Key Error Codes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET /api/payments` | `app/api/payments/route.ts` | Mainnet passport cookie only | — | `200 { ok, network, realm, networkLabel, sandbox, endpoints }` | — |
| `POST /api/payments/approve` | `app/api/payments/approve/route.ts` | Server `getMeshServerEnv` + Pi network assertion (`fetchAndAssertPiPaymentNetwork`) + pre-approval `checkPioneerPaymentStanding` | `{ paymentId, network? }` | `200 { success: true, network, realm, networkLabel, payment }` | `400` missing `paymentId`; `403` frozen/sanctioned node; `409` network mismatch; `502` Pi API error |
| `POST /api/payments/complete` | `app/api/payments/complete/route.ts` | Server `getMeshServerEnv` + Pi network assertion + **pre-completion** `checkPioneerPaymentStanding` (blocks frozen nodes *before* calling Pi `/complete`) + `settleConfirmedPiPayment` | `{ paymentId, txid, escrowId?, pioneerUid?, uid?, merchantUid?, amount?, network? }` | `200 { success: true, network, realm, networkLabel, txid, settlement, payment }` | `400` missing fields; `403` frozen/sanctioned node (pre-capture); `409` network mismatch; `502` Pi failure or hard DB persistence warning |
| `POST /api/payments/incomplete` | `app/api/payments/incomplete/route.ts` | Server `getMeshServerEnv` + Pi network assertion + pre-completion `checkPioneerPaymentStanding` (forwards `payment.user_uid` & `metadata.escrowId`) | `{ paymentId, uid?, pioneerUid?, escrowId?, merchantUid?, network? }` | `200 { success: true, action: "NO_TXID_YET" \| "ALREADY_COMPLETED_SYNCED" \| "COMPLETED_AND_SETTLED", network, realm, txid?, settlement?, payment? }` | `400` missing `paymentId`; `403` frozen/sanctioned node; `409` network mismatch; `502` Pi error |
| `POST /api/payments` | `app/api/payments/route.ts` | Legacy action router delegating to same U2A helpers | `{ action: "approve" \| "complete" \| "incomplete", paymentId, txid?, escrowId?, pioneerUid?, network? }` | Same shapes as above (plus `action` field) | `400`, `409`, `502`, `500` |

### 2.2 Canonical Escrow Lifecycle Routes

| Method & Path | Source File | Auth / Guard | Request Body / Query | Success Response | Key Error Codes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST /api/escrow/create` | `app/api/escrow/create/route.ts` | Rejects `secretKey`; **`verifyEscrowCallerOrWorker`** (live Pi Bearer/session or `SYNC_WORKER_SECRET` / HMAC; derives `consumerUid` from verified caller unless Steward/Worker) + `verifyNodeExecution(EXECUTE_ESCROW_LOCK)` (Tier >= `NOVICE`, `uptimeShield >= 85`) | `{ consumerUid?, amount, providerId?, paymentId?, txid?, itemCategory?, merchantCountry?, settlementRail?, kycAnchored?, kycCountryCode?, serviceDescription?, timelockHours=48 }` | `200 { success: true, escrowId, paymentId, txid, status: "PENDING_ONCHAIN", timelockExpiresAt, amount, token: "PI", settlementRail, railGuard }` | `400` invalid fields/`secretKey`; `401` unauthenticated; `403` impersonation or insufficient tier; `404` no active provider; `423` quarantined |
| `POST /api/escrow/lock` | `app/api/escrow/lock/route.ts` | Rejects `secretKey`; **`verifyEscrowCallerOrWorker`** + `ESCROW_EXECUTE` Tier 2+ check on verified caller UID (blocks consumer impersonation); explicit `amountStroops` / Pi unit parsing; optional verified `Payment.paymentId` linkage (no synthetic `paymentId`) | `{ escrowId?, consumerAddress\|consumerUid?, providerAddress\|providerId\|providerUid, amountStroops?, amount?, amountPi?, amountUnit?: "PI"\|"STROOPS", paymentId?, timelockHours=48, testDurationSecs?, isTest?, tokenContract?, description? }` | `201 { success: true, message, escrowId, txHash, consumerAddress, providerAddress, amountStroops, amountPi, paymentId, paymentVerified, expiresAt, durationSecs, dbSynced }` | `400` invalid symbol/amount/G-address/`secretKey`; `401`/`403` auth/RBAC/payer mismatch; `404` payment not found; `409` payment not completed/amount mismatch; `500` Soroban/config error |
| `GET /api/escrow/list` | `app/api/escrow/list/route.ts` | `SYNC_WORKER_SECRET` (all) OR `authorizePosAdmin` (all) OR `mesh_session` cookie (Founder = all; Pioneer = own consumer/provider locks) | — (returns latest 50 joined with `dispute_records`) | `200 { success: true, count, escrows: EscrowListItem[] }` | `401` unauthenticated; `403` sanctioned node |
| `POST /api/escrow/release` | `app/api/escrow/release/route.ts` | Rejects `secretKey`; **`verifyEscrowCaller`** (Pi OAuth `Bearer` token via `https://api.minepi.com/v2/me`; non-prod cookie/dev override) + **`isBuyerOrSteward`** | `{ escrowId, callerAddress?, consumerAddress?, reason?, accessToken? }` | `200 { success: true, escrowId, asset: "PI", txHash, status: "RELEASED", alreadyReleased?, settlementMode, dbSynced, wholesaleRestock? }` | `400` invalid symbol; `401` invalid Bearer; `403` frozen/not buyer; `404` not found; `409` `DISPUTED`/`REFUNDED` |
| `POST /api/escrow/refund` | `app/api/escrow/refund/route.ts` | Rejects `secretKey`; **`verifyEscrowCaller`** + **`isBuyerOrSteward`** + DB & on-chain timelock check | `{ escrowId, initiatorAddress?, consumerAddress?, reason?, accessToken? }` | `200 { success: true, escrowId, asset: "PI", txHash, status: "REFUNDED", alreadyRefunded?, settlementMode, dbSynced }` | `400`, `401`, `403`, `404`; `409 TIMELOCK_ACTIVE` or blocked status |
| `POST /api/escrow/dispute` | `app/api/escrow/dispute/route.ts` | Rejects `secretKey`; **`verifyEscrowCaller`** + **`isPartyOrSteward`** (buyer, merchant/provider, or Steward) | `{ escrowId?, disputeId?, reason?, evidenceHash?, bondAmount?, accessToken? }` | `200 { success: true, escrowId, disputeId, txHash, status: "DISPUTED", disputeStatus: "VOTING", initiatorUid, selectedElders, bondAmount, reason }` | `400`, `401`, `403`, `404`, `409` finalized; `502`/`503` on-chain fail-closed |
| `POST /api/escrow/dispute/resolve` | `app/api/escrow/dispute/resolve/route.ts` | Rejects `secretKey`; **`verifyEscrowCallerOrWorker`** (binds caller vote identity strictly to verified `caller.uid`; blocks `elderUid` impersonation & Chamber 1 Founder voting) + active seated 5-Elder standing & double-vote checks | `{ disputeId?, escrowId?, ruling?, elderUid?, adminAddress?, payoutToAddress?, nonce?, contractId?, amountStroops? }` | **`202`** (`pendingQuorum: true`, `< 3` votes) OR **`200`** (`txHash`, `settlementMode: "ON_CHAIN_VERIFIED" \| "LEDGER_ONLY"`, `ruling`, `winningOutcome`, `escrowStatus`, `settlementLedger`) | `400` invalid ruling/wallet; `401` unauthenticated; `403` impersonation/ineligible elder; `404` not found; `409` already voted/finalized; `502`/`503` Soroban error |

### 2.3 Vault Gateway, Sweeper & QR Handoff Routes

| Method & Path | Source File | Auth / Guard | Purpose & Contract |
| :--- | :--- | :--- | :--- |
| `GET /api/vault?escrowId=...` | `app/api/vault/route.ts` | Public (Mainnet passport cookie on Mainnet host) | Queries Soroban `get_vault` first (`source: "ON_CHAIN"`), falls back to `EscrowLock` DB (`source: "DATABASE_PENDING"`), else `404`. |
| `POST /api/vault` | `app/api/vault/route.ts` | Rejects `secretKey`; strict Origin allowlist (no wildcard `*`); **`verifyEscrowCallerOrWorker`** + per-action authorization (`LOCK`: consumer wallet/Steward; `RELEASE`/`REFUND`: `isBuyerOrSteward`; `DISPUTE`: `isPartyOrSteward`; `RESOLVE`: Steward/Worker only) | Direct Soroban gateway for `action: "LOCK" \| "RELEASE" \| "DISPUTE" \| "REFUND" \| "RESOLVE"` + `EscrowLock` / `DisputeRecord` DB sync. |
| `POST /api/vault/sweep-pending` | `app/api/vault/sweep-pending/route.ts` | `SYNC_WORKER_SECRET` OR `authorizePosAdmin` (OWNER/MANAGER) | Atomically leases `PENDING_ONCHAIN` `EscrowLock` records (`SWEEPING`) to submit `lockFunds` on Soroban, and anchors `PosSettlementBatch` Merkle roots on Horizon. Body: `{ scope?: "all" \| "escrows" \| "pos_batches", escrowId?, limit? }`. |
| `POST /api/auth/challenge` & `GET /api/auth/challenge?id=...` | `app/api/auth/challenge/route.ts` | Public (bypassed by Mainnet passport middleware) | Creates/polls 3-minute `QrAuthChallenge` (`purpose: "LOGIN" \| "ESCROW_ACTION" \| "PAYMENT"`). Non-preview `GET` atomically transitions `APPROVED -> CONSUMED`. |
| `POST /api/auth/challenge/confirm` | `app/api/auth/challenge/confirm/route.ts` | `PAYMENT`: verifies Pi `/v2/payments/:id` (`developer_completed`); `ESCROW_ACTION`/`LOGIN`: validates Pi OAuth Bearer via `validateToken` + `syncAndEnforcePioneerStanding` | For `ESCROW_ACTION` (`RELEASE \| REFUND \| DISPUTE`), forwards verified Bearer request to canonical `/api/escrow/{release,refund,dispute}` before marking challenge `APPROVED`. |

### 2.4 Pi A2U Payout Routes

| Method & Path | Source File | Auth / Guard | Request Body | Success Response |
| :--- | :--- | :--- | :--- | :--- |
| `POST /api/payments/a2u` | `app/api/payments/a2u/route.ts` | **`verifyEscrowCallerOrWorker`** (requires `SYNC_WORKER_SECRET` / `ADMIN_SECRET` / explicit `x-mesh-signature` HMAC, or Tier 5 Steward/Founder Pi Bearer) + `getMeshServerEnv` + recipient freeze check + on-chain `Released` guard for `EscrowLock` updates | `step: "create"` -> `{ targetUid, amount, memo?, vaultId?, escrowId?, network? }`; `step: "complete"` -> `{ step: "complete", paymentId, txid (64-hex), targetUid, amount, vaultId?, escrowId?, network? }` (no fallback UID/amount) | `200 { success: true, status: "CREATED" \| "COMPLETED", network, realm, paymentId, txid?, escrowUpdated?, warnings?, payment }` |
| `POST /api/payments/a2u/batch` | `app/api/payments/a2u/batch/route.ts` | `adminSecret` (`ADMIN_SECRET \|\| PI_API_KEY`) OR `signature` (`verifyMeshHmac(recipients, sig)`) | `{ step?: "create" \| "complete", batchId?, recipients: [{ uid, walletAddress?, amount, memo?, paymentId?, txid?, escrowId? }], adminSecret?, signature? }` | `200`/`422 { success, batchId, mode, totalRequested, totalProcessed, totalAmount, results }` |
| `GET` / `POST /api/payments/a2u/epoch` | `app/api/payments/a2u/epoch/route.ts` (re-exports `app/api/node/epoch-payouts/route.ts`) | `ADMIN_SECRET` enforced only if `REQUIRE_EPOCH_ADMIN_SECRET=true` or mismatched secret supplied | `POST { epochId, batchId?, dryRun?, isSandbox?, poolPiStroops\|poolPi\|poolMbzr, recipientUserIds?, notes? }` | `200 { success: true, ... }` (accounting ledger in `SoloHostEpochPayoutBatch`/`Ledger`) |

### 2.5 Legacy / Parallel Routes (Do Not Use for New Integrations)

- `POST /api/pi/approve` & `POST /api/pi/complete` — Bypass `getMeshServerEnv()` realm isolation; `/api/pi/complete` writes to non-schema `db.ledgerLog` and increments `PioneerNode.stakedPi`.
- `POST /api/pi/a2u` — Creation-only legacy A2U route; writes non-schema fields (`entityId`, `metadata`) to `AuditLog`.
- `POST /api/pi-payment` — Legacy Mongoose `PioneerNode` route (`activeFuel += amount * 10`), lacks idempotency.
- `POST /api/mesh-transactions/resolve` — Unauthenticated proxy to Pi `/complete` with no DB persistence.
- `POST /api/mesh/escrow/refund` — Stricter duplicate of `/api/escrow/refund` (requires DB `status === "LOCKED"`, no idempotent `alreadyRefunded` branch).
- `POST /api/mesh/verify-settle` — Unauthenticated release gateway with optional dev mock mode (`ALLOW_MOCK_SETTLEMENT`).
- `POST /api/vault/log` — Unauthenticated Mongoose `EscrowVault` upsert (`escrowvaults` collection, separate from Prisma `EscrowLock`).
- `GET /api/cron/process-payouts` — Unauthenticated GET with hardcoded demo `pendingDistributions` submitting `TEST_mBZR` on Stellar Horizon.

---

## 3. State Machines & Status Transitions

### 3.1 EscrowLock & Soroban BazaarVault Lifecycle

```mermaid
stateDiagram-v2
    [*] --> PENDING_ONCHAIN: POST /api/escrow/create
    [*] --> LOCKED: POST /api/escrow/lock or POST /api/vault (LOCK)

    PENDING_ONCHAIN --> SWEEPING: POST /api/vault/sweep-pending (90s lease)
    SWEEPING --> LOCKED: Soroban lock_funds confirmed
    SWEEPING --> PENDING_ONCHAIN: Transient RPC failure (< 5 attempts, backoff)
    SWEEPING --> EXPIRED: Timelock <= 60s remaining offline
    SWEEPING --> NEEDS_REVIEW: >= 5 failures or unresolved distinct G-addresses
    PENDING_ONCHAIN --> LOCKED: POST /api/escrow/lock (same escrowId upsert)

    LOCKED --> RELEASED: POST /api/escrow/release (Buyer/Steward)
    LOCKED --> REFUNDED: POST /api/escrow/refund (Buyer/Steward after timelock)
    LOCKED --> DISPUTED: POST /api/escrow/dispute (Buyer/Merchant/Steward)

    DISPUTED --> REFUNDED: POST /api/escrow/dispute/resolve (3/5 FAVOR_CONSUMER)
    DISPUTED --> RELEASED: POST /api/escrow/dispute/resolve (3/5 FAVOR_MERCHANT)

    RELEASED --> [*]
    REFUNDED --> [*]
```

### 3.2 DisputeRecord Lifecycle (`dispute_records`)

- `VOTING`: Created/upserted by `POST /api/escrow/dispute` with 5 VRF-selected Genesis Elders (`SHA-256(seed:uid)` excluding buyer, provider, Founder, and sanctioned nodes) and collateral bond (`max(10% * amountPi * 1000 mBZR, 100 mBZR)`).
- Each eligible Elder vote via `POST /api/escrow/dispute/resolve` inserts a unique `(disputeId, voterUid)` record in `dispute_vote_records` and returns `202 Accepted` while majority votes `< 3`.
- At `>= 3` majority votes:
  - `FAVOR_CONSUMER` -> `DisputeRecord.status = "RESOLVED_CONSUMER"`, `EscrowLock.status = "REFUNDED"`, Soroban `resolve_dispute_with_pq` pays out to buyer.
  - `FAVOR_MERCHANT` -> `DisputeRecord.status = "RESOLVED_MERCHANT"`, `EscrowLock.status = "RELEASED"`, Soroban `resolve_dispute_with_pq` pays out to provider.
  - **75/25 Schelling Bond Settlement (`MeshLedger`):** 100% of loser bond debited (`SLASH_PENALTY`), 75% credited to winner (`SLASH_SETTLEMENT`), 25% split equally across participating majority Elders (`SLASH_REWARD`).

---

## 4. Ledger & Database Synchronization Matrix

| Operation / Route | On-Chain Action | `EscrowLock` | `DisputeRecord` / `VoteRecord` | `Payment` | `MeshLedger` | `AuditLog` | Other Side Effects |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `POST /api/payments/complete` | Pi `/v2/payments/:id/complete` | Updates `paymentId`, `txid` if `escrowId` matches `PENDING_ONCHAIN \| LOCKED` (status unchanged) | — | Upserts `COMPLETED` (requires `pioneerUid`) | Creates `SERVICE_SETTLEMENT` (`CONFIRMED`, deduped by `txSignature`/`txHash = txid`) | `PI_PAYMENT_SETTLED` | Checks `PioneerNode.isFrozen` |
| `POST /api/escrow/create` | None | Creates `PENDING_ONCHAIN` | — | — | — | — | Auto-suspends `PioneerNode` if `uptimeShield < 85` |
| `POST /api/escrow/lock` | Soroban `lock_funds` | Upserts `LOCKED` + `sorobanTxHash` + `txid` (best-effort; catches DB errors) | — | — | — | — | Resolves distinct `G...` addresses |
| `POST /api/vault/sweep-pending` | Soroban `lock_funds` / Horizon `manageData` | Leases `SWEEPING` -> `LOCKED` / `EXPIRED` / `NEEDS_REVIEW` | — | — | — | `POS_BATCH_ANCHORED` (POS batches) | Updates `PosSettlementBatch` & `PosOrder` |
| `POST /api/escrow/release` | Soroban `release_funds` (if live on-chain, else `LEDGER_ONLY`) | Updates `RELEASED` + `sorobanTxHash` + `txid` | — | — | — | `ESCROW_RELEASED` | Credits `Product.stockQty` + `StockMovement(WHOLESALE_DELIVERY)` if `restockSku` set |
| `POST /api/escrow/refund` | Soroban `refund_funds` (if live on-chain after expiry) | Updates `REFUNDED` + `sorobanTxHash` + `txid` | — | — | — | `ESCROW_REFUNDED` | Enforces both DB & CAP-88 on-chain timelock |
| `POST /api/escrow/dispute` | Soroban `dispute_escrow` (fail-closed if live) | Updates `DISPUTED` + `sorobanTxHash` | Upserts `DisputeRecord` (`VOTING`) | — | — | `ESCROW_DISPUTE_OPENED` | Selects 5 VRF Elders |
| `POST /api/escrow/dispute/resolve` | Soroban `resolve_dispute_with_pq` (ML-DSA-65) on 3/5 quorum | Updates `REFUNDED` or `RELEASED` | Inserts `VoteRecord`; updates `RESOLVED_CONSUMER \| RESOLVED_MERCHANT` | — | `SLASH_PENALTY`, `SLASH_SETTLEMENT`, `SLASH_REWARD` | — | Updates `PioneerNode.mbzrBalance` fields |
| `POST /api/payments/a2u` (`complete`) | Pi `/v2/payments/:id/complete` | Updates `RELEASED` if `escrowId` provided | — | — | `SERVICE_SETTLEMENT` (`COMPLETED`, `fromUid: APP_TREASURY`) | `A2U_PAYOUT_COMPLETED` | — |

---

## 5. Environment & Secret Dependencies

### 5.1 Server-Only Secrets (Never Expose with `NEXT_PUBLIC_`)

| Env Variable(s) | Used By | Purpose |
| :--- | :--- | :--- |
| `PI_TESTNET_API_KEY`, `PI_MAINNET_API_KEY`, `PI_NETWORK_API_KEY`, `PI_API_KEY` | `lib/pi/paymentEnv.ts`, `/api/payments/*`, `/api/auth/challenge/confirm` | Pi Platform API v2 `Authorization: Key ...` header (realm-isolated in `getMeshServerEnv`) |
| `STELLAR_DEPLOYER_SECRET`, `OPERATOR_STELLAR_SECRET`, `STELLAR_VAULT_SEED`, `KEEPER_SIGNER_SECRET` | `lib/soroban-config.ts` (`resolveServerSignerSecret`) | Server Ed25519 relayer/admin signer (`S...`) for Soroban vault transactions & Horizon POS batch anchoring |
| `DATABASE_URL` (and fallback `MONGODB_URI` in legacy Mongoose routes) | `prisma/schema.prisma`, `lib/prisma.ts`, legacy Mongoose routes | MongoDB connection string |
| `PASSPORT_COOKIE_SECRET` | `middleware.ts` | HMAC-SHA256 signing key for `bzr_passport` Mainnet gate (falls back to Pi API key / hardcoded string if unset) |
| `SYNC_WORKER_SECRET` | `/api/escrow/list`, `/api/vault/sweep-pending` | Timing-safe bearer/header secret (`x-sync-worker-secret`) for automated sweeper & admin listing |
| `ADMIN_SECRET`, `REQUIRE_EPOCH_ADMIN_SECRET` | `/api/payments/a2u/batch`, `/api/payments/a2u/epoch` | Batch A2U & epoch payout admin dispatch authentication |
| `FOUNDER_PI_UID`, `GENESIS_SECURITY_CIRCLE_UIDS` | `lib/escrow/escrowAuth.ts`, `lib/founder-auth.ts`, `app/lib/governance/serverRbac.ts` | Authoritative Founder / Chamber 1 identity binding |
| `STAFF_SESSION_SECRET` | `lib/pos/staff-auth.ts` | HS256 JWT signing secret for `pos_staff_session` cookie |
| `PI_MERCHANT_UID` | `lib/pi/settlementHook.ts` | Default `merchantUid` (`"bazaar_merchant"`) when omitted in `/api/payments/complete` |

### 5.2 Public / Routing Configuration

| Env Variable(s) | Default / Purpose |
| :--- | :--- |
| `NEXT_PUBLIC_PI_SANDBOX` | `"true"` = Testnet (`ACADEMY`), `"false"` = Mainnet (`REPUBLIC`) fallback when host is unrecognized |
| `BAZAAR_VAULT_CONTRACT_ID` / `NEXT_PUBLIC_BAZAAR_VAULT_CONTRACT_ID` | Defaults to `CAQMHSA6M2LSDJIHDLPCFJMXC2DQNTNZHV6QMWD3IR6FW3FLR4J7EGEV` |
| `PI_TOKEN_CONTRACT` / `NEXT_PUBLIC_PI_TOKEN_CONTRACT` | Defaults to `CDG6ZM2SHXIHD5HZ2E62B7D76RY5DUHDNQVPSHRVDNN7W4EW47FXLEXQ` |
| `PI_RPC_URL` / `SOROBAN_RPC_URL` / `TESTNET_SOROBAN_RPC_URL` / `MAINNET_SOROBAN_RPC_URL` | Soroban RPC (`https://rpc.testnet.minepi.com` on Testnet; `https://api.mainnet.minepi.com` on Mainnet) |
| `PI_HORIZON_URL` / `NEXT_PUBLIC_PI_HORIZON_URL` | Defaults to `https://api.testnet.minepi.com` |
| `PI_NETWORK_PASSPHRASE` / `STELLAR_NETWORK_PASSPHRASE` | Defaults to `"Pi Testnet"` (Testnet) or `"Pi Mainnet"` (Mainnet) |

---

## 6. How Another Pi Utility Integrates (Developer Recipes)

Use the isomorphic helper [`lib/escrow/bridgeClient.ts`](../lib/escrow/bridgeClient.ts) and types [`types/escrow-bridge.ts`](../types/escrow-bridge.ts).

```ts
import {
  createEscrowBridgeClient,
  normalizeBridgeEscrowSymbol,
} from "@/lib/escrow/bridgeClient";

const bridge = createEscrowBridgeClient({
  baseUrl: "https://bazaarrepublic3496.pinet.com", // or "" for same-origin
  network: "testnet",
  accessToken: piAuthResult.accessToken, // from window.Pi.authenticate(...)
  pioneerUid: piAuthResult.user.uid,
});
```

> **Cross-Origin / Mainnet Note:** `/api/vault` enforces a strict origin allowlist (`ALLOWED_BRIDGE_ORIGINS` + canonical PiNet/Vercel app origins; wildcard `*` has been removed), and `/api/payments/*` + `/api/escrow/*` do not emit wildcard CORS headers. External Pi utilities running on a different origin should call Bazaar APIs **server-to-server** from their own backend (forwarding the Pioneer's Pi `accessToken` in `Authorization: Bearer <token>` or server-to-server `x-sync-worker-secret` / `x-mesh-signature`, plus an active `bzr_passport` cookie on Mainnet) or use the QR Handoff Bridge (`/api/auth/challenge`).

### 6.1 Flow A — Initiate & Verify a Pi Payment and Create/Lock an Escrow

1. **Authenticate Pioneer in Pi Browser** with scopes `["username", "payments", "wallet_address"]` and register `onIncompletePaymentFound`:
   ```ts
   const auth = await window.Pi.authenticate(
     ["username", "payments", "wallet_address"],
     async (incomplete) => {
       if (incomplete?.identifier) {
         await bridge.recoverIncompletePiPayment({
           paymentId: incomplete.identifier,
           txid: incomplete.transaction?.txid,
           uid: incomplete.user_uid,
         });
       }
     }
   );
   ```
2. **Create an off-chain escrow draft first** (optional, binds a deterministic `escrowId` before wallet sign) **or** generate a valid Soroban Symbol (`1..32` chars `[a-zA-Z0-9_]+`):
   ```ts
   const draft = await bridge.createEscrowDraft({
     consumerUid: auth.user.uid,
     providerId: "<24-hex ServiceProvider ObjectId>",
     amount: 2.5,
     timelockHours: 48,
     serviceDescription: "External Pi Utility Order #1042",
   });
   const escrowId = draft.escrowId; // e.g. "escrow_a1b2c3d4e5f60718"
   ```
3. **Run `window.Pi.createPayment` with Bazaar server approval & completion**:
   ```ts
   window.Pi.createPayment(
     {
       amount: 2.5,
       memo: `Escrow ${escrowId}`,
       metadata: { escrowId, pioneer_uid: auth.user.uid, asset: "PI" },
     },
     {
       onReadyForServerApproval: async (paymentId) => {
         await bridge.approvePiPayment({ paymentId });
       },
       onReadyForServerCompletion: async (paymentId, txid) => {
         // Completes Pi payment, links paymentId/txid to EscrowLock,
         // and submits on-chain Soroban Protocol 30 lock_funds.
         const settled = await bridge.verifyPaymentAndLockEscrow({
           paymentId,
           txid,
           escrowId,
           consumerUid: auth.user.uid,
           consumerAddress: buyerStellarGAddress,
           providerAddress: merchantStellarGAddress,
           providerId: "<24-hex ServiceProvider ObjectId>",
           amountPi: 2.5,
           timelockHours: 48,
           lockOnChain: true,
           createDraftIfMissing: false,
         });
         console.log("Locked on-chain:", settled.escrowLock?.txHash);
       },
       onCancel: () => { /* handle buyer cancel */ },
       onError: (err) => { /* handle SDK error */ },
     }
   );
   ```

*Alternative for desktop/kiosk utilities:* Call `bridge.createQrPaymentChallenge({ amountPi: 2.5, memo, orderId, escrowId })`, display `qrPayload` as a QR code for Pi Browser mobile scan, and poll `bridge.pollQrChallenge({ challengeId })` until `status === "CONSUMED"`.

### 6.2 Flow B — Release Funds or Claim a Timeout Refund

Both routes verify the caller's live Pi OAuth Bearer token against `https://api.minepi.com/v2/me` and enforce buyer-or-Steward ownership plus non-frozen standing.

```ts
// 1. Happy-path buyer delivery confirmation -> RELEASED
const released = await bridge.releaseEscrow({
  escrowId,
  reason: "Digital deliverable verified by utility",
});
// -> { success: true, status: "RELEASED", txHash, settlementMode: "ON_CHAIN" | "LEDGER_ONLY", dbSynced }

// 2. Timeout refund after 48h timelock expiry -> REFUNDED
// Returns HTTP 409 TIMELOCK_ACTIVE if either DB timelockExpiresAt or Soroban expires_at is still active.
const refunded = await bridge.refundEscrow({
  escrowId,
  reason: "Merchant failed to fulfill within 48h timelock",
});
```

*Note:* If the buyer is on a non-Pi-Browser device, create a QR escrow handoff via `bridge.createQrEscrowChallenge({ escrowId, action: "RELEASE" | "REFUND", amountStroops })` and poll until `status === "CONSUMED"`.

### 6.3 Flow C — Trigger, Vote/Resolve, or Inspect a Dispute State

```ts
// 1. Open dispute (Buyer, Merchant/Provider, or Steward with Pi Bearer token)
// Fail-closed: flips Soroban dispute_escrow first if live on-chain, then seats 5 VRF Elders.
const opened = await bridge.openDispute({
  escrowId,
  reason: "Item not delivered as described",
  evidenceHash: "sha256:9f86d081884c7d659a2feaa0c55ad015",
});
// -> { disputeId, status: "DISPUTED", disputeStatus: "VOTING", selectedElders, bondAmount }

// 2. Inspect combined on-chain vault + off-chain dispute voting state
// Works publicly for on-chain vault status; includes selectedElders & vote tallies when
// authenticated with mesh_session, pos_staff_session, or SYNC_WORKER_SECRET.
const snapshot = await bridge.inspectEscrowState(escrowId);
console.log(snapshot.effectiveStatus, snapshot.vaultSource, snapshot.dispute);

// 3. Cast seated Elder vote (returns 202 pendingQuorum until 3/5 majority, then 200 finalized + PQ Soroban tx)
const verdict = await bridge.voteOrResolveDispute({
  escrowId,
  disputeId: opened.disputeId,
  elderUid: "genesis_elder_01",
  ruling: "FAVOR_CONSUMER", // or "FAVOR_MERCHANT"
});
```

---

## 7. Security Hardening Status & Remaining Edge Cases

### 7.1 Patched on `feat/escrow-marketplace-payment-bridge`

- **Unified Caller & Worker Auth (`lib/escrow/escrowAuth.ts`):** Added `verifyEscrowCallerOrWorker()` and `verifyWorkerOrHmacRequest()` (timing-safe `SYNC_WORKER_SECRET` / optional `ADMIN_SECRET` / fail-closed `x-mesh-signature` HMAC using configured env secrets only — never hardcoded fallback keys).
- **Hardened Escrow & Vault Mutations:**
  - `POST /api/vault`: Enforces `verifyEscrowCallerOrWorker()`, per-action authorization (`LOCK`, `RELEASE`/`REFUND`, `DISPUTE`, Steward/Worker-only `RESOLVE`), and an explicit origin allowlist (`ALLOWED_BRIDGE_ORIGINS` + Bazaar/PiNet origins; removed `Access-Control-Allow-Origin: *`).
  - `POST /api/escrow/create`: Enforces `verifyEscrowCallerOrWorker()` and derives `consumerUid` from the verified caller (blocking spoofing unless Steward/Worker).
  - `POST /api/escrow/lock`: Enforces `verifyEscrowCallerOrWorker()`, Tier 2+ `ESCROW_EXECUTE` on the verified caller UID, explicit `amountStroops` / `amountUnit` parsing (removed the `>= 10_000` stroops/Pi heuristic), and verified `Payment.paymentId` linkage (removed synthetic `pay_...` generation).
  - `POST /api/escrow/dispute/resolve`: Enforces `verifyEscrowCallerOrWorker()`, binds voter identity strictly to verified `caller.uid` (blocking `elderUid` impersonation), and preserves Chamber 1 Founder voting segregation.
- **Hardened Pi U2A & A2U Flows:**
  - `POST /api/payments/a2u`: Enforces Steward/Worker authentication, removes hardcoded fallback `targetUid` and `amount: 10`, routes through `getMeshServerEnv()`, checks recipient standing, verifies Pi payment network alignment on completion, and blocks marking an active on-chain `Locked`/`Disputed` vault or DB `DISPUTED`/`REFUNDED` lock as `RELEASED`.
  - `lib/pi/a2u.ts`: Routes through `getMeshServerEnv()` so A2U calls always target Pi Platform v2 (`https://api.minepi.com/v2/payments`) instead of the Horizon host.
  - `POST /api/payments/approve`, `POST /api/payments/complete`, `POST /api/payments/incomplete`, `POST /api/payments`, and `lib/pi/settlementHook.ts`: Enforce `checkPioneerPaymentStanding()` **before** calling Pi Platform `approve`/`complete` so frozen/sanctioned Pioneers receive `403` without capturing funds; forward `payment.user_uid`, `metadata.escrowId`, `metadata.merchantUid`, and `amount` during incomplete-payment recovery.

### 7.2 Remaining Edge Cases & Recommended Follow-Ups

1. **Legacy Parallel Routes Still Exist:** `POST /api/mesh/verify-settle`, `POST /api/mesh-transactions/resolve`, `POST /api/vault/log`, `POST /api/pi/approve`, `POST /api/pi/complete`, `POST /api/pi/a2u`, `POST /api/pi-payment`, and `GET /api/cron/process-payouts` were intentionally left untouched for backwards compatibility and remain unauthenticated/divergent. Deprecate or gate them behind `SYNC_WORKER_SECRET` once legacy callers migrate.
2. **Inspection Auth Parity (`GET /api/escrow/list`):** Still accepts `mesh_session`, `pos_staff_session`, or `SYNC_WORKER_SECRET`, but not Pi OAuth `Authorization: Bearer` tokens. Adding Bearer support or a dedicated `GET /api/escrow/[escrowId]` route will simplify single-token inspection for external utilities.
3. **Existing Client UI Callers of `/api/vault` & `/api/escrow/create`:** Legacy client helpers such as `app/utils/mesh-tx.ts`, `components/EscrowLockPanel.tsx`, and `BazaarVirtualMarketplace.tsx` should send `Authorization: Bearer <piAccessToken>` in production now that `POST /api/vault` and `POST /api/escrow/create` require verified caller auth (in non-production dev mode, `mesh_session` cookie fallback continues to work).
4. **Silent Provider Fallback:** `POST /api/escrow/create` and `POST /api/escrow/lock` still fall back to `db.serviceProvider.findFirst()` when `providerId` is omitted/unmatched; consider failing closed with `404 PROVIDER_NOT_FOUND` once all marketplace listings pass canonical `ServiceProvider` ObjectIds.
5. **Cross-Utility Mainnet Passport Gate (Resolved via `/api/b2b/v1/escrow*`):** `middleware.ts` enforces the `bzr_passport` cookie on first-party Mainnet `/api/*` routes, while `/api/b2b/v1/*` permits server-to-server calls carrying the 4 cryptographic Partner HMAC headers (`x-bazaar-partner-id`, `x-bazaar-timestamp`, `x-bazaar-nonce`, `x-bazaar-signature`).

---

## 8. Multi-Tenant B2B Partner Escrow-as-a-Service Gateway (`/api/b2b/v1/escrow*`)

External Pi App Studio and Hackathon applications integrate via `lib/b2b/partnerEscrowGateway.ts` and `BazaarEscrowBridgeClient` (`createB2bPartnerEscrow`, `getB2bPartnerEscrow`, `transitionB2bPartnerEscrow`):

- **Per-Tenant Scoped Credentials:** Configure tenants via `B2B_PARTNER_APPS_JSON` or `B2B_PARTNER_<PARTNER_ID>_SECRET` (`>= 16` chars). Every request signs `BZR_B2B_V1\n<partnerId>\n<timestampMs>\n<nonce>\n<METHOD>\n<pathname>\n<sha256Hex(rawBody)>` with HMAC-SHA256 (`±5m` replay window + bounded LRU nonce deduplication).
- **Strict Tenant Isolation:** Order IDs deterministically map to Soroban-valid symbols (`B2B_<PARTNER>_<HASH14>`) and `assertPartnerOwnsEscrow()` blocks cross-tenant or internal-escrow access with `403 CROSS_TENANT_ACCESS_DENIED`.
- **Cross-App Identity Anchoring:** Buyers and sellers anchor via 56-character Pi `G...` public keys and/or `@username` handles (never relying solely on app-scoped `user_uid`s).
- **Dual Mainnet Custody Modes:**
  1. `ARBITRATION_ONLY` *(Zero Cross-App Custody)*: Partner Pi App locks U2A Pi in its own Developer Wallet (supplying the 64-hex Horizon `txid`); Bazaar runs the 48h inspection timer + 5-Elder dispute court and issues HMAC-signed `RELEASE_TO_SELLER` / `REFUND_TO_BUYER` verdicts.
  2. `HOSTED_HANDOFF`: Generates a Bazaar Republic `/scan` deep-link checkout URL (`<= 0.1 Pi` Mainnet pilot cap pre-audit).
- **Signed SSRF-Guarded Webhooks:** Dispatches `escrow.created`, `escrow.delivered`, `escrow.disputed`, `escrow.released`, and `escrow.refunded` callbacks signed with `x-bazaar-webhook-signature: sha256=<hex>`.
