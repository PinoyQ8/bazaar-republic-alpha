import { Db, MongoClient } from "mongodb";
import {
  EPOCH_REWARD_LEDGER_INDEXES,
  LIQUIDITY_POOL_COLLECTIONS,
  LIQUIDITY_POOL_ID,
  POOL_CONFIG_INDEXES,
  STAKE_POSITION_INDEXES,
  buildGenesisPoolConfig,
  buildInitialEpochLedger,
  DEFAULT_VAULT_CONTRACT_ID,
} from "./liquidityPoolSeed";

const LOCAL_MONGO_URI = "mongodb://127.0.0.1:27017/?directConnection=true";
const DEFAULT_DB_NAME = "bazaar_republic";

function resolveStakingDbName(uri: string): string {
  const explicit = (process.env.MONGODB_DB_NAME || "").trim();
  if (explicit) return explicit;
  try {
    const parsed = new URL(uri);
    const pathDb = parsed.pathname.replace(/^\/+/, "").split("/")[0]?.trim();
    if (pathDb) return decodeURIComponent(pathDb);
  } catch {
    // Fallback to default db name if URI has non-standard syntax
  }
  return DEFAULT_DB_NAME;
}

declare global {
  // eslint-disable-next-line no-var
  var __bazaarMongoClientPromise: Promise<MongoClient> | undefined;
  // eslint-disable-next-line no-var
  var __bazaarStakingEnsured: boolean | undefined;
}

function getCandidateMongoUri(): string {
  const configured = (process.env.MONGODB_URI || process.env.DATABASE_URL || "").trim();
  if (!configured || configured.includes("192.168.8.108")) {
    return LOCAL_MONGO_URI;
  }
  return configured;
}

async function connectWithFallback(): Promise<MongoClient> {
  const primaryUri = getCandidateMongoUri();
  const primaryClient = new MongoClient(primaryUri, { serverSelectionTimeoutMS: 2500 });

  try {
    await primaryClient.connect();
    return primaryClient;
  } catch (err: unknown) {
    await primaryClient.close().catch(() => {});
    if (primaryUri !== LOCAL_MONGO_URI) {
      const fallbackClient = new MongoClient(LOCAL_MONGO_URI, { serverSelectionTimeoutMS: 2500 });
      await fallbackClient.connect();
      return fallbackClient;
    }
    throw err;
  }
}

/**
 * Idempotently guarantees that `GENESIS_LP_1000_PI` and Epoch #1 exist using atomic
 * `$setOnInsert` upserts so cold starts and concurrent requests never fail with 404 or E11000.
 */
export async function ensureGenesisPoolAndEpoch(db: Db): Promise<void> {
  const now = new Date();
  const configCol = db.collection(LIQUIDITY_POOL_COLLECTIONS.config);
  const epochsCol = db.collection(LIQUIDITY_POOL_COLLECTIONS.epochs);

  await Promise.all([
    configCol.updateOne(
      { poolId: LIQUIDITY_POOL_ID },
      { $setOnInsert: buildGenesisPoolConfig(now, DEFAULT_VAULT_CONTRACT_ID) },
      { upsert: true }
    ),
    epochsCol.updateOne(
      { epochNumber: 1 },
      { $setOnInsert: buildInitialEpochLedger(1, now) },
      { upsert: true }
    ),
  ]);
}

export async function getStakingDb(): Promise<Db> {
  if (!global.__bazaarMongoClientPromise) {
    global.__bazaarMongoClientPromise = connectWithFallback().catch((err) => {
      global.__bazaarMongoClientPromise = undefined;
      throw err;
    });
  }

  const client = await global.__bazaarMongoClientPromise;
  const dbName = resolveStakingDbName(getCandidateMongoUri());
  const db = client.db(dbName);

  if (!global.__bazaarStakingEnsured) {
    await Promise.all([
      db
        .collection(LIQUIDITY_POOL_COLLECTIONS.config)
        .createIndexes(POOL_CONFIG_INDEXES)
        .catch(() => null),
      db
        .collection(LIQUIDITY_POOL_COLLECTIONS.stakes)
        .createIndexes(STAKE_POSITION_INDEXES)
        .catch(() => null),
      db
        .collection(LIQUIDITY_POOL_COLLECTIONS.epochs)
        .createIndexes(EPOCH_REWARD_LEDGER_INDEXES)
        .catch(() => null),
    ]);

    await ensureGenesisPoolAndEpoch(db);
    global.__bazaarStakingEnsured = true;
  }

  return db;
}

export function safeBigInt(value: string | number | bigint | undefined | null, fallback = 0n): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return Number.isFinite(value) ? BigInt(Math.trunc(value)) : fallback;
  if (typeof value === "string" && value.trim().length > 0) {
    try {
      return BigInt(value.trim());
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export function generateStakeId(nowMs: number = Date.now()): string {
  const suffix = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `LP_STK_${Math.floor(nowMs / 1000)}_${suffix}`;
}