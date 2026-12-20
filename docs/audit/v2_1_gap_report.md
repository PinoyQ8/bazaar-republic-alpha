# Bazaar Republic Whitepaper v2.1 — Architectural & Compliance Gap Report

- **Audit Target:** `J:\Project-Bazaar\bazaar-republic\bazaar-republic-alpha`
- **Audited Commit:** `8bbc2834fb9fd4756a584d2027a63ef5c351a08b` (`Merge pull request #142 from PinoyQ8/fix/mainnet-env-and-solohost-align`)
- **Specification Baseline:** `docs/bazaar_republic_whitepaper_v2_1.md` (`v2.1-reconciled`)
- **Audit Mode:** Strictly read-only inspection (no application code, smart contracts, `docker-compose.yml`, or `.env*` files modified; secret values redacted and reported as booleans only).

---

## 1. Executive Summary

### Verified Readiness Assessment (Evidence-Based Only)

| Phase | Whitepaper v2.1 Claim (§10 B.1) | Audit-Verified Readiness | Key Verified Blockers / Evidence Summary |
| --- | :---: | :---: | --- |
| **Phase 1 — Alpha** (Genesis Sandbox / Unlisted) | ~88% | **74%** | Core Pi Testnet auth (`/api/auth/pi-verify`), payment env separation (`lib/pi/paymentEnv.ts`), BigInt tokenomics engine (`app/lib/economics/liquidityPoolMath.ts`, `invariants.ts`), MongoDB `rs0` SoloHost manifest (`docker-compose.yml`), and 5-chamber governance engine (`lib/governance/meshAdjudicator.ts`) exist. Held back by unauthenticated mutating/minting legacy API routes (`/api/network/mint-test`, `/api/cron/process-payouts`, `/api/mesh-ledger/reclaim`, `/api/mesh-admin/quarantine`), active Protocol 30 default vault (`lib/soroban-config.ts:10-11`) without `EXPERIMENTAL_PROTOCOL_30` gating, active `1mg` gold-peg endpoints (`/api/mesh-economy`, `/api/mesh-treasury`), retired `TEST_mBZR` asset in `/api/cron/process-payouts`, `0`-byte backup script (`scripts/mesh-backup.bat`), and HTTP `200` on degraded DB in `/api/health`. |
| **Phase 2 — Beta** (Discover SoloHost / Open Loop) | ~35% | **38%** | `contracts/bazaar_beacon/src/lib.rs` (CAP-0085), POS shift/inventory/order models, `/api/vault/sweep-pending` reconnect worker, and 5-Elder VRF dispute routes exist. Blocked by unsigned `mesh_session` cookie (`lib/solohost-auth.ts:120-133`), `localStorage` `pi_access_token` persistence across 9 client files, hardcoded secret fallbacks (`lib/auth-mesh.ts:12`, `lib/tunnel-agent.ts:9`), `85%` vs `90%` uptime floor drift (`liquidityPoolMath.ts:27`, `prisma/schema.prisma:860`), placeholder `FALLBACK_GENESIS_ELDERS` (`app/api/escrow/dispute/route.ts:28-34`), stale `solohost/docker-compose.yml`, and optional `@unique` fields in MongoDB (`prisma/schema.prisma:143,190,198,614`). |
| **Phase 3 — Mainnet** (Sovereign Mainnet) | ~15% | **18%** | `lib/pi/paymentEnv.ts` and `lib/mainnetListingGuard.ts` enforce Pi-only Mainnet host policies and `PI_MAINNET_API_KEY` resolution. Blocked by 11 server routes/actions ignoring `PI_MAINNET_API_KEY`, `NEXT_PUBLIC_SOROBAN_RPC_URL` / `NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE` overriding Mainnet RPC in `AuthContext.tsx:531-540` and `lib/soroban-config.ts:50-87`, build-time Testnet env baking in `Dockerfile:10-22` (not served by `/api/runtime-config`), public Stellar Mainnet fallback in `app/utils/meshConfig.ts:125,133`, unported Heir Succession Soroban WASM, and missing Annex A.2 fiscal models (`ElectronicInvoice`, `CreditNote`, `DynamicReceipt`). |

> **Static Audit Script Caveat:** Running `node scripts/audit-payments.mjs` (11 files) and `node scripts/audit-escrow-staking.mjs` (12 files) exits `0`, because both scripts only inspect a narrow allowlist of 11–12 files and do **not** scan the 72 unreferenced/legacy API routes or client `localStorage` token reads.

---

## 2. Ten-Section Compliance Matrix (Whitepaper v2.1 Rubric)

Status taxonomy: `ALIGNED` | `PARTIAL` | `DRIFT` | `MISSING` | `UNVERIFIED`

