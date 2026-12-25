// Location: app/demo/test-lab/page.tsx
"use client";

import React, { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Coins,
  Cpu,
  FlaskConical,
  Gavel,
  KeyRound,
  Lock,
  RefreshCw,
  Scale,
  Server,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  XCircle,
} from "lucide-react";
import {
  DEMO_MAINNET_LISTINGS,
  GUARDRAIL_ATTACK_PRESETS,
  TIER_GOVERNANCE_PRESETS,
  type DemoGovernancePreset,
  type DemoMarketListing,
} from "@/lib/demo/testLabPresets";
import { useLanguage } from "@/context/LanguageContext";
import { getLocalizedTestLabCopy } from "@/lib/i18n/demo/demoI18n";
import QuantumVaultLabPanel from "@/components/demo/QuantumVaultLabPanel";

type LabTab = "market" | "staking" | "node" | "gov" | "guardrails" | "bqv";

const BQV_TAB_LABELS: Record<string, string> = {
  en: "BQV PQC",
  tl: "BQV PQC",
  ar: "خزنة BQV",
  es: "BQV PQC",
  id: "BQV PQC",
  zh: "BQV 量子",
};

interface SimEscrowOrder {
  orderId: string;
  listing: DemoMarketListing;
  status: "LOCKED" | "DELIVERED" | "RELEASED" | "DISPUTED" | "RESOLVED_BUYER" | "RESOLVED_SELLER";
  piTxid: string;
  deliveryNote: string;
  disputeReason: string;
  sellerResponse: string;
  settlementMode: "SIMULATED_A2U" | "SIMULATED_ESCROW";
  elderVotes?: { buyer: number; seller: number; elders: string[] };
  timeline: Array<{ ts: string; event: string; detail: string }>;
}

interface SimStakePosition {
  stakeId: string;
  principalPi: number;
  lockTierDays: 30 | 60 | 90;
  lockMultiplier: number;
  uptimePct: number;
  status: "ACTIVE" | "UNBONDING";
  accruedPiEq: number;
  claimedPiEq: number;
}

interface AdjudicatorApiResponse {
  success: boolean;
  simulated?: boolean;
  zeroDbMutations?: boolean;
  verifiedAt?: string;
  networkMode?: "MAINNET" | "TESTNET";
  finalOutcome?: "APPROVED" | "HARD_BLOCKED" | "SEMANTIC_BLOCKED" | "BORDERLINE_ESCALATED";
  error?: string;
  gates?: {
    cooldown: {
      active: {
        allowed: boolean;
        code?: string;
        reason?: string;
        retryAfterSeconds: number;
      };
      mainnetBaseMs: number;
      testnetBaseMs: number;
    };
    semanticFirewall: {
      aligned: boolean;
      reason?: string;
    };
    triStateAdjudicator: {
      outcome: "APPROVED" | "HARD_BLOCKED" | "BORDERLINE_ESCALATED";
      nextStatus: string;
      votingStage: string;
      resolvedChamber: string;
      resolvedScope: string;
      requiredChambers: string[];
      violations: Array<{ article: string; code: string; explanation: string }>;
      borderlineFlags: Array<{ heuristic: string; reason: string }>;
      adjudicatorSealHash?: string;
      elderReviewWindowHours?: number;
    };
    vrfElderPanel: string[];
  };
}

