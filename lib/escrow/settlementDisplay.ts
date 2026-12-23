// Location: lib/escrow/settlementDisplay.ts

export type SettlementModeValue =
  | "ON_CHAIN"
  | "ON_CHAIN_VERIFIED"
  | "A2U"
  | "LEDGER_ONLY";

export interface SellerDeliveryInfo {
  delivered: boolean;
  deliveredAt: string;
  deliveredByUid: string;
  deliveredByUsername?: string | null;
  note?: string | null;
}

export interface SellerDisputeResponseInfo {
  respondedAt: string;
  respondedByUid: string;
  respondedByUsername?: string | null;
  response: string;
  evidenceRef?: string | null;
}

export interface SettlementDisclosure {
  mode: SettlementModeValue;
  badge: string;
  detail: string;
  tone: "emerald" | "amber";
}

export function normalizeClientSettlementMode(
  raw?: unknown
): SettlementModeValue | null {
  const normalized = String(raw || "")
    .trim()
    .toUpperCase();
  if (normalized === "ON_CHAIN") return "ON_CHAIN";
  if (normalized === "ON_CHAIN_VERIFIED") return "ON_CHAIN_VERIFIED";
  if (normalized === "A2U" || normalized === "PI_A2U") return "A2U";
  if (normalized === "LEDGER_ONLY") return "LEDGER_ONLY";
  return null;
}

export function resolveSettlementDisclosure(params: {
  settlementMode?: unknown;
  sorobanTxHash?: string | null;
  isRefund?: boolean;
}): SettlementDisclosure {
  const parsed =
    normalizeClientSettlementMode(params.settlementMode) ||
    (params.sorobanTxHash && params.sorobanTxHash.trim()
      ? "ON_CHAIN"
      : "LEDGER_ONLY");

  if (parsed === "A2U") {
    return {
      mode: "A2U",
      badge: "PI A2U PAYOUT",
      detail: params.isRefund
        ? "Refund executed via native Pi App-to-User (A2U) wallet settlement."
        : "Payout executed via native Pi App-to-User (A2U) wallet settlement.",
      tone: "emerald",
    };
  }

  if (parsed === "ON_CHAIN" || parsed === "ON_CHAIN_VERIFIED") {
    return {
      mode: parsed,
      badge: "ON-CHAIN SETTLED",
      detail: params.isRefund
        ? "Refund verified and settled on-chain via the Soroban Escrow Vault."
        : "Release verified and settled on-chain via the Soroban Escrow Vault.",
      tone: "emerald",
    };
  }

  return {
    mode: "LEDGER_ONLY",
    badge: "LEDGER RECORDED (LEDGER_ONLY)",
    detail: params.isRefund
      ? "Refund status recorded in the Bazaar Republic escrow ledger. Automated Pi A2U / on-chain payout executes once outgoing app wallet settlement is enabled."
      : "Release status recorded in the Bazaar Republic escrow ledger. Automated Pi A2U / on-chain payout executes once outgoing app wallet settlement is enabled.",
    tone: "amber",
  };
}
