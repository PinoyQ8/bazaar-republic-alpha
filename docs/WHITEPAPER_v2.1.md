# Project Bazaar: Bazaar Republic Whitepaper v2.1
**Canonical Protocol, Economic, Centralized DePIN Registry & Constitutional Governance Specification**

* **Application Identifier:** `PinoyQ8/bazaar-republic-alpha`
* **License & Ecosystem:** Pi Open Source (PiOS) — Built natively on Pi Network & Stellar / Soroban Protocol 30 ("Bell")
* **Working Group:** Solo Human Founder & Architect (`PinoyQ8`) + AI Co-Developer (`Bazaar Tech`)
* **Revision Date:** December 11, 2026 (Supersedes Whitepaper v2.0)

---

## I. Executive Mandate & Vision
Project Bazaar (**Bazaar Republic**) reclaims compute and commercial sovereignty by transforming everyday Pi Pioneers from passive platform consumers into active infrastructure maintainers. Built natively for mobile Pi Browser viewports (`384×854`) and decentralized desktop hardware (SoloHost), the Republic combines gasless Layer-2 state channels, non-custodial Soroban Protocol 30 escrow vaults, post-quantum smart-account readiness, biometric passkey enclaves, and anti-capture DAO governance into a self-sustaining E-Network marketplace.

---

## II. Three-Tier Protocol Architecture
Bazaar Republic separates domain policy, off-chain cryptographic coordination, and base-layer settlement across three distinct protocol tiers:

1. **Tier 1 — Operational & Domain Layer (The Neo Protocol):**
   Governs E-Network marketplace rules, the single-provider escrow constraint (`1 Cart = 1 Provider = 1 Escrow ID`), merchant/consumer operational manuals, and constitutional DAO policies.
2. **Tier 2 — Security, Telemetry & Governance Engine (The MESH Protocol):**
   Enforces the 5-chamber governance matrix, rolling **92.0% Uptime Shield** telemetry (**90.0%** hard SLA floor), off-chain state persistence (`bzr-db` MongoDB replica set `rs0`), the **Centralized SoloHost Node Registry** (`CENTRAL_NODE_REGISTRY`), Zero-Knowledge verifier circuits, and the 5-Elder VRF dispute pipeline.
3. **Tier 3 — Execution & On-Chain Consensus (Pi Network & Soroban Protocol 30 "Bell"):**
   Handles base-layer Pi ($\Pi$) settlement and WASM smart contracts (`bazaar_vault.wasm`, `bazaar_beacon.wasm`) compiled for **Protocol 30 ("Bell")** compatibility, leveraging:
   * **CAP-0084 (Muxed Contract Addresses — `W...` Strkey):** Attaches a 64-bit multiplexing identifier to a single smart contract address so thousands of Pioneer orders and escrow balances route through a unified vault without deploying per-user contracts.
   * **CAP-0087 (On-Chain ML-DSA Post-Quantum Verification):** Executes native host-level verification of NIST FIPS 204 **ML-DSA** signatures inside Soroban smart contracts (`ON_CHAIN_PQ` dispute/escrow authorization) alongside **CAP-0071** biometric passkeys (WebAuthn / Samsung Knox), while network-level base transactions remain Ed25519-compatible.
   * **CAP-0088 (Millisecond Ledger Timestamps):** Adopts millisecond-precision ledger header clocks and updated XDR definitions (`@stellar/stellar-sdk` v17.3.0+ / Soroban Rust SDK 30.0.0) for deterministic escrow timelocks and future sub-second finality.
   * **CAP-0085 & CAP-0086 (Fleet Upgrades & Sparse Storage):** Retains Beacon proxy fleet upgrade patterns and lazy-unpacked sparse map state evolution across vault storage keys.

---

## III. Centralized SoloHost DePIN Registry & Identity Architecture
To scale across multi-node Pioneer deployments without hardcoding operator names into container images or risking cross-host collisions, Bazaar Republic decouples **canonical human operator identity** from **physical/container node hardware** in `bzr-db`:

