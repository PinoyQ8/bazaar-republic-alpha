'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/app/context/AuthContext';

interface AuditData {
  balance: number;
  thresholds: {
    low_threshold: number;
    med_threshold: number;
    high_threshold: number;
  };
  signers: Array<{ key: string; weight: number }>;
  isArmed: boolean;
  isMasterRevoked: boolean;
}

interface ShieldEventItem {
  id: string;
  shieldAccountId: string;
  eventType: string;
  txHash: string | null;
  details: string | null;
  createdAt: string;
}

interface SweepItem {
  id: string;
  piAmount: number;
  txHash: string | null;
  status: string;
  createdAt: string;
}

interface TelemetryData {
  syncState: {
    totalPiEvacuated: number;
    lastLedger: number;
    activeShields: number;
    syncedAt?: string;
  };
  quarantinedNodes: Array<{
    uid: string;
    username: string | null;
    walletAddress: string | null;
    status: string;
    vaultAddress: string | null;
    isElderEligible: boolean;
    isContributorUnlocked: boolean;
  }>;
  recentSweeps: SweepItem[];
  recentEvents?: ShieldEventItem[];
}

const HORIZON_BASE = 'https://api.testnet.minepi.com';

function getHorizonTxUrl(txHash: string): string {
  return `${HORIZON_BASE}/transactions/${encodeURIComponent(txHash)}`;
}

function getEventBadgeClass(eventType: string): string {
  if (eventType === 'SSE_AUTO_SWEEP') {
    return 'bg-cyan-950 border-cyan-800 text-cyan-300';
  }
  if (eventType.startsWith('SWEEP_')) {
    return 'bg-emerald-950 border-emerald-800 text-emerald-300';
  }
  if (eventType === 'REVOKE_MASTER') {
    return 'bg-rose-950 border-rose-800 text-rose-300';
  }
  if (eventType === 'ARM_SHIELD') {
    return 'bg-amber-950 border-amber-800 text-amber-300';
  }
  return 'bg-slate-800 border-slate-700 text-slate-300';
}

function formatEventDetails(details: string | null): string {
  if (!details) return '';
  try {
    const parsed = JSON.parse(details);
    const parts: string[] = [];
    if (parsed?.amount) parts.push(`${parsed.amount} Pi`);
    if (parsed?.vault) {
      parts.push(`Vault: ${String(parsed.vault).slice(0, 8)}...${String(parsed.vault).slice(-4)}`);
    }
    if (parsed?.guardianAddress) {
      parts.push(`Guardian: ${String(parsed.guardianAddress).slice(0, 8)}...`);
    }
    if (parsed?.masterWeight !== undefined) {
      parts.push(`MasterWeight: ${parsed.masterWeight}`);
    }
    if (parsed?.ledger) parts.push(`Ledger #${parsed.ledger}`);
    return parts.length > 0 ? parts.join(' Ã¢â‚¬Â¢ ') : details;
  } catch {
    return details;
  }
}

