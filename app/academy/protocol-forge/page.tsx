"use client";

import React, { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { ChevronLeft, Code2, Terminal } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

export default function ProtocolForgeSector() {
  const { pioneer } = useAuth();
  const [isCompiling, setIsCompiling] = useState(false);
  const [terminalLogs, setTerminalLogs] = useState<string[]>([]);
  
  const defaultTemplate = 
`{
  "directive": "UPTIME_SHIELD",
  "target": 92,
  "enforce": true,
  "signature": "REQUIRED",
  "node": "${pioneer?.username || "UNKNOWN_NODE"}"
}`;

  const [protocolLogic, setProtocolLogic] = useState(defaultTemplate);
  const terminalRef = useRef<HTMLDivElement>(null);

  // Auto-scroll terminal when new logs hit
  useEffect(() => {
    if (terminalRef.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, [terminalLogs]);

  const addLog = (message: string) => {
    setTerminalLogs(prev => [...prev, `[${new Date().toLocaleTimeString('en-US', { hour12: false })}] ${message}`]);
  };

  const handleCompile = async () => {
    if (isCompiling || !protocolLogic.trim()) return;

    setIsCompiling(true);
    setTerminalLogs([]);
    addLog(`Validating JSON rule draft for ${pioneer?.username || "Pioneer"}...`);

    try {
      const parsed = JSON.parse(protocolLogic);
      addLog("Syntax check passed: valid JSON structure.");

      const res = await fetch("/api/academy/forge", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(pioneer?.uid ? { "x-mesh-pioneer-uid": pioneer.uid } : {}),
        },
        body: JSON.stringify({
          systemTarget: "MAINNET_BUFFER",
          clientMerkleRoot: "8B46A60D",
          rulePayload: parsed,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        addLog(`Sandbox notice (${res.status}): ${data?.error || "Rule validation check returned non-200."}`);
      } else {
        addLog(`Sandbox verified: ${data.message || "Parameters within DAO limits."}`);
      }
    } catch {
      addLog("Syntax error: ensure valid JSON formatting before checking rules.");
    } finally {
      setIsCompiling(false);
    }
  };

  return (
    <div className="flex flex-col w-full min-w-0 bg-slate-950 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
      <div className="flex flex-col flex-1 w-full space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              href="/academy"
              aria-label="Back to Academy"
              className="min-h-11 min-w-11 shrink-0 flex items-center justify-center rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-cyan-300 hover:border-slate-700 transition-colors"
            >
              <ChevronLeft className="w-4 h-4 shrink-0" strokeWidth={2} />
            </Link>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-semibold text-slate-50 truncate">
                Protocol Rule Sandbox
              </h1>
              <p className="text-xs font-mono text-cyan-400 truncate">
                JSON Parameter Validator
              </p>
            </div>
          </div>
        </div>

        {/* ⌨️ The Editor Workspace */}
        <div className="flex-1 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 px-2">
            <span className="text-xs font-mono text-slate-500 uppercase tracking-widest truncate">
              Workspace (mesh_rules.json)
            </span>
            <span className="flex items-center gap-1.5 shrink-0">
              <span className={`w-2 h-2 rounded-full ${isCompiling ? 'bg-amber-400' : 'bg-slate-600'}`}></span>
            </span>
          </div>
          
          <textarea
            value={protocolLogic}
            onChange={(e) => setProtocolLogic(e.target.value)}
            disabled={isCompiling}
            spellCheck="false"
            className="flex-1 min-h-45 w-full bg-slate-900 border border-slate-800 rounded-xl p-3.5 font-mono text-xs text-purple-300 focus:outline-none focus:border-purple-600 transition-colors resize-none disabled:opacity-50 leading-relaxed"
          />
        </div>

        <button
          type="button"
          onClick={handleCompile}
          disabled={isCompiling || !protocolLogic.trim()}
          className="w-full min-h-11 py-3 px-4 bg-slate-900 hover:border-purple-500 border border-purple-700/70 text-purple-300 font-mono text-xs sm:text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed shrink-0 whitespace-nowrap cursor-pointer"
        >
          {isCompiling ? (
            <>
              <span className="w-3.5 h-3.5 shrink-0 border-2 border-purple-400 border-t-transparent rounded-full animate-spin motion-reduce:animate-none"></span>
              <span>Checking Rules...</span>
            </>
          ) : (
            <>
              <Code2 className="w-4 h-4 shrink-0" strokeWidth={2} />
              <span>Check Rules</span>
            </>
          )}
        </button>

        {/* 💻 Terminal Readout */}
        <div className="min-h-36 max-h-48 bg-black border border-slate-800 rounded-lg p-3 overflow-hidden flex flex-col relative">
          <div className="absolute top-0 left-0 right-0 bg-slate-900/90 border-b border-slate-800 px-3 py-1.5 z-10 flex items-center gap-2">
            <Terminal className="w-4 h-4 text-slate-500 shrink-0" strokeWidth={2} />
            <span className="text-xs font-mono text-slate-500 uppercase tracking-widest truncate">
              Adjudicator Log
            </span>
          </div>
          <div ref={terminalRef} className="flex-1 overflow-y-auto mt-8 custom-scrollbar space-y-1.5">
            {terminalLogs.length === 0 ? (
              <p className="text-xs font-mono text-slate-600 italic">Waiting for compiler...</p>
            ) : (
              terminalLogs.map((log, i) => (
                <p key={i} className="text-xs font-mono text-slate-400 break-all leading-relaxed tabular-nums">
                  {log}
                </p>
              ))
            )}
          </div>
        </div>

      </div>
    </div>
  );
}