// Location: scripts/run-invariants.mjs
// Cross-platform runner for Bazaar Republic's offline, deterministic Web3 invariant suites.
// Runs without external network calls, DB connections, or secrets so it is safe in GitHub Actions CI.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const TSX_CLI = path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");

if (!fs.existsSync(TSX_CLI)) {
  console.error(`[INVARIANTS] Missing tsx CLI at ${TSX_CLI}. Run npm ci first.`);
  process.exit(1);
}

const SUITES = [
  {
    name: "Dynamic Tokenomics Engine",
    script: "scripts/verify-dynamic-tokenomics.ts",
  },
  {
    name: "Genesis LP Pool & Swap Quota",
    script: "scripts/verify-genesis-pool-tokenomics.ts",
  },
  {
    name: "Pi Horizon Block Explorer Metrics",
    script: "scripts/verify-pi-horizon-stats.ts",
  },
  {
    name: "Mainnet Test-Lab MESH Adjudicator Presets",
    script: "scripts/verify-mainnet-test-lab.ts",
  },
  {
    name: "Global 6 Multi-Lingual & RTL Parity",
    script: "scripts/verify-i18n-global6.ts",
  },
  {
    name: "Marketplace Standard Categories & Schema Alignment",
    script: "scripts/verify-marketplace-categories.ts",
  },
  {
    name: "Global 6 Academy Curriculum & 6-Lesson Parity",
    script: "scripts/verify-academy-curriculum-i18n.ts",
  },
  {
    name: "Global 6 Demo, Test-Lab, Privacy & Terms Parity",
    script: "scripts/verify-demo-legal-i18n.ts",
  },
  {
    name: "Admin, Seed, Diag & Cron Route Auth Guards",
    script: "scripts/verify-admin-seed-route-guards.ts",
  },
  {
    name: "Escrow 48h Timelock, Dispute SLA & Ledger Reconciliation",
    script: "scripts/verify-escrow-timelock-reconciliation.ts",
  },
  {
    name: "P2 Marketplace Media, Order Chat & Verified Reviews",
    script: "scripts/verify-marketplace-commerce-p2.ts",
  },
  {
    name: "P3 Rate Limiting, Observability & Mainnet Readiness Gates",
    script: "scripts/verify-p3-security-readiness.ts",
  },
  {
    name: "P4 Sovereign V2 (Soroban DAO, BQV PQC & 384px Global 6 Spec)",
    script: "scripts/verify-p4-sovereign-v2.ts",
  },
  {
    name: "Academy Virtual Marketplace Lab (48h Escrow, Chat, 5-Elder & Review)",
    script: "scripts/verify-virtual-marketplace-lab.ts",
  },
  {
    name: "Country-Adaptive Dynamic Taxation & Fiscal Cushion Engine",
    script: "scripts/verify-country-adaptive-tax.ts",
  },
  {
    name: "Pi Ecosystem Utility, Pioneer Retention & RFC-004 Subscription Rail",
    script: "scripts/verify-pi-ecosystem-retention.ts",
  },
  {
    name: "Pi Mainnet On-Chain Data Analytics & 100B Supply Audit",
    script: "scripts/verify-pi-mainnet-analytics.ts",
  },
  {
    name: "Multi-Tenant B2B Partner Escrow-as-a-Service Gateway",
    script: "scripts/verify-b2b-partner-escrow-gateway.ts",
  },
  {
    name: "Pi Tri-Resource Service Network (Nodes + Merchants + Pioneer Time)",
    script: "scripts/verify-tri-resource-services.ts",
  },
  {
    name: "Phase 1 Contactless Palm-Handshake (ISO 24745 BioHash + RM(1,4) ECC)",
    script: "scripts/verify-palm-handshake-phase1.ts",
  },
  {
    name: "Phase 2 Soroban POS Palm Allowance (1:1 Lookup + PBKDF2 PIN + FootprintGuard)",
    script: "scripts/verify-soroban-pos-palm-allowance.ts",
  },
  {
    name: "Phase 3 Dual-Modal NIR+RGB USB Puck & PiVerify Zero-PII Oracle",
    script: "scripts/verify-palm-phase3-nir-piverify.ts",
  },
  {
    name: "Pioneer 4-Mode Theme Engine & WCAG AA Auto-Contrast Studio",
    script: "scripts/verify-pioneer-custom-theme.ts",
  },
];

let passed = 0;

console.log("=== BAZAAR REPUBLIC DETERMINISTIC WEB3 INVARIANT SUITE ===\n");

for (const suite of SUITES) {
  const fullPath = path.join(ROOT, suite.script);
  if (!fs.existsSync(fullPath)) {
    console.error(`[FAIL] Missing suite file: ${suite.script}`);
    process.exit(1);
  }

  console.log(`--- Running: ${suite.name} (${suite.script}) ---`);
  const result = spawnSync(process.execPath, [TSX_CLI, fullPath], {
    cwd: ROOT,
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_ENV: "test",
    },
  });

  if (result.error) {
    console.error(`[FAIL] ${suite.name} spawn error:`, result.error);
    process.exit(1);
  }

  if (result.status !== 0) {
    console.error(`[FAIL] ${suite.name} exited with code ${result.status}`);
    process.exit(result.status ?? 1);
  }

  passed += 1;
  console.log("");
}

console.log(`=== ALL ${passed}/${SUITES.length} DETERMINISTIC INVARIANT SUITES PASSED ===`);
