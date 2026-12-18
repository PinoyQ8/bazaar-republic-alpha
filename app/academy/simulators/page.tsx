// Location: app/academy/simulators/page.tsx
"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FlaskConical,
  Gavel,
  Lock,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import {
  format7Decimals,
  formatBpsPct,
  formatRatioBps,
  formatScaled7,
  formatUsdE7,
  type ModelScenarioRunResult,
  type SimulationWindowDays,
} from "@/app/lib/economics/sim/goldPegFeasibility";
import {
  GOVERNANCE_PARAM_CATALOG,
  LAB_PRESETS,
  buildDaoDiscussionReceipt,
  runCommunityLabSimulation,
  type LabPresetId,
} from "./simLabEngine";

const WINDOW_OPTIONS: readonly SimulationWindowDays[] = [30, 60, 90];

const CR_OPTIONS: ReadonlyArray<{ label: string; bps: bigint }> = [
  { label: "1.05x", bps: 10_500n },
  { label: "1.10x", bps: 11_000n },
  { label: "1.25x", bps: 12_500n },
  { label: "1.50x", bps: 15_000n },
];

const XAU_QUICK_PRICES = ["2200.00", "2650.00", "3000.00", "3500.00"] as const;
const PI_QUICK_PRICES = ["0.25", "0.50", "1.00", "2.50"] as const;

