'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import {
  Repeat,
  ArrowUpDown,
  Settings,
  Coins,
  RefreshCw,
  Lock,
  ShieldCheck,
  ArrowLeft,
  CheckCircle2,
  PieChart,
  Sparkles,
  Globe,
  AlertTriangle,
} from 'lucide-react';
import {
  BPS_DENOMINATOR,
  computeMeltExit,
  computeSwapAndFeeSplit,
  format7Decimals,
  parseDecimalTo7Decimals,
  SWAP_FEE_BPS,
  SwapDirection,
} from '@/app/lib/economics/liquidityPoolMath';

interface PoolSnapshot {
  poolId: string;
  status: 'ACTIVE' | 'PAUSED' | 'CAP_REACHED';
  totalStakedPiStroops: string;
  totalStakedPiFormatted: string;
  remainingGlobalCapPiStroops: string;
  remainingGlobalCapPiFormatted: string;
  activeMbzrIssuedSubunits: string;
  activeMbzrIssuedFormatted: string;
  polReservePiFormatted: string;
  polReserveMbzrFormatted: string;
  collateralRatioBps: string;
  collateralRatioPct: string;
  currentEpochNumber: number;
}

interface SwapApiResponse {
  success: boolean;
  error?: string;
  swapTxHash?: string;
  direction?: SwapDirection;
  grossInputUnits?: string;
  grossInputFormatted?: string;
  feeInputUnits?: string;
  netInputUnits?: string;
  netOutputUnits?: string;
  netOutputFormatted?: string;
  feeSplit?: {
    feeMbzrSubunits: string;
    stakerShare70MbzrSubunits: string;
    polShare30MbzrSubunits: string;
  };
  feeAccrual?: {
    recorded: boolean;
    duplicate: boolean;
    epochNumber: number;
    addedMbzrSubunits: string;
  };
  pioneerBalances?: {
    uid: string;
    mbzrBalance: number;
    mbzrBalanceSubunits: string;
    mbzrBalanceFormatted: string;
    dormancyPiBalance: number;
    mintedPiTotal: number;
    stakedPi: number;
  };
}

