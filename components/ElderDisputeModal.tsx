'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  ShieldCheck,
  Scale,
  FileCheck2,
  AlertOctagon,
  AlertCircle,
  Lock,
  RefreshCw,
  CheckCircle2,
  X,
  Coins,
  User,
  ExternalLink,
  Award,
  MessageSquare,
} from 'lucide-react';
import { useIsMainnet } from '@/context/RealmContext';
import type { SellerDisputeResponseInfo } from '@/lib/escrow/settlementDisplay';

export interface ElderDisputeModalProps {
  isOpen: boolean;
  onClose: () => void;
  elderUid?: string;
  /** When true (e.g., BAZAAR_FOUNDER / Chamber 1), renders full dispute telemetry read-only without jury voting controls. */
  readOnlyOversight?: boolean;
  disputeData?: {
    id?: string;
    escrowId?: string;
    consumerUid?: string;
    providerName?: string;
    escrowAmount?: number;
    amount?: number;
    bondAmount?: number;
    serviceDescription?: string;
    consumerClaim?: string;
    sellerDisputeResponse?: SellerDisputeResponseInfo | null;
    zkProofHash?: string;
    votesForConsumer?: number;
    votesForMerchant?: number;
    quorumTotal?: number;
    selectedElders?: string[];
  };
  onVoteSuccess?: () => void;
}

