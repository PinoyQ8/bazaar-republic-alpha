// Location: lib/governance/sorobanDaoExecutor.ts
// Fail-closed Soroban DAO on-chain execution envelope builder & gate.
// Keeps Mainnet and Testnet strictly isolated via lib/soroban-config.ts and
// falls back cleanly to DB_SEAL_ONLY until ENABLE_SOROBAN_DAO_EXECUTION="true"
// and a network-matched DAO/Vault contract ID is configured.

import crypto from "crypto";
import {
  isPiMainnetEnv,
  resolveNetworkPassphrase,
  resolveServerSignerSecret,
  resolveVaultContractId,
} from "@/lib/soroban-config";

export interface SorobanDaoExecutionInput {
  proposalId: string;
  targetParameter: string;
  configKey: string;
  proposedValue: number;
  executionSealHash: string;
  executedAtIso: string;
  network: "mainnet" | "testnet";
}

export interface SorobanDaoExecutionEnvelope {
  version: "bzr-dao-exec-v1";
  network: "mainnet" | "testnet";
  networkPassphrase: string;
  contractId: string | null;
  method: "apply_governance_param";
  proposalId: string;
  targetParameter: string;
  configKey: string;
  proposedValue: number;
  executionSealHash: string;
  executedAtIso: string;
  proposalDigestHex: string;
}

export interface SorobanDaoDispatchResult {
  dispatched: boolean;
  mode: "DB_SEAL_ONLY" | "SOROBAN_ENVELOPE_READY";
  skippedReason?: string;
  signerPublicKeyPrefix?: string;
  envelope: SorobanDaoExecutionEnvelope;
}

const ED25519_SEED_REGEX = /^S[A-Z2-7]{55}$/;

export function buildSorobanDaoExecutionEnvelope(
  input: SorobanDaoExecutionInput,
  env: Record<string, string | undefined> = process.env
): SorobanDaoExecutionEnvelope {
  const effectiveEnv: Record<string, string | undefined> = {
    ...env,
    NEXT_PUBLIC_PI_SANDBOX: input.network === "mainnet" ? "false" : "true",
  };
  const contractId = resolveVaultContractId(effectiveEnv) || null;
  const networkPassphrase = resolveNetworkPassphrase(effectiveEnv);

  const canonicalPayload = {
    version: "bzr-dao-exec-v1" as const,
    network: input.network,
    networkPassphrase,
    contractId,
    method: "apply_governance_param" as const,
    proposalId: input.proposalId,
    targetParameter: input.targetParameter,
    configKey: input.configKey,
    proposedValue: input.proposedValue,
    executionSealHash: input.executionSealHash,
    executedAtIso: input.executedAtIso,
  };

  const proposalDigestHex = crypto
    .createHash("sha256")
    .update(JSON.stringify(canonicalPayload))
    .digest("hex");

  return {
    ...canonicalPayload,
    proposalDigestHex,
  };
}

/**
 * Evaluates whether autonomous governance execution may emit a Soroban DAO
 * execution envelope. Strictly fail-closed: never uses Testnet contract IDs
 * on Mainnet and never exposes signer secrets.
 */
