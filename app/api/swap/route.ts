import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { rejectOnMainnetListingHost } from "@/lib/mainnetListingGuard";
import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import { getStakingDb } from "@/app/lib/db/stakingDbHelper";
import {
  buildGenesisPoolConfig,
  buildInitialEpochLedger,
  EpochRewardLedgerRecord,
  LIQUIDITY_POOL_COLLECTIONS,
  LIQUIDITY_POOL_ID,
  LiquidityPoolConfigRecord,
} from "@/app/lib/db/liquidityPoolSeed";
import {
  format7Decimals,
  parseDecimalTo7Decimals,
  SwapDirection,
} from "@/app/lib/economics/liquidityPoolMath";
import { accumulateEpochFee } from "@/app/lib/economics/epochSettlementHelper";
import {
  evaluateGenesisSwapQuota,
  loadGenesisTokenomicsConfig,
  PioneerQuotaProfileInput,
  serializeSwapQuotaTelemetry,
} from "@/app/lib/economics/dynamicTokenomicsEngine";
import {
  findPioneerNodeByIdentifier,
  isPioneerNodeSanctioned,
  LIFETIME_MINT_CAP_PI,
  normalizeMbzrBalanceFields,
  PioneerBalanceSnapshot,
  toPioneerBalanceSnapshot,
} from "@/lib/economics/pioneerBalance";
import {
  PASSPORT_COOKIE_NAME,
  verifyPassportToken,
} from "@/lib/auth/founderPassport";
import { readMeshSessionCookie } from "@/lib/solohost-auth";
import { verifyEscrowCaller } from "@/lib/escrow/escrowAuth";
import { resolveMeshNetwork } from "@/lib/pi/paymentEnv";

export const dynamic = "force-dynamic";

interface SwapRequestBody {
  direction?: SwapDirection;
  amount?: string | number;
  amountUnits?: string | number;
  rebateBps?: string | number;
  exactPeg?: boolean;
  feeFree?: boolean;
  previewOnly?: boolean;
  uid?: string;
  pioneerUid?: string;
  txHash?: string;
}

const ANONYMOUS_SWAP_IDS = new Set([
  "",
  "anonymous",
  "mesh_swap_testnet",
  "mesh_swap_mainnet",
]);

async function resolveSwapSessionCaller(
  req: NextRequest,
  body: SwapRequestBody
): Promise<{
  uid: string;
  username: string | null;
  isSteward: boolean;
} | null> {
  const passportRaw = req.cookies.get(PASSPORT_COOKIE_NAME)?.value;
  const passport = verifyPassportToken(passportRaw);
  if (passport?.uid) {
    const tierUpper = String(passport.tier || "").trim().toUpperCase();
    return {
      uid: passport.uid,
      username: passport.username || null,
      isSteward:
        Boolean(passport.isFounder) ||
        tierUpper === "BAZAAR_FOUNDER" ||
        tierUpper === "GENESIS" ||
        tierUpper === "GENESIS_ELDER" ||
        tierUpper === "GENESIS_100",
    };
  }

  const meshUid = readMeshSessionCookie(req);
  if (meshUid) {
    const callerNode = await prisma.pioneerNode
      .findUnique({
        where: { uid: meshUid },
        select: { uid: true, username: true, tier: true, isFounder: true },
      })
      .catch(() => null);
    const tierUpper = String(callerNode?.tier || "").trim().toUpperCase();
    return {
      uid: meshUid,
      username: callerNode?.username ?? null,
      isSteward:
        Boolean(callerNode?.isFounder) ||
        tierUpper === "BAZAAR_FOUNDER" ||
        tierUpper === "GENESIS" ||
        tierUpper === "GENESIS_ELDER" ||
        tierUpper === "GENESIS_100",
    };
  }

  const authHeader = (req.headers.get("authorization") || "").trim();
  if (authHeader.toLowerCase().startsWith("bearer ") || req.headers.get("x-pioneer-local") === "1") {
    const verified = await verifyEscrowCaller(req, body as Record<string, unknown>);
    if (verified.ok) {
      return {
        uid: verified.caller.uid,
        username: verified.caller.username,
        isSteward: verified.caller.isFounder || verified.caller.isSteward,
      };
    }
  }

  return null;
}