### 1. Decoupled Registry Entities
* **`SoloHostOperator` (`solo_host_operators`):** Stores the canonical operator identifier (`BZR-USR-...`), server-verified Pi `/v2/me` `piUid` and `username`, optional null-safe public wallet address (`G...`), verification status (`isVerified`), standing (`ACTIVE`, `SUSPENDED`, `FROZEN`, `QUARANTINED`, `REVOKED`), `payoutEligible` gate, and `isSandbox` isolation flag.
* **`SoloHostNode` (`solo_host_nodes`):** Stores machine/runtime identity (`nodeId`, `soloHostId`, `nodeLabel`, `deviceId`, `hostName`, `runtime`), node tier (`COMMAND_CENTER`, `SOLOHOST`, `VALIDATOR`, `POS_TERMINAL`), binding state (`UNBOUND`, `PENDING_VERIFICATION`, `BOUND_ACTIVE`, `SUSPENDED`, `REVOKED`), `bindingVerified`, sanction/remote-rescue guards, and heartbeat telemetry (`uptimeShield`, `trustScore`, `lastHeartbeat`).

### 2. Authoritative Resolution Precedence & Zero-Touch Enrollment
* **Strict Precedence Order:** `CENTRAL_NODE_REGISTRY` (authoritative `SoloHostNode` $\rightarrow$ `SoloHostOperator` binding) $\rightarrow$ `VERIFIED_SESSION` (`HttpOnly` `mesh_session`) $\rightarrow$ local container environment fallback (`SOLOHOST_OPERATOR` / `SOLOHOST_OPERATOR_UID`) $\rightarrow$ `UNASSIGNED`.
* **Payout Eligibility Gating (`paymentEligible`):** Strictly requires a `BOUND_ACTIVE` + `bindingVerified` central binding, an `isVerified` operator with canonical `BZR-USR-...` and `payoutEligible: true`, active non-frozen/non-quarantined/non-remote-rescue standing on both node and operator, and zero conflict with any active session.
* **Zero-Touch `/scan` Enrollment:** Approving a single-use QR/short-code challenge (`POST /api/auth/challenge/confirm`) verifies the Pioneer's Pi bearer token server-side against `https://api.minepi.com/v2/me`, upserts `SoloHostOperator` (`isVerified: true`), binds `SoloHostNode` (`BOUND_ACTIVE`, `bindingVerified: true`) while protecting `COMMAND_CENTER` nodes from hijacking, and rejects public wallet keys (`G...`) or secret seeds (`S...`) from machine `nodeId` fields.

---

## IV. Canonical Dual Tokenomics ($\Pi \leftrightarrow m\text{BZR}$)
Bazaar Republic operates a strict two-asset model. Legacy standalone `BZR` tickers and early `1mg` Synthetic Gold calibration metadata are permanently retired.

| Asset Parameter | Native Pi ($\Pi$) — Layer 1 | $m\text{BZR}$ (Micro-Bazaar) — Layer 2 |
| :--- | :--- | :--- |
| **Network Layer** | Pi Blockchain / Stellar Consensus (Protocol 30 Soroban Vaults) | MESH State Channel Engine (`bzr-db` + Soroban SAC) |
| **Monetary Role** | Retail checkout, L1 escrow principal, vault collateral, payment service fees | Internal synthetic utility credit, merchant platform fees, DePIN staking, dispute bonds |
| **Supply Cap** | Pi Network Layer-1 emission schedule | Hard-capped at **1,000,000,000 $m\text{BZR}$** (100% reserve-collateralized when circulating) |
| **Precision Standard** | 7-decimal stroop precision ($1\text{ }\Pi = 10,000,000$ stroops) | 7-decimal stroop precision ($1\text{ }m\text{BZR} = 10,000$ stroops; $1\text{ }\Pi = 1,000\text{ }m\text{BZR}$) |
| **Transaction Cost** | Standard L1 ledger fee | **Zero gas** on off-chain MESH state updates |