| # | Whitepaper v2.1 Section | Status | Verified Codebase Evidence & Findings |
| :---: | --- | :---: | --- |
| **1** | **Document Control, Scope & Working Group** (§1.1–1.3) | **DRIFT** | **Aligned:** `LICENSE:1-11` uses Pi Open Source (PiOS) License; zero `.sol` files remain on disk (`BazaarToken.sol` removed). **Drift:** `package.json:3` & `solohost.json:4` report version `0.2.1` and `app/utils/meshConfig.ts:7` reports `0.2.0` vs v2.1 §1.1 `v2.1.0-alpha`; installed Prisma is `6.19.3` (`package.json:31,75`, `node_modules/prisma/package.json`) with stray `@prisma/config: ^7.8.0`, `@prisma/adapter-neon: ^7.8.0`, `@prisma/adapter-pg: ^7.8.0`, `drizzle-orm`, `mongoose`, `hardhat`, `ethers` (`package.json:29-31,42,50,60-61,72-73`) vs v2.1 §1.1 claim of Prisma pinned to `v2.7.2` (which predates Prisma MongoDB support). Retired `TEST_mBZR` remains active in `app/api/cron/process-payouts/route.ts:63,119,151`; Protocol 30 is active by default (`lib/soroban-config.ts:10-11`) with zero `EXPERIMENTAL_PROTOCOL_30` flag anywhere in code. |
| **2** | **Executive Summary & Problem Statement** (§2.1–2.2) | **PARTIAL** | Core POS (`app/pos/*`), non-custodial escrow (`app/mesh/escrow/page.tsx`, `app/api/escrow/*`), SoloHost Docker packaging (`docker-compose.yml`, `config_options.yml`), and multi-chamber DAO (`app/governance/*`) are present. However, `app/api/cron/process-payouts/route.ts:101` and `services/bazaarVaultService.ts` + `lib/soroban-config.ts:174-182` still rely on server-held Ed25519 signing seeds (`STELLAR_DEPLOYER_SECRET` / `OPERATOR_STELLAR_SECRET` / `STELLAR_VAULT_SEED`) for automated escrow/payout signing, and standalone PWA offline Soroban fallback routing is not verified end-to-end (`UNVERIFIED` live offline cutover). |
| **3** | **Three-Tier Protocol & Execution Architecture** (§3.1–3.3) | **DRIFT** | **Tier 1 (Neo):** `app/mesh/*`, `app/academy/module-01..04/page.tsx`, `app/governance/*`, `app/founder/page.tsx` exist on Next.js `16.2.4` (`package.json:51`). **Tier 2 (MESH):** Offline `PENDING_ONCHAIN` reconnect worker (`lib/pos/reconnect-worker.ts`), 5-chamber adjudicator (`lib/governance/meshAdjudicator.ts`), and 5-Elder VRF (`app/api/escrow/dispute/route.ts`) exist. **Tier 3 Drift:** `lib/soroban-config.ts:10-11`, `docker-compose.yml:67-68`, `solohost.json:26`, and `Dockerfile:14-15` hardcode Protocol 30 ("Bell") vault `CAQMHSA6M2LSDJIHDLPCFJMXC2DQNTNZHV6QMWD3IR6FW3FLR4J7EGEV` as `CANONICAL_VAULT_CONTRACT_ID` instead of Protocol 28 baseline `CBM5SVJHLHNAEUR4GA3IV5KZFPCCMGTZGMAJUNURUQIEFPTKZLKXQ3RY` (sidelined to `CANONICAL_MESH_VAULTS_CONTRACT_ID`, `lib/soroban-config.ts:18-19`). `services/bazaarVaultService.ts:17-23,136` unconditionally imports `lib/pqEscrowAuth.ts` (ML-DSA-65) and `lib/protocol30.ts` and defaults `protocol_version` to `30`. `app/utils/meshConfig.ts:125,133` defaults Mainnet Soroban to public Stellar (`https://mainnet.sorobanrpc.com` / `"Public Global Stellar Network ; July 2015"`). |
| **4** | **Dual-Asset Tokenomics & Reserve Invariants** (§4.1–4.4) | **DRIFT** | **Aligned in Core Math:** `app/lib/economics/liquidityPoolMath.ts:12-25` and `app/lib/economics/tokenomics/schema.ts:27-39` & `invariants.ts:219-423` match `1 Pi = 1,000 mBZR`, `10^7` stroops/subunits, `1,000,000,000 mBZR` cap, `CR >= 1.0`, `30 bps` swap fee (`70%` staker / `30%` POL), and `50 bps` melt exit tariff. **Drift:** (a) Requested path `app/lib/economics/tokenomics/liquidityPoolMath.ts` does not exist (file is at `app/lib/economics/liquidityPoolMath.ts`); (b) `MIN_UPTIME_THRESHOLD_PCT = 85` (`liquidityPoolMath.ts:27`, `prisma/schema.prisma:860`) conflicts with v2.1 §8.1 `90%` floor; (c) live `app/api/redeem/route.ts:82-91` uses float math and client-supplied `tierBasePenalty ?? 0` (bypassable 0% melt exit) instead of `computeMeltExit` 50 bps tariff + CR check; (d) live `app/api/mesh-economy/route.ts:35-47` & `app/api/mesh-treasury/route.ts:29-42` still run `1mg` gold peg / 5% gold reserve logic; (e) `app/components/TreasuryMonitor.tsx:74` displays `"Protocol-Owned Liquidity (1:1 Peg)"`; (f) `FEE_FREE_SANDBOX` flag is missing from all code. |
| **5** | **Database, Persistence & Repository Architecture** (§5.1–5.3) | **DRIFT** | **Aligned:** `prisma/schema.prisma` uses MongoDB with `EscrowLock` lifecycle (`lines 535-574`), `VoteRecord` composite unique `@@unique([disputeId, voterUid])` mapped to `dispute_vote_records` (`lines 598-609`), and `/api/vault/sweep-pending` (`app/api/vault/sweep-pending/route.ts`). `src/src` phantom tree is absent. **Drift:** (a) `docker-compose.yml:6,59-60`, `solohost.json:27-28`, and `Dockerfile:4-5` use DB `bazaar_republic` (host `db` / `127.0.0.1`) vs v2.1 `bzr-db` (`bzr-mongo`); (b) Prisma is `6.19.3`, not `v2.7.2`; (c) 4 optional `@unique` fields remain (`ShieldAccount.pioneerUid:143`, `PioneerNode.username:190`, `PioneerNode.nodeId:198`, `MeshLedger.txSignature:614`) risking MongoDB `E11000` null collisions; (d) `scripts/mesh-backup.bat` is `0` bytes (`M:\BZR_Master_Ledger\DB_Backups` automated `mongodump` is `MISSING`/`UNVERIFIED`); (e) repository hygiene drift: dual root + `src/` tree, orphaned `frontend/app/wallet-security/page.tsx`, empty `healthcheck.sh/` directory, `Dockerfile:4-5` loopback URIs, and `next.config.ts:13-14,29,33` hardcoded LAN IPs / sibling service rewrites. |
| **6** | **Escrow, Security & Auth Hardening** (§6.1–6.3) | **DRIFT** | **Aligned:** `app/api/auth/pi-verify/route.ts` verifies Pi Bearer tokens server-side against `https://api.minepi.com/v2/me` (`lib/solohost-auth.ts:226`); `app/api/escrow/release/route.ts:32-45` blocks client `secretKey`; `app/api/vault/sweep-pending/route.ts:19-37` enforces `SYNC_WORKER_SECRET` / `authorizePosAdmin`; zero `PI_API_KEY` reads exist in client components. **Drift / Critical Gaps:** (a) `setMeshSessionCookie` (`lib/solohost-auth.ts:120-133`) stores unsigned raw UID; (b) `middleware.ts:260-262` bypasses all route guards on non-Mainnet hosts and never checks `[OWNER, MANAGER]` or `x-sync-worker-secret` for `/api/vault/*` or `/api/admin/*`; (c) `pi_access_token` is read/written in `localStorage` across 9 client files; (d) hardcoded secret fallback in `lib/auth-mesh.ts:12`, `lib/tunnel-agent.ts:9`, `app/utils/mesh-adjudicator.ts:113`; (e) 11 server routes/actions ignore `PI_MAINNET_API_KEY`; (f) unauthenticated mutating/minting/payout routes (`/api/network/mint-test`, `/api/network/balance`, `/api/cron/process-payouts`, `/api/mesh-admin/quarantine`, `/api/mesh-ledger/reclaim`, `/api/mesh-transactions/resolve`, `/api/staking/settle-epoch`); (g) live Knox/WebAuthn hardware attestation and RFC-002 multi-sig test execution are `UNVERIFIED` on hardware in this audit. |
| **7** | **Governance, Adjudication & Continuity** (§7.1–7.3) | **PARTIAL** | **Aligned:** 5 `GovernanceChamber` values (`prisma/schema.prisma:25-31`), Tri-State MESH Adjudicator (`lib/governance/meshAdjudicator.ts` — note v2.1 §7.2 cites `constitutionalAdjudicator.ts` which does not exist on disk), 20% chamber cap & immutable Article III constants (`meshAdjudicator.ts:132-150`), two-stage voting (`InternalProposal`, `VoteRecordModel`), `HOLD_AND_MODIFY` (`app/api/governance/proposals/[id]/founder-hold/route.ts`), and `app/api/founder/succession/route.ts` exist. **Gaps:** (a) `app/api/escrow/dispute/route.ts:28-34` falls back to placeholder `FALLBACK_GENESIS_ELDERS` (`genesis_elder_01..05`); (b) duplicate/stub governance routes exist (`app/api/governance/get-proposals/route.ts` returns `[]`; `app/api/governance/weight/route.ts:18-20` uses placeholder `trustScore * 10`); (c) Heir Succession Soroban WASM contract is `MISSING` (no Rust crate in `contracts/`). |
| **8** | **SoloHost DePIN Runtime & Mobile Pi Browser Readiness** (§8.1–8.2) | **PARTIAL** | **Aligned:** Root `docker-compose.yml` has zero `build:` and zero `container_name:`, pulls pinned `v0.2.1` image (`line 23`), sets `pi.ui.primary: "true"` (`line 26`), runs `mongo:6.0 --replSet rs0` (`lines 3,14-16`), and probes `/api/health` (`line 76`). `scripts/bzr-ttl-keeper.ts` + `scripts/ttl-keeper.ts` + `ecosystem.config.cjs` exist. Mobile touch targets (`min-h-11` / `min-h-[44px]`) appear across POS/scan/escrow pages. **Gaps:** (a) `app/api/health/route.ts:211-258` returns HTTP `200` even when `dbStatus === 'DISCONNECTED'` (`status: 'DEGRADED'`), defeating Docker healthcheck; (b) `solohost/docker-compose.yml` & `solohost/config_options.yml` are severely stale vs root manifests; (c) `ecosystem.config.cjs:4` names process `bzr-ttl-sentinel` (v2.1 §8.2 expects `soroban-ttl-sentinel`) and hardcodes Testnet RPC (`lines 17-18`); (d) `docker-compose.yml:28` binds `127.0.0.1:18300:3000` (loopback-only unless SoloHost reverse-proxies LAN traffic); (e) continuous PM2 keeper uptime & S23 Ultra `384x854` visual verification are `UNVERIFIED`. |
| **9** | **Annex A — Gated & Regional Extensions** (§9 A.1–A.3) | **DRIFT** | **A.1 (OUSD / PPP):** `app/components/BazaarVirtualMarketplace.tsx:1402` and `lib/compliance/openStandardGuard.ts` reference dual OUSD/KYC rail checks; `app/api/mesh/wholesale/auto-restock/*` exist. **A.2 (Fiscal E-Invoicing):** `MISSING` — `ElectronicInvoice`, `CreditNote`, and `DynamicReceipt` models do **not** exist in `prisma/schema.prisma`. **A.3 (Protocol 30 Gating):** `DRIFT` — `EXPERIMENTAL_PROTOCOL_30` flag does not exist anywhere in code or env files, and Protocol 30 vault `CAQMHSA6M2LSDJIHDLPCFJMXC2DQNTNZHV6QMWD3IR6FW3FLR4J7EGEV` + `lib/protocol30.ts` + `lib/pqEscrowAuth.ts` are active by default in production manifests and `services/bazaarVaultService.ts`. |
| **10** | **Annex B — Phased Roadmap & Proof-of-Work Ledger** (§10 B.1–B.2) | **UNVERIFIED** | On-chain Testnet transaction receipts (`ee522fec...`, `cc53492f...`, `b7984f98...`, `7d422f1c...`, `c2ed1582...`, `03ddc4d674...`, `cc2a40c2c7...`) and PR #127 / live Canary Node 001–010 telemetry cannot be verified from disk alone (`UNVERIFIED`). Local repo evidence confirms `contracts/bazaar_beacon/src/lib.rs` exists, while all 3 listed Pending Audits (live 3-of-5 Elder E2E without placeholders, sparse/partial index migration for optional `@unique`, physical S23 Knox proof) remain open. |

---

## 3. Task 1 — Repository & Route Inventory

### 3.1 App Router Pages (`app/**/page.tsx` — 89 files + 1 orphaned page outside `app/`)

