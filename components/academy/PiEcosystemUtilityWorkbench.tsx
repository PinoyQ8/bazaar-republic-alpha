// Location: components/academy/PiEcosystemUtilityWorkbench.tsx
// Interactive Pi Network Ecosystem Utility & Pioneer Retention Flywheel Workbench.
// Demonstrates how Bazaar Republic converts passive post-migration Pioneers into active
// buyers, PiFest merchants, SoloHost DePIN operators, and partner app builders — with
// zero passphrase custody, zero unbacked inflation, Global-6 + RTL support, and 384px UX.

"use client";

import React, { useId, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  CheckCircle2,
  Cpu,
  Globe,
  Layers,
  Lock,
  ShieldCheck,
  Sparkles,
  Store,
  TrendingUp,
  Users,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import type { LocaleCode } from "@/lib/i18n/translations";
import PiShareButton from "@/components/pi/PiShareButton";
import { listSupportedCountryTaxProfiles } from "@/lib/fiscal/countryAdaptiveTaxEngine";
import {
  ECOSYSTEM_UTILITY_PLANS,
  quoteEcosystemSubscription,
  STROOPS_PER_PI,
  type BillingCycleDays,
  type BillingNetwork,
  type EcosystemPlanId,
} from "@/lib/billing/subscriptionRail";
import {
  BAZAAR_PI_UTILITY_PILLARS,
  evaluatePioneerRetentionFlywheel,
  simulateEcosystemRetentionImpact,
  type PioneerEngagementInput,
} from "@/lib/retention/pioneerUtilityRetentionEngine";

interface WorkbenchCopy {
  back: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  guardPill: string;
  cohortHeading: string;
  baselineLabel: string;
  bazaarLabel: string;
  d90Label: string;
  m12Label: string;
  merchantSurvLabel: string;
  velocityLabel: string;
  simHeading: string;
  presetDormant: string;
  presetBuyer: string;
  presetMerchant: string;
  presetNode: string;
  countryLabel: string;
  uptimeLabel: string;
  tradesLabel: string;
  inactiveDaysLabel: string;
  scoreLabel: string;
  stageLabel: string;
  feeLabel: string;
  waiverLabel: string;
  nextActionsHeading: string;
  notifyHeading: string;
  plansHeading: string;
  pillarsHeading: string;
  openToolCta: string;
}

const COPY: Record<LocaleCode, WorkbenchCopy> = {
  en: {
    back: "Back to Academy",
    eyebrow: "Pi Open Network · Utility & Retention R&D",
    title: "Pi Ecosystem Utility & Retention Hub",
    subtitle:
      "Explore the 6 real-utility loops Bazaar Republic brings to Pi Network — 48h escrow trust, PiFest Counter POS, real-revenue fee rebates, SoloHost DePIN SaaS waivers, B2B Trust APIs, and post-quantum family continuity.",
    guardPill: "ZERO PASSPHRASE · CR >= 1.0 · ZERO UNBACKED INFLATION",
    cohortHeading: "12-Month Cohort Retention Impact (1,000 Pioneers)",
    baselineLabel: "Payment-Only App",
    bazaarLabel: "Bazaar 6-Pillar Utility",
    d90Label: "90-Day Active",
    m12Label: "12-Month Retained",
    merchantSurvLabel: "Merchant Survival",
    velocityLabel: "Pi Trade Velocity",
    simHeading: "Interactive Pioneer Retention & Fee-Rebate Simulator",
    presetDormant: "Dormant Wallet",
    presetBuyer: "Protected Buyer",
    presetMerchant: "PiFest Merchant",
    presetNode: "SoloHost 96% Node",
    countryLabel: "Pioneer Country",
    uptimeLabel: "SoloHost Uptime (%)",
    tradesLabel: "Completed 48h Escrows",
    inactiveDaysLabel: "Days Since Last Visit",
    scoreLabel: "Retention Score",
    stageLabel: "Lifecycle Stage",
    feeLabel: "Effective Commerce Fee",
    waiverLabel: "Merchant Pro DePIN Waiver",
    nextActionsHeading: "Personalized Retention Missions",
    notifyHeading: "Anti-Spam Pi Notification Center Plan (Max 2/wk)",
    plansHeading: "RFC-004 Pi Ecosystem Utility Passes & B2B APIs",
    pillarsHeading: "6 Pi Ecosystem Utility Pillars",
    openToolCta: "Open Module",
  },
  tl: {
    back: "Bumalik sa Academy",
    eyebrow: "Pi Open Network · Utility at Retention R&D",
    title: "Pi Ecosystem Utility & Retention Hub",
    subtitle:
      "Tuklasin ang 6 na tunay na utility ng Bazaar Republic para sa Pi Network — 48h escrow, PiFest Counter POS, bawas-bayad sa transaksyon, SoloHost DePIN waiver, B2B Trust API, at seguridad ng pamilya.",
    guardPill: "WALANG PASSPHRASE · CR >= 1.0 · WALANG INFLATION",
    cohortHeading: "12-Buwang Epekto sa Retention (1,000 Pioneers)",
    baselineLabel: "Payment-Only App",
    bazaarLabel: "Bazaar 6-Pillar Utility",
    d90Label: "90-Araw Aktibo",
    m12Label: "12-Buwan Nanatili",
    merchantSurvLabel: "Merchant Survival",
    velocityLabel: "Bilis ng Kalakalan",
    simHeading: "Pioneer Retention & Fee-Rebate Simulator",
    presetDormant: "Natutulog na Wallet",
    presetBuyer: "Protected Buyer",
    presetMerchant: "PiFest Merchant",
    presetNode: "SoloHost 96% Node",
    countryLabel: "Bansa ng Pioneer",
    uptimeLabel: "SoloHost Uptime (%)",
    tradesLabel: "Tapos na 48h Escrows",
    inactiveDaysLabel: "Araw na Hindi Aktibo",
    scoreLabel: "Retention Score",
    stageLabel: "Antas ng Pioneer",
    feeLabel: "Epektibong Fee",
    waiverLabel: "Merchant Pro Waiver",
    nextActionsHeading: "Susunod na Misyon sa Retention",
    notifyHeading: "Pi Notification Center Plan (Max 2/linggo)",
    plansHeading: "RFC-004 Pi Ecosystem Utility Passes & B2B API",
    pillarsHeading: "6 Haligi ng Utility sa Pi Ecosystem",
    openToolCta: "Buksan",
  },
  ar: {
    back: "العودة إلى الأكاديمية",
    eyebrow: "شبكة Pi المفتوحة · منفعة النظام واستبقاء الرواد",
    title: "مركز منفعة نظام Pi واستبقاء الرواد",
    subtitle:
      "استكشف محركات المنفعة الستة التي تقدمها Bazaar Republic لشبكة Pi: ضمان 48 ساعة، نقاط بيع PiFest، تخفيض الرسوم الحقيقي، إعفاءات عقد SoloHost، واجهات الثقة للتطبيقات، وحماية الاستمرارية.",
    guardPill: "بدون عبارة استرداد · CR >= 1.0 · بدون تضخم",
    cohortHeading: "أثر الاستبقاء لمدة 12 شهراً (1,000 رائد)",
    baselineLabel: "تطبيق دفع فقط",
    bazaarLabel: "منظومة بازار السداسية",
    d90Label: "نشط بعد 90 يوماً",
    m12Label: "مستمر بعد 12 شهراً",
    merchantSurvLabel: "استمرار التجار",
    velocityLabel: "سرعة تداول Pi",
    simHeading: "محاكي استبقاء الرواد وتخفيض الرسوم",
    presetDormant: "محفظة خاملة",
    presetBuyer: "مشتري محمي",
    presetMerchant: "تاجر PiFest",
    presetNode: "مشغل SoloHost 96%",
    countryLabel: "دولة الرائد",
    uptimeLabel: "جاهزية SoloHost (%)",
    tradesLabel: "صفقات الضمان المكتملة",
    inactiveDaysLabel: "أيام عدم النشاط",
    scoreLabel: "درجة الاستبقاء",
    stageLabel: "مرحلة الرائد",
    feeLabel: "رسوم التجارة الفعلية",
    waiverLabel: "إعفاء التاجر DePIN",
    nextActionsHeading: "مهام الاستبقاء المقترحة",
    notifyHeading: "خطة مركز إشعارات Pi (بحد أقصى 2 أسبوعياً)",
    plansHeading: "باقات المنفعة وواجهات الثقة RFC-004",
    pillarsHeading: "ركائز المنفعة الست لنظام Pi",
    openToolCta: "فتح الأداة",
  },
  es: {
    back: "Volver a Academia",
    eyebrow: "Pi Open Network · Utilidad y Retención I+D",
    title: "Centro de Utilidad y Retención del Ecosistema Pi",
    subtitle:
      "Explora los 6 motores de utilidad real que Bazaar Republic aporta a Pi Network: escrow 48h, Counter POS para PiFest, reembolsos de comisión real, exenciones SoloHost DePIN, APIs B2B y continuidad familiar.",
    guardPill: "CERO SEMILLAS · CR >= 1.0 · CERO INFLACIÓN",
    cohortHeading: "Impacto de Retención a 12 Meses (1,000 Pioneros)",
    baselineLabel: "App Solo Pagos",
    bazaarLabel: "Bazaar 6 Pilares",
    d90Label: "Activos 90 Días",
    m12Label: "Retenidos 12 Meses",
    merchantSurvLabel: "Supervivencia Comerciante",
    velocityLabel: "Velocidad Comercial Pi",
    simHeading: "Simulador de Retención y Descuento de Comisión",
    presetDormant: "Billetera Inactiva",
    presetBuyer: "Comprador Protegido",
    presetMerchant: "Comerciante PiFest",
    presetNode: "Nodo SoloHost 96%",
    countryLabel: "País del Pionero",
    uptimeLabel: "Uptime SoloHost (%)",
    tradesLabel: "Escrows 48h Completados",
    inactiveDaysLabel: "Días sin Actividad",
    scoreLabel: "Puntaje Retención",
    stageLabel: "Etapa Activa",
    feeLabel: "Comisión Efectiva",
    waiverLabel: "Descuento Merchant Pro",
    nextActionsHeading: "Misiones Personalizadas de Retención",
    notifyHeading: "Plan Centro de Notificaciones Pi (Máx 2/sem)",
    plansHeading: "Pases de Utilidad y APIs B2B (RFC-004)",
    pillarsHeading: "6 Pilares de Utilidad para Pi Network",
    openToolCta: "Abrir Módulo",
  },
  id: {
    back: "Kembali ke Akademi",
    eyebrow: "Pi Open Network · R&D Utilitas & Retensi",
    title: "Pusat Utilitas Ekosistem & Retensi Pioneer",
    subtitle:
      "Jelajahi 6 mesin utilitas nyata Bazaar Republic untuk Pi Network: escrow 48 jam, POS PiFest, rabat biaya nyata, pembebasan biaya SoloHost DePIN, API Trust B2B, dan kontinuitas keluarga.",
    guardPill: "TANPA FRASA SANDI · CR >= 1.0 · TANPA INFLASI",
    cohortHeading: "Dampak Retensi Kohor 12 Bulan (1.000 Pioneer)",
    baselineLabel: "Aplikasi Pembayaran Dasar",
    bazaarLabel: "Utilitas 6 Pilar Bazaar",
    d90Label: "Aktif 90 Hari",
    m12Label: "Bertahan 12 Bulan",
    merchantSurvLabel: "Ketahanan Merchant",
    velocityLabel: "Kecepatan Transaksi Pi",
    simHeading: "Simulator Retensi Pioneer & Rabat Biaya",
    presetDormant: "Dompet Pasif",
    presetBuyer: "Pembeli Terlindungi",
    presetMerchant: "Merchant PiFest",
    presetNode: "Node SoloHost 96%",
    countryLabel: "Negara Pioneer",
    uptimeLabel: "Uptime SoloHost (%)",
    tradesLabel: "Escrow 48j Selesai",
    inactiveDaysLabel: "Hari Tidak Aktif",
    scoreLabel: "Skor Retensi",
    stageLabel: "Tahap Siklus",
    feeLabel: "Biaya Transaksi Efektif",
    waiverLabel: "Diskon DePIN Merchant Pro",
    nextActionsHeading: "Misi Retensi Berikutnya",
    notifyHeading: "Rencana Pusat Notifikasi Pi (Maks 2/minggu)",
    plansHeading: "Paket Utilitas & API B2B RFC-004",
    pillarsHeading: "6 Pilar Utilitas Ekosistem Pi",
    openToolCta: "Buka Modul",
  },
  zh: {
    back: "返回学院",
    eyebrow: "Pi 开放网络 · 生态实用性与先锋留存研发",
    title: "Pi 生态实用性与先锋留存中心",
    subtitle:
      "探索 Bazaar Republic 为 Pi 生态提供的六大真实实用飞轮：48 小时托管保护、PiFest 门店收银 POS、真实手续费返还、SoloHost 节点软件免单、B2B 信任 API 与量子安全传承。",
    guardPill: "零助记词接触 · CR >= 1.0 · 零无抵押通胀",
    cohortHeading: "12 个月先锋群体留存对比（1,000 名先锋）",
    baselineLabel: "单一支付应用",
    bazaarLabel: "Bazaar 六维实用飞轮",
    d90Label: "90 天活跃率",
    m12Label: "12 个月留存率",
    merchantSurvLabel: "商家留存率",
    velocityLabel: "Pi 交易流转倍数",
    simHeading: "先锋留存评分与手续费减免模拟器",
    presetDormant: "沉睡钱包先锋",
    presetBuyer: "受保护买家",
    presetMerchant: "PiFest 实体商家",
    presetNode: "SoloHost 96% 节点",
    countryLabel: "先锋所在国家",
    uptimeLabel: "SoloHost 在线率 (%)",
    tradesLabel: "已完成 48h 托管单数",
    inactiveDaysLabel: "距上次活跃天数",
    scoreLabel: "留存健康分",
    stageLabel: "当前成长阶段",
    feeLabel: "实际交易费率",
    waiverLabel: "商家专业版节点减免",
    nextActionsHeading: "个性化留存行动建议",
    notifyHeading: "防骚扰 Pi 通知中心计划（每周最多 2 条）",
    plansHeading: "RFC-004 Pi 生态实用通行证与 B2B API",
    pillarsHeading: "Pi 生态六大实用支柱",
    openToolCta: "打开模块",
  },
};

type PersonaPresetKey = "DORMANT" | "BUYER" | "MERCHANT" | "NODE";

const PERSONA_PRESETS: Record<PersonaPresetKey, PioneerEngagementInput> = {
  DORMANT: {
    uid: "pioneer_dormant_01",
    daysSinceLastActive: 28,
    completedAcademyModules: 0,
    completedEscrowTrades: 0,
    verifiedReviewsSubmitted: 0,
    activeMerchantListings: 0,
    posOrdersSettled: 0,
    solohostUptimePct: 0,
    elderDisputesResolved: 0,
    hasPasskeyOrMultisigHardening: false,
    hasHeirContinuityConfigured: false,
    countryCode: "PH",
    trustScore: 52,
    notificationsSentLast7d: 0,
  },
  BUYER: {
    uid: "pioneer_buyer_02",
    daysSinceLastActive: 4,
    completedAcademyModules: 2,
    completedEscrowTrades: 5,
    verifiedReviewsSubmitted: 4,
    activeMerchantListings: 0,
    posOrdersSettled: 0,
    solohostUptimePct: 0,
    elderDisputesResolved: 0,
    hasPasskeyOrMultisigHardening: true,
    hasHeirContinuityConfigured: false,
    countryCode: "ID",
    trustScore: 80,
    notificationsSentLast7d: 0,
  },
  MERCHANT: {
    uid: "pioneer_merchant_03",
    daysSinceLastActive: 1,
    completedAcademyModules: 3,
    completedEscrowTrades: 8,
    verifiedReviewsSubmitted: 5,
    activeMerchantListings: 4,
    posOrdersSettled: 18,
    solohostUptimePct: 93,
    elderDisputesResolved: 0,
    hasPasskeyOrMultisigHardening: true,
    hasHeirContinuityConfigured: false,
    countryCode: "PH",
    trustScore: 89,
    notificationsSentLast7d: 1,
  },
  NODE: {
    uid: "pioneer_steward_04",
    daysSinceLastActive: 0,
    completedAcademyModules: 4,
    completedEscrowTrades: 12,
    verifiedReviewsSubmitted: 8,
    activeMerchantListings: 2,
    posOrdersSettled: 25,
    solohostUptimePct: 96,
    elderDisputesResolved: 3,
    hasPasskeyOrMultisigHardening: true,
    hasHeirContinuityConfigured: true,
    countryCode: "KW",
    trustScore: 97,
    notificationsSentLast7d: 0,
  },
};

function formatStroopsPi(stroops: bigint): string {
  const whole = stroops / STROOPS_PER_PI;
  const frac = ((stroops % STROOPS_PER_PI) / 100_000n)
    .toString()
    .padStart(2, "0");
  return `${whole.toString()}.${frac}`;
}

export default function PiEcosystemUtilityWorkbench() {
  const { locale } = useLanguage();
  const copy = COPY[locale] ?? COPY.en;
  const uid = useId();

  const countries = useMemo(() => listSupportedCountryTaxProfiles(), []);
  const cohort = useMemo(() => simulateEcosystemRetentionImpact(1000, 12), []);

  const [activePreset, setActivePreset] = useState<PersonaPresetKey>("MERCHANT");
  const [profile, setProfile] = useState<PioneerEngagementInput>(
    PERSONA_PRESETS.MERCHANT
  );
  const [cycleDays, setCycleDays] = useState<BillingCycleDays>(30);
  const [billingNet, setBillingNet] = useState<BillingNetwork>("testnet");

  const evaluation = useMemo(
    () => evaluatePioneerRetentionFlywheel(profile),
    [profile]
  );

  const planQuotes = useMemo(() => {
    return (Object.keys(ECOSYSTEM_UTILITY_PLANS) as EcosystemPlanId[]).map(
      (planId) =>
        quoteEcosystemSubscription({
          planId,
          cycleDays,
          network: billingNet,
          railMode: "PREPAID_U2A_PASS",
          solohostUptimePct: profile.solohostUptimePct,
        })
    );
  }, [cycleDays, billingNet, profile.solohostUptimePct]);

  const selectPreset = (key: PersonaPresetKey) => {
    setActivePreset(key);
    setProfile({ ...PERSONA_PRESETS[key] });
  };

  return (
    <div className="w-full min-w-0 max-w-4xl mx-auto px-3 py-4 space-y-4 text-slate-100 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
      {/* Header */}
      <header className="rounded-2xl border border-emerald-800/60 bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/academy"
            className="min-h-10 inline-flex items-center gap-1.5 font-mono text-xs text-cyan-300 hover:text-cyan-200"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0 rtl:rotate-180" aria-hidden="true" />
            <span>{copy.back}</span>
          </Link>
          <span className="rounded-full border border-emerald-700/70 bg-emerald-950/50 px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-200">
            {copy.guardPill}
          </span>
        </div>

        <div className="space-y-1">
          <p className="font-mono text-[10px] uppercase tracking-wider text-emerald-400">
            {copy.eyebrow}
          </p>
          <h1 className="text-lg font-bold tracking-tight text-slate-50">
            {copy.title}
          </h1>
          <p className="text-xs text-slate-400 leading-relaxed">{copy.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <PiShareButton
            path="/academy/ecosystem-utility"
            title="Bazaar Republic · Pi Ecosystem Utility Hub"
          />
          <Link
            href="/academy/marketplace"
            className="min-h-10 rounded-xl border border-cyan-800/70 bg-slate-950 hover:border-cyan-600 px-3 py-1.5 font-mono text-xs text-cyan-300 inline-flex items-center gap-1.5"
          >
            <span>100 Test-Pi Lab</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0 rtl:rotate-180" aria-hidden="true" />
          </Link>
        </div>
      </header>

      {/* 1. 12-Month Cohort Retention Lift Summary */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
        <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
          <TrendingUp className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{copy.cohortHeading}</span>
        </h2>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono">
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <span className="text-[10px] text-slate-400 block truncate">
              {copy.d90Label}
            </span>
            <span className="text-sm font-bold text-emerald-300 tabular-nums block">
              {cohort.bazaarSixPillarFlywheel.day90RetentionPct}%
            </span>
            <span className="text-[10px] text-slate-400 tabular-nums">
              vs {cohort.paymentOnlyBaseline.day90RetentionPct}% (+
              {cohort.netRetentionLiftPctPoints.day90LiftPts} pts)
            </span>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <span className="text-[10px] text-slate-400 block truncate">
              {copy.m12Label}
            </span>
            <span className="text-sm font-bold text-emerald-300 tabular-nums block">
              {cohort.bazaarSixPillarFlywheel.month12RetentionPct}%
            </span>
            <span className="text-[10px] text-slate-400 tabular-nums">
              vs {cohort.paymentOnlyBaseline.month12RetentionPct}% (+
              {cohort.netRetentionLiftPctPoints.month12LiftPts} pts)
            </span>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <span className="text-[10px] text-slate-400 block truncate">
              {copy.merchantSurvLabel}
            </span>
            <span className="text-sm font-bold text-amber-300 tabular-nums block">
              {cohort.bazaarSixPillarFlywheel.merchantSurvivalPct}%
            </span>
            <span className="text-[10px] text-slate-400 tabular-nums">
              vs {cohort.paymentOnlyBaseline.merchantSurvivalPct}% ({copy.baselineLabel})
            </span>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <span className="text-[10px] text-slate-400 block truncate">
              {copy.velocityLabel}
            </span>
            <span className="text-sm font-bold text-cyan-300 tabular-nums block">
              {cohort.netRetentionLiftPctPoints.velocityMultiplier}x
            </span>
            <span className="text-[10px] text-slate-400 tabular-nums">
              {cohort.bazaarSixPillarFlywheel.monthlyRepeatTxPerActivePioneer} tx/mo
            </span>
          </div>
        </div>
      </section>

      {/* 2. Interactive Pioneer Retention & Fee-Rebate Simulator */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3.5">
        <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{copy.simHeading}</span>
        </h2>

        {/* Persona Quick Presets */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          {(
            [
              { id: "DORMANT" as const, label: copy.presetDormant },
              { id: "BUYER" as const, label: copy.presetBuyer },
              { id: "MERCHANT" as const, label: copy.presetMerchant },
              { id: "NODE" as const, label: copy.presetNode },
            ]
          ).map((preset) => {
            const active = activePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                onClick={() => selectPreset(preset.id)}
                className={`min-h-11 rounded-xl border px-2.5 py-2 font-mono text-[11px] font-semibold cursor-pointer ${
                  active
                    ? "border-emerald-500 border-b-2 bg-emerald-950/60 text-emerald-200"
                    : "border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Adjustable Telemetry Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="space-y-1">
            <label
              htmlFor={`${uid}-country`}
              className="block font-mono text-[10px] text-slate-400"
            >
              {copy.countryLabel}
            </label>
            <select
              id={`${uid}-country`}
              name="pioneerCountry"
              value={profile.countryCode || "PH"}
              onChange={(e) =>
                setProfile((p) => ({ ...p, countryCode: e.target.value }))
              }
              className="w-full min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-2.5 font-mono text-xs text-slate-100"
            >
              {countries.map((c) => (
                <option key={c.countryCode} value={c.countryCode}>
                  {c.countryCode} · {c.countryName}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor={`${uid}-uptime`}
              className="block font-mono text-[10px] text-slate-400"
            >
              {copy.uptimeLabel}
            </label>
            <input
              id={`${uid}-uptime`}
              name="solohostUptimePct"
              type="number"
              min="0"
              max="100"
              value={profile.solohostUptimePct}
              onChange={(e) =>
                setProfile((p) => ({
                  ...p,
                  solohostUptimePct: Number(e.target.value || 0),
                }))
              }
              className="w-full min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-2.5 font-mono text-xs tabular-nums text-slate-100"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor={`${uid}-trades`}
              className="block font-mono text-[10px] text-slate-400"
            >
              {copy.tradesLabel}
            </label>
            <input
              id={`${uid}-trades`}
              name="completedEscrowTrades"
              type="number"
              min="0"
              max="500"
              value={profile.completedEscrowTrades}
              onChange={(e) =>
                setProfile((p) => ({
                  ...p,
                  completedEscrowTrades: Number(e.target.value || 0),
                }))
              }
              className="w-full min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-2.5 font-mono text-xs tabular-nums text-slate-100"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor={`${uid}-inactive`}
              className="block font-mono text-[10px] text-slate-400"
            >
              {copy.inactiveDaysLabel}
            </label>
            <input
              id={`${uid}-inactive`}
              name="daysSinceLastActive"
              type="number"
              min="0"
              max="365"
              value={profile.daysSinceLastActive}
              onChange={(e) =>
                setProfile((p) => ({
                  ...p,
                  daysSinceLastActive: Number(e.target.value || 0),
                }))
              }
              className="w-full min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-2.5 font-mono text-xs tabular-nums text-slate-100"
            />
          </div>
        </div>

        {/* Live Evaluation Readout */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono">
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <span className="text-[10px] text-slate-400 block truncate">
              {copy.scoreLabel}
            </span>
            <span className="text-base font-bold text-emerald-300 tabular-nums">
              {evaluation.retentionScore} / 100
            </span>
            <span className="block text-[10px] text-slate-400 truncate">
              Risk: {evaluation.churnRiskBand}
            </span>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <span className="text-[10px] text-slate-400 block truncate">
              {copy.stageLabel}
            </span>
            <span className="text-xs font-bold text-cyan-300 block truncate mt-0.5">
              {evaluation.lifecycleStage}
            </span>
            <span className="block text-[10px] text-amber-300 truncate">
              {evaluation.loyaltyTier}
            </span>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <span className="text-[10px] text-slate-400 block truncate">
              {copy.feeLabel}
            </span>
            <span className="text-base font-bold text-emerald-300 tabular-nums">
              {(evaluation.earnedBenefits.effectiveCommerceFeeBps / 100).toFixed(2)}%
            </span>
            <span className="block text-[10px] text-slate-400 truncate">
              PPP {evaluation.earnedBenefits.pppFeeReliefMultiplier.toFixed(2)}x · -
              {(
                (evaluation.earnedBenefits.loyaltyActivityRebateBps +
                  evaluation.earnedBenefits.countryTaxCushionBps) /
                100
              ).toFixed(2)}
              %
            </span>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <span className="text-[10px] text-slate-400 block truncate">
              {copy.waiverLabel}
            </span>
            <span className="text-base font-bold text-amber-300 tabular-nums">
              {evaluation.earnedBenefits.solohostMerchantProWaiverPct}% OFF
            </span>
            <span className="block text-[10px] text-slate-400 truncate">
              A2U Work:{" "}
              {evaluation.earnedBenefits.eligibleForA2uWorkPayouts
                ? "ELIGIBLE"
                : "STEP 4 / 92%"}
            </span>
          </div>
        </div>

        {/* Next Best Retention Actions */}
        <div className="space-y-2">
          <h3 className="font-mono text-[11px] font-bold uppercase text-slate-300">
            {copy.nextActionsHeading}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {evaluation.nextActions.map((act) => (
              <Link
                key={act.actionId}
                href={act.subroute}
                className="rounded-xl border border-slate-800 bg-slate-950 hover:border-emerald-700 p-3 flex flex-col justify-between gap-2"
              >
                <div className="space-y-1">
                  <span className="font-mono text-[10px] text-cyan-300 uppercase block">
                    Pi SDK · {act.piFeature}
                  </span>
                  <div className="text-xs font-semibold text-slate-100 leading-snug">
                    {act.title}
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {act.benefitSummary}
                  </p>
                </div>
                <span className="font-mono text-[10px] text-emerald-300 inline-flex items-center gap-1">
                  <span>{act.subroute}</span>
                  <ArrowRight className="w-3 h-3 rtl:rotate-180" aria-hidden="true" />
                </span>
              </Link>
            ))}
          </div>
        </div>

        {/* Anti-Spam Pi Notification Center Plan */}
        <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
            <span className="text-amber-300 font-bold inline-flex items-center gap-1">
              <Bell className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{copy.notifyHeading}</span>
            </span>
            <span
              className={
                evaluation.notificationPlan.shouldDispatch
                  ? "text-emerald-300"
                  : "text-slate-400"
              }
            >
              {evaluation.notificationPlan.shouldDispatch
                ? "READY_TO_DISPATCH"
                : `SUPPRESSED (${evaluation.notificationPlan.suppressedReason})`}
            </span>
          </div>
          {evaluation.notificationPlan.payload && (
            <div className="text-xs text-slate-300 space-y-0.5">
              <div className="font-semibold text-slate-100">
                {evaluation.notificationPlan.payload.title}
              </div>
              <p className="text-[11px] text-slate-400">
                {evaluation.notificationPlan.payload.body}
              </p>
            </div>
          )}
        </div>
      </section>

      {/* 3. RFC-004 Pi Ecosystem Utility Passes & B2B APIs */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
            <Layers className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{copy.plansHeading}</span>
          </h2>

          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
            {([30, 90, 365] as const).map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={cycleDays === d}
                onClick={() => setCycleDays(d)}
                className={`min-h-9 rounded-lg border px-2 cursor-pointer ${
                  cycleDays === d
                    ? "border-emerald-500 border-b-2 bg-emerald-950/60 text-emerald-200"
                    : "border-slate-800 bg-slate-950 text-slate-400"
                }`}
              >
                {d}d
              </button>
            ))}
            {(["testnet", "mainnet"] as const).map((net) => (
              <button
                key={net}
                type="button"
                aria-pressed={billingNet === net}
                onClick={() => setBillingNet(net)}
                className={`min-h-9 rounded-lg border px-2 uppercase cursor-pointer ${
                  billingNet === net
                    ? "border-cyan-500 border-b-2 bg-cyan-950/60 text-cyan-200"
                    : "border-slate-800 bg-slate-950 text-slate-400"
                }`}
              >
                {net}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {planQuotes.map((q) => (
            <article
              key={q.plan.id}
              className={`rounded-xl border p-3.5 space-y-2 ${
                q.plan.id === evaluation.recommendedPlanId
                  ? "border-emerald-600/80 bg-slate-950"
                  : "border-slate-800 bg-slate-950"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-mono text-[10px] text-cyan-300 uppercase block">
                    {q.plan.targetPersona}
                  </span>
                  <h3 className="text-sm font-semibold text-slate-100">
                    {q.plan.name}
                  </h3>
                </div>
                <div className="text-end font-mono shrink-0">
                  <span className="text-sm font-bold text-emerald-300 tabular-nums block">
                    {formatStroopsPi(q.netPayablePiStroops)} π
                  </span>
                  <span className="text-[10px] text-slate-400 block">
                    / {q.cycleDays}d
                  </span>
                </div>
              </div>

              <p className="text-xs text-slate-400 leading-relaxed">
                {q.plan.summary}
              </p>

              <div className="flex flex-wrap gap-1 font-mono text-[10px]">
                {q.dePinUptimeWaiverPct > 0 && (
                  <span className="rounded border border-emerald-700/80 bg-emerald-950/60 px-1.5 py-0.5 text-emerald-300">
                    SoloHost -{q.dePinUptimeWaiverPct}% Waiver
                  </span>
                )}
                {q.cycleBundleDiscountBps > 0 && (
                  <span className="rounded border border-cyan-800/80 bg-cyan-950/50 px-1.5 py-0.5 text-cyan-200">
                    Bundle -{q.cycleBundleDiscountBps / 100}%
                  </span>
                )}
                {q.mainnetPilotCapApplied && (
                  <span className="rounded border border-amber-700/80 bg-amber-950/50 px-1.5 py-0.5 text-amber-200">
                    0.1 π Mainnet Pilot Cap
                  </span>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* 4. The 6 Pi Ecosystem Utility Pillars */}
      <section className="space-y-2.5">
        <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-slate-300 px-1 flex items-center gap-1.5">
          <Globe className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          <span>{copy.pillarsHeading}</span>
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {BAZAAR_PI_UTILITY_PILLARS.map((pillar) => {
            const Icon =
              pillar.id === "SAFE_COMMERCE_ESCROW"
                ? Lock
                : pillar.id === "PIFEST_LOCAL_POS_SUPPLY"
                ? Store
                : pillar.id === "SOLOHOST_DEPIN_WAIVER"
                ? Cpu
                : pillar.id === "PASSKEY_PQC_CONTINUITY"
                ? ShieldCheck
                : Users;

            return (
              <article
                key={pillar.id}
                className="rounded-2xl border border-slate-800 bg-slate-900 p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <Icon className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                    <h3 className="text-sm font-semibold text-slate-100 leading-snug">
                      {pillar.title}
                    </h3>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {pillar.bazaarUtilityProvided}
                  </p>
                  <p className="text-xs text-emerald-200/90 leading-relaxed">
                    <CheckCircle2
                      className="w-3.5 h-3.5 text-emerald-400 inline me-1"
                      aria-hidden="true"
                    />
                    {pillar.pioneerRetentionMechanism}
                  </p>
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {pillar.piPlatformFeaturesUsed.map((feat) => (
                      <span
                        key={feat}
                        className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300"
                      >
                        {feat}
                      </span>
                    ))}
                  </div>
                </div>

                <Link
                  href={pillar.primaryRoute}
                  className="min-h-10 rounded-xl border border-slate-700 bg-slate-950 hover:border-emerald-600 px-3 py-2 font-mono text-xs text-emerald-300 inline-flex items-center justify-between gap-2"
                >
                  <span>{copy.openToolCta}</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0 rtl:rotate-180" aria-hidden="true" />
                </Link>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
