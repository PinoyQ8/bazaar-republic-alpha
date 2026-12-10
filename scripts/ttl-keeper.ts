// Lightweight delegate wrapper around canonical scripts/bzr-ttl-keeper.ts.
// Preserves legacy one-shot behavior (--once by default) while inheriting
// Pi Testnet Protocol 30 config, relative ExtendFootprintTTLOp, RestoreFootprintOp,
// env thresholds, and --dry-run support.

import { runTtlKeeperMain } from "./bzr-ttl-keeper";

const forwardedArgs = process.argv.slice(2);
if (!forwardedArgs.includes("--loop") && !forwardedArgs.includes("--once")) {
  forwardedArgs.push("--once");
}

runTtlKeeperMain(forwardedArgs.filter((arg) => arg !== "--loop")).catch((err) => {
  console.error("❌ [TTL-KEEPER-WRAPPER Error]:", err?.message || err);
  process.exit(1);
});