export default function GuardianMeshPage() {
  const router = useRouter();
  const { pioneer, isFounder } = useAuth();

  const configuredFounderUid = (process.env.NEXT_PUBLIC_FOUNDER_PI_UID || '').trim();
  const isFrozen = String(pioneer?.status || '').toUpperCase() === 'FROZEN';
  const hasFounderClearance =
    !isFrozen &&
    (Boolean(isFounder) ||
      String(pioneer?.tier || '').toUpperCase() === 'BAZAAR_FOUNDER' ||
      String(pioneer?.role || '').toUpperCase().includes('FOUNDER') ||
      Boolean(
        configuredFounderUid &&
          pioneer?.uid &&
          pioneer.uid.trim() === configuredFounderUid
      ));

  // Manual Execution State
  const [compromisedSecret, setCompromisedSecret] = useState('');
  const [guardianSecret, setGuardianSecret] = useState('');
  const [vaultPublic, setVaultPublic] = useState('');
  const [revokeMaster, setRevokeMaster] = useState(true);

  const [loading, setLoading] = useState(false);
  const [audit, setAudit] = useState<AuditData | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [hashes, setHashes] = useState<string[]>([]);
  const [copiedProof, setCopiedProof] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Live Telemetry State
  const [telemetry, setTelemetry] = useState<TelemetryData | null>(null);

  const getAuthToken = (): string => {
    const ctxToken =
      typeof (pioneer as { accessToken?: unknown } | null)?.accessToken === 'string'
        ? String((pioneer as { accessToken?: string }).accessToken).trim()
        : '';
    if (ctxToken) return ctxToken;
    if (typeof window !== 'undefined') {
      return (
        window.sessionStorage.getItem('pi_oauth_access_token') ||
        window.localStorage.getItem('pi_access_token') ||
        ''
      ).trim();
    }
    return '';
  };

  const fetchTelemetry = async () => {
    try {
      const token = getAuthToken();
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch('/api/mesh/guardian', { cache: 'no-store', headers });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        setError(
          json?.error ||
            json?.message ||
            `Guardian telemetry failed (HTTP ${res.status}).`
        );
        return;
      }
      setTelemetry(json.data);
    } catch (err) {
      console.error('Failed to poll telemetry:', err);
    }
  };

  useEffect(() => {
    if (!hasFounderClearance) return;
    fetchTelemetry();
    const interval = setInterval(fetchTelemetry, 6000);
    return () => clearInterval(interval);
  }, [hasFounderClearance]);

  if (!hasFounderClearance) {
    return (
      <main className="min-h-screen bg-slate-950 text-slate-100 font-mono flex items-center justify-center p-4">
        <div className="max-w-sm w-full rounded-xl border border-amber-800/60 bg-slate-900/90 p-6 text-center space-y-4">
          <p className="text-xs font-bold uppercase tracking-widest text-amber-400">
            Founder Clearance Required
          </p>
          <p className="text-sm text-slate-400 leading-relaxed">
            Guardian Mesh recovery and telemetry controls are restricted to an authorized Bazaar Founder session.
          </p>
          <button
            type="button"
            onClick={() => router.replace('/menu')}
            className="w-full min-h-11 py-2.5 px-4 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs sm:text-sm font-bold uppercase tracking-wider shrink-0 whitespace-nowrap transition cursor-pointer"
          >
            Return to Menu
          </button>
        </div>
      </main>
    );
  }

  const handleAudit = async () => {
    setError(null);
    setLoading(true);
    try {
      const token = getAuthToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = 'Bearer ' + token;
      const res = await fetch('/api/guardian', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'AUDIT',
          compromisedSecret,
          guardianSecret,
          vaultPublic,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Audit failed');
      setAudit(data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleExecuteRecovery = async () => {
    setError(null);
    setLoading(true);
    setLogs([]);
    setHashes([]);
    setCopiedProof(false);
    try {
      const token = getAuthToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = 'Bearer ' + token;
      const res = await fetch('/api/guardian', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'EXECUTE',
          compromisedSecret,
          guardianSecret,
          vaultPublic,
          revokeMaster,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const details = data.details ? ` (${JSON.stringify(data.details)})` : '';
        throw new Error((data.error || 'Execution failed') + details);
      }
      setLogs(data.logs || []);
      setHashes(Array.isArray(data.hashes) ? data.hashes : []);
      await handleAudit();
      await fetchTelemetry();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const recentEvents = telemetry?.recentEvents || [];
  const recentSweeps = telemetry?.recentSweeps || [];

  const buildProofText = () => {
    const lines = [
      'RFC-002 GUARDIAN MESH DIGITAL PROOF',
      `Network: Pi Testnet (${HORIZON_BASE})`,
      vaultPublic ? `Vault Destination: ${vaultPublic}` : '',
      telemetry?.syncState
        ? `Relayer Height: ${telemetry.syncState.lastLedger} | Total Evacuated: ${telemetry.syncState.totalPiEvacuated} Pi | Active Shields: ${telemetry.syncState.activeShields}`
        : '',
      hashes.length > 0 ? 'Confirmed Execution Hashes:' : '',
      ...hashes.map((h, idx) => `  [${idx + 1}] ${h} -> ${getHorizonTxUrl(h)}`),
      logs.length > 0 ? 'Settlement Logs:' : '',
      ...logs.map((l) => `  - ${l}`),
    ].filter(Boolean);
    return lines.join('\n');
  };

  const handleCopyProof = async () => {
    try {
      await navigator.clipboard.writeText(buildProofText());
      setCopiedProof(true);
      setTimeout(() => setCopiedProof(false), 2500);
    } catch {
      // Ignore clipboard permission errors in restricted contexts
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 sm:p-8 font-mono">
      <div className="max-w-6xl mx-auto space-y-8">
        
        {/* Pi Testnet Sandbox Safety Banner */}
        <div className="bg-amber-950/60 border border-amber-700/80 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="text-xs sm:text-sm font-bold uppercase tracking-wider text-amber-300">
              ÃƒÂ¢Ã…Â¡Ã‚Â ÃƒÂ¯Ã‚Â¸Ã‚Â Pi Testnet Sandbox Only ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â Never Enter Mainnet Seeds or Passphrases
            </div>
            <p className="text-xs text-amber-200/80 leading-relaxed">
              This console targets <span className="font-semibold">api.testnet.minepi.com</span>. Engaging the shield permanently sets <span className="font-semibold">masterWeight: 0</span> on the target account and routes liquid Test-Pi to your specified recovery vault.
            </p>
          </div>
          <span className="shrink-0 whitespace-nowrap self-start sm:self-center px-2.5 py-1 rounded bg-amber-900/70 border border-amber-600 text-xs font-bold uppercase tracking-widest text-amber-200">
            Testnet Mode
          </span>
        </div>

        {/* Header & Status Indicator */}
        <div className="border-b border-slate-800 pb-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center space-x-3 min-w-0">
            <span className="text-3xl">ÃƒÂ°Ã…Â¸Ã¢â‚¬ÂºÃ‚Â¡ÃƒÂ¯Ã‚Â¸Ã‚Â</span>
            <div className="min-w-0">
              <h1 className="text-xl font-bold text-slate-100">RFC-002: Autonomous Guardian Mesh</h1>
              <p className="text-xs sm:text-sm text-slate-400">Autonomous Sweeper Neutralization, L2 Node Quarantine & Cold Vault Routing</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
            </span>
            <span className="text-xs text-emerald-400 font-semibold uppercase tracking-wider">
              Relayer Synchronized
            </span>
          </div>
        </div>

        {/* Global Telemetry Metrics */}
        {telemetry && (
          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 md:grid-cols-4 gap-4 tabular-nums">
            <div className="min-w-0 bg-slate-900 border border-slate-800 p-4 rounded-lg">
              <span className="text-xs text-slate-400 block mb-1 truncate">Total Evacuated</span>
              <span className="text-xl font-bold text-emerald-400 block truncate">
                {telemetry.syncState.totalPiEvacuated.toFixed(4)} Pi
              </span>
              <span className="text-xs text-slate-500 block mt-1 truncate">Cold storage balance</span>
            </div>

            <div className="min-w-0 bg-slate-900 border border-slate-800 p-4 rounded-lg">
              <span className="text-xs text-slate-400 block mb-1 truncate">Active Shields</span>
              <span className="text-xl font-bold text-sky-400 block truncate">
                {telemetry.syncState.activeShields}
              </span>
              <span className="text-xs text-slate-500 block mt-1 truncate">Neutralized L1 seeds</span>
            </div>

            <div className="min-w-0 bg-slate-900 border border-slate-800 p-4 rounded-lg">
              <span className="text-xs text-slate-400 block mb-1 truncate">Quarantined Nodes</span>
              <span className="text-xl font-bold text-amber-400 block truncate">
                {telemetry.quarantinedNodes.length}
              </span>
              <span className="text-xs text-slate-500 block mt-1 truncate">Governance stripped</span>
            </div>

            <div className="min-w-0 bg-slate-900 border border-slate-800 p-4 rounded-lg">
              <span className="text-xs text-slate-400 block mb-1 truncate">Relayer Height</span>
              <span className="text-xl font-bold text-purple-400 block truncate">
                {telemetry.syncState.lastLedger || '27961979'}
              </span>
              <span className="text-xs text-slate-500 block mt-1 truncate">Pi Testnet consensus</span>
            </div>
          </div>
        )}

        {/* Quarantined Pioneer Nodes & Escrows */}
        {telemetry && telemetry.quarantinedNodes.length > 0 && (
          <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 sm:p-6 space-y-4">
            <h2 className="text-sm font-semibold text-slate-300 uppercase tracking-wider">
              Quarantined L2 Identities & Rerouted Escrow Contracts
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="pb-2 pr-4 whitespace-nowrap">Node UID / Handle</th>
                    <th className="pb-2 pr-4 whitespace-nowrap">Status</th>
                    <th className="pb-2 pr-4 whitespace-nowrap">Compromised Key</th>
                    <th className="pb-2 pr-4 whitespace-nowrap">Vault Destination</th>
                    <th className="pb-2 whitespace-nowrap">Privileges</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {telemetry.quarantinedNodes.map((node) => (
                    <tr key={node.uid} className="hover:bg-slate-950/40">
                      <td className="py-2.5 pr-4">
                        <div className="text-slate-200 font-bold break-all">{node.uid}</div>
                        <div className="text-xs text-slate-500">{node.username || 'unnamed'}</div>
                      </td>
                      <td className="py-2.5 pr-4 whitespace-nowrap">
                        <span className="inline-block shrink-0 whitespace-nowrap bg-rose-950 border border-rose-800 text-rose-300 px-2 py-0.5 rounded text-xs">
                          {node.status}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4 text-slate-400 whitespace-nowrap">
                        {node.walletAddress ? `${node.walletAddress.slice(0, 8)}...${node.walletAddress.slice(-6)}` : 'N/A'}
                      </td>
                      <td className="py-2.5 pr-4 text-emerald-400 font-semibold whitespace-nowrap">
                        {node.vaultAddress ? `${node.vaultAddress.slice(0, 8)}...${node.vaultAddress.slice(-6)}` : 'None'}
                      </td>
                      <td className="py-2.5 text-rose-400 text-xs whitespace-nowrap">
                        Elder: {node.isElderEligible ? 'YES' : 'REVOKED'} | Contrib: {node.isContributorUnlocked ? 'YES' : 'REVOKED'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* RFC-002 Shield & Watcher Event Stream + Confirmed Sweep Proofs */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 min-w-0 bg-slate-900 border border-slate-800 rounded-lg p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-300 uppercase tracking-wider">
                  Shield & Watcher Event Stream
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Live ARM_SHIELD, SWEEP_*, REVOKE_MASTER & SSE_AUTO_SWEEP records from bzr-db
                </p>
              </div>
              <span className="text-xs text-slate-400 shrink-0 whitespace-nowrap tabular-nums">
                {recentEvents.length} event{recentEvents.length === 1 ? '' : 's'}
              </span>
            </div>

            {recentEvents.length === 0 ? (
              <div className="bg-slate-950 border border-slate-800/80 rounded p-4 text-xs text-slate-500">
                No ShieldEvent entries recorded yet. Execute a shield action or run guardian-watcher.ts to populate live events.
              </div>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {recentEvents.map((ev) => {
                  const detailSummary = formatEventDetails(ev.details);
                  return (
                    <div
                      key={ev.id}
                      className="bg-slate-950 border border-slate-800/90 rounded p-3 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`shrink-0 whitespace-nowrap px-2 py-0.5 rounded border text-xs font-bold tracking-wide ${getEventBadgeClass(
                              ev.eventType
                            )}`}
                          >
                            {ev.eventType}
                          </span>
                          {ev.txHash && (
                            <a
                              href={getHorizonTxUrl(ev.txHash)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs text-cyan-400 hover:text-cyan-300 underline font-mono break-all"
                            >
                              Tx: {ev.txHash.slice(0, 10)}...{ev.txHash.slice(-8)} ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â€
                            </a>
                          )}
                        </div>
                        {detailSummary && (
                          <div className="text-xs text-slate-400 truncate">
                            {detailSummary}
                          </div>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 shrink-0 whitespace-nowrap tabular-nums">
                        {ev.createdAt ? new Date(ev.createdAt).toLocaleString() : ''}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="min-w-0 bg-slate-900 border border-slate-800 rounded-lg p-4 sm:p-6 space-y-4">
            <div className="border-b border-slate-800 pb-3">
              <h2 className="text-sm font-semibold text-slate-300 uppercase tracking-wider">
                Confirmed Sweep Receipts
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                SHIELD_SWEEP ledger confirmations & Horizon proofs
              </p>
            </div>

            {recentSweeps.length === 0 ? (
              <div className="bg-slate-950 border border-slate-800/80 rounded p-4 text-xs text-slate-500">
                No SHIELD_SWEEP settlements recorded yet.
              </div>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {recentSweeps.map((sw) => (
                  <div
                    key={sw.id}
                    className="bg-slate-950 border border-slate-800/90 rounded p-3 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm text-emerald-400 font-bold tabular-nums">{sw.piAmount} Pi</span>
                      <span className="shrink-0 whitespace-nowrap bg-emerald-950 border border-emerald-800 text-emerald-300 px-2 py-0.5 rounded text-xs">
                        {sw.status || 'CONFIRMED'}
                      </span>
                    </div>
                    {sw.txHash ? (
                      <a
                        href={getHorizonTxUrl(sw.txHash)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block text-xs text-cyan-400 hover:text-cyan-300 underline truncate"
                      >
                        {sw.txHash} ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â€
                      </a>
                    ) : (
                      <div className="text-xs text-slate-500">No txHash recorded</div>
                    )}
                    <div className="text-xs text-slate-500 tabular-nums">
                      {sw.createdAt ? new Date(sw.createdAt).toLocaleString() : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Input Configuration & Manual Action Terminal */}
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 sm:p-6 space-y-4">
          <h2 className="text-sm font-semibold text-slate-300 uppercase tracking-wider">
            Compromised Seed Arming & Master Revocation Terminal
          </h2>

          <div className="space-y-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Compromised Testnet Secret Key (Signer)</label>
              <input
                type="password"
                value={compromisedSecret}
                onChange={(e) => setCompromisedSecret(e.target.value)}
                placeholder="S... (56-char Testnet secret key)"
                className="w-full min-h-11 bg-slate-950 border border-slate-700 rounded px-3 py-2 text-xs text-amber-300 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Guardian Secondary Signer Secret</label>
              <input
                type="password"
                value={guardianSecret}
                onChange={(e) => setGuardianSecret(e.target.value)}
                placeholder="S... (56-char isolated Guardian secret)"
                className="w-full min-h-11 bg-slate-950 border border-slate-700 rounded px-3 py-2 text-xs text-cyan-300 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Cold Recovery Vault Public Key</label>
              <input
                type="text"
                value={vaultPublic}
                onChange={(e) => setVaultPublic(e.target.value)}
                placeholder="G... (56-char destination Testnet public key)"
                className="w-full min-h-11 bg-slate-950 border border-slate-700 rounded px-3 py-2 text-xs text-emerald-300 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="pt-1 flex items-center gap-2 min-h-10">
            <input
              type="checkbox"
              id="revokeMaster"
              checked={revokeMaster}
              onChange={(e) => setRevokeMaster(e.target.checked)}
              className="w-4 h-4 shrink-0 rounded bg-slate-950 border-slate-700 text-rose-600 focus:ring-0"
            />
            <label htmlFor="revokeMaster" className="text-xs text-rose-400 font-medium leading-snug">
              Neutralize Master Key Permanently (Set masterWeight: 0, Guardian Weight: 1)
            </label>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <button
              type="button"
              onClick={handleAudit}
              disabled={loading || !compromisedSecret}
              className="flex-1 min-h-11 bg-slate-800 hover:bg-slate-700 text-slate-200 py-2.5 px-4 rounded text-xs sm:text-sm font-semibold shrink-0 whitespace-nowrap transition disabled:opacity-50 cursor-pointer"
            >
              Run Telemetry Audit
            </button>
            <button
              type="button"
              onClick={handleExecuteRecovery}
              disabled={loading || !compromisedSecret || !guardianSecret || !vaultPublic}
              className="flex-1 min-h-11 bg-rose-900 hover:bg-rose-800 text-rose-100 py-2.5 px-4 rounded text-xs sm:text-sm font-semibold shrink-0 whitespace-nowrap transition disabled:opacity-50 cursor-pointer"
            >
              {loading ? 'Processing...' : 'Engage Shield & Neutralize Master'}
            </button>
          </div>
        </div>

        {/* Audit Status Display */}
        {audit && (
          <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 sm:p-6 space-y-4">
            <h2 className="text-sm font-semibold text-slate-300 uppercase tracking-wider">Target Account On-Chain State</h2>
            <div className="grid grid-cols-1 min-[420px]:grid-cols-2 md:grid-cols-4 gap-4 tabular-nums">
              <div className="min-w-0 bg-slate-950 p-3 rounded border border-slate-800">
                <span className="text-xs text-slate-400 block truncate">Balance</span>
                <span className="text-base font-bold text-slate-100 block truncate">{audit.balance} Pi</span>
              </div>
              <div className="min-w-0 bg-slate-950 p-3 rounded border border-slate-800">
                <span className="text-xs text-slate-400 block truncate">Shield Status</span>
                <span className={`text-base font-bold block truncate ${audit.isArmed ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {audit.isArmed ? 'ARMED (2-of-2)' : 'UNARMED'}
                </span>
              </div>
              <div className="min-w-0 bg-slate-950 p-3 rounded border border-slate-800">
                <span className="text-xs text-slate-400 block truncate">Thresholds</span>
                <span className="text-sm font-bold text-slate-200 block truncate">
                  {audit.thresholds.low_threshold}/{audit.thresholds.med_threshold}/{audit.thresholds.high_threshold}
                </span>
              </div>
              <div className="min-w-0 bg-slate-950 p-3 rounded border border-slate-800">
                <span className="text-xs text-slate-400 block truncate">Master Key State</span>
                <span className={`text-base font-bold block truncate ${audit.isMasterRevoked ? 'text-rose-400' : 'text-slate-200'}`}>
                  {audit.isMasterRevoked ? 'REVOKED (0)' : 'ACTIVE (1)'}
                </span>
              </div>
            </div>

            <div className="mt-3">
              <span className="text-xs text-slate-400 block mb-2">Registered On-Chain Signers</span>
              <div className="space-y-1">
                {audit.signers.map((s, idx) => (
                  <div key={idx} className="text-xs bg-slate-950 p-2.5 rounded flex items-center justify-between gap-2 border border-slate-800/80 min-w-0">
                    <span className="text-slate-300 min-w-0 truncate">{s.key}</span>
                    <span className="text-slate-400 font-bold shrink-0 whitespace-nowrap tabular-nums">Weight: {s.weight}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Execution Log Console & Digital Proof Receipt */}
        {(logs.length > 0 || hashes.length > 0 || error) && (
          <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 sm:p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-300 uppercase tracking-wider">
                Settlement Stream & Digital Proof
              </h2>
              <button
                type="button"
                onClick={handleCopyProof}
                className="min-h-10 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-cyan-300 px-3 py-1.5 rounded text-xs font-semibold shrink-0 whitespace-nowrap cursor-pointer"
              >
                {copiedProof ? 'Copied Proof ÃƒÂ¢Ã…â€œÃ¢â‚¬Å“' : 'Copy Digital Proof'}
              </button>
            </div>

            {hashes.length > 0 && (
              <div className="bg-slate-950 rounded p-3 border border-emerald-900/60 space-y-1.5 text-xs">
                <div className="text-xs font-semibold text-emerald-400 uppercase tracking-wider">
                  Confirmed On-Chain Transaction Hashes
                </div>
                {hashes.map((h, i) => (
                  <div key={h} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs tabular-nums">
                    <span className="text-slate-300 min-w-0 break-all">
                      #{i + 1}: {h}
                    </span>
                    <a
                      href={getHorizonTxUrl(h)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-cyan-400 hover:text-cyan-300 underline shrink-0 whitespace-nowrap"
                    >
                      Verify on Horizon ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â€
                    </a>
                  </div>
                ))}
              </div>
            )}

            <div className="bg-slate-950 rounded p-4 font-mono text-xs space-y-1.5 max-h-60 overflow-y-auto border border-slate-800">
              {logs.map((log, index) => (
                <div key={index} className="text-slate-300 break-all leading-relaxed">{log}</div>
              ))}
              {error && <div className="text-rose-400 font-semibold mt-2 wrap-break-word">Error: {error}</div>}
            </div>
          </div>
        )}

      </div>
    </div>
  );
}