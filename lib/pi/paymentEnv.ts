export type MeshNetwork = "testnet" | "mainnet";
export type AppRealm = "ACADEMY" | "REPUBLIC";

export interface ResolvedMeshEnv {
  network: MeshNetwork;
  realm: AppRealm;
  networkLabel: string;
  sandbox: boolean;
  piApiBaseUrl: string;
  rpcUrl: string;
  networkPassphrase: string;
  /** Server-only Pi Platform API key. Never serialize or send to client components. */
  piApiKey: string;
}

const TESTNET_HOSTS = new Set([
  "bazaarrepublic3496.pinet.com",
  "mesh-academy-alpha.vercel.app",
]);

const MAINNET_HOSTS = new Set([
  "bazaardao6650.pinet.com",
  "project-bazaar-mainnet.vercel.app",
]);

function isMainnetHostname(host: string): boolean {
  if (!host) return false;
  if (MAINNET_HOSTS.has(host)) return true;
  if (host.endsWith(".bazaardao6650.pinet.com")) return true;
  if (host.endsWith(".project-bazaar-mainnet.vercel.app")) return true;
  return false;
}

type HeaderReadableRequest = {
  headers: {
    get(name: string): string | null;
  };
};

function extractHostCandidatesFromReq(req?: HeaderReadableRequest | null): string[] {
  if (!req?.headers) return [];
  const rawValues = [
    req.headers.get("origin"),
    req.headers.get("x-forwarded-host"),
    req.headers.get("host"),
  ];
  const candidates: string[] = [];
  for (const val of rawValues) {
    if (!val) continue;
    for (const part of val.split(",")) {
      const normalized = normalizeHost(part);
      if (normalized) candidates.push(normalized);
    }
  }
  return candidates;
}

function normalizeHost(rawHost?: string | null): string {
  if (!rawHost) return "";
  const firstCandidate = rawHost.split(",")[0] ?? "";
  return firstCandidate
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .split("/")[0]
    .split(":")[0];
}

export function resolveMeshNetwork(options?: {
  req?: HeaderReadableRequest | null;
  hostOrOrigin?: string | null;
  explicitNetwork?: string | null;
}): MeshNetwork {
  const explicit = options?.explicitNetwork?.trim().toLowerCase();
  if (explicit === "mainnet" || explicit === "main") return "mainnet";
  if (explicit === "testnet" || explicit === "test" || explicit === "sandbox") {
    return "testnet";
  }

  const candidates = options?.hostOrOrigin
    ? options.hostOrOrigin
        .split(",")
        .map((part) => normalizeHost(part))
        .filter(Boolean)
    : extractHostCandidatesFromReq(options?.req);

  for (const host of candidates) {
    if (isMainnetHostname(host)) return "mainnet";
  }
  for (const host of candidates) {
    if (TESTNET_HOSTS.has(host)) return "testnet";
  }

  return process.env.NEXT_PUBLIC_PI_SANDBOX === "false" ? "mainnet" : "testnet";
}

export function getMeshServerEnv(options?: {
  req?: HeaderReadableRequest | null;
  hostOrOrigin?: string | null;
  explicitNetwork?: string | null;
  requireApiKey?: boolean;
}): ResolvedMeshEnv {
  if (typeof window !== "undefined") {
    throw new Error(
      "getMeshServerEnv() must only be called on the server—never in browser/client code."
    );
  }

  const network = resolveMeshNetwork(options);
  const isMainnet = network === "mainnet";

  const piApiKey = isMainnet
    ? (process.env.PI_MAINNET_API_KEY || "").trim()
    : (
        process.env.PI_TESTNET_API_KEY ||
        (process.env.NEXT_PUBLIC_PI_SANDBOX !== "false"
          ? process.env.PI_API_KEY
          : "") ||
        ""
      ).trim();

  if (options?.requireApiKey && !piApiKey) {
    throw new Error(
      `Missing server Pi API key for ${network.toUpperCase()} (${
        isMainnet ? "PI_MAINNET_API_KEY" : "PI_TESTNET_API_KEY"
      }).`
    );
  }

  const rawMainnetRpc = (process.env.MAINNET_SOROBAN_RPC_URL || "").trim();
  const rpcUrl = isMainnet
    ? rawMainnetRpc && !/testnet/i.test(rawMainnetRpc)
      ? rawMainnetRpc
      : "https://api.mainnet.minepi.com"
    : (
        process.env.TESTNET_SOROBAN_RPC_URL ||
        process.env.SOROBAN_RPC_URL ||
        process.env.NEXT_PUBLIC_SOROBAN_RPC_URL ||
        "https://rpc.testnet.minepi.com"
      ).trim();

  const networkPassphrase = isMainnet
    ? (process.env.MAINNET_NETWORK_PASSPHRASE || "Pi Mainnet").trim()
    : (
        process.env.TESTNET_NETWORK_PASSPHRASE ||
        process.env.STELLAR_NETWORK_PASSPHRASE ||
        process.env.NEXT_PUBLIC_PI_NETWORK_PASSPHRASE ||
        "Pi Testnet"
      ).trim();

  const piApiBaseUrl = isMainnet
    ? (process.env.PI_MAINNET_API_URL || "https://api.minepi.com/v2").trim()
    : (
        process.env.PI_TESTNET_API_URL ||
        process.env.PI_API_URL ||
        "https://api.minepi.com/v2"
      ).trim();

  const networkLabel = isMainnet
    ? (
        process.env.NEXT_PUBLIC_MAINNET_NETWORK_LABEL ||
        "Bazaar Republic (Mainnet)"
      ).trim()
    : (
        process.env.NEXT_PUBLIC_TESTNET_NETWORK_LABEL ||
        process.env.NEXT_PUBLIC_NETWORK_LABEL ||
        "MESH Academy (Testnet)"
      ).trim();

  return {
    network,
    realm: isMainnet ? "REPUBLIC" : "ACADEMY",
    networkLabel,
    sandbox: !isMainnet,
    piApiBaseUrl,
    rpcUrl,
    networkPassphrase,
    piApiKey,
  };
}

