/**
 * Bazaar Republic — Dynamic Tokenomics Engine
 * Optional MongoDB Config Store Adapter (GENESIS_LP_1000_PI)
 *
 * Read-safe persistence adapter backed by the isolated "DynamicTokenomicsConfig"
 * collection. Never mutates live ledger balances, stake positions, escrow records,
 * auth records, or vault contracts.
 */

import type { Db } from "mongodb";
import { GENESIS_LP_POOL_ID } from "./genesisPoolAdapter";
import { createDefaultTokenomicsConfig } from "./overrides";
import {
  DynamicTokenomicsConfig,
  SerializedTokenomicsConfig,
  deserializeTokenomicsConfig,
  serializeTokenomicsConfig,
} from "./schema";
import { TokenomicsConfigStore } from "./service";

export const DYNAMIC_TOKENOMICS_CONFIG_COLLECTION =
  "DynamicTokenomicsConfig" as const;

interface StoredTokenomicsConfigDoc {
  poolId: string;
  config: SerializedTokenomicsConfig;
  updatedAt: Date;
}

export class MongoTokenomicsConfigStore implements TokenomicsConfigStore {
  private readonly db: Db;
  private readonly poolId: string;

  constructor(db: Db, poolId: string = GENESIS_LP_POOL_ID) {
    this.db = db;
    this.poolId = poolId;
  }

  async load(): Promise<DynamicTokenomicsConfig> {
    const col = this.db.collection<StoredTokenomicsConfigDoc>(
      DYNAMIC_TOKENOMICS_CONFIG_COLLECTION
    );
    const doc = await col.findOne({ poolId: this.poolId });
    if (!doc?.config) {
      return createDefaultTokenomicsConfig();
    }
    return deserializeTokenomicsConfig(doc.config);
  }

  async save(config: DynamicTokenomicsConfig): Promise<void> {
    const col = this.db.collection<StoredTokenomicsConfigDoc>(
      DYNAMIC_TOKENOMICS_CONFIG_COLLECTION
    );
    const serialized = serializeTokenomicsConfig(config);
    await col.updateOne(
      { poolId: this.poolId },
      {
        $set: {
          poolId: this.poolId,
          config: serialized,
          updatedAt: new Date(),
        },
      },
      { upsert: true }
    );
  }
}

/**
 * Safely load the active DynamicTokenomicsConfig for GENESIS_LP_1000_PI (read-only).
 * Falls back cleanly to the v1.0.0 AUTO baseline if no config document has been stored.
 */
export async function loadGenesisTokenomicsConfig(
  db: Db,
  poolId: string = GENESIS_LP_POOL_ID
): Promise<DynamicTokenomicsConfig> {
  try {
    const store = new MongoTokenomicsConfigStore(db, poolId);
    return await store.load();
  } catch (err) {
    console.warn(
      "[TOKENOMICS] Falling back to default AUTO config due to config load error:",
      err
    );
    return createDefaultTokenomicsConfig();
  }
}
