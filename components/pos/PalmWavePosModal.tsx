// Location: components/pos/PalmWavePosModal.tsx
// Phase 2 Native <dialog> Modal for Counter POS Cardless Checkout Preview:
//   `1:1 @username / 4-char Store Short-Code` + `Contactless Palm Wave` + `4-Digit Salted POS PIN`
//   with 3-strike lockout protection, Protocol 28 `0.49 Pi` footprintGuard check, Soroban
//   `spend_palm_allowance` envelope verification, and 1-tap handoff to live Direct U2U Pi QR.

"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Hand,
  Lock,
  QrCode,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  synthesizeFlexionCaptureFrames,
  type PalmHandSide,
  type PresentationAttackScenario,
} from "@/lib/biometrics/palmHandshakeEngine";
import {
  POS_PIN_MAX_FAILED_ATTEMPTS,
  enrollSorobanPosPalmAllowance,
  executeSorobanPalmPosSpend,
  revokeSorobanPosPalmAllowance,
  type SorobanPalmAllowanceRecord,
} from "@/lib/biometrics/sorobanPosAllowanceEngine";
import {
  enrollPhase3DualModalMember,
  executePhase3DualModalPosCheckout,
  registerMerchantUsbPalmPuck,
  synthesizeUsbPuckVascularTelemetry,
  type DualModalSpoofScenario,
} from "@/lib/biometrics/phase3DualModalPiVerifyEngine";

interface PalmWavePosModalProps {
  open: boolean;
  cartSubtotalStroops: bigint;
  terminalId: string;
  onClose: () => void;
  onSwitchToDirectU2U: () => void;
}

