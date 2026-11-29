import fs from "node:fs";
import path from "node:path";

const filePath = path.resolve("app/components/PioneerAuthGate.tsx");
let content = fs.readFileSync(filePath, "utf8").replace(/\r\n/g, "\n");

if (content.includes("SOLOHOST_OFFLINE_POS_FALLBACK")) {
  console.log("✅ SOLOHOST_OFFLINE_POS_FALLBACK already present in PioneerAuthGate.tsx");
} else {
  const target = "authAttempted.current = true;";
  const idx = content.indexOf(target);
  if (idx === -1) {
    throw new Error("Could not locate authAttempted.current = true; in PioneerAuthGate.tsx");
  }

  const offlineFallback = `// SOLOHOST_OFFLINE_POS_FALLBACK
    const host = typeof window !== "undefined" ? window.location.hostname : "";
    const isLocalNode =
      host === "localhost" ||
      host === "127.0.0.1" ||
      host.startsWith("192.168.") ||
      host.endsWith(".local");
    const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;

    if (isLocalNode && isOffline && !pioneer.isAuthenticated) {
      const cachedUid =
        window.localStorage.getItem("mesh_pioneer_uid") ||
        "GAU5Y5UWUQ5ETIEI5HWVJR7VDMXUETTSKQ4UKOIIGIW6GVIMCR354UJ3";
      const cachedUser =
        window.localStorage.getItem("mesh_pioneer_id") || "PinoyQ8_SoloHost_POS";

      authAttempted.current = true;
      login({
        uid: cachedUid,
        username: cachedUser,
        status: "ACTIVE",
        tier: "BAZAAR_FOUNDER",
      } as any);
      if (onLinkEstablished) onLinkEstablished(cachedUid);
      setIsAuthenticating(false);
      return;
    }

    authAttempted.current = true;`;

  content = content.replace(target, offlineFallback);
  fs.writeFileSync(filePath, content, "utf8");
  console.log("✅ Patched app/components/PioneerAuthGate.tsx with SOLOHOST_OFFLINE_POS_FALLBACK");
}