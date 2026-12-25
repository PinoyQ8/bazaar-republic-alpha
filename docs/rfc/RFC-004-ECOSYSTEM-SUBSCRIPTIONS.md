# RFC-004: Pi Ecosystem Subscriptions — Consumption & Service Offering Blueprint

## Metadata
- **Initiative:** Project Bazaar
- **Application:** Bazaar Republic (`bazaar-republic-alpha`)
- **Author:** Bazaar Tech (@PinoyQ8)
- **Status:** Draft R&D Blueprint (Post-Launch Commercial Roadmap)
- **Date:** December 25, 2026
- **Target Platform:** Pi Network Mainnet & Academy Testnet · SoloHost DePIN · Soroban Protocol 30+
- **Related RFCs:** [RFC-002: Native Layer-1 Account Hardening](./RFC-002-NATIVE-ACCOUNT-HARDENING.md) · [RFC-003: Bazaar Quantum Vault (BQV)](./RFC-003-QUANTUM-RESISTANT-WALLET.md)
- **License:** Pi Open Source (PiOS)
- **Repository:** https://github.com/PinoyQ8/bazaar-republic-alpha

---

## 1. Executive Summary & Scope

As Pi Network matures in 2026 with **Pi Sign-In (`accounts.pinet.com`)**, **App Growth Initiative**, **SoloHost**, **PiVerify**, and **on-chain recurring subscription contracts**, Bazaar Republic must stay **capital-efficient** on what it *consumes* from the Pi ecosystem while turning its already-built trust engines into **sustainable Pi-denominated subscriptions**.

> **Compliance & Safety Guardrails:**
> - Never request, import, derive from, or touch a Pioneer's 24-word Pi Wallet passphrase.
> - Zero guaranteed APR / investment-yield claims — all subscriptions pay for concrete utility, compute, API usage, storage, or Soroban TTL rent sponsorship.
> - Maintain the `0.1 Pi` Mainnet test cap until Pi Core Team A2U approval, Mainnet Soroban deployment, and external third-party security audit are complete.
> - Single codebase across Mainnet (`bazaardao6650.pinet.com`) and Academy Testnet (`bazaarrepublic3496.pinet.com`).

---

## 2. Inbound: What Bazaar Republic Needs to Subscribe / Consume from Pi

| Category | Pi Ecosystem Service | Cost / Rail | Priority | Purpose & Lean Guidance |
| :--- | :--- | :--- | :---: | :--- |
| **Identity & Auth** | **Pi Sign-In (`accounts.pinet.com`)** + **Pi SDK v2.0** | Free | **Live** | Core `uid` authentication and eligibility for App Growth Initiative (`1 Pi` share badge). |
| **Domains & Hosting** | **`.pi` Domain (`domains.pinet.com`)** + **PiNet Subdomain** | Yearly Pi renewal (auction / reserve) | **Pre-Scale** | Permanent brand anchor (e.g. `bazaarrepublic.pi` alongside `bazaardao6650.pinet.com`). |
| **Payments & Payouts** | **App Wallets (Incoming Multisig + Outgoing A2U)** | Free approval + Pi gas/float | **High** | Automates 48h escrow releases, refunds, and SoloHost epoch payouts on Mainnet. |
| **Recurring Billing** | **Pi On-Chain Subscription Contracts** *(2026 Testnet rollout)* | On-chain gas / TTL rent | **Testnet Pilot** | Lets Pioneers authorize user-capped weekly/monthly recurring Pi charges instead of manual renewals. |
| **Sybil / KYC Checks** | **PiVerify** *(external KYC API)* | Pay-per-check in Pi *(enterprise rate)* | **Optional / Deferred** | Needed only if onboarding external non-Pi Browser businesses; inside Pi Browser, `Pi.authenticate` + TrustScore suffice today. |
| **Growth / Distribution** | **App Growth Initiative** & **Pi Ad Network** | Platform-funded / rev-share | **Now / Optional** | `1 Pi` invite rewards acquire verified buyers/sellers without draining treasury. Keep Ad Network restricted to free Academy pages (never Mainnet checkout). |
| **Compute / Edge** | **SoloHost (Pi Desktop 0.6.5+)** | Operator-funded | **Live** | Offloads merchant POS, backend workers, and cron reconciliation from paid cloud infrastructure. |
| **Protocol Layer** | **Soroban Protocol 30+ (Gas & TTL State Rent)** | Pi network fees + rent | **Post-Mainnet** | Required when migrating `escrow`, `heir_succession`, `passkey_account`, and `BQV` (`CAP-0087`) onto Pi Mainnet. |

