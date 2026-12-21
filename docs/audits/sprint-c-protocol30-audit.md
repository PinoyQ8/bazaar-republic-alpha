# Sprint C Audit: Protocol 30 ("Bell") Compatibility & Drift Audit

**Branch:** `chore/sprint-c-p2-cleanup` (branched from `chore/sprint-c-p1-remediation`, not merged)  
**Date:** 2026-12-21  
**Scope:** CAP-0084 (`W...` Muxed Contract Addresses), CAP-0087 (ML-DSA-65 / Hybrid Auth Boundary), CAP-0088 (Millisecond Ledger Clocks, SDK Parity & Pi Economics Math).  
**Integrity Guardrails Confirmed:** `.env*`, secrets, `prisma/schema.prisma`, deployed contract IDs, `C:\Users\josep\.gemini\antigravity\scratch\pi-wallet-pqc-rd`, and `1 Pi = 1,000 mBZR (10^7 stroops)` math were **not modified**.

---

## 1. CAP-0084 (`W...` Muxed Contract & `M...` Muxed Account Addresses)

### Baseline Strengths
- `lib/protocol30.ts` cleanly classifies `G...` (`ACCOUNT`), `M...` (`MUXED_ACCOUNT`), `C...` (`CONTRACT`), and `W...` (`MUXED_CONTRACT`) via `@stellar/stellar-sdk@17.4.0` `StrKey` CRC16 checks and provides `resolveBaseAccountAddress`, `resolveBaseContractAddress`, and `resolveUnmuxedSorobanAddress`.
- `lib/pqEscrowAuth.ts:27-31` explicitly rejects raw `W...` muxed contracts when building Soroban `ScAddress::Contract` XDR payloads, instructing callers to unwrap the base `C...` contract ID.
- `services/bazaarVaultService.ts:299-315` routes muxed providers (`W...` / `M...`) to `lock_funds_muxed` while unwrapping `tokenContract`, `consumerAddress`, `adminAddress`, and `payoutToAddress`.

### Findings & Drift

| ID | Severity | Location | Finding | Status |
| :--- | :--- | :--- | :--- | :--- |
| **C84-1** | **HIGH** | `app/utils/mesh-query.ts:60-65` | `fetchLiveEscrows` accepted `W...`/`M...` via `isValidSorobanAddress` and passed the **raw** muxed string directly into `Address.fromString(...).toScAddress()` as a Persistent Storage key `["Escrow", ScAddress]`, causing either XDR failure or fragmented storage keys. | **Fixed (Non-Breaking Guard Applied)** |
| **C84-2** | **HIGH** | `services/bazaarVaultService.ts:288`, `app/api/escrow/lock/route.ts:519` | Distinct-party check compared raw `consumerAddress === providerAddress`, allowing a muxed alias (`M...` wrapping `G...`, or `W...` wrapping `C...`) to bypass the self-escrow guard. | **Fixed (Non-Breaking Guard Applied)** |
| **C84-3** | **HIGH** | `app/api/vault/route.ts:1101-1106` | `isConsumerRefund` compared raw `payoutToAddress === onChainConsumer`. A Steward passing a muxed `M...`/`W...` consumer payout address would misclassify a consumer `REFUNDED` resolution as merchant `RELEASED` in `EscrowLock` and `DisputeRecord`. | **Fixed (Non-Breaking Guard Applied)** |
| **C84-4** | **MEDIUM** | `app/api/escrow/lock/route.ts:320-333` | Consumer wallet ownership comparison checked raw `requestedConsumerAddress !== caller.walletAddress` without unwrapping muxed forms to base addresses. | **Fixed (Non-Breaking Guard Applied)** |
| **C84-5** | **MEDIUM** | `components/VaultDashboard.tsx:21-28`, `scripts/bzr-ttl-keeper.ts:90-96,135-146` | `VaultDashboard` rejected `M...`/`W...` addresses (`isValidEd25519PublicKey \|\| isValidContract`); `bzr-ttl-keeper` silently dropped `W...` entries from `TTL_MONITORED_CONTRACTS` and threw in `buildInstanceKey`. | **Fixed (Non-Breaking Guard Applied)** |
| **C84-6** | **MEDIUM** | `lib/mesh/vault.ts:50-120`, `app/context/AuthContext.tsx:545-645` | `prepareLockFundsTx` previously passed raw addresses without unwrapping `W...`/`M...` or routing muxed providers to `lock_funds_muxed`; `AuthContext.tsx` validated only unmuxed `C...`/`G...`. | **CLOSED (P1 Implemented):** Updated `lib/mesh/vault.ts` (`prepareLockFundsTx`, `prepareReleaseFundsTx`, `prepareDisputeEscrowTx`) and `app/context/AuthContext.tsx` to unwrap `W...`/`M...` via `lib/protocol30.ts`, compare unmuxed base addresses for isolation/distinctness, and route muxed providers/recipients to `lock_funds_muxed`. |
| **C84-7** | **LOW** | `app/api/mesh-scan/register-node/route.ts`, `app/components/mesh-claim.tsx`, `lib/walletBridge.ts`, `app/actions/marketActions.ts`, `lib/economics/pioneerBalance.ts`, `lib/pi/horizonClient.ts` | Legacy helpers previously used prefix/length checks (`startsWith('G')` / regex) and raw `walletAddress` lookups. | **CLOSED (P2 Implemented):** Migrated all 6 files to canonical `lib/protocol30.ts` CRC16 StrKey validation & `M...`/`W...` unwrapping (`resolveUnmuxedSorobanAddress` / `resolveBaseAccountAddress` / `isValidSorobanAddress`), preserving backwards-compatible `G...` inputs while eliminating storage-key fragmentation. |