function extractSafeDatabaseName(rawUri?: string | null): string | null {
  if (!rawUri || typeof rawUri !== "string") return null;
  const trimmed = rawUri.trim();
  if (!trimmed) return null;
  const withoutQuery = trimmed.split("?")[0] || "";
  const afterScheme = withoutQuery.replace(/^mongodb(?:\+srv)?:\/\//i, "");
  const slashIdx = afterScheme.indexOf("/");
  if (slashIdx < 0) return null;
  const dbName = afterScheme.slice(slashIdx + 1).split("/")[0]?.trim() || "";
  return /^[a-zA-Z0-9_-]{1,64}$/.test(dbName) ? dbName : null;
}

export interface RuntimeRealmDiagnostics {
  network: MeshNetwork;
  realm: AppRealm;
  piSandbox: boolean;
  sandboxEnvMismatch: boolean;
  databaseName: string | null;
  mongoUriDatabaseName: string | null;
  dbUriNameMismatch: boolean;
  sharedTestnetDbSuspected: boolean;
  warnings: string[];
}

/**
 * Non-destructive runtime diagnostics for /api/health, /api/mesh/health, and /api/runtime-config.
 * Never exposes credentials or raw connection strings—only sanitized DB names and isolation flags.
 */
export function buildRuntimeRealmDiagnostics(
  meshEnv: Pick<ResolvedMeshEnv, "network" | "realm" | "sandbox">
): RuntimeRealmDiagnostics {
  const isMainnet = meshEnv.network === "mainnet";
  const piSandbox = isMainnet ? false : Boolean(meshEnv.sandbox);
  const sandboxEnvMismatch =
    isMainnet && process.env.NEXT_PUBLIC_PI_SANDBOX !== "false";
  const primaryDbName = extractSafeDatabaseName(process.env.DATABASE_URL || null);
  const mongoUriDatabaseName = extractSafeDatabaseName(process.env.MONGODB_URI || null);
  const databaseName = primaryDbName || mongoUriDatabaseName;
  const dbUriNameMismatch = Boolean(
    primaryDbName && mongoUriDatabaseName && primaryDbName !== mongoUriDatabaseName
  );
  const sharedTestnetDbSuspected =
    isMainnet &&
    Boolean(
      (primaryDbName && /(alpha|testnet|sandbox|academy|dev)/i.test(primaryDbName)) ||
        (mongoUriDatabaseName &&
          /(alpha|testnet|sandbox|academy|dev)/i.test(mongoUriDatabaseName))
    );

  const warnings: string[] = [];
  if (sandboxEnvMismatch) {
    warnings.push(
      "MAINNET_SANDBOX_ENV_MISMATCH: NEXT_PUBLIC_PI_SANDBOX is not 'false' on Mainnet host."
    );
  }
  if (dbUriNameMismatch) {
    warnings.push(
      `DB_URI_NAME_MISMATCH: DATABASE_URL targets '${primaryDbName}' while MONGODB_URI targets '${mongoUriDatabaseName}'.`
    );
  }
  if (sharedTestnetDbSuspected && databaseName) {
    warnings.push(
      `MAINNET_SHARED_TESTNET_DB_SUSPECTED: Mainnet DATABASE_URL targets '${databaseName}'.`
    );
  }

  return {
    network: meshEnv.network,
    realm: meshEnv.realm,
    piSandbox,
    sandboxEnvMismatch,
    databaseName,
    mongoUriDatabaseName,
    dbUriNameMismatch,
    sharedTestnetDbSuspected,
    warnings,
  };
}