| Domain | Verified `page.tsx` Paths |
| --- | --- |
| **Root & Auth** (8) | `app/page.tsx`, `app/auth-test/page.tsx`, `app/log-in/page.tsx`, `app/onboarding/page.tsx`, `app/signin/callback/page.tsx`, `app/privacy/page.tsx`, `app/terms/page.tsx`, `app/menu/page.tsx` |
| **Academy** (14) | `app/academy/page.tsx`, `app/academy/dao-architecture/page.tsx`, `app/academy/elders-chat/page.tsx`, `app/academy/module-01/page.tsx`, `app/academy/module-02/page.tsx`, `app/academy/module-03/page.tsx`, `app/academy/module-04/page.tsx`, `app/academy/phase-1/page.tsx`, `app/academy/protocol-forge/page.tsx`, `app/academy/remote-tunnel/page.tsx`, `app/academy/security/page.tsx`, `app/academy/senior-chat/page.tsx`, `app/academy/simulators/page.tsx`, `app/academy/vault/page.tsx` |
| **MESH & Payments** (10) | `app/mesh/page.tsx`, `app/mesh/defi/page.tsx`, `app/mesh/escrow/page.tsx`, `app/mesh/guardian/page.tsx`, `app/mesh/harness/page.tsx`, `app/mesh/node/page.tsx`, `app/mesh/payments/mainnet/page.tsx`, `app/mesh/payments/testnet/page.tsx`, `app/mesh/swap/page.tsx`, `app/mesh-scan/page.tsx` |
| **Governance, DAO & Council** (14) | `app/adjudicator/page.tsx`, `app/adjudicator/queue/page.tsx`, `app/council/page.tsx`, `app/dao/proposals/page.tsx`, `app/founder/page.tsx`, `app/governance/page.tsx`, `app/governance/command-center/page.tsx`, `app/governance/dashboard/page.tsx`, `app/governance/security-circle/page.tsx`, `app/security-circle/page.tsx`, `app/dashboard/assembly/page.tsx`, `app/dashboard/governance/page.tsx`, `app/dashboard/proposals/page.tsx`, `app/dashboard/treasury/page.tsx` |
| **Dashboard & Admin** (7) | `app/admin/mesh-scan/page.tsx`, `app/dashboard/page.tsx`, `app/dashboard/command/page.tsx`, `app/dashboard/marketplace/page.tsx`, `app/dashboard/network/page.tsx`, `app/debug-mesh/page.tsx`, `app/debug-uid/page.tsx` |
| **E-Network & Network** (9) | `app/e-network/adjudicator/page.tsx`, `app/e-network/contract/deploy/page.tsx`, `app/e-network/dashboard/page.tsx`, `app/e-network/directory/page.tsx`, `app/e-network/provider/[id]/page.tsx`, `app/e-network/register/page.tsx`, `app/network/page.tsx`, `app/network/ledger/page.tsx`, `app/registry/page.tsx` |
| **POS, Store & Commerce** (12) | `app/pos/page.tsx`, `app/pos/inventory/page.tsx`, `app/pos/orders/page.tsx`, `app/pos/settings/page.tsx`, `app/pos/shifts/page.tsx`, `app/pos/staff/page.tsx`, `app/store/page.tsx`, `app/checkout/success/page.tsx`, `app/orders/[orderId]/page.tsx`, `app/receipt/[token]/page.tsx`, `app/scan/page.tsx`, `app/launchpad/page.tsx` |
| **Vault, Staking, Citizen & Misc** (15) | `app/alpha-track/page.tsx`, `app/citizen/portal/page.tsx`, `app/consumer/page.tsx`, `app/demo/page.tsx`, `app/integration/configure/page.tsx`, `app/pi-art/page.tsx`, `app/provider/page.tsx`, `app/recovery/page.tsx`, `app/staking/page.tsx`, `app/treasury/page.tsx`, `app/vault/page.tsx`, `app/vault-sync/page.tsx` |
| **Orphaned Outside `app/`** (1) | `frontend/app/wallet-security/page.tsx` (135 lines; unreachable by Next.js App Router, alongside orphaned `frontend/bazaar_elder_voting_portal-v2.tsx`) |

*(Note: 8 + 14 + 10 + 14 + 7 + 9 + 12 + 15 = 89 `app/**/page.tsx` files.)*

### 3.2 App Router API Routes (`app/api/**/route.ts` — 195 files)

| Namespace | Count | Verified `route.ts` Paths |
| --- | :---: | --- |
| `academy/*` | 7 | `forge`, `genesis-upgrade`, `initiate`, `log`, `progress`, `quiz`, `vault` |
| `adjudicator/*`, `admin/*` | 4 | `adjudicator/chat`, `admin/mesh-scan`, `admin/seed`, `admin/slash-distribution` |
| `auth/*`, `pi-auth` | 13 | `auth/route.ts`, `auth/callback`, `auth/challenge`, `auth/challenge/confirm`, `auth/login`, `auth/logout`, `auth/passkey/register`, `auth/passkey/verify`, `auth/pi-verify`, `auth/register`, `auth/session`, `auth/verify`, `pi-auth` |
| `escrow/*`, `vault/*` | 10 | `escrow/create`, `escrow/dispute`, `escrow/dispute/resolve`, `escrow/list`, `escrow/lock`, `escrow/refund`, `escrow/release`, `vault/route.ts`, `vault/log`, `vault/sweep-pending` |
| `payments/*`, `pi/*`, `pi-payment` | 11 | `payments/route.ts`, `payments/a2u`, `payments/a2u/batch`, `payments/a2u/epoch`, `payments/approve`, `payments/complete`, `payments/incomplete`, `pi/a2u`, `pi/approve`, `pi/complete`, `pi-payment` |
| `pos/*`, `store/*`, `receipt/*` | 18 | `pos/auth/logout`, `pos/auth/me`, `pos/auth/pin`, `pos/inventory/adjust`, `pos/inventory/low-stock`, `pos/orders`, `pos/orders/[id]`, `pos/orders/[id]/pay-cash`, `pos/orders/[id]/void`, `pos/products`, `pos/products/[id]`, `pos/settings`, `pos/shifts/close`, `pos/shifts/current`, `pos/shifts/open`, `pos/staff`, `store/catalog`, `receipt/[token]` |
| `governance/*`, `dao/*`, `council/*`, `consensus/*`, `proposals` | 19 | `governance/consensus`, `governance/consensus/[id]`, `governance/get-proposals`, `governance/proposals`, `governance/proposals/[id]`, `governance/proposals/[id]/elder-review`, `governance/proposals/[id]/execute`, `governance/proposals/[id]/founder-hold`, `governance/seed`, `governance/submit-proposal`, `governance/submit-vote`, `governance/veto`, `governance/weight`, `dao/proposals`, `dao/vote`, `council/decisions`, `council/vote`, `consensus/[id]`, `proposals` |
| `mesh/*`, `mesh-*` | 35 | `mesh/copilot`, `mesh/escrow/refund`, `mesh/guardian`, `mesh/health`, `mesh/heartbeat`, `mesh/node-promote`, `mesh/passport-verify`, `mesh/pioneer-vault`, `mesh/register`, `mesh/state`, `mesh/vault/secure-withdraw`, `mesh/verify-settle`, `mesh/watchtower/feed`, `mesh/wholesale/auto-restock`, `mesh/wholesale/auto-restock/confirm`, `mesh-admin/cron-trigger`, `mesh-admin/epoch-sweep`, `mesh-admin/quarantine`, `mesh-consensus`, `mesh-economy`, `mesh-ledger/genesis`, `mesh-ledger/reclaim`, `mesh-network`, `mesh-pool/liquidate`, `mesh-recovery/initiate`, `mesh-scan`, `mesh-scan/audit-10`, `mesh-scan/handshake`, `mesh-scan/mock-oracle`, `mesh-scan/pioneer-data`, `mesh-scan/register-node`, `mesh-scan/test-write`, `mesh-security`, `mesh-seed`, `mesh-staking`, `mesh-telemetry`, `mesh-transactions/resolve`, `mesh-treasury` *(38 total across `mesh/*` [15] + `mesh-*` [23])* |
| `node/*`, `node-telemetry`, `network/*`, `enetwork/*`, `pioneer/*` | 20 | `node/bind`, `node/epoch-payouts`, `node/fleet`, `node/heartbeat`, `node/sync-telemetry`, `node-telemetry`, `network/balance`, `network/ledger`, `network/mint-test`, `network/providers`, `network/seed`, `network/settle`, `enetwork/active-nodes`, `enetwork/diag`, `enetwork/pending-nodes`, `enetwork/provider`, `enetwork/register`, `enetwork/verify`, `pioneer/handshake`, `pioneer/telemetry` |
| `staking/*`, `defi/*`, `treasury/*`, `swap`, `mint`, `redeem`, `faucet/*` | 16 | `staking/claim`, `staking/deposit`, `staking/pool`, `staking/settle-epoch`, `staking/test-escrow-fee`, `staking/unstake`, `defi/vault/stake`, `treasury/route.ts`, `treasury/allocate`, `treasury/burn`, `treasury/simulate`, `treasury/withdrawal`, `swap`, `mint`, `redeem`, `faucet/claim` |
| `founder/*`, `genesis/*`, `passport/*`, `citizen/*`, `health`, `system/misc` | 33 | `founder/account-role`, `founder/succession`, `genesis/invite`, `genesis/mint`, `genesis/pledge`, `genesis-handshake`, `passport`, `passport/demo`, `citizen/passport`, `health`, `runtime-config`, `sandbox-status`, `check-claim`, `claim`, `cron/process-payouts`, `db-test`, `debug/status`, `engage-stasis`, `exit-republic`, `guardian`, `ledger/deposit`, `lift-stasis`, `notifications/operator-alert`, `pledge`, `proxy`, `reclaim`, `register-citizen`, `register-heir`, `registry/sync`, `settlement`, `sorting-hat`, `sync`, `sync-citizen`, `testnet/genesis-reset`, `toggle-defense`, `transaction`, `tunnel`, `update-sync`, `verify-provider` *(39 total)* |

*(Exact count verified via recursive scan of `app/api/**/route.ts`: 195 files.)*

### 3.3 Flagged Stubs, Placeholders, Debug Routes & Unreferenced APIs

1. **Stub / Debug / Mock UI Pages:**
   - `app/debug-mesh/page.tsx:1` (`DebugPage`): Single-line debug stub returning `<h1>MESH ROUTER ACTIVE</h1>`.
   - `app/debug-uid/page.tsx:1-36`: Debug utility exposed in production App Router.
   - `app/auth-test/page.tsx:1-102`: Test utility exposed in production App Router.
   - `app/orders/[orderId]/page.tsx:14` (`OrderTrackingPage`): Hardcodes `consumerWallet = 'GAU5Y5UWUQ5ETIEI5HWVJR7VDMXUETTSKQ4UKOIIGIW6GVIMCR354UJ3'`.
   - `app/mesh/payments/mainnet/page.tsx:38-40` & `app/mesh/payments/testnet/page.tsx:39-41`: Synthesize random `mockAddress` / `0x...` hashes in UI state.
   - `app/citizen/portal/page.tsx:29,60,147`: Uses `handleMockFaucetClaim` mock claim lifecycle.
   - `app/adjudicator/page.tsx:15`: Uses `// Mock Anomaly Data`.
   - `app/alpha-track/page.tsx:148`: Generates `l1TxSignature: 'pi_tx_mock_${Date.now()}'`.
   - Redirect-only pages: `app/dao/proposals/page.tsx:4`, `app/governance/dashboard/page.tsx:4`, `app/log-in/page.tsx:10`.