---

## 2. CAP-0087 (ML-DSA-65 / Hybrid Auth Boundary)

### Baseline Strengths
- `lib/pqEscrowAuth.ts` strictly validates `ML_DSA_65_PUBLIC_KEY_BYTES = 1952`, `ML_DSA_65_SIGNATURE_BYTES = 3309`, `ML_DSA_65_SEED_BYTES = 32`, rejects all-zero byte arrays and malformed hex, rejects raw `W...` contract IDs, enforces Soroban Symbol bounds (`1..32` chars, `[a-zA-Z0-9_]+`), encodes strict non-overflowing `i128`/`u64` big-endian payloads, and exposes `zeroizeSecretKey()` (invoked inside `finally` at `services/bazaarVaultService.ts:540-542`).

### Findings & Boundary Risks

| ID | Severity | Location | Finding | Status |
| :--- | :--- | :--- | :--- | :--- |
| **C87-1** | **CRITICAL** | `services/bazaarVaultService.ts`, `app/api/escrow/dispute/resolve/route.ts`, `app/api/vault/route.ts`, `lib/protocol30.ts` | **Unverified Pi CAP-0087 Host Availability Assumption:** `resolveDispute()` previously invoked `resolve_dispute_with_pq` unconditionally without probing `getLatestLedger().protocolVersion >= 30`. | **CLOSED (P0 Implemented):** Added `getHostProtocolVersion()`, `resolveDisputeClassic()`, and `PqDisputeGuardError("CAP0087_PROTOCOL_UNSUPPORTED")`. Both HTTP routes gate via `isProtocol30HostCapable(hostProtocolVersion)` — returning an explicit HTTP 503 non-PQ fallback response by default or executing classic Ed25519 `resolve_dispute` when `allowClassicFallback: true`. |
| **C87-2** | **HIGH** | `lib/pqEscrowAuth.ts`, `lib/soroban-config.ts`, `services/bazaarVaultService.ts`, `app/api/escrow/dispute/resolve/route.ts`, `app/api/vault/route.ts` | **Ephemeral PQ Keypair Does Not Anchor PQ Admin Identity:** Dispute paths previously allowed `ml_dsa65.keygen()` without a persistent seed or pinned public key. | **CLOSED (P0 Implemented):** Removed unconditional ephemeral keygen in `signEscrowAuthWithMlDsa65`; added `parseMlDsa65Seed`, `deriveMlDsa65PublicKeyFromSeed`, `resolvePqAdminSeedHex`, and `resolvePinnedPqPublicKeyHex`. `resolveDisputeWithPq` now enforces both a persistent 32B `pqSeed` (`PQ_SEED_MISSING`) and a byte-exact match against a pinned 1,952B `PqPubKey` (`PQ_PUBKEY_PIN_MISSING` / `PQ_PUBKEY_MISMATCH`). |
| **C87-3** | **MEDIUM** | `lib/pqEscrowAuth.ts`, `lib/soroban-config.ts`, `services/bazaarVaultService.ts` | **Missing FIPS 204 `context` & `network_id` Binding:** v1 payload binds `contractId \|\| action \|\| escrowId \|\| amount \|\| nonce` without `network_id` or non-empty FIPS 204 `ctx`. | **PREPARED (P1 Opt-In v2 Flag Added, OFF by Default):** Added `computeNetworkIdHash`, `buildEscrowAuthPayloadV2`, `buildEscrowMlDsaContextV2` (63B `<= 255B`), and `isPqEscrowAuthV2Enabled()` (`PQ_ESCROW_AUTH_V2_ENABLED`, strictly `false` by default). Preserves 100% v1 wire parity with deployed `CAQMHSA6...` until `bazaar-vault` v2 deploys. |
| **C87-4** | **MEDIUM** | `services/bazaarVaultService.ts`, `app/api/escrow/dispute/resolve/route.ts`, `app/api/vault/route.ts` | **Wall-Clock Fallback Nonce (`BigInt(Date.now())`):** Omitting `nonce` previously fell back silently to `Date.now()`. | **CLOSED (P1 Implemented):** Removed silent `Date.now()` fallback; `resolveDispute()` now throws `PQ_NONCE_REQUIRED` (`HTTP 400`) when `nonce` is omitted, and `resolveDisputeWithPq()` enforces strict monotonicity (`nonce > lastNonce`, throwing `PQ_NONCE_NOT_MONOTONIC` / `HTTP 409`) via injectable `PqMonotonicNonceStore` (default `InMemoryPqNonceStore` per `contractId:escrowId`; wire a DB/Redis-backed store for multi-instance relayers). |