### Cost Discipline Summary
Today, Bazaar Republic only depends on **Pi Sign-In (free)**, **Mainnet A2U Outgoing Wallet approval (free + working float)**, and optional **yearly `.pi` domain renewal**. Paid enterprise APIs (such as PiVerify) remain deferred until concrete B2B demand justifies them.

---

## 3. Outbound: What Bazaar Republic Can Offer as Subscriptions to the Pi Ecosystem

Rather than relying solely on marketplace trade levies, Bazaar Republic can package its existing verified modules into **four subscription lines** denominated in native Pi:

```mermaid
flowchart LR
    Core["Bazaar Republic Core Engines\n(48h Escrow · 5-Elder VRF · MESH Guardrails\nSoloHost POS · Global 6 + RTL · BQV PQC)"]

    Core --> M["Merchant SaaS\n(SoloHost Merchant Pro)"]
    Core --> B2B["B2B Trust-as-a-Service API\n(Escrow, Arbitration, MESH)"]
    Core --> P["Pioneer Utility & Academy\n(Certified Tracks & BQV Rent)"]
    Core --> N["Node Operator Ops\n(Managed Watchtower Alerts)"]
```

### 3.1 Merchants & Sellers (*Merchant SaaS*)
- **Community Free Tier:** Standard listings, marketplace escrow, order-scoped chat, verified post-escrow reviews, and Global 6 + RTL storefront.
- **SoloHost Merchant Pro *(Monthly Prepaid Pi Pass)*:**
  - Counter POS + Direct U2U QR + Pi Horizon auto-verification
  - Multi-staff POS session management & invoice/receipt export
  - Extended dispute evidence media retention & order analytics
  - Automated 48h delivery reminders & low-balance notifications
  - **DePIN Alignment:** Discounted or waived for merchants actively operating a `>= 92%` uptime SoloHost node.

### 3.2 Pi Ecosystem Apps & Developers (*B2B "Trust-as-a-Service" API — Highest Margin Wedge*)
Most Pi App Studio and Hackathon apps have authentication and basic payments, but lack **dispute resolution, escrow protection, and AI governance guardrails**:
1. **Escrow-as-a-Service API:** Drop-in 48h timelocked escrow state machine + DB ↔ Pi Horizon ledger reconciliation + webhook alerts (`lib/escrow/timelockEngine.ts`).
2. **5-Elder Arbitration-as-a-Service:** Independent VRF-selected dispute jury with 72h SLA for third-party Pi marketplaces, delivery apps, or freelance platforms.
3. **MESH Constitutional Guardrail API:** Pre-flight policy, numeric-bounds, and semantic firewall checks for third-party DAO proposals or autonomous AI agents (`lib/governance/meshAdjudicator.ts`).
4. **Global 6 + RTL Checkout & Legal Kit:** Reusable localization patterns for `EN / TL / AR (RTL) / ES / ID / ZH`.

### 3.3 Pioneers & Households (*Academy & Sovereign Vault*)
- **Bazaar Academy Core:** Always **free** (6 core lessons + interactive Test-Lab drive retention and App Growth Initiative usage). Optional small Pi pass only for **certified merchant/steward cohorts** or mentor reviews.
- **BQV Quantum Vault & Heir Succession *(Post-Audit Annual Pass)*:** Covers Soroban **TTL state-rent sponsorship**, encrypted `ML-KEM-768` SoloHost backup shards, and `90d + 14d` dead-man's-switch heartbeat monitoring (aligned with [RFC-003](./RFC-003-QUANTUM-RESISTANT-WALLET.md)).

