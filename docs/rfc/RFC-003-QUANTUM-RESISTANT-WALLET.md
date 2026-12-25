# RFC-003: Bazaar Quantum Vault (BQV) — Quantum-Resistant Non-Custodial Smart Wallet

## Metadata
- **Initiative:** Project Bazaar
- **Application:** Bazaar Republic (`bazaar-republic-alpha`)
- **Author:** Bazaar Tech (@PinoyQ8)
- **Status:** Draft R&D Blueprint (Future Roadmap — Post-Hackathon)
- **Date:** December 25, 2026
- **Target Platform:** Pi Network Mainnet & Academy Testnet · Stellar/Soroban Protocol 30+ (`CAP-0087`) · SoloHost DePIN
- **Related RFCs:** [RFC-002: Native Layer-1 Account Hardening](./RFC-002-NATIVE-ACCOUNT-HARDENING.md)
- **License:** Pi Open Source (PiOS)
- **Repository:** https://github.com/PinoyQ8/bazaar-republic-alpha

---

## 1. Executive Summary & Compliance Boundary

Today's blockchain wallets rely on elliptic-curve cryptography (**Ed25519** on Pi/Stellar `G...` accounts and **secp256r1 / P-256** in WebAuthn Passkeys). A future Cryptographically Relevant Quantum Computer (CRQC) running **Shor's algorithm** can derive private keys from any exposed public key, putting long-term escrows, DAO treasuries, staking authorities, and user vaults at risk.

This RFC specifies **Bazaar Quantum Vault (BQV)** — a non-custodial, crypto-agile post-quantum smart wallet designed to evolve directly from Bazaar Republic's existing repository foundations:

1. [`contracts/passkey_account/src/lib.rs`](../../contracts/passkey_account/src/lib.rs) — existing Soroban `CustomAccountInterface` (`__check_auth`) smart account using WebAuthn / Samsung Knox `secp256r1` with on-chain key rotation.
2. [`contracts/heir_succession/src/lib.rs`](../../contracts/heir_succession/src/lib.rs) — existing 90-day dead-man's-switch succession vault with 14-day owner veto grace window and 32-byte Shamir `shard_commitment`.
3. `feature/pqc-libqsafe-integration` (`libqsafe/`) — Bazaar Tech's lattice-free post-quantum research toolkit (`H-SDitH`, `VSF-KEM`, `QSD-KEM`).

> **Pi Network Compliance Hard Rule (Passphrase Air-Gap):**  
> Bazaar Quantum Vault must **never** request, import, derive from, or touch a Pioneer's 24-word Pi Wallet passphrase. Official Pi Wallet and Pi SDK remain the Layer-1 native Pi settlement rail. BQV operates as an **independent, non-custodial Soroban Smart Account (`C...`) & Hybrid Signing Companion** protecting smart-contract vaults, escrows, DAO ballots, staking authority, encrypted off-chain backups, and future Protocol 30+ smart-contract custody.

---

## 2. Quantum Threat Model

| Attack Vector | Quantum Algorithm | Classical Impact | BQV Mitigation |
| :--- | :--- | :--- | :--- |
| **Exposed Public Key Forgery** | Shor's Algorithm | Breaks `Ed25519` (`G...`) and `secp256r1` (Passkeys) once a public key hits the ledger | Require **NIST FIPS 204 `ML-DSA-65`** in `__check_auth` (with hash-based **FIPS 205 `SLH-DSA`** cold recovery) |
| **Harvest Now, Decrypt Later (HNDL)** | Shor's Algorithm | Recorded encrypted backups, SoloHost telemetry, and P2P fulfillment proofs decrypted later | Encrypt backups & SoloHost P2P envelopes with **Hybrid `X25519 + ML-KEM-768` (FIPS 203)** + `AES-256-GCM` |
| **Mempool Front-Running** | Fast Shor's (future) | Quantum attacker extracts private key from a pending transaction before ledger close | Commit-only public key hashes on-chain until witness reveal + native `ML-DSA-65` verification |
| **Brute-Force Seed / Hash Search** | Grover's Algorithm | Halves effective symmetric bit security (128-bit → 64-bit) | Mandate **256-bit** entropy seeds, **SHA-256 / SHA3-256 / SHAKE256**, **AES-256-GCM**, and **Argon2id** (≥ 128-bit PQ floor) |
| **Lattice Cryptanalysis Risk ("Black Swan")** | Classical or Quantum break of Module-LWE | Would weaken `ML-DSA` / `ML-KEM` | **Crypto-Agility:** Hash-based **`SLH-DSA` (FIPS 205)** Cold Recovery Key + versioned `SignerSuite` tag for future audited lattice-free schemes |

