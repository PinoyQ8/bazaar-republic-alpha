# Bazaar Republic — Testnet-Only mBZR Gold Peg & Pi-Compute Basket Feasibility Report

> **Scope & Guardrail Notice (TESTNET-ONLY)**
> - **Branch:** `feat/testnet-gold-peg-feasibility`
> - **Status:** Research & Feasibility Simulation Only — **Not wired into Mainnet UI or live routes**
> - **Untouched Mainnet Guardrails:** Canonical Mainnet `1 Pi = 1,000 mBZR` constants, `/api/mint`, `/api/redeem`, `/api/swap`, Prisma schemas, `.env` files, and auth/escrow routes remain **completely unmodified**.
> - **Testnet Non-Monetary Notice:** Per Bazaar Republic Whitepaper V2.1, all Testnet assets and simulations carry zero monetary value and no redemption guarantee.

---

## 1. Executive Summary

This report evaluates two alternative Testnet valuation anchors for `mBZR` against Bazaar Republic's canonical Mainnet baseline (`1 Pi = 1,000 mBZR`, hard cap `1,000,000,000 mBZR`, hard solvency floor `CR >= 1.0000`) using exact 7-decimal integer/`BigInt` arithmetic (`10^7` Pi stroops, `10^7` mBZR subunits, `10^7` USD micro-units, `10,000` bps denominator):

1. **Digital Gold Peg (`1 mBZR = 1 mg XAU`)** — backed by a Native Pi L1 collateral vault with configurable `XAU/USD` spot and `Pi/USD` reference feeds.
2. **Pi-Compute Basket** — an endogenous Pi-denominated index weighted by normalized E-Network telemetry (SoloHost node uptime/SLA, relay/storage/bandwidth utilization, and swap/escrow fee velocity), bounded by governance corridor `[0.8500x, 1.1500x]` and a `±50 bps/day` step clamp.
3. **Baseline Utility Peg (`1 Pi = 1,000 mBZR`)** — canonical Bazaar Republic Article III peg.

### Key Verdicts

| Candidate | Solvency (`CR >= 1.0`) | 1B Supply Headroom | Verdict |
|---|---|---|---|
| **Baseline (`1 Pi = 1,000 mBZR`)** | **100% immune** to price & oracle shocks (`Min CR = 1.0982x–1.1000x` across all 30/60/90d regimes) | Exact **1,000,000 Pi** max vault capacity | **KEEP ON MAINNET** |
| **Digital Gold (`1 mBZR = 1 mg XAU`)** | **Structurally insolvent under Pi-only collateral**: breaks `CR < 1.0` at just **-9.09% Pi** or **+10.00% XAU** (from `CR = 1.10x`); collapses to **0.4538x (30d)** and **0.3087x (90d)** under volatility spike | Unbounded Pi absorption: **170.4M Pi** at `$0.50/Pi` (**852.0M Pi** at `$0.10/Pi`, **398.5M Pi** at peak stress) | **NO-GO FOR MAINNET** |
| **Pi-Compute Basket (E-Network Telemetry)** | **Zero CR breaches** across all 30/60/90d scenarios (`Min CR = 1.0477x` from `1.10x`); **provably unbreakable** when `CR_0 >= 1.1500x` | Tightly bounded to **850,000–1,150,000 Pi** max vault capacity | **CONDITIONAL TESTNET R&D ONLY** |

---

## 2. Exact 7-Decimal BigInt Mathematical Specification

All simulation math is implemented in [goldPegFeasibility.ts](../app/lib/economics/sim/goldPegFeasibility.ts) and executed via [sim-mbzr-gold-peg.ts](../scripts/sim-mbzr-gold-peg.ts) using pure `BigInt` integer arithmetic with zero floating-point drift on asset balances or collateral ratios.

