// Lightweight CommonJS delegate wrapper around canonical scripts/bzr-ttl-keeper.ts.
// Replaces legacy unconditional 1.0 Pi CLI execution with threshold-checked SDK upkeep,
// relative ExtendFootprintTTLOp, RestoreFootprintOp, and --dry-run / --once flags.

const { spawnSync } = require("node:child_process");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..");
const keeperTsPath = path.resolve(__dirname, "bzr-ttl-keeper.ts");
const forwardedArgs = process.argv.slice(2);

let tsxCli;
try {
  tsxCli = require.resolve("tsx/cli", { paths: [repoRoot] });
} catch {
  tsxCli = path.resolve(repoRoot, "node_modules", "tsx", "dist", "cli.mjs");
}

const result = spawnSync(process.execPath, [tsxCli, keeperTsPath, ...forwardedArgs], {
  stdio: "inherit",
  cwd: repoRoot,
  env: process.env,
});

if (result.error) {
  console.error("❌ [BZR-TTL-KEEPER.CJS] Failed to delegate to bzr-ttl-keeper.ts:", result.error.message);
  process.exit(1);
}

process.exit(typeof result.status === "number" ? result.status : 0);