export function prepareSorobanDaoExecution(
  input: SorobanDaoExecutionInput,
  env: Record<string, string | undefined> = process.env
): SorobanDaoDispatchResult {
  const effectiveEnv: Record<string, string | undefined> = {
    ...env,
    NEXT_PUBLIC_PI_SANDBOX: input.network === "mainnet" ? "false" : "true",
  };
  const envelope = buildSorobanDaoExecutionEnvelope(input, effectiveEnv);

  const enabled =
    String(env.ENABLE_SOROBAN_DAO_EXECUTION || "")
      .trim()
      .toLowerCase() === "true";
  if (!enabled) {
    return {
      dispatched: false,
      mode: "DB_SEAL_ONLY",
      skippedReason: "ENABLE_SOROBAN_DAO_EXECUTION_NOT_TRUE",
      envelope,
    };
  }

  if (!envelope.contractId) {
    return {
      dispatched: false,
      mode: "DB_SEAL_ONLY",
      skippedReason: isPiMainnetEnv(effectiveEnv)
        ? "MISSING_MAINNET_CONTRACT_OVERRIDE"
        : "MISSING_TESTNET_CONTRACT_ID",
      envelope,
    };
  }

  const signerSeed = resolveServerSignerSecret(effectiveEnv);
  if (!signerSeed || !ED25519_SEED_REGEX.test(signerSeed)) {
    return {
      dispatched: false,
      mode: "DB_SEAL_ONLY",
      skippedReason: "SIGNER_SEED_MISSING_OR_INVALID",
      envelope,
    };
  }

  // Never expose or log the secret seed; return only a non-sensitive digest tag.
  const signerTag = crypto
    .createHash("sha256")
    .update(signerSeed)
    .digest("hex")
    .slice(0, 12);

  return {
    dispatched: true,
    mode: "SOROBAN_ENVELOPE_READY",
    signerPublicKeyPrefix: `SIGNER_${signerTag}`,
    envelope,
  };
}

// ============================================================================
// 5-CHAMBER (ALPHA) <-> BICAMERAL SOROBAN CONTRACT ADAPTER (R6 RECONCILIATION)
// ============================================================================

export interface FiveChamberTallySnapshot {
  chamber: "CITIZEN" | "MERCHANT" | "SERVICE_PROVIDER" | "GENESIS" | "FOUNDER";
  votesCast: number;
  weightFor: number;
  weightAgainst: number;
  eligibleCount: number;
  founderHoldCleared?: boolean;
}

export interface SorobanBicameralBridgeReport {
  fiveChamberRatifiedCount: number;
  fiveChamberRatifiedPct: number;
  popularChamber: {
    sourceChambers: readonly ["CITIZEN", "MERCHANT"];
    turnoutRatio: number;
    approvalRatio: number;
    passed: boolean;
  };
  guardianSenate: {
    sourceChambers: readonly ["SERVICE_PROVIDER", "GENESIS"];
    turnoutRatio: number;
    rawGuardianShare: number;
    effectiveGuardianShare: number;
    tier4CapClamped: boolean;
    approvalRatio: number;
    passed: boolean;
  };
  founderTimelockCleared: boolean;
  compatibleForSorobanExecution: boolean;
}

export const SOROBAN_GUARDIAN_MAX_SHARE = 0.40; // <= 40.0% constitutional anti-oligarchy clamp

/**
 * Reconciles `bazaar-republic-alpha`'s 5-Chamber governance tallies with the deployed
 * 2-Chamber Bicameral Soroban contract (`POPULAR_CHAMBER` + `<= 40%` `GUARDIAN_SENATE` +
 * `72h` Founder Timelock Hold).
 */