---

## 3. Cryptographic Stack Selection

### 3.1 Production Custody Tier (NIST-Standardized & Audited Primitives Only)

| Role | Primitive | Standard | PubKey Size | Sig / Ciphertext Size | Rationale |
| :--- | :--- | :--- | :---: | :---: | :--- |
| **Daily Smart-Account Signer** | **Hybrid `Passkey (P-256)` + `ML-DSA-65`** | WebAuthn + **NIST FIPS 204** | 65 B + 1,952 B | 64 B + 3,309 B | Hardware biometric confirmation (Samsung Knox / FaceID) + NIST Level 3 PQ security; **natively supported on Soroban Protocol 30 via CAP-0087** (`verify_sig_ml_dsa_65`). |
| **Cold / Emergency Recovery Key** | **`SLH-DSA-SHA2-128s`** (or `192s`) | **NIST FIPS 205** (SPHINCS+) | 32 B | ~7,856 B | Purely hash-based (zero lattice assumptions). Used only for emergency freeze, key rotation, or lattice black-swan recovery. |
| **Backup & SoloHost P2P Encryption** | **Hybrid `X25519` + `ML-KEM-768`** | RFC 7748 + **NIST FIPS 203** | 32 B + 1,184 B | 32 B + 1,088 B | Defeats HNDL attacks on encrypted vault backups, merchant fulfillment records, and SoloHost mesh channels. |
| **Local Vault Encryption & KDF** | **`Argon2id` + `HKDF-SHA3-512` + `AES-256-GCM`** | RFC 9106 / FIPS 202 / NIST SP 800-38D | — | — | Preserves ≥ 128-bit post-quantum security against Grover's algorithm. |
| **Heir & Social Recovery Shares** | **Shamir Secret Sharing (`t-of-n` over `GF(256)`)** | Information-Theoretic | — | — | Mathematically unbreakable even with infinite quantum compute; anchors directly to `HeirSuccessionContract::shard_commitment`. |

### 3.2 Honest R&D Boundary for `libqsafe` (Lattice-Free Research Track)

> **Cryptographic Safety Rule:** Custom or newly published primitives (`H-SDitH`, `VSF-KEM`, `QSD-KEM` in `feature/pqc-libqsafe-integration`) must **never** serve as the sole custodian of live user funds prior to multi-year public cryptanalysis, side-channel review, and independent formal audits.

BQV integrates `libqsafe` safely via **Hybrid Combiners & Algorithm Agility**:
1. **Additive Shadow / Dual-Layer Mode (SoloHost & Academy Testnet):** Run `libqsafe` (`VSF-KEM` / `H-SDitH`) *alongside* NIST `ML-KEM-768` / `ML-DSA-65` using a key combiner (`K = HKDF(K_x25519 || K_mlkem || K_libqsafe)`). Security never drops below `X25519 + ML-KEM-768`.
2. **Reserved Future Suite Slot (`SuiteId = 0x04`):** Because every BQV account stores a versioned `AuthPolicy` / `SignerSuite` on-chain, accounts can migrate cleanly via `rotate_suite()` without changing their `C...` address once a lattice-free standard matures.

---

## 4. System Architecture