### 2.1 Scaling & Unit Constants
- `STROOPS_PER_PI = 10_000_000n` (`10^7` stroops per `1 Pi`)
- `SUBUNITS_PER_MBZR = 10_000_000n` (`10^7` subunits per `1 mBZR`)
- `MAX_SUPPLY_MBZR_SUBUNITS = 10_000_000_000_000_000n` (`1,000,000,000 mBZR`)
- `BPS_DENOMINATOR = 10_000n` (`100.00%` = `1.0000x`)
- **ISO/SI International Troy Ounce:** `1 troy oz = 31.1034768 g = 31,103.4768 mg`, represented exactly as `MG_PER_TROY_OZ_NUM = 311_034_768n` and `MG_PER_TROY_OZ_DEN = 10_000n`.

### 2.2 Digital Gold Peg (`1 mBZR = 1 mg XAU`)
Given 7-decimal USD inputs `xauUsdE7` and `piUsdE7`:

```text
usdPerMgGoldE7         = (xauUsdE7 * 10_000n) / 311_034_768n
piStroopsPerMbzr       = (xauUsdE7 * 10_000n * 10_000_000n) / (311_034_768n * piUsdE7)
mbzrSubunitsPerPi      = (piUsdE7 * 311_034_768n * 10_000_000n) / (xauUsdE7 * 10_000n)
liabilityPiStroops     = ceilDiv(circulatingMbzrSubunits * xauUsdE7 * 10_000n, 311_034_768n * piUsdE7)
goldParityPiUsdE7      = (xauUsdE7 * 1_000n * 10_000n) / 311_034_768n
```

> **Parity Insight:** At `XAU/USD = $2,650.00/oz`, `1 mg XAU = $0.0851994`. For `1 mBZR = 1 mg XAU` to equal the canonical Mainnet peg (`0.001 Pi/mBZR`), Pi would need to trade at **`$85.1994 / Pi`** (`1 Pi = 1 gram XAU`). At `$0.50/Pi`, `1 mBZR = 0.1703989 Pi` (**170.40x** the Mainnet peg).

### 2.3 Pi-Compute Basket (Normalized E-Network Telemetry Index)
Grounded in Bazaar Republic's SoloHost SLA and fee architecture:

| Pillar | Weight (`bps`) | Sub-Inputs & Normalization |
|---|---|---|
| **Node Uptime / SLA** | `3,500` (35.00%) | Piecewise linear around `85%` circuit breaker (`7,500 bps`), `92%` Uptime Shield (`10,000 bps`), and `100%` (`11,000 bps`) |
| **Relay / Storage / Bandwidth Utilization** | `3,500` (35.00%) | Sub-weighted `40%` RPC relay (ports 31400–31409) / `30%` storage / `30%` mesh bandwidth, normalized to `65%` target load, clamped `[5,000, 15,000]` bps |
| **Swap / Escrow Fee Velocity** | `3,000` (30.00%) | Sub-weighted `50%` swap fee velocity / `50%` escrow fee velocity relative to `1.00x` target flow, clamped `[5,000, 15,000]` bps |

Composite rate transformation:
```text
rawCompositeIndexBps   = (uptimeScore * 3_500n + infraScore * 3_500n + feeScore * 3_000n) / 10_000n
dampedTargetIndexBps   = 10_000n + ((rawCompositeIndexBps - 10_000n) * 2_500n) / 10_000n   // beta = 0.25x
clampedIndexBps        = clampStep(clampBand(dampedTargetIndexBps, 8_500n, 11_500n), prevIndexBps, +/-50n/day)
piStroopsPerMbzr       = (10_000n * clampedIndexBps) / 10_000n
liabilityPiStroops     = ceilDiv(circulatingMbzrSubunits * clampedIndexBps, 1_000n * 10_000n)
```

---

## 3. Configurable XAU/USD & Pi Reference Price Sensitivity

Baseline simulation anchor: `XAU/USD = $2,650.00/oz`, `Pi/USD = $0.5000`, `Circulating = 100,000,000 mBZR` (10% of 1B cap), `Initial CR = 1.1000x`, `Swap Fee = 30 bps`, `Melt Tariff = 50 bps`, `POL Share = 30%`.

