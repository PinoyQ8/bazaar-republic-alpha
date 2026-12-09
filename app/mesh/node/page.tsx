'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import {
  Cpu,
  Activity,
  ShieldCheck,
  Coins,
  ArrowLeft,
  RefreshCw,
  Power,
  Terminal,
  TrendingUp,
  Lock,
  Wifi,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useNodeHeartbeat } from '@/hooks/useNodeHeartbeat';

interface NodeJob {
  id: string;
  type: 'ZK_PROOF' | 'A2U_RECOVERY' | 'STATE_SYNC';
  status: 'PROCESSING' | 'COMPLETED' | 'QUEUED';
  reward: number;
  time: string;
}

export default function MeshNodePage() {
  const { pioneer, isHydrated } = useAuth();

  const activeUid = useMemo(() => {
    if (isHydrated && pioneer?.isAuthenticated && pioneer?.uid) {
      return pioneer.uid;
    }
    return 'Node-001-X570-Taichi';
  }, [isHydrated, pioneer?.isAuthenticated, pioneer?.uid]);

  const friendlyLabel = useMemo(() => {
    if (pioneer?.username) return pioneer.username;
    return process.env.NEXT_PUBLIC_NODE_LABEL || 'Relayer - X570';
  }, [pioneer?.username]);

  const heartbeat = useNodeHeartbeat({
    uid: activeUid,
    nodeId: 'Node-001-X570-Taichi',
    nodeLabel: friendlyLabel,
    role: 'PRIMARY_VALIDATOR',
    runtime: 'SOLOHOST',
    protocolVersion: '28',
    uptimeShield: 92.4,
    intervalMs: 60000,
  });

  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [stakedCollateral] = useState<number>(10000);
  const [unclaimedYield, setUnclaimedYield] = useState<number>(142.85);
  const [p2pLatency, setP2pLatency] = useState<number>(18);

  const [isClaiming, setIsClaiming] = useState<boolean>(false);
  const [isTogglingPower, setIsTogglingPower] = useState<boolean>(false);

  const [jobs] = useState<NodeJob[]>([
    {
      id: 'JOB-8841-ZK',
      type: 'ZK_PROOF',
      status: 'PROCESSING',
      reward: 2.5,
      time: 'Just now',
    },
    {
      id: 'JOB-8840-A2U',
      type: 'A2U_RECOVERY',
      status: 'COMPLETED',
      reward: 1.2,
      time: '2m ago',
    },
    {
      id: 'JOB-8839-SYNC',
      type: 'STATE_SYNC',
      status: 'COMPLETED',
      reward: 0.8,
      time: '5m ago',
    },
  ]);

  const [logs, setLogs] = useState<string[]>([
    '[INIT] DePIN Node Engine v1.0.4 initialized.',
    '[P2P] Connected to 24 MESH Peers via WebSocket.',
    '[STAKE] 10,000 mBZR Collateral verified on-chain.',
    '[PROVER] Noir ZK-Prover worker thread active (Port 8080).',
  ]);

  const appendLog = useCallback((message: string) => {
    const timestamp = new Date().toISOString().split('T')[1].slice(0, 8);
    setLogs((prev) => [`[${timestamp}] ${message}`, ...prev.slice(0, 49)]);
  }, []);

  useEffect(() => {
    if (!heartbeat.lastHeartbeatAt) return;
    appendLog(
      `[HEARTBEAT] ${friendlyLabel} (${activeUid}) · status=${heartbeat.nodeStatus} · shield=${heartbeat.uptimeShield.toFixed(1)}%`
    );
  }, [
    activeUid,
    appendLog,
    friendlyLabel,
    heartbeat.lastHeartbeatAt,
    heartbeat.nodeStatus,
    heartbeat.uptimeShield,
  ]);

  useEffect(() => {
    if (!heartbeat.warning) return;
    appendLog(`[WARN] ${heartbeat.warning}`);
  }, [appendLog, heartbeat.warning]);

  useEffect(() => {
    if (!isOnline) return;

    const interval = setInterval(() => {
      setP2pLatency(15 + Math.floor(Math.random() * 8));
      setUnclaimedYield((prev) => parseFloat((prev + 0.05).toFixed(2)));
    }, 4000);

    return () => clearInterval(interval);
  }, [isOnline]);

  const handleToggleNode = async () => {
    if (isTogglingPower) return;
    const nextState = !isOnline;
    setIsTogglingPower(true);

    await new Promise((resolve) => setTimeout(resolve, 1200));

    setIsOnline(nextState);
    setIsTogglingPower(false);
    appendLog(`Node power state toggled to: ${nextState ? 'ONLINE' : 'OFFLINE'}`);

    if (nextState) {
      await heartbeat.triggerPulse();
    }
  };

  const handleClaimYield = async () => {
    if (isClaiming || unclaimedYield <= 0 || !isOnline) return;
    setIsClaiming(true);

    await new Promise((resolve) => setTimeout(resolve, 1500));

    const claimed = unclaimedYield;
    setUnclaimedYield(0);
    setIsClaiming(false);
    appendLog(`Successfully claimed ${claimed.toFixed(2)} mBZR to Pioneer Treasury!`);
  };

  const effectiveShield =
    typeof heartbeat.uptimeShield === 'number' && Number.isFinite(heartbeat.uptimeShield)
      ? heartbeat.uptimeShield
      : 92.4;

  return (
    <div className="w-full min-w-0 space-y-4 text-slate-100">
      <header className="flex items-center justify-between gap-2 pt-0.5">
        <Link
          href="/mesh"
          className="shrink-0 whitespace-nowrap min-h-[40px] px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-xl text-slate-300 hover:text-slate-100 hover:border-slate-700 transition-colors duration-150 inline-flex items-center gap-1.5 text-xs font-mono"
        >
          <ArrowLeft size={15} className="shrink-0" />
          <span>Hub</span>
        </Link>

        <button
          type="button"
          onClick={() => heartbeat.triggerPulse()}
          disabled={heartbeat.isPulsing}
          className="shrink-0 whitespace-nowrap min-h-[40px] px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-xl text-cyan-300 hover:text-cyan-200 hover:border-slate-700 transition-colors duration-150 inline-flex items-center gap-1.5 text-xs font-mono disabled:opacity-50 cursor-pointer"
          title="Send Heartbeat Pulse Now"
        >
          <RefreshCw
            size={14}
            className={`shrink-0 ${
              heartbeat.isPulsing ? 'animate-spin motion-reduce:animate-none' : ''
            }`}
          />
          <span>{heartbeat.isPulsing ? 'Pulsing' : 'Pulse'}</span>
        </button>
      </header>

      {heartbeat.warning && (
        <div className="p-3 rounded-2xl bg-amber-950/40 border border-amber-800/70 text-amber-200 font-mono text-xs flex items-start gap-2">
          <AlertTriangle size={15} className="text-amber-400 shrink-0 mt-0.5" />
          <span className="min-w-0 break-words">{heartbeat.warning}</span>
        </div>
      )}

      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3.5">
        <div className="flex justify-between items-start gap-2.5">
          <div className="min-w-0 space-y-0.5">
            <h1 className="text-base font-semibold text-slate-50 flex items-center gap-2 tracking-tight">
              <Cpu size={17} className="text-emerald-400 shrink-0" />
              <span className="truncate">DePIN Node Operator</span>
            </h1>
            <p className="text-xs text-cyan-300 font-mono truncate">
              {friendlyLabel}
            </p>
            <p className="text-[11px] text-slate-400 font-mono break-all">
              Session: <span className="text-slate-200">{activeUid}</span>
            </p>
            <p className="text-[10px] text-slate-500 font-mono truncate">
              Last Pulse:{' '}
              {heartbeat.lastHeartbeatAt
                ? new Date(heartbeat.lastHeartbeatAt).toLocaleTimeString()
                : 'Awaiting initial ping'}
            </p>
          </div>

          <button
            type="button"
            onClick={handleToggleNode}
            disabled={isTogglingPower}
            aria-label={isOnline ? 'Turn Node Offline' : 'Turn Node Online'}
            className={`shrink-0 min-h-[44px] min-w-[44px] p-2.5 rounded-xl border transition-colors duration-150 flex items-center justify-center cursor-pointer ${
              isOnline
                ? 'bg-emerald-950/60 border-emerald-700/70 text-emerald-300 hover:bg-emerald-900/60'
                : 'bg-rose-950/60 border-rose-800/70 text-rose-300 hover:bg-rose-900/60'
            }`}
          >
            {isTogglingPower ? (
              <RefreshCw size={18} className="animate-spin motion-reduce:animate-none" />
            ) : (
              <Power size={18} />
            )}
          </button>
        </div>

        <div className="grid grid-cols-2 min-[380px]:grid-cols-3 gap-2.5 p-3 bg-slate-950 rounded-xl border border-slate-800 font-mono text-xs tabular-nums">
          <div className="min-w-0">
            <span className="text-[10px] text-slate-400 uppercase block truncate">
              Node State
            </span>
            <span
              className={`font-semibold text-xs flex items-center gap-1.5 mt-0.5 truncate ${
                isOnline ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              <span
                aria-hidden="true"
                className={`w-2 h-2 shrink-0 rounded-full ${
                  isOnline ? 'bg-emerald-400' : 'bg-rose-400'
                }`}
              />
              <span className="truncate">
                {heartbeat.nodeStatus !== 'STANDBY'
                  ? heartbeat.nodeStatus
                  : isOnline
                  ? 'ONLINE'
                  : 'OFFLINE'}
              </span>
            </span>
          </div>

          <div className="min-w-0">
            <span className="text-[10px] text-slate-400 uppercase block truncate">
              P2P Latency
            </span>
            <span className="font-semibold text-cyan-300 text-xs flex items-center gap-1 mt-0.5 truncate">
              <Wifi size={12} className="shrink-0" />
              <span>{isOnline ? `${p2pLatency}ms` : '--'}</span>
            </span>
          </div>

          <div className="min-w-0 col-span-2 min-[380px]:col-span-1">
            <span className="text-[10px] text-slate-400 uppercase block truncate">
              Uptime Shield
            </span>
            <span className="font-semibold text-amber-300 text-xs flex items-center gap-1 mt-0.5 truncate">
              <ShieldCheck size={12} className="shrink-0" />
              <span>{effectiveShield.toFixed(1)}%</span>
            </span>
          </div>
        </div>
      </section>

      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap justify-between items-center gap-2 border-b border-slate-800 pb-2.5">
          <span className="text-xs font-mono font-semibold text-slate-200 uppercase tracking-wider flex items-center gap-1.5 min-w-0">
            <Coins size={15} className="text-amber-400 shrink-0" />
            <span className="truncate">PoCS Yield &amp; Staking</span>
          </span>
          <span className="shrink-0 whitespace-nowrap text-[11px] font-mono text-slate-400 tabular-nums">
            Trust: {heartbeat.trustScore}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="min-w-0 bg-slate-950 p-3 rounded-xl border border-slate-800 space-y-1">
            <span className="text-[10px] font-mono text-slate-400 uppercase block truncate">
              Staked Collateral
            </span>
            <span className="text-sm font-semibold font-mono tabular-nums text-cyan-300 flex items-center gap-1 truncate">
              <Lock size={12} className="shrink-0" />
              <span className="truncate">{stakedCollateral.toLocaleString()} mBZR</span>
            </span>
            <span className="text-[10px] font-mono text-emerald-300 block truncate">
              Adjudicator Active
            </span>
          </div>

          <div className="min-w-0 bg-slate-950 p-3 rounded-xl border border-slate-800 space-y-1">
            <span className="text-[10px] font-mono text-slate-400 uppercase block truncate">
              Unclaimed Yield
            </span>
            <span className="text-sm font-semibold font-mono tabular-nums text-amber-300 flex items-center gap-1 truncate">
              <TrendingUp size={12} className="shrink-0" />
              <span className="truncate">{unclaimedYield.toFixed(2)} mBZR</span>
            </span>
            <span className="text-[10px] font-mono text-slate-400 block truncate">
              Relayer APY ~18.4%
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleClaimYield}
          disabled={isClaiming || unclaimedYield <= 0 || !isOnline}
          className={`w-full min-h-[46px] py-3 px-4 rounded-xl font-semibold font-mono text-xs uppercase tracking-wider transition-colors duration-150 flex items-center justify-center gap-2 whitespace-nowrap ${
            isClaiming
              ? 'bg-amber-950/70 border border-amber-800/70 text-amber-300 cursor-wait'
              : unclaimedYield <= 0 || !isOnline
              ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
              : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer'
          }`}
        >
          {isClaiming ? (
            <>
              <RefreshCw
                size={14}
                className="shrink-0 animate-spin motion-reduce:animate-none text-amber-300"
              />
              <span>Settling On-Chain...</span>
            </>
          ) : (
            <>
              <Coins size={14} className="shrink-0" />
              <span>Claim {unclaimedYield.toFixed(2)} mBZR Yield</span>
            </>
          )}
        </button>
      </section>

      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap justify-between items-center gap-2">
          <span className="text-xs font-mono font-semibold text-slate-200 uppercase tracking-wider flex items-center gap-1.5 min-w-0">
            <Activity size={15} className="text-cyan-400 shrink-0" />
            <span className="truncate">Active Relayer Jobs</span>
          </span>
          <span className="shrink-0 whitespace-nowrap text-[10px] font-mono text-cyan-300 bg-cyan-950/60 px-2 py-0.5 rounded-md border border-cyan-800/70">
            {jobs.length} Active Queues
          </span>
        </div>

        <div className="space-y-2 font-mono text-xs">
          {jobs.map((job) => (
            <div
              key={job.id}
              className="bg-slate-950 p-3 rounded-xl border border-slate-800 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-slate-100 truncate">
                    {job.id}
                  </span>
                  <span className="shrink-0 whitespace-nowrap text-[10px] bg-slate-900 border border-slate-800 text-slate-300 px-1.5 py-0.5 rounded">
                    {job.type}
                  </span>
                </div>
                <span className="text-[10px] text-slate-500 block mt-0.5">
                  {job.time}
                </span>
              </div>

              <div className="text-right shrink-0 tabular-nums">
                <span className="text-amber-300 font-semibold block">
                  +{job.reward} mBZR
                </span>
                <span
                  className={`text-[10px] font-semibold ${
                    job.status === 'PROCESSING'
                      ? 'text-cyan-300'
                      : 'text-emerald-300'
                  }`}
                >
                  {job.status}
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-slate-950 border border-slate-800 rounded-2xl p-3.5 font-mono text-[11px] space-y-2">
        <div className="flex justify-between items-center gap-2 pb-2 border-b border-slate-800 text-slate-400">
          <span className="flex items-center gap-1.5 font-semibold text-slate-300 min-w-0 truncate">
            <Terminal size={13} className="text-emerald-400 shrink-0" />
            <span className="truncate">DePIN NODE TERMINAL</span>
          </span>
          <button
            type="button"
            onClick={() => setLogs(['[RESET] Terminal output cleared.'])}
            className="shrink-0 whitespace-nowrap min-h-[30px] px-2.5 py-0.5 rounded-lg border border-slate-800 bg-slate-900 text-[10px] text-slate-300 hover:text-slate-100 hover:border-slate-700 transition-colors duration-150 cursor-pointer"
          >
            Clear
          </button>
        </div>

        <div className="space-y-1 max-h-40 overflow-y-auto overscroll-contain pr-1">
          {logs.map((line, idx) => (
            <div key={idx} className="text-slate-300 leading-snug break-all text-[10px]">
              {line}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