2. **Stub / Migrating / Bypassed / Placeholder API Routes (22 flagged):**
   - **Legacy Drizzle/Neon `"MIGRATING"` stubs (12 routes):**
     - Return HTTP `200` with `status: "MIGRATING"`: `app/api/exit-republic/route.ts:15`, `app/api/genesis/mint/route.ts:15`, `app/api/genesis/pledge/route.ts:15`, `app/api/mesh-pool/liquidate/route.ts:15`, `app/api/mesh-scan/mock-oracle/route.ts:15`, `app/api/mesh-scan/pioneer-data/route.ts:15`, `app/api/mesh-scan/test-write/route.ts:15`, `app/api/enetwork/verify/route.ts:30`, `app/api/faucet/claim/route.ts:55`.
     - Return HTTP `503` with `status: "MIGRATING"`: `app/api/pioneer/telemetry/route.ts:12-15`, `app/api/pledge/route.ts:12-15`, `app/api/sync/route.ts:10-25`, `app/api/treasury/allocate/route.ts:12-15`, `app/api/treasury/burn/route.ts:12-15`.
   - **Bypassed No-Op stubs (2 routes):** `app/api/defi/vault/stake/route.ts:12-15` (`status: "bypassed"`), `app/api/enetwork/register/route.ts:8-11` (`status: "bypassed"`).
   - **Empty / Hardcoded / Commented-Out Stubs (6 routes):**
     - `app/api/governance/get-proposals/route.ts:3-8` (`GET` always returns `proposals: []`).
     - `app/api/governance/weight/route.ts:18-20` (`calculatedWeight = trustScore * 10` placeholder).
     - `app/api/check-claim/route.ts:13-29` (commented-out Postgres SQL, always returns `404`).
     - `app/api/claim/route.ts:25-27` (logs username and returns `{ success: true }` with no claim execution).
     - `app/api/mesh-recovery/initiate/route.ts:12-19` (no-op comment `// Perform MESH operations here...`, returns `{ success: true }`).
     - `app/api/academy/forge/route.ts:26-33` (uses `mockLedgerLookup`).
   - **Deprecated HTTP 410:** `app/api/auth/login/route.ts:18-20` (`PI_AUTH_ONLY`, intentionally retired).
   - **Legacy Mongoose Routes (3 routes):** `app/api/enetwork/active-nodes/route.ts:3`, `app/api/enetwork/diag/route.ts:4-5`, `app/api/enetwork/provider/route.ts:3,11` (still import Mongoose `@/lib/models/ServiceProvider`; `provider/route.ts:11` falls back to `'GENESIS-ANCHOR'`).

3. **API Routes Missing UI Counterparts (72 of 195 routes unreferenced in `app/`, `components/`, `lib/`, `hooks/`, `services/`, `src/`):**
   - Key unreferenced active/dangerous routes: `/api/network/mint-test`, `/api/network/seed`, `/api/admin/seed`, `/api/governance/seed`, `/api/mesh-transactions/resolve`, `/api/mesh-ledger/reclaim`, `/api/mesh-admin/cron-trigger`, `/api/mesh-admin/epoch-sweep`, `/api/mesh-economy`, `/api/mesh-treasury`, `/api/staking/settle-epoch`, `/api/pi/a2u`, `/api/pi-auth`, `/api/mesh/escrow/refund`, `/api/mesh/vault/secure-withdraw`, `/api/mesh/wholesale/auto-restock/confirm`, `/api/node/bind`, `/api/node/epoch-payouts`, `/api/payments/a2u/epoch`.

### 3.4 Phantom Nested Trees, Directory Hygiene & Local Dev URI Leaks

- **`src/src` Phantom Tree:** **ABSENT** (verified via recursive directory check; zero `dir/dir` nested duplicates found).
- **`crates/` Directory:** **ABSENT**. Rust source lives in `contracts/bazaar_beacon/src/lib.rs` and `backend/src/mesh/treasury.rs` (note: `backend/target/` contains 3,320+ compiled build artifacts including `.exe` / `.pdb` binaries on disk).
- **Structural Hygiene Anomalies:**
  - Dual `src/` (`src/context/`, `src/hooks/`, `src/lib/`, `src/contracts/`) alongside root `app/`, `lib/`, `components/`, `hooks/`, `types/` (`package.json:38` references `file:src/lib/bindings`).
  - Orphaned `frontend/` tree (`frontend/app/wallet-security/page.tsx`, `frontend/bazaar_elder_voting_portal-v2.tsx`).
  - Empty directory named `healthcheck.sh/` (`Mode: d-----`, 0 files) in repo root — likely created accidentally by a Docker bind-mount of a missing script.
  - Zero-byte backup script: `scripts/mesh-backup.bat` (0 bytes).
  - Duplicate stale SoloHost manifest directory: `solohost/docker-compose.yml` & `solohost/config_options.yml` diverge from root manifests.
- **Local Dev URIs & Non-Portable Refs in Production Configs:**
  - `Dockerfile:4-5`: `ENV DATABASE_URL="mongodb://127.0.0.1:27017/bazaar_republic?directConnection=true"` and `ENV MONGODB_URI="mongodb://127.0.0.1:27017/bazaar_republic?directConnection=true"`.
  - `next.config.ts:10-22`: Hardcoded private developer LAN IPs (`192.168.8.108`, `192.168.8.110`) and tunnel wildcards (`*.trycloudflare.com`, `*.loca.lt`) in `allowedDevOrigins`.
  - `next.config.ts:28-34`: `rewrites()` proxies `/apps/ai/:path*` → `http://bzr-openclaw-ai:8000/:path*` and `/apps/jira/:path*` → `http://bzr-atlassian-mcp:19000/:path*` (neither service exists in `docker-compose.yml`).
  - `next.config.ts:56`: CSP `connect-src` allows broad `http:`, `http://localhost:*`, `http://127.0.0.1:*`, and `https://soroban-testnet.stellar.org`.
  - `app/utils/meshConfig.ts:97`: Client SOLOHOST fallback defaults `apiBaseUrl` to `"http://localhost:3000"`.
  - `setup-sovereign-node.ps1:3,13,64`: Hardcodes `C:\Project-Bazaar`, `127.0.0.1:27017:27017`, and `http://localhost:3000`.

---

## 4. Task 2 — Protocol & Tokenomics Drift Scan

### 4.1 Legacy / Contradictory Term Scan (801 Files Across `app/`, `lib/`, `docs/`, `scripts/`, `contracts/`, `backend/`, `src/`, `components/`)

| Term | Match Count (Files) | Verified Locations & Assessment |
| --- | :---: | --- |
| `1mg` | 72 (7) | **LIVE DRIFT:** `app/api/mesh-economy/route.ts:36-47` (`current1mgGoldPriceUSD = currentGoldPricePerOunce / 31103.4768`, mints `mbzrMinted` against 1mg gold). **Opt-in R&D / Archive:** `app/lib/economics/sim/goldPegFeasibility.ts:3,46`, `scripts/sim-mbzr-gold-peg.ts:100,252`, `app/academy/simulators/page.tsx:190,662`, `app/academy/simulators/simLabEngine.ts:7,848`, `docs/TESTNET_GOLD_PEG_FEASIBILITY.md:15,24`, `docs/archive/bazaar_republic_whitepaper_v2_0.md:26`. |
| `gold` (economic) | 54 (6) | **LIVE DRIFT:** `app/api/mesh-economy/route.ts:11,35-40` (`"Dynamic Pi-to-Gold Conversion Active"`), `app/api/mesh-treasury/route.ts:29-39` (`goldReserveAllocationPercent = 0.05`, `"tokenized digital gold vault backing"`). **R&D Archive:** `goldPegFeasibility.ts`, `sim-mbzr-gold-peg.ts`, `simulators/page.tsx`, `docs/TESTNET_GOLD_PEG_FEASIBILITY.md`. |
| `TESTMBZR` / `TEST_mBZR` | 6 (2) | **LIVE DRIFT:** `app/api/cron/process-payouts/route.ts:63,119,151` (`new Asset("TEST_mBZR", sourcePublicKey)`). Retirement notice only in `docs/bazaar_republic_whitepaper_v2_1.md:9,41,102`. |
| `Protocol 20` | 0 (0) | **CLEAN** — zero occurrences. |
| `Protocol 27` | 0 (0) | **CLEAN** — zero occurrences *(note: `app/api/auth/pi-verify/route.ts:123` returns legacy string `container: 'p27.1 testnet2'`, and `app/api/mesh-network/route.ts:8` comments `Protocol 26.1`)*. |
| `Protocol 28` | 51 (34) | Referenced as baseline in `docs/bazaar_republic_whitepaper_v2_1.md`, `app/utils/meshConfig.ts:10` (`PROTOCOL_HORIZON = "28"`), `prisma/schema.prisma:225,372` (`protocol @default("28")`), UI labels, and scripts — **contradicted** by default Protocol 30 vault pointer in `lib/soroban-config.ts:9-11`, `docker-compose.yml:67-68`, `services/bazaarVaultService.ts:136`. |
| `Protocol 30` / `EXPERIMENTAL_PROTOCOL_30` | 39 (18) / 0 in code | **CRITICAL DRIFT:** Protocol 30 ("Bell") vault `CAQMHSA6M2LSDJIHDLPCFJMXC2DQNTNZHV6QMWD3IR6FW3FLR4J7EGEV` and `lib/protocol30.ts` are **active by default** in `lib/soroban-config.ts:9-11`, `services/bazaarVaultService.ts:17-23,136`, `app/api/escrow/lock/route.ts:619`, `app/api/escrow/refund/route.ts:19`, `app/api/escrow/dispute/resolve/route.ts:11`, `app/api/vault/route.ts:14`, `app/api/mesh/verify-settle/route.ts:138`, `scripts/ttl-keeper.ts:3`, `docker-compose.yml:67-68`, `solohost.json:26`, `Dockerfile:14-15`. Zero references to `EXPERIMENTAL_PROTOCOL_30` exist outside `docs/bazaar_republic_whitepaper_v2_1.md:42,218`. |
| `OUSD` | 6 (3) | `app/components/BazaarVirtualMarketplace.tsx:1402` (gated UI copy), `docs/bazaar_republic_whitepaper_v2_1.md:211-223`, `docs/archive/bazaar_republic_whitepaper_v2_0.md:54,129`. Cleanly scoped to Annex A. |
| `RepublicHeirSuccession.sol` | 2 (2) | Only referenced in `docs/bazaar_republic_whitepaper_v2_1.md:77,200`; zero `.sol` files on disk. |
| `RepublicPassportGate.sol` | 1 (1) | Only referenced in `docs/bazaar_republic_whitepaper_v2_1.md:77`; zero `.sol` files on disk. |
| `1:1` peg claims | 1 live UI (4 total) | **LIVE UI DRIFT:** `app/components/TreasuryMonitor.tsx:74` renders `"Protocol-Owned Liquidity (1:1 Peg)"`. Remaining hits in `docs/bazaar_republic_whitepaper_v2_1.md:41,236,248` are retirement notices. |