export default function ElderDisputeModal({
  isOpen,
  onClose,
  elderUid: elderUidProp,
  readOnlyOversight = false,
  disputeData,
  onVoteSuccess,
}: ElderDisputeModalProps) {
  const isMainnet = useIsMainnet();
  const [selectedDecision, setSelectedDecision] = useState<'CONSUMER' | 'MERCHANT' | null>(null);
  const [isSigning, setIsSigning] = useState<boolean>(false);
  const [voteSubmitted, setVoteSubmitted] = useState<boolean>(false);
  const [isPendingQuorum, setIsPendingQuorum] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [signedTxHash, setSignedTxHash] = useState<string>('');
  const [settledPerElder, setSettledPerElder] = useState<number | null>(null);
  const [liveVotesConsumer, setLiveVotesConsumer] = useState<number>(
    Number(disputeData?.votesForConsumer ?? 0) || 0
  );
  const [liveVotesMerchant, setLiveVotesMerchant] = useState<number>(
    Number(disputeData?.votesForMerchant ?? 0) || 0
  );
  const inFlightRef = useRef<boolean>(false);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const disputeKey = disputeData?.id || disputeData?.escrowId || 'ESC_DISP_901';

  useEffect(() => {
    if (!isOpen) return;
    inFlightRef.current = false;
    setSelectedDecision(null);
    setIsSigning(false);
    setVoteSubmitted(false);
    setIsPendingQuorum(false);
    setStatusMessage('');
    setSubmitError(null);
    setSignedTxHash('');
    setSettledPerElder(null);
    setLiveVotesConsumer(Number(disputeData?.votesForConsumer ?? 0) || 0);
    setLiveVotesMerchant(Number(disputeData?.votesForMerchant ?? 0) || 0);
  }, [disputeKey, isOpen, disputeData?.votesForConsumer, disputeData?.votesForMerchant]);

  useEffect(() => {
    if (!isOpen) return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
    }

    return () => {
      if (dialog.open) {
        dialog.close();
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const safeEscrowId = disputeData?.escrowId || disputeData?.id || 'ESC_DISP_901';
  const safeDisputeId = disputeData?.id || safeEscrowId;
  const safeConsumer = disputeData?.consumerUid || 'usr_pioneer_consumer_01';
  const safeProvider =
    disputeData?.providerName || 'GAU5Y5UWUQ5ETIEI5HWVJR7VDMXUETTSKQ4UKOIIGIW6GVIMCR354UJ3';
  const safeEscrowAmount = Number(disputeData?.escrowAmount ?? disputeData?.amount ?? 50.0) || 0;
  const safeBondAmount = Number(disputeData?.bondAmount ?? 5000) || 5000;
  const safeServiceDesc =
    disputeData?.serviceDescription || 'Protocol 28 Verified Vault Settlement';
  const safeClaim =
    disputeData?.consumerClaim || 'Dispute opened for 5-Elder review.';
  const hasZkProof = Boolean(disputeData?.zkProofHash && disputeData.zkProofHash.trim());
  const safeZkHash = hasZkProof
    ? disputeData!.zkProofHash!.trim()
    : 'No ZK proof hash submitted yet';
  const safeVotesConsumer = liveVotesConsumer;
  const safeVotesMerchant = liveVotesMerchant;
  const safeQuorumTotal =
    Number(disputeData?.quorumTotal ?? 5) > 0 ? Number(disputeData?.quorumTotal) : 5;

  const projectedMajorityCount =
    selectedDecision === 'CONSUMER'
      ? Math.max(3, safeVotesConsumer + 1)
      : selectedDecision === 'MERCHANT'
      ? Math.max(3, safeVotesMerchant + 1)
      : Math.max(3, Math.max(safeVotesConsumer, safeVotesMerchant));

  const elderPool25Pct = safeBondAmount * 0.25;
  const estYieldPerElder = elderPool25Pct / Math.max(1, projectedMajorityCount);

  const handleExecuteVote = async () => {
    if (!selectedDecision || isSigning || voteSubmitted || inFlightRef.current) return;
    inFlightRef.current = true;
    setIsSigning(true);
    setSubmitError(null);

    try {
      const storedUid =
        typeof window !== 'undefined'
          ? (window.localStorage.getItem('mesh_pioneer_uid') || '').trim()
          : '';
      const resolvedElderUid = (elderUidProp || '').trim() || storedUid;
      if (!resolvedElderUid) {
        throw new Error('Sign in with your Genesis Elder account before casting a dispute vote.');
      }

      const ruling = selectedDecision === 'CONSUMER' ? 'FAVOR_CONSUMER' : 'FAVOR_MERCHANT';

      const res = await fetch('/api/escrow/dispute/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          disputeId: safeDisputeId,
          escrowId: safeEscrowId,
          elderUid: resolvedElderUid,
          ruling,
        }),
      });

      const payload = await res.json().catch(() => ({}));

      if (typeof payload?.votesForConsumer === 'number') {
        setLiveVotesConsumer(payload.votesForConsumer);
      }
      if (typeof payload?.votesForMerchant === 'number') {
        setLiveVotesMerchant(payload.votesForMerchant);
      }

      if ((res.status === 202 || payload?.pendingQuorum === true) && payload?.success !== false) {
        setIsPendingQuorum(true);
        setVoteSubmitted(true);
        setStatusMessage(
          payload?.message || `Vote recorded for ${ruling}. Waiting for 3-of-5 Elder majority.`
        );
        if (onVoteSuccess) onVoteSuccess();
        return;
      }

      if (!res.ok || payload?.success === false) {
        throw new Error(payload?.error || `Adjudication failed (HTTP ${res.status}).`);
      }

      setIsPendingQuorum(false);
      setSignedTxHash(payload?.txHash || '');
      if (typeof payload?.settlementLedger?.rewardPerElderMbzr === 'number') {
        setSettledPerElder(payload.settlementLedger.rewardPerElderMbzr);
      }
      const modeLabel =
        payload?.settlementMode === 'ON_CHAIN_VERIFIED' ||
        payload?.settlementMode === 'ON_CHAIN'
          ? 'On-Chain Settled'
          : payload?.settlementMode === 'A2U'
          ? 'Pi A2U Payout'
          : payload?.settlementMode === 'LEDGER_ONLY'
          ? 'Ledger-Recorded (LEDGER_ONLY)'
          : '';
      setStatusMessage(
        `Settled (${payload?.winningOutcome || ruling}) · Escrow: ${payload?.escrowStatus || 'FINALIZED'}${modeLabel ? ` · ${modeLabel}` : ''}`
      );
      setVoteSubmitted(true);
      if (onVoteSuccess) onVoteSuccess();
    } catch (err: any) {
      setSubmitError(err?.message || 'Dispute settlement failed.');
      console.error('[ELDER_VOTE_ERROR]:', err);
    } finally {
      inFlightRef.current = false;
      setIsSigning(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="elder-dispute-modal-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
          onClose();
        }
      }}
      className="fixed inset-0 m-0 h-dvh w-full max-h-none max-w-none bg-transparent p-3 sm:p-4 text-slate-100 backdrop:bg-slate-950/85 open:flex open:items-center open:justify-center"
    >
      <div
        ref={panelRef}
        className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4 relative max-h-[88dvh] overflow-y-auto overscroll-contain"
      >
        <div className="flex justify-between items-start gap-2">
          <div className="min-w-0 space-y-1.5">
            <div className="inline-flex items-center gap-1.5 max-w-full font-mono text-xs font-semibold text-amber-300 bg-amber-950/60 border border-amber-800/70 px-2 py-0.5 rounded-md uppercase tracking-wider">
              <Award size={12} className="shrink-0" />
              <span className="truncate">
                {readOnlyOversight
                  ? 'Founder Oversight (Read-Only · Chamber 1)'
                  : 'Genesis 100 Council Adjudicator'}
              </span>
            </div>
            <h1
              id="elder-dispute-modal-title"
              className="text-sm sm:text-base font-semibold text-slate-50 flex items-start gap-1.5 min-w-0"
            >
              <Scale size={17} className="shrink-0 text-cyan-400 mt-0.5" />
              <span className="min-w-0 break-all">Dispute Review: {safeEscrowId}</span>
            </h1>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dispute modal"
            className="shrink-0 min-h-11 min-w-11 inline-flex items-center justify-center bg-slate-950 border border-slate-800 rounded-xl text-slate-400 hover:text-slate-100 hover:border-slate-700 transition-colors duration-150 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div
          className={`bg-slate-950 border border-slate-800 p-3 rounded-xl grid gap-2.5 font-mono text-xs tabular-nums ${
            isMainnet ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'
          }`}
        >
          <div className="min-w-0">
            <span className="text-slate-400 text-xs block truncate">Vault Value</span>
            <span className="text-sm font-semibold text-amber-300 block truncate mt-0.5">
              {safeEscrowAmount.toFixed(2)} PI
            </span>
          </div>
          {isMainnet ? (
            <div className="min-w-0">
              <span className="text-slate-400 text-xs block truncate">Settlement Asset</span>
              <span className="text-sm font-semibold text-emerald-300 block truncate mt-0.5">
                Native Pi (PI) Only
              </span>
            </div>
          ) : (
            <>
              <div className="min-w-0">
                <span className="text-slate-400 text-xs block truncate">Challenger Bond</span>
                <span className="text-sm font-semibold text-cyan-300 block truncate mt-0.5">
                  {safeBondAmount.toLocaleString()} mBZR
                </span>
              </div>
              <div className="min-w-0 col-span-2 sm:col-span-1">
                <span className="text-slate-400 text-xs block truncate">
                  {settledPerElder !== null ? 'Settled Elder Yield' : 'Est. Elder Yield'}
                </span>
                <span className="text-sm font-semibold text-emerald-300 block truncate mt-0.5">
                  +{(settledPerElder ?? estYieldPerElder).toFixed(2)} mBZR
                </span>
              </div>
            </>
          )}
        </div>

        <div className="space-y-2.5 text-xs">
          <div className="bg-slate-950 border border-slate-800 p-3 rounded-xl space-y-2">
            <span className="font-mono text-xs text-slate-400 uppercase tracking-wider block">
              Service Contract
            </span>
            <p className="text-slate-100 text-sm font-medium leading-snug wrap-break-word">
              {safeServiceDesc}
            </p>
            <div className="space-y-1 pt-2 border-t border-slate-800 font-mono text-xs">
              <div className="flex items-start gap-1.5 min-w-0 text-slate-300">
                <User size={13} className="shrink-0 text-slate-400 mt-0.5" />
                <span className="shrink-0 text-slate-400">Consumer:</span>
                <span className="min-w-0 break-all text-slate-200">{safeConsumer}</span>
              </div>
              <div className="flex items-start gap-1.5 min-w-0 text-cyan-300">
                <span className="shrink-0 text-slate-400">Merchant:</span>
                <span className="min-w-0 break-all">{safeProvider}</span>
              </div>
            </div>
          </div>

          <div className="bg-rose-950/25 border border-rose-800/60 p-3 rounded-xl space-y-1">
            <span className="font-mono text-xs text-rose-300 font-semibold flex items-center gap-1.5 uppercase">
              <AlertOctagon size={13} className="shrink-0 text-rose-400" />
              <span>Consumer Claim Statement</span>
            </span>
            <p className="text-slate-200 text-sm leading-relaxed wrap-break-word">
              &ldquo;{safeClaim}&rdquo;
            </p>
          </div>

          {disputeData?.sellerDisputeResponse && (
            <div className="bg-cyan-950/25 border border-cyan-800/60 p-3 rounded-xl space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="font-mono text-xs text-cyan-300 font-semibold flex items-center gap-1.5 uppercase">
                  <MessageSquare size={13} className="shrink-0 text-cyan-400" />
                  <span>Seller Dispute Response</span>
                </span>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {new Date(disputeData.sellerDisputeResponse.respondedAt).toLocaleString([], {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}
                </span>
              </div>
              <p className="text-slate-200 text-sm leading-relaxed wrap-break-word">
                {disputeData.sellerDisputeResponse.response}
              </p>
              {disputeData.sellerDisputeResponse.evidenceRef && (
                <p className="font-mono text-xs text-cyan-300 break-all">
                  Evidence Ref: {disputeData.sellerDisputeResponse.evidenceRef}
                </p>
              )}
            </div>
          )}

          <div className="bg-cyan-950/25 border border-cyan-800/60 p-3 rounded-xl space-y-2">
            <div className="flex flex-wrap justify-between items-center gap-1.5">
              <span className="font-mono text-xs text-cyan-300 font-semibold flex items-center gap-1.5 uppercase">
                <FileCheck2 size={13} className="shrink-0 text-cyan-400" />
                <span>Merchant ZK Proof</span>
              </span>
              <span
                className={`shrink-0 whitespace-nowrap font-mono text-xs px-2 py-0.5 rounded border ${
                  hasZkProof
                    ? 'text-emerald-300 bg-emerald-950/70 border-emerald-800/70'
                    : 'text-slate-400 bg-slate-950 border-slate-800'
                }`}
              >
                {hasZkProof ? 'Proof Attached' : 'Pending Proof'}
              </span>
            </div>
            <div className="font-mono text-xs text-slate-300 bg-slate-950 p-2 rounded-lg border border-slate-800 flex items-center justify-between gap-2 min-w-0">
              <span className="min-w-0 truncate" title={safeZkHash}>
                {safeZkHash}
              </span>
              <ExternalLink size={13} className="shrink-0 text-cyan-400" />
            </div>
          </div>
        </div>

        <div className="bg-slate-950 border border-slate-800 p-3 rounded-xl space-y-2 font-mono text-xs">
          <div className="flex justify-between items-center gap-2 text-slate-400">
            <span className="truncate">Elder Council Quorum</span>
            <span className="shrink-0 whitespace-nowrap text-cyan-300 font-semibold tabular-nums">
              {safeVotesConsumer + safeVotesMerchant} / {safeQuorumTotal} Cast
            </span>
          </div>
          <div className="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden flex">
            <div
              className="bg-rose-400 h-full transition-[width] duration-200"
              style={{ width: `${Math.min(100, (safeVotesConsumer / safeQuorumTotal) * 100)}%` }}
            />
            <div
              className="bg-emerald-400 h-full transition-[width] duration-200"
              style={{ width: `${Math.min(100, (safeVotesMerchant / safeQuorumTotal) * 100)}%` }}
            />
          </div>
          <div className="flex flex-wrap justify-between gap-1 text-xs tabular-nums">
            <span className="text-rose-300">Refund Consumer ({safeVotesConsumer})</span>
            <span className="text-emerald-300">Release Merchant ({safeVotesMerchant})</span>
          </div>
          {Array.isArray(disputeData?.selectedElders) &&
            disputeData.selectedElders.length > 0 && (
              <div className="pt-2 border-t border-slate-800 text-xs text-slate-400 break-all">
                Seated 5-Elder VRF Panel:{' '}
                <span className="text-slate-200">
                  {disputeData.selectedElders.join(', ')}
                </span>
              </div>
            )}
        </div>

        {submitError && (
          <div className="p-2.5 bg-rose-950/40 border border-rose-800/70 rounded-xl text-xs text-rose-200 flex items-start gap-2">
            <AlertCircle size={14} className="shrink-0 text-rose-400 mt-0.5" />
            <span className="min-w-0 break-words">{submitError}</span>
          </div>
        )}

        {readOnlyOversight ? (
          <div className="rounded-xl border border-amber-800/70 bg-amber-950/25 p-3.5 space-y-3 text-xs">
            <div className="flex items-center gap-2 font-mono text-xs font-semibold text-amber-300 uppercase">
              <ShieldCheck size={15} className="shrink-0 text-amber-400" />
              <span>Constitutional Separation (Chamber 1)</span>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed">
              BAZAAR_FOUNDER has read-only visibility into active disputes, claims, and VRF Elder tallies, but is segregated from casting 5-Elder jury votes to preserve non-biased adjudication.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Link
                href="/founder"
                onClick={onClose}
                className="min-h-11 px-3 py-2.5 rounded-xl border border-amber-700/80 bg-slate-950 hover:border-amber-500 text-amber-200 font-mono text-xs font-semibold flex items-center justify-center shrink-0 whitespace-nowrap transition-colors"
              >
                Founder Console
              </Link>
              <button
                type="button"
                onClick={onClose}
                className="min-h-11 px-3 py-2.5 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-100 font-mono text-xs font-semibold shrink-0 whitespace-nowrap transition-colors cursor-pointer"
              >
                Close Oversight
              </button>
            </div>
          </div>
        ) : !voteSubmitted ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isSigning}
                onClick={() => setSelectedDecision('CONSUMER')}
                aria-pressed={selectedDecision === 'CONSUMER'}
                className={`min-h-11 min-w-0 p-3 rounded-xl border text-left transition-colors duration-150 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                  selectedDecision === 'CONSUMER'
                    ? 'bg-rose-950/70 border-rose-500 text-rose-200'
                    : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="font-mono text-xs uppercase font-semibold text-rose-300">
                  Option A
                </div>
                <div className="text-sm font-semibold text-slate-50 mt-0.5">
                  Refund Consumer
                </div>
                <div className="text-xs text-slate-400 mt-1 leading-snug">
                  Rule: SLA Breach Confirmed
                </div>
              </button>

              <button
                type="button"
                disabled={isSigning}
                onClick={() => setSelectedDecision('MERCHANT')}
                aria-pressed={selectedDecision === 'MERCHANT'}
                className={`min-h-11 min-w-0 p-3 rounded-xl border text-left transition-colors duration-150 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                  selectedDecision === 'MERCHANT'
                    ? 'bg-emerald-950/70 border-emerald-500 text-emerald-200'
                    : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="font-mono text-xs uppercase font-semibold text-emerald-300">
                  Option B
                </div>
                <div className="text-sm font-semibold text-slate-50 mt-0.5">
                  Release Merchant
                </div>
                <div className="text-xs text-slate-400 mt-1 leading-snug">
                  Rule: ZK Proof Validated
                </div>
              </button>
            </div>

            <button
              type="button"
              onClick={handleExecuteVote}
              disabled={!selectedDecision || isSigning}
              className={`w-full min-h-12 py-3 px-3.5 rounded-xl font-mono font-semibold text-xs sm:text-sm uppercase tracking-wider transition-colors duration-150 flex items-center justify-center gap-2 shrink-0 whitespace-nowrap ${
                isSigning
                  ? 'bg-cyan-950 border border-cyan-800 text-cyan-300 cursor-wait'
                  : !selectedDecision
                  ? 'bg-slate-800 text-slate-400 cursor-not-allowed'
                  : 'bg-cyan-500 hover:bg-cyan-400 text-slate-950 cursor-pointer'
              }`}
            >
              {isSigning ? (
                <>
                  <RefreshCw
                    size={15}
                    className="shrink-0 animate-spin motion-reduce:animate-none text-cyan-300"
                  />
                  <span>Recording Vote...</span>
                </>
              ) : (
                <>
                  <Lock size={15} className="shrink-0" />
                  <span>Submit Passkey Vote</span>
                </>
              )}
            </button>
          </div>
        ) : (
          <div className="bg-emerald-950/40 border border-emerald-800/70 p-4 rounded-xl space-y-2.5 text-xs">
            <div className="flex items-center gap-2 text-sm text-emerald-300 font-semibold">
              <CheckCircle2 size={17} className="shrink-0" />
              <span>
                {isPendingQuorum
                  ? 'Elder Vote Recorded (Pending Quorum)'
                  : 'Dispute Settled (75/25 Split)'}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-200 leading-relaxed wrap-break-word">{statusMessage}</p>
            {signedTxHash && (
              <div className="font-mono text-xs text-slate-400 break-all bg-slate-950 p-2 rounded-lg border border-slate-800">
                Tx Hash: <span className="text-emerald-300">{signedTxHash}</span>
              </div>
            )}
            <div className="text-xs text-amber-300 pt-1 flex items-start gap-1.5">
              <Coins size={14} className="shrink-0 mt-0.5" />
              <span>Eligible for 25% Elder Pool split upon 3-of-5 majority settlement.</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-11 mt-1 py-2.5 px-4 bg-slate-900 border border-slate-700 hover:bg-slate-800 text-slate-100 rounded-xl text-xs sm:text-sm font-semibold transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
            >
              Return to Escrow Hub
            </button>
          </div>
        )}

        <div className="pt-2.5 border-t border-slate-800 font-mono text-xs text-slate-400 flex flex-wrap items-center justify-between gap-2 tabular-nums">
          <span className="flex items-center gap-1 text-cyan-300">
            <ShieldCheck size={13} className="shrink-0" />
            <span>Schelling Point Protocol</span>
          </span>
          <span className="shrink-0 whitespace-nowrap">75% Winner / 25% Elder</span>
        </div>
      </div>
    </dialog>
  );
}
