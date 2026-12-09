"use client";

import { useEffect, useState } from "react";
import AuditLedger from "../app/components/AuditLedger";

interface Heir {
  label: string;
  address: string;
  percent: number;
}

interface HeirRegistryConsoleProps {
  citizenUID: string;
  liveAccessToken: string;
}

export default function HeirRegistryConsole({
  citizenUID,
  liveAccessToken,
}: HeirRegistryConsoleProps) {
  const [heirs, setHeirs] = useState<Heir[]>([]);
  const [labelInput, setLabelInput] = useState("");
  const [addressInput, setAddressInput] = useState("");
  const [percentInput, setPercentInput] = useState<number | "">("");

  const [consoleLog, setConsoleLog] = useState("Awaiting Heir Inputs...");
  const [isProcessing, setIsProcessing] = useState(false);

  useEffect(() => {
    if (!citizenUID) return;
    let active = true;

    (async () => {
      try {
        const res = await fetch(
          `/api/register-heir?citizen_uid=${encodeURIComponent(citizenUID)}`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const data = await res.json();
        if (active && Array.isArray(data?.heirs) && data.heirs.length > 0) {
          const restored: Heir[] = data.heirs.map((item: any) => ({
            label: String(item.label || ""),
            address: String(item.address || ""),
            percent: Number(item.allocationPercent ?? item.percent ?? 0),
          }));
          setHeirs(restored);
          setConsoleLog(
            `Loaded ${restored.length} sealed heir(s) from MESH Ledger.`
          );
        }
      } catch {
        // Offline or initial unsealed state is non-fatal
      }
    })();

    return () => {
      active = false;
    };
  }, [citizenUID]);

  const totalAllocation = heirs.reduce((sum, heir) => sum + heir.percent, 0);

  const addHeir = () => {
    if (!labelInput.trim() || !addressInput.trim() || !percentInput) {
      setConsoleLog("FAULT: All fields required to register an heir.");
      return;
    }

    const percentNum = Number(percentInput);
    if (!Number.isFinite(percentNum) || percentNum <= 0) {
      setConsoleLog("FAULT: Allocation percent must be greater than 0.");
      return;
    }

    if (totalAllocation + percentNum > 100) {
      setConsoleLog(
        `FAULT: Allocation exceeds 100%. Current total: ${totalAllocation}%`
      );
      return;
    }

    const trimmedLabel = labelInput.trim();
    const trimmedAddress = addressInput.trim();
    setHeirs([
      ...heirs,
      { label: trimmedLabel, address: trimmedAddress, percent: percentNum },
    ]);
    setLabelInput("");
    setAddressInput("");
    setPercentInput("");
    setConsoleLog(`Heir [${trimmedLabel}] staged in registry buffer.`);
  };

  const removeHeir = (index: number) => {
    const updatedHeirs = heirs.filter((_, i) => i !== index);
    setHeirs(updatedHeirs);
    setConsoleLog("Heir removed from registry buffer.");
  };

  const executeRegistrySeal = async () => {
    setIsProcessing(true);
    setConsoleLog("Initiating Secure Handshake via MESH...");

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (liveAccessToken && liveAccessToken.trim().length > 0) {
        headers["Authorization"] = `Bearer ${liveAccessToken.trim()}`;
      } else {
        headers["x-solohost-offline"] = "1";
      }

      const response = await fetch("/api/register-heir", {
        method: "POST",
        headers,
        body: JSON.stringify({
          citizen_uid: citizenUID,
          heirs,
        }),
      });

      const result = await response.json();
      setConsoleLog(
        `>_ Status ${response.status}: ${result.message || result.error || "Done"}`
      );
    } catch {
      setConsoleLog("NETWORK FAULT: Adjudicator unreachable.");
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="w-full min-w-0 overflow-hidden border border-slate-800 bg-slate-900 p-3.5 sm:p-4 rounded-2xl text-left space-y-3">
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5 min-w-0">
        <div className="min-w-0">
          <h3 className="text-xs font-mono font-semibold uppercase tracking-wider text-cyan-300 truncate">
            Heir Allocation Registry
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Designate trusted public wallet addresses (total must equal 100%).
          </p>
        </div>
        <span
          className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
            totalAllocation === 100
              ? "border-emerald-800/70 bg-emerald-950/60 text-emerald-300"
              : "border-amber-800/70 bg-amber-950/60 text-amber-300"
          }`}
        >
          {totalAllocation}% / 100%
        </span>
      </div>

      <div
        title={consoleLog}
        className="text-[11px] font-mono text-slate-300 bg-slate-950 p-2.5 rounded-xl border border-slate-800 break-words"
      >
        {consoleLog}
      </div>

      <div className="space-y-2 min-w-0">
        <input
          type="text"
          placeholder="Heir Label (e.g. Family Reserve)"
          className="w-full min-w-0 min-h-[44px] bg-slate-950 border border-slate-800 text-slate-100 placeholder:text-slate-500 px-3 py-2 rounded-xl text-xs focus:border-cyan-500 outline-none"
          value={labelInput}
          onChange={(e) => setLabelInput(e.target.value)}
        />
        <input
          type="text"
          placeholder="Pi / Stellar Public Wallet Address (G...)"
          autoComplete="off"
          className="w-full min-w-0 min-h-[44px] bg-slate-950 border border-slate-800 text-slate-100 placeholder:text-slate-500 px-3 py-2 rounded-xl font-mono text-xs focus:border-cyan-500 outline-none"
          value={addressInput}
          onChange={(e) => setAddressInput(e.target.value)}
        />
        <div className="flex gap-2 min-w-0">
          <input
            type="number"
            placeholder="Share %"
            max="100"
            min="1"
            className="w-24 shrink-0 min-h-[44px] bg-slate-950 border border-slate-800 text-slate-100 placeholder:text-slate-500 px-3 py-2 rounded-xl font-mono text-xs tabular-nums focus:border-cyan-500 outline-none"
            value={percentInput}
            onChange={(e) =>
              setPercentInput(e.target.value === "" ? "" : Number(e.target.value))
            }
          />
          <button
            type="button"
            onClick={addHeir}
            className="flex-1 min-w-0 min-h-[44px] bg-slate-950 hover:border-cyan-600 border border-slate-700 text-cyan-300 font-semibold rounded-xl text-xs px-3 py-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            Add Heir
          </button>
        </div>
      </div>

      {heirs.length > 0 && (
        <div className="flex flex-col gap-2 min-w-0">
          {heirs.map((heir, index) => (
            <div
              key={`${heir.address}-${index}`}
              className="flex justify-between items-center gap-2 min-w-0 overflow-hidden bg-slate-950 border border-slate-800 p-2.5 rounded-xl text-xs text-slate-200"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">
                  <span className="text-cyan-300 font-mono font-semibold tabular-nums">
                    [{heir.percent}%]
                  </span>{" "}
                  <span>{heir.label}</span>
                </div>
                <span
                  title={heir.address}
                  className="block text-[11px] font-mono text-slate-400 truncate mt-0.5"
                >
                  {heir.address}
                </span>
              </div>
              <button
                type="button"
                onClick={() => removeHeir(index)}
                aria-label={`Remove ${heir.label || `heir ${index + 1}`}`}
                className="min-h-[44px] min-w-[44px] rounded-xl border border-rose-800/70 bg-rose-950/40 text-rose-300 hover:bg-rose-900/50 font-mono font-semibold text-xs shrink-0 cursor-pointer"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="pt-2 border-t border-slate-800 space-y-3 min-w-0">
        <div className="w-full bg-slate-950 border border-slate-800 h-2 rounded-full overflow-hidden flex">
          {heirs.map((heir, index) => (
            <div
              key={index}
              style={{ width: `${heir.percent}%` }}
              className="h-full bg-cyan-500 border-r border-slate-950"
            />
          ))}
        </div>

        <button
          type="button"
          onClick={executeRegistrySeal}
          disabled={isProcessing || totalAllocation !== 100}
          className={`w-full min-h-[44px] px-4 py-2.5 font-semibold text-xs rounded-xl transition-colors ${
            totalAllocation === 100
              ? "bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer"
              : "bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700"
          }`}
        >
          {isProcessing ? "Saving Heir Registry..." : "Save & Seal Heir Registry"}
        </button>
      </div>

      <AuditLedger />
    </div>
  );
}