---

## 3. CAP-0088 (Millisecond Ledger Clocks, SDK Parity & Pi Math)

### SDK Version Parity Audit
Direct runtime inspection of installed `node_modules` confirmed a **severe multi-version SDK drift**:

| Package Path | Installed / Declared `@stellar/stellar-sdk` | CAP-0084 (`W...` / `ScAddressMuxedContract`) | CAP-0083 & CAP-0088 (`StellarValueType`) |
| :--- | :--- | :--- | :--- |
| Root `package.json` / `node_modules/@stellar/stellar-sdk` | **`17.4.0`** (`^17.4.0`) | **Supported** (`isValidMuxedContract`, `scAddressTypeMuxedContract`) | **Supported** (`stellarValueEmptyTxSet`, `stellarValueSignedMs`, `stellarValueEmptyTxSetMs`) |
| `src/lib/bindings/node_modules/@stellar/stellar-sdk` | **`14.6.1`** (`^14.1.0`) | **MISSING** (`isValidMuxedContract === undefined`) | **MISSING** (only `stellarValueBasic`, `stellarValueSigned`) |
| `packages/mesh-token-client`, `packages/mesh-vaults-client`, `packages/mesh-unbounding-client` | Declared **`^16.0.1`** | Pre-Protocol 30 | Pre-Protocol 30 |

### Timestamp, Keeper & Economics Audit