```mermaid
flowchart TD
    subgraph Client["Pioneer Device (S23 Ultra / Pi Browser / PWA / SoloHost)"]
        Seed["256-bit Master Entropy\n(Separate from Pi Wallet)"]
        KDF["HKDF-SHA3-512 Domain Derivation"]
        TEE["Hardware Biometric Gate\n(Samsung Knox / WebAuthn P-256)"]
        MLDSA["ML-DSA-65 Signer\n(@noble/post-quantum / WASM)"]
        SLH["SLH-DSA Recovery Key\n(Offline / Paper / Metal QR)"]
        KEM["Hybrid X25519 + ML-KEM-768\n(Encrypted Backup & Mesh P2P)"]

        Seed --> KDF
        KDF --> MLDSA
        KDF --> SLH
        KDF --> KEM
        TEE -->|"Unwraps local AES-256-GCM key"| MLDSA
    end

    subgraph Rails["Dual Settlement & Custody Layer"]
        PiSDK["Official Pi Wallet & Pi SDK\n(L1 Native Pi Transfers · Unchanged)"]
        Relayer["Optional Gas/Fee Relayer\n(Zero Custody · Only Pays Gas)"]
    end

    subgraph Soroban["Soroban Protocol 30+ Smart Account (C... Address)"]
        CheckAuth["BazaarQuantumAccount::__check_auth\n1. Verify WebAuthn P-256\n2. Verify CAP-0087 ML-DSA-65\n3. Enforce Policy & Spend Limits"]
        Escrow["48h Timelocked Escrow\n& Marketplace Vaults"]
        DAO["Genesis DAO & 5-Chamber\nBallot Verification"]
        Heir["HeirSuccessionContract\n(90d + 14d Dead-Man's Switch\n+ Shamir Shard Commitment)"]

        CheckAuth --> Escrow
        CheckAuth --> DAO
        CheckAuth <--> Heir
    end

    MLDSA -->|"Hybrid Signature Envelope\n(~3.5 KB)"| Relayer
    TEE -->|"WebAuthn Assertion"| Relayer
    Relayer --> CheckAuth
    PiSDK -.->|"Native Pi Payment Proof"| Escrow
```

---

## 5. Deterministic Key Hierarchy (`PQ-HD`)