export function mapFiveChambersToSorobanBicameral(
  tallies: readonly FiveChamberTallySnapshot[]
): SorobanBicameralBridgeReport {
  const byChamber = new Map(tallies.map((t) => [t.chamber, t]));

  const cit = byChamber.get("CITIZEN");
  const mer = byChamber.get("MERCHANT");
  const srv = byChamber.get("SERVICE_PROVIDER");
  const gen = byChamber.get("GENESIS");
  const fnd = byChamber.get("FOUNDER");

  const popVoted = (cit?.votesCast ?? 0) + (mer?.votesCast ?? 0);
  const popEligible = (cit?.eligibleCount ?? 0) + (mer?.eligibleCount ?? 0);
  const popFor = (cit?.weightFor ?? 0) + (mer?.weightFor ?? 0);
  const popAgainst = (cit?.weightAgainst ?? 0) + (mer?.weightAgainst ?? 0);
  const popTotalWeight = popFor + popAgainst;

  const srvFor = srv?.weightFor ?? 0;
  const srvAgainst = srv?.weightAgainst ?? 0;
  const srvTotal = srvFor + srvAgainst;

  const genForRaw = gen?.weightFor ?? 0;
  const genAgainstRaw = gen?.weightAgainst ?? 0;
  const genTotalRaw = genForRaw + genAgainstRaw;

  const nonGuardianWeight = popTotalWeight + srvTotal;
  const rawTotal = nonGuardianWeight + genTotalRaw;
  const rawGuardianShare = rawTotal > 0 ? genTotalRaw / rawTotal : 0;

  let genScale = 1.0;
  let tier4CapClamped = false;
  if (rawGuardianShare > SOROBAN_GUARDIAN_MAX_SHARE + 1e-12) {
    tier4CapClamped = true;
    genScale =
      nonGuardianWeight > 0
        ? ((SOROBAN_GUARDIAN_MAX_SHARE / (1 - SOROBAN_GUARDIAN_MAX_SHARE)) *
            nonGuardianWeight) /
          genTotalRaw
        : SOROBAN_GUARDIAN_MAX_SHARE;
  }

  const effGenTotal = genTotalRaw * genScale;
  const effAggregate = nonGuardianWeight + effGenTotal;
  const effectiveGuardianShare =
    nonGuardianWeight === 0 && genTotalRaw > 0
      ? SOROBAN_GUARDIAN_MAX_SHARE
      : effAggregate > 0
      ? effGenTotal / effAggregate
      : 0;

  const senVoted = (srv?.votesCast ?? 0) + (gen?.votesCast ?? 0);
  const senEligible = (srv?.eligibleCount ?? 0) + (gen?.eligibleCount ?? 0);
  const senEffFor = srvFor + genForRaw * genScale;
  const senEffAgainst = srvAgainst + genAgainstRaw * genScale;
  const senDecisive = senEffFor + senEffAgainst;

  const popTurnout = popEligible > 0 ? popVoted / popEligible : 0;
  const popApproval = popTotalWeight > 0 ? popFor / popTotalWeight : 0;
  const popPassed = popTurnout + 1e-9 >= 0.35 && popApproval > 0.50;

  const senTurnout = senEligible > 0 ? senVoted / senEligible : 0;
  const senApproval = senDecisive > 0 ? senEffFor / senDecisive : 0;
  const senPassed = senTurnout + 1e-9 >= 0.75 && senApproval + 1e-9 >= 0.67;

  const fiveChamberRatifiedCount = [cit, mer, srv, gen, fnd].filter((c) => {
    if (!c) return false;
    const tot = c.weightFor + c.weightAgainst;
    return c.votesCast > 0 && tot > 0 && c.weightFor / tot >= 0.80;
  }).length;
  const fiveChamberRatifiedPct = fiveChamberRatifiedCount * 20;
  const founderTimelockCleared = fnd?.founderHoldCleared !== false;

  return {
    fiveChamberRatifiedCount,
    fiveChamberRatifiedPct,
    popularChamber: {
      sourceChambers: ["CITIZEN", "MERCHANT"],
      turnoutRatio: Number(popTurnout.toFixed(4)),
      approvalRatio: Number(popApproval.toFixed(4)),
      passed: popPassed,
    },
    guardianSenate: {
      sourceChambers: ["SERVICE_PROVIDER", "GENESIS"],
      turnoutRatio: Number(senTurnout.toFixed(4)),
      rawGuardianShare: Number(rawGuardianShare.toFixed(4)),
      effectiveGuardianShare: Number(effectiveGuardianShare.toFixed(4)),
      tier4CapClamped,
      approvalRatio: Number(senApproval.toFixed(4)),
      passed: senPassed,
    },
    founderTimelockCleared,
    compatibleForSorobanExecution:
      fiveChamberRatifiedPct >= 80 &&
      popPassed &&
      senPassed &&
      founderTimelockCleared,
  };
}