export function PalmWavePosModal({
  open,
  cartSubtotalStroops,
  terminalId,
  onClose,
  onSwitchToDirectU2U,
}: PalmWavePosModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const uid = useId();

  // Simulated enrolled Pioneer Phase-2 Soroban allowance state for interactive POS counter testing
  const baseAllowance = useMemo(
    () =>
      enrollSorobanPosPalmAllowance({
        pioneerHandle: "@pioneer_amina",
        pioneerWalletPublicKey:
          "GB7HLN74IIY6PENSHHBBJJXWV6IZQDELTBZNXXORDGTL75O4KC5CUXEV",
        anatomicalIdentityTag: "anatomy:@pioneer_amina",
        pin4: "7394",
        network: "testnet",
      }),
    []
  );

  const [allowanceState, setAllowanceState] =
    useState<SorobanPalmAllowanceRecord>(baseAllowance);
  const [sensorPhaseMode, setSensorPhaseMode] = useState<"PHASE2_RGB" | "PHASE3_NIR_USB">(
    "PHASE2_RGB"
  );
  const [piVerifyActive, setPiVerifyActive] = useState<boolean>(true);
  const [lookupInput, setLookupInput] = useState<string>("@pioneer_amina");
  const [pinInput, setPinInput] = useState<string>("7394");
  const [handSide, setHandSide] = useState<PalmHandSide>("LEFT_PALM");
  const [noisePct, setNoisePct] = useState<number>(5);
  const [scenario, setScenario] = useState<PresentationAttackScenario>(
    "LIVE_FLEXION_GESTURE"
  );
  const [walletBalancePi, setWalletBalancePi] = useState<number>(24);
  const [lastEvalSummary, setLastEvalSummary] = useState<{
    authorized: boolean;
    code: string;
    envelopeDigest: string | null;
    totalPi: string;
    remainingDailyPi: string;
    minWalletPi: string;
    nonceUsed: number | null;
  } | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open && typeof dialog.showModal === "function") {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleDialogClose = () => {
    if (dialogRef.current) {
      dialogRef.current.returnValue = "";
    }
    onClose();
  };

  const handleAuthorizeWave = () => {
    const subtotalToUse =
      cartSubtotalStroops > 0n ? cartSubtotalStroops : 50_000_000n;

    if (sensorPhaseMode === "PHASE3_NIR_USB") {
      const puck = registerMerchantUsbPalmPuck({
        puckSerialId: "PUCK-NIR850-POS-01",
        merchantId: terminalId || "pos_terminal_01",
        model: "BAZAAR_PUCK_NIR850_V1",
      });
      const dualScenario: DualModalSpoofScenario =
        scenario === "STATIC_PHOTO_PRINTOUT"
          ? "PRINTED_HIGH_RES_PHOTO"
          : scenario === "OLED_SCREEN_REPLAY"
          ? "OLED_VIDEO_REPLAY"
          : scenario === "RIGID_SILICONE_MOLD"
          ? "MEDICAL_3D_SILICONE_MOLD"
          : "LIVE_PERFUSED_PALM_WAVE";
      const nonce = `nir_pos_${allowanceState.nextSpendNonce}`;
      const telemetry = synthesizeUsbPuckVascularTelemetry({
        puck,
        scenario: dualScenario,
        challengeNonce: nonce,
      });
      const member = enrollPhase3DualModalMember({
        pioneerHandle: allowanceState.pioneerHandle,
        pioneerWalletPublicKey: allowanceState.pioneerWalletPublicKey,
        anatomicalIdentityTag: `anatomy:${allowanceState.pioneerHandle}`,
        pin4: "7394",
        handSide,
        piVerifyBadgeActive: piVerifyActive,
      });

      const res3 = executePhase3DualModalPosCheckout({
        puck,
        vascularTelemetry: telemetry,
        expectedChallengeNonce: nonce,
        localStoreCohort: [member],
        liveAnatomicalIdentityTag: `anatomy:${allowanceState.pioneerHandle}`,
        handSide,
        environmentalNoiseRatio: noisePct / 100,
        presentedPin4: pinInput,
        countryCode: "PH",
        orderSubtotalStroops: subtotalToUse,
        pioneerWalletBalanceStroops: BigInt(
          Math.round(walletBalancePi * 10_000_000)
        ),
        pioneerWalletSubentryCount: 2,
      });

      setLastEvalSummary({
        authorized: res3.authorized,
        code: res3.authorized ? res3.checkoutTierUsed : res3.rejectionCode,
        envelopeDigest: res3.sorobanDualAllowanceDigestHex,
        totalPi: res3.amountsPi.buyerTotalPayablePi,
        remainingDailyPi: res3.amountsPi.remainingDailyNirCapPi,
        minWalletPi: res3.amountsPi.minRequiredWalletBalancePi,
        nonceUsed: allowanceState.nextSpendNonce,
      });
      return;
    }

    const res = executeSorobanPalmPosSpend({
      allowance: allowanceState,
      presentedLookupToken: lookupInput,
      presentedPin4: pinInput,
      liveScan: {
        pioneerHandleOrPubKey: allowanceState.pioneerHandle,
        handSide,
        anatomicalIdentityTag: `anatomy:${allowanceState.pioneerHandle}`,
        environmentalNoiseRatio: noisePct / 100,
        scanNonce: `pos-modal-${allowanceState.nextSpendNonce}`,
      },
      livenessFrames: synthesizeFlexionCaptureFrames(scenario),
      merchantId: terminalId || "pos_terminal_01",
      countryCode: "PH",
      orderSubtotalStroops: subtotalToUse,
      orderIdempotencyKey: `pos_wave_nonce_${allowanceState.nextSpendNonce}`,
      pioneerWalletBalanceStroops: BigInt(
        Math.round(walletBalancePi * 10_000_000)
      ),
      pioneerWalletSubentryCount: 2,
    });

    setAllowanceState(res.updatedAllowance);
    setLastEvalSummary({
      authorized: res.authorized,
      code: res.rejectionCode,
      envelopeDigest: res.receipt?.envelope.envelopeDigestHex ?? null,
      totalPi: res.amountsPi.buyerTotalPayablePi,
      remainingDailyPi: res.amountsPi.remainingDailyCapPi,
      minWalletPi: res.amountsPi.minRequiredWalletBalancePi,
      nonceUsed: res.receipt?.spendNonce ?? null,
    });
  };

  const handleResetAllowance = () => {
    setAllowanceState(baseAllowance);
    setPinInput("7394");
    setLookupInput("@pioneer_amina");
    setLastEvalSummary(null);
  };

  const handleRevoke = () => {
    setAllowanceState((prev) => revokeSorobanPosPalmAllowance(prev));
    setLastEvalSummary(null);
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={`${uid}-dialog-title`}
      onClose={handleDialogClose}
      className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 p-0 backdrop:bg-slate-950/80 [overscroll-behavior:contain]"
    >
      <div className="p-4 sm:p-5 space-y-4">
        {/* Header with native <form method="dialog"> close button */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
          <div className="space-y-1 min-w-0">
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-teal-300">
              <Hand className="h-3.5 w-3.5 shrink-0 text-teal-400" aria-hidden="true" />
              <span>Phase 2 Soroban POS Allowance Lab</span>
            </div>
            <h1 id={`${uid}-dialog-title`} className="text-base sm:text-lg font-bold text-white">
              1:1 @username + Palm Wave + 4-Digit PIN
            </h1>
          </div>

          <form method="dialog">
            <button
              type="submit"
              value="close"
              aria-label="Close Palm Wave POS modal"
              className="min-h-9 min-w-9 rounded-lg border border-slate-700 bg-slate-950 text-slate-300 hover:text-white inline-flex items-center justify-center cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
        </div>

        {/* Hardware Tier Selector: Phase 2 RGB vs Phase 3 USB NIR+RGB + PiVerify */}
        <div className="grid grid-cols-2 gap-2 text-xs">
          <button
            type="button"
            onClick={() => setSensorPhaseMode("PHASE2_RGB")}
            aria-pressed={sensorPhaseMode === "PHASE2_RGB"}
            className={`min-h-10 rounded-xl border px-2.5 py-1.5 font-mono font-semibold cursor-pointer ${
              sensorPhaseMode === "PHASE2_RGB"
                ? "border-teal-400 bg-teal-950/60 text-teal-200"
                : "border-slate-800 bg-slate-950 text-slate-400"
            }`}
          >
            Phase 2 · Tablet RGB (≤15 π)
          </button>
          <button
            type="button"
            onClick={() => {
              setSensorPhaseMode("PHASE3_NIR_USB");
              if (walletBalancePi < 80) setWalletBalancePi(120);
            }}
            aria-pressed={sensorPhaseMode === "PHASE3_NIR_USB"}
            className={`min-h-10 rounded-xl border px-2.5 py-1.5 font-mono font-semibold cursor-pointer ${
              sensorPhaseMode === "PHASE3_NIR_USB"
                ? "border-violet-400 bg-violet-950/60 text-violet-200"
                : "border-slate-800 bg-slate-950 text-slate-400"
            }`}
          >
            Phase 3 · USB 850nm NIR (≤100 π)
          </button>
        </div>

        {sensorPhaseMode === "PHASE3_NIR_USB" && (
          <div className="rounded-xl border border-violet-800/70 bg-violet-950/30 p-2.5 flex items-center justify-between gap-2 text-xs">
            <span className="font-mono text-violet-200">
              850nm NIR Vein Puck (&lt;265ms · ≤25 π Hands-Only · ≤100 π w/ PIN)
            </span>
            <label className="inline-flex items-center gap-1.5 font-mono text-violet-100 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={piVerifyActive}
                onChange={(e) => setPiVerifyActive(e.target.checked)}
              />
              <span>PiVerify</span>
            </label>
          </div>
        )}

        {/* Allowance Telemetry Bar */}
        <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-xs flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-slate-400">Enrolled:</span>{" "}
            <span className="text-emerald-300 font-semibold">
              {allowanceState.pioneerHandle}
            </span>{" "}
            <span className="text-slate-500">|</span>{" "}
            <span className="text-cyan-300">
              Code: {allowanceState.storeShortCode}
            </span>
          </div>
          <div>
            <span className="text-slate-400">PIN Strikes:</span>{" "}
            <span
              className={
                allowanceState.consecutiveFailedPinAttempts > 0
                  ? "text-rose-300 font-bold"
                  : "text-slate-200"
              }
            >
              {allowanceState.consecutiveFailedPinAttempts}/
              {POS_PIN_MAX_FAILED_ATTEMPTS}
            </span>{" "}
            <span className="text-slate-500">|</span>{" "}
            <span className="text-violet-300">
              Nonce #{allowanceState.nextSpendNonce}
            </span>
          </div>
        </div>

        {/* 1:1 Lookup + 4-Digit PIN Inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={`${uid}-lookup`}
              className="block text-xs font-semibold text-slate-200"
            >
              1:1 @username or Short-Code
            </label>
            <input
              id={`${uid}-lookup`}
              type="text"
              autoFocus
              autoComplete="off"
              value={lookupInput}
              onChange={(e) => setLookupInput(e.target.value)}
              className="mt-1 w-full min-h-10 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
            />
            <div className="mt-1 text-[11px] text-slate-400 font-mono">
              Try @pioneer_amina or {allowanceState.storeShortCode}
            </div>
          </div>

          <div>
            <label
              htmlFor={`${uid}-pin4`}
              className="block text-xs font-semibold text-slate-200"
            >
              4-Digit Customer POS PIN
            </label>
            <input
              id={`${uid}-pin4`}
              type="password"
              inputMode="numeric"
              pattern="[0-9]{4}"
              maxLength={4}
              autoComplete="off"
              value={pinInput}
              onChange={(e) =>
                setPinInput(e.target.value.replace(/\D/g, "").slice(0, 4))
              }
              className="mt-1 w-full min-h-10 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm tracking-widest text-amber-300"
            />
            <div className="mt-1 text-[11px] text-slate-400 font-mono">
              Demo PIN: 7394 (3 wrong tries -&gt; 15m lock)
            </div>
          </div>
        </div>

        {/* Palm Hand, Noise & Footprint Reserve Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 space-y-1">
            <label htmlFor={`${uid}-hand`} className="block text-slate-300">
              Scanned Palm
            </label>
            <select
              id={`${uid}-hand`}
              value={handSide}
              onChange={(e) => setHandSide(e.target.value as PalmHandSide)}
              className="w-full min-h-8 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
            >
              <option value="LEFT_PALM">Left Palm</option>
              <option value="RIGHT_PALM">Right Palm</option>
            </select>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 space-y-1">
            <label htmlFor={`${uid}-pad`} className="block text-slate-300">
              Flexion PAD
            </label>
            <select
              id={`${uid}-pad`}
              value={scenario}
              onChange={(e) =>
                setScenario(e.target.value as PresentationAttackScenario)
              }
              className="w-full min-h-8 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
            >
              <option value="LIVE_FLEXION_GESTURE">Live Curl (Pass)</option>
              <option value="STATIC_PHOTO_PRINTOUT">Photo Spoof</option>
              <option value="OLED_SCREEN_REPLAY">Screen Spoof</option>
            </select>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 space-y-1">
            <div className="flex justify-between">
              <label htmlFor={`${uid}-wbal`} className="text-slate-300">
                Wallet Bal
              </label>
              <span className="font-mono text-cyan-300">{walletBalancePi} π</span>
            </div>
            <input
              id={`${uid}-wbal`}
              type="range"
              min={1}
              max={160}
              step={1}
              value={walletBalancePi}
              onChange={(e) => setWalletBalancePi(Number(e.target.value))}
              className="w-full cursor-pointer"
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 space-y-1 text-xs">
          <div className="flex justify-between">
            <label htmlFor={`${uid}-noise`} className="text-slate-300">
              Ambient Counter Glare / Callus Noise
            </label>
            <span className="font-mono text-emerald-300">{noisePct}%</span>
          </div>
          <input
            id={`${uid}-noise`}
            type="range"
            min={0}
            max={25}
            step={1}
            value={noisePct}
            onChange={(e) => setNoisePct(Number(e.target.value))}
            className="w-full cursor-pointer"
          />
        </div>

        {/* Verdict Output */}
        {lastEvalSummary && (
          <div
            role="status"
            className={`rounded-xl border p-3 font-mono text-xs space-y-1.5 ${
              lastEvalSummary.authorized
                ? "border-emerald-700/80 bg-emerald-950/50 text-emerald-100"
                : "border-rose-700/80 bg-rose-950/50 text-rose-100"
            }`}
          >
            <div className="flex items-center justify-between gap-2 font-bold">
              <span className="inline-flex items-center gap-1.5">
                {lastEvalSummary.authorized ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {lastEvalSummary.authorized
                    ? `SOROBAN ALLOWANCE VERIFIED (Nonce #${lastEvalSummary.nonceUsed})`
                    : `BLOCKED: ${lastEvalSummary.code}`}
                </span>
              </span>
              <span>{lastEvalSummary.totalPi} π</span>
            </div>
            <div className="text-[11px] opacity-90">
              Remaining 25 π Daily Cap: {lastEvalSummary.remainingDailyPi} π ·
              Min Reserve Guard: {lastEvalSummary.minWalletPi} π
            </div>
            {lastEvalSummary.envelopeDigest && (
              <div className="text-[11px] text-cyan-200 break-all">
                Soroban Digest: {lastEvalSummary.envelopeDigest}
              </div>
            )}
          </div>
        )}

        {/* Action Buttons */}
        <div className="space-y-2 pt-1">
          <button
            type="button"
            onClick={handleAuthorizeWave}
            className="w-full min-h-11 rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Verify Palm Wave + 4-Digit PIN Allowance</span>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleRevoke}
              className="min-h-10 rounded-xl border border-rose-800/80 bg-rose-950/40 hover:border-rose-600 text-rose-200 font-mono text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>1-Tap Revoke</span>
            </button>
            <button
              type="button"
              onClick={handleResetAllowance}
              className="min-h-10 rounded-xl border border-slate-700 bg-slate-950 hover:border-slate-600 text-slate-200 font-mono text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Reset Demo State</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              handleDialogClose();
              onSwitchToDirectU2U();
            }}
            className="w-full min-h-10 rounded-xl border border-cyan-700/80 bg-cyan-950/40 hover:border-cyan-500 text-cyan-200 font-mono text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <QrCode className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Settle Live Register Order via Direct U2U Pi QR</span>
          </button>
        </div>
      </div>
    </dialog>
  );
}