async function loadPioneerEpochUsageAndGovernance(
  resolvedUid: string,
  epochOpenedAt?: Date | string,
  pioneerJoinedAt?: Date | string | null
): Promise<{
  epochUsedPiStroops: bigint;
  proposalsVoted: number;
  eligibleProposals: number;
}> {
  let epochUsedPiStroops = 0n;
  let proposalsVoted = 0;
  let eligibleProposals = 0;

  try {
    const sinceDate = epochOpenedAt ? new Date(epochOpenedAt) : new Date(0);
    const joinedDate =
      pioneerJoinedAt && !Number.isNaN(new Date(pioneerJoinedAt).getTime())
        ? new Date(pioneerJoinedAt)
        : null;
    const dbClient = prisma as any;

    const [epochSwaps, votedCount, eligibleCount] = await Promise.all([
      dbClient.meshLedger?.findMany
        ? dbClient.meshLedger.findMany({
            where: {
              walletId: resolvedUid,
              // Only PI_TO_MBZR mint swaps consume the per-Pioneer mint epoch quota;
              // MBZR_TO_PI redemptions improve collateralization and are not blocked by mint quota usage.
              txType: "GENESIS_MINT",
              timestamp: { gte: sinceDate },
            },
            select: { piAmount: true },
          })
        : Promise.resolve([]),
      dbClient.voteRecordModel?.count
        ? dbClient.voteRecordModel.count({
            where: {
              OR: [{ voterUid: resolvedUid }, { voterId: resolvedUid }],
              ...(joinedDate ? { createdAt: { gte: joinedDate } } : {}),
            },
          })
        : Promise.resolve(0),
      dbClient.internalProposal?.count
        ? dbClient.internalProposal.count({
            where: {
              status: {
                in: ["ACTIVE", "GLOBAL_ACTIVE", "PASSED", "EXECUTED", "REJECTED"],
              },
              ...(joinedDate ? { createdAt: { gte: joinedDate } } : {}),
            },
          })
        : Promise.resolve(0),
    ]);

    if (Array.isArray(epochSwaps)) {
      for (const row of epochSwaps) {
        const piFloat = Number(row?.piAmount ?? 0);
        if (Number.isFinite(piFloat) && piFloat > 0) {
          epochUsedPiStroops += parseDecimalTo7Decimals(piFloat.toFixed(7));
        }
      }
    }
    proposalsVoted = Number.isFinite(Number(votedCount)) ? Number(votedCount) : 0;
    eligibleProposals = Number.isFinite(Number(eligibleCount))
      ? Number(eligibleCount)
      : 0;
  } catch (err) {
    console.warn("[POST /api/swap] Non-fatal epoch usage / governance lookup fallback:", err);
  }

  return { epochUsedPiStroops, proposalsVoted, eligibleProposals };
}