### Two-Tier Hybrid Valuation & Fee Routing
* **Tier 1 — Fixed Synthetic Peg ($1\text{ }\Pi = 1,000\text{ }m\text{BZR}$):** Governs vault mint/melt accounting, merchant platform fees, escrow collateral locks, and 75/25 Schelling dispute bond calculations under a strict collateralization floor ($CR \ge 1.0$).
* **Tier 2 — Dynamic Liquidity & Utility Pricing:** Constant-product AMM pools ($x \cdot y = k$) apply a **0.30% swap fee** routed **70%** to active SoloHost DePIN nodes and **30%** to Protocol-Owned Liquidity (POL), paired with a **0.50% Melt Exit Tariff** upon Layer-1 redemption. Optional B2B wholesale rails (such as OUSD) remain isolated behind compliance and geo-gating checks.

---

## V. Trustless Escrow, 5-Elder VRF Disputes & Security Invariants
* **Deterministic Soroban Vaults:** Supports a 4-state lifecycle (`Locked`, `Released`, `Disputed`, `Refunded`) with automated background TTL lease extension (`ExtendFootprintTTLOp`) so persistent storage never archives unexpectedly.
* **5-Elder VRF Dispute Adjudication & 75/25 Schelling Split:** Contested escrows draw 5 unbiased, non-quarantined Genesis Elders via Verifiable Random Function (VRF) requiring a 3-of-5 quorum:
  * **Prevailing Party:** Recovers **100%** of escrow principal plus **75%** of the losing party's forfeited $m\text{BZR}$ bond.
  * **Majority Voting Elders:** Split **25%** of the forfeited bond equally ($0.25 \times B_{\text{loser}} \div N_{\text{majority}}$).
  * **Dissenting Minority Elders:** Receive **0 $m\text{BZR}$** reward.
* **Consensus & POS Cryptographic Defense:** Enforces L1 multi-sig threshold hardening (`RFC-002` anti-sweeper defense) and a *Commit-in-QR, Verify-PQ-Off-Band* POS architecture (compact SHA-256/HMAC commitments inside scannable QR codes paired with off-band ML-DSA-65 / Soroban verification).
* **Key Sovereignty:** Bazaar Republic never requests or stores a Pioneer's 24-word wallet passphrase or private signing keys.

---

## VI. Constitutional Governance & Heir Succession
* **Two-Stage Chamber Ratification:** Proposals pass through multi-chamber Pioneer governance with automated Founder Vision parameter alignment, a dedicated Founder constitutional seat (`BAZAAR_FOUNDER` / 72-hour *Hold & Modify* review window), and strict segregation between Founder oversight and VRF Elder adjudication.
* **Heir Succession Protocol:** Protects long-term operator custody via a 90-day dead-man's switch paired with Shamir's Secret Sharing and multi-signature trustee quorum recovery.

---

## VII. Phased Rollout Roadmap
* **Phase 1 — Alpha (Genesis Sandbox — Complete):** Soroban Protocol 30 ("Bell") escrow & `ON_CHAIN_PQ` resolution verified on Testnet; `bzr-db` replica set (`rs0`) and TTL keeper active; 5-Elder VRF dispute settlement wired; `CENTRAL_NODE_REGISTRY` (`Node-001-X570-Taichi` as `COMMAND_CENTER`) and zero-touch `/scan` auto-enrollment deployed.
* **Phase 2 — Beta (Multi-Node Fleet & Ecosystem Expansion — Active):** Multi-node SoloHost onboarding (`Node-002-Nitro5` and Genesis 100 cohort), automated 60-second heartbeat telemetry (`92.0%` Uptime Shield), S23 Ultra Samsung Knox passkey dry-runs, centralized `BZR-USR-...` epoch payout batches, and transition to public *Discover SoloHost Apps*.
* **Phase 3 — Sovereign Mainnet (Open Network Cutover):** Cutover from Testnet sandbox (`NEXT_PUBLIC_PI_SANDBOX=false`) upon Pi Core Team Mainnet Wallet approval, production deployment of Heir Succession and ZK nullifier circuits, and full post-quantum smart-account enforcement.