function ModelComparisonCard({
  title,
  subtitle,
  tone,
  run,
}: {
  title: string;
  subtitle: string;
  tone: "emerald" | "cyan" | "amber";
  run: ModelScenarioRunResult;
}) {
  const isHealthy = run.daysBelowCr1 === 0;
  const headerAccent =
    tone === "emerald"
      ? "text-emerald-300"
      : tone === "cyan"
      ? "text-cyan-300"
      : "text-amber-300";

  const statusClass = isHealthy
    ? "border-emerald-800/70 bg-emerald-950/60 text-emerald-300"
    : "border-rose-800/70 bg-rose-950/60 text-rose-200";

  return (
    <article className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 space-y-3 min-w-0">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className={`text-sm font-semibold leading-snug truncate ${headerAccent}`}>
            {title}
          </h3>
          <p className="text-xs text-slate-400 truncate mt-0.5">{subtitle}</p>
        </div>
        <span
          className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-mono font-semibold ${statusClass}`}
        >
          {isHealthy ? "CR >= 1.0" : `${run.daysBelowCr1}d Breach`}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 font-mono">
        <div className="rounded-lg border border-slate-800 bg-slate-900 p-2 min-w-0">
          <span className="block text-[11px] text-slate-400 uppercase truncate">
            End Pi / mBZR
          </span>
          <span className="mt-0.5 block text-xs font-semibold text-slate-100 tabular-nums truncate">
            {format7Decimals(run.endPiStroopsPerMbzr)}
          </span>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-900 p-2 min-w-0">
          <span className="block text-[11px] text-slate-400 uppercase truncate">
            Min / End CR
          </span>
          <span
            className={`mt-0.5 block text-xs font-semibold tabular-nums truncate ${
              isHealthy ? "text-emerald-300" : "text-rose-300"
            }`}
          >
            {formatRatioBps(run.minTrueCrBps)} / {formatRatioBps(run.endTrueCrBps)}
          </span>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-900 p-2 min-w-0">
          <span className="block text-[11px] text-slate-400 uppercase truncate">
            Peak Deficit (Pi)
          </span>
          <span
            className={`mt-0.5 block text-xs font-semibold tabular-nums truncate ${
              run.peakCollateralDeficitPiStroops > 0n
                ? "text-rose-300"
                : "text-slate-200"
            }`}
          >
            {formatScaled7(run.peakCollateralDeficitPiStroops, 2)}
          </span>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-900 p-2 min-w-0">
          <span className="block text-[11px] text-slate-400 uppercase truncate">
            Peak 1B Cap (Pi)
          </span>
          <span className="mt-0.5 block text-xs font-semibold text-cyan-200 tabular-nums truncate">
            {formatScaled7(run.peakImplied1BCapPiStroops, 0)}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80 text-xs font-mono text-slate-400 tabular-nums">
        <span className="truncate">
          Arb Drain:{" "}
          <strong className="text-slate-200">
            {formatScaled7(run.cumulativeToxicArbDrainPiStroops, 2)} Pi
          </strong>
        </span>
        <span className="shrink-0 whitespace-nowrap">
          POL Fees:{" "}
          <strong className="text-emerald-300">
            +{formatScaled7(run.cumulativePolFeesAddedPiStroops, 2)} Pi
          </strong>
        </span>
      </div>
    </article>
  );
}

function AcademySimulatorsLabContent() {
  const searchParams = useSearchParams();

  // Extract optional query params for Proposal Impact Dry-Run
  const initialProposalId = searchParams.get("proposalId") ?? "";
  const initialTargetParameter = searchParams.get("targetParameter") ?? "";
  const initialProposedValue = searchParams.get("proposedValue") ?? "";
  const initialTitle = searchParams.get("title") ?? "";
  const initialChamber = searchParams.get("chamber") ?? "";
  const presetParam = searchParams.get("preset") as LabPresetId | null;

  const validInitialPreset: LabPresetId = LAB_PRESETS.some(
    (p) => p.id === presetParam
  )
    ? (presetParam as LabPresetId)
    : "baseline-1000";

  const [presetId, setPresetId] = useState<LabPresetId>(validInitialPreset);
  const [windowDays, setWindowDays] = useState<SimulationWindowDays>(30);
  const [initialCrBps, setInitialCrBps] = useState<bigint>(11_000n);
  const [circuitBreaker24h, setCircuitBreaker24h] = useState<boolean>(false);

  // Proposal dry-run state (pre-filled from query params when linked from Governance)
  const [proposalId, setProposalId] = useState<string>(initialProposalId);
  const [proposalTitle, setProposalTitle] = useState<string>(initialTitle);
  const [proposalChamber, setProposalChamber] = useState<string>(initialChamber);
  const [targetParameter, setTargetParameter] = useState<string>(
    initialTargetParameter
  );
  const [proposedValueRaw, setProposedValueRaw] = useState<string>(
    initialProposedValue
  );

  // Archived 1mg Au gold-peg lens: strictly collapsed & opt-in by default
  const [goldLensOpen, setGoldLensOpen] = useState<boolean>(false);
  const [xauUsdStr, setXauUsdStr] = useState<string>("2650.00");
  const [piUsdStr, setPiUsdStr] = useState<string>("0.50");

  // Receipt copy feedback
  const [copiedState, setCopiedState] = useState<"idle" | "copied" | "error">(
    "idle"
  );

  // Sync if navigation updates query parameters
  useEffect(() => {
    const qId = searchParams.get("proposalId");
    const qParam = searchParams.get("targetParameter");
    const qVal = searchParams.get("proposedValue");
    const qTitle = searchParams.get("title");
    const qChamber = searchParams.get("chamber");
    if (qId !== null || qParam !== null || qVal !== null) {
      setProposalId(qId ?? "");
      setTargetParameter(qParam ?? "");
      setProposedValueRaw(qVal ?? "");
      setProposalTitle(qTitle ?? "");
      setProposalChamber(qChamber ?? "");
    }
  }, [searchParams]);

  const proposalInput = useMemo(
    () => ({
      proposalId,
      proposalTitle,
      chamber: proposalChamber,
      targetParameter,
      proposedValueRaw,
    }),
    [proposalChamber, proposalId, proposalTitle, proposedValueRaw, targetParameter]
  );

  const bundle = useMemo(
    () =>
      runCommunityLabSimulation({
        presetId,
        windowDays,
        initialCrBps,
        circuitBreaker24h,
        xauUsdStr,
        piUsdStr,
        proposal: proposalInput,
      }),
    [
      circuitBreaker24h,
      initialCrBps,
      piUsdStr,
      presetId,
      proposalInput,
      windowDays,
      xauUsdStr,
    ]
  );

  const { receiptText, receiptId } = useMemo(
    () => buildDaoDiscussionReceipt(bundle, proposalInput, goldLensOpen),
    [bundle, goldLensOpen, proposalInput]
  );

  const handleCopyReceipt = async () => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(receiptText);
      } else {
        const area = document.createElement("textarea");
        area.value = receiptText;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        document.body.removeChild(area);
      }
      setCopiedState("copied");
      window.setTimeout(() => setCopiedState("idle"), 2500);
    } catch {
      setCopiedState("error");
      window.setTimeout(() => setCopiedState("idle"), 2500);
    }
  };

  const handleResetProposal = () => {
    setProposalId("");
    setProposalTitle("");
    setProposalChamber("");
    setTargetParameter("");
    setProposedValueRaw("");
  };

  const outcome = bundle.proposalOutcome;
  const outcomeToneClass =
    outcome.status === "VALID"
      ? "border-emerald-800/70 bg-emerald-950/35 text-emerald-200"
      : outcome.status === "CONSTITUTIONALLY_LOCKED" ||
        outcome.status === "OUT_OF_BOUNDS"
      ? "border-rose-800/70 bg-rose-950/35 text-rose-200"
      : "border-cyan-800/70 bg-cyan-950/30 text-cyan-200";

  return (
    <div className="w-full min-w-0 text-slate-100 flex flex-col gap-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
      {/* Page Title Bar */}
      <header className="border-b border-slate-800 pb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/academy"
            aria-label="Back to Pioneer Academy"
            title="Back to Pioneer Academy"
            className="shrink-0 min-h-11 min-w-11 inline-flex items-center justify-center bg-slate-900 hover:border-slate-700 border border-slate-800 text-slate-300 hover:text-cyan-300 rounded-xl transition-colors duration-150"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-semibold text-slate-50 flex items-center gap-1.5 truncate">
              <FlaskConical className="w-4 h-4 text-cyan-400 shrink-0" />
              <span className="truncate">Community Simulators Lab</span>
            </h1>
            <p className="text-xs text-slate-400 truncate mt-0.5">
              Read-only tokenomics stress &amp; DAO proposal sandbox
            </p>
          </div>
        </div>
        <span className="shrink-0 whitespace-nowrap rounded-md border border-emerald-800/70 bg-emerald-950/60 px-2 py-1 text-xs font-mono font-semibold text-emerald-300">
          Read-Only
        </span>
      </header>

      {/* Mainnet Safety & Optionality Notice */}
      <section
        aria-label="Read-Only Sandbox Guardrail Notice"
        className="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 space-y-1.5"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold uppercase tracking-wider text-emerald-300 min-w-0 truncate">
            <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-400" />
            <span className="truncate">100% Client-Side Dry-Run</span>
          </span>
          <span className="shrink-0 whitespace-nowrap text-xs font-mono text-slate-400">
            Optional Tool
          </span>
        </div>
        <p className="text-xs text-slate-300 leading-relaxed">
          All calculations run locally in exact 7-decimal <code className="font-mono text-cyan-300">BigInt</code> math. Live Mainnet invariants (<strong className="text-slate-100">1 Pi = 1,000 mBZR</strong>, <strong className="text-slate-100">1B cap</strong>, <strong className="text-slate-100">CR &gt;= 1.0</strong>) are never mutated, and this lab is never required to finish Academy steps.
        </p>
      </section>

      {/* 1. Named Stress Presets & Controls */}
      <section
        aria-label="Named Stress Presets"
        className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-slate-300 truncate">
            1. Named Stress Presets
          </h2>
          <span className="shrink-0 whitespace-nowrap rounded-md border border-cyan-800/70 bg-cyan-950/50 px-2 py-0.5 text-xs font-mono font-semibold text-cyan-300">
            {bundle.preset.badge}
          </span>
        </div>

        <div
          className="grid grid-cols-2 gap-2"
          role="radiogroup"
          aria-label="Simulation Stress Presets"
        >
          {LAB_PRESETS.map((preset) => {
            const active = preset.id === presetId;
            return (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setPresetId(preset.id)}
                className={`min-h-11 min-w-0 rounded-xl border px-2.5 py-2 text-left flex flex-col justify-center gap-0.5 transition-colors duration-150 cursor-pointer ${
                  active
                    ? "border-cyan-500 bg-cyan-950/60 text-cyan-100 font-semibold"
                    : "border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700"
                }`}
              >
                <span className="text-xs leading-snug truncate">{preset.label}</span>
                <span className="text-[11px] font-mono text-slate-400 truncate">
                  {preset.badge}
                </span>
              </button>
            );
          })}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1">
          <p className="text-xs text-slate-200 leading-relaxed">
            {bundle.preset.summary}
          </p>
          <p className="text-[11px] font-mono text-slate-400 break-words">
            {bundle.preset.stressDetail}
          </p>
        </div>

        {/* Window, Initial CR, and Circuit Breaker Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div className="space-y-1.5 min-w-0">
            <span className="block text-xs font-mono uppercase tracking-wider text-slate-400">
              Horizon Window
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {WINDOW_OPTIONS.map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setWindowDays(days)}
                  aria-pressed={windowDays === days}
                  className={`min-h-11 rounded-xl border font-mono text-xs font-semibold tabular-nums transition-colors duration-150 cursor-pointer ${
                    windowDays === days
                      ? "border-emerald-500 bg-emerald-950/60 text-emerald-200"
                      : "border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  {days}d
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5 min-w-0">
            <span className="block text-xs font-mono uppercase tracking-wider text-slate-400">
              Starting Vault CR
            </span>
            <div className="grid grid-cols-4 gap-1.5">
              {CR_OPTIONS.map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => setInitialCrBps(opt.bps)}
                  aria-pressed={initialCrBps === opt.bps}
                  className={`min-h-11 rounded-xl border font-mono text-xs font-semibold tabular-nums transition-colors duration-150 cursor-pointer ${
                    initialCrBps === opt.bps
                      ? "border-cyan-500 bg-cyan-950/60 text-cyan-200"
                      : "border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setCircuitBreaker24h((prev) => !prev)}
          aria-pressed={circuitBreaker24h}
          className={`w-full min-h-11 px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-xs font-mono transition-colors duration-150 cursor-pointer ${
            circuitBreaker24h
              ? "border-emerald-700/80 bg-emerald-950/40 text-emerald-200"
              : "border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700"
          }`}
        >
          <span className="truncate">
            24h Staleness Circuit Breaker (Halt on Feed Freeze)
          </span>
          <span className="shrink-0 whitespace-nowrap font-semibold">
            {circuitBreaker24h ? "ON" : "OFF"}
          </span>
        </button>
      </section>

      {/* 2. Proposal Impact Dry-Run (Supports Query Params) */}
      <section
        aria-label="Proposal Impact Dry-Run"
        className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5 min-w-0 truncate">
            <Gavel className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
            <span className="truncate">2. Proposal Impact Dry-Run</span>
          </h2>
          {outcome.isActive && (
            <button
              type="button"
              onClick={handleResetProposal}
              className="shrink-0 whitespace-nowrap min-h-11 px-2.5 rounded-xl border border-slate-800 bg-slate-950 hover:border-slate-700 text-xs font-mono text-slate-300 inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3 shrink-0" />
              <span>Clear</span>
            </button>
          )}
        </div>

        {proposalId && (
          <div className="rounded-xl border border-cyan-800/70 bg-cyan-950/30 px-3 py-2 text-xs font-mono text-cyan-200 flex flex-wrap items-center justify-between gap-1.5">
            <span className="min-w-0 break-all">
              Linked Proposal:{" "}
              <strong className="text-cyan-100">#{proposalId}</strong>
              {proposalTitle ? ` · ${proposalTitle}` : ""}
            </span>
            {proposalChamber && (
              <span className="shrink-0 whitespace-nowrap rounded border border-cyan-800/70 bg-slate-950 px-1.5 py-0.5 text-[11px] text-cyan-300">
                {proposalChamber}
              </span>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="space-y-1 min-w-0">
            <label
              htmlFor="sim-target-param"
              className="block text-xs font-mono text-slate-400"
            >
              Target Parameter
            </label>
            <select
              id="sim-target-param"
              value={
                GOVERNANCE_PARAM_CATALOG.some((c) => c.key === targetParameter)
                  ? targetParameter
                  : targetParameter
                  ? "__CUSTOM__"
                  : ""
              }
              onChange={(e) => {
                const v = e.target.value;
                if (v === "__CUSTOM__") return;
                setTargetParameter(v);
                const hit = GOVERNANCE_PARAM_CATALOG.find((c) => c.key === v);
                if (hit) setProposedValueRaw(String(hit.defaultValue));
              }}
              className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-2.5 py-2 text-xs font-mono text-slate-100 focus:border-cyan-500 focus:outline-none"
            >
              <option value="">None (Standard Stress Only)</option>
              {GOVERNANCE_PARAM_CATALOG.map((param) => (
                <option key={param.key} value={param.key}>
                  {param.key} ({param.min}–{param.max} {param.unit})
                </option>
              ))}
              {targetParameter &&
                !GOVERNANCE_PARAM_CATALOG.some(
                  (c) => c.key === targetParameter
                ) && (
                  <option value="__CUSTOM__">
                    Custom: {targetParameter}
                  </option>
                )}
            </select>
          </div>

          <div className="space-y-1 min-w-0">
            <label
              htmlFor="sim-proposed-value"
              className="block text-xs font-mono text-slate-400"
            >
              Proposed Numeric Value
            </label>
            <input
              id="sim-proposed-value"
              type="text"
              inputMode="decimal"
              value={proposedValueRaw}
              onChange={(e) => setProposedValueRaw(e.target.value)}
              placeholder="e.g. 65 or 45"
              className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-mono tabular-nums text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Dry-Run Evaluation Outcome */}
        <div
          className={`rounded-xl border p-3 space-y-1.5 text-xs ${outcomeToneClass}`}
        >
          <div className="flex items-start justify-between gap-2">
            <span className="font-mono font-semibold flex items-center gap-1.5 min-w-0">
              {outcome.status === "CONSTITUTIONALLY_LOCKED" ? (
                <Lock className="w-3.5 h-3.5 shrink-0 text-rose-400" />
              ) : outcome.status === "OUT_OF_BOUNDS" ? (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-400" />
              ) : outcome.status === "VALID" ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
              ) : (
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
              )}
              <span className="break-words">{outcome.headline}</span>
            </span>
            {outcome.boundsLabel && (
              <span className="shrink-0 whitespace-nowrap rounded border border-current/30 bg-slate-950/70 px-1.5 py-0.5 text-[11px] font-mono">
                {outcome.boundsLabel}
              </span>
            )}
          </div>
          <p className="text-xs leading-relaxed opacity-90 break-words">
            {outcome.detail}
          </p>
          {outcome.isActive && (outcome.autoFormatted || outcome.effectiveFormatted) && (
            <div className="grid grid-cols-3 gap-1.5 pt-1.5 border-t border-current/20 font-mono text-[11px] tabular-nums">
              <div className="min-w-0">
                <span className="block opacity-75">AUTO</span>
                <span className="font-semibold truncate block">
                  {outcome.autoFormatted ?? "—"}
                </span>
              </div>
              <div className="min-w-0">
                <span className="block opacity-75">PROPOSED</span>
                <span className="font-semibold truncate block">
                  {outcome.proposedFormatted ?? "—"}
                </span>
              </div>
              <div className="min-w-0">
                <span className="block opacity-75">EFFECTIVE</span>
                <span className="font-semibold truncate block">
                  {outcome.effectiveFormatted ?? "—"}
                </span>
              </div>
            </div>
          )}
          {outcome.clampedNotice && (
            <p className="text-[11px] font-mono opacity-90 break-words pt-1">
              Note: {outcome.clampedNotice}
            </p>
          )}
        </div>
      </section>

      {/* 3. Core Simulation Readout: Baseline 1:1,000 vs Pi-Compute Basket */}
      <section
        aria-label="Simulation Comparison Results"
        className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-slate-300 truncate">
            3. {windowDays}-Day Stress Outcomes
          </h2>
          <span className="shrink-0 whitespace-nowrap font-mono text-xs text-slate-400 tabular-nums">
            100M mBZR · {formatRatioBps(initialCrBps)} CR
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <ModelComparisonCard
            title="Baseline (1 Pi = 1,000 mBZR)"
            subtitle="Canonical Mainnet Article III anchor"
            tone="emerald"
            run={bundle.baselineRun}
          />
          <ModelComparisonCard
            title="Pi-Compute Basket"
            subtitle="Endogenous E-Network telemetry [0.85x..1.15x]"
            tone="cyan"
            run={bundle.computeBasketRun}
          />
        </div>

        <p className="text-xs text-slate-400 leading-relaxed">
          Active fee parameters in this run: Swap Fee{" "}
          <strong className="font-mono text-slate-200">
            {bundle.config.swapFeeBps.toString()} bps
          </strong>
          , Melt Tariff{" "}
          <strong className="font-mono text-slate-200">
            {bundle.config.meltTariffBps.toString()} bps
          </strong>
          , POL Treasury Share{" "}
          <strong className="font-mono text-slate-200">
            {formatBpsPct(bundle.config.polFeeShareBps)}
          </strong>
          .
        </p>
      </section>

      {/* 4. Archived 1mg Au Gold-Peg Lens (Collapsed / Opt-In Behind NON-MAINNET R&D Banner) */}
      <section
        aria-label="Archived 1mg Au Gold-Peg Research Lens"
        className="rounded-2xl border border-amber-800/70 bg-slate-900 overflow-hidden"
      >
        {/* Explicit NON-MAINNET R&D Banner */}
        <div className="bg-amber-950/50 border-b border-amber-800/60 px-3.5 py-2.5 flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="min-w-0 space-y-0.5">
            <div className="text-xs font-mono font-semibold uppercase tracking-wider text-amber-300">
              NON-MAINNET R&amp;D ARCHIVE · OPT-IN ONLY
            </div>
            <p className="text-xs text-amber-100/90 leading-snug">
              Archived Testnet research lens (<code className="font-mono">1 mBZR = 1 mg Au</code>). Never wired to Mainnet and <strong>never required</strong> for Pioneer Academy phase completion.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setGoldLensOpen((prev) => !prev)}
          aria-expanded={goldLensOpen}
          className="w-full min-h-12 px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-slate-800/40 transition-colors duration-150 cursor-pointer"
        >
          <div className="min-w-0">
            <div className="text-xs font-semibold text-amber-200 truncate">
              {goldLensOpen
                ? "Hide Archived 1mg Au Gold-Peg Lens"
                : "Open Archived 1mg Au Gold-Peg Lens (Opt-In)"}
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              Inspect exogenous XAU/USD + Pi/USD solvency break conditions
            </div>
          </div>
          <span className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 rounded-md border border-amber-800/70 bg-slate-950 px-2 py-1 text-xs font-mono text-amber-300">
            <span>{goldLensOpen ? "Hide" : "Opt-In"}</span>
            {goldLensOpen ? (
              <ChevronUp className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 shrink-0" />
            )}
          </span>
        </button>

        {goldLensOpen && (
          <div className="border-t border-slate-800 p-4 space-y-3.5 bg-slate-950/60">
            {/* Configurable XAU/USD and Pi/USD Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5 min-w-0">
                <label
                  htmlFor="sim-xau-usd"
                  className="block text-xs font-mono text-slate-300"
                >
                  XAU/USD Spot ($/troy oz)
                </label>
                <input
                  id="sim-xau-usd"
                  type="text"
                  inputMode="decimal"
                  value={xauUsdStr}
                  onChange={(e) => setXauUsdStr(e.target.value)}
                  className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-mono tabular-nums text-amber-200 focus:border-amber-500 focus:outline-none"
                />
                <div className="grid grid-cols-4 gap-1">
                  {XAU_QUICK_PRICES.map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setXauUsdStr(val)}
                      className={`min-h-11 rounded-lg border font-mono text-[11px] tabular-nums cursor-pointer ${
                        xauUsdStr === val
                          ? "border-amber-500 bg-amber-950/60 text-amber-200 font-semibold"
                          : "border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700"
                      }`}
                    >
                      ${val.slice(0, 4)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5 min-w-0">
                <label
                  htmlFor="sim-pi-usd"
                  className="block text-xs font-mono text-slate-300"
                >
                  Pi/USD Reference ($/Pi)
                </label>
                <input
                  id="sim-pi-usd"
                  type="text"
                  inputMode="decimal"
                  value={piUsdStr}
                  onChange={(e) => setPiUsdStr(e.target.value)}
                  className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-mono tabular-nums text-amber-200 focus:border-amber-500 focus:outline-none"
                />
                <div className="grid grid-cols-4 gap-1">
                  {PI_QUICK_PRICES.map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setPiUsdStr(val)}
                      className={`min-h-11 rounded-lg border font-mono text-[11px] tabular-nums cursor-pointer ${
                        piUsdStr === val
                          ? "border-amber-500 bg-amber-950/60 text-amber-200 font-semibold"
                          : "border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700"
                      }`}
                    >
                      ${val}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Spot Parity & Exact Break Conditions */}
            <div className="grid grid-cols-2 gap-2 font-mono">
              <div className="rounded-xl border border-slate-800 bg-slate-900 p-2.5 min-w-0">
                <span className="block text-[11px] text-slate-400 truncate">
                  1 mg Au USD / Parity Pi
                </span>
                <span className="mt-0.5 block text-xs font-semibold text-amber-200 tabular-nums truncate">
                  {formatUsdE7(bundle.goldUsdPerMgE7, 5)} ·{" "}
                  {formatUsdE7(bundle.goldParityPiUsdE7, 2)}
                </span>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900 p-2.5 min-w-0">
                <span className="block text-[11px] text-slate-400 truncate">
                  110k Pi Vault Migration CR
                </span>
                <span className="mt-0.5 block text-xs font-semibold text-rose-300 tabular-nums truncate">
                  {formatRatioBps(bundle.brownfield110kCrBps)}
                </span>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900 p-2.5 min-w-0">
                <span className="block text-[11px] text-slate-400 truncate">
                  CR &lt; 1.0 Pi Break ({formatRatioBps(initialCrBps)})
                </span>
                <span className="mt-0.5 block text-xs font-semibold text-rose-300 tabular-nums truncate">
                  -{formatBpsPct(bundle.goldBreakPiDropBps)} (
                  {formatUsdE7(bundle.goldBreakPiUsdE7, 4)})
                </span>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900 p-2.5 min-w-0">
                <span className="block text-[11px] text-slate-400 truncate">
                  CR &lt; 1.0 XAU Break ({formatRatioBps(initialCrBps)})
                </span>
                <span className="mt-0.5 block text-xs font-semibold text-rose-300 tabular-nums truncate">
                  +{formatBpsPct(bundle.goldBreakXauRiseBps)} (
                  {formatUsdE7(bundle.goldBreakXauUsdE7, 2)})
                </span>
              </div>
            </div>

            <ModelComparisonCard
              title="Archived 1mg Au Gold Peg (NO-GO Mainnet)"
              subtitle={`Start ${format7Decimals(bundle.goldImpliedPiPerMbzr)} Pi/mBZR (${formatScaled7(bundle.goldImpliedMbzrPerPi, 2)} mBZR/Pi)`}
              tone="amber"
              run={bundle.archivedGoldRun}
            />
          </div>
        )}
      </section>

      {/* 5. Copyable Scenario Summary / Receipt for DAO Discussions */}
      <section
        aria-label="DAO Discussion Scenario Receipt"
        className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-slate-300 truncate">
            4. DAO Discussion Receipt
          </h2>
          <span className="shrink-0 whitespace-nowrap rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 text-xs font-mono text-cyan-300 tabular-nums">
            {receiptId}
          </span>
        </div>

        <pre className="w-full overflow-x-auto rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-200 whitespace-pre-wrap break-words">
          {receiptText}
        </pre>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopyReceipt()}
            className="flex-1 min-h-11 px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
          >
            {copiedState === "copied" ? (
              <>
                <Check className="w-4 h-4 shrink-0" />
                <span>Copied DAO Receipt</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 shrink-0" />
                <span>Copy Scenario Receipt for DAO</span>
              </>
            )}
          </button>

          <Link
            href="/governance"
            className="min-h-11 px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-950 hover:border-slate-600 text-slate-200 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors duration-150 shrink-0 whitespace-nowrap"
          >
            <Gavel className="w-4 h-4 shrink-0 text-cyan-400" />
            <span>Back to Governance</span>
          </Link>
        </div>

        <div role="status" aria-live="polite" className="sr-only">
          {copiedState === "copied"
            ? "Scenario receipt copied to clipboard."
            : copiedState === "error"
            ? "Could not copy automatically. Select the receipt text to copy manually."
            : ""}
        </div>
        {copiedState === "error" && (
          <p className="text-xs text-amber-300 font-mono">
            Clipboard access blocked — select the receipt box above to copy manually.
          </p>
        )}
      </section>
    </div>
  );
}

export default function AcademySimulatorsLabPage() {
  return (
    <Suspense
      fallback={
        <div className="w-full min-w-0 rounded-2xl border border-slate-800 bg-slate-900 p-4 text-xs font-mono text-slate-300 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
          Initializing read-only Academy Simulators Lab…
        </div>
      }
    >
      <AcademySimulatorsLabContent />
    </Suspense>
  );
}