### 3.1 Pi Reference Price Scenarios (`XAU/USD = $2,650.00/oz`, `$0.0851994/mg`)

| Pi/USD | Implied Pi / mBZR | Implied mBZR / Pi | Multiple vs `1:1,000` | 100M Vault Pi Needed (`1.10x` CR) | 1B Supply Cap Pi Required | Existing `110k Pi` Vault CR |
|---|---:|---:|---:|---:|---:|---:|
| `$0.1000` | `0.8519947` | `1.1737` | `851.9947x` | `93,719,426.24 Pi` | `851,994,784.06 Pi` | `0.0012x` |
| `$0.2500` | `0.3407979` | `2.9342` | `340.7979x` | `37,487,770.49 Pi` | `340,797,913.62 Pi` | `0.0032x` |
| **`$0.5000` (Base)** | **`0.1703989`** | **`5.8685`** | **`170.3989x`** | **`18,743,885.24 Pi`** | **`170,398,956.81 Pi`** | **`0.0064x`** |
| `$1.0000` | `0.0851994` | `11.7371` | `85.1994x` | `9,371,942.62 Pi` | `85,199,478.40 Pi` | `0.0129x` |
| `$2.5000` | `0.0340797` | `29.3429` | `34.0797x` | `3,748,777.04 Pi` | `34,079,791.36 Pi` | `0.0322x` |
| `$10.0000` | `0.0085199` | `117.3716` | `8.5199x` | `937,194.26 Pi` | `8,519,947.84 Pi` | `0.1291x` |
| `$85.1994` (Parity) | `0.0010000` | `999.9999` | `1.0000x` | `110,000.00 Pi` | `1,000,000.00 Pi` | `1.0999x` |

### 3.2 XAU/USD Spot Scenarios (`Pi/USD = $0.5000`)

| XAU/USD Spot | USD / mg XAU | Implied Pi / mBZR | Implied mBZR / Pi | Gold-Parity Pi/USD | 1B Cap Pi Required | 1B Cap USD Notional |
|---|---:|---:|---:|---:|---:|---:|
| `$2,200.00` | `$0.0707316` | `0.1414632` | `7.0689` | `$70.7316` | `141,463,284.90 Pi` | `$70,731,642` |
| **`$2,650.00` (Base)** | **`$0.0851994`** | **`0.1703989`** | **`5.8685`** | **`$85.1994`** | **`170,398,956.81 Pi`** | **`$85,199,478`** |
| `$3,000.00` | `$0.0964522` | `0.1929044` | `5.1839` | `$96.4522` | `192,904,479.41 Pi` | `$96,452,239` |
| `$3,500.00` | `$0.1125276` | `0.2250552` | `4.4433` | `$112.5276` | `225,055,225.98 Pi` | `$112,527,612` |
| `$4,000.00` | `$0.1286029` | `0.2572059` | `3.8879` | `$128.6029` | `257,205,972.54 Pi` | `$128,602,986` |

---

## 4. 30 / 60 / 90-Day Scenario Comparison

Each model starts at `100,000,000 mBZR` circulating and identical greenfield `CR_0 = 1.1000x` (`110,000 Pi` vault for Baseline & Pi-Compute Basket; `18,743,885.24 Pi` vault for Gold 1 mg XAU at `$2,650/oz` & `$0.50/Pi`).

### 4.1 Full Comparative Matrix (No Oracle Circuit Breaker)