### 4.2 Tokenomics Constants & Invariant Cross-Check

> **Path Note:** The requested path `app/lib/economics/tokenomics/liquidityPoolMath.ts` does **not** exist on disk. The actual module is `app/lib/economics/liquidityPoolMath.ts`, imported by `app/lib/economics/tokenomics/invariants.ts:17` and `app/lib/economics/tokenomics/schema.ts:22`.

| Whitepaper v2.1 Invariant | Spec Value | Codebase Value & Location | Status |
| --- | --- | --- | :---: |
| Fixed Utility Peg | `1 Pi = 1,000 mBZR` (`1 mBZR = 10,000` stroops) | `PEG_MBZR_PER_PI = 1_000n`, `PI_STROOPS_PER_MBZR = 10_000n` (`app/lib/economics/liquidityPoolMath.ts:14-15`) | **ALIGNED** |
| Subunit Precision | `10^7` stroops / subunits | `STROOPS_PER_PI = 10_000_000n`, `SUBUNITS_PER_MBZR = 10_000_000n` (`liquidityPoolMath.ts:12-13`) | **ALIGNED** |
| Hard Supply Cap | `1,000,000,000 mBZR` (`10^16` subunits / `10^13` stroops) | `MAX_SUPPLY = 1_000_000_000`, `MAX_SUPPLY_MBZR_SUBUNITS = 10^16`, `MAX_SUPPLY_PI_STROOPS = 10^13` (`tokenomics/schema.ts:27-36`; enforced in `invariants.ts:219-252,304-358,400-407`) | **ALIGNED** |
| Solvency Floor | `CR >= 1.0` (`AUTO -> MANUAL` halt on `< 1.0`) | `MIN_COLLATERAL_RATIO_BPS = 10_000n` (`schema.ts:39`); `evaluateCollateralBacking` (`invariants.ts:258-301`) & `clampParameterValue` mint halt (`invariants.ts:498-506`). **Gap:** `app/api/redeem/route.ts` and `app/api/mint/route.ts` bypass `invariants.ts` and never check vault `CR >= 1.0` or 1B global cap. | **PARTIAL** |
| AMM Swap Fee & Split | `0.30%` (`30 bps`), `70%` SoloHost / `30%` POL | `SWAP_FEE_BPS = 30n`, `STAKER_SHARE_BPS = 7_000n`, `POL_SHARE_BPS = 3_000n` (`liquidityPoolMath.ts:22-24`; `computeSwapAndFeeSplit:204-248`). | **ALIGNED** |
| Melt Exit Tariff | `0.50%` (`50 bps`: `35 bps` SoloHost/LP + `15 bps` DAO); `FEE_FREE_SANDBOX=true` exemption | `MELT_TARIFF_BPS = 50n` (`liquidityPoolMath.ts:25`, `computeMeltExit:251-270`, 70/30 split = 35/15 bps in `computeEpochFeePoolSplit:325-349`). **Drift:** Live `app/api/redeem/route.ts:37,82-91` ignores `MELT_TARIFF_BPS`, uses float math, and accepts client-supplied `tierBasePenalty ?? 0` (allowing 0% exit tariff). `FEE_FREE_SANDBOX` is unimplemented. | **DRIFT** |
| Uptime Shield & Floor | `>= 92%` Shield, `90%` floor (`< 90%` `QUARANTINED`, 0 yield) | `TARGET_UPTIME_SHIELD_PCT = 92` (`liquidityPoolMath.ts:28`) **ALIGNED**; **`MIN_UPTIME_THRESHOLD_PCT = 85`** (`liquidityPoolMath.ts:27,291-300`) and `LiquidityPoolConfig.minUptimeShieldPct @default(85)` (`prisma/schema.prisma:860`) **DRIFT** from v2.1 §8.1 `90%` floor (grants pro-rata yield between `85%` and `89.9%`). | **DRIFT** |

---

## 5. Task 3 — Auth, Payment & Escrow Flow Trace

### 5.1 End-to-End Flow Trace

1. **Client Authentication (`Pi.authenticate`):**
   - Invoked across 14+ client entry points (`app/components/mesh/PiAuthBridge.tsx:71`, `components/auth/BazaarGate.tsx:52`, `app/utils/safePi.ts:126`, `app/onboarding/page.tsx:83`, `lib/wallet/drivers/piNetworkDriver.ts:27`, etc.).
   - **Defect:** `PiAuthBridge.tsx:103`, `app/context/AuthContext.tsx:163,364`, and `components/founder/FounderAccountSettingsCard.tsx:78` persist the Pi OAuth bearer token into `window.localStorage.setItem("pi_access_token", ...)`, and 6 additional client files read it via `window.localStorage.getItem("pi_access_token")`:
     - `app/academy/vault/page.tsx:65`
     - `app/components/AssetFreezeLock.tsx:67`
     - `app/components/dashboard/HeirSuccessionPanel.tsx:55`
     - `app/mesh/guardian/page.tsx:142`
     - `components/academy/GenesisTesterResetCard.tsx:89`
     - `components/vault/EscrowCard.tsx:262`
     - *(Violates v2.1 §6.3 Appendix: "Block client-side Pi API key usage, unsanctioned token storage.")*
2. **Server Verification (`/api/auth/pi-verify`):**
   - `app/api/auth/pi-verify/route.ts:33-38` calls `validateToken(..., kind: 'PI_OAUTH_BEARER')` which verifies directly against `https://api.minepi.com/v2/me` (`lib/solohost-auth.ts:226`) and enforces node standing (`syncAndEnforcePioneerStanding`, line 84).
   - Attaches signed `bzr_passport` cookie (`attachPassportCookie`, lines 143-159) AND **unsigned** `mesh_session` cookie (`setMeshSessionCookie`, line 140 → `lib/solohost-auth.ts:126` sets raw `verifiedUid` with no HMAC!).
3. **Middleware & Passport Verification (`middleware.ts` & `lib/auth/founderPassport.ts`):**
   - **Cookie Secret Chain Alignment:** `middleware.ts:113-121` and `lib/auth/founderPassport.ts:19-29` share identical fail-closed precedence: `PASSPORT_COOKIE_SECRET || PI_MAINNET_API_KEY || PI_TESTNET_API_KEY || PI_NETWORK_API_KEY || PI_API_KEY || STAFF_SESSION_SECRET`.
   - **Critical Gaps:**
     - `middleware.ts:260-262`: `if (!isMainnet) { return NextResponse.next(); }` — **all** non-Mainnet hosts (including SoloHost/Testnet) bypass passport enforcement entirely!
     - `middleware.ts` does **not** enforce `[OWNER, MANAGER]` role or `x-sync-worker-secret` on `/api/vault/*` or `/api/admin/*` as mandated by v2.1 §6.3.
     - `lib/mainnetListingGuard.ts:9-14` (`LOCKED_DEV_SEED_PREFIXES`) only locks 4 routes (`/api/mesh-seed`, `/api/staking/test-escrow-fee`, `/api/db-test`, `/api/faucet/claim`), leaving `/api/network/mint-test`, `/api/network/balance`, `/api/network/seed`, `/api/admin/seed`, `/api/governance/seed`, and `/api/cron/process-payouts` unguarded in production.
     - **Hardcoded/Fallback Secret Drift in Other Modules:**
       - `lib/auth-mesh.ts:12`: `JWT_SECRET || "fallback_mesh_vault_secret_key_92_uptime"`.
       - `lib/tunnel-agent.ts:9`: `process.env.PI_API_KEY || "MESH_VAULT_KEY_ALPHA"`.
       - `app/utils/mesh-adjudicator.ts:113`: `process.env.PI_API_KEY || '26.1.0_fallback_salt'`.
       - `lib/pos/staff-auth.ts:44-52`: Uses runtime-derived fallback key when `STAFF_SESSION_SECRET` is unset or `<16` chars.
