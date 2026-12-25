# RFC-005: Academy Protocol 30 Living Testnet — Feasibility & Risk Assessment

## Metadata
- **Initiative:** Project Bazaar
- **Application:** Bazaar Republic Academy (`69da328614c2c7bf7c700d6e` · `https://bazaarrepublic3496.pinet.com`)
- **Author:** Bazaar Tech (@PinoyQ8)
- **Status:** Due-Diligence Approved (Deferred Execution → Post-Jan 5, 2027)
- **Date:** December 25, 2026
- **Related RFCs:** [RFC-003: Bazaar Quantum Vault (BQV)](./RFC-003-QUANTUM-RESISTANT-WALLET.md) · [RFC-004: Pi Ecosystem Subscriptions](./RFC-004-ECOSYSTEM-SUBSCRIPTIONS.md)
- **License:** Pi Open Source (PiOS)
- **Repository:** https://github.com/PinoyQ8/bazaar-republic-alpha

---

## 1. Executive Verdict

**GO — Post-Hackathon (Jan 6, 2027+).** Building a full live Protocol 30 Soroban ecosystem inside **Bazaar Academy** (`bazaarrepublic3496.pinet.com`) is technically feasible and strategically valuable as an R&D proving ground ahead of Mainnet Soroban rollout.

However, with **11 days** remaining until the **January 5, 2027** Hackathon submission deadline, **all contract SDK upgrades and Protocol 30 rewrites are intentionally frozen** until after submission so Mainnet stability and demo readiness stay protected.

---

## 2. Current Verified Readiness Baseline

| Readiness Pillar | Academy Testnet (`69da3286...`) | Republic Mainnet (`69b54281...`) |
| :--- | :--- | :--- |
| **Portal Checklist & Domain** | 11/11 `true` (`bazaarrepublic3496.pinet.com`) | 11/11 `true` (`bazaardao6650.pinet.com`) |
| **A2U Outgoing Wallet** | **LIVE (`69da340a8d4cc2756e850785`)** | Pending (`null`) |
| **Active Soroban Contracts** | 5 Testnet IDs (`lib/soroban-config.ts`) | Pending Mainnet Soroban |
| **Contract Crates in Repo** | `escrow`, `vending_machine`, `bazaar_beacon`, `heir_succession`, `passkey_account` | Shared codebase |
| **Ecosystem Listing** | `false` (Staging / Test-Pi only) | `true` (`public`) |

---

## 3. Verified Risk Matrix

| ID | Risk | Severity | Likelihood | Verified Codebase Evidence | Mitigation |
| :-: | :--- | :---: | :---: | :--- | :--- |
| **R1** | **Hackathon Deadline Distraction** | High | High | Dec 25, 2026 → Jan 5, 2027 leaves 11 days. | Freeze contract rewrites until Jan 6, 2027. |
| **R2** | **SDK Version Gap (`22.0.11` vs Protocol 30)** | High | High | `contracts/{bazaar_beacon,heir_succession,passkey_account}/Cargo.toml` pin `soroban-sdk = "22.0.11"` (Protocol 28). Native `CAP-0087` (`ML-DSA-65`) requires a major SDK + CLI bump. | Upgrade in an isolated post-Jan 5 branch with full `cargo test` + WASM regression. |
| **R3** | **Soroban State Archival (No `extend_ttl`)** | Med–High | High | Zero `extend_ttl` calls exist in any `.rs` source file across `contracts/` or `app/dao/contracts/`. | Add explicit `extend_ttl` calls on write/heartbeat paths (`heir_succession`, `escrow`, `passkey_account`). |
| **R4** | **Testnet Resets Wipe Contract State** | Med | Med | `scripts/deploy-testnet-contracts.ps1` covers 3 crates, omitting `app/dao/contracts/escrow` and `pi.toml` seeding. | Extend reproducible deploy script to cover all crates and emit `.env.testnet.example` IDs (<5 min recovery). |
| **R5** | **Mainnet / Testnet Cross-Bleed** | Critical | Low | Isolated by `lib/soroban-config.ts`, `deploy-testnet-contracts.ps1` Mainnet block, `readinessChecks.ts`, and 14/14 CI invariants. | Maintain separate Vercel projects & MongoDB DBs; probe `/api/health` after every deploy. |
| **R6** | **A2U Outgoing Wallet Seed Exposure / Replay** | High | Low | `lib/pi/escrowA2u.ts` enforces fail-closed flag, standing checks, and `A2U_ESCROW_PAYOUT_COMPLETED` idempotency. | Keep `PI_TESTNET_OUTGOING_WALLET_SEED` strictly server-only, low-balance, monitored via low-balance alerts. |
| **R7** | **Git Bloat & Workspace Drift** | Low–Med | High | `app/dao/contracts/target/` compiled binaries are tracked in Git; `app/dao/contracts/Cargo.toml` has empty `[dependencies]`. | Untrack `target/` via `.gitignore` and unify all crates under one Cargo workspace post-Jan 5. |
| **R8** | **Test-Pi vs Real-Pi User Confusion** | Med | Med | Academy cannot be listed (`listing_eligible: false`), and Test-Pi carries zero real value. | Keep explicit `TESTNET / TEST-PI` banners and separate `/academy/marketplace` (virtual 100 Test-Pi) from Mainnet. |
| **R9** | **No External Smart-Contract Audit** | High | Low (Testnet) / High (Mainnet) | No third-party audit completed yet for custom Soroban contracts or PiRC2 billing adapters. | Acceptable for zero-value Testnet R&D; **mandatory** external audit before Mainnet promotion or lifting `0.1 Pi` cap. |

---

## 4. Two-Window Execution Plan

### Window 1 — Pre-Submission Safe Zone (Dec 25, 2026 → Jan 5, 2027)
- Polish Mainnet listing metadata (`Commerce`, clear description highlighting 48h escrow, Global 6 + RTL, and Virtual Marketplace Lab).
- Complete App Growth Initiative (`1 Pi` share badge) follow-up and record ≤ 3:00 S23 Ultra walkthrough.
- *(Optional, zero contract changes)* Test live `Test-Pi` A2U payout/refund solely on Testnet Staging (`mesh-academy-alpha`).

### Window 2 — Academy Protocol 30 Build (Jan 6, 2027+)
1. Untrack `app/dao/contracts/target/` and unify Cargo workspace.
2. Upgrade `soroban-sdk` & `stellar-cli` to Protocol 30 and add `extend_ttl` to all persistent storage entries.
3. Extend `scripts/deploy-testnet-contracts.ps1` across all crates for rapid reset recovery.
4. Pilot **PiRC2 on-chain recurring subscriptions** ([RFC-004](./RFC-004-ECOSYSTEM-SUBSCRIPTIONS.md)) and native **`CAP-0087` `ML-DSA-65`** inside `contracts/passkey_account` ([RFC-003](./RFC-003-QUANTUM-RESISTANT-WALLET.md)).
5. Complete independent external security audit prior to any Mainnet Soroban promotion.