| ID | Severity | Location | Finding | Status |
| :--- | :--- | :--- | :--- | :--- |
| **C88-1** | **HIGH** | `package.json`, `packages/mesh-*-client/package.json`, `lib/mesh/contracts/*/package.json`, `src/contracts/*/package.json`, `src/lib/bindings/` | Nested packages pinned `@stellar/stellar-sdk` at `^16.0.1` (`16.4.1` installed) and orphaned `src/lib/bindings` bundled `14.6.1` (missing CAP-0083/0084/0088 XDR & `W...` StrKey primitives). | **CLOSED WITH LOCKFILE NOTE (P0 Implemented):** Upgraded all 9 nested contract-client `package.json` manifests (`packages/mesh-*-client`, `lib/mesh/contracts/*`, `src/contracts/*`) to `^17.4.0`, removed stale untracked `packages/mesh-*-client/node_modules` so all three resolve directly to root `@stellar/stellar-sdk@17.4.0`, and removed the broken `"bindings": "file:src/lib/bindings"` root dependency (0 code imports). **Lockfile / Workspace Constraint:** `src/lib/bindings/node_modules/` contains 843 git-tracked orphaned files with no `package.json` or source files (deferred to a dedicated `git rm -r src/lib/bindings` cleanup commit), and `packages/mesh-unbounding-client/package-lock.json` + root `package-lock.json` require a full `npm install` pass once Prisma's `bzr-db: file:prisma/generated/client` local link is regenerated. |
| **C88-2** | **MEDIUM** | `app/api/mesh/heartbeat/route.ts` | Previously synthesized `latestLedger = Math.floor(Date.now() / 5000)` assuming a hardcoded 5-second cadence. | **CLOSED (P1 Implemented):** Queries real Soroban RPC `getLatestLedger` with a 3s timeout; reports `ledgerState: "LIVE"` with actual `sequence` / `rpcProtocolVersion` or explicit `ledgerState: "UNAVAILABLE"` (`latestLedger: null`, `status: "DEGRADED"`) without fabricating ledger heights. |
| **C88-3** | **MEDIUM** | `app/api/mesh-scan/route.ts`, `lib/protocol30.ts` | `compareLedgerProgress()` previously had zero runtime callers. | **CLOSED (P2 Implemented):** Wired `compareLedgerProgress` and `normalizeLedgerTimestampMs` into `GET /api/mesh-scan`, tracking `closeTimeMs` and emitting additive `telemetry.close_time_ms`, `telemetry.same_second_subsecond_advance`, `network.cap87HostCapable`, and `network.cap88Progress` fields without breaking existing response shapes. |
| **C88-4** | **LOW** | `scripts/bzr-ttl-keeper.ts` | Default `safetyThresholdLedgers = 10_000` and `extendLedgers = 100_000` previously assumed a fixed 5s/ledger cadence. | **CLOSED (P2 Implemented):** Added `calibrateLedgersForCadence()`, `TTL_EXPECTED_LEDGER_CADENCE_MS` (default `5000`, supports sub-second CAP-0088 down to `50ms`), `TTL_SAFETY_THRESHOLD_SECS` (`50_000s`), and `TTL_EXTEND_SECS` (`500_000s`) while preserving 100% precedence for explicit `TTL_SAFETY_THRESHOLD_LEDGERS` / `TTL_EXTEND_LEDGERS` and existing CLI/PM2 flags. |
| **C88-5** | **INFO** | `app/lib/economics/liquidityPoolMath.ts`, `lib/economics/pioneerBalance.ts`, `lib/mesh/constants.ts`, `app/api/escrow/lock/route.ts`, `app/api/escrow/dispute/resolve/route.ts` | **1 Pi = 1,000 mBZR (`10^7` stroops) Math Verified Untouched:** `STROOPS_PER_PI = 10_000_000n`, `SUBUNITS_PER_MBZR = 10_000_000n`, `PEG_MBZR_PER_PI = 1_000n`, `PI_STROOPS_PER_MBZR = 10_000n` are consistent and untouched. *(Note: `app/api/vault/route.ts:67-85` `computeAmountPi` still carries a legacy `>= 1_000_000` magnitude heuristic; left untouched per scope.)* | **Verified Clean** |

---

## 4. Guards & P0 Fixes Applied in This Branch
1. **CAP-0084 Non-Breaking Guards:**
   - `app/utils/mesh-query.ts` — Unwraps `W...`/`M...` via `resolveUnmuxedSorobanAddress` before building the `["Escrow", ScAddress]` storage key (**C84-1**).
   - `services/bazaarVaultService.ts` — Enforces distinct unmuxed base addresses in `lockFunds` (**C84-2**).
   - `app/api/escrow/lock/route.ts` — Normalizes muxed consumer/provider checks to unmuxed base addresses (**C84-2**, **C84-4**).
   - `app/api/vault/route.ts` — Normalizes `payoutToAddress` and `onChainConsumer` in `isConsumerRefund` (**C84-3**).
   - `components/VaultDashboard.tsx` & `scripts/bzr-ttl-keeper.ts` — Accepts/unwraps `W...`/`M...` via `lib/protocol30.ts` (**C84-5**).
2. **P0 C87-1 (Protocol 30 Host Gating):**
   - `lib/protocol30.ts` — Added `areSameBaseSorobanAddress` and `isProtocol30HostCapable`.
   - `services/bazaarVaultService.ts` — Added `getHostProtocolVersion()`, `resolveDisputeClassic()`, and `PqDisputeGuardError`; gated `resolveDispute()` and `resolveDisputeWithPq()` on `isProtocol30HostCapable(hostProtocolVersion)`.
   - `app/api/escrow/dispute/resolve/route.ts` & `app/api/vault/route.ts` — Probe `getHostProtocolVersion()` prior to `resolve_dispute_with_pq`; return explicit structured non-PQ fallback responses (`HTTP 503`, `code: "CAP0087_PROTOCOL_UNSUPPORTED"`, `fallbackAvailable: true`) or execute classic Ed25519 `resolve_dispute` when `allowClassicFallback: true`.
