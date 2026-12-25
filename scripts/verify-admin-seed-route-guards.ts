// Location: scripts/verify-admin-seed-route-guards.ts
// Deterministic CI invariant verifying that every admin, mesh-admin, seed,
// debug, diag, and cron API route under app/api is explicitly guarded (or retired with 410),
// and that internal cron dispatch never forwards PI_API_KEY in request bodies.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const API_DIR = path.join(ROOT, "app", "api");

function collectRouteFiles(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectRouteFiles(full));
    } else if (entry.isFile() && entry.name === "route.ts") {
      results.push(full);
    }
  }
  return results;
}

const SENSITIVE_ROUTE_PATTERN =
  /(^|\/)(admin|mesh-admin|cron|debug)\/|\/(seed|mesh-seed|diag|db-test|test-write|genesis-reset)\/route\.ts$/;

const APPROVED_GUARD_PATTERN =
  /authorizeMutatingRoute\s*\(|rejectIfUnauthenticatedDevSeedRoute\s*\(|authorizeCron\s*\(|safeEqualSecret\s*\(|isVerifiedFounderUid\s*\(/;

const RETIRED_410_PATTERN = /status:\s*410/;

const allRoutes = collectRouteFiles(API_DIR);
const sensitiveRoutes = allRoutes.filter((fullPath) => {
  const rel = path.relative(API_DIR, fullPath).replace(/\\/g, "/");
  return SENSITIVE_ROUTE_PATTERN.test(rel);
});

assert.ok(
  sensitiveRoutes.length >= 10,
  `Expected at least 10 sensitive admin/seed/debug/cron routes, found ${sensitiveRoutes.length}`
);

const unguarded: string[] = [];

for (const fullPath of sensitiveRoutes) {
  const rel = path.relative(ROOT, fullPath).replace(/\\/g, "/");
  const source = fs.readFileSync(fullPath, "utf8");
  const isRetired = RETIRED_410_PATTERN.test(source);
  const hasGuard = APPROVED_GUARD_PATTERN.test(source);

  if (!isRetired && !hasGuard) {
    unguarded.push(rel);
  }
}

assert.deepEqual(
  unguarded,
  [],
  `Found unguarded sensitive admin/seed/debug/diag/cron routes: ${unguarded.join(", ")}`
);

// Explicit regression check: cron-trigger must never forward PI_API_KEY
const cronTriggerPath = path.join(
  API_DIR,
  "mesh-admin",
  "cron-trigger",
  "route.ts"
);
assert.ok(fs.existsSync(cronTriggerPath), "Missing mesh-admin/cron-trigger/route.ts");
const cronTriggerSrc = fs.readFileSync(cronTriggerPath, "utf8");
assert.ok(
  !/PI_API_KEY/.test(cronTriggerSrc),
  "app/api/mesh-admin/cron-trigger/route.ts must never forward PI_API_KEY"
);
assert.ok(
  /safeEqualSecret/.test(cronTriggerSrc),
  "app/api/mesh-admin/cron-trigger/route.ts must verify CRON_SECRET with safeEqualSecret"
);

console.log(
  `[PASS] Verified ${sensitiveRoutes.length} sensitive admin/seed/debug/diag/cron API routes are guarded or retired (410), and cron-trigger uses constant-time CRON_SECRET auth with zero PI_API_KEY forwarding.`
);