4. **Incomplete Payment Recovery & Approve/Complete:**
   - **Canonical Flow (`app/api/payments/incomplete|approve|complete/route.ts`):** Uses `getMeshServerEnv()` (`lib/pi/paymentEnv.ts:95-103`) which properly isolates `PI_MAINNET_API_KEY` on Mainnet (no fallback to `PI_API_KEY`), asserts payment network (`fetchAndAssertPiPaymentNetwork`), checks node standing (`checkPioneerPaymentStanding`), calls Pi Platform API, and persists via `settleConfirmedPiPayment`.
   - **Gaps:**
     - None of `/api/payments/incomplete`, `/api/payments/approve`, or `/api/payments/complete` verify caller identity/session before calling Pi Platform API.
     - **Duplicate Payment Pipeline:** `app/api/pi/approve/route.ts` (skips `checkPioneerPaymentStanding`) and `app/api/pi/complete/route.ts` (writes `ledgerLog` + increments `stakedPi` directly instead of `settleConfirmedPiPayment`) run in parallel with `/api/payments/*`.
     - **Missing `PI_MAINNET_API_KEY` Handling (11 server routes/actions read ONLY `process.env.PI_API_KEY`):**
       `app/api/pi/a2u/route.ts:15`, `app/api/pi-payment/route.ts:36`, `app/api/payments/a2u/batch/route.ts:31`, `app/api/mesh-transactions/resolve/route.ts:16`, `app/api/mesh-scan/handshake/route.ts:12,27,47`, `app/api/cron/process-payouts/route.ts:100`, `app/api/notifications/operator-alert/route.ts:57`, `app/actions/paymentActions.ts:16,52`, `app/actions/mintAssets.ts:19`, `app/actions/syncBridge.ts:11`, `app/actions/enetworkActions.ts:76`.
     - **Client-Side `PI_API_KEY` Usage:** **CLEAN** — zero `process.env.PI_API_KEY` reads in `"use client"` files (only documentation prose in `app/academy/remote-tunnel/page.tsx:88`).
5. **Escrow Lock / Release / Dispute / Sweep:**
   - `app/api/escrow/create|lock|release|refund|dispute|dispute/resolve/route.ts` and `app/api/vault/route.ts` enforce `verifyEscrowCaller` / `verifyEscrowCallerOrWorker` (`lib/escrow/escrowAuth.ts:111-250`) and reject raw `secretKey` in request bodies (`release/route.ts:32-45`).
   - **Gaps:**
     - In non-production (`NODE_ENV !== "production"`), `lib/escrow/escrowAuth.ts:230-235` trusts the unsigned `mesh_session` cookie UID directly.
     - `services/bazaarVaultService.ts:35-44` resolves contract/RPC/passphrase at module import time via `lib/soroban-config.ts`, binding all escrow operations to the Protocol 30 vault `CAQMHSA6...` and Testnet-biased RPC resolution.
     - `app/api/escrow/dispute/route.ts:28-34` falls back to synthetic `FALLBACK_GENESIS_ELDERS` (`genesis_elder_01..05`).
     - `app/api/vault/sweep-pending/route.ts:19-37` properly enforces `verifySyncWorkerSecret` or `authorizePosAdmin`, and `lib/pos/reconnect-worker.ts:34-43` defaults sweep interval to `60_000ms` (`POS_SYNC_INTERVAL_MS`, vs v2.1 §5.3 `300s`).

### 5.2 Soroban RPC & Network Passphrase Mainnet Override Analysis

**Question:** Can `NEXT_PUBLIC_SOROBAN_RPC_URL` or `NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE` unintentionally override Mainnet Pi RPC settings?

**Answer: YES — verified across 6 active code paths:**

| Location | Behavior | Can Override Mainnet? |
| --- | --- | :---: |
| `lib/pi/paymentEnv.ts:113-132` (`getMeshServerEnv`) | On `mainnet`, reads ONLY `MAINNET_SOROBAN_RPC_URL \|\| "https://api.mainnet.minepi.com"` and `MAINNET_NETWORK_PASSPHRASE \|\| "Pi Mainnet"`. | **NO (Safe)** |
| `app/context/AuthContext.tsx:531-540` | Reads `NEXT_PUBLIC_SOROBAN_RPC_URL \|\| NEXT_PUBLIC_PI_RPC_URL \|\| "https://rpc.testnet.minepi.com"` and `NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE \|\| NEXT_PUBLIC_PI_NETWORK_PASSPHRASE \|\| "Pi Testnet"` with **first priority** and zero Mainnet check. | **YES (Critical)** |
| `lib/soroban-config.ts:50-87` (`resolveSorobanRpcUrl`, `resolveNetworkPassphrase`) — imported by `services/bazaarVaultService.ts:39-43` & `lib/mesh/constants.ts:29-31` | Never reads `MAINNET_SOROBAN_RPC_URL` or `MAINNET_NETWORK_PASSPHRASE`. Falls through to `NEXT_PUBLIC_SOROBAN_RPC_URL` / `NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE` and defaults to **Pi Testnet**. | **YES (Critical)** |
| `Dockerfile:10,13-22` + `app/api/runtime-config/route.ts:85-123` | `Dockerfile` bakes `NEXT_PUBLIC_PI_SANDBOX=true` and `NEXT_PUBLIC_SOROBAN_RPC_URL=https://rpc.testnet.minepi.com` at image build time; `/api/runtime-config` does **not** return `piSandbox`, `sorobanRpcUrl`, or `networkPassphrase`, so runtime `.env` switches via `config_options.yml` cannot override client bundles. | **YES (Critical)** |
| `app/api/verify-provider/route.ts:17-23` & `app/api/mesh-scan/route.ts:6` | Directly reads `SOROBAN_RPC_URL \|\| NEXT_PUBLIC_SOROBAN_RPC_URL` (`mesh-scan` falls back to `https://soroban-testnet.stellar.org`). | **YES** |
| `app/hooks/useUnbounding.ts:9` & `hooks/useUnbonding.ts:9` | `NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE \|\| 'Standalone Network ; February 2017'`. | **YES** |
| `app/utils/meshConfig.ts:121-135` | On `MAINNET`, defaults `sorobanRpcUrl` to `https://mainnet.sorobanrpc.com` and `stellarPassphrase` to `"Public Global Stellar Network ; July 2015"` (public Stellar, not Pi Mainnet). | **YES (Wrong Network)** |

### 5.3 Environment File Key Presence (Booleans Only — Zero Secret Values Read/Printed)

| Env Variable | `.env` (defined / non-empty) | `.env.local` (defined / non-empty) | Audit Note |
| --- | :---: | :---: | --- |
| `DATABASE_URL` / `MONGODB_URI` | `true` / `true` | `true` / `true` | Present in both. |
| `PI_MAINNET_API_KEY` | `true` / `true` | `true` / `true` | Present; used as fallback HMAC secret because `PASSPORT_COOKIE_SECRET` is unset. |
| `PI_TESTNET_API_KEY` | `false` / `false` | `true` / `true` | Missing from `.env`. |
| `PI_API_KEY` | `false` / `false` | `true` / `true` | Missing from `.env`. |
| `PASSPORT_COOKIE_SECRET` | `false` / `false` | `false` / `false` | **Unset** — triggers fallback to `PI_MAINNET_API_KEY`. |
| `STAFF_SESSION_SECRET` | `false` / `false` | `false` / `false` | **Unset** — triggers runtime fallback in `lib/pos/staff-auth.ts:52`. |
| `SYNC_WORKER_SECRET` | `false` / `false` | `false` / `false` | **Unset** — blocks server-to-server worker auth for `/api/vault/sweep-pending`. |
| `ADMIN_SECRET` | `true` / `true` | `false` / `false` | Present in `.env` only. |
| `OPERATOR_STELLAR_SECRET` / `STELLAR_DEPLOYER_SECRET` / `STELLAR_VAULT_SEED` / `KEEPER_SIGNER_SECRET` | `false` / `false` | `true` / `true` | All 4 present in `.env.local` only. |
| `NEXT_PUBLIC_SOROBAN_RPC_URL` | `true` / `true` | `true` / `true` | **Present while `MAINNET_SOROBAN_RPC_URL` is `false`** (override hazard). |
| `NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE` | `false` / `false` | `true` / `true` | Present in `.env.local` while `MAINNET_NETWORK_PASSPHRASE` is `false`. |
| `MAINNET_SOROBAN_RPC_URL` / `MAINNET_NETWORK_PASSPHRASE` | `false` / `false` | `false` / `false` | Unset in both files. |
| `EXPERIMENTAL_PROTOCOL_30` / `FEE_FREE_SANDBOX` | `false` / `false` | `false` / `false` | Unset and unimplemented in code. |
| `JWT_SECRET` / `MESH_SESSION_SECRET` / `FOUNDER_PI_UID` | `false` / `false` | `false` / `false` | Unset — triggers hardcoded fallback in `lib/auth-mesh.ts:12` and `DEFAULT_FOUNDER_UID` in `founderPassport.ts:6`. |

*`docker-compose.override.yml` presence check: `exists=true`, `line_count=5`, `has_build_directive=false`, `has_container_name=false`, `has_ports=false`, `has_environment=true`.*

---

## 6. Task 4 — Database & SoloHost Manifest Parity

### 6.1 Prisma Schema (`prisma/schema.prisma`, 1,182 lines)

