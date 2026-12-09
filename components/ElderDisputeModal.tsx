'use client';

import React, { useState, useEffect, useRef } from 'react';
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
} from 'lucide-react';

export interface ElderDisputeModalProps {
  isOpen: boolean;
  onClose: () => void;
  elderUid?: string;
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
  disputeData,
  onVoteSuccess,
}: ElderDisputeModalProps) {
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

  if (!isOpen) return null;

  const safeEscrowId = disputeData?.escrowId || disputeData?.id || 'ESC_DISP_901';
  const safeDisputeId = disputeData?.id || safeEscrowId;
  const safeConsumer = disputeData?.consumerUid || 'usr_pioneer_consumer_01';
  const safeProvider = disputeData?.providerName || 'GAU5Y5UWUQ5ETIEI5HWVJR7VDMXUETTSKQ4UKOIIGIW6GVIMCR354UJ3';
  const safeEscrowAmount = Number(disputeData?.escrowAmount ?? disputeData?.amount ?? 50.0) || 0;
  const safeBondAmount = Number(disputeData?.bondAmount ?? 5000) || 5000;
  const safeServiceDesc = disputeData?.serviceDescription || 'Protocol 28 Verified Vault Settlement';
  const safeClaim = disputeData?.consumerClaim || 'SLA verification failed; non-responsive provider node.';
  const safeZkHash = disputeData?.zkProofHash || '0x7f8a91b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8';
  const safeVotesConsumer = liveVotesConsumer;
  const safeVotesMerchant = liveVotesMerchant;
  const safeQuorumTotal = Number(disputeData?.quorumTotal ?? 5) > 0 ? Number(disputeData?.quorumTotal) : 5;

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
      const resolvedElderUid =
        (elderUidProp || '').trim() || storedUid || 'genesis_elder_01';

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
      setStatusMessage(
        `Settled (${payload?.winningOutcome || ruling}) • Escrow: ${payload?.escrowStatus || 'FINALIZED'}`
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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-neutral-950/80 backdrop-blur-md">
      <div className="bg-neutral-900 border border-neutral-800 rounded-3xl w-full max-w-md p-4 sm:p-5 space-y-4 shadow-2xl relative max-h-[90vh] overflow-y-auto font-mono">
        <div className="flex justify-between items-start pt-1">
          <div>
            <div className="flex items-center gap-1.5 text-[10px] font-bold text-amber-400 bg-amber-950/80 border border-amber-800/80 px-2 py-0.5 rounded-md uppercase tracking-wider w-fit">
              <Award size={12} /> Genesis 100 Council Adjudicator
            </div>
            <h2 className="text-base font-bold text-white flex items-center gap-2 mt-1">
              <Scale size={18} className="text-cyan-400" /> Dispute Review: {safeEscrowId}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 bg-neutral-950 border border-neutral-800 rounded-xl text-neutral-400 hover:text-white transition cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="bg-neutral-950 border border-neutral-800/80 p-3 rounded-2xl grid grid-cols-3 gap-2 text-[11px]">
          <div>
            <span className="text-neutral-500 text-[9px] block">Vault Value</span>
            <span className="font-bold text-amber-400">{safeEscrowAmount.toFixed(1)} PI</span>
          </div>
          <div>
            <span className="text-neutral-500 text-[9px] block">Challenger Bond</span>
            <span className="font-bold text-cyan-400">{safeBondAmount.toLocaleString()} mBZR</span>
          </div>
          <div>
            <span className="text-neutral-500 text-[9px] block">
              {settledPerElder !== null ? 'Settled Elder Yield' : 'Est. Elder Yield'}
            </span>
            <span className="font-bold text-emerald-400">
              +{(settledPerElder ?? estYieldPerElder).toFixed(2)} mBZR
            </span>
          </div>
        </div>

        <div className="space-y-2.5 text-xs">
          <div className="bg-neutral-950/60 border border-neutral-800/60 p-3 rounded-xl space-y-1">
            <span className="text-[10px] text-neutral-500 uppercase tracking-wider block">Service Contract</span>
            <p className="text-neutral-200 font-sans text-xs font-semibold">{safeServiceDesc}</p>
            <div className="flex justify-between text-[10px] text-neutral-400 pt-1 border-t border-neutral-800">
              <span className="flex items-center gap-1"><User size={10} /> Consumer: {safeConsumer}</span>
              <span className="text-cyan-400">Merchant: {safeProvider}</span>
            </div>
          </div>

          <div className="bg-rose-950/20 border border-rose-900/40 p-3 rounded-xl space-y-1">
            <span className="text-[10px] text-rose-400 font-bold flex items-center gap-1 uppercase">
              <AlertOctagon size={12} /> Consumer Claim Statement
            </span>
            <p className="text-neutral-300 font-sans text-xs italic">"{safeClaim}"</p>
          </div>

          <div className="bg-cyan-950/20 border border-cyan-900/40 p-3 rounded-xl space-y-1.5">
            <div className="flex justify-between items-center">
              <span className="text-[10px] text-cyan-400 font-bold flex items-center gap-1 uppercase">
                <FileCheck2 size={12} /> Merchant ZK Proof Attestation
              </span>
              <span className="text-[9px] text-emerald-400 bg-emerald-950 px-1.5 py-0.5 rounded border border-emerald-800">
                Verified On-Chain
              </span>
            </div>
            <div className="text-[10px] text-neutral-400 break-all bg-neutral-950 p-2 rounded-lg border border-neutral-800 flex items-center justify-between gap-1">
              <span className="truncate">{safeZkHash}</span>
              <ExternalLink size={12} className="shrink-0 text-cyan-400" />
            </div>
          </div>
        </div>

        <div className="bg-neutral-950 border border-neutral-800 p-3 rounded-xl space-y-2 text-[11px]">
          <div className="flex justify-between items-center text-neutral-400">
            <span>Elder Council Quorum</span>
            <span className="text-cyan-400 font-bold">
              {safeVotesConsumer + safeVotesMerchant} / {safeQuorumTotal} Cast
            </span>
          </div>
          <div className="w-full bg-neutral-800 h-2 rounded-full overflow-hidden flex">
            <div
              className="bg-rose-500 h-full transition-all"
              style={{ width: `${Math.min(100, (safeVotesConsumer / safeQuorumTotal) * 100)}%` }}
            />
            <div
              className="bg-emerald-500 h-full transition-all"
              style={{ width: `${Math.min(100, (safeVotesMerchant / safeQuorumTotal) * 100)}%` }}
            />
          </div>
          <div className="flex justify-between text-[10px] text-neutral-500">
            <span className="text-rose-400">Refund Consumer ({safeVotesConsumer})</span>
            <span className="text-emerald-400">Release Merchant ({safeVotesMerchant})</span>
          </div>
        </div>

        {submitError && (
          <div className="p-2.5 bg-rose-950/50 border border-rose-800/80 rounded-xl text-[10px] text-rose-300 flex items-center gap-1.5">
            <AlertCircle size={14} className="shrink-0 text-rose-400" />
            <span>{submitError}</span>
          </div>
        )}

        {!voteSubmitted ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isSigning}
                onClick={() => setSelectedDecision('CONSUMER')}
                className={`p-3 rounded-2xl border text-left transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                  selectedDecision === 'CONSUMER'
                    ? 'bg-rose-950 border-rose-500 text-rose-300 ring-2 ring-rose-500/50'
                    : 'bg-neutral-950 border-neutral-800 text-neutral-400 hover:border-neutral-700'
                }`}
              >
                <div className="text-[10px] uppercase font-bold text-rose-400">Option A</div>
                <div className="text-xs font-bold text-white mt-0.5">Refund Consumer</div>
                <div className="text-[9px] text-neutral-500 mt-1">Rule: SLA Breach Confirmed</div>
              </button>

              <button
                type="button"
                disabled={isSigning}
                onClick={() => setSelectedDecision('MERCHANT')}
                className={`p-3 rounded-2xl border text-left transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                  selectedDecision === 'MERCHANT'
                    ? 'bg-emerald-950 border-emerald-500 text-emerald-300 ring-2 ring-emerald-500/50'
                    : 'bg-neutral-950 border-neutral-800 text-neutral-400 hover:border-neutral-700'
                }`}
              >
                <div className="text-[10px] uppercase font-bold text-emerald-400">Option B</div>
                <div className="text-xs font-bold text-white mt-0.5">Release Merchant</div>
                <div className="text-[9px] text-neutral-500 mt-1">Rule: ZK Proof Validated</div>
              </button>
            </div>

            <button
              type="button"
              onClick={handleExecuteVote}
              disabled={!selectedDecision || isSigning}
              className={`w-full py-3.5 px-4 rounded-xl font-bold text-xs uppercase tracking-wider transition-all shadow-lg flex items-center justify-center gap-2 ${
                isSigning
                  ? 'bg-cyan-950 border border-cyan-800 text-cyan-400 cursor-wait'
                  : !selectedDecision
                  ? 'bg-neutral-800 text-neutral-500 cursor-not-allowed'
                  : 'bg-linear-to-r from-amber-600 to-cyan-600 hover:from-amber-500 hover:to-cyan-500 text-white shadow-cyan-950/50 cursor-pointer'
              }`}
            >
              {isSigning ? (
                <>
                  <RefreshCw size={16} className="animate-spin text-cyan-400" />
                  Recording Adjudication Vote...
                </>
              ) : (
                <>
                  <Lock size={16} />
                  Submit Passkey Adjudication Vote
                </>
              )}
            </button>
          </div>
        ) : (
          <div className="bg-emerald-950/60 border border-emerald-800 p-4 rounded-2xl space-y-2 text-xs">
            <div className="flex items-center gap-2 text-emerald-400 font-bold">
              <CheckCircle2 size={18} />
              {isPendingQuorum ? 'Elder Vote Recorded (Pending Quorum)' : 'Dispute Settled (75/25 Split)'}
            </div>
            <p className="text-[11px] text-neutral-300 font-sans">{statusMessage}</p>
            {signedTxHash && (
              <div className="text-[10px] text-neutral-400 break-all bg-neutral-950 p-2 rounded-lg border border-neutral-800">
                Tx Hash: <span className="text-emerald-300">{signedTxHash}</span>
              </div>
            )}
            <div className="text-[10px] text-amber-400/90 pt-1 flex items-center gap-1">
              <Coins size={12} /> Eligible for 25% Elder Pool split upon 3-of-5 majority settlement.
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full mt-2 py-2 bg-neutral-900 border border-neutral-700 hover:bg-neutral-800 text-white rounded-xl text-xs font-bold transition cursor-pointer"
            >
              Return to Escrow Hub
            </button>
          </div>
        )}

        <div className="pt-2 border-t border-neutral-800/80 text-[10px] text-neutral-500 flex items-center justify-between">
          <span className="flex items-center gap-1 text-cyan-400">
            <ShieldCheck size={12} /> Schelling Point Protocol
          </span>
          <span>75% Winner / 25% Non-Bias Elder</span>
        </div>
      </div>
    </div>
  );
}
