'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import {
  Cpu,
  ShieldCheck,
  ArrowLeft,
  RefreshCw,
  Power,
  Terminal,
  Lock,
  Wifi,
  AlertTriangle,
  Server,
  Crown,
  BadgeCheck,
  Clock,
  PauseCircle,
  PackageCheck,
  Scale,
  Store,
  ExternalLink,
  CheckCircle2,
  MessageSquare,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useNodeHeartbeat } from '@/hooks/useNodeHeartbeat';
import {
  buildBearerAuthHeaders,
  sanitizeClientBearerToken,
} from '@/lib/auth/client-token';
import {
  resolveSettlementDisclosure,
  type SellerDeliveryInfo,
  type SellerDisputeResponseInfo,
  type SettlementModeValue,
} from '@/lib/escrow/settlementDisplay';

interface SellerEscrowOrder {
  id: string;
  escrowId: string;
  consumer: string;
  provider: string;
  amount: number;
  status: string;
  txid?: string | null;
  paymentId?: string | null;
  sorobanTxHash?: string | null;
  serviceDescription?: string;
  createdAt?: string;
  disputeStatus?: string;
  consumerClaim?: string;
  votesForConsumer?: number;
  votesForMerchant?: number;
  sellerDelivery?: SellerDeliveryInfo | null;
  sellerDisputeResponse?: SellerDisputeResponseInfo | null;
  settlementMode?: SettlementModeValue | null;
  a2uPaymentId?: string | null;
  a2uTxid?: string | null;
}

interface HealthNodeIdentity {
  nodeId: string | null;
  soloHostId: string | null;
  nodeLabel: string | null;
  nodeTier: string | null;
  bindingVerified: boolean;
  operator: string;
  operatorSource: string | null;
  userId: string | null;
  paymentEligible: boolean;
  paymentEligibilityReason: string | null;
  runtimeType: string;
  isSoloHost: boolean;
}

interface FleetNodeRecord {
  nodeId: string;
  soloHostId: string;
  nodeLabel: string | null;
  nodeTier: string;
  bindingStatus: string;
  bindingVerified: boolean;
  operator: string;
  operatorSource: string;
  userId: string | null;
  paymentEligible: boolean;
  paymentEligibilityReason: string | null;
  status: string;
  uptimeShield: number;
  trustScore: number;
  lastHeartbeat: string | null;
  isOnline: boolean;
  runtime?: string;
  activePeers?: number;
  protocol?: string;
}

interface FleetSummary {
  totalNodes: number;
  onlineNodes: number;
  commandCenters: number;
  payoutEligibleNodes: number;
}

interface FleetApiResponse {
  success: boolean;
  timestamp?: string;
  onlineWindowSeconds?: number;
  summary?: FleetSummary;
  totalNodes?: number;
  onlineNodes?: number;
  commandCenters?: number;
  payoutEligibleNodes?: number;
  fleet?: FleetNodeRecord[];
  error?: string;
}

const TARGET_UPTIME_SHIELD = 92.0;

function cleanNodeToken(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || /^UNASSIGNED(?:[-_\s:].*)?$/i.test(trimmed)) return null;
  return trimmed;
}

function formatHeartbeatRelative(iso: string | null): string {
  if (!iso) return 'Never';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return 'Unknown';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(iso).toLocaleDateString();
}