3. **P0 C87-2 (Persistent `pqSeed` & Pinned `PqPubKey`):**
   - `lib/soroban-config.ts` — Added `resolvePqAdminSeedHex()` and `resolvePinnedPqPublicKeyHex()` (no `.env*` modified).
   - `lib/pqEscrowAuth.ts` — Disabled unconditional ephemeral `ml_dsa65.keygen()`; added `parseMlDsa65Seed` and `deriveMlDsa65PublicKeyFromSeed`; enforced pinned `expectedPublicKey` byte-exact match before signing.
   - `services/bazaarVaultService.ts` & dispute/vault routes — Surface explicit `PQ_SEED_MISSING` (`503`), `PQ_PUBKEY_PIN_MISSING` (`503`), and `PQ_PUBKEY_MISMATCH` (`409`) errors.
4. **P0 C88-1 (SDK Version Alignment):**
   - Upgraded all 9 nested contract-client `package.json` manifests (`packages/mesh-*-client`, `lib/mesh/contracts/*`, `src/contracts/*`) from `@stellar/stellar-sdk: ^16.0.1` to `^17.4.0`.
   - Pruned stale untracked `packages/mesh-*-client/node_modules` (`16.4.1`) so Node hoists cleanly to root `@stellar/stellar-sdk@17.4.0`.
   - Removed orphaned `"bindings": "file:src/lib/bindings"` from root `package.json` (0 codebase imports; 843 git-tracked orphan files in `src/lib/bindings/node_modules/` documented for dedicated cleanup).

---

## 5. Verification Results (Branch `chore/sprint-c-p2-cleanup`)
- `npx tsc --noEmit` — **PASS (exit 0)**
- `npm run audit:security` — **PASS (exit 0; 11 payment files + 12 escrow/staking files clean)**
- `npx tsx scripts/test-vault-audit-suite.ts` — **PASS (18/18 tests, including P0 `C87-1`/`C87-2`, P1 `C87-3`/`C87-4`, and P2 `C84-7`/`C88-3`/`C88-4`; zero Testnet spend)**
- `npx tsx --test tests/pi-mainnet-indexer.test.ts` — **PASS (all Tier A Horizon indexer tests clean after `C84-7` CRC16 upgrade)**

---

## 6. Prioritized Remediation Plan (Audit Closure Summary)

- **P0 — Completed on `chore/sprint-c-protocol30-audit`:**
  - ~~**C87-1:** Protocol 30 host gating on `resolve_dispute_with_pq`~~ (**Closed**)
  - ~~**C87-2:** Persistent `pqSeed` + pinned `PqPubKey` verification~~ (**Closed**)
  - ~~**C88-1:** Nested `@stellar/stellar-sdk` alignment to `^17.4.0`~~ (**Closed**; operational follow-up: `git rm -r src/lib/bindings` + lockfile refresh once `prisma/generated/client` is generated)
- **P1 — Completed on `chore/sprint-c-p1-remediation`:**
  - ~~**C84-6:** Muxed unwrapping in `lib/mesh/vault.ts` and `app/context/AuthContext.tsx` with explicit `lock_funds_muxed` routing~~ (**Closed**)
  - ~~**C88-2:** Real `getLatestLedger` / explicit `UNAVAILABLE` state in `app/api/mesh/heartbeat/route.ts`~~ (**Closed**)
  - ~~**C87-3:** Opt-in, feature-flagged v2 payload + FIPS 204 `ctx` (`PQ_ESCROW_AUTH_V2_ENABLED`, OFF by default)~~ (**Prepared; enable only in lockstep with `bazaar-vault` v2 contract**)
  - ~~**C87-4:** Explicit monotonic nonce guard (`PQ_NONCE_REQUIRED` / `PQ_NONCE_NOT_MONOTONIC`, injectable `PqMonotonicNonceStore`)~~ (**Closed; wire DB/Redis store for multi-instance relayers**)
- **P2 — Completed on `chore/sprint-c-p2-cleanup`:**
  - ~~**C84-7:** Legacy `.startsWith("G")` / raw address cleanup across all 6 target files~~ (**Closed**)
  - ~~**C88-3:** Wired `compareLedgerProgress` + `closeTimeMs` into `/api/mesh-scan`~~ (**Closed**)
  - ~~**C88-4:** Cadence-aware CAP-0088 TTL threshold calibration in `scripts/bzr-ttl-keeper.ts`~~ (**Closed**)
- **Remaining Operational / Future-Contract Items (Tracked Out-of-Band):**
  1. Dedicated cleanup PR: `git rm -r src/lib/bindings` (843 git-tracked orphaned `14.6.1` files) + lockfile refresh once Prisma client is generated.
  2. Coordinated `bazaar-vault` v2 deployment: enable `PQ_ESCROW_AUTH_V2_ENABLED=true`, pin `PqPubKey` on-chain, and inject a DB/Redis-backed `PqMonotonicNonceStore` for horizontal relayers.