function nowTime(): string {
  return new Date().toLocaleTimeString("en-US", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function makeFakeHash(prefix: string): string {
  const rand = Math.random().toString(16).slice(2, 10) + Date.now().toString(16).slice(-8);
  return `${prefix}_${rand}`.toUpperCase();
}

function computeUptimeMultiplier(uptimePct: number): {
  status: "SUSPENDED" | "RAMPING" | "SHIELDED";
  multiplier: number;
} {
  if (uptimePct < 90) return { status: "SUSPENDED", multiplier: 0 };
  if (uptimePct >= 92) return { status: "SHIELDED", multiplier: 1.0 };
  return {
    status: "RAMPING",
    multiplier: Number((uptimePct / 92).toFixed(4)),
  };
}

function formatDurationMs(ms: number): string {
  if (ms <= 0) return "0s (Exempt)";
  if (ms >= 86_400_000) return `${Math.round(ms / 86_400_000)} days`;
  return `${Math.round(ms / 60_000)} mins`;
}

export default function MainnetTestLabPage() {
  const { locale, t } = useLanguage();
  const lab = useMemo(() => getLocalizedTestLabCopy(locale), [locale]);
  const [activeTab, setActiveTab] = useState<LabTab>("market");

  // ------------------------------------------------------------------
  // TAB 1: MARKETPLACE ESCROW DEMO (Buyer <-> SoloHost Seller)
  // ------------------------------------------------------------------
  const [selectedListing, setSelectedListing] = useState<DemoMarketListing>(
    DEMO_MAINNET_LISTINGS[0]
  );
  const [escrowOrder, setEscrowOrder] = useState<SimEscrowOrder | null>(null);
  const [deliveryNoteInput, setDeliveryNoteInput] = useState(
    "Handed over locally via SoloHost counter receipt #402."
  );
  const [disputeReasonInput, setDisputeReasonInput] = useState(
    "Package seal damaged on arrival — requesting 5-Elder review."
  );
  const [sellerResponseInput, setSellerResponseInput] = useState(
    "Uploaded packing photo + signed handoff timestamp from SoloHost POS."
  );

  const handleLockDemoEscrow = (listing: DemoMarketListing) => {
    const orderId = makeFakeHash("ESC");
    const piTxid = `${makeFakeHash("PI")}${makeFakeHash("MAINNET")}`.toLowerCase().slice(0, 32);
    setSelectedListing(listing);
    setEscrowOrder({
      orderId,
      listing,
      status: "LOCKED",
      piTxid,
      deliveryNote: "",
      disputeReason: "",
      sellerResponse: "",
      settlementMode: "SIMULATED_ESCROW",
      timeline: [
        {
          ts: nowTime(),
          event: "ESCROW_LOCKED",
          detail: `Buyer locked ${listing.pricePi} Pi (${listing.timelockHours}h timelock) · TX ${piTxid.slice(0, 12)}…`,
        },
      ],
    });
  };

  const handleSellerDeliver = () => {
    if (!escrowOrder || escrowOrder.status !== "LOCKED") return;
    const note = deliveryNoteInput.trim() || "Order fulfilled via SoloHost Node.";
    setEscrowOrder({
      ...escrowOrder,
      status: "DELIVERED",
      deliveryNote: note,
      timeline: [
        ...escrowOrder.timeline,
        {
          ts: nowTime(),
          event: "SELLER_DELIVERED",
          detail: `${escrowOrder.listing.sellerHandle} (${escrowOrder.listing.sellerNodeId}): "${note}"`,
        },
      ],
    });
  };

  const handleBuyerRelease = () => {
    if (!escrowOrder || (escrowOrder.status !== "LOCKED" && escrowOrder.status !== "DELIVERED")) return;
    setEscrowOrder({
      ...escrowOrder,
      status: "RELEASED",
      settlementMode: "SIMULATED_A2U",
      timeline: [
        ...escrowOrder.timeline,
        {
          ts: nowTime(),
          event: "ESCROW_RELEASED",
          detail: `Buyer confirmed delivery. ${escrowOrder.listing.pricePi} Pi released to seller (SIMULATED_A2U).`,
        },
      ],
    });
  };

  const handleOpenDispute = () => {
    if (!escrowOrder || (escrowOrder.status !== "LOCKED" && escrowOrder.status !== "DELIVERED")) return;
    const reason = disputeReasonInput.trim() || "Buyer requested 5-Elder VRF review.";
    setEscrowOrder({
      ...escrowOrder,
      status: "DISPUTED",
      disputeReason: reason,
      timeline: [
        ...escrowOrder.timeline,
        {
          ts: nowTime(),
          event: "DISPUTE_OPENED",
          detail: `Escrow frozen & escalated to 5-Elder VRF Panel: "${reason}"`,
        },
      ],
    });
  };

  const handleSellerDisputeRespond = () => {
    if (!escrowOrder || escrowOrder.status !== "DISPUTED") return;
    const reply = sellerResponseInput.trim() || "Seller submitted delivery proof.";
    setEscrowOrder({
      ...escrowOrder,
      sellerResponse: reply,
      timeline: [
        ...escrowOrder.timeline,
        {
          ts: nowTime(),
          event: "SELLER_DISPUTE_RESPONSE",
          detail: `${escrowOrder.listing.sellerHandle} replied: "${reply}"`,
        },
      ],
    });
  };

  const handleElderResolve = (favor: "BUYER" | "SELLER") => {
    if (!escrowOrder || escrowOrder.status !== "DISPUTED") return;
    const votes =
      favor === "BUYER"
        ? { buyer: 4, seller: 1, elders: ["Elder_01", "Elder_02", "Elder_03", "Elder_04", "Elder_05"] }
        : { buyer: 1, seller: 4, elders: ["Elder_01", "Elder_02", "Elder_03", "Elder_04", "Elder_05"] };
    setEscrowOrder({
      ...escrowOrder,
      status: favor === "BUYER" ? "RESOLVED_BUYER" : "RESOLVED_SELLER",
      settlementMode: "SIMULATED_A2U",
      elderVotes: votes,
      timeline: [
        ...escrowOrder.timeline,
        {
          ts: nowTime(),
          event: "5_ELDER_ADJUDICATED",
          detail:
            favor === "BUYER"
              ? `VRF Panel ruled 4–1 for BUYER. ${escrowOrder.listing.pricePi} Pi refunded (native Pi accounting).`
              : `VRF Panel ruled 4–1 for SELLER. ${escrowOrder.listing.pricePi} Pi released (native Pi accounting).`,
        },
      ],
    });
  };

  // ------------------------------------------------------------------
  // TAB 2: INVESTOR STAKING DEMO (Genesis LP Vault 1,000 Pi)
  // ------------------------------------------------------------------
  const [stakePiInput, setStakePiInput] = useState("1");
  const [lockDays, setLockDays] = useState<30 | 60 | 90>(90);
  const [stakeUptimePct, setStakeUptimePct] = useState(96);
  const [epochNumber, setEpochNumber] = useState(1);
  const [polTreasuryPiEq, setPolTreasuryPiEq] = useState(0.45);
  const [positions, setPositions] = useState<SimStakePosition[]>([
    {
      stakeId: "LAB_STK_001",
      principalPi: 5,
      lockTierDays: 90,
      lockMultiplier: 1.5,
      uptimePct: 96,
      status: "ACTIVE",
      accruedPiEq: 0.042,
      claimedPiEq: 0,
    },
  ]);

  const lockMultiplierMap: Record<30 | 60 | 90, number> = { 30: 1.0, 60: 1.25, 90: 1.5 };
  const uptimeInfo = useMemo(
    () => computeUptimeMultiplier(stakeUptimePct),
    [stakeUptimePct]
  );

  const totalPoolStakedPi = useMemo(
    () => 120 + positions.reduce((acc, p) => acc + p.principalPi, 0),
    [positions]
  );

  const handleAddSimStake = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number.parseFloat(stakePiInput);
    if (!Number.isFinite(amt) || amt < 0.1 || amt > 25) return;
    setPositions((prev) => [
      {
        stakeId: makeFakeHash("LAB_STK"),
        principalPi: Number(amt.toFixed(4)),
        lockTierDays: lockDays,
        lockMultiplier: lockMultiplierMap[lockDays],
        uptimePct: stakeUptimePct,
        status: "ACTIVE",
        accruedPiEq: 0,
        claimedPiEq: 0,
      },
      ...prev,
    ]);
  };

  const handleSettleSimEpoch = () => {
    // Simulate a 1.00 Pi real-fee epoch pool -> 70% (0.70 Pi eq) to active stakers, 30% (0.30 Pi eq) to POL
    const grossFeePoolPiEq = 1.0;
    const stakerShare70 = grossFeePoolPiEq * 0.7;
    const polShare30 = grossFeePoolPiEq * 0.3;

    const weights = positions.map((p) => {
      if (p.status !== "ACTIVE") return 0;
      const mult = computeUptimeMultiplier(stakeUptimePct).multiplier;
      return p.principalPi * p.lockMultiplier * mult;
    });
    const peerWeightSum = weights.reduce((a, b) => a + b, 0);
    const totalPoolWeight = 120 * 1.2 + peerWeightSum;

    setPositions((prev) =>
      prev.map((p, idx) => {
        const w = weights[idx];
        const reward = totalPoolWeight > 0 && w > 0 ? (stakerShare70 * w) / totalPoolWeight : 0;
        return {
          ...p,
          uptimePct: stakeUptimePct,
          accruedPiEq: Number((p.accruedPiEq + reward).toFixed(6)),
        };
      })
    );
    setPolTreasuryPiEq((prev) => Number((prev + polShare30).toFixed(4)));
    setEpochNumber((e) => e + 1);
  };

  const handleClaimSimYield = (stakeId: string) => {
    setPositions((prev) =>
      prev.map((p) =>
        p.stakeId === stakeId
          ? {
              ...p,
              claimedPiEq: Number((p.claimedPiEq + p.accruedPiEq).toFixed(6)),
              accruedPiEq: 0,
            }
          : p
      )
    );
  };

  const handleUnbondSimStake = (stakeId: string) => {
    setPositions((prev) =>
      prev.map((p) =>
        p.stakeId === stakeId ? { ...p, status: "UNBONDING" } : p
      )
    );
  };

  // ------------------------------------------------------------------
  // TAB 3: NODE REGISTRATION & UPTIME SHIELD DEMO (SoloHost DePIN)
  // ------------------------------------------------------------------
  const [nodeLabelInput, setNodeLabelInput] = useState("SoloHost-Kuwait-X570");
  const [nodeWalletInput, setNodeWalletInput] = useState(
    "GBZR7DEMO4SOLOHOST2NODE8KEY5PI9MAINNET3VERIFIED7X570AA"
  );
  const [nodeStep, setNodeStep] = useState<0 | 1 | 2>(0);
  const [simOperatorId, setSimOperatorId] = useState("BZR-USR-8842");
  const [simNodeId, setSimNodeId] = useState("SOLO-NODE-X570");
  const [simNodeUptime, setSimNodeUptime] = useState(96.4);
  const [nodeHeartbeats, setNodeHeartbeats] = useState<
    Array<{ ts: string; uptime: number; status: string; payoutEligible: boolean }>
  >([]);

  const handleRegisterSimNode = () => {
    const suffix = Math.floor(1000 + Math.random() * 9000);
    setSimOperatorId(`BZR-USR-${suffix}`);
    setSimNodeId(`SOLO-${nodeLabelInput.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toUpperCase() || "NODE"}-${suffix}`);
    setNodeStep(1);
  };

  const handleBindSimNode = () => {
    setNodeStep(2);
    setSimNodeUptime(96.4);
    setNodeHeartbeats([
      {
        ts: nowTime(),
        uptime: 96.4,
        status: "SHIELDED · ACTIVE",
        payoutEligible: true,
      },
    ]);
  };

  const triggerNodeTelemetry = (nextUptime: number) => {
    setSimNodeUptime(nextUptime);
    const eligible = nextUptime >= 90;
    const label =
      nextUptime >= 92
        ? "SHIELDED · 1.00x WEIGHT"
        : nextUptime >= 90
          ? "RAMPING GRACE BUFFER"
          : "QUARANTINED · 0x YIELD (SLA BREACH)";
    setNodeHeartbeats((prev) =>
      [{ ts: nowTime(), uptime: nextUptime, status: label, payoutEligible: eligible }, ...prev].slice(0, 6)
    );
  };

  // ------------------------------------------------------------------
  // TAB 4 & TAB 5: GOVERNANCE PRESETS + GUARDRAIL & MESH VERIFY
  // ------------------------------------------------------------------
  const [govNetworkMode, setGovNetworkMode] = useState<"MAINNET" | "TESTNET">("MAINNET");
  const [activePreset, setActivePreset] = useState<DemoGovernancePreset>(
    TIER_GOVERNANCE_PRESETS[0]
  );
  const [customDraft, setCustomDraft] = useState<{
    tier: DemoGovernancePreset["tier"];
    chamber: DemoGovernancePreset["chamber"];
    scope: DemoGovernancePreset["scope"];
    targetParameter: string;
    proposedValue: string;
    trustScore: number;
    uptimeShield: number;
    title: string;
    description: string;
    simulateRecentProposal: boolean;
  }>({
    tier: GUARDRAIL_ATTACK_PRESETS[0].tier,
    chamber: GUARDRAIL_ATTACK_PRESETS[0].chamber,
    scope: GUARDRAIL_ATTACK_PRESETS[0].scope,
    targetParameter: GUARDRAIL_ATTACK_PRESETS[0].targetParameter,
    proposedValue: GUARDRAIL_ATTACK_PRESETS[0].proposedValue,
    trustScore: GUARDRAIL_ATTACK_PRESETS[0].trustScore,
    uptimeShield: GUARDRAIL_ATTACK_PRESETS[0].uptimeShield,
    title: GUARDRAIL_ATTACK_PRESETS[0].title,
    description: GUARDRAIL_ATTACK_PRESETS[0].description,
    simulateRecentProposal: false,
  });
  const [adjudicating, setAdjudicating] = useState(false);
  const [verdict, setVerdict] = useState<AdjudicatorApiResponse | null>(null);
  const [ballotSimState, setBallotSimState] = useState<
    "IDLE" | "VOTING" | "SOFT_VETOED" | "RATIFIED"
  >("IDLE");

  const runLiveMeshVerification = useCallback(
    async (payload: {
      tier: string;
      chamber: string;
      scope: string;
      targetParameter: string;
      proposedValue: string;
      trustScore: number;
      uptimeShield: number;
      title: string;
      description: string;
      simulateRecentProposal?: boolean;
      networkMode?: "MAINNET" | "TESTNET";
    }) => {
      setAdjudicating(true);
      setBallotSimState("IDLE");
      try {
        const res = await fetch("/api/demo/test-lab/adjudicate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...payload,
            networkMode: payload.networkMode ?? govNetworkMode,
          }),
        });
        const data = (await res.json()) as AdjudicatorApiResponse;
        setVerdict(data);
      } catch (err: unknown) {
        setVerdict({
          success: false,
          error:
            err instanceof Error
              ? err.message
              : "Failed to reach MESH Adjudicator.",
        });
      } finally {
        setAdjudicating(false);
      }
    },
    [govNetworkMode]
  );

  const selectAndVerifyPreset = (preset: DemoGovernancePreset) => {
    setActivePreset(preset);
    setCustomDraft({
      tier: preset.tier,
      chamber: preset.chamber,
      scope: preset.scope,
      targetParameter: preset.targetParameter,
      proposedValue: preset.proposedValue,
      trustScore: preset.trustScore,
      uptimeShield: preset.uptimeShield,
      title: preset.title,
      description: preset.description,
      simulateRecentProposal: false,
    });
    void runLiveMeshVerification({
      tier: preset.tier,
      chamber: preset.chamber,
      scope: preset.scope,
      targetParameter: preset.targetParameter,
      proposedValue: preset.proposedValue,
      trustScore: preset.trustScore,
      uptimeShield: preset.uptimeShield,
      title: preset.title,
      description: preset.description,
      networkMode: govNetworkMode,
    });
  };

  const renderVerificationResult = () => {
    if (!verdict) return null;
    if (!verdict.success || !verdict.gates) {
      return (
        <div className="rounded-xl border border-rose-800/70 bg-rose-950/35 p-3 text-xs font-mono text-rose-200">
          {verdict.error || "Verification error."}
        </div>
      );
    }

    const { cooldown, semanticFirewall, triStateAdjudicator, vrfElderPanel } =
      verdict.gates;
    const outcome = verdict.finalOutcome;
    const outcomeColor =
      outcome === "APPROVED"
        ? "border-emerald-700/80 bg-emerald-950/35 text-emerald-300"
        : outcome === "BORDERLINE_ESCALATED"
          ? "border-amber-700/80 bg-amber-950/35 text-amber-300"
          : "border-rose-700/80 bg-rose-950/40 text-rose-300";

    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-950 p-3.5 space-y-3 font-mono text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
          <div className="flex items-center gap-1.5 font-bold uppercase text-slate-100">
            <Cpu className="w-4 h-4 text-cyan-400 shrink-0" />
            <span>{lab.verdictHeading}</span>
          </div>
          <span
            className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase ${outcomeColor}`}
          >
            {outcome}
          </span>
        </div>

        {/* Gate 1: Cooldown */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-200">
              {lab.gate1Title} ({verdict.networkMode})
            </span>
            <span
              className={`text-[10px] font-bold uppercase ${
                cooldown.active.allowed ? "text-emerald-400" : "text-rose-400"
              }`}
            >
              {cooldown.active.allowed ? "PASS" : cooldown.active.code || "BLOCKED"}
            </span>
          </div>
          <div className="text-[11px] text-slate-400">
            {lab.mainnetBase}: {formatDurationMs(cooldown.mainnetBaseMs)} · {lab.academyBase}:{" "}
            {formatDurationMs(cooldown.testnetBaseMs)}
          </div>
          {!cooldown.active.allowed && cooldown.active.reason && (
            <div className="text-[11px] text-rose-300">{cooldown.active.reason}</div>
          )}
        </div>

        {/* Gate 2: Semantic Firewall */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-200">
              {lab.gate2Title}
            </span>
            <span
              className={`text-[10px] font-bold uppercase ${
                semanticFirewall.aligned ? "text-emerald-400" : "text-rose-400"
              }`}
            >
              {semanticFirewall.aligned ? "ALIGNED" : "BLOCKED"}
            </span>
          </div>
          {!semanticFirewall.aligned && semanticFirewall.reason && (
            <div className="text-[11px] text-rose-300 leading-relaxed">
              {semanticFirewall.reason}
            </div>
          )}
        </div>

        {/* Gate 3: Tri-State Constitutional Adjudicator */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-200">
              {lab.gate3Title}
            </span>
            <span
              className={`text-[10px] font-bold uppercase ${
                triStateAdjudicator.outcome === "APPROVED"
                  ? "text-emerald-400"
                  : triStateAdjudicator.outcome === "BORDERLINE_ESCALATED"
                    ? "text-amber-400"
                    : "text-rose-400"
              }`}
            >
              {triStateAdjudicator.outcome}
            </span>
          </div>
          <div className="text-[11px] text-slate-400">
            Chamber: {triStateAdjudicator.resolvedChamber} · Scope:{" "}
            {triStateAdjudicator.resolvedScope} · Next Status:{" "}
            <strong className="text-slate-200">{triStateAdjudicator.nextStatus}</strong>
          </div>

          {triStateAdjudicator.violations.length > 0 && (
            <div className="space-y-1.5 pt-1">
              {triStateAdjudicator.violations.map((v, idx) => (
                <div
                  key={`${v.code}_${idx}`}
                  className="rounded-lg border border-rose-800/70 bg-rose-950/40 p-2 text-[11px]"
                >
                  <div className="font-bold text-rose-300">
                    {v.article} · [{v.code}]
                  </div>
                  <p className="text-rose-100/90 mt-0.5 leading-snug">
                    {v.explanation}
                  </p>
                </div>
              ))}
            </div>
          )}

          {triStateAdjudicator.borderlineFlags.length > 0 && (
            <div className="space-y-1.5 pt-1">
              {triStateAdjudicator.borderlineFlags.map((bf, idx) => (
                <div
                  key={`${bf.heuristic}_${idx}`}
                  className="rounded-lg border border-amber-800/70 bg-amber-950/40 p-2 text-[11px]"
                >
                  <div className="font-bold text-amber-300">
                    5-Elder Review Escalation · [{bf.heuristic}]
                  </div>
                  <p className="text-amber-100/90 mt-0.5 leading-snug">
                    {bf.reason}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Gate 4: Cryptographic Seal / VRF Jury */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 space-y-1.5">
          <div className="text-[11px] font-semibold text-slate-200">
            {lab.gate4Title}
          </div>
          {triStateAdjudicator.adjudicatorSealHash ? (
            <>
              <div className="text-[10px] text-emerald-300 break-all">
                SHA-256 Seal: {triStateAdjudicator.adjudicatorSealHash}
              </div>
              <div className="text-[11px] text-slate-400">
                {lab.requiredChambers}:{" "}
                <span className="text-slate-200">
                  {triStateAdjudicator.requiredChambers.join(", ")}
                </span>
              </div>
              {outcome === "APPROVED" && (
                <div className="pt-2 border-t border-slate-800 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setBallotSimState("VOTING")}
                    className="min-h-9 px-2.5 rounded-lg bg-cyan-500/20 border border-cyan-600/70 text-cyan-200 text-[11px] font-semibold cursor-pointer"
                  >
                    {lab.openBallotBtn}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBallotSimState("SOFT_VETOED")}
                    className="min-h-9 px-2.5 rounded-lg bg-amber-500/20 border border-amber-600/70 text-amber-200 text-[11px] font-semibold cursor-pointer"
                  >
                    {lab.softVetoBtn}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBallotSimState("RATIFIED")}
                    className="min-h-9 px-2.5 rounded-lg bg-emerald-500/20 border border-emerald-600/70 text-emerald-200 text-[11px] font-semibold cursor-pointer"
                  >
                    {lab.ratifyBtn}
                  </button>
                </div>
              )}
              {ballotSimState !== "IDLE" && (
                <div className="text-[11px] text-cyan-300 pt-1">
                  {lab.simLifecycle}:{" "}
                  <strong>
                    {ballotSimState === "VOTING"
                      ? "ACTIVE BALLOT — Quadratic VP voting open across required chambers"
                      : ballotSimState === "SOFT_VETOED"
                        ? "FOUNDER 72H HOLD — Logged in AuditLog; chamber may override via 67% re-ballot"
                        : "RATIFIED & EXECUTED — Constitutional parameter update sealed"}
                  </strong>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-1">
              <div className="text-[11px] text-slate-400">
                {outcome === "BORDERLINE_ESCALATED"
                  ? `Routed to 5-Elder VRF Council (${triStateAdjudicator.elderReviewWindowHours ?? 24}h window):`
                  : "Proposal halted before ballot creation — no adjudicator seal issued."}
              </div>
              {outcome === "BORDERLINE_ESCALATED" && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {vrfElderPanel.map((elder) => (
                    <span
                      key={elder}
                      className="rounded border border-amber-800/70 bg-amber-950/50 px-1.5 py-0.5 text-[10px] text-amber-200"
                    >
                      {elder}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-3 sm:px-6 pt-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))] overflow-x-hidden">
      <div className="max-w-3xl mx-auto space-y-4">
        {/* Sandbox Isolation Banner */}
        <div className="rounded-2xl border border-amber-700/70 bg-amber-950/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
          <div className="flex items-center gap-2 text-amber-200 min-w-0">
            <FlaskConical className="w-4 h-4 shrink-0 text-amber-400" />
            <span className="font-semibold">{t("testlab.banner")}</span>
          </div>
          <Link
            href="/dashboard/marketplace"
            className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 text-[11px] font-bold text-emerald-300 hover:text-emerald-200 underline underline-offset-2"
          >
            <span>{t("testlab.liveCheckout")}</span>
            <ArrowRight className="w-3 h-3 rtl:rotate-180" />
          </Link>
        </div>

        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Link
              href="/demo"
              aria-label="Back to Demo Showcase"
              className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-300 hover:text-white shrink-0"
            >
              <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
            </Link>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold font-mono uppercase tracking-wider text-slate-100 truncate">
                {t("testlab.title")}
              </h1>
              <p className="text-xs text-slate-400">{t("testlab.subtitle")}</p>
            </div>
          </div>
        </header>

        {/* 6-Module Tab Switcher (384px S23 Ultra friendly) */}
        <nav
          aria-label="Mainnet Test-Lab Modules"
          className="grid grid-cols-2 min-[380px]:grid-cols-3 sm:grid-cols-6 gap-1.5"
        >
          {(
            [
              { id: "market", label: t("testlab.tab.market"), icon: ShoppingBag },
              { id: "staking", label: t("testlab.tab.staking"), icon: Coins },
              { id: "node", label: t("testlab.tab.node"), icon: Server },
              { id: "gov", label: t("testlab.tab.gov"), icon: Scale },
              { id: "guardrails", label: t("testlab.tab.guardrails"), icon: ShieldAlert },
              {
                id: "bqv",
                label: BQV_TAB_LABELS[locale] ?? "BQV PQC",
                icon: KeyRound,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-pressed={active}
                className={`min-h-11 rounded-xl border px-2 py-2 font-mono text-[11px] font-semibold uppercase flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  active
                    ? "border-emerald-500/80 bg-emerald-950/60 text-emerald-200"
                    : "border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200"
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* ============================================================ */}
        {/* TAB 1: MARKETPLACE ESCROW DEMO                               */}
        {/* ============================================================ */}
        {activeTab === "market" && (
          <section className="space-y-3.5">
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                  <ShoppingBag className="w-4 h-4 shrink-0" />
                  <span>{lab.marketStep1Title}</span>
                </h2>
                <span className="font-mono text-[10px] text-slate-400">
                  {lab.marketStep1Badge}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {DEMO_MAINNET_LISTINGS.map((item) => (
                  <div
                    key={item.id}
                    className={`rounded-xl border p-3 flex flex-col justify-between gap-2.5 ${
                      selectedListing.id === item.id && escrowOrder
                        ? "border-emerald-600/80 bg-emerald-950/20"
                        : "border-slate-800 bg-slate-950"
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-1 text-[10px] font-mono text-slate-400">
                        <span className="truncate">{item.category}</span>
                        <span className="text-emerald-300 font-bold shrink-0">
                          {item.pricePi} Pi
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-slate-100 leading-snug">
                        {item.title}
                      </div>
                      <div className="text-[11px] font-mono text-cyan-300 truncate">
                        {item.sellerHandle}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleLockDemoEscrow(item)}
                      className="w-full min-h-10 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-mono text-[11px] font-bold uppercase cursor-pointer transition-colors"
                    >
                      {lab.lockEscrowPrefix} {item.pricePi} {lab.lockEscrowSuffix}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {escrowOrder && (
              <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                  <div className="font-mono text-xs min-w-0">
                    <div className="font-bold text-slate-100 truncate">
                      {escrowOrder.orderId} · {escrowOrder.listing.pricePi} Pi
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      Pi TXID: {escrowOrder.piTxid}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="rounded-md border border-cyan-700/70 bg-cyan-950/60 px-2 py-0.5 font-mono text-[10px] font-bold text-cyan-200">
                      {escrowOrder.status}
                    </span>
                    <span className="rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                      {escrowOrder.settlementMode}
                    </span>
                  </div>
                </div>

                {/* Seller Fulfillment Step */}
                {escrowOrder.status === "LOCKED" && (
                  <div className="rounded-xl border border-cyan-800/60 bg-slate-950 p-3 space-y-2">
                    <div className="font-mono text-[11px] font-bold uppercase text-cyan-300 flex items-center gap-1.5">
                      <Store className="w-3.5 h-3.5" />
                      <span>
                        {lab.sellerStep2Title} ({escrowOrder.listing.sellerNodeId})
                      </span>
                    </div>
                    <input
                      type="text"
                      value={deliveryNoteInput}
                      onChange={(e) => setDeliveryNoteInput(e.target.value)}
                      className="w-full min-h-10 rounded-lg border border-slate-800 bg-slate-900 px-3 text-xs font-mono text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={handleSellerDeliver}
                      className="w-full min-h-11 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-mono text-xs font-bold uppercase cursor-pointer"
                    >
                      {lab.markDeliveredBtn}
                    </button>
                  </div>
                )}

                {/* Buyer Release OR Dispute */}
                {(escrowOrder.status === "LOCKED" || escrowOrder.status === "DELIVERED") && (
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2.5">
                    <div className="font-mono text-[11px] font-bold uppercase text-emerald-300">
                      {lab.buyerStep3Title}
                    </div>
                    <button
                      type="button"
                      onClick={handleBuyerRelease}
                      className="w-full min-h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-mono text-xs font-bold uppercase cursor-pointer"
                    >
                      {lab.confirmReleasePrefix} {escrowOrder.listing.pricePi} {lab.confirmReleaseSuffix}
                    </button>
                    <div className="pt-2 border-t border-slate-800 space-y-2">
                      <input
                        type="text"
                        value={disputeReasonInput}
                        onChange={(e) => setDisputeReasonInput(e.target.value)}
                        className="w-full min-h-10 rounded-lg border border-slate-800 bg-slate-900 px-3 text-xs font-mono text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={handleOpenDispute}
                        className="w-full min-h-10 rounded-xl border border-rose-700/80 bg-rose-950/40 hover:bg-rose-900/40 text-rose-200 font-mono text-xs font-semibold uppercase cursor-pointer"
                      >
                        {lab.openDisputeBtn}
                      </button>
                    </div>
                  </div>
                )}

                {/* Dispute Panel */}
                {escrowOrder.status === "DISPUTED" && (
                  <div className="rounded-xl border border-rose-800/70 bg-rose-950/20 p-3 space-y-2.5">
                    <div className="font-mono text-[11px] font-bold uppercase text-rose-300 flex items-center gap-1.5">
                      <Gavel className="w-3.5 h-3.5" />
                      <span>{lab.disputePanelTitle}</span>
                    </div>
                    {!escrowOrder.sellerResponse && (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={sellerResponseInput}
                          onChange={(e) => setSellerResponseInput(e.target.value)}
                          className="w-full min-h-10 rounded-lg border border-slate-800 bg-slate-900 px-3 text-xs font-mono text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={handleSellerDisputeRespond}
                          className="w-full min-h-10 rounded-lg border border-cyan-700/70 bg-cyan-950/40 text-cyan-200 font-mono text-xs font-semibold uppercase cursor-pointer"
                        >
                          {lab.sellerRespondBtn}
                        </button>
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => handleElderResolve("BUYER")}
                        className="min-h-11 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-mono text-xs font-bold uppercase cursor-pointer"
                      >
                        {lab.ruleBuyerBtn}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleElderResolve("SELLER")}
                        className="min-h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-mono text-xs font-bold uppercase cursor-pointer"
                      >
                        {lab.ruleSellerBtn}
                      </button>
                    </div>
                  </div>
                )}

                {/* Timeline */}
                <div className="space-y-1.5 pt-1">
                  <div className="font-mono text-[10px] uppercase text-slate-400">
                    {lab.auditTraceHeading}
                  </div>
                  {escrowOrder.timeline.map((ev, i) => (
                    <div
                      key={`${ev.event}_${i}`}
                      className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-2 text-[11px] font-mono"
                    >
                      <div className="flex items-center justify-between gap-2 text-emerald-300 font-semibold">
                        <span>{ev.event}</span>
                        <span className="text-slate-500">{ev.ts}</span>
                      </div>
                      <p className="text-slate-300 mt-0.5 leading-snug">{ev.detail}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* ============================================================ */}
        {/* TAB 2: INVESTOR STAKING DEMO                                 */}
        {/* ============================================================ */}
        {activeTab === "staking" && (
          <section className="space-y-3.5">
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                  <Coins className="w-4 h-4 shrink-0" />
                  <span>{lab.stakingHeading}</span>
                </h2>
                <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                  Epoch #{epochNumber} · {totalPoolStakedPi.toFixed(1)} / 1,000 Pi
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 font-mono text-xs">
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5">
                  <div className="text-[10px] text-slate-400 uppercase">{lab.feeSplitLabel}</div>
                  <div className="text-emerald-300 font-bold mt-0.5">{lab.feeSplitValue}</div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5">
                  <div className="text-[10px] text-slate-400 uppercase">{lab.polReserveLabel}</div>
                  <div className="text-amber-300 font-bold tabular-nums mt-0.5">
                    {polTreasuryPiEq.toFixed(4)} Pi eq.
                  </div>
                </div>
              </div>

              {/* Uptime Shield Interactive Slider */}
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
                  <label htmlFor="lab-uptime-slider" className="text-slate-300">
                    {lab.uptimeShieldLabel}: <strong className="text-cyan-300">{stakeUptimePct}%</strong>
                  </label>
                  <span
                    className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                      uptimeInfo.status === "SHIELDED"
                        ? "bg-emerald-950 text-emerald-300 border border-emerald-700"
                        : uptimeInfo.status === "RAMPING"
                          ? "bg-amber-950 text-amber-300 border border-amber-700"
                          : "bg-rose-950 text-rose-300 border border-rose-700"
                    }`}
                  >
                    {uptimeInfo.status} ({uptimeInfo.multiplier.toFixed(2)}x)
                  </span>
                </div>
                <input
                  id="lab-uptime-slider"
                  type="range"
                  min={80}
                  max={100}
                  step={0.5}
                  value={stakeUptimePct}
                  onChange={(e) => setStakeUptimePct(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
                <div className="text-[10px] font-mono text-slate-400">
                  {lab.uptimeLegend}
                </div>
              </div>

              {/* Lock Stake Form */}
              <form onSubmit={handleAddSimStake} className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0.1"
                    max="25"
                    step="0.1"
                    value={stakePiInput}
                    onChange={(e) => setStakePiInput(e.target.value)}
                    aria-label="Simulated stake amount in Pi"
                    className="flex-1 min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 font-mono text-xs text-slate-100 tabular-nums"
                  />
                  <button
                    type="submit"
                    className="min-h-11 px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-mono text-xs font-bold uppercase cursor-pointer shrink-0"
                  >
                    {lab.simulateStakeBtn}
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1.5 font-mono text-xs">
                  {([30, 60, 90] as const).map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => setLockDays(days)}
                      aria-pressed={lockDays === days}
                      className={`min-h-10 rounded-lg border font-semibold cursor-pointer ${
                        lockDays === days
                          ? "border-cyan-500 bg-cyan-950/70 text-cyan-200"
                          : "border-slate-800 bg-slate-950 text-slate-400"
                      }`}
                    >
                      {days}d ({lockMultiplierMap[days]}x)
                    </button>
                  ))}
                </div>
              </form>

              <button
                type="button"
                onClick={handleSettleSimEpoch}
                className="w-full min-h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-mono text-xs font-bold uppercase flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>
                  {lab.simulateEpochPrefix} #{epochNumber} {lab.simulateEpochSuffix}
                </span>
              </button>

              {/* Positions */}
              <div className="space-y-2">
                {positions.map((pos) => (
                  <div
                    key={pos.stakeId}
                    className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2 font-mono text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-100">
                        {pos.stakeId} · {pos.principalPi} Pi ({pos.lockTierDays}d · {pos.lockMultiplier}x)
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                          pos.status === "ACTIVE"
                            ? "bg-cyan-950 text-cyan-300 border border-cyan-800"
                            : "bg-amber-950 text-amber-300 border border-amber-800"
                        }`}
                      >
                        {pos.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 tabular-nums">
                      {lab.accruedYieldLabel}: <strong className="text-emerald-300">{pos.accruedPiEq.toFixed(6)} Pi eq.</strong> · {lab.claimedLabel}: {pos.claimedPiEq.toFixed(6)} Pi eq.
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={pos.accruedPiEq <= 0}
                        onClick={() => handleClaimSimYield(pos.stakeId)}
                        className="min-h-9 px-3 rounded-lg bg-emerald-500/20 border border-emerald-700 text-emerald-200 text-[11px] font-semibold disabled:opacity-40 cursor-pointer"
                      >
                        {lab.claimYieldBtn}
                      </button>
                      {pos.status === "ACTIVE" && (
                        <button
                          type="button"
                          onClick={() => handleUnbondSimStake(pos.stakeId)}
                          className="min-h-9 px-3 rounded-lg border border-amber-700/70 bg-amber-950/30 text-amber-200 text-[11px] font-semibold cursor-pointer"
                        >
                          {lab.requestUnbondBtn}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* ============================================================ */}
        {/* TAB 3: NODE REGISTRATION & UPTIME SHIELD DEMO                */}
        {/* ============================================================ */}
        {activeTab === "node" && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-teal-300 flex items-center gap-1.5">
                <Server className="w-4 h-4 shrink-0" />
                <span>{lab.nodeHeading}</span>
              </h2>
              <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-300">
                {lab.nodeStepPrefix} {nodeStep + 1} {lab.nodeStepOf} 3
              </span>
            </div>

            <div className="space-y-2.5 font-mono text-xs">
              <div className="space-y-1">
                <label htmlFor="lab-node-name" className="text-[11px] text-slate-400">
                  {lab.nodeLabelField}
                </label>
                <input
                  id="lab-node-name"
                  type="text"
                  value={nodeLabelInput}
                  onChange={(e) => setNodeLabelInput(e.target.value)}
                  className="w-full min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 text-xs text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="lab-node-wallet" className="text-[11px] text-slate-400">
                  {lab.nodeWalletField}
                </label>
                <input
                  id="lab-node-wallet"
                  type="text"
                  value={nodeWalletInput}
                  onChange={(e) => setNodeWalletInput(e.target.value)}
                  className="w-full min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 text-xs text-slate-100"
                />
              </div>

              {nodeStep === 0 && (
                <button
                  type="button"
                  onClick={handleRegisterSimNode}
                  className="w-full min-h-11 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold uppercase cursor-pointer"
                >
                  {lab.nodeStep1Btn}
                </button>
              )}

              {nodeStep >= 1 && (
                <div className="rounded-xl border border-teal-800/70 bg-teal-950/25 p-3 space-y-1">
                  <div className="text-teal-300 font-bold">
                    Operator ID: {simOperatorId} · Node: {simNodeId}
                  </div>
                  <div className="text-[11px] text-slate-300 break-all">
                    Bound Wallet: {nodeWalletInput}
                  </div>
                  {nodeStep === 1 && (
                    <button
                      type="button"
                      onClick={handleBindSimNode}
                      className="mt-2 w-full min-h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold uppercase cursor-pointer"
                    >
                      {lab.nodeStep2Btn}
                    </button>
                  )}
                </div>
              )}

              {nodeStep === 2 && (
                <div className="space-y-3">
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[10px] text-slate-400 uppercase">{lab.rollingUptimeLabel}</div>
                      <div
                        className={`text-lg font-bold tabular-nums ${
                          simNodeUptime >= 92
                            ? "text-emerald-300"
                            : simNodeUptime >= 90
                              ? "text-amber-300"
                              : "text-rose-400"
                        }`}
                      >
                        {simNodeUptime.toFixed(1)}%
                      </div>
                    </div>
                    <span
                      className={`rounded-md border px-2 py-1 text-[10px] font-bold uppercase ${
                        simNodeUptime >= 90
                          ? "border-emerald-700 bg-emerald-950 text-emerald-300"
                          : "border-rose-700 bg-rose-950 text-rose-300"
                      }`}
                    >
                      {simNodeUptime >= 90 ? lab.payoutEligibleBadge : lab.quarantinedBadge}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => triggerNodeTelemetry(96.8)}
                      className="min-h-11 rounded-xl bg-emerald-500/20 border border-emerald-700 text-emerald-200 font-semibold uppercase cursor-pointer"
                    >
                      {lab.healthyPulseBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerNodeTelemetry(87.2)}
                      className="min-h-11 rounded-xl bg-rose-500/20 border border-rose-700 text-rose-200 font-semibold uppercase cursor-pointer"
                    >
                      {lab.simOutageBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerNodeTelemetry(92.4)}
                      className="min-h-11 rounded-xl bg-cyan-500/20 border border-cyan-700 text-cyan-200 font-semibold uppercase cursor-pointer"
                    >
                      {lab.restoreShieldBtn}
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[10px] text-slate-400 uppercase">
                      {lab.heartbeatLogHeading}
                    </div>
                    {nodeHeartbeats.map((hb, idx) => (
                      <div
                        key={`${hb.ts}_${idx}`}
                        className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                      >
                        <span className={hb.payoutEligible ? "text-emerald-300" : "text-rose-300"}>
                          {hb.uptime.toFixed(1)}% · {hb.status}
                        </span>
                        <span className="text-slate-500 shrink-0">{hb.ts}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* ============================================================ */}
        {/* TAB 4: GOVERNANCE PRESETS FOR EVERY TIER (T1-T5 + FOUNDER)   */}
        {/* ============================================================ */}
        {activeTab === "gov" && (
          <section className="space-y-3.5">
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-purple-300 flex items-center gap-1.5">
                  <Scale className="w-4 h-4 shrink-0" />
                  <span>{lab.govHeading}</span>
                </h2>
                <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-0.5 font-mono text-[10px]">
                  <button
                    type="button"
                    onClick={() => setGovNetworkMode("MAINNET")}
                    className={`px-2 py-1 rounded font-bold cursor-pointer ${
                      govNetworkMode === "MAINNET"
                        ? "bg-amber-500/20 text-amber-300"
                        : "text-slate-400"
                    }`}
                  >
                    Mainnet (3–28d)
                  </button>
                  <button
                    type="button"
                    onClick={() => setGovNetworkMode("TESTNET")}
                    className={`px-2 py-1 rounded font-bold cursor-pointer ${
                      govNetworkMode === "TESTNET"
                        ? "bg-cyan-500/20 text-cyan-300"
                        : "text-slate-400"
                    }`}
                  >
                    Academy (1–5m)
                  </button>
                </div>
              </div>

              <p className="text-xs text-slate-400 leading-relaxed">
                {lab.govIntro}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {TIER_GOVERNANCE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={adjudicating}
                    onClick={() => selectAndVerifyPreset(preset)}
                    className={`text-start rounded-xl border p-3 space-y-1.5 transition-colors cursor-pointer ${
                      activePreset.id === preset.id && verdict
                        ? "border-purple-500/80 bg-purple-950/25"
                        : "border-slate-800 bg-slate-950 hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                      <span className="font-bold uppercase text-purple-300">
                        {preset.badge}
                      </span>
                      <span className="text-slate-400 truncate">
                        {preset.cooldownSummary}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-slate-100 leading-snug">
                      {preset.label}
                    </div>
                    <div className="font-mono text-[10px] text-cyan-300 truncate">
                      {preset.targetParameter} = {preset.proposedValue} ({preset.chamber})
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {adjudicating && (
              <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 flex items-center justify-center gap-2 font-mono text-xs text-cyan-300">
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>{lab.govRunning}</span>
              </div>
            )}

            {!adjudicating && renderVerificationResult()}
          </section>
        )}

        {/* ============================================================ */}
        {/* TAB 5: CONSTITUTIONAL GUARDRAILS & HOW MESH VERIFIES         */}
        {/* ============================================================ */}
        {activeTab === "guardrails" && (
          <section className="space-y-3.5">
            <div className="rounded-2xl border border-rose-900/60 bg-slate-900 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-rose-300 flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>{lab.guardrailsHeading}</span>
                </h2>
                <span className="font-mono text-[10px] text-slate-400">
                  {lab.guardrailsBadge}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {GUARDRAIL_ATTACK_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={adjudicating}
                    onClick={() => selectAndVerifyPreset(preset)}
                    className={`text-start rounded-xl border p-3 space-y-1 transition-colors cursor-pointer ${
                      activePreset.id === preset.id && verdict
                        ? preset.category === "BORDERLINE"
                          ? "border-amber-500/80 bg-amber-950/25"
                          : "border-rose-500/80 bg-rose-950/30"
                        : "border-slate-800 bg-slate-950 hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                      <span
                        className={`font-bold uppercase ${
                          preset.category === "BORDERLINE"
                            ? "text-amber-300"
                            : "text-rose-300"
                        }`}
                      >
                        {preset.badge}
                      </span>
                      <span className="text-slate-500">{preset.expectedOutcome}</span>
                    </div>
                    <div className="text-xs font-semibold text-slate-100 leading-snug">
                      {preset.label}
                    </div>
                    <div className="font-mono text-[10px] text-slate-400 truncate">
                      {preset.targetParameter} = {preset.proposedValue}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Custom Proposal MESH Verifier */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runLiveMeshVerification({
                  ...customDraft,
                  networkMode: govNetworkMode,
                });
              }}
              className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3 font-mono text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                  <Activity className="w-4 h-4 shrink-0" />
                  <span>{lab.customVerifierHeading}</span>
                </h3>
                <span className="text-[10px] text-slate-400">{lab.customVerifierHint}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[10px] text-slate-400 block">{lab.proposerTierLabel}</span>
                  <select
                    value={customDraft.tier}
                    onChange={(e) =>
                      setCustomDraft((d) => ({
                        ...d,
                        tier: e.target.value as DemoGovernancePreset["tier"],
                      }))
                    }
                    className="w-full min-h-10 rounded-xl border border-slate-800 bg-slate-950 px-2.5 text-xs text-slate-100"
                  >
                    <option value="OBSERVER">OBSERVER (0% Rights)</option>
                    <option value="CITIZEN">T1 · CITIZEN</option>
                    <option value="NOVICE">T2 · NOVICE / MERCHANT</option>
                    <option value="ACADEMY_CORE">T3 · ACADEMY_CORE</option>
                    <option value="MESH_GUARDIAN">T4 · MESH_GUARDIAN</option>
                    <option value="GENESIS">T5 · GENESIS ELDER</option>
                    <option value="BAZAAR_FOUNDER">CHAMBER 1 · BAZAAR_FOUNDER</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[10px] text-slate-400 block">{lab.chamberLabel}</span>
                  <select
                    value={customDraft.chamber}
                    onChange={(e) =>
                      setCustomDraft((d) => ({
                        ...d,
                        chamber: e.target.value as DemoGovernancePreset["chamber"],
                      }))
                    }
                    className="w-full min-h-10 rounded-xl border border-slate-800 bg-slate-950 px-2.5 text-xs text-slate-100"
                  >
                    <option value="CITIZEN">CITIZEN</option>
                    <option value="MERCHANT">MERCHANT</option>
                    <option value="SERVICE_PROVIDER">SERVICE_PROVIDER</option>
                    <option value="GENESIS">GENESIS</option>
                    <option value="FOUNDER">FOUNDER</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[10px] text-slate-400 block">{lab.targetParamLabel}</span>
                  <input
                    type="text"
                    value={customDraft.targetParameter}
                    onChange={(e) =>
                      setCustomDraft((d) => ({ ...d, targetParameter: e.target.value }))
                    }
                    className="w-full min-h-10 rounded-xl border border-slate-800 bg-slate-950 px-2.5 text-xs text-slate-100"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[10px] text-slate-400 block">{lab.proposedValLabel}</span>
                  <input
                    type="text"
                    value={customDraft.proposedValue}
                    onChange={(e) =>
                      setCustomDraft((d) => ({ ...d, proposedValue: e.target.value }))
                    }
                    className="w-full min-h-10 rounded-xl border border-slate-800 bg-slate-950 px-2.5 text-xs text-slate-100"
                  />
                </label>
              </div>

              <label className="space-y-1 block">
                <span className="text-[10px] text-slate-400 block">{lab.titleLabel}</span>
                <input
                  type="text"
                  value={customDraft.title}
                  onChange={(e) => setCustomDraft((d) => ({ ...d, title: e.target.value }))}
                  className="w-full min-h-10 rounded-xl border border-slate-800 bg-slate-950 px-3 text-xs text-slate-100"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-[10px] text-slate-400 block">{lab.descLabel}</span>
                <textarea
                  rows={2}
                  value={customDraft.description}
                  onChange={(e) =>
                    setCustomDraft((d) => ({ ...d, description: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 p-2.5 text-xs text-slate-100"
                />
              </label>

              <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={customDraft.simulateRecentProposal}
                  onChange={(e) =>
                    setCustomDraft((d) => ({
                      ...d,
                      simulateRecentProposal: e.target.checked,
                    }))
                  }
                  className="accent-amber-400"
                />
                <span>{lab.simCooldownLabel}</span>
              </label>

              <button
                type="submit"
                disabled={adjudicating}
                className="w-full min-h-11 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>
                  {adjudicating ? lab.verifyingBtn : lab.runVerifyBtn}
                </span>
              </button>
            </form>

            {!adjudicating && renderVerificationResult()}
          </section>
        )}

        {/* ============================================================ */}
        {/* TAB 6: BAZAAR QUANTUM VAULT (BQV) PHASE 0 PQC LAB            */}
        {/* ============================================================ */}
        {activeTab === "bqv" && <QuantumVaultLabPanel />}

        {/* Quick Architecture Legend */}
        <footer className="rounded-2xl border border-slate-800 bg-slate-900/60 p-3.5 text-[11px] font-mono text-slate-400 flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>{lab.footerNote}</span>
          </span>
          <div className="flex items-center gap-3 shrink-0">
            <Link href="/explorer" className="text-cyan-300 hover:underline">
              {lab.piExplorerLink}
            </Link>
            <Link href="/dashboard" className="text-emerald-300 hover:underline">
              {lab.dashboardLink}
            </Link>
          </div>
        </footer>
      </div>
    </main>
  );
}
