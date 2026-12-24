import { NextRequest, NextResponse } from "next/server";
import {
  ensureGenesisPoolAndEpoch,
  getStakingDb,
  safeBigInt,
} from "@/app/lib/db/stakingDbHelper";
import {
  EPOCH_REWARD_LEDGER_INDEXES,
  EpochRewardLedgerRecord,
  LIQUIDITY_POOL_COLLECTIONS,
  LIQUIDITY_POOL_ID,
  LiquidityPoolConfigRecord,
  StakePositionRecord,
} from "@/app/lib/db/liquidityPoolSeed";
import {
  computeCollateralRatioBps,
  format7Decimals,
  GLOBAL_POOL_CAP_PI_STROOPS,
  piStroopsToMbzrSubunits,
} from "@/app/lib/economics/liquidityPoolMath";
import {
  evaluateGenesisPoolTokenomics,
  loadGenesisTokenomicsConfig,
} from "@/app/lib/economics/dynamicTokenomicsEngine";

export async function GET(req: NextRequest) {
  try {
    const db = await getStakingDb();
    const pioneerUid = req.nextUrl.searchParams.get("pioneerUid")?.trim();

    let poolDoc = (await db
      .collection<LiquidityPoolConfigRecord>(LIQUIDITY_POOL_COLLECTIONS.config)
      .findOne({ poolId: LIQUIDITY_POOL_ID })) as LiquidityPoolConfigRecord | null;

    if (!poolDoc) {
      await ensureGenesisPoolAndEpoch(db);
      poolDoc = (await db
        .collection<LiquidityPoolConfigRecord>(LIQUIDITY_POOL_COLLECTIONS.config)
        .findOne({ poolId: LIQUIDITY_POOL_ID })) as LiquidityPoolConfigRecord | null;
    }

    if (!poolDoc) {
      return NextResponse.json(
        { success: false, error: "LiquidityPoolConfig GENESIS_LP_1000_PI not initialized." },
        { status: 404 }
      );
    }

    const totalStakedPiStroops = safeBigInt(poolDoc.totalStakedPiStroops);
    const totalUnbondingPiStroops = safeBigInt(poolDoc.totalUnbondingPiStroops);
    const activeMbzrIssuedSubunits = safeBigInt(poolDoc.activeMbzrIssuedSubunits);
    const polReservePiStroops = safeBigInt(poolDoc.polReservePiStroops);
    const polReserveMbzrSubunits = safeBigInt(poolDoc.polReserveMbzrSubunits);
    const globalCapPiStroops = safeBigInt(poolDoc.globalCapPiStroops, GLOBAL_POOL_CAP_PI_STROOPS);

    const remainingGlobalCapPiStroops =
      globalCapPiStroops > totalStakedPiStroops
        ? globalCapPiStroops - totalStakedPiStroops
        : 0n;

    const collateralRatioBps = computeCollateralRatioBps(
      totalStakedPiStroops,
      activeMbzrIssuedSubunits
    );

    const activeEpoch = (await db
      .collection<EpochRewardLedgerRecord>(LIQUIDITY_POOL_COLLECTIONS.epochs)
      .findOne(
        { poolId: LIQUIDITY_POOL_ID, status: "OPEN" },
        { sort: { epochNumber: -1 } }
      )) as EpochRewardLedgerRecord | null;

    let stakes: StakePositionRecord[] = [];
    if (pioneerUid) {
      stakes = (await db
        .collection<StakePositionRecord>(LIQUIDITY_POOL_COLLECTIONS.stakes)
        .find({ poolId: LIQUIDITY_POOL_ID, pioneerUid })
        .sort({ stakedAt: -1 })
        .toArray()) as StakePositionRecord[];
    }

    const tokenomicsConfig = await loadGenesisTokenomicsConfig(db, LIQUIDITY_POOL_ID);
    const tokenomicsResult = evaluateGenesisPoolTokenomics({
      pool: poolDoc,
      activeEpoch,
      config: tokenomicsConfig,
      pioneer:
        stakes.length > 0
          ? {
              uid: pioneerUid || undefined,
              uptimePercentage: stakes[0].uptimeShieldPct,
            }
          : undefined,
    });

    return NextResponse.json({
      success: true,
      pool: {
        ...poolDoc,
        remainingGlobalCapPiStroops: remainingGlobalCapPiStroops.toString(),
        remainingGlobalCapPiFormatted: format7Decimals(remainingGlobalCapPiStroops),
        totalStakedPiFormatted: format7Decimals(totalStakedPiStroops),
        totalUnbondingPiFormatted: format7Decimals(totalUnbondingPiStroops),
        activeMbzrIssuedFormatted: format7Decimals(activeMbzrIssuedSubunits),
        polReservePiFormatted: format7Decimals(polReservePiStroops),
        polReserveMbzrFormatted: format7Decimals(polReserveMbzrSubunits),
        impliedMaxBackingMbzrSubunits: piStroopsToMbzrSubunits(globalCapPiStroops).toString(),
        collateralRatioBps: collateralRatioBps.toString(),
        collateralRatioPct: (Number(collateralRatioBps) / 100).toFixed(2),
      },
      activeEpoch,
      stakes,
      tokenomics: {
        poolGuardrails: {
          poolId: tokenomicsResult.poolGuardrails.poolId,
          status: tokenomicsResult.poolGuardrails.status,
          pegRatioMbzrPerPi: tokenomicsResult.poolGuardrails.pegRatioMbzrPerPi.toString(),
          pegInvariantOk: tokenomicsResult.poolGuardrails.pegInvariantOk,
          poolCapOk: tokenomicsResult.poolGuardrails.poolCapOk,
          effectivePoolCapPiStroops:
            tokenomicsResult.poolGuardrails.effectivePoolCapPiStroops.toString(),
          remainingPoolCapPiStroops:
            tokenomicsResult.poolGuardrails.remainingPoolCapPiStroops.toString(),
          poolUtilizationBps:
            tokenomicsResult.poolGuardrails.poolUtilizationBps.toString(),
        },
        uptimeShield: {
          uptimePercentage: tokenomicsResult.uptimeShield.uptimePercentage,
          status: tokenomicsResult.uptimeShield.status,
          minUptimeThresholdPct: tokenomicsResult.uptimeShield.minUptimeThresholdPct,
          targetUptimeShieldPct: tokenomicsResult.uptimeShield.targetUptimeShieldPct,
          activityMultiplierBps:
            tokenomicsResult.uptimeShield.activityMultiplierBps.toString(),
        },
        telemetry: tokenomicsResult.telemetry,
      },
      indexedCollections: Object.keys(EPOCH_REWARD_LEDGER_INDEXES).length > 0 ? LIQUIDITY_POOL_COLLECTIONS : undefined,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load staking pool state.";
    console.error("[GET /api/staking/pool]", err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}