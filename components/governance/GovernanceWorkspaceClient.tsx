"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Filter, RefreshCw } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import ProposalSubmissionForm from "@/components/governance/ProposalSubmissionForm";
import ProposalGovernanceCard, {
  GovernanceProposalRecord,
  GovernanceProposalStatus,
} from "@/components/governance/ProposalGovernanceCard";
import {
  GovernanceTierLevel,
  normalizeTierLevel,
} from "@/app/lib/governance/tierRbac";

export type ChamberFilterKey =
  | "ALL"
  | "FOUNDER"
  | "GENESIS_100"
  | "MERCHANT"
  | "SERVICE_PROVIDER"
  | "CITIZEN";

const CHAMBER_FILTERS: ChamberFilterKey[] = [
  "ALL",
  "FOUNDER",
  "GENESIS_100",
  "MERCHANT",
  "SERVICE_PROVIDER",
  "CITIZEN",
];

const STATUS_FILTERS: Array<"ALL" | GovernanceProposalStatus> = [
  "ALL",
  "ELDER_REVIEW",
  "HOLD_AND_MODIFY",
  "ACTIVE",
  "EXECUTED",
];

function normalizeChamber(raw?: string | null): ChamberFilterKey {
  const upper = String(raw || "").toUpperCase();
  if (upper === "GENESIS") return "GENESIS_100";
  if (
    upper === "FOUNDER" ||
    upper === "GENESIS_100" ||
    upper === "MERCHANT" ||
    upper === "SERVICE_PROVIDER" ||
    upper === "CITIZEN"
  ) {
    return upper;
  }
  return "CITIZEN";
}

interface LocalSessionFallback {
  uid: string;
  isFounder: boolean;
  tier?: GovernanceTierLevel;
  isFrozen?: boolean;
}

function readLocalPioneerSession(): LocalSessionFallback {
  if (typeof window === "undefined") {
    return { uid: "", isFounder: false };
  }

  for (const key of ["pioneer_user", "pi_auth_user"]) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const uid = String(parsed?.uid || parsed?.username || "").trim();
      const tierRaw = String(parsed?.tier || "").toUpperCase();
      const roleRaw = String(parsed?.role || "").toUpperCase();
      const statusRaw = String(parsed?.status || "").toUpperCase();
      const roles: string[] = Array.isArray(parsed?.roles)
        ? parsed.roles.map((r: unknown) => String(r).toUpperCase())
        : [];

      const isFounder =
        tierRaw === "BAZAAR_FOUNDER" ||
        roleRaw.includes("FOUNDER") ||
        roles.includes("BAZAAR_FOUNDER") ||
        roles.includes("FOUNDER") ||
        uid.toLowerCase().includes("founder");

      if (uid) {
        return {
          uid,
          isFounder,
          tier: parsed?.tier ? normalizeTierLevel(parsed.tier) : undefined,
          isFrozen: ["FROZEN", "QUARANTINED", "SUSPENDED"].includes(statusRaw),
        };
      }
    } catch {
      // Ignore malformed storage entries and check next key
    }
  }

  return { uid: "", isFounder: false };
}

interface GovernanceWorkspaceClientProps {
  initialProposals: GovernanceProposalRecord[];
  currentUid?: string;
  governanceTier?: GovernanceTierLevel;
  isFounder?: boolean;
  hasPassport?: boolean;
  isFrozen?: boolean;
  hasRole?: boolean;
}

