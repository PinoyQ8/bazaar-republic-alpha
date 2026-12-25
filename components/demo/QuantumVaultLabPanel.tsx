// Location: components/demo/QuantumVaultLabPanel.tsx
// Interactive RFC-003 Phase 0 Quantum Vault Lab for /demo/test-lab.
// Executes real client-side NIST FIPS 204 (ML-DSA-65) and FIPS 203 (ML-KEM-768)
// using @noble/post-quantum. Zero backend calls, zero Pi passphrase access.

"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import type { LocaleCode } from "@/lib/i18n/translations";
import {
  BQV_COMPLIANCE_NOTICE,
  bytesToHex,
  generateBqvSigningKeypair,
  runBqvKemRoundTrip,
  signBqvMessage,
  verifyBqvSignature,
  zeroizeBytes,
  type BqvKemRoundTripResult,
} from "@/lib/pqc/quantumVaultEngine";

interface BqvCopy {
  heading: string;
  badge: string;
  subtitle: string;
  messageLabel: string;
  signBtn: string;
  tamperBtn: string;
  kemBtn: string;
  pubkeyCommit: string;
  sigSize: string;
  verifyLabel: string;
  kemResultLabel: string;
  compliance: string;
}

const BQV_I18N: Record<LocaleCode, BqvCopy> = {
  en: {
    heading: "Bazaar Quantum Vault (BQV) · Phase 0",
    badge: "RFC-003 · FIPS 204 / 203",
    subtitle:
      "Live client-side ML-DSA-65 signing with 32-byte on-chain hash commitment plus ML-KEM-768 key encapsulation.",
    messageLabel: "Payload to Sign (Escrow / DAO Ballot)",
    signBtn: "Generate ML-DSA-65 & Sign",
    tamperBtn: "Test Tamper Rejection",
    kemBtn: "Run ML-KEM-768 Round-Trip",
    pubkeyCommit: "32-Byte SHA-256 PubKey Commit",
    sigSize: "ML-DSA-65 Signature Size",
    verifyLabel: "Verification",
    kemResultLabel: "ML-KEM-768 Encapsulate / Decapsulate",
    compliance: BQV_COMPLIANCE_NOTICE,
  },
  tl: {
    heading: "Bazaar Quantum Vault (BQV) · Phase 0",
    badge: "RFC-003 · FIPS 204 / 203",
    subtitle:
      "Live na ML-DSA-65 signing sa browser na may 32-byte hash commitment at ML-KEM-768 key encapsulation.",
    messageLabel: "Mensahe para Pirmahan (Escrow / DAO Ballot)",
    signBtn: "Gumawa ng ML-DSA-65 at Pirmahan",
    tamperBtn: "Subukan ang Tamper Rejection",
    kemBtn: "Patakbuhin ang ML-KEM-768",
    pubkeyCommit: "32-Byte SHA-256 PubKey Commit",
    sigSize: "Laki ng ML-DSA-65 Signature",
    verifyLabel: "Beripikasyon",
    kemResultLabel: "ML-KEM-768 Shared Secret Match",
    compliance:
      "BAZAAR QUANTUM VAULT KEY — HIWALAY SA IYONG PI WALLET PASSPHRASE",
  },
  ar: {
    heading: "خزنة بازار الكمية (BQV) · المرحلة 0",
    badge: "RFC-003 · FIPS 204 / 203",
    subtitle:
      "توقيع ML-DSA-65 محلي داخل المتصفح مع التزام تجزئة 32 بايت وتغليف مفاتيح ML-KEM-768.",
    messageLabel: "الرسالة المراد توقيعها (الضمان / تصويت DAO)",
    signBtn: "توليد ML-DSA-65 وتوقيع",
    tamperBtn: "اختبار رفض التلاعب",
    kemBtn: "تشغيل اختبار ML-KEM-768",
    pubkeyCommit: "التزام المفتاح العام SHA-256 (32 بايت)",
    sigSize: "حجم توقيع ML-DSA-65",
    verifyLabel: "التحقق",
    kemResultLabel: "تطابق السر المشترك ML-KEM-768",
    compliance: "مفتاح خزنة بازار الكمية — منفصل تماماً عن عبارة محفظة Pi",
  },
  es: {
    heading: "Bóveda Cuántica Bazaar (BQV) · Fase 0",
    badge: "RFC-003 · FIPS 204 / 203",
    subtitle:
      "Firma ML-DSA-65 local con compromiso hash de 32 bytes y encapsulación ML-KEM-768.",
    messageLabel: "Carga a Firmar (Escrow / Voto DAO)",
    signBtn: "Generar ML-DSA-65 y Firmar",
    tamperBtn: "Probar Rechazo de Alteración",
    kemBtn: "Ejecutar Prueba ML-KEM-768",
    pubkeyCommit: "Commit SHA-256 de Clave Pública (32 B)",
    sigSize: "Tamaño de Firma ML-DSA-65",
    verifyLabel: "Verificación",
    kemResultLabel: "Coincidencia ML-KEM-768",
    compliance:
      "CLAVE DE BÓVEDA CUÁNTICA BAZAAR — SEPARADA DE TU FRASE DE PI WALLET",
  },
  id: {
    heading: "Bazaar Quantum Vault (BQV) · Fase 0",
    badge: "RFC-003 · FIPS 204 / 203",
    subtitle:
      "Penandatanganan ML-DSA-65 lokal dengan komitmen hash 32 byte dan enkapsulasi kunci ML-KEM-768.",
    messageLabel: "Pesan untuk Ditandatangani (Escrow / DAO)",
    signBtn: "Buat ML-DSA-65 & Tandatangani",
    tamperBtn: "Uji Penolakan Manipulasi",
    kemBtn: "Jalankan Uji ML-KEM-768",
    pubkeyCommit: "Commit PubKey SHA-256 (32 Byte)",
    sigSize: "Ukuran Tanda Tangan ML-DSA-65",
    verifyLabel: "Verifikasi",
    kemResultLabel: "Kecocokan Rahasia ML-KEM-768",
    compliance:
      "KUNCI BAZAAR QUANTUM VAULT — TERPISAH DARI FRASA PI WALLET ANDA",
  },
  zh: {
    heading: "Bazaar 量子金库 (BQV) · 阶段 0",
    badge: "RFC-003 · FIPS 204 / 203",
    subtitle: "浏览器端实时 ML-DSA-65 签名（32 字节链上哈希承诺）与 ML-KEM-768 密钥封装演示。",
    messageLabel: "待签名载荷（托管 / DAO 投票）",
    signBtn: "生成 ML-DSA-65 并签名",
    tamperBtn: "测试篡改拦截",
    kemBtn: "运行 ML-KEM-768 往返测试",
    pubkeyCommit: "32 字节 SHA-256 公钥承诺",
    sigSize: "ML-DSA-65 签名大小",
    verifyLabel: "验签结果",
    kemResultLabel: "ML-KEM-768 共享密钥匹配",
    compliance: "BAZAAR 量子金库密钥 — 与您的 PI 钱包助记词完全分离",
  },
};