export default function MeshNodePage() {
  const { pioneer, accessToken, isHydrated } = useAuth();

  const [healthIdentity, setHealthIdentity] = useState<HealthNodeIdentity | null>(
    null
  );
  const [healthHydrated, setHealthHydrated] = useState<boolean>(false);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [fleetNodes, setFleetNodes] = useState<FleetNodeRecord[]>([]);
  const [fleetSummary, setFleetSummary] = useState<FleetSummary>({
    totalNodes: 0,
    onlineNodes: 0,
    commandCenters: 0,
    payoutEligibleNodes: 0,
  });
  const [fleetLoading, setFleetLoading] = useState<boolean>(true);
  const [fleetError, setFleetError] = useState<string | null>(null);
  const [fleetUpdatedAt, setFleetUpdatedAt] = useState<string | null>(null);

  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [p2pLatency, setP2pLatency] = useState<number>(18);
  const [isTogglingPower, setIsTogglingPower] = useState<boolean>(false);

  const [escrowOrders, setEscrowOrders] = useState<SellerEscrowOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState<boolean>(true);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [orderNotice, setOrderNotice] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [activeDeliverEscrowId, setActiveDeliverEscrowId] = useState<
    string | null
  >(null);
  const [deliveryNoteInput, setDeliveryNoteInput] = useState<string>('');
  const [activeDisputeEscrowId, setActiveDisputeEscrowId] = useState<
    string | null
  >(null);
  const [disputeResponseInput, setDisputeResponseInput] = useState<string>('');
  const [disputeEvidenceInput, setDisputeEvidenceInput] = useState<string>('');
  const [orderActionBusyId, setOrderActionBusyId] = useState<string | null>(
    null
  );

  const [logs, setLogs] = useState<string[]>([
    '[INIT] SoloHost Seller & Fulfillment Node Engine initialized (Protocol v30).',
    '[SYNC] Connected to Bazaar Republic Escrow & Fleet Registry.',
    '[ESCROW] Native Pi (PI) settlement monitor ready.',
  ]);

  const appendLog = useCallback((message: string) => {
    const timestamp = new Date().toISOString().split('T')[1].slice(0, 8);
    setLogs((prev) => [`[${timestamp}] ${message}`, ...prev.slice(0, 49)]);
  }, []);

  // 1. Hydrate local node identity dynamically from /api/health (no hardcoded host overrides)
  const fetchLocalHealth = useCallback(async () => {
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        setHealthError(`Health lookup failed (${res.status})`);
        return;
      }

      const resolvedSoloHostId =
        cleanNodeToken(data?.identity?.soloHostId) ||
        cleanNodeToken(data?.node?.soloHostId) ||
        cleanNodeToken(data?.identity?.nodeId) ||
        cleanNodeToken(data?.node?.nodeId);
      const resolvedNodeId =
        cleanNodeToken(data?.identity?.nodeId) ||
        cleanNodeToken(data?.node?.nodeId) ||
        resolvedSoloHostId;
      const resolvedLabel =
        cleanNodeToken(data?.identity?.nodeLabel) ||
        cleanNodeToken(data?.node?.nodeLabel) ||
        resolvedNodeId;

      setHealthIdentity({
        nodeId: resolvedNodeId,
        soloHostId: resolvedSoloHostId,
        nodeLabel: resolvedLabel,
        nodeTier:
          data?.identity?.nodeTier ?? data?.node?.nodeTier ?? null,
        bindingVerified: Boolean(
          data?.identity?.bindingVerified ?? data?.node?.bindingVerified
        ),
        operator:
          data?.identity?.operator ?? data?.node?.operator ?? 'UNASSIGNED',
        operatorSource:
          data?.identity?.operatorSource ?? data?.node?.operatorSource ?? null,
        userId: data?.identity?.userId ?? data?.node?.userId ?? null,
        paymentEligible: Boolean(
          data?.paymentEligible ??
            data?.identity?.paymentEligible ??
            data?.node?.paymentEligible
        ),
        paymentEligibilityReason:
          data?.paymentEligibilityReason ??
          data?.identity?.paymentEligibilityReason ??
          null,
        runtimeType:
          typeof data?.runtimeType === 'string' && data.runtimeType.trim()
            ? data.runtimeType.trim()
            : 'SOLOHOST',
        isSoloHost: Boolean(data?.isSoloHost),
      });
      setHealthError(null);
    } catch (err: unknown) {
      setHealthError(
        err instanceof Error ? err.message : 'Unable to hydrate /api/health'
      );
    } finally {
      setHealthHydrated(true);
    }
  }, []);

  // 2. Fetch Central SoloHost Fleet snapshot from GET /api/node/fleet
  const fetchFleet = useCallback(async () => {
    setFleetLoading(true);
    try {
      const res = await fetch('/api/node/fleet', { cache: 'no-store' });
      const data = (await res.json().catch(() => null)) as FleetApiResponse | null;
      if (!res.ok || !data?.success) {
        setFleetError(data?.error || `Fleet read error (HTTP ${res.status})`);
        return;
      }

      const nodes = Array.isArray(data.fleet) ? data.fleet : [];
      setFleetNodes(nodes);
      setFleetSummary({
        totalNodes: data.summary?.totalNodes ?? data.totalNodes ?? nodes.length,
        onlineNodes:
          data.summary?.onlineNodes ??
          data.onlineNodes ??
          nodes.filter((n) => n.isOnline).length,
        commandCenters:
          data.summary?.commandCenters ??
          data.commandCenters ??
          nodes.filter((n) => n.nodeTier === 'COMMAND_CENTER').length,
        payoutEligibleNodes:
          data.summary?.payoutEligibleNodes ??
          data.payoutEligibleNodes ??
          nodes.filter((n) => n.paymentEligible).length,
      });
      setFleetUpdatedAt(data.timestamp || new Date().toISOString());
      setFleetError(null);
    } catch (err: unknown) {
      setFleetError(
        err instanceof Error ? err.message : 'Unable to reach /api/node/fleet'
      );
    } finally {
      setFleetLoading(false);
    }
  }, []);

  const fetchEscrowOrders = useCallback(async () => {
    setOrdersLoading(true);
    setOrdersError(null);
    try {
      const res = await fetch('/api/escrow/list', { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setEscrowOrders([]);
        if (res.status === 401) {
          setOrdersError(
            'Sign in with your Pioneer or SoloHost Merchant session to view live fulfillment escrows.'
          );
        } else {
          setOrdersError(data?.error || `Escrow queue read error (HTTP ${res.status})`);
        }
        return;
      }
      setEscrowOrders(Array.isArray(data.escrows) ? data.escrows : []);
    } catch (err: unknown) {
      setOrdersError(
        err instanceof Error ? err.message : 'Unable to reach /api/escrow/list'
      );
    } finally {
      setOrdersLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchLocalHealth();
    void fetchFleet();
    void fetchEscrowOrders();
    const fleetInterval = setInterval(() => {
      void fetchFleet();
      void fetchEscrowOrders();
    }, 60_000);
    return () => clearInterval(fleetInterval);
  }, [fetchLocalHealth, fetchFleet, fetchEscrowOrders]);

  const authenticatedUid = useMemo(() => {
    if (isHydrated && pioneer?.isAuthenticated && pioneer?.uid) {
      return pioneer.uid;
    }
    return undefined;
  }, [isHydrated, pioneer?.isAuthenticated, pioneer?.uid]);

  // 3. Attach unified 60-second Protocol 30 heartbeat hook
  const heartbeat = useNodeHeartbeat({
    uid: authenticatedUid,
    nodeId: healthIdentity?.nodeId ?? undefined,
    soloHostId: healthIdentity?.soloHostId ?? undefined,
    nodeLabel: healthIdentity?.nodeLabel ?? undefined,
    role:
      healthIdentity?.nodeTier === 'COMMAND_CENTER'
        ? 'COMMAND_CENTER'
        : 'SOLOHOST_OPERATOR',
    runtime: healthIdentity?.runtimeType || 'SOLOHOST',
    protocolVersion: '30',
    uptimeShield: 92.4,
    intervalMs: 60_000,
    enabled: isOnline && healthHydrated,
  });

  // Refresh central fleet snapshot whenever a local heartbeat lands
  useEffect(() => {
    if (!heartbeat.lastHeartbeat) return;
    const displayId =
      heartbeat.nodeId || healthIdentity?.nodeId || 'local-node';
    appendLog(
      `[HEARTBEAT v${heartbeat.protocolVersion}] ${displayId} · status=${heartbeat.status} · shield=${heartbeat.uptimeShield.toFixed(1)}% · source=${heartbeat.operatorSource || 'UNRESOLVED'} · payout=${heartbeat.paymentEligible ? 'ELIGIBLE' : 'GATED'}`
    );
    void fetchFleet();
  }, [
    appendLog,
    fetchFleet,
    healthIdentity?.nodeId,
    heartbeat.lastHeartbeat,
    heartbeat.nodeId,
    heartbeat.operatorSource,
    heartbeat.paymentEligible,
    heartbeat.protocolVersion,
    heartbeat.status,
    heartbeat.uptimeShield,
  ]);

  useEffect(() => {
    if (!heartbeat.error && !heartbeat.warning) return;
    appendLog(
      `[${heartbeat.sanctioned ? '403 SANCTION' : 'WARN'}] ${heartbeat.error || heartbeat.warning}`
    );
  }, [appendLog, heartbeat.error, heartbeat.sanctioned, heartbeat.warning]);

  useEffect(() => {
    if (!isOnline) return;

    const interval = setInterval(() => {
      setP2pLatency(15 + Math.floor(Math.random() * 8));
    }, 4000);

    return () => clearInterval(interval);
  }, [isOnline]);

  const buildSellerHeaders = useCallback(() => {
    const token =
      sanitizeClientBearerToken(accessToken) ||
      sanitizeClientBearerToken(pioneer?.accessToken) ||
      '';
    const headers = buildBearerAuthHeaders(token, {
      'Content-Type': 'application/json',
    });
    const uid = (pioneer?.uid || '').trim();
    if (uid) headers['x-pioneer-uid'] = uid;
    return headers;
  }, [accessToken, pioneer?.accessToken, pioneer?.uid]);

  const handleMarkOrderDelivered = async (escrowId: string) => {
    if (orderActionBusyId) return;
    setOrderActionBusyId(escrowId);
    setOrderNotice(null);
    try {
      const res = await fetch('/api/escrow/deliver', {
        method: 'POST',
        credentials: 'include',
        headers: buildSellerHeaders(),
        body: JSON.stringify({
          escrowId,
          deliveryNote: deliveryNoteInput.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setOrderNotice({
          tone: 'err',
          text:
            data?.error ||
            `Failed to mark ${escrowId} delivered (HTTP ${res.status}).`,
        });
        return;
      }
      setActiveDeliverEscrowId(null);
      setDeliveryNoteInput('');
      setOrderNotice({
        tone: 'ok',
        text: `Marked ${escrowId} delivered. Buyer can now confirm receipt & release Pi.`,
      });
      appendLog(`[FULFILL] Marked escrow ${escrowId} DELIVERED (awaiting Buyer release).`);
      await fetchEscrowOrders();
    } catch (err: unknown) {
      setOrderNotice({
        tone: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Network error while recording Seller delivery.',
      });
    } finally {
      setOrderActionBusyId(null);
    }
  };

  const handleSubmitDisputeResponse = async (escrowId: string) => {
    if (orderActionBusyId) return;
    const responseText = disputeResponseInput.trim();
    if (!responseText) {
      setOrderNotice({
        tone: 'err',
        text: 'Enter your Seller fulfillment response before submitting.',
      });
      return;
    }
    setOrderActionBusyId(escrowId);
    setOrderNotice(null);
    try {
      const res = await fetch('/api/escrow/dispute/respond', {
        method: 'POST',
        credentials: 'include',
        headers: buildSellerHeaders(),
        body: JSON.stringify({
          escrowId,
          response: responseText,
          evidenceRef: disputeEvidenceInput.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setOrderNotice({
          tone: 'err',
          text:
            data?.error ||
            `Failed to submit Seller dispute response (HTTP ${res.status}).`,
        });
        return;
      }
      setActiveDisputeEscrowId(null);
      setDisputeResponseInput('');
      setDisputeEvidenceInput('');
      setOrderNotice({
        tone: 'ok',
        text: `Seller dispute response recorded for ${escrowId} (visible to Buyer & 5-Elder panel).`,
      });
      appendLog(`[DISPUTE] Recorded Seller response for ${escrowId}.`);
      await fetchEscrowOrders();
    } catch (err: unknown) {
      setOrderNotice({
        tone: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Network error while submitting Seller dispute response.',
      });
    } finally {
      setOrderActionBusyId(null);
    }
  };

  const handleToggleNode = async () => {
    if (isTogglingPower) return;
    const nextState = !isOnline;
    setIsTogglingPower(true);

    setIsOnline(nextState);
    setIsTogglingPower(false);
    appendLog(`Node power state toggled to: ${nextState ? 'ONLINE' : 'OFFLINE'}`);

    if (nextState) {
      await heartbeat.triggerPulse();
    }
  };

  const fulfillmentSummary = useMemo(() => {
    let lockedCount = 0;
    let disputedCount = 0;
    let settledCount = 0;
    let lockedPi = 0;
    let settledPi = 0;

    for (const order of escrowOrders) {
      const st = String(order.status || '').toUpperCase();
      const amt = Number(order.amount || 0);
      if (st === 'LOCKED' || st === 'PENDING_RELEASE' || st === 'PENDING_ONCHAIN') {
        lockedCount += 1;
        lockedPi += amt;
      } else if (st === 'DISPUTED') {
        disputedCount += 1;
      } else if (st === 'RELEASED' || st === 'REFUNDED') {
        settledCount += 1;
        if (st === 'RELEASED') settledPi += amt;
      }
    }

    return { lockedCount, disputedCount, settledCount, lockedPi, settledPi };
  }, [escrowOrders]);

  const localNodeId = heartbeat.nodeId || healthIdentity?.nodeId || null;
  const localSoloHostId =
    heartbeat.soloHostId || healthIdentity?.soloHostId || localNodeId;
  const localNodeLabel =
    heartbeat.nodeLabel ||
    healthIdentity?.nodeLabel ||
    localNodeId ||
    (healthHydrated ? 'Unregistered Local Host' : 'Hydrating from /api/health...');
  const localNodeTier =
    heartbeat.nodeTier || healthIdentity?.nodeTier || 'SOLOHOST';
  const localOperator =
    heartbeat.operator || healthIdentity?.operator || 'UNASSIGNED';
  const localOperatorSource =
    heartbeat.operatorSource || healthIdentity?.operatorSource || 'UNASSIGNED';
  const localUserId = heartbeat.userId || healthIdentity?.userId || null;
  const localPaymentEligible = heartbeat.lastHeartbeat
    ? heartbeat.paymentEligible
    : Boolean(healthIdentity?.paymentEligible);
  const localPaymentReason = heartbeat.lastHeartbeat
    ? heartbeat.paymentEligibilityReason
    : healthIdentity?.paymentEligibilityReason ?? null;

  const effectiveShield =
    typeof heartbeat.uptimeShield === 'number' &&
    Number.isFinite(heartbeat.uptimeShield)
      ? heartbeat.uptimeShield
      : 92.4;
  const shieldHealthy = effectiveShield >= TARGET_UPTIME_SHIELD;

  return (
    <div className="w-full min-w-0 max-w-2xl mx-auto px-3 sm:px-4 py-3 pb-[calc(6rem+env(safe-area-inset-bottom))] space-y-4 text-slate-100 overflow-x-hidden">
      <header className="flex items-center justify-between gap-2 pt-0.5">
        <Link
          href="/mesh"
          className="shrink-0 whitespace-nowrap min-h-10 px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-xl text-slate-300 hover:text-slate-100 hover:border-slate-700 transition-colors duration-150 inline-flex items-center gap-1.5 text-xs font-mono"
        >
          <ArrowLeft size={15} className="shrink-0" />
          <span>Hub</span>
        </Link>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="hidden min-[360px]:inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-900 border border-slate-800 text-xs font-mono text-slate-400 shrink-0 whitespace-nowrap tabular-nums">
            <Clock size={12} className="text-cyan-400 shrink-0" />
            <span>v{heartbeat.protocolVersion} · 60s</span>
          </span>
          <button
            type="button"
            onClick={() => {
              void heartbeat.triggerPulse();
              void fetchFleet();
            }}
            disabled={heartbeat.isPulsing}
            className="shrink-0 whitespace-nowrap min-h-10 px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-xl text-cyan-300 hover:text-cyan-200 hover:border-slate-700 transition-colors duration-150 inline-flex items-center gap-1.5 text-xs font-mono disabled:opacity-50 cursor-pointer"
            title="Send Protocol 30 Heartbeat Pulse Now"
          >
            <RefreshCw
              size={14}
              className={`shrink-0 ${
                heartbeat.isPulsing
                  ? 'animate-spin motion-reduce:animate-none'
                  : ''
              }`}
            />
            <span>{heartbeat.isPulsing ? 'Pulsing' : 'Pulse'}</span>
          </button>
        </div>
      </header>

      {(heartbeat.sanctioned || heartbeat.isPaused) && (
        <div
          role="alert"
          className="p-3 rounded-2xl bg-rose-950/50 border border-rose-800/80 text-rose-200 font-mono text-xs flex items-start gap-2"
        >
          <PauseCircle size={16} className="text-rose-400 shrink-0 mt-0.5" />
          <div className="min-w-0 space-y-0.5">
            <span className="font-semibold text-xs sm:text-sm block">
              Heartbeat Paused (HTTP 403 Sanctioned / Quarantined)
            </span>
            <span className="block break-words text-xs text-rose-200/90">
              {heartbeat.error ||
                'Automatic 60s heartbeat polling has backed off cleanly pending remediation.'}
            </span>
          </div>
        </div>
      )}

      {!heartbeat.sanctioned && (heartbeat.error || heartbeat.warning || healthError) && (
        <div
          role="status"
          className="p-3 rounded-2xl bg-amber-950/40 border border-amber-800/70 text-amber-200 font-mono text-xs flex items-start gap-2"
        >
          <AlertTriangle size={15} className="text-amber-400 shrink-0 mt-0.5" />
          <span className="min-w-0 break-words">
            {heartbeat.error || heartbeat.warning || healthError}
          </span>
        </div>
      )}

      {/* SoloHost Seller & Online Pi Escrow Fulfillment Role Banner */}
      <section className="rounded-2xl border border-emerald-800/60 bg-emerald-950/20 p-3.5 sm:p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-emerald-300">
            <Store size={14} className="shrink-0" />
            <span>SoloHost Node · Online Pi Escrow Fulfillment</span>
          </div>
          <span className="shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md border border-emerald-800/70 bg-emerald-950/60 font-mono text-xs font-semibold text-emerald-200">
            Native Pi (PI) Settlement
          </span>
        </div>
        <p className="text-xs text-slate-300 leading-relaxed">
          Operate your self-hosted SoloHost node to fulfill online Buyer Pi Browser orders, mark LOCKED escrows delivered, respond to disputes, or switch to Counter POS for in-store counter sales.
        </p>
        <div className="flex flex-wrap gap-2 font-mono text-xs pt-0.5">
          <Link
            href="/pos/orders"
            className="min-h-10 px-3 py-1.5 rounded-xl border border-emerald-800/70 bg-slate-950 text-emerald-300 hover:border-emerald-600 inline-flex items-center gap-1.5"
          >
            <PackageCheck size={13} />
            <span>Counter POS Orders</span>
          </Link>
          <Link
            href="/pos"
            className="min-h-10 px-3 py-1.5 rounded-xl border border-slate-800 bg-slate-950 text-slate-200 hover:border-slate-700 inline-flex items-center gap-1.5"
          >
            <Store size={13} />
            <span>POS Register</span>
          </Link>
          <Link
            href="/dashboard/marketplace"
            className="min-h-10 px-3 py-1.5 rounded-xl border border-slate-800 bg-slate-950 text-cyan-300 hover:border-cyan-700 inline-flex items-center gap-1.5"
          >
            <span>Manage Seller Listings</span>
          </Link>
        </div>
      </section>

      {/* Local Hydrated SoloHost Node Card */}
      <section
        aria-label="Local Node Identity and Heartbeat"
        className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3.5"
      >
        <div className="flex justify-between items-start gap-2.5">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h1 className="text-base font-semibold text-slate-50 flex items-center gap-1.5 tracking-tight min-w-0">
                <Cpu size={16} className="text-emerald-400 shrink-0" />
                <span className="truncate">{localNodeLabel}</span>
              </h1>
              <span
                className={`shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md border font-mono text-xs font-semibold inline-flex items-center gap-1 ${
                  localNodeTier === 'COMMAND_CENTER'
                    ? 'bg-amber-950/60 border-amber-700/80 text-amber-300'
                    : 'bg-cyan-950/60 border-cyan-800/80 text-cyan-300'
                }`}
              >
                {localNodeTier === 'COMMAND_CENTER' && (
                  <Crown size={12} className="shrink-0" />
                )}
                <span>{localNodeTier}</span>
              </span>
            </div>

            <p className="text-xs text-cyan-300 font-mono min-w-0 break-all">
              Host ID:{' '}
              <span className="text-slate-100">
                {localSoloHostId || 'Resolving...'}
              </span>
            </p>

            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span
                className={`shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md border font-mono text-xs font-semibold ${
                  localOperatorSource === 'CENTRAL_NODE_REGISTRY'
                    ? 'bg-emerald-950/60 border-emerald-700/80 text-emerald-300'
                    : 'bg-slate-950 border-slate-700 text-slate-300'
                }`}
              >
                {localOperatorSource}
              </span>
              <span
                title={localPaymentReason || undefined}
                className={`shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md border font-mono text-xs font-semibold inline-flex items-center gap-1 ${
                  localPaymentEligible
                    ? 'bg-emerald-950/60 border-emerald-700/80 text-emerald-300'
                    : 'bg-slate-950 border-slate-700 text-slate-400'
                }`}
              >
                <BadgeCheck size={12} className="shrink-0" />
                <span>
                  {localPaymentEligible ? 'PAYMENT ELIGIBLE' : 'PAYOUT GATED'}
                </span>
              </span>
            </div>

            <p className="text-xs text-slate-400 font-mono min-w-0 break-all">
              Operator:{' '}
              <span className="text-slate-200">{localOperator}</span>
              {localUserId ? (
                <>
                  {' '}
                  · <span className="text-cyan-300">{localUserId}</span>
                </>
              ) : null}
            </p>

            <p className="text-xs text-slate-500 font-mono truncate tabular-nums">
              Last Pulse:{' '}
              {heartbeat.lastHeartbeat
                ? `${new Date(heartbeat.lastHeartbeat).toLocaleTimeString()} (${formatHeartbeatRelative(heartbeat.lastHeartbeat)})`
                : heartbeat.isPaused
                ? 'Paused (403)'
                : 'Awaiting initial ping'}
            </p>
          </div>

          <button
            type="button"
            onClick={handleToggleNode}
            disabled={isTogglingPower}
            aria-label={isOnline ? 'Turn Node Offline' : 'Turn Node Online'}
            className={`shrink-0 min-h-11 min-w-11 p-2.5 rounded-xl border transition-colors duration-150 flex items-center justify-center cursor-pointer ${
              isOnline
                ? 'bg-emerald-950/60 border-emerald-700/70 text-emerald-300 hover:bg-emerald-900/60'
                : 'bg-rose-950/60 border-rose-800/70 text-rose-300 hover:bg-rose-900/60'
            }`}
          >
            {isTogglingPower ? (
              <RefreshCw
                size={18}
                className="animate-spin motion-reduce:animate-none"
              />
            ) : (
              <Power size={18} />
            )}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 p-3 bg-slate-950 rounded-xl border border-slate-800 font-mono text-xs tabular-nums">
          <div className="min-w-0">
            <span className="text-xs text-slate-400 uppercase block truncate">
              Node State
            </span>
            <span
              className={`font-semibold text-sm flex items-center gap-1.5 mt-0.5 truncate ${
                heartbeat.sanctioned
                  ? 'text-rose-300'
                  : isOnline
                  ? 'text-emerald-300'
                  : 'text-rose-300'
              }`}
            >
              <span
                aria-hidden="true"
                className={`w-2 h-2 shrink-0 rounded-full ${
                  heartbeat.sanctioned
                    ? 'bg-rose-400'
                    : isOnline
                    ? 'bg-emerald-400'
                    : 'bg-rose-400'
                }`}
              />
              <span className="truncate">
                {heartbeat.status !== 'STANDBY'
                  ? heartbeat.status
                  : isOnline
                  ? 'ONLINE'
                  : 'OFFLINE'}
              </span>
            </span>
          </div>

          <div className="min-w-0">
            <span className="text-xs text-slate-400 uppercase block truncate">
              P2P Latency
            </span>
            <span className="font-semibold text-cyan-300 text-sm flex items-center gap-1 mt-0.5 truncate">
              <Wifi size={13} className="shrink-0" />
              <span>{isOnline ? `${p2pLatency}ms` : '--'}</span>
            </span>
          </div>

          <div className="min-w-0 col-span-2 sm:col-span-1">
            <span className="text-xs text-slate-400 uppercase block truncate">
              92% Shield
            </span>
            <span
              className={`font-semibold text-sm flex items-center gap-1 mt-0.5 truncate ${
                shieldHealthy ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              <ShieldCheck size={13} className="shrink-0" />
              <span>{effectiveShield.toFixed(1)}%</span>
            </span>
          </div>
        </div>
      </section>

      {/* Command Center Central SoloHost Fleet View (384x854 S23 Ultra Safe) */}
      <section
        aria-label="Central SoloHost Fleet"
        className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
          <div className="min-w-0">
            <h2 className="text-xs font-mono font-semibold text-slate-100 uppercase tracking-wider flex items-center gap-1.5 min-w-0">
              <Server size={14} className="text-amber-400 shrink-0" />
              <span className="truncate">Central SoloHost Fleet</span>
            </h2>
            <p className="text-xs font-mono text-slate-400 truncate mt-0.5 tabular-nums">
              bzr-db Registry · Online ≤180s
              {fleetUpdatedAt
                ? ` · Synced ${new Date(fleetUpdatedAt).toLocaleTimeString()}`
                : ''}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void fetchFleet()}
            disabled={fleetLoading}
            className="shrink-0 whitespace-nowrap min-h-10 px-3 py-1.5 rounded-lg border border-slate-800 bg-slate-950 text-xs font-mono text-cyan-300 hover:border-slate-700 hover:text-cyan-200 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw
              size={13}
              className={`shrink-0 ${
                fleetLoading ? 'animate-spin motion-reduce:animate-none' : ''
              }`}
            />
            <span>Refresh</span>
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums">
          <div className="min-w-0 bg-slate-950 border border-slate-800 rounded-xl p-2.5">
            <span className="text-xs text-slate-400 uppercase block truncate">
              Total Nodes
            </span>
            <span className="text-base font-semibold text-slate-100 block mt-0.5">
              {fleetSummary.totalNodes}
            </span>
          </div>
          <div className="min-w-0 bg-slate-950 border border-slate-800 rounded-xl p-2.5">
            <span className="text-xs text-slate-400 uppercase block truncate">
              Online
            </span>
            <span className="text-base font-semibold text-emerald-300 block mt-0.5">
              {fleetSummary.onlineNodes}
            </span>
          </div>
          <div className="min-w-0 bg-slate-950 border border-slate-800 rounded-xl p-2.5">
            <span className="text-xs text-slate-400 uppercase block truncate">
              Cmd Centers
            </span>
            <span className="text-base font-semibold text-amber-300 block mt-0.5">
              {fleetSummary.commandCenters}
            </span>
          </div>
          <div className="min-w-0 bg-slate-950 border border-slate-800 rounded-xl p-2.5">
            <span className="text-xs text-slate-400 uppercase block truncate">
              Payout Ready
            </span>
            <span className="text-base font-semibold text-cyan-300 block mt-0.5">
              {fleetSummary.payoutEligibleNodes}
            </span>
          </div>
        </div>

        {fleetError && (
          <div className="p-2.5 rounded-xl bg-rose-950/40 border border-rose-800/70 text-rose-200 font-mono text-xs break-words">
            {fleetError}
          </div>
        )}

        {fleetLoading && fleetNodes.length === 0 ? (
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-center font-mono text-xs text-slate-400">
            Loading central SoloHost fleet registry...
          </div>
        ) : fleetNodes.length === 0 ? (
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-center font-mono text-xs text-slate-400">
            No registered SoloHost nodes found in central registry.
          </div>
        ) : (
          <div className="space-y-2.5">
            {fleetNodes.map((node) => {
              const isLocal =
                Boolean(localNodeId) &&
                (node.nodeId === localNodeId ||
                  node.soloHostId === localSoloHostId);
              const isCmdCenter = node.nodeTier === 'COMMAND_CENTER';
              const nodeShieldOk = node.uptimeShield >= TARGET_UPTIME_SHIELD;

              return (
                <article
                  key={node.nodeId}
                  className={`rounded-xl border p-3 space-y-2.5 font-mono text-xs ${
                    isCmdCenter
                      ? 'bg-slate-950 border-amber-800/60'
                      : 'bg-slate-950 border-slate-800'
                  }`}
                >
                  {/* Node Identity & Tier Header */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className={`w-2 h-2 shrink-0 rounded-full ${
                            node.isOnline ? 'bg-emerald-400' : 'bg-slate-600'
                          }`}
                        />
                        <span className="text-sm font-semibold text-slate-100 break-all">
                          {node.nodeId}
                        </span>
                        {isLocal && (
                          <span className="shrink-0 whitespace-nowrap px-1.5 py-0.5 rounded bg-cyan-950/70 border border-cyan-800/70 text-xs text-cyan-300 font-semibold">
                            THIS HOST
                          </span>
                        )}
                      </div>
                      {node.nodeLabel && node.nodeLabel !== node.nodeId && (
                        <p className="text-xs text-slate-400 truncate">
                          {node.nodeLabel}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md border text-xs font-semibold inline-flex items-center gap-1 ${
                          isCmdCenter
                            ? 'bg-amber-950/70 border-amber-700/80 text-amber-300'
                            : 'bg-cyan-950/60 border-cyan-800/70 text-cyan-300'
                        }`}
                      >
                        {isCmdCenter && <Crown size={12} className="shrink-0" />}
                        <span>{node.nodeTier}</span>
                      </span>
                      <span
                        className={`text-xs font-semibold whitespace-nowrap ${
                          node.isOnline ? 'text-emerald-300' : 'text-slate-500'
                        }`}
                      >
                        {node.isOnline ? 'ONLINE' : 'OFFLINE'} · {node.status}
                      </span>
                    </div>
                  </div>

                  {/* Authoritative Badges: CENTRAL_NODE_REGISTRY + paymentEligible + binding */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md border text-xs font-semibold ${
                        node.operatorSource === 'CENTRAL_NODE_REGISTRY'
                          ? 'bg-emerald-950/60 border-emerald-800/80 text-emerald-300'
                          : 'bg-slate-900 border-slate-700 text-slate-400'
                      }`}
                    >
                      {node.operatorSource}
                    </span>

                    <span
                      title={node.paymentEligibilityReason || undefined}
                      className={`shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md border text-xs font-semibold inline-flex items-center gap-1 ${
                        node.paymentEligible
                          ? 'bg-emerald-950/60 border-emerald-700/80 text-emerald-300'
                          : 'bg-amber-950/40 border-amber-800/60 text-amber-300'
                      }`}
                    >
                      <BadgeCheck size={12} className="shrink-0" />
                      <span>
                        {node.paymentEligible
                          ? 'paymentEligible: true'
                          : 'paymentEligible: false'}
                      </span>
                    </span>

                    <span className="shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md border border-slate-800 bg-slate-900 text-xs text-slate-300">
                      {node.bindingVerified
                        ? `VERIFIED · ${node.bindingStatus}`
                        : node.bindingStatus}
                    </span>
                  </div>

                  {/* Operator & Canonical BZR-USR-... ID */}
                  <div className="rounded-lg bg-slate-900/80 border border-slate-800/80 px-2.5 py-2 space-y-0.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="text-slate-400 shrink-0">Operator</span>
                      <span className="min-w-0 text-slate-100 font-semibold break-all text-right">
                        {node.operator}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="text-slate-400 shrink-0">Operator ID</span>
                      <span className="min-w-0 text-cyan-300 break-all text-right">
                        {node.userId || 'UNBOUND'}
                      </span>
                    </div>
                  </div>

                  {/* 92% Uptime Shield, Trust & Last Heartbeat */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 tabular-nums">
                    <div className="min-w-0 rounded-lg bg-slate-900/60 border border-slate-800/80 p-2">
                      <span className="text-xs text-slate-400 uppercase block truncate">
                        92% Shield
                      </span>
                      <span
                        className={`text-sm font-semibold flex items-center gap-1 mt-0.5 truncate ${
                          nodeShieldOk ? 'text-emerald-300' : 'text-amber-300'
                        }`}
                      >
                        <ShieldCheck size={13} className="shrink-0" />
                        <span>{node.uptimeShield.toFixed(1)}%</span>
                      </span>
                      <span className="text-xs text-slate-500 block truncate">
                        {nodeShieldOk ? 'LOCKED ≥92%' : 'BELOW 92%'}
                      </span>
                    </div>

                    <div className="min-w-0 rounded-lg bg-slate-900/60 border border-slate-800/80 p-2">
                      <span className="text-xs text-slate-400 uppercase block truncate">
                        Trust Score
                      </span>
                      <span className="text-sm font-semibold text-cyan-300 block mt-0.5 truncate">
                        {node.trustScore.toFixed(1)}
                      </span>
                      <span className="text-xs text-slate-500 block truncate">
                        Proto v{node.protocol || '30'}
                      </span>
                    </div>

                    <div className="min-w-0 col-span-2 sm:col-span-1 rounded-lg bg-slate-900/60 border border-slate-800/80 p-2">
                      <span className="text-xs text-slate-400 uppercase block truncate">
                        Heartbeat
                      </span>
                      <span className="text-sm font-semibold text-slate-200 block mt-0.5 truncate">
                        {formatHeartbeatRelative(node.lastHeartbeat)}
                      </span>
                      <span className="text-xs text-slate-500 block truncate">
                        {node.lastHeartbeat
                          ? new Date(node.lastHeartbeat).toLocaleTimeString()
                          : 'No pulse'}
                      </span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Online Pi Escrow Fulfillment Queue (Live Native Pi Escrows) */}
      <section
        aria-label="Online Pi Escrow Fulfillment Queue"
        className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3"
      >
        <div className="flex flex-wrap justify-between items-center gap-2 border-b border-slate-800 pb-2.5">
          <div className="min-w-0">
            <h2 className="text-xs font-mono font-semibold text-slate-100 uppercase tracking-wider flex items-center gap-1.5 min-w-0">
              <PackageCheck size={15} className="text-emerald-400 shrink-0" />
              <span className="truncate">Online Pi Escrow Fulfillment Queue</span>
            </h2>
            <p className="text-xs font-mono text-slate-400 mt-0.5">
              Incoming Pi Browser orders · Mark LOCKED orders delivered or respond to disputes
            </p>
          </div>
          <button
            type="button"
            onClick={() => void fetchEscrowOrders()}
            disabled={ordersLoading}
            className="shrink-0 whitespace-nowrap min-h-10 px-3 py-1.5 rounded-lg border border-slate-800 bg-slate-950 text-xs font-mono text-cyan-300 hover:border-slate-700 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw
              size={13}
              className={`shrink-0 ${
                ordersLoading ? 'animate-spin motion-reduce:animate-none' : ''
              }`}
            />
            <span>Sync Orders</span>
          </button>
        </div>

        {/* Native Pi Fulfillment KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums">
          <div className="min-w-0 bg-slate-950 border border-amber-800/50 rounded-xl p-2.5">
            <span className="text-xs text-slate-400 uppercase block truncate">
              Locked (To Fulfill)
            </span>
            <span className="text-base font-semibold text-amber-300 block mt-0.5">
              {fulfillmentSummary.lockedCount}
            </span>
            <span className="text-xs text-slate-500 block truncate">
              {fulfillmentSummary.lockedPi.toFixed(2)} PI
            </span>
          </div>
          <div className="min-w-0 bg-slate-950 border border-rose-800/50 rounded-xl p-2.5">
            <span className="text-xs text-slate-400 uppercase block truncate">
              Disputed
            </span>
            <span className="text-base font-semibold text-rose-300 block mt-0.5">
              {fulfillmentSummary.disputedCount}
            </span>
            <span className="text-xs text-slate-500 block truncate">
              5-Elder Panel
            </span>
          </div>
          <div className="min-w-0 bg-slate-950 border border-emerald-800/50 rounded-xl p-2.5">
            <span className="text-xs text-slate-400 uppercase block truncate">
              Settled
            </span>
            <span className="text-base font-semibold text-emerald-300 block mt-0.5">
              {fulfillmentSummary.settledCount}
            </span>
            <span className="text-xs text-slate-500 block truncate">
              {fulfillmentSummary.settledPi.toFixed(2)} PI Paid
            </span>
          </div>
          <div className="min-w-0 bg-slate-950 border border-slate-800 rounded-xl p-2.5">
            <span className="text-xs text-slate-400 uppercase block truncate">
              Node Trust
            </span>
            <span className="text-base font-semibold text-cyan-300 block mt-0.5">
              {heartbeat.trustScore}
            </span>
            <span className="text-xs text-slate-500 block truncate">
              Shield {effectiveShield.toFixed(1)}%
            </span>
          </div>
        </div>

        {ordersError && (
          <div className="p-2.5 rounded-xl bg-amber-950/35 border border-amber-800/70 text-amber-200 font-mono text-xs break-words">
            {ordersError}
          </div>
        )}

        {orderNotice && (
          <div
            role="status"
            className={`p-2.5 rounded-xl border font-mono text-xs break-words ${
              orderNotice.tone === 'ok'
                ? 'bg-emerald-950/35 border-emerald-800/70 text-emerald-200'
                : 'bg-rose-950/40 border-rose-800/70 text-rose-200'
            }`}
          >
            {orderNotice.text}
          </div>
        )}

        {ordersLoading && escrowOrders.length === 0 ? (
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-center font-mono text-xs text-slate-400">
            Loading live Seller fulfillment escrows...
          </div>
        ) : escrowOrders.length === 0 ? (
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-center text-xs text-slate-400 space-y-2">
            <p>
              No Buyer Pi escrows are queued on this node yet. Buyers place native Pi orders from Pi Browser Marketplace and confirm delivery once fulfilled.
            </p>
            <Link
              href="/mesh/escrow"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 text-cyan-300 font-mono text-xs hover:border-cyan-600"
            >
              <Lock size={12} />
              <span>Open Escrow Vault Ledger</span>
            </Link>
          </div>
        ) : (
          <div className="space-y-2.5 font-mono text-xs">
            {escrowOrders.slice(0, 10).map((order) => {
              const st = String(order.status || 'LOCKED').toUpperCase();
              const isLockedOrder =
                st === 'LOCKED' || st === 'PENDING_RELEASE';
              const isDisputedOrder = st === 'DISPUTED';
              const isSettledOrder = st === 'RELEASED' || st === 'REFUNDED';
              const isBusy = orderActionBusyId === order.escrowId;
              const isDeliverOpen = activeDeliverEscrowId === order.escrowId;
              const isDisputeOpen = activeDisputeEscrowId === order.escrowId;
              const settlementDisclosure = isSettledOrder
                ? resolveSettlementDisclosure({
                    settlementMode: order.settlementMode,
                    sorobanTxHash: order.sorobanTxHash,
                    isRefund: st === 'REFUNDED',
                  })
                : null;
              const badgeClass =
                st === 'RELEASED'
                  ? 'bg-emerald-950/60 border-emerald-800/70 text-emerald-300'
                  : st === 'DISPUTED'
                  ? 'bg-rose-950/60 border-rose-800/70 text-rose-300'
                  : st === 'REFUNDED'
                  ? 'bg-cyan-950/60 border-cyan-800/70 text-cyan-300'
                  : 'bg-amber-950/60 border-amber-800/70 text-amber-300';

              return (
                <div
                  key={order.id || order.escrowId}
                  className="bg-slate-950 p-3 rounded-xl border border-slate-800 space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold text-slate-100 break-all">
                          {order.escrowId}
                        </span>
                        <span
                          className={`shrink-0 whitespace-nowrap px-1.5 py-0.5 rounded border text-[11px] font-semibold ${badgeClass}`}
                        >
                          {st}
                        </span>
                        {order.sellerDelivery?.delivered && isLockedOrder && (
                          <span className="shrink-0 whitespace-nowrap px-1.5 py-0.5 rounded border border-cyan-700/80 bg-cyan-950/60 text-cyan-200 text-[10px] font-semibold inline-flex items-center gap-1">
                            <CheckCircle2 size={11} className="shrink-0" />
                            <span>DELIVERED</span>
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-sans text-slate-300 truncate max-w-[320px]">
                        {order.serviceDescription || 'Marketplace Pi Escrow Order'}
                      </p>
                      <div className="text-xs text-slate-500">
                        Buyer: <span className="text-slate-300">{order.consumer.slice(0, 12)}</span>
                        {order.txid ? ` · Pi TX: ${order.txid.slice(0, 10)}...` : ''}
                      </div>
                    </div>

                    <div className="text-right shrink-0 tabular-nums space-y-1">
                      <span className="text-sm text-amber-300 font-semibold block whitespace-nowrap">
                        {Number(order.amount || 0).toFixed(2)} PI
                      </span>
                      <div className="flex items-center justify-end gap-1.5">
                        <Link
                          href={`/orders/${encodeURIComponent(order.escrowId)}`}
                          className="px-2 py-1 rounded-lg border border-slate-700 bg-slate-900 hover:border-cyan-600 text-cyan-300 text-[11px] inline-flex items-center gap-1"
                        >
                          <span>Order</span>
                          <ExternalLink size={11} />
                        </Link>
                        {isDisputedOrder && (
                          <Link
                            href="/mesh/escrow"
                            className="px-2 py-1 rounded-lg border border-rose-800/70 bg-rose-950/40 hover:bg-rose-900/50 text-rose-200 text-[11px] inline-flex items-center gap-1"
                          >
                            <Scale size={11} />
                            <span>Vault</span>
                          </Link>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Seller Delivery Status & Action for LOCKED Orders */}
                  {isLockedOrder && (
                    <div className="pt-2 border-t border-slate-800/80 space-y-2">
                      {order.sellerDelivery?.delivered ? (
                        <div className="rounded-lg border border-cyan-800/60 bg-cyan-950/25 px-2.5 py-2 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-cyan-200 font-semibold">
                            <span className="inline-flex items-center gap-1">
                              <PackageCheck size={12} className="shrink-0 text-cyan-300" />
                              <span>Delivered · Awaiting Buyer Confirmation</span>
                            </span>
                            <span className="text-slate-400 font-normal tabular-nums">
                              {new Date(order.sellerDelivery.deliveredAt).toLocaleString([], {
                                dateStyle: 'short',
                                timeStyle: 'short',
                              })}
                            </span>
                          </div>
                          {order.sellerDelivery.note && (
                            <p className="font-sans text-xs text-slate-200 break-words">
                              Note: &ldquo;{order.sellerDelivery.note}&rdquo;
                            </p>
                          )}
                        </div>
                      ) : null}

                      {!isDeliverOpen ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setActiveDisputeEscrowId(null);
                            setActiveDeliverEscrowId(order.escrowId);
                            setDeliveryNoteInput(order.sellerDelivery?.note || '');
                          }}
                          className={`w-full min-h-10 px-3 py-2 rounded-xl font-mono text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 ${
                            order.sellerDelivery?.delivered
                              ? 'border border-slate-700 bg-slate-900 hover:border-cyan-600 text-cyan-200'
                              : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                          }`}
                        >
                          <PackageCheck size={14} className="shrink-0" />
                          <span>
                            {order.sellerDelivery?.delivered
                              ? 'Update Delivery Note'
                              : 'Mark Delivered / Fulfilled'}
                          </span>
                        </button>
                      ) : (
                        <div className="rounded-xl border border-emerald-800/70 bg-slate-900 p-2.5 space-y-2">
                          <label className="block text-[11px] font-semibold text-emerald-300">
                            Optional Delivery / Handoff Note
                          </label>
                          <input
                            type="text"
                            value={deliveryNoteInput}
                            onChange={(e) => setDeliveryNoteInput(e.target.value)}
                            disabled={isBusy}
                            maxLength={280}
                            placeholder="Tracking #, handoff details, or fulfillment confirmation..."
                            className="w-full min-h-10 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 font-sans text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setActiveDeliverEscrowId(null);
                                setDeliveryNoteInput('');
                              }}
                              className="min-h-10 rounded-lg border border-slate-700 bg-slate-950 text-slate-300 text-xs font-semibold cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleMarkOrderDelivered(order.escrowId)}
                              className="min-h-10 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {isBusy ? 'Saving...' : 'Confirm Delivered'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Seller Dispute View & Response Form for DISPUTED Orders */}
                  {isDisputedOrder && (
                    <div className="pt-2 border-t border-rose-900/50 space-y-2">
                      <div className="rounded-lg border border-rose-800/60 bg-rose-950/25 p-2.5 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                          <span className="font-semibold text-rose-300 uppercase">
                            Dispute · {order.disputeStatus || 'VOTING'}
                          </span>
                          <span className="text-slate-300 tabular-nums">
                            Buyer {order.votesForConsumer ?? 0} · Seller {order.votesForMerchant ?? 0}
                          </span>
                        </div>
                        {order.consumerClaim && (
                          <p className="font-sans text-xs text-slate-200 break-words">
                            Buyer claim: &ldquo;{order.consumerClaim}&rdquo;
                          </p>
                        )}
                      </div>

                      {order.sellerDisputeResponse && (
                        <div className="rounded-lg border border-cyan-800/60 bg-cyan-950/20 p-2.5 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-cyan-200 font-semibold">
                            <span className="inline-flex items-center gap-1">
                              <MessageSquare size={12} className="shrink-0" />
                              <span>Seller Response Submitted</span>
                            </span>
                            <span className="text-slate-400 font-normal tabular-nums">
                              {new Date(order.sellerDisputeResponse.respondedAt).toLocaleString([], {
                                dateStyle: 'short',
                                timeStyle: 'short',
                              })}
                            </span>
                          </div>
                          <p className="font-sans text-xs text-slate-200 break-words">
                            {order.sellerDisputeResponse.response}
                          </p>
                          {order.sellerDisputeResponse.evidenceRef && (
                            <p className="text-[11px] text-cyan-300 break-all">
                              Evidence Ref: {order.sellerDisputeResponse.evidenceRef}
                            </p>
                          )}
                        </div>
                      )}

                      {!isDisputeOpen ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setActiveDeliverEscrowId(null);
                            setActiveDisputeEscrowId(order.escrowId);
                            setDisputeResponseInput(
                              order.sellerDisputeResponse?.response || ''
                            );
                            setDisputeEvidenceInput(
                              order.sellerDisputeResponse?.evidenceRef || ''
                            );
                          }}
                          className="w-full min-h-10 px-3 py-2 rounded-xl border border-rose-700/80 bg-rose-950/40 hover:bg-rose-900/50 text-rose-100 font-mono text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <MessageSquare size={13} className="shrink-0" />
                          <span>
                            {order.sellerDisputeResponse
                              ? 'Update Seller Dispute Response'
                              : 'Respond to Dispute'}
                          </span>
                        </button>
                      ) : (
                        <div className="rounded-xl border border-rose-800/70 bg-slate-900 p-2.5 space-y-2">
                          <label className="block text-[11px] font-semibold text-rose-200">
                            Seller Response for Buyer &amp; 5-Elder Panel
                          </label>
                          <textarea
                            rows={2}
                            value={disputeResponseInput}
                            onChange={(e) => setDisputeResponseInput(e.target.value)}
                            disabled={isBusy}
                            maxLength={500}
                            placeholder="Explain fulfillment status, delivery proof, or resolution offer..."
                            className="w-full rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 font-sans text-xs text-slate-100 placeholder:text-slate-500 focus:border-rose-500 focus:outline-none"
                          />
                          <input
                            type="text"
                            value={disputeEvidenceInput}
                            onChange={(e) => setDisputeEvidenceInput(e.target.value)}
                            disabled={isBusy}
                            maxLength={200}
                            placeholder="Optional evidence ref (receipt #, tracking #, hash)..."
                            className="w-full min-h-10 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 font-sans text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setActiveDisputeEscrowId(null);
                                setDisputeResponseInput('');
                                setDisputeEvidenceInput('');
                              }}
                              className="min-h-10 rounded-lg border border-slate-700 bg-slate-950 text-slate-300 text-xs font-semibold cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSubmitDisputeResponse(order.escrowId)}
                              className="min-h-10 rounded-lg bg-rose-500 hover:bg-rose-400 text-slate-950 text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {isBusy ? 'Submitting...' : 'Submit Response'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Transparent Settlement Mode Disclosure for Settled Orders */}
                  {isSettledOrder && settlementDisclosure && (
                    <div className="pt-2 border-t border-slate-800/80 space-y-1 text-[11px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-slate-400 font-sans">
                          {settlementDisclosure.detail}
                        </span>
                        <span
                          className={`shrink-0 whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                            settlementDisclosure.tone === 'emerald'
                              ? 'border-emerald-700/80 bg-emerald-950/70 text-emerald-200'
                              : 'border-amber-700/80 bg-amber-950/70 text-amber-200'
                          }`}
                        >
                          {settlementDisclosure.badge}
                        </span>
                      </div>
                      {order.a2uTxid && (
                        <div className="font-mono text-[11px] text-emerald-300 break-all">
                          A2U TXID: {order.a2uTxid}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* DePIN Node Terminal */}
      <section className="bg-slate-950 border border-slate-800 rounded-2xl p-3.5 font-mono text-xs space-y-2">
        <div className="flex justify-between items-center gap-2 pb-2 border-b border-slate-800 text-slate-400">
          <span className="flex items-center gap-1.5 font-semibold text-slate-300 min-w-0 truncate">
            <Terminal size={13} className="text-emerald-400 shrink-0" />
            <span className="truncate">DePIN NODE TERMINAL</span>
          </span>
          <button
            type="button"
            onClick={() => setLogs(['[RESET] Terminal output cleared.'])}
            className="shrink-0 whitespace-nowrap min-h-10 px-3 py-1.5 rounded-lg border border-slate-800 bg-slate-900 text-xs text-slate-300 hover:text-slate-100 hover:border-slate-700 transition-colors duration-150 cursor-pointer"
          >
            Clear
          </button>
        </div>

        <div className="space-y-1 max-h-48 overflow-y-auto overscroll-contain pr-1">
          {logs.map((line, idx) => (
            <div
              key={idx}
              className="text-slate-300 leading-relaxed break-all text-xs"
            >
              {line}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