export default function MeshSwapPage() {
  const { pioneer, isHydrated } = useAuth();
  const activeUid = useMemo(() => {
    if (!isHydrated || !pioneer?.isAuthenticated || !pioneer?.uid) return null;
    return String(pioneer.uid).trim();
  }, [isHydrated, pioneer?.isAuthenticated, pioneer?.uid]);

  // Network Environment State
  const [network, setNetwork] = useState<'TESTNET' | 'MAINNET'>('TESTNET');

  // Dynamic Token Symbols & Styling
  const isTestnet = network === 'TESTNET';
  const piSymbol = isTestnet ? 'Test-Pi' : 'Pi';
  const mbzrSymbol = 'mBZR';

  // Live Pool Telemetry from GET /api/staking/pool
  const [poolSnapshot, setPoolSnapshot] = useState<PoolSnapshot | null>(null);
  const [isLoadingPool, setIsLoadingPool] = useState<boolean>(true);

  // Swap State (default 1 Test-Pi = 1,000 mBZR exact peg mode on Testnet)
  const [payAmount, setPayAmount] = useState<string>('1');
  const [swapDirection, setSwapDirection] = useState<SwapDirection>('PI_TO_MBZR');
  const [exactPegMode, setExactPegMode] = useState<boolean>(true);
  const [slippageBps, setSlippageBps] = useState<bigint>(50n); // 0.50% default tolerance
  const [showSettings, setShowSettings] = useState<boolean>(false);

  // Execution & Feedback State
  const [isSwapping, setIsSwapping] = useState<boolean>(false);
  const [txSuccess, setTxSuccess] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastTxHash, setLastTxHash] = useState<string>('');
  const [lastEpochRecorded, setLastEpochRecorded] = useState<number | null>(null);

  // Live Pioneer Balances synced from bzr-db (/api/passport)
  const [isLoadingBalances, setIsLoadingBalances] = useState<boolean>(false);
  const [userBalances, setUserBalances] = useState<{
    piStroops: bigint;
    mbzrSubunits: bigint;
  }>({
    piStroops: 0n,
    mbzrSubunits: 0n,
  });

  const fetchPioneerBalances = useCallback(async () => {
    if (!activeUid) {
      setUserBalances({ piStroops: 0n, mbzrSubunits: 0n });
      return;
    }

    setIsLoadingBalances(true);
    try {
      const res = await fetch(
        `/api/passport?uid=${encodeURIComponent(activeUid)}`,
        { cache: 'no-store' }
      );
      if (!res.ok) return;
      const data = await res.json();
      const node = data?.pioneer;
      if (!node) return;

      const mbzrSubunits =
        typeof node.mbzrBalanceSubunits === 'string' &&
        /^\d+$/.test(node.mbzrBalanceSubunits)
          ? BigInt(node.mbzrBalanceSubunits)
          : parseDecimalTo7Decimals(Number(node.mbzrBalance ?? 0).toFixed(7));
      const piStroops = parseDecimalTo7Decimals(
        Number(node.dormancyPiBalance ?? 0).toFixed(7)
      );

      setUserBalances({
        piStroops: piStroops < 0n ? 0n : piStroops,
        mbzrSubunits: mbzrSubunits < 0n ? 0n : mbzrSubunits,
      });
    } catch (err) {
      console.error('[MeshSwapPage] Failed to load Pioneer balances:', err);
    } finally {
      setIsLoadingBalances(false);
    }
  }, [activeUid]);

  const fetchPoolSnapshot = useCallback(async () => {
    setIsLoadingPool(true);
    try {
      const res = await fetch('/api/staking/pool', { cache: 'no-store' });
      const data = await res.json();
      if (data?.success && data?.pool) {
        setPoolSnapshot(data.pool as PoolSnapshot);
      }
    } catch (err) {
      console.error('[MeshSwapPage] Failed to load pool snapshot:', err);
    } finally {
      setIsLoadingPool(false);
    }
  }, []);

  useEffect(() => {
    fetchPoolSnapshot();
  }, [fetchPoolSnapshot]);

  useEffect(() => {
    void fetchPioneerBalances();
  }, [fetchPioneerBalances]);

  // Dynamic Font Sizer to prevent mobile UI overlaps
  const getFontSizeClass = (valStr: string) => {
    if (valStr.length > 14) return 'text-xs sm:text-sm';
    if (valStr.length > 10) return 'text-sm sm:text-base';
    if (valStr.length > 6) return 'text-base sm:text-xl';
    return 'text-xl sm:text-2xl';
  };

  // Parse decimal input safely to 7-decimal BigInt stroops/subunits
  const parsedInput = useMemo(() => {
    const trimmed = payAmount.trim();
    if (!trimmed) {
      return { units: 0n, invalid: false };
    }
    try {
      const units = parseDecimalTo7Decimals(trimmed);
      if (units < 0n) return { units: 0n, invalid: true };
      return { units, invalid: false };
    } catch {
      return { units: 0n, invalid: true };
    }
  }, [payAmount]);

  const grossInputUnits = parsedInput.units;
  const activeBalanceUnits =
    swapDirection === 'PI_TO_MBZR' ? userBalances.piStroops : userBalances.mbzrSubunits;
  // Never allow mBZR -> Pi swaps to overdraw the Pioneer's live bzr-db mBZR balance
  const exceedsBalance =
    swapDirection === 'MBZR_TO_PI' && grossInputUnits > userBalances.mbzrSubunits;

  // Exact BigInt swap & 70/30 fee split calculation from liquidityPoolMath.ts
  const effectiveRebateBps = exactPegMode ? BPS_DENOMINATOR : 0n;
  const swapQuote = useMemo(() => {
    return computeSwapAndFeeSplit(
      grossInputUnits,
      swapDirection,
      effectiveRebateBps,
      SWAP_FEE_BPS
    );
  }, [grossInputUnits, swapDirection, effectiveRebateBps]);

  // L1 Melt Exit preview when converting mBZR -> Pi (0.50% L1 exit tariff)
  const meltPreview = useMemo(() => {
    if (swapDirection !== 'MBZR_TO_PI' || grossInputUnits <= 0n) return null;
    return computeMeltExit(grossInputUnits);
  }, [swapDirection, grossInputUnits]);

  const minimumReceivedUnits = useMemo(() => {
    if (swapQuote.netOutputUnits <= 0n) return 0n;
    return (swapQuote.netOutputUnits * (BPS_DENOMINATOR - slippageBps)) / BPS_DENOMINATOR;
  }, [swapQuote.netOutputUnits, slippageBps]);

  const formattedReceive = format7Decimals(swapQuote.netOutputUnits);
  const collateralRatioBps = poolSnapshot ? BigInt(poolSnapshot.collateralRatioBps || '10000') : 10_000n;
  const isCollateralHealthy = collateralRatioBps >= BPS_DENOMINATOR;
  const isPoolPaused = poolSnapshot?.status === 'PAUSED';

  // Handle Token Direction Switch
  const handleSwitchDirection = () => {
    setSwapDirection((prev) => (prev === 'PI_TO_MBZR' ? 'MBZR_TO_PI' : 'PI_TO_MBZR'));
    setPayAmount(swapDirection === 'PI_TO_MBZR' ? '1000' : '1');
    setErrorMsg(null);
    setTxSuccess(false);
  };

  // Execute Swap via POST /api/swap (persists balance updates cleanly in bzr-db)
  const handleExecuteSwap = async () => {
    if (isSwapping || parsedInput.invalid || grossInputUnits <= 0n) return;

    if (!activeUid) {
      setErrorMsg('Please sign in with Pi first to persist your swap balances.');
      return;
    }

    if (isPoolPaused) {
      setErrorMsg('Liquidity pool is currently PAUSED.');
      return;
    }

    if (swapDirection === 'PI_TO_MBZR' && !isCollateralHealthy) {
      setErrorMsg('Collateralization ratio below 1.00x circuit breaker; mint swaps temporarily halted.');
      return;
    }

    if (exceedsBalance) {
      setErrorMsg(
        `Insufficient ${mbzrSymbol} balance. Available: ${format7Decimals(userBalances.mbzrSubunits)} ${mbzrSymbol}.`
      );
      return;
    }

    setIsSwapping(true);
    setTxSuccess(false);
    setErrorMsg(null);

    try {
      const response = await fetch('/api/swap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          direction: swapDirection,
          amountUnits: grossInputUnits.toString(),
          pioneerUid: activeUid,
          exactPeg: exactPegMode,
          ...(exactPegMode ? { rebateBps: BPS_DENOMINATOR.toString() } : {}),
        }),
      });

      const data = (await response.json()) as SwapApiResponse;
      if (!response.ok || !data.success) {
        throw new Error(data.error || 'Swap execution failed.');
      }

      if (data.pioneerBalances) {
        setUserBalances({
          piStroops: parseDecimalTo7Decimals(
            Number(data.pioneerBalances.dormancyPiBalance ?? 0).toFixed(7)
          ),
          mbzrSubunits: BigInt(data.pioneerBalances.mbzrBalanceSubunits || '0'),
        });
      } else {
        await fetchPioneerBalances();
      }

      setLastTxHash(data.swapTxHash || '');
      setLastEpochRecorded(
        data.feeAccrual?.recorded
          ? data.feeAccrual.epochNumber
          : null
      );
      setTxSuccess(true);
      await Promise.all([fetchPoolSnapshot(), fetchPioneerBalances()]);
    } catch (err: unknown) {
      console.error(err);
      setErrorMsg(err instanceof Error ? err.message : 'Swap execution failed.');
    } finally {
      setIsSwapping(false);
    }
  };

  const slippagePctDisplay = (Number(slippageBps) / 100).toFixed(2);

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100 p-3 sm:p-6 font-sans pb-[calc(7.5rem+env(safe-area-inset-bottom))] overflow-x-hidden">
      <div className="max-w-md mx-auto space-y-4 w-full">
        {/* TOP NAVIGATION / HEADER */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <Link
            href="/mesh"
            className="shrink-0 whitespace-nowrap min-h-10 px-3 py-1.5 bg-neutral-900 border border-neutral-800 rounded-xl text-neutral-400 hover:text-white transition inline-flex items-center gap-1.5 text-xs font-mono"
          >
            <ArrowLeft size={16} className="shrink-0" />
            <span>Hub</span>
          </Link>

          <div className="flex items-center gap-2 shrink-0">
            {/* NETWORK TOGGLE PILL */}
            <div className="flex items-center p-0.5 bg-neutral-900 border border-neutral-800 rounded-xl font-mono text-xs shrink-0">
              <button
                type="button"
                onClick={() => setNetwork('TESTNET')}
                className={`min-h-10 px-2.5 py-1.5 rounded-lg transition-all font-bold shrink-0 whitespace-nowrap cursor-pointer ${
                  isTestnet
                    ? 'bg-amber-950 text-amber-400 border border-amber-800/80 shadow-xs'
                    : 'text-neutral-500 hover:text-neutral-300'
                }`}
              >
                TESTNET
              </button>
              <button
                type="button"
                onClick={() => setNetwork('MAINNET')}
                className={`min-h-10 px-2.5 py-1.5 rounded-lg transition-all font-bold shrink-0 whitespace-nowrap cursor-pointer ${
                  !isTestnet
                    ? 'bg-emerald-950 text-emerald-400 border border-emerald-800/80 shadow-xs'
                    : 'text-neutral-500 hover:text-neutral-300'
                }`}
              >
                MAINNET
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowSettings(!showSettings)}
              aria-label="Toggle Swap Settings"
              className={`min-h-10 min-w-10 inline-flex items-center justify-center rounded-xl border shrink-0 transition cursor-pointer ${
                showSettings
                  ? 'bg-cyan-950 border-cyan-700 text-cyan-400'
                  : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white'
              }`}
            >
              <Settings size={18} />
            </button>
          </div>
        </div>

        {/* SLIPPAGE & ENVIRONMENT SETTINGS */}
        {showSettings && (
          <div className="bg-neutral-900/90 border border-neutral-800 p-3.5 rounded-2xl space-y-3 font-mono text-xs animate-in fade-in">
            <div className="flex justify-between items-center gap-2 text-neutral-400">
              <span className="flex items-center gap-1.5 min-w-0 truncate">
                <Globe size={14} className="text-cyan-400 shrink-0" />
                <span className="truncate">Active Network</span>
              </span>
              <span
                className={`shrink-0 whitespace-nowrap font-bold px-2 py-0.5 rounded text-xs ${
                  isTestnet
                    ? 'bg-amber-950 text-amber-400 border border-amber-800'
                    : 'bg-emerald-950 text-emerald-400 border border-emerald-800'
                }`}
              >
                {network}
              </span>
            </div>

            <div className="flex justify-between items-center gap-2 text-neutral-400 border-t border-neutral-800/80 pt-2">
              <span className="truncate">Min. Received Tolerance</span>
              <span className="text-cyan-400 font-bold tabular-nums shrink-0 whitespace-nowrap">{slippagePctDisplay}%</span>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {[
                { label: '0.1%', bps: 10n },
                { label: '0.5%', bps: 50n },
                { label: '1.0%', bps: 100n },
              ].map((opt) => (
                <button
                  type="button"
                  key={opt.label}
                  onClick={() => setSlippageBps(opt.bps)}
                  className={`min-h-10 py-1.5 px-1 rounded-lg border text-center tabular-nums shrink-0 whitespace-nowrap transition cursor-pointer ${
                    slippageBps === opt.bps
                      ? 'bg-cyan-950 border-cyan-600 text-cyan-300 font-bold'
                      : 'bg-neutral-950 border-neutral-800 text-neutral-400'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
              <div className="relative min-w-0">
                <input
                  type="number"
                  step="0.1"
                  min="0.01"
                  max="50"
                  aria-label="Custom Slippage Percent"
                  placeholder="Custom"
                  value={Number(slippageBps) / 100}
                  onChange={(e) => {
                    const parsed = parseFloat(e.target.value);
                    if (Number.isFinite(parsed) && parsed > 0) {
                      const clamped = Math.min(5000, Math.max(1, Math.round(parsed * 100)));
                      setSlippageBps(BigInt(clamped));
                    } else {
                      setSlippageBps(50n);
                    }
                  }}
                  className="w-full min-h-10 h-full bg-neutral-950 border border-neutral-800 rounded-lg text-center px-1 text-xs tabular-nums text-cyan-300 focus:outline-none focus:border-cyan-600"
                />
              </div>
            </div>
          </div>
        )}

        {/* COLLATERAL CIRCUIT BREAKER BANNER */}
        {poolSnapshot && !isCollateralHealthy && (
          <div className="bg-amber-950/70 border border-amber-800 p-3 rounded-2xl flex items-start gap-2 font-mono text-xs text-amber-300 tabular-nums">
            <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-400" />
            <div className="min-w-0 wrap-break-word leading-relaxed">
              Collateral Ratio at {poolSnapshot.collateralRatioPct}% (below 100.00% floor).
              New {piSymbol} to {mbzrSymbol} mint swaps are paused while {mbzrSymbol} redemptions remain open.
            </div>
          </div>
        )}

        {/* SWAP CARD CONTAINER */}
        <div className="bg-neutral-900 border border-neutral-800 rounded-3xl p-4 shadow-2xl space-y-3 relative">
          <div className="flex flex-wrap justify-between items-center px-1 gap-2">
            <h1 className="text-base font-bold text-white flex items-center gap-2 min-w-0">
              <Repeat size={18} className="text-cyan-400 shrink-0" />
              <span className="truncate">mBZR Swap Desk</span>
            </h1>
            <span
              className={`text-xs font-mono border px-2 py-0.5 rounded font-bold tabular-nums flex items-center gap-1 shrink-0 whitespace-nowrap ${
                isTestnet
                  ? 'bg-amber-950 text-amber-400 border-amber-800/80'
                  : 'bg-emerald-950 text-emerald-400 border-emerald-800/80'
              }`}
            >
              <Sparkles size={12} className="shrink-0" /> 1 {piSymbol} = 1,000 {mbzrSymbol}
            </span>
          </div>

          {/* RATE MODE + QUICK 1:1,000 PRESET */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
            <div className="inline-flex items-center p-0.5 bg-neutral-950 border border-neutral-800 rounded-xl max-w-full">
              <button
                type="button"
                onClick={() => setExactPegMode(true)}
                className={`min-h-10 px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer shrink-0 whitespace-nowrap tabular-nums ${
                  exactPegMode
                    ? 'bg-emerald-950 text-emerald-300 border border-emerald-800/80 font-bold'
                    : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                Exact 1:1,000
              </button>
              <button
                type="button"
                onClick={() => setExactPegMode(false)}
                className={`min-h-10 px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer shrink-0 whitespace-nowrap tabular-nums ${
                  !exactPegMode
                    ? 'bg-cyan-950 text-cyan-300 border border-cyan-800/80 font-bold'
                    : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                Pool (0.30% Fee)
              </button>
            </div>

            <button
              type="button"
              onClick={() =>
                setPayAmount(swapDirection === 'PI_TO_MBZR' ? '1' : '1000')
              }
              className="min-h-10 px-3 py-1.5 rounded-lg border border-neutral-800 bg-neutral-950 text-cyan-300 hover:border-cyan-700 transition-colors cursor-pointer shrink-0 whitespace-nowrap tabular-nums"
            >
              Use {swapDirection === 'PI_TO_MBZR' ? `1 ${piSymbol}` : '1,000 mBZR'}
            </button>
          </div>

          {!activeUid && isHydrated && (
            <div className="bg-amber-950/50 border border-amber-800/70 p-2.5 rounded-xl text-xs font-mono text-amber-200 flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 leading-snug">Sign in with Pi to sync balances and run live swaps.</span>
              <Link
                href="/scan"
                className="shrink-0 whitespace-nowrap min-h-10 inline-flex items-center underline font-semibold text-amber-300"
              >
                Sign In
              </Link>
            </div>
          )}

          {/* INPUT 1: YOU PAY */}
          <div className="bg-neutral-950 border border-neutral-800/80 p-3.5 rounded-2xl space-y-2">
            <div className="flex flex-wrap justify-between items-center gap-1.5 text-xs font-mono text-neutral-400">
              <span>You Convert</span>
              <button
                type="button"
                onClick={() => {
                  if (swapDirection === 'MBZR_TO_PI' || activeBalanceUnits > 0n) {
                    setPayAmount(format7Decimals(activeBalanceUnits));
                  }
                }}
                className={`hover:underline cursor-pointer tabular-nums shrink-0 whitespace-nowrap ${exceedsBalance ? 'text-rose-400 font-bold' : ''}`}
              >
                {isLoadingBalances
                  ? 'Syncing...'
                  : swapDirection === 'PI_TO_MBZR'
                  ? `Returned Pi: ${format7Decimals(activeBalanceUnits)}`
                  : `Available: ${format7Decimals(activeBalanceUnits)}`}
              </button>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex-1 min-w-0">
                <input
                  type="text"
                  inputMode="decimal"
                  value={payAmount}
                  onChange={(e) => {
                    setPayAmount(e.target.value);
                    setErrorMsg(null);
                  }}
                  placeholder="0.0000000"
                  className={`w-full bg-transparent font-bold font-mono tabular-nums text-white focus:outline-none truncate ${getFontSizeClass(payAmount)}`}
                />
              </div>
              <button
                type="button"
                onClick={handleSwitchDirection}
                className="min-h-10 bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 px-3 py-1.5 rounded-xl font-mono text-xs font-bold text-white flex items-center gap-2 shrink-0 whitespace-nowrap cursor-pointer"
              >
                <Coins
                  size={14}
                  className={`shrink-0 ${
                    swapDirection === 'PI_TO_MBZR'
                      ? isTestnet
                        ? 'text-amber-400'
                        : 'text-emerald-400'
                      : 'text-cyan-400'
                  }`}
                />
                <span>{swapDirection === 'PI_TO_MBZR' ? piSymbol : mbzrSymbol}</span>
              </button>
            </div>
          </div>

          {/* DIRECTION INDICATOR & SWAP SWITCH */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-2 -my-1 relative z-10 font-mono text-xs">
            <span className="px-2.5 py-1.5 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-300 min-w-0 truncate">
              Direction:{' '}
              <strong className="text-cyan-400">
                {swapDirection === 'PI_TO_MBZR'
                  ? `${piSymbol} -> ${mbzrSymbol}`
                  : `${mbzrSymbol} -> ${piSymbol}`}
              </strong>
            </span>

            <button
              type="button"
              onClick={handleSwitchDirection}
              aria-label="Switch Swap Direction"
              title="Switch swap direction"
              className="min-h-10 px-3 py-1.5 bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 hover:border-cyan-500 text-cyan-400 rounded-xl shadow-lg transition-all active:scale-95 flex items-center gap-1.5 font-bold shrink-0 whitespace-nowrap cursor-pointer"
            >
              <ArrowUpDown size={14} className="shrink-0" />
              <span>Switch</span>
            </button>
          </div>

          {/* INPUT 2: YOU RECEIVE */}
          <div className="bg-neutral-950 border border-neutral-800/80 p-3.5 rounded-2xl space-y-2">
            <div className="flex flex-wrap justify-between items-center gap-1.5 text-xs font-mono text-neutral-400">
              <span>You Receive (Exact 7-Dec)</span>
              <span className="tabular-nums shrink-0 whitespace-nowrap">
                Balance:{' '}
                {swapDirection === 'PI_TO_MBZR'
                  ? format7Decimals(userBalances.mbzrSubunits)
                  : format7Decimals(userBalances.piStroops)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex-1 min-w-0">
                <input
                  type="text"
                  readOnly
                  value={formattedReceive}
                  className={`w-full bg-transparent font-bold font-mono tabular-nums text-cyan-300 focus:outline-none truncate ${getFontSizeClass(formattedReceive)}`}
                />
              </div>
              <button
                type="button"
                onClick={handleSwitchDirection}
                className="min-h-10 bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 px-3 py-1.5 rounded-xl font-mono text-xs font-bold text-white flex items-center gap-2 shrink-0 whitespace-nowrap cursor-pointer"
              >
                <Coins
                  size={14}
                  className={`shrink-0 ${
                    swapDirection === 'PI_TO_MBZR'
                      ? 'text-cyan-400'
                      : isTestnet
                        ? 'text-amber-400'
                        : 'text-emerald-400'
                  }`}
                />
                <span>{swapDirection === 'PI_TO_MBZR' ? mbzrSymbol : piSymbol}</span>
              </button>
            </div>
          </div>

          {/* ROUTE & EXACT BIG-INT FEE BREAKDOWN */}
          <div className="bg-neutral-950/50 border border-neutral-800/60 p-3 rounded-xl space-y-1.5 font-mono text-xs tabular-nums text-neutral-400">
            <div className="flex flex-wrap justify-between items-center gap-1.5">
              <span className="truncate">Fixed Utility Peg</span>
              <span className="text-neutral-200 shrink-0 whitespace-nowrap">
                {swapDirection === 'PI_TO_MBZR'
                  ? `1 ${piSymbol} = 1,000 ${mbzrSymbol}`
                  : `1,000 ${mbzrSymbol} = 1 ${piSymbol}`}
              </span>
            </div>
            <div className="flex flex-wrap justify-between items-center gap-1.5">
              <span className="truncate">Net Converted Input</span>
              <span className="text-neutral-200 shrink-0 whitespace-nowrap">
                {format7Decimals(swapQuote.netInputUnits)}{' '}
                {swapDirection === 'PI_TO_MBZR' ? piSymbol : mbzrSymbol}
              </span>
            </div>
            <div className="flex flex-wrap justify-between items-center gap-1.5">
              <span className="truncate">Min. Received ({slippagePctDisplay}%)</span>
              <span className="text-neutral-200 shrink-0 whitespace-nowrap">
                {format7Decimals(minimumReceivedUnits)}{' '}
                {swapDirection === 'PI_TO_MBZR' ? mbzrSymbol : piSymbol}
              </span>
            </div>

            {meltPreview && (
              <div className="flex flex-wrap justify-between items-center gap-1.5 text-xs text-amber-300/90 pt-1.5 border-t border-neutral-800/60">
                <span className="truncate">L1 Melt Exit Reference (0.50% Tariff)</span>
                <span className="shrink-0 whitespace-nowrap">{format7Decimals(meltPreview.netPiStroops)} {piSymbol}</span>
              </div>
            )}

            {/* PROTOCOL FEE BREAKDOWN */}
            <div className="pt-1.5 border-t border-neutral-800/80 space-y-1">
              <div className="flex flex-wrap justify-between items-center gap-1.5 text-cyan-400 font-bold">
                <span className="flex items-center gap-1 min-w-0 truncate">
                  <ShieldCheck size={13} className="shrink-0" />{' '}
                  <span className="truncate">
                    {exactPegMode ? 'Fixed Peg Fee (0.00%)' : 'Protocol Swap Fee (0.30%)'}
                  </span>
                </span>
                <span className="shrink-0 whitespace-nowrap">
                  {format7Decimals(swapQuote.feeMbzrSubunits)} {mbzrSymbol}
                </span>
              </div>
              {!exactPegMode && (
                <>
                  <div className="flex flex-wrap justify-between items-center gap-1.5 text-xs text-neutral-500 pl-3">
                    <span className="truncate">├ 70% Staker / Node Yield</span>
                    <span className="text-emerald-400 shrink-0 whitespace-nowrap">
                      +{format7Decimals(swapQuote.stakerShareMbzrSubunits)} {mbzrSymbol}
                    </span>
                  </div>
                  <div className="flex flex-wrap justify-between items-center gap-1.5 text-xs text-neutral-500 pl-3">
                    <span className="truncate">└ 30% Treasury POL Buffer</span>
                    <span className="text-indigo-400 shrink-0 whitespace-nowrap">
                      +{format7Decimals(swapQuote.polShareMbzrSubunits)} {mbzrSymbol}
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>

          {parsedInput.invalid && (
            <div className="bg-rose-950/70 border border-rose-800 p-2.5 rounded-xl font-mono text-xs text-rose-300 wrap-break-word">
              Enter a valid positive decimal amount (up to 7 decimal places).
            </div>
          )}

          {errorMsg && (
            <div className="bg-rose-950/70 border border-rose-800 p-2.5 rounded-xl font-mono text-xs text-rose-300 wrap-break-word">
              {errorMsg}
            </div>
          )}

          {/* SWAP ACTION BUTTON */}
          <button
            type="button"
            onClick={handleExecuteSwap}
            disabled={
              isSwapping ||
              !activeUid ||
              parsedInput.invalid ||
              grossInputUnits <= 0n ||
              exceedsBalance ||
              isPoolPaused ||
              (swapDirection === 'PI_TO_MBZR' && !isCollateralHealthy)
            }
            className={`w-full min-h-11 py-3.5 px-4 rounded-xl font-bold text-xs sm:text-sm uppercase tracking-wider transition-all shadow-lg flex items-center justify-center gap-2 shrink-0 whitespace-nowrap ${
              isSwapping
                ? 'bg-cyan-950 border border-cyan-800 text-cyan-400 cursor-wait'
                : !activeUid ||
                    parsedInput.invalid ||
                    grossInputUnits <= 0n ||
                    exceedsBalance ||
                    isPoolPaused ||
                    (swapDirection === 'PI_TO_MBZR' && !isCollateralHealthy)
                  ? 'bg-neutral-800 text-neutral-500 cursor-not-allowed'
                  : 'bg-linear-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white shadow-cyan-950/50 cursor-pointer'
            }`}
          >
            {isSwapping ? (
              <>
                <RefreshCw size={16} className="shrink-0 animate-spin text-cyan-400" />
                <span>Saving Swap to Balance...</span>
              </>
            ) : !activeUid ? (
              <span>Sign In to Swap</span>
            ) : exceedsBalance ? (
              <span>Insufficient mBZR Balance</span>
            ) : (
              <>
                <Lock size={16} className="shrink-0" />
                <span>
                  {swapDirection === 'PI_TO_MBZR'
                    ? `Convert ${piSymbol} → ${mbzrSymbol}`
                    : `Swap ${mbzrSymbol} → ${piSymbol}`}
                </span>
              </>
            )}
          </button>
        </div>

        {/* SUCCESS TRANSACTION BANNER */}
        {txSuccess && (
          <div className="bg-emerald-950/60 border border-emerald-800 p-3.5 rounded-2xl space-y-1.5 font-mono text-xs animate-in fade-in wrap-break-word">
            <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs sm:text-sm">
              <CheckCircle2 size={16} className="shrink-0" />
              <span>Swap Confirmed on MESH L2 ({network})!</span>
            </div>
            <div className="text-xs text-neutral-400 break-all">
              Tx Hash: <span className="text-emerald-300">{lastTxHash}</span>
            </div>
            {lastEpochRecorded !== null && (
              <div className="text-xs text-emerald-300/90 tabular-nums">
                0.30% Fee Recorded to Epoch #{lastEpochRecorded} (70% Stakers / 30% POL)
              </div>
            )}
          </div>
        )}

        {/* LIVE POOL & RESERVE ANALYTICS */}
        <div className="bg-neutral-900/50 border border-neutral-800/80 p-3.5 rounded-2xl space-y-2.5 font-mono text-xs">
          <div className="flex flex-wrap justify-between items-center gap-2 text-neutral-400 pb-2 border-b border-neutral-800">
            <span className="font-bold text-neutral-300 flex items-center gap-1.5 min-w-0 truncate">
              <PieChart size={14} className="text-cyan-400 shrink-0" />
              <span className="truncate">Genesis 1,000 Pi Pool Reserves</span>
            </span>
            <button
              type="button"
              onClick={fetchPoolSnapshot}
              disabled={isLoadingPool}
              className={`min-h-10 px-2.5 py-1.5 rounded-lg border border-neutral-800 bg-neutral-950 text-xs font-bold tabular-nums inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer ${
                isTestnet ? 'text-amber-400' : 'text-emerald-400'
              }`}
            >
              <RefreshCw size={12} className={`shrink-0 ${isLoadingPool ? 'animate-spin' : ''}`} />
              <span>{poolSnapshot ? `CR ${poolSnapshot.collateralRatioPct}%` : 'Loading...'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs tabular-nums">
            <div className="min-w-0">
              <span className="text-neutral-500 block text-xs truncate">
                Staked Vault ({piSymbol})
              </span>
              <span
                className={`text-sm font-bold block truncate ${
                  isTestnet ? 'text-amber-400' : 'text-emerald-400'
                }`}
              >
                {poolSnapshot ? poolSnapshot.totalStakedPiFormatted : '0.0000000'} {piSymbol}
              </span>
            </div>
            <div className="min-w-0">
              <span className="text-neutral-500 block text-xs truncate">
                Active L2 Backing ({mbzrSymbol})
              </span>
              <span className="text-sm font-bold text-cyan-400 block truncate">
                {poolSnapshot ? poolSnapshot.activeMbzrIssuedFormatted : '0.0000000'} {mbzrSymbol}
              </span>
            </div>
            <div className="min-w-0">
              <span className="text-neutral-500 block text-xs truncate">
                Remaining 1,000 Pi Cap
              </span>
              <span className="text-sm font-bold text-neutral-200 block truncate">
                {poolSnapshot ? poolSnapshot.remainingGlobalCapPiFormatted : '1000.0000000'} {piSymbol}
              </span>
            </div>
            <div className="min-w-0">
              <span className="text-neutral-500 block text-xs truncate">
                Settled POL Reserve
              </span>
              <span className="text-sm font-bold text-indigo-400 block truncate">
                {poolSnapshot ? poolSnapshot.polReserveMbzrFormatted : '0.0000000'} {mbzrSymbol}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}