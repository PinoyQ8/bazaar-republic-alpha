Bazaar Republic Whitepaper v2.1 (Reconciled)
A Decentralized Settlement, Point-of-Sale, and Adjudication Protocol on Pi Network and Soroban

spec_version: v2.1-reconciled
supersedes: v2.0 (docs/bazaar_republic_whitepaper_v2_0.md)
status: Alpha-to-Beta Transition (Genesis 100 Gated Onboarding)
network_baseline: Pi Network / Soroban Protocol 28 (Adapter)
experimental_extensions: Soroban Protocol 30 (Bell) — gated / non-default
assets: Settlement L1 = Pi (stroops, 10^7 precision); Utility L2 = mBZR (1 Pi = 1,000 mBZR; hard cap 1,000,000,000); retired tickers = BZR, TESTMBZR
db_schema: MongoDB rs0 (bzr-db) + Prisma v6.19.3
license: Pi Open Source (PiOS)
repository: https://github.com/PinoyQ8/bazaar-republic-alpha
Table of Contents
1. Document Control, Scope & Working Group
1.1 Spec Status, Versioning & Retirement Notices
1.2 Working Group Transparency & License
1.3 Non-Custodial & Regulatory Boundaries
2. Executive Summary & Problem Statement
3. Three-Tier Protocol & Execution Architecture
4. Dual-Asset Tokenomics & Reserve Invariants
4.1 Asset Roles & Layer Separation
4.2 Fixed Utility Peg & Subunit Arithmetic
4.3 Solvency Floor (CR >= 1.0), Mint/Melt & Exit Tariffs
4.4 AMM Routing, Fee Splits & Dispute Bond Math
5. Database, Persistence & Repository Architecture
5.1 MongoDB Replica Set (bzr-db / rs0) & Prisma v2.7.2 Schema
5.2 Repository Layout, Path Hygiene & Backup Discipline
5.3 Off-Chain / On-Chain Parity & Reconciliation Rules
6. Escrow, Security & Auth Hardening
6.1 48-Hour Timelocked Escrow Lifecycle & bazaarVaultService
6.2 Consensus Multi-Sig, Passkeys & Perimeter Hardening
6.3 Token Validation, Cookie Hygiene & Route Guards
7. Governance, Adjudication & Continuity
8. SoloHost DePIN Runtime & Mobile Pi Browser Readiness
9. Annex A — Gated & Regional Extensions
10. Annex B — Phased Roadmap & Proof-of-Work Ledger
1. Document Control, Scope & Working Group
1.1 Spec Status, Versioning & Retirement Notices
This document establishes the official v2.1 specification for Bazaar Republic, reconciling architectural shifts between baseline protocol stability and experimental extensions.

Permanent Asset Retirements: The standalone utility token ticker BZR, the legacy EVM contract BazaarToken.sol, all historical references to a 1:1 Pi:BZR parity peg, and ephemeral sandbox assets (TESTMBZR) are deprecated and removed. All references are redirected to native Pi (Settlement L1) and mBZR (Utility L2).
Protocol Targeting: Protocol 28 operates as the default, production-grade baseline for the Soroban adapter. Protocol 30 ("Bell") introduces state-archival and multi-auth features but remains strictly gated and isolated under experimental feature flags (EXPERIMENTAL_PROTOCOL_30=false).
Decoupled Versioning: Three distinct version planes govern the deployment stack:
Application Runtime: Semantic Versioning (Spec v2.1-reconciled / Alpha package v0.2.1).
Persistence Layer: Prisma CLI & Client pinned to v6.19.3 (MongoDB rs0).
Consensus/Ledger Adapter: Stellar/Soroban Protocol 28 baseline.
1.2 Working Group Transparency & License
Primary Architecture & Repository Operator: PinoyQ8 (bazaar-republic-alpha).
Systems & Protocol Engineering Partner: Bazaar Tech Systems Engineering Working Group.
Open-Source License: Pi Open Source (PiOS) License. Commercial integration must respect Pi Network ecosystem boundaries and cryptographic attribution.
1.3 Non-Custodial & Regulatory Boundaries
Bazaar Republic enforces a non-custodial operational boundary across all application and consensus layers:

Zero Seed-Phrase Custody: User credentials, private keys, and passphrase derivatives are never transmitted, ingested, or persisted on application or database servers. Transaction signing occurs within the client-side Pi Browser SDK or via FIDO2/WebAuthn/Samsung Knox passkeys on hardware enclaves.
Testnet Non-Monetary Notice: All Testnet assets (Test-Pi, Test-mBZR) are purely computational utility instruments with zero monetary value. No secondary redemption value is implied or guaranteed.
Platform Alignment: Value accounting adheres strictly to native Pi and micro-denominated utility mBZR. No bridge out of the Pi Network ecosystem is deployed in this release plane.
Operational Fallback Readiness: If network partition, horizon timeouts, or gateway downtime occurs, off-chain ledger records maintain transactional state with an optimistic locking pattern until on-chain synchronization is re-established.
2. Executive Summary & Problem Statement
2.1 L1 Friction, Counterparty Risk & Centralized Hosting Limits
Project Bazaar (Bazaar Republic) addresses structural bottlenecks in peer-to-peer Web3 commerce, node operations, and community governance on Pi Network:
High-Frequency Trade & Micro-Transaction Friction: Offloads high-velocity interactions, local service workflows, and micro-commerce away from base-layer bottlenecks so everyday activity does not rely on slow or costly on-chain steps for every action.
Counterparty Risk in Peer-to-Peer Commerce: Uses non-custodial escrow vaults with deterministic 48-hour timelocks and 5-Elder dispute arbitration rather than centralized middlemen.
Centralized Hosting & Underutilized Node Hardware: Runs containerized application stacks on Pioneer hardware via Pi Desktop SoloHost and distributed node telemetry rather than relying solely on centralized cloud servers.
Seed-Phrase Vulnerability & Sweeper Bots: Combines biometric passkey / hardware-enclave authentication with native multi-sig account hardening (RFC-002) so compromised single-signature keys cannot easily drain balances.
Decentralized Coordination & Accountability: Pairs multi-chamber DAO governance and rolling node uptime tracking with modular escrow, dispute, and heir-succession primitives.
2.2 From Passive Consumers to SoloHost / DePIN Operators
Bazaar Republic turns Pioneers from passive app consumers into self-hosted infrastructure operators while keeping retail commerce anchored to Native Pi (L1) and internal utility/staking fuel in mBZR (L2, 1 Pi = 1,000 mBZR, 1B hard cap). It preserves zero seed-phrase custody, Pi Open Source (PiOS) licensing, and standalone PWA / Soroban fallback routing in case of gateway or directory disruptions.
3. Three-Tier Protocol & Execution Architecture
3.1 Tier 1 — Neo Protocol (Operational & Domain Layer)
Covers E-Network marketplace rules, merchant/consumer manuals, MESH Academy onboarding (MODULE_01–MODULE_04), and constitutional DAO framework delivered via the Next.js 16 App Router (/mesh, /academy, /governance, /founder).
3.2 Tier 2 — MESH Protocol (Security, Telemetry & Governance Layer)
Manages off-chain state channels, offline queuing (PENDING_ONCHAIN / meshTxQueue), 5-Chamber governance (20% cap per chamber / >= 80% cross-chamber consensus), Tri-State Adjudicator, 72-hour HOLD_AND_MODIFY Soft Veto, 92% Uptime Shield (90% rolling SLA floor), bzr-db (MongoDB 6.0 rs0, Prisma v2.7.2), and 5-Elder VRF dispute pipelines.
3.3 Tier 3 — Pi Network & Soroban Settlement (Protocol 28 Baseline vs. Experimental Extensions)
Production Compatibility Baseline: Pi Network / Soroban Protocol 28 ("Adapter") with canonical vault CBM5SVJHLHNAEUR4GA3IV5KZFPCCMGTZGMAJUNURUQIEFPTKZLKXQ3RY and SAC token CDG6ZM2SHXIHD5HZ2E62B7D76RY5DUHDNQVPSHRVDNN7W4EW47FXLEXQ on Pi Testnet RPC (https://rpc.testnet.minepi.com, passphrase "Pi Testnet").
Capabilities: CAP-0071 passkey/auth delegation, CAP-0083 empty tx set handling, CAP-0085 beacon proxy fleet upgrades (bazaar_beacon.wasm), CAP-0086 sparse maps, and RFC-002 native SetOptions multisig hardening.
Experimental Quarantine: Protocol 30 ("Bell") artifacts (CAQMHSA6M2LSDJIHDLPCFJMXC2DQNTNZHV6QMWD3IR6FW3FLR4J7EGEV, CAP-0084/87/88, ML-DSA-65) remain strictly gated and non-default (see Annex A.3).
Runtime Note: Legacy Solidity files (RepublicHeirSuccession.sol, RepublicPassportGate.sol) are scoped for future porting to Rust/Soroban WASM rather than active L1 execution.
4. Dual-Asset Tokenomics & Reserve Invariants
4.1 Asset Roles & Layer Separation
Bazaar Republic isolates settlement risk from point-of-sale micro-transactions through a two-asset economic perimeter:

Attribute
Native Pi (Settlement L1)
mBZR (Utility L2)
Network Layer
Pi Mainnet / Testnet Settlement Layer
Bazaar Micro-Settlement & POS Layer
Supply Dynamics
Exogenous (Pi Network Core Protocol)
Fixed Hard Cap: 1,000,000,000 mBZR
Precision
10^7 Stroops (7 decimal places)
Fixed-point integer or 10^7 matching precision
Transaction Cost
Layer-1 Stellar base fee (0.00001 Pi)
Sub-cent gasless micro-fee or off-chain state split
Primary Scope
Vault Reserves, High-Value Escrows, Capital Settling
Merchant POS, Loyalty Accrual, Gasless Adjudication
Retired/Legacy
N/A
Supersedes BZR, TESTMBZR, and EVM-based ERC-20s

4.2 Fixed Utility Peg & Subunit Arithmetic
The protocol peg sets:

$$\text{1.0 Native Pi} = \text{1,000.0 mBZR}$$

$$\text{1 mBZR} = \text{0.001 Native Pi (or 10,000 Stroops)}$$

Base Subunit: Fractional values use integer arithmetic at $10^7$ Stroop units to eliminate floating-point drift across transaction settlement.
Total Supply Cap: The absolute ceiling of mBZR minted across off-chain vaults and on-chain Soroban envelopes is 1,000,000,000 mBZR (representing a maximum reserve absorption capacity of 1,000,000 Pi).
Open Recalibration Note: The Governance Council maintains an active proposal pipeline for a "1:10 Deci-Pi" denomination standard. Migration to 1:10 remains conditional on community governance ratification and is scheduled for review post-Beta launch.
4.3 Solvency Floor (CR >= 1.0), Mint/Melt & Exit Tariffs
The reserve vault enforces programmatic solvency across every mint and melt operation:

$$\text{Collateral Ratio (CR)} = \frac{\text{Total Native Pi Collateral in Vault}}{\text{Circulating mBZR} / 1000} \ge 1.0$$

Minting (Pi $\to$ mBZR): Pi transferred into the canonical Multi-Sig Vault (bazaarVaultService) mints mBZR at the 1:1,000 peg at zero entry tariff.
Melting (mBZR $\to$ Pi): Redeeming mBZR for Native Pi burns the mBZR payload and releases Pi at the 1:1,000 ratio minus an Exit Tariff of 0.50% (50 basis points).
Tariff Allocation: The 50 bps fee is allocated:
35 bps to the Liquidity & SoloHost Node Incentive Pool.
15 bps to the DAO Treasury Reserve.
Sandbox Exemption: When running in local development or isolated staging environments (FEE_FREE_SANDBOX=true), the exit tariff may be bypassed for system verification.
Dynamic Guardrails: If the off-chain auditor detects a Collateral Ratio of $CR < 1.00$, the system switches from AUTO to MANUAL state, halting unilateral redemptions until reserve parity is restored.
4.4 AMM Routing, Fee Splits & Dispute Bond Math
Tier 1 (Fixed Vault Peg): Standard 1:1,000 mint/burn mechanism backed by vault reserves.
Tier 2 (Secondary Dynamic AMM): Constant-product pools ($x \cdot y = k$) for peer-to-peer liquidity balancing outside the direct mint/melt vault.
Total swap fee: 0.30% (30 bps).
70% of accrued fees (21 bps) are directed to the SoloHost Node Staking Epoch Pool (requiring $\ge 92%$ verified Uptime Shield).
30% of accrued fees (9 bps) are directed to the Protocol Owned Liquidity (POL) DAO Treasury.
Dispute Adjudication Bond Math: When an escrow dispute is escalated to community adjudicators, jurors must stake mBZR bonds:
Slashing Tariff: Jurors voting against the final Schelling point consensus forfeit their staked bond.
Reward Split: 75% of slashed bonds are distributed pro-rata to majority jurors; 25% is swept into the Treasury insurance fund.
Escrow Principal Protection: The underlying transaction principal in dispute remains isolated and is never slashed to subsidize juror payouts.
Gasless Adjudication Rights: Voting weight scales linearly with bonded mBZR holding duration without requiring separate, speculative governance tokens.
5. Database, Persistence & Repository Architecture
5.1 MongoDB Replica Set (bzr-db / rs0) & Prisma v6.19.3 Schema
Data persistence utilizes a three-member replica set (rs0) backed by Prisma ORM v6.19.3, divided into four functional domains:

Identity, Registry & Node Telemetry: Stores user profiles, cryptographic public keys, Pi Network UIDs, SoloHost node hardware identifiers, and continuous health heartbeats.
Escrows, Vaults & Financial Ledgers: Manages state machines for transactional holds, timelocks, vault balances, Stroop deposit confirmations, and transfer journals.
Governance, Disputes & Audit Trails: Tracks dispute initiation, juror assignments, cryptographic voting commits, Schelling consensus thresholds, and operational action logs.
SMB Point-of-Sale & Inventory: Handles inventory tables, barcode-to-SKU mappings, local merchant cash-drawer balances, tax categories, and receipt generation.
5.2 Repository Layout, Path Hygiene & Backup Discipline
Canonical Workspace Path: J:\Project-Bazaar\bazaar-republic\bazaar-republic-alpha
Path Hygiene: Duplicate nested directory trees (such as phantom src/src hierarchies) are quarantined and excised from the build pipeline. All code references are centralized within src/ root imports.
Connection Routing:
Host Machine: mongodb://localhost:27017/bzr-db?replicaSet=rs0
Docker Internal Network: mongodb://bzr-mongo:27017/bzr-db?replicaSet=rs0
Automated Cold Backup Ledger: The MongoDB replica set triggers cron-driven, timestamped mongodump snapshots directly to the secondary cold array:
M:\BZR_Master_Ledger\DB_Backups\rs0_snapshot_{YYYYMMDD_HHMMSS}
A rotating retention window preserves daily archives for 30 days and weekly summaries indefinitely.
5.3 Off-Chain / On-Chain Parity & Reconciliation Rules
The EscrowLock model operates across six discrete lifecycle states:

[LOCKED] ───┬──► [RELEASED] ───► [PENDING_ONCHAIN] ───► (SETTLED)
            ├──► [REFUNDED] ───► [PENDING_ONCHAIN] ───► (SETTLED)
            ├──► [DISPUTED] ───► (Adjudication Engine)
            └──► [EXPIRED]  ───► [REFUNDED]

Composite Uniqueness: To eliminate double-voting and sybil replay attacks, the collection dispute_vote_records enforces a composite index on { dispute_id: 1, juror_address: 1 }.
Reconciliation Engine: A scheduled worker (/api/vault/sweep-pending) queries all entries marked PENDING_ONCHAIN every 300 seconds, cross-referencing Horizon/Soroban transaction envelopes. If an envelope fails, exponential backoff retries execute up to 5 attempts before flagging the ledger row for administrative audit.
6. Escrow, Security & Auth Hardening
6.1 48-Hour Timelocked Escrow Lifecycle & bazaarVaultService
All high-value payments routed through the native checkout execute under an automated 48-hour timelock managed by bazaarVaultService:

Lock Phase: Buyer deposits native Pi into the escrow vault address. The ledger updates to LOCKED, and an immutable deadline (expires_at = now() + 48h) is registered.
Release Phase: Buyer confirms delivery of goods/services before the deadline, or the 48-hour window elapses without buyer dispute. Funds release to the seller account.
Refund Phase: If the seller fails to fulfill or mutually consents to cancellation, escrow returns 100% of the locked principal to the buyer.
Dispute Freeze: If buyer or seller files a grievance within the 48-hour window, the timelock countdown pauses, transitioning the state to DISPUTED. The principal remains immutably frozen until the Adjudication Engine resolves the case.
6.2 Consensus Multi-Sig, Passkeys & Perimeter Hardening
Threshold Escalation (RFC-002 SetOptions): Protocol vault accounts transition from single-key authority to high-threshold Multi-Sig via native Stellar/Soroban SetOptions operations. Low-tier updates require a weight of 1; fund disbursement and contract upgrades require a combined threshold of 3 signatures across distinct signer partitions.
Passkey Integration (CAP-0071 & WebAuthn): Hardware-backed keypairs provisioned via Samsung Knox or standard WebAuthn enclaves allow users to authorize transactions without holding raw secret seeds on disk.
WASM Sandboxing: Contract logic runs inside isolated WebAssembly execution lanes, disallowing external network lookups or unstaked external oracle calls.
6.3 Token Validation, Cookie Hygiene & Route Guards
Server-Side Verification: Client authentication headers presenting Pi Network credentials are validated by a back-channel request directly to https://api.minepi.com/v2/me. Client-provided claims are discarded until the Pi Core API confirms identity validity.
Secret Protection: The operational secret PI_API_KEY is loaded exclusively within private environment scopes and never included in public bundles or logs.
Decoupled POS Sessions: Point-of-sale terminal access is separated from governance wallets through isolated session keys (pos_staff_session), preventing register terminals from executing protocol governance or treasury transactions.
Middleware Route Enforcement: High-privilege API routes (/api/vault/*, /api/admin/*) require valid session cookies verifying role in [OWNER, MANAGER] or a pre-shared cryptographic header bearing x-sync-worker-secret: SYNC_WORKER_SECRET.
7. Governance, Adjudication & Continuity
7.1 Five Constitutional Chambers & Two-Stage Voting
Global governance partitions active voters into 5 macro chambers, each capped at 20% voting weight (requiring 4-of-5 / >= 80% cross-chamber ratification for global policy). Unverified OBSERVER accounts hold 0% voting and proposal authority.
Chamber Roles & Jurisdiction:
Citizen (CITIZEN): Verified Pi Pioneers and consumers. Community norms, consumer protection, Academy feedback, mutual aid. Cannot unilaterally alter node yields, smart contract code, or merchant staking.
Merchant (MERCHANT): Verified E-Network merchants, builders, liquidity/vault participants. Marketplace standards, vouching collateral, AMM/fee proposals. Cannot weaken buyer escrow protections or override Elder rulings.
Network / Service Provider (SERVICE_PROVIDER): Active SoloHost operators, validators, guardians. SoloHost maintenance, RPC relay ports (31400–31409), TTL keepers, >= 92% Uptime Shield. Cannot alter consumer tax rates, adjudicate commercial disputes, or freeze individual wallets.
Genesis 100 (GENESIS / GENESIS_100): Genesis cohort including GENESIS_ELDER. Core protocol/Soroban upgrades, Academy curriculum/certification routing, treasury stewardship, 5-Elder VRF panels. Cannot bypass cross-tier ratification or adjudicate conflicted disputes.
Founder (FOUNDER): Active BAZAAR_FOUNDER (or FOUNDER_DESCENDANT under succession). Constitutional oversight, emergency exploit freezes, 72-hour HOLD_AND_MODIFY Soft Veto, heir continuity. Cannot unilaterally pass standard legislation or confiscate non-sanctioned escrow principal.
7.2 Tri-State MESH Adjudicator & Five Constitutional Articles
Every proposal enters PENDING status and is audited by the MESH Adjudicator (lib/governance/constitutionalAdjudicator.ts / meshAdjudicator.ts) against five articles before opening Stage 1 (ACTIVE / PRIMARY_TIER, 7-day Chrono-Lock):
Article I — Civic Standing & Jurisdiction: Active, non-frozen standing; chamber domain jurisdiction (SoD).
Article II — Chamber Parity & Ratification: 20% per-chamber cap; >= 80% (4-of-5) cross-chamber threshold.
Article III — Monetary & Solvency Integrity: 1 Pi = 1,000 mBZR, 1B mBZR cap, CR >= 1.0.
Article IV — Justice & Continuity Shields: 48h escrow timelock, 5-Elder VRF 75/25 bond split, 90-day inactivity + 14-day grace succession timers.
Article V — Quantitative Parameter Bounds: Hard min/max bounds (e.g., uptime suspension floor >= 85%, minimum dispute bond >= 50 mBZR).
Post-ballot statuses include ELDER_REVIEW, HOLD_AND_MODIFY (72h Founder Hold), and EXECUTED.
7.3 5-Elder VRF Disputes (75/25 Schelling Split) & Heir Succession
Dispute Resolution: 5 non-quarantined Genesis Elders selected via VRF (3-of-5 passkey quorum). Escrow principal is 100% protected; the losing party's forfeited mBZR bond splits 75% to the prevailing party and 25% equally among majority-voting Elders (dissenting Elders receive 0%).
Heir Succession: 90-day dead-man's switch + 14-day grace period with Shamir's Secret Sharing (RepublicHeirSuccession.sol roadmap target for Soroban WASM porting).
8. SoloHost DePIN Runtime & Mobile Pi Browser Readiness
8.1 Docker Manifests, Node Hardware & 90% / 92% SLA Compliance
Zero-Touch Packaging: Two-file SoloHost contract (docker-compose.yml + config_options.yml) pulling pre-built registry images (docker.io/pinoyq8/bazaar-republic-alpha:latest) with embedded db (mongo:6.0 --replSet rs0, mongodb_data volume) and web (pi.ui.primary: "true", /api/health).
Hardware Tiers: Enterprise/Core Node (Workstation class, e.g., X570, NVMe, Fiber — full execution, blob/shard hosting); Edge Validator (Mini-PC/Laptop, e.g., Nitro 5, N100 — shard replication & audits); Mobile Client Node (S23 Ultra — light client).
SLA Matrix: >= 92.0% rolling 30-day uptime earns ACTIVE (Uptime Shield) (full TrustScore accrual, 70% swap yield share, Elder eligibility); 90.0%–91.9% is ACTIVE / WARNING (2% grace buffer); < 90.0% triggers QUARANTINED (~22.5 pt TrustScore penalty, disqualified from epoch yield and VRF selection). A 72-hour maintenance buffer accommodates upgrades/migrations without failover penalties.
8.2 TTL Keeper Automation & Mobile Viewport Standards
Soroban TTL Keeper: scripts/ttl-keeper.ts / scripts/bzr-ttl-keeper.cjs runs under PM2 (ecosystem.config.cjs / soroban-ttl-sentinel) with KEEPER_SIGNER_SECRET to submit ExtendFootprintTTLOp (and fallback RestoreFootprintOp) when persistent storage TTL drops below threshold.
Mobile Pi Browser Readiness (S23 Ultra 384x854): Preserves min-h-[44px] touch targets, min-w-0 / truncate / shrink-0 whitespace-nowrap overflow guards, and pb-[calc(7.5rem+env(safe-area-inset-bottom))] bottom clearance above Android 3-button navigation; avoids heavy backdrop-blur and animate-pulse classes.
9. Annex A — Gated & Regional Extensions (Non-Invariant)
Non-Invariant Banner: The modules in Annex A are optional, regional, or experimental Phase 2/3 extensions and do not alter the canonical Layer-1/Layer-2 1 Pi = 1,000 mBZR core peg.
A.1 OUSD Dual-Vault Wholesale Restocking & PPP Calibration
OUSD B2B Rail: Optional USD-denominated supplier restock and COGS hedging via Open USD (OUSD, Bridge/Stripe, pi.toml, Soroban SAC/SEP-41, SEP-23 M-Address routing, ISO 20022 payloads). Triangular pricing bridge: 1 mBZR = 0.001 * P_pi OUSD. Requires strict KYC geo-fencing excluding the EEA and sanctioned jurisdictions.
Commercial Margin Fiscal Engine (Optional Regional Corridor): Applies strictly to net merchant gross margin G_mBZR: 12% eVAT reserve + TrustScore-adjusted service tax (3% to 8%, split 20% RepublicShieldSiphon / 80% DAORuntimeInflow).
True PPP Proposal (Macro RFC): Audited formula removing double-counted FX multipliers and hard-coded regional overrides: M_raw = (W_ref / W_local)^0.6 * (C_ref / C_local)^0.4, clamped to [0.50, 2.50].
A.2 Fiscal E-Invoicing / Credit Memo Ledgers
Tracks ElectronicInvoice, CreditNote, and DynamicReceipt models in bzr-db for regional compliance and B2B wholesale auditing.
A.3 Experimental Protocol 30 / PQ Notes (Gated / Non-Default)
Protocol 30 ("Bell") test proofs on vault CAQMHSA6M2LSDJIHDLPCFJMXC2DQNTNZHV6QMWD3IR6FW3FLR4J7EGEV (CAP-0084 muxed contract addresses, CAP-0087 ML-DSA-65 post-quantum verification, CAP-0088 ms ledger close times) are kept strictly behind EXPERIMENTAL_PROTOCOL_30=false until officially confirmed on target Pi Network RPCs.
10. Annex B — Phased Roadmap & Proof-of-Work Ledger
B.1 Alpha → Beta → Mainnet Gates
Phase 1 — Alpha (Genesis Sandbox / Unlisted, ~88% Complete): Pi Testnet Soroban Protocol 28 vault, bzr-db (rs0, Prisma v2.7.2), 1:1,000 peg at 10^7 precision, SoloHost unlisted package, /api/pi/approve & /complete, RFC-002 sweeper defense, 10-step portal checklist cleared. Remaining: live providerId string fix, X570 runtime label cleanup, continuous PM2 TTL keeper verification.
Phase 2 — Beta (Discover SoloHost / Open Loop, ~35% Complete): Public "Discover SoloHost Apps" transition, CAP-0085 Beacon fleet (bazaar_beacon.wasm), CAP-0086 sparse maps, live 5-Elder VRF 75/25 dispute resolution, S23 Knox/WebAuthn dry-run, 60s heartbeat telemetry, Canary Node 001–010 onboarding.
Phase 3 — Full Release (Sovereign Mainnet, ~15% Complete): Pi Open Network cutover & PCT Mainnet Wallet approval, Heir Succession ported to Soroban WASM, optional OUSD wholesale rails, standalone PWA fallback routing.
B.2 Verified Receipts vs. Pending Audits
RFC-002 Native Account Hardening (Pi Testnet Protocol 28): Victim init ee522fec..., Safe vault cc53492f..., Defense SetOptions b7984f98..., Sweeper blocked (tx_bad_auth / op_bad_auth), 2-of-2 sweep 7d422f1c..., Master key revoked c2ed1582....
Protocol 28 Vault E2E: Lock 03ddc4d674..., Release cc2a40c2c7... on CBM5SVJHLHNAEUR4GA3IV5KZFPCCMGTZGMAJUNURUQIEFPTKZLKXQ3RY.
Documentation Milestone: Whitepaper v2.1 reconciled draft merged into main via PR #127 (a532479).
Pending Audits: Live 3-of-5 Elder dispute E2E without placeholder IDs, sparse/partial index migration for optional @unique fields, and physical S23 Ultra Knox passkey settlement proof.
Appendix: Section-by-Section Completion Checklist
Section # & Title
Must-Verify Invariants & Content
Drift/Risk Items to Strip
Required Evidence / Artifact
1. Document Control
PiOS license, v2.1-reconciled tag, zero seed custody, non-custodial boundary notices.
Deprecate standalone BZR, ERC-20 Solidity contracts, and 1:1 legacy claims.
Git commit hash, license file, SemVer tagging manifest.
2. Executive Summary
Core problem statement, unbanked SME commerce, micro-settlement bottlenecks.
Remove generic corporate filler, unverified partner references.
Consolidated problem statement text.
3. Execution Arch.
Three-tier architecture: Pi L1, Soroban Protocol 28 Adapter, Off-chain POS.
Eliminate undocumented direct Layer-1 EVM bridges.
Architectural component diagram & spec.
4. Tokenomics
Pi/mBZR ratio (1:1,000), CR $\ge$ 1.0, 50 bps melt tariff, 70/30 AMM split, dispute math.
Strip TESTMBZR, legacy 1:1 text, and unbacked fractional reserve models.
Mathematical formulas, reserve invariant proofs.
5. Database & Repo
MongoDB rs0, Prisma v2.7.2, canonical paths, clean src/, automated mongodump.
Purge phantom nested src/src trees, local development URIs in prod configs.
Schema definition files, backup script configurations.
6. Escrow & Security
48h vault lock, SetOptions multi-sig, Knox passkeys, server-side /v2/me auth.
Block client-side Pi API key usage, unsanctioned token storage.
Multi-sig test suite passes, auth middleware logs.
7. Governance
Schelling point dispute jury, slashing bond distribution, gasless mBZR weighting.
Remove separate speculative governance tokens.
Voting contract interface definitions.
8. SoloHost DePIN
Hardware specifications, $\ge 92%$ uptime requirement, edge-caching POS.
Strip unrealizable throughput metrics, unverified hardware claims.
Node daemon release build, benchmark reports.
9. Annex A (Gated)
Protocol 30 gating flags, Bell state archival, regional regulatory rules.
Prevent active deployment of Protocol 30 in default pipelines.
Feature flag configuration matrix.
10. Annex B (Roadmap)
Alpha-to-Beta transition, Genesis 100 merchant cohort criteria, deliverable log.
Strip open-ended timelines without test criteria.
Phased milestone matrix and sign-off criteria.