| Window | Scenario | Model | End Pi/mBZR | Min True CR | End True CR | Days `CR < 1.0` | Peak Deficit (Pi) | Toxic Arb Drain (Pi) | Peak 1B Cap (Pi) |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| **30d** | `NORMAL` | Baseline `1:1,000` | `0.0010000` | `1.0993x` | `1.0993x` | `0` | `0.00` | `0.00` | `1,000,000` |
| **30d** | `NORMAL` | Gold `1 mg XAU` | `0.1684109` | `1.0304x` | `1.1075x` | `0` | `0.00` | `0.00` | `181,529,271` |
| **30d** | `NORMAL` | Pi-Compute Basket | `0.0010043` | `1.0828x` | `1.0950x` | `0` | `0.00` | `0.00` | `1,015,600` |
| **30d** | `VOLATILITY_SPIKE` | Baseline `1:1,000` | `0.0010000` | `1.1000x` | `1.1162x` | `0` | `0.00` | `0.00` | `1,000,000` |
| **30d** | `VOLATILITY_SPIKE` | Gold `1 mg XAU` | `0.1830257` | **`0.4538x`** | `0.9414x` | **`27`** | **`19,861,173.93`** | `0.00` | `398,481,607` |
| **30d** | `VOLATILITY_SPIKE` | Pi-Compute Basket | `0.0010168` | `1.0477x` | `1.0944x` | `0` | `0.00` | `0.00` | `1,056,800` |
| **30d** | `ORACLE_STALE` | Baseline `1:1,000` | `0.0010000` | `1.0993x` | `1.0993x` | `0` | `0.00` | `0.00` | `1,000,000` |
| **30d** | `ORACLE_STALE` | Gold `1 mg XAU` | `0.1936775` | **`0.7534x`** | `0.9485x` | **`21`** | **`7,101,417.34`** | **`708,330.18`** | `245,364,502` |
| **30d** | `ORACLE_STALE` | Pi-Compute Basket | `0.0010063` | `1.0949x` | `1.0970x` | `0` | `0.00` | `29.23` | `1,006,300` |
| **60d** | `NORMAL` | Baseline `1:1,000` | `0.0010000` | `1.0987x` | `1.0987x` | `0` | `0.00` | `0.00` | `1,000,000` |
| **60d** | `NORMAL` | Gold `1 mg XAU` | `0.1803921` | `1.0140x` | `1.0302x` | `0` | `0.00` | `0.00` | `183,831,470` |
| **60d** | `NORMAL` | Pi-Compute Basket | `0.0010043` | `1.0826x` | `1.0945x` | `0` | `0.00` | `0.00` | `1,015,600` |
| **60d** | `VOLATILITY_SPIKE` | Baseline `1:1,000` | `0.0010000` | `1.1000x` | `1.1361x` | `0` | `0.00` | `0.00` | `1,000,000` |
| **60d** | `VOLATILITY_SPIKE` | Gold `1 mg XAU` | `0.2020335` | **`0.4538x`** | `0.7232x` | **`57`** | **`19,861,173.93`** | `0.00` | `398,481,607` |
| **60d** | `VOLATILITY_SPIKE` | Pi-Compute Basket | `0.0010291` | `1.0477x` | `1.0964x` | `0` | `0.00` | `0.00` | `1,057,000` |
| **60d** | `ORACLE_STALE` | Baseline `1:1,000` | `0.0010000` | `1.0987x` | `1.0987x` | `0` | `0.00` | `0.00` | `1,000,000` |
| **60d** | `ORACLE_STALE` | Gold `1 mg XAU` | `0.1832892` | **`0.7534x`** | `0.9931x` | **`30`** | **`7,101,417.34`** | **`1,153,320.53`** | `245,364,502` |
| **60d** | `ORACLE_STALE` | Pi-Compute Basket | `0.0010091` | `1.0780x` | `1.0904x` | `0` | `0.00` | `69.09` | `1,021,300` |
| **90d** | `NORMAL` | Baseline `1:1,000` | `0.0010000` | `1.0982x` | `1.0982x` | `0` | `0.00` | `0.00` | `1,000,000` |
| **90d** | `NORMAL` | Gold `1 mg XAU` | `0.1781190` | `1.0035x` | `1.0403x` | `0` | `0.00` | `0.00` | `185,191,036` |
| **90d** | `NORMAL` | Pi-Compute Basket | `0.0010043` | `1.0821x` | `1.0943x` | `0` | `0.00` | `0.00` | `1,015,600` |
| **90d** | `VOLATILITY_SPIKE` | Baseline `1:1,000` | `0.0010000` | `1.1000x` | `1.1632x` | `0` | `0.00` | `0.00` | `1,000,000` |
| **90d** | `VOLATILITY_SPIKE` | Gold `1 mg XAU` | `0.2290195` | **`0.3087x`** | **`0.3423x`** | **`87`** | **`19,861,173.93`** | `0.00` | `398,481,607` |
| **90d** | `VOLATILITY_SPIKE` | Pi-Compute Basket | `0.0010426` | `1.0477x` | `1.1019x` | `0` | `0.00` | `0.00` | `1,057,700` |
| **90d** | `ORACLE_STALE` | Baseline `1:1,000` | `0.0010000` | `1.0982x` | `1.0982x` | `0` | `0.00` | `0.00` | `1,000,000` |
| **90d** | `ORACLE_STALE` | Gold `1 mg XAU` | `0.2697983` | **`0.6491x`** | **`0.6491x`** | **`51`** | **`10,728,001.68`** | **`2,127,825.23`** | `277,482,529` |
| **90d** | `ORACLE_STALE` | Pi-Compute Basket | `0.0010045` | `1.0780x` | `1.0977x` | `0` | `0.00` | `89.18` | `1,021,300` |

