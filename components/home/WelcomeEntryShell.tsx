// Location: components/home/WelcomeEntryShell.tsx
// Clean, calm entry experience separating:
//   1. First-Time Pioneers (guided Web3 welcome + single Pi Sign-In CTA + free Virtual Lab)
//   2. Returning Pioneers ("Welcome back, @user" + 1-tap resume + quick shortcuts)
//   3. SoloHost Node Operators (cleanly tucked behind the "SoloHost Node" tab — zero mixing!)
// Full Global 6 + RTL support, 384px Samsung S23 Ultra mobile-first layout.

"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Fingerprint,
  FlaskConical,
  Globe,
  GraduationCap,
  Loader2,
  QrCode,
  Scale,
  Server,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  User,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { useIsMainnet } from "@/context/RealmContext";
import type { LocaleCode } from "@/lib/i18n/translations";
import { SoloHostLoginGate } from "@/components/auth/SoloHostLoginGate";
import type { ApprovedChallengeResult } from "@/components/auth/SoloHostQrModal";
import {
  FrozenRecoveryCallout,
  isFrozenSignInError,
} from "@/components/auth/FrozenRecoveryCallout";

interface SavedPioneerHint {
  uid?: string;
  username?: string;
  tier?: string;
}

export interface WelcomeEntryShellProps {
  isPiBrowserEnv: boolean;
  isAuthenticated: boolean;
  activeUsername?: string | null;
  activeTier?: string | null;
  requiresPassportVerification: boolean;
  safeNextPath: string;
  isSigningIn: boolean;
  oauthRedirecting: boolean;
  authNotice: string | null;
  oauthNotice: string | null;
  onPiBrowserSignIn: () => void;
  onWebOAuthSignIn: () => void;
  onSoloHostApproved: (result: ApprovedChallengeResult) => void;
}

interface WelcomeCopy {
  tabPioneer: string;
  tabSoloHost: string;
  mainnetBadge: string;
  testnetBadge: string;
  welcomeTitle: string;
  welcomeSubtitle: string;
  pillEscrowTitle: string;
  pillEscrowSub: string;
  pillCourtTitle: string;
  pillCourtSub: string;
  pillLangTitle: string;
  pillLangSub: string;
  signInBtn: string;
  signingInBtn: string;
  verifyPassportBtn: string;
  tryVirtualLabBtn: string;
  welcomeBackEyebrow: string;
  welcomeBackPrefix: string;
  welcomeBackSub: string;
  openDashboardBtn: string;
  continueAsBtn: string;
  notYouBtn: string;
  shortcutAcademy: string;
  shortcutVirtualLab: string;
  shortcutTestLab: string;
  shortcutExplorer: string;
  soloHostEyebrow: string;
  soloHostTitle: string;
  soloHostSub: string;
  openScanBridgeBtn: string;
  passportNoticeTitle: string;
  footerHintPi: string;
  footerHintWeb: string;
}