Standard BIP-32 elliptic-curve scalar tweaking does not apply to lattice keys. BQV uses **domain-separated, purely symmetric `HKDF-SHA3-512` derivation** from a **256-bit (24-word) Bazaar Quantum Vault Recovery Phrase** (explicitly separated from the user's Pi Wallet passphrase):

```text
[ 256-bit Master Entropy (24-word PQ-BIP39 + Optional User Passphrase) ]
                                 │
                   Argon2id (local) / PBKDF2-SHA512
                                 │
                   Master Root Key (512-bit, zeroized after derivation)
                                 │
        ┌────────────────────────┼────────────────────────┐
        ▼                        ▼                        ▼
"bzr-v1/mldsa65/acct/i"  "bzr-v1/slhdsa/rec/i"   "bzr-v1/mlkem768/enc/i"
        │                        │                        │
   32-byte seed             48-byte seed             64-byte seed
        │                        │                        │
 FIPS 204 KeyGen_internal  FIPS 205 KeyGen        FIPS 203 KeyGen
 (ML-DSA-65 Keypair)       (SLH-DSA Recovery)     (ML-KEM-768 Keypair)
```

### At-Rest Key Storage Rules (Mobile-First)
1. **Never persist expanded 4 KB ML-DSA secret keys in `localStorage`.**
2. Store only the **32-byte deterministic seed** encrypted under `AES-256-GCM` in `IndexedDB` (or Android Keystore / Samsung Knox / iOS Secure Enclave in native builds), wrapped via WebAuthn PRF or user PIN (`Argon2id`).
3. Expand the `ML-DSA-65` private key inside isolated WebAssembly/Worker memory only at signing time, then **explicitly zeroize (`Uint8Array.fill(0)`)** immediately after signature generation.

---

## 6. Soroban Smart Account Upgrade (`BazaarQuantumAccount`)

Building directly on [`contracts/passkey_account/src/lib.rs`](../../contracts/passkey_account/src/lib.rs):

### 6.1 Crypto-Agile On-Chain State Schema

```rust
#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum AuthPolicy {
    /// Phase 1 (Pre-CAP-0087 networks): WebAuthn P-256 + on-chain ML-DSA pubkey commitment
    PasskeyWithPqCommit = 1,
    /// Phase 2 (Soroban Protocol 30 / CAP-0087): Require BOTH P-256 Passkey AND ML-DSA-65
    HybridPasskeyAndMlDsa65 = 2,
    /// Phase 3 (Post-Quantum Strict): Pure ML-DSA-65 if P-256 is ever sunset
    PureMlDsa65 = 3,
}

#[contracttype]
pub struct QuantumAccountMeta {
    pub policy: AuthPolicy,
    pub passkey_pubkey: BytesN<65>,         // Uncompressed P-256 (0x04...)
    pub mldsa65_pubkey_hash: BytesN<32>,    // SHA-256(1,952-byte ML-DSA-65 PK) — saves ledger rent
    pub recovery_pubkey_hash: BytesN<32>,   // SHA-256(SLH-DSA or HeirSuccession contract address)
    pub heir_vault: Option<Address>,        // Links to contracts/heir_succession
    pub key_version: u32,
    pub daily_spend_limit_stroops: i128,    // Policy guardrail for mobile signing
}
```

### 6.2 Ledger Rent Optimization ("Hash-Commit + Witness Reveal")
Storing a raw `1,952-byte` ML-DSA-65 public key in Soroban persistent storage increases rent ~30× over a 65-byte P-256 key.
- **Optimization:** Store only the **32-byte `SHA-256(mldsa65_pubkey)`** on-chain (`mldsa65_pubkey_hash`).
- When authorizing a transaction, the client passes `{ mldsa65_pubkey (1,952 B), mldsa65_sig (3,309 B), passkey_sig }` in the `__check_auth` signature witness:
  1. Verify `env.crypto().sha256(&sig.mldsa65_pubkey) == meta.mldsa65_pubkey_hash`.
  2. Verify `ML-DSA-65` via Soroban Protocol 30 native host function (`verify_sig_ml_dsa_65`, CAP-0087).
  3. In `HybridPasskeyAndMlDsa65` mode, also verify `secp256r1_verify` for physical biometric confirmation.

### 6.3 Quantum-Safe Social & Heir Recovery
1. **Heir Dead-Man's Switch:** Integrates directly with [`contracts/heir_succession/src/lib.rs`](../../contracts/heir_succession/src/lib.rs) (90-day inactivity timer + 14-day owner veto grace window).
2. **Shamir + `ML-KEM-768` Guardian Shards:** Split the 256-bit vault entropy into `2-of-3` or `3-of-5` Shamir shares, encrypt each shard to a guardian or SoloHost backup node's `X25519 + ML-KEM-768` public key, and store `SHA-256(shards_merkle_root)` in `HeirSuccessionContract::shard_commitment`.
3. **Emergency Vault Freeze:** Cold `SLH-DSA` recovery key or guardian quorum can trigger a 48-hour spend freeze without gaining spend authority.

---

## 7. Mobile & Pi Browser UX Engineering (384px S23 Ultra Constraints)

| Challenge | Engineering Mitigation |
| :--- | :--- |
| **~3.5 KB Hybrid Signature Payload** | Pre-flight fee/size estimator + 32-byte on-chain hash commitments + batched governance/escrow calls. |
| **Mobile Signing Performance** | Run audited `@noble/post-quantum` or Rust-to-WASM `ML-DSA-65` inside a dedicated **Web Worker** (~2–8 ms on S23 Ultra; keeps UI at 60fps). |
| **Pi Browser Embedded WebAuthn Limits** | Reuse frame-detection pattern from [`components/PasskeyEnrollmentCard.tsx`](../../components/PasskeyEnrollmentCard.tsx): support PIN/`Argon2id`-unlocked PQ signing inside Pi Browser frames and hardware Knox/biometric unlocking on direct PWA / SoloHost origins. |
| **Address & QR UX** | Pioneers share a standard **56-character Soroban `C...` contract address**—never raw 1,952-byte public keys. |
| **Backup Clarity** | Explicit badge on backup phrase & `.bzrq` encrypted export: *"BAZAAR QUANTUM VAULT KEY — SEPARATE FROM YOUR PI WALLET PASSPHRASE"*. |

---

## 8. Phased R&D Roadmap

```mermaid
flowchart LR
    P0["Phase 0: R&D Prototype\n(Academy / Test-Lab)\n• PQ-HD Keygen in WASM\n• ML-DSA-65 + ML-KEM-768\n• Interactive Test-Lab Tab\n• Deterministic CI Suite"]
    P1["Phase 1: Hybrid Companion\n(Off-Chain + Vault Commit)\n• IndexedDB + Knox Wrapping\n• Hybrid Escrow & DAO Sigs\n• Encrypted SoloHost Backups\n• PasskeyAccount + PQ Commit"]
    P2["Phase 2: Protocol 30 Native\n(Soroban CAP-0087)\n• Deploy BazaarQuantumAccount\n• Native verify_sig_ml_dsa_65\n• HeirSuccession + Shamir Link\n• External Crypto Audit"]
    P3["Phase 3: Crypto-Agile Mesh\n(Hardware & Lattice-Free)\n• Hardware Wallet / TEE App\n• SLH-DSA Cold Recovery\n• Audited libqsafe Hybrid Hedge\n• Cross-Chain PQ Interop"]

    P0 --> P1 --> P2 --> P3
```

### Milestone Summary
- **Phase 0 — Zero-Risk R&D Sandbox (Post-Hackathon Sprint):** Build `lib/pqc/quantumVaultEngine.ts` (`ML-DSA-65` + `ML-KEM-768` + `HKDF-SHA3-512`), expose an interactive **"Quantum Vault Lab"** tab in `/demo/test-lab`, and add a deterministic CI invariant (`scripts/verify-pqc-wallet-engine.ts`).
- **Phase 1 — Hybrid Companion & Encrypted SoloHost Backups:** Add `mldsa65_pubkey_hash` + `AuthPolicy` to `passkey_account`, dual-sign DAO proposals and SoloHost merchant proofs with `ML-DSA-65`, and encrypt SoloHost backups + Shamir heir shares with `X25519 + ML-KEM-768`.
- **Phase 2 — Native On-Chain Post-Quantum Smart Account (Protocol 30 / CAP-0087):** Activate `AuthPolicy::HybridPasskeyAndMlDsa65` with native `verify_sig_ml_dsa_65`, link `HeirSuccessionContract`, and complete an independent external security audit prior to real Mainnet custody.
- **Phase 3 — Hardware Enclave, Cold `SLH-DSA` & Audited `libqsafe` Hedge:** Add Android StrongBox / Samsung Knox / Ledger PQ SDK support, `SLH-DSA` emergency recovery, and optional additive `libqsafe` (`SuiteId = 0x04`) after independent cryptanalysis.

---

## 9. Non-Negotiable Security Invariants

1. **Zero Pi Passphrase Exposure:** Never prompt for, import, derive from, or store a Pioneer's Pi Wallet passphrase.
2. **Audited NIST Primitives for Production Custody:** Live funds rely strictly on NIST-standardized, independently audited implementations (`ML-DSA-65`, `ML-KEM-768`, `SLH-DSA`, `AES-256-GCM`, `SHA3`).
3. **Hybrid Before Pure PQ:** Pair classical `P-256` / `X25519` with `ML-DSA-65` / `ML-KEM-768` throughout transition so security holds if *either* assumption stands.
4. **Explicit Memory Zeroization:** Wipe entropy, seeds, and expanded signing keys immediately after every signing or decryption call.
5. **External Audit Gate:** No Mainnet user-fund custody launches until both `BazaarQuantumAccount` contracts and client key-management code pass independent review.