### 4.2 Effect of a 24-Hour Staleness Circuit Breaker (`ORACLE_STALE`)

Enabling an automatic staleness TTL halt (`oracleStaleCircuitBreakerHours = 24`) stops direct toxic-flow arbitrage during freezes, **but does not cure mark-to-market Pi/XAU insolvency**:

| Window | Model | CB Halt Days | Min True CR | End True CR | Days `CR < 1.0` | Peak Deficit (Pi) | Toxic Arb Drain (Pi) |
|---|---|---:|---:|---:|---:|---:|---:|
| **30d** | Gold `1 mg XAU` | `3` | `0.7627x` | `0.9601x` | `21` | `5,926,362.19` | `0.00` (down from `708,330.18`) |
| **30d** | Pi-Compute Basket | `3` | `1.0949x` | `1.0950x` | `0` | `0.00` | `9.18` (post-halt step-catchup) |
| **60d** | Gold `1 mg XAU` | `6` | `0.7627x` | `1.0109x` | `27` | `5,926,362.19` | `0.00` (down from `1,153,320.53`) |
| **60d** | Pi-Compute Basket | `6` | `1.0792x` | `1.0915x` | `0` | `0.00` | `14.30` |
| **90d** | Gold `1 mg XAU` | `9` | `0.6634x` | `0.6634x` | `47` | `9,084,488.53` | `0.00` (down from `2,127,825.23`) |
| **90d** | Pi-Compute Basket | `9` | `1.0792x` | `1.0971x` | `0` | `0.00` | `14.50` |

### 4.3 Critical Behavioral Observations
1. **Redemption Bank-Run Death Spiral (Gold Peg):** In `90d VOLATILITY_SPIKE`, Gold Peg CR drops to `0.4538x` during the first shock and then **deteriorates further to `0.3087x` by day 90** even though minting is halted (`CR < 1.0`). Because redemptions pay out full `1 mg XAU` worth of Pi (`-0.50%` melt tariff) from an already undercollateralized vault, early redeemers drain scarce Pi collateral, compounding insolvency for remaining mBZR holders.
2. **Blind Mint-Halt Failure Under Stale Oracles:** During `ORACLE_STALE` without a TTL circuit breaker, the on-chain protocol only observes `quotedCR` (which remains `>= 1.10x` while frozen), so `CR < 1.0` mint-halt protection **fails to trigger** while arbitrageurs extract `708k–2.13M Pi` in toxic mint/melt value.
3. **Counter-Cyclical Baseline Strength:** Under `VOLATILITY_SPIKE`, elevated redemptions and swap volume actually **increase** Baseline `1:1,000` CR from `1.1000x` to `1.1632x` via 50 bps melt tariff retention and 30% POL fee accrual.
4. **Pi-Compute Basket Resilience:** Even under severe congestion (`95%` relay/bandwidth utilization and `2.2x` fee velocity in `VOLATILITY_SPIKE`), damping (`beta = 0.25`) and the `±50 bps/day` step clamp keep `Min CR = 1.0477x` (`0` breach days), and telemetry staleness drain is `< 90 Pi` over 90 days (`< 0.08%` of vault).