const WELCOME_COPY: Record<LocaleCode, WelcomeCopy> = {
  en: {
    tabPioneer: "Pioneer",
    tabSoloHost: "SoloHost Node",
    mainnetBadge: "Bazaar Republic · Mainnet",
    testnetBadge: "Bazaar Academy · Testnet",
    welcomeTitle: "Pi-native trust, escrow & Web3 learning.",
    welcomeSubtitle:
      "Start risk-free in our Virtual Marketplace Lab or sign in with Pi to unlock protected 48-hour escrow and governance tools.",
    pillEscrowTitle: "48h Escrow",
    pillEscrowSub: "Protected trades",
    pillCourtTitle: "5-Elder Court",
    pillCourtSub: "Fair disputes",
    pillLangTitle: "Global 6",
    pillLangSub: "EN · TL · AR · ES · ID · ZH",
    signInBtn: "Sign in with Pi",
    signingInBtn: "Connecting to Pi…",
    verifyPassportBtn: "Verify Passport with Pi",
    tryVirtualLabBtn: "Try Virtual Market Lab (No Sign-In)",
    welcomeBackEyebrow: "Returning Pioneer",
    welcomeBackPrefix: "Welcome back",
    welcomeBackSub: "Pick up right where you left off across Bazaar Republic.",
    openDashboardBtn: "Open Dashboard",
    continueAsBtn: "Continue with Pi as",
    notYouBtn: "Not you? Clear hint",
    shortcutAcademy: "Academy",
    shortcutVirtualLab: "Virtual Lab",
    shortcutTestLab: "Test-Lab & BQV",
    shortcutExplorer: "Explorer",
    soloHostEyebrow: "Operator Access",
    soloHostTitle: "SoloHost Node Console",
    soloHostSub:
      "Dedicated QR & Passkey sign-in for SoloHost desktop nodes and merchant counter terminals.",
    openScanBridgeBtn: "Open Mobile /scan QR Bridge",
    passportNoticeTitle: "Passport Verification Required",
    footerHintPi: "Pi Browser detected — instant native sign-in",
    footerHintWeb: "Standard browser — uses official Pi Sign-In",
  },
  tl: {
    tabPioneer: "Pioneer",
    tabSoloHost: "SoloHost Node",
    mainnetBadge: "Bazaar Republic · Mainnet",
    testnetBadge: "Bazaar Academy · Testnet",
    welcomeTitle: "Tiwala, escrow at pagkatuto sa Web3 gamit ang Pi.",
    welcomeSubtitle:
      "Subukan muna ang Virtual Marketplace Lab nang walang risk o mag-sign in gamit ang Pi para sa 48h escrow at governance tools.",
    pillEscrowTitle: "48h Escrow",
    pillEscrowSub: "Ligtas na bayaran",
    pillCourtTitle: "5-Elder Court",
    pillCourtSub: "Patas na hatol",
    pillLangTitle: "Global 6",
    pillLangSub: "6 na wika",
    signInBtn: "Mag-sign in gamit ang Pi",
    signingInBtn: "Kumokonekta sa Pi…",
    verifyPassportBtn: "I-verify ang Passport gamit ang Pi",
    tryVirtualLabBtn: "Subukan ang Virtual Lab (Walang Sign-In)",
    welcomeBackEyebrow: "Nagbabalik na Pioneer",
    welcomeBackPrefix: "Maligayang pagbabalik",
    welcomeBackSub: "Ipagpatuloy ang iyong progress sa Bazaar Republic.",
    openDashboardBtn: "Buksan ang Dashboard",
    continueAsBtn: "Magpatuloy bilang",
    notYouBtn: "Hindi ikaw? I-clear",
    shortcutAcademy: "Academy",
    shortcutVirtualLab: "Virtual Lab",
    shortcutTestLab: "Test-Lab at BQV",
    shortcutExplorer: "Explorer",
    soloHostEyebrow: "Para sa Operator",
    soloHostTitle: "SoloHost Node Console",
    soloHostSub:
      "Hiwalay na QR at Passkey sign-in para sa SoloHost desktop nodes at merchant terminals.",
    openScanBridgeBtn: "Buksan ang /scan QR Bridge",
    passportNoticeTitle: "Kailangan ng Passport Verification",
    footerHintPi: "Na-detect ang Pi Browser — mabilis na sign-in",
    footerHintWeb: "Standard browser — opisyal na Pi Sign-In",
  },
  ar: {
    tabPioneer: "رائد Pi",
    tabSoloHost: "عقدة SoloHost",
    mainnetBadge: "بازار ريبابليك · الشبكة الرئيسية",
    testnetBadge: "أكاديمية بازار · شبكة الاختبار",
    welcomeTitle: "ثقة وضمان وتعلّم Web3 عبر Pi.",
    welcomeSubtitle:
      "ابدأ مجاناً في مختبر السوق الافتراضي أو سجّل الدخول عبر Pi لفتح ضمان 48 ساعة وأدوات الحوكمة.",
    pillEscrowTitle: "ضمان 48 س",
    pillEscrowSub: "صفقات محمية",
    pillCourtTitle: "محكمة 5 شيوخ",
    pillCourtSub: "تحكيم عادل",
    pillLangTitle: "6 لغات",
    pillLangSub: "دعم RTL كامل",
    signInBtn: "تسجيل الدخول عبر Pi",
    signingInBtn: "جارٍ الاتصال بـ Pi…",
    verifyPassportBtn: "تأكيد الجواز عبر Pi",
    tryVirtualLabBtn: "جرّب المختبر الافتراضي (بدون دخول)",
    welcomeBackEyebrow: "رائد عائد",
    welcomeBackPrefix: "أهلاً بعودتك",
    welcomeBackSub: "أكمل من حيث توقفت في بازار ريبابليك.",
    openDashboardBtn: "فتح لوحة التحكم",
    continueAsBtn: "المتابعة باسم",
    notYouBtn: "لست أنت؟ مسح",
    shortcutAcademy: "الأكاديمية",
    shortcutVirtualLab: "المختبر الافتراضي",
    shortcutTestLab: "مختبر BQV",
    shortcutExplorer: "المستكشف",
    soloHostEyebrow: "دخول المشغّل",
    soloHostTitle: "لوحة عقدة SoloHost",
    soloHostSub:
      "تسجيل دخول مخصص برمز QR ومفتاح Passkey لعُقد SoloHost المكتبية ونقاط البيع.",
    openScanBridgeBtn: "فتح جسر QR (/scan)",
    passportNoticeTitle: "مطلوب التحقق من الجواز",
    footerHintPi: "تم اكتشاف متصفح Pi — دخول فوري",
    footerHintWeb: "متصفح عادي — يستخدم Pi Sign-In الرسمي",
  },
  es: {
    tabPioneer: "Pionero",
    tabSoloHost: "Nodo SoloHost",
    mainnetBadge: "Bazaar Republic · Mainnet",
    testnetBadge: "Academia Bazaar · Testnet",
    welcomeTitle: "Confianza, escrow y aprendizaje Web3 en Pi.",
    welcomeSubtitle:
      "Prueba gratis el Laboratorio Virtual o inicia sesión con Pi para usar escrow de 48h y herramientas de gobernanza.",
    pillEscrowTitle: "Escrow 48h",
    pillEscrowSub: "Pagos protegidos",
    pillCourtTitle: "5 Ancianos",
    pillCourtSub: "Disputas justas",
    pillLangTitle: "Global 6",
    pillLangSub: "6 idiomas",
    signInBtn: "Iniciar sesión con Pi",
    signingInBtn: "Conectando con Pi…",
    verifyPassportBtn: "Verificar Pasaporte con Pi",
    tryVirtualLabBtn: "Probar Laboratorio Virtual (Sin cuenta)",
    welcomeBackEyebrow: "Pionero que regresa",
    welcomeBackPrefix: "Bienvenido de nuevo",
    welcomeBackSub: "Continúa justo donde lo dejaste en Bazaar Republic.",
    openDashboardBtn: "Abrir Panel",
    continueAsBtn: "Continuar como",
    notYouBtn: "¿No eres tú? Borrar",
    shortcutAcademy: "Academia",
    shortcutVirtualLab: "Lab Virtual",
    shortcutTestLab: "Test-Lab y BQV",
    shortcutExplorer: "Explorador",
    soloHostEyebrow: "Acceso Operador",
    soloHostTitle: "Consola SoloHost",
    soloHostSub:
      "Acceso QR y Passkey exclusivo para nodos de escritorio y terminales POS.",
    openScanBridgeBtn: "Abrir puente QR (/scan)",
    passportNoticeTitle: "Se requiere verificar Pasaporte",
    footerHintPi: "Pi Browser detectado — acceso instantáneo",
    footerHintWeb: "Navegador estándar — usa Pi Sign-In oficial",
  },
  id: {
    tabPioneer: "Pioneer",
    tabSoloHost: "Node SoloHost",
    mainnetBadge: "Bazaar Republic · Mainnet",
    testnetBadge: "Akademi Bazaar · Testnet",
    welcomeTitle: "Kepercayaan, escrow & belajar Web3 di Pi.",
    welcomeSubtitle:
      "Coba Lab Marketplace Virtual tanpa risiko atau masuk dengan Pi untuk escrow 48 jam dan tata kelola.",
    pillEscrowTitle: "Escrow 48j",
    pillEscrowSub: "Transaksi aman",
    pillCourtTitle: "5 Tetua",
    pillCourtSub: "Arbitrase adil",
    pillLangTitle: "Global 6",
    pillLangSub: "6 bahasa",
    signInBtn: "Masuk dengan Pi",
    signingInBtn: "Menghubungkan ke Pi…",
    verifyPassportBtn: "Verifikasi Paspor via Pi",
    tryVirtualLabBtn: "Coba Lab Virtual (Tanpa Login)",
    welcomeBackEyebrow: "Pioneer Kembali",
    welcomeBackPrefix: "Selamat datang kembali",
    welcomeBackSub: "Lanjutkan aktivitas Anda di Bazaar Republic.",
    openDashboardBtn: "Buka Dashboard",
    continueAsBtn: "Lanjutkan sebagai",
    notYouBtn: "Bukan Anda? Hapus",
    shortcutAcademy: "Akademi",
    shortcutVirtualLab: "Lab Virtual",
    shortcutTestLab: "Test-Lab & BQV",
    shortcutExplorer: "Explorer",
    soloHostEyebrow: "Akses Operator",
    soloHostTitle: "Konsol Node SoloHost",
    soloHostSub:
      "Login QR & Passkey khusus untuk node desktop SoloHost dan terminal POS.",
    openScanBridgeBtn: "Buka Jembatan QR (/scan)",
    passportNoticeTitle: "Perlu Verifikasi Paspor",
    footerHintPi: "Pi Browser terdeteksi — login instan",
    footerHintWeb: "Browser standar — memakai Pi Sign-In resmi",
  },
  zh: {
    tabPioneer: "先锋用户",
    tabSoloHost: "SoloHost 节点",
    mainnetBadge: "Bazaar Republic · 主网",
    testnetBadge: "Bazaar 学院 · 测试网",
    welcomeTitle: "基于 Pi 的信任、托管与 Web3 实践。",
    welcomeSubtitle:
      "可免登录体验虚拟市场实验室，或使用 Pi 登录解锁 48 小时托管与治理工具。",
    pillEscrowTitle: "48h 托管",
    pillEscrowSub: "安全交易",
    pillCourtTitle: "五长老仲裁",
    pillCourtSub: "公平裁决",
    pillLangTitle: "全球 6 语言",
    pillLangSub: "支持阿语 RTL",
    signInBtn: "使用 Pi 登录",
    signingInBtn: "正在连接 Pi…",
    verifyPassportBtn: "使用 Pi 验证通行证",
    tryVirtualLabBtn: "体验虚拟市场实验室（免登录）",
    welcomeBackEyebrow: "老先锋回归",
    welcomeBackPrefix: "欢迎回来",
    welcomeBackSub: "继续你在 Bazaar Republic 的进度。",
    openDashboardBtn: "打开控制台",
    continueAsBtn: "继续以",
    notYouBtn: "不是你？清除",
    shortcutAcademy: "学院",
    shortcutVirtualLab: "虚拟实验室",
    shortcutTestLab: "测试台与 BQV",
    shortcutExplorer: "浏览器",
    soloHostEyebrow: "节点运维入口",
    soloHostTitle: "SoloHost 节点控制台",
    soloHostSub: "专用于 SoloHost 桌面节点与商户收银终端的 QR 和通行密钥登录。",
    openScanBridgeBtn: "打开手机 /scan 扫码桥",
    passportNoticeTitle: "需要验证共和国通行证",
    footerHintPi: "已检测到 Pi 浏览器 — 支持一键登录",
    footerHintWeb: "普通浏览器 — 使用官方 Pi Sign-In",
  },
};

