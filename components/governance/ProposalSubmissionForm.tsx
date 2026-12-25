"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Clock, FilePlus2, Lock, Send } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import {
  canPerformGovernanceAction,
  GOVERNANCE_TIER_META,
  GovernanceAction,
  GovernanceTierLevel,
  normalizeTierLevel,
} from "@/app/lib/governance/tierRbac";

export type ProposalDomainScope =
  | "CITIZEN_MUTUAL_AID"
  | "MERCHANT_COMMERCE"
  | "LIQUIDITY_VAULT"
  | "INFRA_DEPIN"
  | "CORE_PROTOCOL"
  | "FOUNDER_OVERSIGHT";

interface DomainOption {
  value: ProposalDomainScope;
  label: string;
  chamber:
    | "CITIZEN"
    | "MERCHANT"
    | "SERVICE_PROVIDER"
    | "GENESIS_100"
    | "FOUNDER";
  requiredTier: GovernanceTierLevel;
  action: GovernanceAction;
  defaultParameter: string;
  valuePlaceholder: string;
  requiresFounder?: boolean;
}

const DOMAIN_OPTIONS: DomainOption[] = [
  {
    value: "CITIZEN_MUTUAL_AID",
    label: "Citizen & Mutual Aid",
    chamber: "CITIZEN",
    requiredTier: 1,
    action: "CREATE_CITIZEN_PROPOSAL",
    defaultParameter: "MUTUAL_AID_ALLOCATION",
    valuePlaceholder: "50–50000 (e.g., 5000)",
  },
  {
    value: "MERCHANT_COMMERCE",
    label: "Merchant & Commerce",
    chamber: "MERCHANT",
    requiredTier: 2,
    action: "CREATE_MERCHANT_PROPOSAL",
    defaultParameter: "MERCHANT_TRADE_LEVY_BPS",
    valuePlaceholder: "50–500 bps (e.g., 200)",
  },
  {
    value: "LIQUIDITY_VAULT",
    label: "Escrow & Dispute Bond",
    chamber: "MERCHANT",
    requiredTier: 3,
    action: "CREATE_LIQUIDITY_PROPOSAL",
    defaultParameter: "ESCROW_TIMELOCK_HOURS",
    valuePlaceholder: "24–168 hrs (e.g., 48)",
  },
  {
    value: "INFRA_DEPIN",
    label: "DePIN Node & Uptime Shield",
    chamber: "SERVICE_PROVIDER",
    requiredTier: 4,
    action: "CREATE_INFRA_PROPOSAL",
    defaultParameter: "UPTIME_SHIELD_TARGET_PCT",
    valuePlaceholder: "85–99% (e.g., 95)",
  },
  {
    value: "CORE_PROTOCOL",
    label: "Academy Core & Genesis 100",
    chamber: "GENESIS_100",
    requiredTier: 5,
    action: "CREATE_CORE_PROPOSAL",
    defaultParameter: "ACADEMY_CURRICULUM_POLICY",
    valuePlaceholder: "Optional (qualitative policy)",
  },
  {
    value: "FOUNDER_OVERSIGHT",
    label: "Founder Protocol & Beacon Upgrade",
    chamber: "FOUNDER",
    requiredTier: 5,
    action: "EMERGENCY_VETO_FREEZE",
    defaultParameter: "WASM_BEACON_UPGRADE",
    valuePlaceholder: "Optional (upgrade proposal)",
    requiresFounder: true,
  },
];

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (days > 0) {
    return `${days}d ${String(hours).padStart(2, "0")}h ${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`;
  }
  if (hours > 0) {
    return `${hours}h ${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export interface ProposalSubmissionFormProps {
  governanceTier?: GovernanceTierLevel | number | string;
  proposerUid?: string;
  isFounder?: boolean;
  hasPassport?: boolean;
  isFrozen?: boolean;
  hasRole?: boolean;
  onSubmitted?: (created: unknown) => void;
}

export default function ProposalSubmissionForm({
  governanceTier = 1,
  proposerUid = "",
  isFounder = false,
  hasPassport = true,
  isFrozen = false,
  hasRole = true,
  onSubmitted,
}: ProposalSubmissionFormProps) {
  const { t } = useLanguage();
  const tier = normalizeTierLevel(governanceTier);
  const tierMeta = GOVERNANCE_TIER_META[tier];

  const [domain, setDomain] = useState<ProposalDomainScope>("CITIZEN_MUTUAL_AID");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [targetParameter, setTargetParameter] = useState("MUTUAL_AID_ALLOCATION");
  const [proposedValue, setProposedValue] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [cooldownEndsAtMs, setCooldownEndsAtMs] = useState<number | null>(null);
  const [cooldownRemainingSec, setCooldownRemainingSec] = useState<number>(0);
  const [cooldownCode, setCooldownCode] = useState<string | null>(null);

  useEffect(() => {
    if (!cooldownEndsAtMs) {
      setCooldownRemainingSec(0);
      return;
    }

    const updateRemaining = () => {
      const rem = Math.max(0, Math.ceil((cooldownEndsAtMs - Date.now()) / 1000));
      setCooldownRemainingSec(rem);
      if (rem <= 0) {
        setCooldownEndsAtMs(null);
        setCooldownCode(null);
      }
    };

    updateRemaining();
    const timer = setInterval(updateRemaining, 1000);
    return () => clearInterval(timer);
  }, [cooldownEndsAtMs]);

  const selectedDomain = useMemo(
    () => DOMAIN_OPTIONS.find((d) => d.value === domain) ?? DOMAIN_OPTIONS[0],
    [domain]
  );

  const permission = useMemo(() => {
    const base = canPerformGovernanceAction(tier, selectedDomain.action, {
      hasPassport,
      isFrozen,
      hasRole,
    });
    if (!base.allowed) return base;
    if (selectedDomain.requiresFounder && !isFounder) {
      return {
        allowed: false,
        reason:
          "Restricted to active BAZAAR_FOUNDER or verified post-succession FOUNDER_DESCENDANT.",
      };
    }
    return base;
  }, [tier, selectedDomain, hasPassport, isFrozen, hasRole, isFounder]);

  const handleDomainChange = (nextDomain: ProposalDomainScope) => {
    setDomain(nextDomain);
    const meta = DOMAIN_OPTIONS.find((d) => d.value === nextDomain);
    if (meta) {
      setTargetParameter(meta.defaultParameter);
    }
    setErrorMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!permission.allowed) {
      setErrorMsg(permission.reason || "Submission blocked by governance RBAC.");
      return;
    }

    if (title.trim().length < 4 || description.trim().length < 10) {
      setErrorMsg("Provide a clear title (4+ chars) and rationale (10+ chars).");
      return;
    }

    const trimmedValue = proposedValue.trim();
    let numericProposedValue: number | null = null;
    if (trimmedValue.length > 0) {
      const parsed = Number(trimmedValue);
      if (!Number.isFinite(parsed)) {
        setErrorMsg("Proposed Value must be a valid finite number (e.g., 5000).");
        return;
      }
      numericProposedValue = parsed;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/governance/proposals", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          domain: selectedDomain.value,
          assignedChamber: selectedDomain.chamber,
          originTierLevel: tier,
          proposerUid: proposerUid || undefined,
          targetParameter: targetParameter.trim() || null,
          proposedValue: numericProposedValue,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (res.status === 429) {
        const headerRetry = Number(res.headers.get("Retry-After") || 0);
        const bodyRetry = Number(data?.retryAfterSeconds || 0);
        const retrySec =
          Number.isFinite(bodyRetry) && bodyRetry > 0
            ? Math.ceil(bodyRetry)
            : Number.isFinite(headerRetry) && headerRetry > 0
            ? Math.ceil(headerRetry)
            : 0;
        const parsedNextEligible =
          typeof data?.nextEligibleAt === "string"
            ? Date.parse(data.nextEligibleAt)
            : NaN;
        const targetEndMs =
          Number.isFinite(parsedNextEligible) && parsedNextEligible > Date.now()
            ? parsedNextEligible
            : retrySec > 0
            ? Date.now() + retrySec * 1000
            : null;
        if (targetEndMs) {
          setCooldownEndsAtMs(targetEndMs);
          setCooldownCode(
            typeof data?.code === "string" ? data.code : "COOLDOWN_ACTIVE"
          );
        }
        throw new Error(
          data?.message ||
            data?.error ||
            `Proposal cooldown active (${formatCountdown(retrySec)} remaining).`
        );
      }

      if (!res.ok || data?.success === false) {
        throw new Error(
          data?.message || data?.error || `Proposal rejected (${res.status})`
        );
      }

      setCooldownEndsAtMs(null);
      setCooldownCode(null);

      const resolvedStatus =
        data?.proposal?.status ||
        data?.adjudication?.nextStatus ||
        "SUBMITTED";
      const resolvedChamber =
        data?.proposal?.assignedChamber ||
        data?.adjudication?.resolvedChamber ||
        selectedDomain.chamber;

      setSuccessMsg(
        `Proposal queued (${resolvedStatus}) in ${resolvedChamber} chamber.`
      );
      setTitle("");
      setDescription("");
      setProposedValue("");
      onSubmitted?.(data);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to submit governance proposal."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="w-full min-w-0 rounded-2xl border border-slate-800 bg-slate-900 p-3.5 sm:p-4 text-slate-100 space-y-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <FilePlus2 size={14} className="shrink-0 text-cyan-400" />
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider truncate">
            {t("gov.submitHeading")}
          </h2>
        </div>
        <span
          className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${tierMeta.badgeClass}`}
        >
          {isFounder ? t("menu.founder").toUpperCase() : tierMeta.shortLabel}
        </span>
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="proposal-domain-scope"
          className="block font-mono text-[10px] uppercase tracking-wider text-slate-400"
        >
          {t("gov.domainScopeLabel")}
        </label>
        <select
          id="proposal-domain-scope"
          value={domain}
          onChange={(e) => handleDomainChange(e.target.value as ProposalDomainScope)}
          className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none transition-colors duration-150"
        >
          {DOMAIN_OPTIONS.map((opt) => {
            const unlocked =
              tier >= opt.requiredTier && (!opt.requiresFounder || isFounder);
            return (
              <option key={opt.value} value={opt.value}>
                {opt.label} [{opt.chamber}] (Req: T{opt.requiredTier}
                {opt.requiresFounder ? " + Founder" : ""}
                {unlocked ? "" : " · LOCKED"})
              </option>
            );
          })}
        </select>
      </div>

      {!permission.allowed && (
        <div className="rounded-xl border border-amber-800/70 bg-amber-950/35 p-2.5 text-xs text-amber-200 flex items-start gap-2">
          <Lock size={13} className="shrink-0 mt-0.5 text-amber-400" />
          <span className="min-w-0 leading-snug">{permission.reason}</span>
        </div>
      )}

      <div className="space-y-1.5">
        <label
          htmlFor="proposal-title"
          className="block font-mono text-[10px] uppercase tracking-wider text-slate-400"
        >
          {t("gov.titleLabel")}
        </label>
        <input
          id="proposal-title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t("gov.titlePlaceholder")}
          disabled={!permission.allowed || submitting}
          className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none disabled:opacity-50 transition-colors duration-150"
        />
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="proposal-description"
          className="block font-mono text-[10px] uppercase tracking-wider text-slate-400"
        >
          {t("gov.rationaleLabel")}
        </label>
        <textarea
          id="proposal-description"
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={t("gov.rationalePlaceholder")}
          disabled={!permission.allowed || submitting}
          className="w-full min-w-0 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none disabled:opacity-50 transition-colors duration-150"
        />
      </div>

      <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2.5">
        <div className="min-w-0 space-y-1.5">
          <label
            htmlFor="proposal-target-param"
            className="block font-mono text-[10px] uppercase tracking-wider text-slate-400 truncate"
          >
            {t("gov.targetParamLabel")}
          </label>
          <input
            id="proposal-target-param"
            type="text"
            value={targetParameter}
            onChange={(e) => setTargetParameter(e.target.value)}
            disabled={!permission.allowed || submitting}
            className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-2.5 py-2 font-mono text-[11px] text-slate-200 focus:border-cyan-500 focus:outline-none disabled:opacity-50 transition-colors duration-150"
          />
        </div>
        <div className="min-w-0 space-y-1.5">
          <label
            htmlFor="proposal-proposed-val"
            className="block font-mono text-[10px] uppercase tracking-wider text-slate-400 truncate"
          >
            {t("gov.proposedValLabel")}
          </label>
          <input
            id="proposal-proposed-val"
            type="text"
            value={proposedValue}
            onChange={(e) => setProposedValue(e.target.value)}
            placeholder={selectedDomain.valuePlaceholder}
            disabled={!permission.allowed || submitting}
            className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-2.5 py-2 font-mono text-[11px] tabular-nums text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none disabled:opacity-50 transition-colors duration-150"
          />
        </div>
      </div>

      {cooldownRemainingSec > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-amber-700/70 bg-amber-950/40 px-3 py-2.5 text-xs text-amber-200 flex items-start justify-between gap-2 font-mono"
        >
          <div className="flex items-start gap-2 min-w-0">
            <Clock size={14} className="shrink-0 mt-0.5 text-amber-400" />
            <div className="min-w-0 space-y-0.5">
              <div className="font-semibold uppercase text-[11px] text-amber-300">
                {cooldownCode === "PARAMETER_COOLDOWN_ACTIVE"
                  ? t("gov.paramCooldownActive")
                  : t("gov.proposalCooldownActive")}
              </div>
              {cooldownEndsAtMs && (
                <div className="text-[10px] text-amber-100/80 break-all">
                  {t("gov.nextEligible")}: {new Date(cooldownEndsAtMs).toLocaleTimeString()}
                </div>
              )}
            </div>
          </div>
          <span className="shrink-0 whitespace-nowrap rounded-md border border-amber-600/70 bg-amber-950 px-2 py-0.5 text-xs font-bold tabular-nums text-amber-300">
            {formatCountdown(cooldownRemainingSec)}
          </span>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-800/70 bg-rose-950/40 px-3 py-2 text-xs text-rose-200 break-words">
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl border border-emerald-800/70 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200 break-words">
          {successMsg}
        </div>
      )}

      <button
        type="submit"
        disabled={!permission.allowed || submitting || cooldownRemainingSec > 0}
        className="w-full min-h-11 rounded-xl bg-cyan-500 px-4 py-2.5 font-mono text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:bg-slate-800 disabled:text-slate-500 flex items-center justify-center gap-1.5 transition-colors duration-150 cursor-pointer disabled:cursor-not-allowed shrink-0 whitespace-nowrap"
      >
        {cooldownRemainingSec > 0 ? (
          <Clock size={13} className="shrink-0" />
        ) : permission.allowed ? (
          <Send size={13} className="shrink-0" />
        ) : (
          <Lock size={13} className="shrink-0" />
        )}
        <span className="truncate">
          {submitting
            ? t("gov.submitting")
            : cooldownRemainingSec > 0
              ? `${t("gov.cooldownBtn")} (${formatCountdown(cooldownRemainingSec)})`
              : permission.allowed
                ? `${t("gov.submitProposal")} [${t(`gov.chamber.${selectedDomain.chamber}`)}]`
                : `${t("gov.locked")} (${t(`gov.chamber.${selectedDomain.chamber}`)})`}
        </span>
      </button>
    </form>
  );
}