---

## 5. Exact Break Conditions (`CR < 1.0000`)

### 5.1 Closed-Form Thresholds (`XAU = $2,650.00/oz`, `Pi = $0.5000`)

For a Pi-collateralized Gold Peg vault starting at `CR_0`:
- **Pure Pi drop break:** `P_pi < P_pi,0 / CR_0`
- **Pure XAU rally break:** `P_xau > P_xau,0 * CR_0`
- **Joint shock break:** `(P_xau / P_xau,0) / (P_pi / P_pi,0) > CR_0`
- **Oracle-stale arbitrage triggers:** Toxic mint arb triggers when stale underpricing exceeds **`30 bps`** (`swapFeeBps`); toxic melt arb triggers when stale overpricing exceeds **`50 bps`** (`meltTariffBps`).
- **Brownfield migration break:** Switching an existing `110,000 Pi` Mainnet vault backing `100,000,000 mBZR` directly to `1 mg XAU` immediately collapses CR to **`0.0064x`** (`16,929,895.68 Pi` instant deficit).

| Initial CR (`CR_0`) | Gold Max Pi Drop | Pi Break Price | Gold Max XAU Rally | XAU Break Price | Gold Max Pi Drop Given `XAU +15%` | Pi-Compute Basket Can Break? | Baseline Can Break? |
|---|---:|---:|---:|---:|---:|---|---|
| **`1.0500x`** | `-4.76%` | `$0.4761` | `+5.00%` | `$2,782.50` | **ALREADY BROKEN** | Yes (`11d+` sustained max ramp) | **No** |
| **`1.1000x`** | `-9.09%` | `$0.4545` | `+10.00%` | `$2,915.00` | **ALREADY BROKEN** | Yes (`21d+` sustained max ramp) | **No** |
| **`1.2500x`** | `-20.00%` | `$0.4000` | `+25.00%` | `$3,312.50` | `-8.00%` | **No (Corridor Capped @ `1.15x`)** | **No** |
| **`1.5000x`** | `-33.33%` | `$0.3333` | `+50.00%` | `$3,975.00` | `-23.34%` | **No (Corridor Capped @ `1.15x`)** | **No** |
| **`2.0000x`** | `-50.00%` | `$0.2500` | `+100.00%` | `$5,300.00` | `-42.50%` | **No (Corridor Capped @ `1.15x`)** | **No** |

> **Formal Solvency Guarantee for Pi-Compute Basket:** Because `maxBandBps = 11,500 bps` (`1.1500x`), any Pi-Compute Basket vault capitalized at `CR_0 >= 1.1500x` (or enforcing `effectiveIndexBps <= liveVaultCrBps`) is **mathematically incapable of breaking `CR >= 1.0`** from telemetry fluctuations alone.

---

## 6. Impact on the `1,000,000,000 mBZR` Hard Supply Cap & Headroom

Bazaar Republic's immutable `1,000,000,000 mBZR` supply ceiling was engineered so that full circulation absorbs exactly **`1,000,000 Pi`** of L1 vault collateral (`1 Pi = 1,000 mBZR`).