export default function WelcomeEntryShell({
  isPiBrowserEnv,
  isAuthenticated,
  activeUsername,
  activeTier,
  requiresPassportVerification,
  safeNextPath,
  isSigningIn,
  oauthRedirecting,
  authNotice,
  oauthNotice,
  onPiBrowserSignIn,
  onWebOAuthSignIn,
  onSoloHostApproved,
}: WelcomeEntryShellProps) {
  const { locale } = useLanguage();
  const isMainnet = useIsMainnet();
  const copy = WELCOME_COPY[locale] ?? WELCOME_COPY.en;

  const [entryMode, setEntryMode] = useState<"pioneer" | "solohost">("pioneer");
  const [savedHint, setSavedHint] = useState<SavedPioneerHint | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get("mode")?.toLowerCase() === "solohost") {
        setEntryMode("solohost");
      }
      const raw = window.localStorage.getItem("pi_auth_user");
      if (raw) {
        const parsed = JSON.parse(raw) as SavedPioneerHint;
        if (parsed && (parsed.username || parsed.uid)) {
          setSavedHint(parsed);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const returningUsername =
    (isAuthenticated && activeUsername) || savedHint?.username || null;
  const returningTier =
    (isAuthenticated && activeTier) || savedHint?.tier || null;
  const isReturning = Boolean(isAuthenticated || returningUsername);

  const busy = isSigningIn || oauthRedirecting;
  const activeNotice = isPiBrowserEnv ? authNotice : oauthNotice || authNotice;

  const handlePrimarySignIn = () => {
    if (isPiBrowserEnv) {
      onPiBrowserSignIn();
    } else {
      onWebOAuthSignIn();
    }
  };

  const handleClearHint = () => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem("pi_auth_user");
      } catch {
        // Ignore storage errors
      }
    }
    setSavedHint(null);
  };

  const shortcuts = [
    {
      href: "/academy",
      label: copy.shortcutAcademy,
      icon: GraduationCap,
      accent: "text-cyan-300",
    },
    {
      href: "/academy/marketplace",
      label: copy.shortcutVirtualLab,
      icon: ShoppingBag,
      accent: "text-emerald-300",
    },
    {
      href: "/demo/test-lab",
      label: copy.shortcutTestLab,
      icon: FlaskConical,
      accent: "text-amber-300",
    },
    {
      href: "/explorer",
      label: copy.shortcutExplorer,
      icon: Activity,
      accent: "text-violet-300",
    },
  ];

  return (
    <div className="w-full min-w-0 max-w-md mx-auto py-4 space-y-3.5 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
      {/* Clean 2-Mode Switcher: keeps Pioneer & SoloHost completely separated */}
      <div
        role="tablist"
        aria-label="Sign-in mode"
        className="grid grid-cols-2 gap-1 rounded-xl border border-slate-800 bg-slate-900/90 p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={entryMode === "pioneer"}
          onClick={() => setEntryMode("pioneer")}
          className={`min-h-10 rounded-lg font-mono text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
            entryMode === "pioneer"
              ? "bg-emerald-500 text-slate-950"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <User className="w-3.5 h-3.5 shrink-0" />
          <span>{copy.tabPioneer}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={entryMode === "solohost"}
          onClick={() => setEntryMode("solohost")}
          className={`min-h-10 rounded-lg font-mono text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
            entryMode === "solohost"
              ? "bg-amber-500 text-slate-950"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Server className="w-3.5 h-3.5 shrink-0" />
          <span>{copy.tabSoloHost}</span>
        </button>
      </div>

      {/* MODE 1: PIONEER (First-Time Welcome OR Returning Pioneer) */}
      {entryMode === "pioneer" ? (
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-5">
          {/* Realm Badge */}
          <div className="flex items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                isMainnet
                  ? "border-emerald-700/70 bg-emerald-950/50 text-emerald-300"
                  : "border-cyan-700/70 bg-cyan-950/50 text-cyan-300"
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>{isMainnet ? copy.mainnetBadge : copy.testnetBadge}</span>
            </span>

            {isReturning && returningTier && (
              <span className="rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                {returningTier}
              </span>
            )}
          </div>

          {isReturning ? (
            /* ---- RETURNING PIONEER LANDING ---- */
            <div className="space-y-4">
              <div className="space-y-1">
                <p className="font-mono text-[10px] uppercase tracking-wider text-emerald-400">
                  {copy.welcomeBackEyebrow}
                </p>
                <h1 className="text-xl font-bold text-slate-50 tracking-tight break-words">
                  {copy.welcomeBackPrefix}
                  {returningUsername ? `, @${returningUsername}` : ""}
                </h1>
                <p className="text-xs text-slate-400 leading-relaxed">
                  {copy.welcomeBackSub}
                </p>
              </div>

              {requiresPassportVerification && (
                <div
                  role="status"
                  aria-live="polite"
                  className="rounded-xl border border-amber-700/70 bg-amber-950/35 p-3 flex items-start gap-2 text-xs text-amber-100"
                >
                  <ShieldAlert className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
                  <span className="leading-relaxed">
                    {copy.passportNoticeTitle}:{" "}
                    <span className="font-mono text-amber-200">
                      {safeNextPath}
                    </span>
                  </span>
                </div>
              )}

              {activeNotice && !busy && (
                <div role="status" aria-live="polite">
                  {isFrozenSignInError(activeNotice) ? (
                    <FrozenRecoveryCallout errorCode={activeNotice} />
                  ) : (
                    <div className="rounded-xl border border-amber-800/60 bg-amber-950/30 p-3 text-xs text-amber-200">
                      {activeNotice}
                    </div>
                  )}
                </div>
              )}

              {isAuthenticated && !requiresPassportVerification ? (
                <Link
                  href={safeNextPath}
                  className="w-full min-h-12 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm px-4 flex items-center justify-center gap-2 transition-colors"
                >
                  <span>{copy.openDashboardBtn}</span>
                  <ArrowRight className="w-4 h-4 shrink-0 rtl:rotate-180" />
                </Link>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handlePrimarySignIn}
                  className="w-full min-h-12 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-sm px-4 flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  {busy ? (
                    <>
                      <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                      <span>{copy.signingInBtn}</span>
                    </>
                  ) : (
                    <>
                      <Fingerprint className="w-4 h-4 shrink-0" />
                      <span className="truncate">
                        {requiresPassportVerification
                          ? copy.verifyPassportBtn
                          : returningUsername
                          ? `${copy.continueAsBtn} @${returningUsername}`
                          : copy.signInBtn}
                      </span>
                    </>
                  )}
                </button>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1">
                {shortcuts.map((s) => {
                  const Icon = s.icon;
                  return (
                    <Link
                      key={s.href}
                      href={s.href}
                      className="min-h-12 rounded-xl border border-slate-800 bg-slate-950 hover:border-slate-700 px-3 py-2.5 flex items-center gap-2 text-xs font-medium text-slate-200 transition-colors"
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${s.accent}`} />
                      <span className="truncate">{s.label}</span>
                    </Link>
                  );
                })}
              </div>

              {!isAuthenticated && savedHint && (
                <div className="text-center">
                  <button
                    type="button"
                    onClick={handleClearHint}
                    className="font-mono text-[11px] text-slate-400 hover:text-slate-200 underline cursor-pointer"
                  >
                    {copy.notYouBtn}
                  </button>
                </div>
              )}
            </div>
          ) : (
            /* ---- FIRST-TIME PIONEER WELCOME ---- */
            <div className="space-y-4">
              <div className="space-y-1.5">
                <h1 className="text-xl font-bold text-slate-50 tracking-tight leading-snug">
                  {copy.welcomeTitle}
                </h1>
                <p className="text-xs text-slate-400 leading-relaxed">
                  {copy.welcomeSubtitle}
                </p>
              </div>

              {/* 3 Scannable Trust Pillars */}
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 text-center space-y-1">
                  <ShieldCheck className="w-4 h-4 mx-auto text-emerald-400" />
                  <div className="text-[11px] font-semibold text-slate-100 leading-tight">
                    {copy.pillEscrowTitle}
                  </div>
                  <div className="text-[10px] text-slate-400 leading-tight">
                    {copy.pillEscrowSub}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 text-center space-y-1">
                  <Scale className="w-4 h-4 mx-auto text-cyan-400" />
                  <div className="text-[11px] font-semibold text-slate-100 leading-tight">
                    {copy.pillCourtTitle}
                  </div>
                  <div className="text-[10px] text-slate-400 leading-tight">
                    {copy.pillCourtSub}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 text-center space-y-1">
                  <Globe className="w-4 h-4 mx-auto text-amber-400" />
                  <div className="text-[11px] font-semibold text-slate-100 leading-tight">
                    {copy.pillLangTitle}
                  </div>
                  <div className="text-[10px] text-slate-400 leading-tight">
                    {copy.pillLangSub}
                  </div>
                </div>
              </div>

              {activeNotice && !busy && (
                <div role="status" aria-live="polite">
                  {isFrozenSignInError(activeNotice) ? (
                    <FrozenRecoveryCallout errorCode={activeNotice} />
                  ) : (
                    <div className="rounded-xl border border-amber-800/60 bg-amber-950/30 p-3 text-xs text-amber-200">
                      {activeNotice}
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handlePrimarySignIn}
                  className="w-full min-h-12 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-sm px-4 flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  {busy ? (
                    <>
                      <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                      <span>{copy.signingInBtn}</span>
                    </>
                  ) : (
                    <>
                      <Fingerprint className="w-4 h-4 shrink-0" />
                      <span>{copy.signInBtn}</span>
                    </>
                  )}
                </button>

                <Link
                  href="/academy/marketplace"
                  className="w-full min-h-11 rounded-xl border border-cyan-700/70 bg-cyan-950/30 hover:bg-cyan-950/50 text-cyan-200 font-semibold text-xs px-4 flex items-center justify-center gap-2 transition-colors"
                >
                  <ShoppingBag className="w-4 h-4 shrink-0 text-cyan-400" />
                  <span>{copy.tryVirtualLabBtn}</span>
                </Link>
              </div>
            </div>
          )}

          {/* Subtle context footer */}
          <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span>{isPiBrowserEnv ? copy.footerHintPi : copy.footerHintWeb}</span>
            </span>
            <Link
              href="/academy"
              className="text-emerald-300 hover:text-emerald-200 font-medium underline shrink-0"
            >
              {copy.shortcutAcademy}
            </Link>
          </div>
        </section>
      ) : (
        /* MODE 2: SOLOHOST NODE OPERATOR (Completely isolated from Pioneer UI) */
        <div className="space-y-3">
          <div className="rounded-2xl border border-amber-800/60 bg-slate-900 p-4 space-y-1.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
              <Server className="w-3.5 h-3.5 shrink-0" />
              <span>{copy.soloHostEyebrow}</span>
            </div>
            <h1 className="text-base font-semibold text-slate-50">
              {copy.soloHostTitle}
            </h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              {copy.soloHostSub}
            </p>
          </div>

          <SoloHostLoginGate onApproved={onSoloHostApproved} />

          <Link
            href="/scan"
            className="w-full min-h-11 rounded-xl border border-cyan-800/70 bg-slate-900 hover:border-cyan-600 text-cyan-300 font-semibold text-xs px-4 flex items-center justify-center gap-2 transition-colors"
          >
            <QrCode className="w-4 h-4 shrink-0" />
            <span>{copy.openScanBridgeBtn}</span>
          </Link>
        </div>
      )}
    </div>
  );
}