export default function GovernanceWorkspaceClient({
  initialProposals,
  currentUid = "",
  governanceTier = 1,
  isFounder = false,
  hasPassport = true,
  isFrozen = false,
  hasRole = true,
}: GovernanceWorkspaceClientProps) {
  const { pioneer } = useAuth();
  const [localSession, setLocalSession] = useState<LocalSessionFallback>({
    uid: "",
    isFounder: false,
  });

  useEffect(() => {
    if (!currentUid && !pioneer?.uid) {
      setLocalSession(readLocalPioneerSession());
    }
  }, [currentUid, pioneer?.uid]);

  const resolvedUid = useMemo(() => {
    return (
      currentUid.trim() ||
      String(pioneer?.uid || pioneer?.username || "").trim() ||
      localSession.uid
    );
  }, [currentUid, pioneer?.uid, pioneer?.username, localSession.uid]);

  const resolvedIsFounder = useMemo(() => {
    const authTier = String(pioneer?.tier || "").toUpperCase();
    const authRole = String(pioneer?.role || "").toUpperCase();
    return Boolean(
      isFounder ||
        authTier === "BAZAAR_FOUNDER" ||
        authRole.includes("FOUNDER") ||
        localSession.isFounder ||
        resolvedUid.toLowerCase().includes("founder")
    );
  }, [isFounder, pioneer?.tier, pioneer?.role, localSession.isFounder, resolvedUid]);

  const resolvedTier = useMemo(() => {
    if (currentUid) return governanceTier;
    if (pioneer?.tier) return normalizeTierLevel(pioneer.tier);
    if (localSession.tier) return localSession.tier;
    return governanceTier;
  }, [currentUid, governanceTier, pioneer?.tier, localSession.tier]);

  const resolvedIsFrozen = useMemo(() => {
    const authStatus = String(pioneer?.status || "").toUpperCase();
    return Boolean(
      isFrozen ||
        ["FROZEN", "QUARANTINED", "SUSPENDED"].includes(authStatus) ||
        localSession.isFrozen
    );
  }, [isFrozen, pioneer?.status, localSession.isFrozen]);

  const [proposals, setProposals] =
    useState<GovernanceProposalRecord[]>(initialProposals);
  const [chamberFilter, setChamberFilter] = useState<ChamberFilterKey>("ALL");
  const [statusFilter, setStatusFilter] = useState<
    "ALL" | GovernanceProposalStatus
  >("ALL");
  const [isRefreshing, setIsRefreshing] = useState(false);

  const refreshProposals = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const params = new URLSearchParams();
      if (chamberFilter !== "ALL") {
        params.set(
          "chamber",
          chamberFilter === "GENESIS_100" ? "GENESIS" : chamberFilter
        );
      }
      if (statusFilter !== "ALL") {
        params.set("status", statusFilter);
      }
      const query = params.toString();
      const res = await fetch(
        `/api/governance/proposals${query ? `?${query}` : ""}`,
        { cache: "no-store" }
      );
      if (!res.ok) return;
      const data = await res.json();
      const nextList = Array.isArray(data?.proposals)
        ? data.proposals
        : Array.isArray(data?.data)
        ? data.data
        : null;
      if (nextList) {
        setProposals(nextList);
      }
    } catch (err) {
      console.error("[GOVERNANCE_WORKSPACE_REFRESH_FAULT]:", err);
    } finally {
      setIsRefreshing(false);
    }
  }, [chamberFilter, statusFilter]);

  const filteredProposals = useMemo(() => {
    return proposals.filter((p) => {
      const matchesChamber =
        chamberFilter === "ALL" ||
        normalizeChamber(p.assignedChamber) === chamberFilter;
      const matchesStatus =
        statusFilter === "ALL" || p.status === statusFilter;
      return matchesChamber && matchesStatus;
    });
  }, [proposals, chamberFilter, statusFilter]);

  return (
    <div className="w-full min-w-0 flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 font-mono text-[11px]">
        <span className="shrink-0 text-slate-400 uppercase">Active Signer</span>
        <span
          title={resolvedUid || undefined}
          className={`min-w-0 truncate font-semibold ${
            resolvedIsFounder
              ? "text-amber-300"
              : resolvedUid
              ? "text-cyan-300"
              : "text-slate-400"
          }`}
        >
          {resolvedUid
            ? resolvedIsFounder
              ? `Founder (${resolvedUid})`
              : resolvedUid
            : "Observer (Sign In)"}
        </span>
      </div>

      <ProposalSubmissionForm
        governanceTier={resolvedTier}
        proposerUid={resolvedUid}
        isFounder={resolvedIsFounder}
        hasPassport={hasPassport}
        isFrozen={resolvedIsFrozen}
        hasRole={hasRole}
        onSubmitted={() => {
          void refreshProposals();
        }}
      />

      <section className="flex flex-col gap-3 rounded-2xl border border-slate-800 bg-slate-900 p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-mono text-xs font-semibold text-slate-100 uppercase tracking-wider flex items-center gap-1.5 min-w-0">
            <Filter size={13} className="shrink-0 text-cyan-400" />
            <span className="truncate">Chamber &amp; Status Queue</span>
          </h2>
          <button
            type="button"
            onClick={() => void refreshProposals()}
            disabled={isRefreshing}
            className="shrink-0 whitespace-nowrap min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-800 bg-slate-950 font-mono text-[11px] text-cyan-300 hover:border-slate-700 hover:text-cyan-200 inline-flex items-center gap-1.5 font-semibold transition-colors duration-150 cursor-pointer disabled:opacity-50 tabular-nums"
          >
            <RefreshCw
              size={12}
              className={`shrink-0 ${
                isRefreshing ? "animate-spin motion-reduce:animate-none" : ""
              }`}
            />
            <span>
              {isRefreshing
                ? "Syncing..."
                : `${filteredProposals.length} Shown`}
            </span>
          </button>
        </div>

        <div className="space-y-1.5">
          <span className="block font-mono text-[10px] uppercase tracking-wider text-slate-400">
            5 Chambers (20% Cap Each)
          </span>
          <div className="flex flex-wrap gap-1.5">
            {CHAMBER_FILTERS.map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => setChamberFilter(ch)}
                aria-pressed={chamberFilter === ch}
                className={`shrink-0 whitespace-nowrap min-h-[32px] px-2.5 py-1 rounded-lg font-mono text-[10px] font-semibold uppercase border transition-colors duration-150 cursor-pointer ${
                  chamberFilter === ch
                    ? "bg-cyan-950/70 text-cyan-200 border-cyan-700/80"
                    : "bg-slate-950 text-slate-400 border-slate-800 hover:border-slate-700 hover:text-slate-200"
                }`}
              >
                {ch.replaceAll("_", " ")}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="block font-mono text-[10px] uppercase tracking-wider text-slate-400">
            Lifecycle State
          </span>
          <div className="flex flex-wrap gap-1.5">
            {STATUS_FILTERS.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                aria-pressed={statusFilter === st}
                className={`shrink-0 whitespace-nowrap min-h-[32px] px-2.5 py-1 rounded-lg font-mono text-[10px] font-semibold uppercase border transition-colors duration-150 cursor-pointer ${
                  statusFilter === st
                    ? "bg-emerald-950/70 text-emerald-200 border-emerald-700/80"
                    : "bg-slate-950 text-slate-400 border-slate-800 hover:border-slate-700 hover:text-slate-200"
                }`}
              >
                {st.replaceAll("_", " ")}
              </button>
            ))}
          </div>
        </div>

        {filteredProposals.length === 0 ? (
          <div className="p-5 bg-slate-950 border border-dashed border-slate-800 rounded-xl text-center text-xs text-slate-400">
            No proposals match chamber {chamberFilter} and status {statusFilter}.
          </div>
        ) : (
          <div className="flex flex-col gap-3 pt-1">
            {filteredProposals.map((proposal) => (
              <ProposalGovernanceCard
                key={proposal.id}
                proposal={proposal}
                currentUid={resolvedUid}
                isFounder={resolvedIsFounder}
                onRefresh={() => {
                  void refreshProposals();
                }}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
