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
    <div className="w-full min-w-0 overflow-hidden mt-8 border border-purple-900 bg-black p-4 sm:p-6 rounded-lg shadow-[0_0_20px_rgba(88,28,135,0.2)] font-mono text-left">
      <div className="flex items-center gap-2 mb-4 text-purple-500 border-b border-purple-900 pb-2 min-w-0">
        <h3 className="text-base sm:text-lg font-bold uppercase tracking-widest truncate">
          Deadman Registry
        </h3>
      </div>

      <div
        title={consoleLog}
        className="mb-4 text-xs text-purple-400 bg-gray-900 p-2 rounded border border-gray-800 truncate"
      >
        {">_"} {consoleLog}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-2 mb-4 min-w-0">
        <input
          type="text"
          placeholder="Label (e.g. Reserve 1)"
          className="min-w-0 bg-gray-950 border border-gray-700 text-white p-2 rounded text-sm focus:border-purple-500 outline-none md:col-span-1"
          value={labelInput}
          onChange={(e) => setLabelInput(e.target.value)}
        />
        <input
          type="text"
          placeholder="Pi / Stellar Wallet Address (G...)"
          autoComplete="off"
          className="min-w-0 bg-gray-950 border border-gray-700 text-white p-2 rounded text-sm focus:border-purple-500 outline-none md:col-span-2"
          value={addressInput}
          onChange={(e) => setAddressInput(e.target.value)}
        />
        <div className="flex gap-2 min-w-0 md:col-span-1">
          <input
            type="number"
            placeholder="%"
            max="100"
            min="1"
            className="w-16 shrink-0 bg-gray-950 border border-gray-700 text-white p-2 rounded text-sm focus:border-purple-500 outline-none"
            value={percentInput}
            onChange={(e) =>
              setPercentInput(e.target.value === "" ? "" : Number(e.target.value))
            }
          />
          <button
            type="button"
            onClick={addHeir}
            className="flex-1 min-w-0 bg-purple-900 hover:bg-purple-800 text-white font-bold rounded text-sm py-2"
          >
            ADD
          </button>
        </div>
      </div>

      <div className="mb-4 flex flex-col gap-2 min-w-0">
        {heirs.map((heir, index) => (
          <div
            key={index}
            className="flex justify-between items-center gap-2 min-w-0 overflow-hidden bg-gray-900 border border-purple-900/50 p-2 rounded text-sm text-gray-300"
          >
            <div className="min-w-0 flex-1">
              <div className="truncate">
                <span className="text-purple-400 font-bold">
                  [{heir.percent}%]
                </span>{" "}
                <span>{heir.label}</span>
              </div>
              <span
                title={heir.address}
                className="block text-xs text-gray-500 truncate"
              >
                {heir.address}
              </span>
            </div>
            <button
              type="button"
              onClick={() => removeHeir(index)}
              aria-label={`Remove ${heir.label || `heir ${index + 1}`}`}
              className="text-red-500 hover:text-red-400 font-bold px-2 py-1 shrink-0"
            >
              X
            </button>
          </div>
        ))}
      </div>

      <div className="mt-6 border-t border-purple-900 pt-4 flex flex-col items-center min-w-0">
        <div className="w-full flex justify-between text-xs mb-1 text-gray-400">
          <span>Allocation Status:</span>
          <span
            className={
              totalAllocation === 100
                ? "text-green-500 font-bold"
                : "text-yellow-500"
            }
          >
            {totalAllocation}% / 100%
          </span>
        </div>

        <div className="w-full bg-gray-900 h-2 rounded mb-4 overflow-hidden flex">
          {heirs.map((heir, index) => (
            <div
              key={index}
              style={{ width: `${heir.percent}%` }}
              className="h-full bg-purple-600 border-r border-black"
            />
          ))}
        </div>

        <button
          type="button"
          onClick={executeRegistrySeal}
          disabled={isProcessing || totalAllocation !== 100}
          className={`w-full py-3 font-black uppercase tracking-widest rounded transition-all mb-6 ${
            totalAllocation === 100
              ? "bg-purple-700 hover:bg-purple-600 text-white border border-purple-400 shadow-[0_0_15px_rgba(147,51,234,0.4)]"
              : "bg-gray-800 text-gray-600 cursor-not-allowed border border-gray-700"
          }`}
        >
          {isProcessing ? "Forging Registry..." : "Seal Heir Registry"}
        </button>
      </div>

      <AuditLedger />
    </div>
  );
}