- **Baseline (`1:1,000`):** Remaining headroom at `100M` circulating is deterministically `900,000,000 mBZR` = `900,000.00 Pi`. Full `1B` cap = **`1,000,000.00 Pi`**.
- **Pi-Compute Basket (`[0.85x, 1.15x]`):** Full `1B` cap Pi requirement stays strictly inside **`850,000 Pi – 1,150,000 Pi`** (`1,057,700 Pi` peak across all 90d stress runs). Preserves Article III vault sizing with minimal reserve overhead (`+15%` max).
- **Digital Gold (`1 mg XAU`):** Destroys the Pi absorption predictability of the `1B` cap:
  - At `$2,650/oz` & `$0.50/Pi`, `1B mBZR` demands **`170,398,956.81 Pi`** (`170.4x` Mainnet cap design).
  - During the `VOLATILITY_SPIKE` trough (`Pi -45%`, `XAU +18%`), the same `1B` cap expands to **`398,481,607 Pi`** of implied vault liability.
  - At `$0.10/Pi`, `1B mBZR` demands **`851,994,784.06 Pi`**.
  - Conversely, every `1%` drop in `Pi/USD` reduces real Pi-denominated mint headroom without a single new mBZR being minted.

---

## 7. Concise Oracle & Compliance Trade-Off Recommendation Table

| Dimension | Baseline (`1 Pi = 1,000 mBZR`) | Digital Gold (`1 mBZR = 1 mg XAU`) | Pi-Compute Basket (E-Network Telemetry) |
|---|---|---|---|
| **Oracle Dependency** | **None** — deterministic `1:1,000` integer constant | **Dual exogenous oracles** (`XAU/USD` + `Pi/USD`); high CEX liquidity, manipulation & liveness risk | **Endogenous only** — signed SoloHost uptime, relay/storage/bandwidth, and swap/escrow fee telemetry |
| **Staleness / Arbitrage Surface** | **Zero** price-lag arbitrage | **Severe** — `>30 bps` lag triggers mint drain; `>50 bps` triggers melt drain; requires hard TTL halt + multi-source medianizer | **Bounded** — `±50 bps/day` step clamp + `50 bps` melt tariff neutralizes single-day lag arbitrage (`<90 Pi` over 90d) |
| **`CR >= 1.0` Solvency Resilience** | **Invariant** to external market shocks; melt tariffs strengthen CR during exits | **Fragile** — Pi `-9.09%` or XAU `+10%` breaks `1.10x` CR; `-45% Pi / +18% XAU` triggers `0.31x` redemption spiral | **Strong** — zero breaches at `1.10x` in all runs; **provably unbreakable** when `CR_0 >= 1.15x` or CR-capped |
| **1B Supply Cap Predictability** | **Exact `1,000,000 Pi`** max vault capacity | **Unbounded Pi liability** (`170.4M–398.5M Pi` at `$0.50` base/stress; `852M Pi` at `$0.10/Pi`) | **Tightly bounded** (`850,000–1,150,000 Pi` max vault capacity) |
| **Compliance & Regulatory Risk** | **Lowest** — closed-loop Pi utility unit; aligns with PiOS & Whitepaper V2.1 Platform Alignment | **High** — Asset-Referenced Token (MiCA ART), commodity-backed instrument (CFTC/SEC), physical gold custody & audit obligations | **Low–Medium** — internal compute-credit index; avoid yield/investment framing & retain non-monetary Testnet notice |
| **Verdict & Recommended Action** | **KEEP ON MAINNET** — preserve untouched Article III invariants and zero-oracle security | **NO-GO FOR MAINNET** — fundamentally incompatible with a Pi-only collateral vault; would require physical/custodial gold reserves & separate regulated entity | **TESTNET R&D ONLY** — feasible as a bounded Testnet telemetry experiment if paired with `CR_0 >= 1.15x`, VRF-attested telemetry, and live-CR ceiling cap |

---

## 8. Reproduction & Verification Commands

```powershell
# 1. TypeScript strict typecheck (zero errors)
npx tsc --noEmit

# 2. Run default Testnet feasibility simulation (XAU = $2,650/oz, Pi = $0.50, CR = 1.10x)
npx tsx scripts/sim-mbzr-gold-peg.ts

# 3. Run custom spot / Pi reference / CR stress configuration
npx tsx scripts/sim-mbzr-gold-peg.ts --xau-usd=3000 --pi-usd=0.25 --initial-cr-bps=12500

# 4. Emit full BigInt-safe JSON payload for downstream charts/audits
npx tsx scripts/sim-mbzr-gold-peg.ts --json
```