interface DsaRunState {
  pubkeyBytes: number;
  pubkeyHashHex: string;
  sigBytes: number;
  sigPrefixHex: string;
  verifiedOriginal: boolean;
  verifiedTampered: boolean | null;
  elapsedMs: number;
  message: string;
  publicKey: Uint8Array;
  signature: Uint8Array;
}

export default function QuantumVaultLabPanel() {
  const { locale } = useLanguage();
  const copy = BQV_I18N[locale] ?? BQV_I18N.en;

  const [payload, setPayload] = useState("BZR_DAO_BALLOT:PROP_001:YES:0.1PI");
  const [busy, setBusy] = useState(false);
  const [dsaState, setDsaState] = useState<BqvCopy | null>(null);
  const [dsaResult, setDsaResult] = useState<DsaRunState | null>(null);
  const [kemResult, setKemResult] = useState<BqvKemRoundTripResult | null>(null);
  void dsaState;

  const handleGenerateAndSign = async () => {
    setBusy(true);
    try {
      const start = performance.now();
      const kp = await generateBqvSigningKeypair();
      const signature = signBqvMessage(payload, kp.secretKey);
      const verified = verifyBqvSignature(payload, signature, kp.publicKey);
      // Immediately zeroize expanded secret key per RFC-003 §9
      zeroizeBytes(kp.secretKey);
      const elapsedMs = Math.max(1, Math.round(performance.now() - start));

      setDsaResult({
        pubkeyBytes: kp.publicKey.length,
        pubkeyHashHex: kp.publicKeyHashHex,
        sigBytes: signature.length,
        sigPrefixHex: bytesToHex(signature.slice(0, 16)),
        verifiedOriginal: verified,
        verifiedTampered: null,
        elapsedMs,
        message: payload,
        publicKey: kp.publicKey,
        signature,
      });
      setDsaState(copy);
    } finally {
      setBusy(false);
    }
  };

  const handleTamperTest = () => {
    if (!dsaResult) return;
    const tampered = `${dsaResult.message}_TAMPERED`;
    const ok = verifyBqvSignature(
      tampered,
      dsaResult.signature,
      dsaResult.publicKey
    );
    setDsaResult((prev) => (prev ? { ...prev, verifiedTampered: ok } : prev));
  };

  const handleKemRoundTrip = async () => {
    setBusy(true);
    try {
      const res = await runBqvKemRoundTrip();
      setKemResult(res);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-3.5">
      <div className="rounded-2xl border border-cyan-800/70 bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
            <KeyRound className="w-4 h-4 shrink-0" />
            <span>{copy.heading}</span>
          </h2>
          <span className="rounded-md border border-cyan-700/70 bg-cyan-950/60 px-2 py-0.5 font-mono text-[10px] font-bold text-cyan-200">
            {copy.badge}
          </span>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">{copy.subtitle}</p>

        <div className="rounded-xl border border-amber-700/60 bg-amber-950/35 px-3 py-2 text-[11px] font-mono text-amber-200 flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
          <span>{copy.compliance}</span>
        </div>

        <label className="block space-y-1">
          <span className="font-mono text-[10px] uppercase text-slate-400">
            {copy.messageLabel}
          </span>
          <input
            type="text"
            value={payload}
            onChange={(e) => setPayload(e.target.value)}
            className="w-full min-h-10 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <button
            type="button"
            disabled={busy || !payload.trim()}
            onClick={() => void handleGenerateAndSign()}
            className="min-h-11 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-mono text-[11px] font-bold uppercase px-3 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>{copy.signBtn}</span>
          </button>

          <button
            type="button"
            disabled={busy || !dsaResult}
            onClick={handleTamperTest}
            className="min-h-11 rounded-xl border border-rose-700/70 bg-rose-950/40 hover:bg-rose-950/70 disabled:opacity-40 text-rose-200 font-mono text-[11px] font-bold uppercase px-3 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <XCircle className="w-4 h-4 shrink-0" />
            <span>{copy.tamperBtn}</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleKemRoundTrip()}
            className="min-h-11 rounded-xl border border-emerald-700/70 bg-emerald-950/40 hover:bg-emerald-950/70 disabled:opacity-50 text-emerald-200 font-mono text-[11px] font-bold uppercase px-3 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Lock className="w-4 h-4 shrink-0" />
            <span>{copy.kemBtn}</span>
          </button>
        </div>

        {dsaResult && (
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">{copy.pubkeyCommit}</span>
              <span className="text-emerald-300">
                {dsaResult.pubkeyBytes} B → 32 B ({dsaResult.elapsedMs} ms)
              </span>
            </div>
            <div className="text-slate-200 break-all">{dsaResult.pubkeyHashHex}</div>

            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800">
              <span className="text-slate-400">{copy.sigSize}</span>
              <span className="text-cyan-300">
                {dsaResult.sigBytes} B · {dsaResult.sigPrefixHex}…
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800">
              <span className="text-slate-400">{copy.verifyLabel}</span>
              <span className="flex items-center gap-1 text-emerald-400 font-bold">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                {dsaResult.verifiedOriginal ? "VALID (ML-DSA-65)" : "INVALID"}
              </span>
            </div>

            {dsaResult.verifiedTampered !== null && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-400">Tampered Payload</span>
                <span
                  className={`font-bold ${
                    !dsaResult.verifiedTampered
                      ? "text-emerald-400"
                      : "text-rose-400"
                  }`}
                >
                  {!dsaResult.verifiedTampered
                    ? "REJECTED (SAFE)"
                    : "UNEXPECTED PASS"}
                </span>
              </div>
            )}
          </div>
        )}

        {kemResult && (
          <div className="rounded-xl border border-emerald-800/60 bg-emerald-950/30 p-3 font-mono text-[11px] space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-slate-300">{copy.kemResultLabel}</span>
              <span
                className={`font-bold ${
                  kemResult.sharedSecretsMatch
                    ? "text-emerald-300"
                    : "text-rose-300"
                }`}
              >
                {kemResult.sharedSecretsMatch ? "MATCHED" : "MISMATCH"}
              </span>
            </div>
            <div className="text-slate-400">
              CT: {kemResult.encapsulatedBytes} B · Secret:{" "}
              {kemResult.sharedSecretBytes} B · FP:{" "}
              <span className="text-emerald-200">
                {kemResult.sharedSecretFingerprintHex}
              </span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