- **Provider & Version:** `datasource db { provider = "mongodb" }` (`lines 8-11`), Prisma `6.19.3` (`package.json:31,75`), header comment `// @bazaar-version: v0.2.0 | governance-ref: GOV-008` (`line 1`). Contradicts v2.1 §1.1/§5.1 `v2.7.2` spec.
- **Domain Coverage:** All 4 v2.1 §5.1 domains are modeled (`PioneerNode`, `SoloHostOperator`, `SoloHostNode`, `PasskeyCredential`, `ShieldAccount`, `EscrowLock`, `DisputeRecord`, `VoteRecord`, `MeshLedger`, `InternalProposal`, `VoteRecordModel`, `LiquidityPoolConfig`, `EpochRewardLedger`, `StakePosition`, `StoreConfig`, `StaffMember`, `Product`, `StockMovement`, `PosShift`, `PosOrder`, `PosSettlementBatch`).
- **Composite Uniqueness:** `VoteRecord` (`lines 598-609`) enforces `@@unique([disputeId, voterUid])` on `@@map("dispute_vote_records")` — **ALIGNED** with v2.1 §5.3.
- **MongoDB Optional `@unique` E11000 Collision Risks (4 fields):**
  - `ShieldAccount.pioneerUid String? @unique` (`prisma/schema.prisma:143`)
  - `PioneerNode.username String? @unique` (`prisma/schema.prisma:190`)
  - `PioneerNode.nodeId String? @unique` (`prisma/schema.prisma:198`)
  - `MeshLedger.txSignature String? @unique` (`prisma/schema.prisma:614`)
- **Schema Constant Drift:** `LiquidityPoolConfig.minUptimeShieldPct Float @default(85)` (`line 860`) conflicts with v2.1 §8.1 `90%` floor.
- **Missing Annex A.2 Models:** `ElectronicInvoice`, `CreditNote`, and `DynamicReceipt` are absent from `prisma/schema.prisma`.

### 6.2 SoloHost Manifests (`docker-compose.yml`, `config_options.yml`, `solohost.json`) & `/api/health`

| Check | Root `docker-compose.yml` | `config_options.yml` | `solohost.json` | Stale `solohost/docker-compose.yml` | Verdict |
| --- | --- | --- | --- | --- | :---: |
| Zero `build:` directives | **PASS** (uses `image: docker.io/pinoyq8/bazaar-republic-alpha:v0.2.1`, line 23) | N/A | **PASS** (`v0.2.1`, line 11) | Uses `:latest` + `pull_policy: always` (`lines 28-29`) | **PASS (root) / DRIFT (`solohost/`)** |
| Zero hardcoded `container_name:` | **PASS** (0 occurrences) | N/A | N/A | **PASS** (0 occurrences) | **PASS** |
| `pi.ui.primary: "true"` label | **PASS** (`line 26`) | N/A | N/A | **PASS** (`line 32`) | **PASS** |
| MongoDB `rs0` replica set & volume | `mongo:6.0 --replSet rs0` + `rs.initiate` (`lines 3,8,14-16`) | N/A | `replicaSet=rs0` (`lines 27-28`) | Same (`lines 6,17-19`) | **PASS** |
| Database name vs v2.1 `bzr-db` (`bzr-mongo`) | `bazaar_republic` on host `db` (`lines 6,59-60`) | N/A | `bazaar_republic` on `db` (`lines 27-28`) | `bazaar_republic` on `db` (`lines 9,62-63`) | **DRIFT** |
| Vault contract vs v2.1 Protocol 28 baseline | Hardcodes Protocol 30 `CAQMHSA6...` (`lines 67-68`) | Omitted | Hardcodes `CAQMHSA6...` (`line 26`) | Hardcodes `CAQMHSA6...` (`lines 68-69`) | **DRIFT** |
| Mainnet / Testnet env parity | Parameterizes `NEXT_PUBLIC_PI_SANDBOX`, `PI_MAINNET_API_KEY`, `MAINNET_SOROBAN_RPC_URL` (`lines 35,49-50,65-66`) | Explicit `true`/`false` selector with `set:` blocks (`lines 16-40`) & `PI_MAINNET_API_KEY` (`lines 127-135`) | Hardcodes `NEXT_PUBLIC_PI_SANDBOX: "true"` (`line 22`) | Hardcodes `NEXT_PUBLIC_PI_SANDBOX=true`, omits `PI_MAINNET_API_KEY` (`lines 39,55`) | **PARTIAL** |
| `/api/health` readiness | Probes `http://localhost:3000/api/health` (`line 76`) | N/A | Port `3000` (`line 13`) | Probes `/api/health` (`line 77`) | **DRIFT** — `app/api/health/route.ts:211-258` returns HTTP `200` even when `database: 'DISCONNECTED'` (`status: 'DEGRADED'`), so `r.ok` is always `true`! |

---

## 7. Prioritized Remediation Plan (P0 / P1 / P2)

### P0 — Beta-Blocking (Security, Solvency & Spec-Breaking Faults)

| ID | Issue & Target Files | Required Remediation | Verification Command |
| :---: | --- | --- | --- |
| **P0-1** | **Unauthenticated Mint / Payout / Ledger Mutation Routes:** `app/api/network/mint-test/route.ts`, `app/api/network/balance/route.ts`, `app/api/cron/process-payouts/route.ts`, `app/api/mesh-admin/quarantine/route.ts`, `app/api/mesh-ledger/reclaim/route.ts`, `app/api/mesh-transactions/resolve/route.ts`, `app/api/staking/settle-epoch/route.ts`, `app/api/admin/seed/route.ts`, `app/api/governance/seed/route.ts`, `app/api/network/seed/route.ts`, `lib/mainnetListingGuard.ts` | Delete or gate all dev/seed/test routes behind `verifyWorkerOrHmacRequest` + non-production checks; remove `TEST_mBZR` and public Stellar Horizon from `app/api/cron/process-payouts/route.ts` and require `SYNC_WORKER_SECRET`; enforce `verifyWorkerOrHmacRequest` or founder/admin passport on `quarantine`, `reclaim`, `resolve`, and `settle-epoch`. | `pwsh -File ./scripts/run-api-guard-suite.ps1` + unauthenticated `curl -i` checks returning `401`/`403`/`410` on every listed route. |
| **P0-2** | **Unsigned `mesh_session` Cookie & Middleware Bypass:** `lib/solohost-auth.ts:120-133,180-197`, `middleware.ts:260-262`, `lib/auth-mesh.ts:12`, `lib/escrow/escrowAuth.ts:230-235` | HMAC-sign `mesh_session` with a dedicated secret (fail-closed, zero fallback); remove hardcoded `"fallback_mesh_vault_secret_key_92_uptime"` in `lib/auth-mesh.ts:12`, `"MESH_VAULT_KEY_ALPHA"` in `lib/tunnel-agent.ts:9`, and `'26.1.0_fallback_salt'` in `app/utils/mesh-adjudicator.ts:113`; enforce `[OWNER, MANAGER]` or `x-sync-worker-secret` on `/api/vault/*` and `/api/admin/*` in `middleware.ts` across ALL hosts (not just Mainnet). | `Select-String -Path lib\auth-mesh.ts,lib\tunnel-agent.ts,app\utils\mesh-adjudicator.ts -Pattern 'fallback_mesh|MESH_VAULT_KEY_ALPHA|26\.1\.0_fallback'` returns 0 matches; forged `mesh_session` cookie returns `401`. |
| **P0-3** | **Unsanctioned `localStorage` Storage of `pi_access_token`:** `app/context/AuthContext.tsx:163,331,364,371`, `app/components/mesh/PiAuthBridge.tsx:103`, `components/founder/FounderAccountSettingsCard.tsx:78`, `app/academy/vault/page.tsx:65`, `app/components/AssetFreezeLock.tsx:67`, `app/components/dashboard/HeirSuccessionPanel.tsx:55`, `app/mesh/guardian/page.tsx:142`, `components/academy/GenesisTesterResetCard.tsx:89`, `components/vault/EscrowCard.tsx:262` | Remove all `localStorage.setItem/getItem("pi_access_token")` calls; hold Pi access tokens strictly in React memory or rely on signed `HttpOnly` session/passport cookies validated server-side. | `Select-String -Path app,components -Recurse -Pattern 'localStorage\.(get|set)Item\(["'\'']pi_access_token'` returns 0 matches. |
| **P0-4** | **Protocol 30 Active by Default Without Feature Flag:** `lib/soroban-config.ts:9-19`, `services/bazaarVaultService.ts:17-23,136`, `docker-compose.yml:67-69`, `solohost.json:26`, `Dockerfile:14-15` | Implement `EXPERIMENTAL_PROTOCOL_30` (default `false`); default `CANONICAL_VAULT_CONTRACT_ID` to Protocol 28 baseline `CBM5SVJHLHNAEUR4GA3IV5KZFPCCMGTZGMAJUNURUQIEFPTKZLKXQ3RY`, and only resolve `CAQMHSA6M2LSDJIHDLPCFJMXC2DQNTNZHV6QMWD3IR6FW3FLR4J7EGEV` / ML-DSA-65 / CAP-0084 when `EXPERIMENTAL_PROTOCOL_30 === "true"` (or reconcile v2.1 spec if Protocol 30 is intentionally promoted). | `npx tsx scripts/test-vault-audit-suite.ts` with `EXPERIMENTAL_PROTOCOL_30=false` asserts vault equals `CBM5SVJ...`. |
| **P0-5** | **Bypassable Melt Exit Tariff & Active `1mg` Gold Peg Routes:** `app/api/redeem/route.ts:37,82-91`, `app/api/mint/route.ts`, `app/api/mesh-economy/route.ts:32-47`, `app/api/mesh-treasury/route.ts:29-42`, `app/components/TreasuryMonitor.tsx:74` | Enforce server-side `computeMeltExit` (`50 bps`, gated by `FEE_FREE_SANDBOX=true` only in non-prod) and `evaluateHardInvariants` (`CR >= 1.0`, `1B` cap) + authenticated caller verification in `/api/redeem` and `/api/mint`; decommission/delete `/api/mesh-economy` and `/api/mesh-treasury` gold-peg endpoints; replace `"1:1 Peg"` in `TreasuryMonitor.tsx:74` with `"1:1,000 Peg"`. | `npx tsx scripts/verify-dynamic-tokenomics.ts` + HTTP `400`/`403` when submitting `tierBasePenalty: 0` on `/api/redeem` without `FEE_FREE_SANDBOX=true`. |
| **P0-6** | **`/api/health` Returns HTTP 200 on Disconnected DB:** `app/api/health/route.ts:211-258` | Return HTTP `503` when `dbStatus !== 'CONNECTED'` so Docker `healthcheck` (`docker-compose.yml:76`) accurately marks unhealthy containers. | Stop MongoDB container and run `curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:18300/api/health` → expects `503`. |