export async function POST(req: NextRequest) {
  const mainnetBlock = rejectOnMainnetListingHost(
    req,
    "MAINNET_MBZR_SWAP_DISABLED",
    "PI/mBZR swap mutations are disabled on Mainnet listing hosts. Mainnet transactions are Pi-only."
  );
  if (mainnetBlock) return mainnetBlock;

  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  try {
    const body = (await req.json()) as SwapRequestBody;

    const direction: SwapDirection =
      body.direction === "MBZR_TO_PI" ? "MBZR_TO_PI" : "PI_TO_MBZR";

    let grossInputUnits: bigint;
    if (
      body.amountUnits !== undefined &&
      body.amountUnits !== null &&
      `${body.amountUnits}`.trim() !== ""
    ) {
      grossInputUnits = BigInt(`${body.amountUnits}`.trim());
    } else if (
      body.amount !== undefined &&
      body.amount !== null &&
      `${body.amount}`.trim() !== ""
    ) {
      grossInputUnits = parseDecimalTo7Decimals(body.amount);
    } else {
      return NextResponse.json(
        { success: false, error: "amount or amountUnits is required." },
        { status: 400 }
      );
    }

    if (grossInputUnits <= 0n) {
      return NextResponse.json(
        { success: false, error: "Swap amount must be greater than 0." },
        { status: 400 }
      );
    }

    const previewOnly = body.previewOnly === true;
    const isTestnetRealm = resolveMeshNetwork({ req }) === "testnet";

    // Defense-in-depth Academy (Testnet) realm lock: never execute live swap mutations on Mainnet
    if (!previewOnly && !isTestnetRealm) {
      return NextResponse.json(
        {
          success: false,
          error:
            "ACADEMY_TESTNET_ONLY: PI/mBZR swap mutations are enabled exclusively in Academy (Testnet) Sandbox.",
          reasonCode: "ACADEMY_TESTNET_ONLY",
        },
        { status: 403 }
      );
    }

    const sessionCaller = await resolveSwapSessionCaller(req, body);

    const nowMs = Date.now();
    const rawIdentifier = String(body.pioneerUid || body.uid || "").trim();
    const isAuthenticatedSwap =
      rawIdentifier.length > 0 && !ANONYMOUS_SWAP_IDS.has(rawIdentifier.toLowerCase());

    // Prevent cross-account spoofing & unauthenticated balance mutations
    if (!previewOnly && isAuthenticatedSwap && !sessionCaller) {
      return NextResponse.json(
        {
          success: false,
          error: "UNAUTHORIZED: Sign in with Pi first to execute balance-mutating swaps.",
          reasonCode: "UNAUTHORIZED",
        },
        { status: 401 }
      );
    }

    // Only allow zero-fee exactPeg / feeFree on Testnet/Sandbox, dry-run previews, or Steward callers
    const canUseFeeWaiver =
      previewOnly || isTestnetRealm || Boolean(sessionCaller?.isSteward);
    const exactPeg = canUseFeeWaiver && body.exactPeg === true;
    const feeFree = canUseFeeWaiver && body.feeFree === true;

    // Never allow arbitrary client-supplied rebateBps to bypass the 0.30% real-yield swap fee
    let requestedRebateBps: bigint | undefined;
    if (
      !exactPeg &&
      !feeFree &&
      (previewOnly || sessionCaller?.isSteward) &&
      body.rebateBps !== undefined &&
      body.rebateBps !== null &&
      `${body.rebateBps}`.trim() !== ""
    ) {
      requestedRebateBps = BigInt(`${body.rebateBps}`.trim());
    }

    const swapTxHash =
      body.txHash?.trim() ||
      `swap_${direction.toLowerCase()}_${nowMs}_${randomUUID().slice(0, 8)}`;

    // Load live GENESIS_LP_1000_PI pool state, active EpochRewardLedger, and AUTO/MANUAL tokenomics config
    const db = await getStakingDb();
    const poolDoc =
      ((await db
        .collection<LiquidityPoolConfigRecord>(LIQUIDITY_POOL_COLLECTIONS.config)
        .findOne({ poolId: LIQUIDITY_POOL_ID })) as LiquidityPoolConfigRecord | null) ??
      buildGenesisPoolConfig(new Date(nowMs));

    const activeEpoch =
      ((await db
        .collection<EpochRewardLedgerRecord>(LIQUIDITY_POOL_COLLECTIONS.epochs)
        .findOne(
          { poolId: LIQUIDITY_POOL_ID, status: "OPEN" },
          { sort: { epochNumber: -1 } }
        )) as EpochRewardLedgerRecord | null) ??
      buildInitialEpochLedger(poolDoc.currentEpochNumber ?? 1, new Date(nowMs));

    const tokenomicsConfig = await loadGenesisTokenomicsConfig(db, LIQUIDITY_POOL_ID);

    let node: any = null;
    let pioneerProfile: PioneerQuotaProfileInput | null = null;
    let pioneerBalances: PioneerBalanceSnapshot | null = null;
    let resolvedUid = rawIdentifier || "anonymous";

    if (isAuthenticatedSwap) {
      node = await findPioneerNodeByIdentifier(rawIdentifier);
      if (!node) {
        return NextResponse.json(
          {
            success: false,
            error: `Pioneer node [${rawIdentifier}] not found. Sign in with Pi first.`,
          },
          { status: 404 }
        );
      }

      if (isPioneerNodeSanctioned(node)) {
        return NextResponse.json(
          {
            success: false,
            error: "SECURITY_HALT: Account is frozen or quarantined. Swaps are disabled.",
          },
          { status: 403 }
        );
      }

      resolvedUid = String(node.uid);

      if (
        !previewOnly &&
        sessionCaller &&
        !sessionCaller.isSteward &&
        sessionCaller.uid !== resolvedUid
      ) {
        return NextResponse.json(
          {
            success: false,
            error: "UID_MISMATCH: Cannot execute swaps on behalf of another Pioneer account.",
            reasonCode: "UID_MISMATCH",
          },
          { status: 403 }
        );
      }

      const { epochUsedPiStroops, proposalsVoted, eligibleProposals } =
        await loadPioneerEpochUsageAndGovernance(
          resolvedUid,
          activeEpoch?.openedAt,
          node.createdAt
        );

      pioneerProfile = {
        uid: resolvedUid,
        tier: node.tier ? String(node.tier) : "CITIZEN",
        trustScore:
          typeof node.trustScore === "number" && Number.isFinite(node.trustScore)
            ? node.trustScore
            : 100,
        proposalsVoted,
        eligibleProposals,
        uptimePercentage:
          typeof node.uptimeShield === "number" && Number.isFinite(node.uptimeShield)
            ? node.uptimeShield
            : 100,
        epochUsedPiStroops,
        mintedPiTotal: Number(node.mintedPiTotal ?? 0),
        mbzrBalance: Number(node.mbzrBalance ?? 0),
        mbzrBalanceSubunits:
          typeof node.mbzrBalanceSubunits === "string" &&
          /^\d+$/.test(node.mbzrBalanceSubunits)
            ? node.mbzrBalanceSubunits
            : undefined,
      };
    }

    // Evaluate mode-aware AUTO / MANUAL swap quota, 1,000 Pi pool cap, 1B supply ceiling, CR >= 1.0, and fees
    const quotaEval = evaluateGenesisSwapQuota({
      direction,
      grossInputUnits,
      exactPeg,
      feeFree,
      requestedRebateBps,
      pool: poolDoc,
      activeEpoch,
      pioneer: pioneerProfile,
      config: tokenomicsConfig,
      generatedAt: new Date(nowMs),
    });

    const tokenomicsPayload = serializeSwapQuotaTelemetry(quotaEval);

    if (!quotaEval.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: quotaEval.error || "Swap blocked by tokenomics quota policy.",
          reasonCode: quotaEval.reasonCode,
          ...(quotaEval.reasonCode === "INSUFFICIENT_MBZR_BALANCE" && node
            ? { availableMbzrBalance: Number(node.mbzrBalance ?? 0) }
            : {}),
          tokenomics: tokenomicsPayload,
        },
        { status: quotaEval.httpStatus }
      );
    }

    const swapCalc = quotaEval.swapCalc;

    // Read-only dry-run preview mode: return exact quote & side-by-side telemetry without mutating balances or ledgers
    if (previewOnly) {
      return NextResponse.json({
        success: true,
        previewOnly: true,
        direction,
        grossInputUnits: grossInputUnits.toString(),
        grossInputFormatted: format7Decimals(grossInputUnits),
        feeInputUnits: swapCalc.feeInputUnits.toString(),
        netInputUnits: swapCalc.netInputUnits.toString(),
        netOutputUnits: swapCalc.netOutputUnits.toString(),
        netOutputFormatted: format7Decimals(swapCalc.netOutputUnits),
        feeSplit: {
          feeMbzrSubunits: swapCalc.feeMbzrSubunits.toString(),
          stakerShare70MbzrSubunits: swapCalc.stakerShareMbzrSubunits.toString(),
          polShare30MbzrSubunits: swapCalc.polShareMbzrSubunits.toString(),
        },
        tokenomics: tokenomicsPayload,
      });
    }

    if (isAuthenticatedSwap && node) {
      const grossInputFloat = Number(format7Decimals(grossInputUnits));
      const netOutputFloat = Number(format7Decimals(swapCalc.netOutputUnits));

      if (direction === "MBZR_TO_PI") {
        const availableMbzr = Number(node.mbzrBalance ?? 0);
        if (availableMbzr < grossInputFloat) {
          return NextResponse.json(
            {
              success: false,
              error: `Insufficient mBZR balance. Available: ${availableMbzr.toLocaleString()} mBZR, Requested: ${grossInputFloat.toLocaleString()} mBZR.`,
              availableMbzrBalance: availableMbzr,
              reasonCode: "INSUFFICIENT_MBZR_BALANCE",
              tokenomics: tokenomicsPayload,
            },
            { status: 400 }
          );
        }

        const updatedNode = await prisma.$transaction(async (tx: any) => {
          const guarded = await tx.pioneerNode.updateMany({
            where: {
              id: node.id,
              mbzrBalance: { gte: grossInputFloat },
            },
            data: {
              mbzrBalance: { decrement: grossInputFloat },
              dormancyPiBalance: { increment: netOutputFloat },
              lastActivityTimestamp: new Date(nowMs),
            },
          });

          if (!guarded || guarded.count === 0) {
            throw new Error("INSUFFICIENT_MBZR_BALANCE");
          }

          const refreshed = await tx.pioneerNode.findUnique({
            where: { id: node.id },
          });
          const normalized = normalizeMbzrBalanceFields(
            Number(refreshed?.mbzrBalance ?? 0)
          );
          const nextDormancyPi = Number(
            Number(refreshed?.dormancyPiBalance ?? 0).toFixed(7)
          );

          const saved = await tx.pioneerNode.update({
            where: { id: node.id },
            data: {
              mbzrBalance: normalized.mbzrBalance,
              mbzrBalanceSubunits: normalized.mbzrBalanceSubunits,
              mbzrBalanceFormatted: normalized.mbzrBalanceFormatted,
              dormancyPiBalance: nextDormancyPi,
            },
          });

          await tx.meshLedger.create({
            data: {
              walletId: resolvedUid,
              txHash: swapTxHash,
              txSignature: `swap_redeem_${swapTxHash}`,
              fromUid: resolvedUid,
              toUid: "MINT_TREASURY_VAULT",
              amount: netOutputFloat,
              piAmount: netOutputFloat,
              mbzrAmount: grossInputFloat,
              txType: "EARLY_REDEEM",
              description: `Swap ${grossInputFloat} mBZR -> ${netOutputFloat} Test-Pi`,
              status: "CONFIRMED",
              timestamp: new Date(nowMs),
            },
          });

          return saved;
        });

        pioneerBalances = toPioneerBalanceSnapshot(updatedNode);
      } else {
        const updatedNode = await prisma.$transaction(async (tx: any) => {
          const fresh = await tx.pioneerNode.findUnique({
            where: { id: node.id },
          });
          const freshMinted = Number(fresh?.mintedPiTotal ?? 0);
          if (freshMinted + grossInputFloat > LIFETIME_MINT_CAP_PI) {
            throw new Error("CAP_EXCEEDED");
          }

          // Re-verify per-Pioneer epoch mint quota inside the transaction to prevent concurrent TOCTOU overdraw
          const epochSinceDate = activeEpoch?.openedAt
            ? new Date(activeEpoch.openedAt)
            : new Date(0);
          const freshEpochSwaps = await tx.meshLedger.findMany({
            where: {
              walletId: resolvedUid,
              txType: "GENESIS_MINT",
              timestamp: { gte: epochSinceDate },
            },
            select: { piAmount: true },
          });
          let freshEpochUsedStroops = 0n;
          for (const row of freshEpochSwaps) {
            const piVal = Number(row?.piAmount ?? 0);
            if (Number.isFinite(piVal) && piVal > 0) {
              freshEpochUsedStroops += parseDecimalTo7Decimals(piVal.toFixed(7));
            }
          }
          if (
            freshEpochUsedStroops + grossInputUnits >
            quotaEval.quota.pioneerEffectiveEpochQuotaPiStroops
          ) {
            throw new Error("EPOCH_QUOTA_EXCEEDED");
          }

          const normalized = normalizeMbzrBalanceFields(
            Number(fresh?.mbzrBalance ?? 0) + netOutputFloat
          );

          const saved = await tx.pioneerNode.update({
            where: { id: node.id },
            data: {
              mintedPiTotal: Number((freshMinted + grossInputFloat).toFixed(7)),
              mbzrBalance: normalized.mbzrBalance,
              mbzrBalanceSubunits: normalized.mbzrBalanceSubunits,
              mbzrBalanceFormatted: normalized.mbzrBalanceFormatted,
              lastActivityTimestamp: new Date(nowMs),
            },
          });

          await tx.meshLedger.create({
            data: {
              walletId: resolvedUid,
              txHash: swapTxHash,
              txSignature: `swap_mint_${swapTxHash}`,
              fromUid: "MINT_TREASURY_VAULT",
              toUid: resolvedUid,
              amount: grossInputFloat,
              piAmount: grossInputFloat,
              mbzrAmount: netOutputFloat,
              txType: "GENESIS_MINT",
              description: `Swap ${grossInputFloat} Test-Pi -> ${netOutputFloat} mBZR`,
              status: "CONFIRMED",
              timestamp: new Date(nowMs),
            },
          });

          return saved;
        });

        pioneerBalances = toPioneerBalanceSnapshot(updatedNode);
      }
    }

    let feeAccrual = {
      recorded: false,
      duplicate: false,
      epochNumber: poolDoc.currentEpochNumber ?? 1,
      addedMbzrSubunits: "0",
    };

    if (swapCalc.feeMbzrSubunits > 0n) {
      feeAccrual = await accumulateEpochFee(
        {
          eventId: `swap_${swapTxHash}`,
          source: "SWAP_030_BPS",
          feeMbzrSubunits: swapCalc.feeMbzrSubunits,
          metadata: {
            direction,
            pioneerUid: resolvedUid,
            grossInputUnits: grossInputUnits.toString(),
            effectiveFeeBps: swapCalc.effectiveFeeBps.toString(),
            swapTxHash,
          },
        },
        db
      );
    }

    return NextResponse.json({
      success: true,
      swapTxHash,
      direction,
      grossInputUnits: grossInputUnits.toString(),
      grossInputFormatted: format7Decimals(grossInputUnits),
      feeInputUnits: swapCalc.feeInputUnits.toString(),
      netInputUnits: swapCalc.netInputUnits.toString(),
      netOutputUnits: swapCalc.netOutputUnits.toString(),
      netOutputFormatted: format7Decimals(swapCalc.netOutputUnits),
      feeSplit: {
        feeMbzrSubunits: swapCalc.feeMbzrSubunits.toString(),
        stakerShare70MbzrSubunits: swapCalc.stakerShareMbzrSubunits.toString(),
        polShare30MbzrSubunits: swapCalc.polShareMbzrSubunits.toString(),
      },
      feeAccrual,
      tokenomics: tokenomicsPayload,
      ...(pioneerBalances ? { pioneerBalances } : {}),
    });
  } catch (err: unknown) {
    if (err instanceof Error && err.message === "INSUFFICIENT_MBZR_BALANCE") {
      return NextResponse.json(
        {
          success: false,
          error: "Insufficient mBZR balance. Swap rejected to prevent overdraw.",
          reasonCode: "INSUFFICIENT_MBZR_BALANCE",
        },
        { status: 400 }
      );
    }
    if (err instanceof Error && err.message === "CAP_EXCEEDED") {
      return NextResponse.json(
        {
          success: false,
          error: "Exceeds 1,000 Pi lifetime conversion cap.",
          reasonCode: "LIFETIME_MINT_CAP_PI",
        },
        { status: 422 }
      );
    }
    if (err instanceof Error && err.message === "EPOCH_QUOTA_EXCEEDED") {
      return NextResponse.json(
        {
          success: false,
          error: "EPOCH_QUOTA_EXCEEDED: Concurrent swap exceeded remaining epoch swap quota.",
          reasonCode: "EPOCH_QUOTA_EXCEEDED",
        },
        { status: 422 }
      );
    }
    const message = err instanceof Error ? err.message : "Failed to execute swap.";
    console.error("[POST /api/swap]", err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}