// Location: lib/economics/pioneerBalance.ts
import { prisma } from "@/lib/prisma";
import { resolveUnmuxedSorobanAddress } from "@/lib/protocol30";
import {
  format7Decimals,
  parseDecimalTo7Decimals,
} from "@/app/lib/economics/liquidityPoolMath";

export const PI_TO_MBZR_PEG = 1000;
export const LIFETIME_MINT_CAP_PI = 1000;

export interface PioneerBalanceSnapshot {
  uid: string;
  username: string | null;
  tier: string;
  status: string;
  mbzrBalance: number;
  mbzrBalanceSubunits: string;
  mbzrBalanceFormatted: string;
  mintedPiTotal: number;
  dormancyPiBalance: number;
  stakedPi: number;
}

/**
 * Converts a numeric mBZR float into exact 7-decimal BigInt subunits and formatted string.
 * Clamps tiny negative floating-point dust to 0.
 */
export function normalizeMbzrBalanceFields(rawBalance: number): {
  mbzrBalance: number;
  mbzrBalanceSubunits: string;
  mbzrBalanceFormatted: string;
} {
  const safeFloat =
    Number.isFinite(rawBalance) && rawBalance > 0
      ? Number(rawBalance.toFixed(7))
      : 0;
  const fixedStr = safeFloat.toFixed(7);
  const subunits = parseDecimalTo7Decimals(fixedStr);
  const nonNegativeSubunits = subunits < 0n ? 0n : subunits;
  const formatted = format7Decimals(nonNegativeSubunits);
  return {
    mbzrBalance: Number(formatted),
    mbzrBalanceSubunits: nonNegativeSubunits.toString(),
    mbzrBalanceFormatted: formatted,
  };
}

/**
 * Resolves a PioneerNode in bzr-db by uid, username, or walletAddress.
 * C84-7: Unwraps M.../W... muxed addresses so lookups match canonical unmuxed walletAddress rows.
 */
export async function findPioneerNodeByIdentifier(
  identifier: string,
  txClient: any = prisma
): Promise<any | null> {
  const cleaned = identifier.trim();
  if (!cleaned) return null;

  const baseWallet = resolveUnmuxedSorobanAddress(cleaned);
  const orClauses: Array<Record<string, string>> = [
    { uid: cleaned },
    { username: cleaned },
    { walletAddress: cleaned },
  ];
  if (baseWallet && baseWallet !== cleaned) {
    orClauses.push({ walletAddress: baseWallet });
  }

  return txClient.pioneerNode.findFirst({
    where: {
      OR: orClauses,
    },
  });
}

/**
 * Returns true if the PioneerNode is frozen, suspended, or quarantined.
 */
export function isPioneerNodeSanctioned(node: any): boolean {
  const statusUpper = String(node?.status || "").toUpperCase();
  const quarantineUpper = String(node?.quarantineStatus || "").toUpperCase();
  return Boolean(
    node?.isFrozen ||
      statusUpper === "FROZEN" ||
      statusUpper === "SUSPENDED" ||
      statusUpper === "QUARANTINED" ||
      quarantineUpper === "QUARANTINED" ||
      quarantineUpper === "REVOKED"
  );
}

/**
 * Formats a PioneerNode record into a consistent balance snapshot for API responses.
 */
export function toPioneerBalanceSnapshot(node: any): PioneerBalanceSnapshot {
  const normalized = normalizeMbzrBalanceFields(Number(node?.mbzrBalance ?? 0));
  return {
    uid: String(node?.uid || ""),
    username: node?.username ? String(node.username) : null,
    tier: String(node?.tier || "CITIZEN"),
    status: String(node?.status || "ACTIVE"),
    mbzrBalance: normalized.mbzrBalance,
    mbzrBalanceSubunits: normalized.mbzrBalanceSubunits,
    mbzrBalanceFormatted: normalized.mbzrBalanceFormatted,
    mintedPiTotal: Number(Number(node?.mintedPiTotal ?? 0).toFixed(7)),
    dormancyPiBalance: Number(Number(node?.dormancyPiBalance ?? 0).toFixed(7)),
    stakedPi: Number(Number(node?.stakedPi ?? 0).toFixed(7)),
  };
}