### P1 — Pre-Canary (SoloHost Parity, Schema Hardening & Hygiene)

| ID | Issue & Target Files | Required Remediation | Verification Command |
| :---: | --- | --- | --- |
| **P1-1** | **Uptime Floor Drift (`85%` vs `90%`):** `app/lib/economics/liquidityPoolMath.ts:27,291-300`, `prisma/schema.prisma:860` | Update `MIN_UPTIME_THRESHOLD_PCT` and `LiquidityPoolConfig.minUptimeShieldPct` default from `85` to `90` to match v2.1 §8.1 (`< 90%` `QUARANTINED`, 0 yield), keeping `85%` solely as the Article V constitutional lower bound in `lib/governance/meshAdjudicator.ts`. | `npx tsx scripts/verify-genesis-pool-tokenomics.ts` asserting `computeUptimeActivityMultiplierBps(89.9) === 0n` and `computeUptimeActivityMultiplierBps(92) === 10_000n`. |
| **P1-2** | **MongoDB Optional `@unique` Null-Collision Indexes:** `prisma/schema.prisma:143,190,198,614` | Migrate `ShieldAccount.pioneerUid`, `PioneerNode.username`, `PioneerNode.nodeId`, and `MeshLedger.txSignature` to MongoDB partial unique indexes (`partialFilterExpression: { $type: "string" }`) or remove `@unique` and enforce uniqueness on non-null values in application transactions. | `npx prisma validate` + MongoDB `db.PioneerNode.getIndexes()` confirming partial filter expressions and zero `E11000` on two null-`nodeId` inserts. |
| **P1-3** | **SoloHost Manifest & Runtime Config Parity:** `solohost/docker-compose.yml`, `solohost/config_options.yml`, `Dockerfile:4-5,10-22`, `app/api/runtime-config/route.ts`, `docker-compose.yml:6,59-60`, `solohost.json:27-28` | Remove or auto-sync duplicate `solohost/docker-compose.yml` & `solohost/config_options.yml` with root; strip `127.0.0.1:27017` `ENV` defaults from `Dockerfile:4-5`; expose `piSandbox`, `sorobanRpcUrl`, and `networkPassphrase` from `GET /api/runtime-config` so clients do not read baked build-time Testnet `NEXT_PUBLIC_*` vars; reconcile DB name (`bazaar_republic` vs `bzr-db`) between manifests and Whitepaper v2.1. | `python solohost/scripts/validate.py` + `docker compose config` confirming zero `build:` / `container_name:` and runtime `/api/runtime-config` returning Mainnet fields when `NEXT_PUBLIC_PI_SANDBOX=false`. |
| **P1-4** | **Placeholder Elder IDs, Duplicate Payment Routes & Dead Stubs:** `app/api/escrow/dispute/route.ts:28-34`, `app/api/pi/approve/route.ts`, `app/api/pi/complete/route.ts`, `app/orders/[orderId]/page.tsx:14`, `app/debug-mesh/page.tsx`, `app/debug-uid/page.tsx`, 14 `MIGRATING` API routes, 3 Mongoose `enetwork/*` routes | Fail closed on `/api/escrow/dispute` when fewer than 5 real non-quarantined Genesis Elders exist in `bzr-db`; consolidate `/api/pi/approve\|complete` onto `/api/payments/approve\|complete`; remove hardcoded wallet in `app/orders/[orderId]/page.tsx:14`, debug pages, Mongoose routes, and 14 `MIGRATING` stubs. | `npm run typecheck && npm run build` + `Select-String -Path app\api -Recurse -Pattern 'MIGRATING|FALLBACK_GENESIS_ELDERS'` returns 0 matches. |
| **P1-5** | **Repo Hygiene, Backup Script & Security Audit Coverage:** `scripts/mesh-backup.bat` (0 bytes), `healthcheck.sh/` (empty dir), `frontend/`, `ecosystem.config.cjs:4`, `next.config.ts:13-14,28-34`, `scripts/audit-payments.mjs`, `scripts/audit-escrow-staking.mjs`, `package.json:29-30,42,50,60-61,72-73` | Implement and verify scheduled `mongodump` backup script; delete empty `healthcheck.sh/` directory and archive/remove orphaned `frontend/` and `backend/target/` build artifacts; rename PM2 app in `ecosystem.config.cjs:4` to `soroban-ttl-sentinel` (or update v2.1 §8.2); remove developer LAN IPs (`192.168.8.108/110`) and unused sibling rewrites from `next.config.ts`; expand `audit-payments.mjs` & `audit-escrow-staking.mjs` to scan all `app/api/**` and `components/**`; prune unused `drizzle-orm`, `mongoose`, `hardhat`, `ethers`, `@prisma/adapter-pg|neon` packages; reconcile Whitepaper v2.1 Prisma version (`v2.7.2` → `v6.19.3`) and SemVer (`package.json` `0.2.1` vs `v2.1.0-alpha`). | `npm run audit:security && npm run typecheck` + `Test-Path healthcheck.sh` returns `False` + non-zero `mongodump` dry-run verification. |

### P2 — Mainnet & Protocol 30 Readiness

| ID | Issue & Target Files | Required Remediation | Verification Command |
| :---: | --- | --- | --- |
| **P2-1** | **Unintentional Mainnet RPC/Passphrase Overrides:** `app/context/AuthContext.tsx:531-540`, `lib/soroban-config.ts:50-87`, `app/utils/meshConfig.ts:121-135`, `app/api/verify-provider/route.ts:17-23`, `app/api/mesh-scan/route.ts:6`, `app/hooks/useUnbounding.ts:9`, `hooks/useUnbonding.ts:9` | Make `lib/soroban-config.ts` network-aware (`MAINNET` vs `TESTNET`), giving `MAINNET_SOROBAN_RPC_URL` / `MAINNET_NETWORK_PASSPHRASE` strict precedence when `NEXT_PUBLIC_PI_SANDBOX === "false"`, never falling back to `NEXT_PUBLIC_SOROBAN_RPC_URL` or public Stellar (`mainnet.sorobanrpc.com` / `soroban-testnet.stellar.org` / `Standalone Network ; February 2017`). | Unit test suite passing `NEXT_PUBLIC_PI_SANDBOX=false` + `NEXT_PUBLIC_SOROBAN_RPC_URL=https://rpc.testnet.minepi.com` and asserting resolved RPC === `https://api.mainnet.minepi.com` and passphrase === `"Pi Mainnet"`. |
| **P2-2** | **Missing `PI_MAINNET_API_KEY` Handling Across 11 Legacy Routes/Actions:** `app/api/pi/a2u/route.ts:15`, `app/api/pi-payment/route.ts:36`, `app/api/payments/a2u/batch/route.ts:31`, `app/api/mesh-transactions/resolve/route.ts:16`, `app/api/mesh-scan/handshake/route.ts:12`, `app/api/cron/process-payouts/route.ts:100`, `app/api/notifications/operator-alert/route.ts:57`, `app/actions/paymentActions.ts:16,52`, `app/actions/mintAssets.ts:19`, `app/actions/syncBridge.ts:11`, `app/actions/enetworkActions.ts:76` | Refactor all active payment/notification routes and Server Actions to call `getMeshServerEnv({ req, requireApiKey: true })` so Mainnet always requires `PI_MAINNET_API_KEY` with zero fallback to `PI_API_KEY`, and remove obsolete routes. | `Select-String -Path app -Recurse -Pattern 'process\.env\.PI_API_KEY'` returns 0 matches outside `lib/pi/paymentEnv.ts` (and non-Mainnet legacy adapters if explicitly retained). |
| **P2-3** | **Heir Succession Soroban WASM Port & Annex A.2 Fiscal Models:** `contracts/` (new Rust crate), `prisma/schema.prisma` | Implement Soroban WASM Heir Succession contract (90-day inactivity + 14-day grace + Shamir threshold) under `contracts/` to replace retired `RepublicHeirSuccession.sol`; add gated `ElectronicInvoice`, `CreditNote`, and `DynamicReceipt` Prisma models if Annex A.2 regional compliance is targeted for Mainnet. | `cargo test --manifest-path contracts/bazaar_beacon/Cargo.toml` (+ new succession crate `cargo test`) and `npx prisma validate`. |
| **P2-4** | **Protocol 30 ("Bell") Gated Activation & Hardware Knox E2E:** `lib/protocol30.ts`, `lib/pqEscrowAuth.ts`, `services/bazaarVaultService.ts`, `scripts/audit-knox-dispute.ts` | Gate CAP-0084 (`W...` muxed contracts), CAP-0087 (`ML-DSA-65`), and CAP-0088 millisecond timestamps strictly behind `EXPERIMENTAL_PROTOCOL_30=true` until target Pi RPCs confirm Protocol 30; execute and archive signed S23 Ultra Knox WebAuthn settlement & live 3-of-5 Elder dispute proofs. | `EXPERIMENTAL_PROTOCOL_30=true npx tsx scripts/test-vault-audit-suite.ts` + archived live S23 Knox attestation receipt in `docs/audit/`. |