### 3.4 SoloHost / Node Operators (*Managed Watchtower*)
- **Self-Hosted:** Free (`app/api/cron/reconcile-ledger`, `ALERT_WEBHOOK_URL`, and `lib/observability/alerts.ts`).
- **Managed Cloud Watchtower *(Optional Monthly Pi)*:** Multi-region uptime pings, drift digests, and push/webhook alerting for operators who prefer not to self-monitor.

---

## 4. Subscription Billing Architecture (Two-Stage Transition)

| Stage | Billing Rail | User Control | Target Environment |
| :--- | :--- | :--- | :--- |
| **Stage 1 — Prepaid Access Passes (Now → Early Mainnet)** | Existing 3-phase U2A `Pi.createPayment` (`30d` / `90d` / `365d` passes) | Explicit manual renewal; zero surprise auto-debits | Mainnet & Testnet |
| **Stage 2 — Capped On-Chain Auto-Renew (Post-Mainnet Contract Rollout)** | Pi native **on-chain subscription smart contract** | User-defined spending cap, billing cycle, and one-tap cancel | Pilot on Academy Testnet → Mainnet post-audit |

### Planned Repo Integration Boundary (When Ready to Build)
- Add a clean billing adapter (`lib/billing/subscriptionRail.ts`) abstracting `PREPAID_U2A_PASS` vs `ONCHAIN_SUBSCRIPTION` without altering `lib/pi/piPlatform.ts`.
- Gate Mainnet recurring billing behind an explicit env flag (fail-closed) and record all renewals via idempotent `MeshLedger` + `AuditLog` entries.
- Add deterministic offline CI invariants verifying expiry math, grace periods, plan entitlements, and zero duplicate charges.

---

## 5. Phased Rollout Roadmap

1. **Phase 0 (Now — Zero Code Cost):** Keep Marketplace & Academy free; verify Pi Sign-In + App Growth Initiative (`1 Pi` share badge); track real merchant/developer demand before pricing.
2. **Phase 1 (Post-A2U Approval & Audit):** Launch **SoloHost Merchant Pro** as a `30-day` prepaid Pi Access Pass.
3. **Phase 2 (B2B Leverage):** Package **Escrow-as-a-Service + 5-Elder Arbitration + MESH Guardrail APIs** (free on Academy Testnet, metered Pi plans on Mainnet).
4. **Phase 3 (V2 Post-Audit):** Launch **BQV / Heir Succession TTL-rent sponsorship**, **Managed Watchtower**, and **Pi on-chain recurring billing** once Mainnet subscription contracts are live and audited.

---

## 6. Open Decisions Before Implementation
1. **Initial Pricing Denominations:** Set final Pi/tier pricing only after observing live post-audit Mainnet usage and Horizon fee conditions (avoid hardcoded fiat-pegged promises).
2. **B2B Pilot Partner:** Select 1–2 friendly Pi Hackathon / App Studio apps to test **Escrow + 5-Elder API** on Academy Testnet first.
3. **`.pi` Domain Budget:** Confirm whether to reserve/bid on a primary `.pi` domain on `domains.pinet.com` prior to Phase 1 launch.

---

## 7. Official Pi Developers References
- **Subscriptions (Testnet):**
  - Overview: https://developers.minepi.com/docs/subscriptions/Overview
  - Implementation: https://developers.minepi.com/docs/subscriptions/Implementation
  - Additional Methods: https://developers.minepi.com/docs/subscriptions/AdditionalMethods
- **In-App Notifications (Notification Center):**
  - Platform API (`POST /v2/in_app_notifications/notify`): https://developers.minepi.com/docs/api-reference/PlatformAPI#in-app-notifications
  - SDK Reference: https://developers.minepi.com/docs/api-reference/SdkReference
  - Authentication: https://developers.minepi.com/docs/authenticate-user/Authentication
- **Custom Tokens / `pi.toml`:**
  - Tokens Guide: https://developers.minepi.com/docs/use-native-features/Tokens
