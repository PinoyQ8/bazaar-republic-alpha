// Location: components/academy/PiResourceServicesWorkbench.tsx
// Interactive Global-6 + Arabic RTL Workbench for Bazaar Republic's Tri-Resource Service Network (BTRSN v1):
//   - Tab 1: 6 Tri-Resource Services Catalog & Exact 10^7-Stroop Multi-Party Settlement Calculator
//   - Tab 2: Personal Pioneer Resource Planner (Human Time + Desktop Pi Node + Merchant DropPoint)
//   - Tab 3: Macro Ecosystem Capacity & Protocol v28 Load Simulator

"use client";

import React, { useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Cpu,
  Globe,
  Layers,
  ShieldCheck,
  Sliders,
  Store,
  Users,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import type { LocaleCode } from "@/lib/i18n/translations";
import { listSupportedCountryTaxProfiles } from "@/lib/fiscal/countryAdaptiveTaxEngine";
import {
  TRI_RESOURCE_SERVICE_CATALOG,
  evaluatePioneerResourceParticipation,
  quoteTriResourceServiceOrder,
  simulateTriResourceEcosystemScale,
  type TriResourceServiceId,
} from "@/lib/services/triResourceServiceEngine";

type WorkbenchTab = "services" | "planner" | "macro";
const TAB_ORDER: readonly WorkbenchTab[] = ["services", "planner", "macro"];

const COMPACT_FMT = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 2,
});
const NUM_FMT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

interface WorkbenchCopy {
  back: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  guardBadge: string;
  tabServices: string;
  tabPlanner: string;
  tabMacro: string;
  selectServiceHeading: string;
  orderQuoteHeading: string;
  amountLabel: string;
  countryLabel: string;
  uptimeLabel: string;
  useHubLabel: string;
  conservationBadge: string;
  pioneerTimeShare: string;
  nodeShare: string;
  merchantShare: string;
  taxReserveShare: string;
  protocolShare: string;
  plannerHeading: string;
  weeklyHoursLabel: string;
  skillTrackLabel: string;
  runsNodeLabel: string;
  runsMerchantLabel: string;
  monthlyEarnedLabel: string;
  macroHeading: string;
  nodesCountLabel: string;
  merchantsCountLabel: string;
  workersCountLabel: string;
  openSurfaceCta: string;
}

const COPY: Record<LocaleCode, WorkbenchCopy> = {
  en: {
    back: "Back to Academy",
    eyebrow: "Pi Tri-Resource R&D · Nodes + Merchants + Pioneer Time",
    title: "Pi Resource-Powered Services Hub",
    subtitle:
      "Orchestrating Pi Network's ~400k+ Desktop Nodes, Map-of-Pi Merchants, and 17.5M+ KYC Pioneers' human time into 6 real-world services settled in 0-drift 48h Pi escrow.",
    guardBadge: "0-STROOP DRIFT · REAL SERVICE DEMAND · CR >= 1.0",
    tabServices: "6 Services & Stroop Split",
    tabPlanner: "My Resource Planner",
    tabMacro: "Macro Scale Lab",
    selectServiceHeading: "Select a Tri-Resource Pioneer Service",
    orderQuoteHeading: "Live Multi-Resource 10^7-Stroop Order Split",
    amountLabel: "Service Order Amount (Pi)",
    countryLabel: "Country Tax Corridor",
    uptimeLabel: "Assigned SoloHost Node Uptime (%)",
    useHubLabel: "Use Physical Merchant Counter / DropPoint Hub",
    conservationBadge: "Exact Stroop Conservation Verified",
    pioneerTimeShare: "Pioneer Human Time",
    nodeShare: "SoloHost Node DePIN",
    merchantShare: "Physical Merchant Hub",
    taxReserveShare: "Non-Custodial Tax Reserve",
    protocolShare: "48h Escrow & Jury Shield",
    plannerHeading: "Interactive Pioneer Resource Contribution Planner",
    weeklyHoursLabel: "Weekly Pioneer Time Contributed (Hours)",
    skillTrackLabel: "Human Service Track",
    runsNodeLabel: "Pair Desktop Pi Node / SoloHost Container (120 GB PQC Shards)",
    runsMerchantLabel: "Host Neighborhood Merchant DropPoint Counter (10 parcels/day)",
    monthlyEarnedLabel: "Estimated Real-Demand Monthly Service Output",
    macroHeading: "Ecosystem-Wide Tri-Resource Capacity & Protocol v28 Load",
    nodesCountLabel: "Active SoloHost Desktop Nodes",
    merchantsCountLabel: "Active Map-of-Pi DropPoint Shops",
    workersCountLabel: "Active KYC Pioneer Time Contributors",
    openSurfaceCta: "Open Live Module",
  },
  tl: {
    back: "Bumalik sa Academy",
    eyebrow: "Pi Tri-Resource R&D · Nodes + Merchants + Oras ng Pioneer",
    title: "Sentro ng Serbisyong Pinapagana ng Pi Resources",
    subtitle:
      "Pinagsasama ang ~400k+ Desktop Nodes, mga tindahan sa Map-of-Pi, at oras ng 17.5M+ KYC Pioneers sa 6 na tunay na serbisyong may 48h Pi escrow.",
    guardBadge: "0-STROOP DRIFT · TUNAY NA SERBISYO · CR >= 1.0",
    tabServices: "6 Serbisyo at Hati sa Pi",
    tabPlanner: "Plano ng Aking Resource",
    tabMacro: "Macro Scale Lab",
    selectServiceHeading: "Pumili ng Tri-Resource Service",
    orderQuoteHeading: "Eksaktong 10^7-Stroop Hati ng Bayad",
    amountLabel: "Halaga ng Serbisyo (Pi)",
    countryLabel: "Bansa (Adaptive Tax)",
    uptimeLabel: "SoloHost Node Uptime (%)",
    useHubLabel: "Gumamit ng Pisikal na Merchant DropPoint Hub",
    conservationBadge: "Eksaktong Stroop Conservation",
    pioneerTimeShare: "Oras ng Pioneer",
    nodeShare: "SoloHost Node DePIN",
    merchantShare: "Merchant DropPoint Hub",
    taxReserveShare: "Non-Custodial Tax Reserve",
    protocolShare: "48h Escrow at Jury Shield",
    plannerHeading: "Kalkulador ng Kontribusyon (Oras, Node at Tindahan)",
    weeklyHoursLabel: "Oras bawat Linggo (Hours)",
    skillTrackLabel: "Uri ng Human Service",
    runsNodeLabel: "Magpatakbo ng Desktop Pi Node / SoloHost (120 GB)",
    runsMerchantLabel: "Magbukas ng Merchant DropPoint Counter (10 pakete/araw)",
    monthlyEarnedLabel: "Buwanang Kita mula sa Tunay na Serbisyo",
    macroHeading: "Kapasidad ng Buong Ekosistema at Protocol v28 Load",
    nodesCountLabel: "Aktibong SoloHost Desktop Nodes",
    merchantsCountLabel: "Aktibong DropPoint Merchants",
    workersCountLabel: "Aktibong KYC Pioneer Contributors",
    openSurfaceCta: "Buksan ang Module",
  },
  ar: {
    back: "العودة إلى الأكاديمية",
    eyebrow: "أبحاث موارد Pi الثلاثية · العقد + التجار + وقت الرواد",
    title: "مركز الخدمات المدعومة بموارد شبكة Pi",
    subtitle:
      "تنسيق أكثر من 400 ألف عقدة مكتبية ومتاجر Map of Pi ووقت 17.5 مليون رائد موثق (KYC) لتقديم 6 خدمات حقيقية محمية بضمان 48 ساعة.",
    guardBadge: "دقة ستروب كاملة · طلب خدمي حقيقي · CR >= 1.0",
    tabServices: "الخدمات الست وتوزيع Pi",
    tabPlanner: "مخطط مساهمتي بالموارد",
    tabMacro: "مختبر التوسع الكلي",
    selectServiceHeading: "اختر خدمة من خدمات الموارد الثلاثية",
    orderQuoteHeading: "التوزيع الفوري الدقيق للطلب بوحدة الستروب",
    amountLabel: "قيمة طلب الخدمة (Pi)",
    countryLabel: "الدولة (الضريبة التكيفية)",
    uptimeLabel: "جاهزية عقدة SoloHost (%)",
    useHubLabel: "استخدام نقطة استلام متجر فعلي (DropPoint Hub)",
    conservationBadge: "تم التحقق من تطابق الستروب بالكامل",
    pioneerTimeShare: "وقت وجهد الرائد",
    nodeShare: "مشغّل عقدة SoloHost",
    merchantShare: "مركز التاجر الفعلي",
    taxReserveShare: "احتياطي الضريبة غير الوصائي",
    protocolShare: "درع الضمان وهيئة الحكماء",
    plannerHeading: "مخطط مساهمة الرائد (الوقت + العقدة + المتجر)",
    weeklyHoursLabel: "ساعات المساهمة الأسبوعية",
    skillTrackLabel: "مسار الخدمة البشرية",
    runsNodeLabel: "ربط عقدة Pi المكتبية / SoloHost (120 جيجابايت مشفرة)",
    runsMerchantLabel: "تشغيل نقطة استلام متجر محلي (10 طرود يومياً)",
    monthlyEarnedLabel: "العائد الشهري التقديري من الخدمات الفعلية",
    macroHeading: "السعة الخدمية للنظام وحمل سجل البروتوكول P28",
    nodesCountLabel: "عقد SoloHost المكتبية النشطة",
    merchantsCountLabel: "متاجر DropPoint النشطة",
    workersCountLabel: "الرواد المساهمون بالوقت",
    openSurfaceCta: "فتح الوحدة",
  },
  es: {
    back: "Volver a la Academia",
    eyebrow: "I+D Tri-Recurso Pi · Nodos + Comercios + Tiempo Pioneer",
    title: "Centro de Servicios Impulsados por Recursos Pi",
    subtitle:
      "Coordinando ~400k+ Nodos de escritorio, comercios Map-of-Pi y el tiempo humano de 17.5M+ Pioneros KYC en 6 servicios reales con custodia 48h.",
    guardBadge: "0-STROOP DRIFT · DEMANDA REAL · CR >= 1.0",
    tabServices: "6 Servicios y Reparto Pi",
    tabPlanner: "Planificador de Recursos",
    tabMacro: "Simulador Macro",
    selectServiceHeading: "Selecciona un Servicio Tri-Recurso",
    orderQuoteHeading: " División Exacta en 10^7 Stroops",
    amountLabel: "Monto del Servicio (Pi)",
    countryLabel: "País (Impuesto Adaptativo)",
    uptimeLabel: "Uptime del Nodo SoloHost (%)",
    useHubLabel: "Usar Mostrador Físico / DropPoint Comercial",
    conservationBadge: "Conservación Exacta de Stroops Verificada",
    pioneerTimeShare: "Tiempo Humano Pioneer",
    nodeShare: "Nodo SoloHost DePIN",
    merchantShare: "Hub Comercial Físico",
    taxReserveShare: "Reserva Fiscal No Custodial",
    protocolShare: "Escudo Escrow 48h y Jurado",
    plannerHeading: "Planificador Personal de Recursos (Tiempo + Nodo + Tienda)",
    weeklyHoursLabel: "Horas Semanales Aportadas",
    skillTrackLabel: "Especialidad de Servicio",
    runsNodeLabel: "Vincular Nodo de Escritorio Pi / SoloHost (120 GB PQC)",
    runsMerchantLabel: "Operar Mostrador DropPoint Local (10 paquetes/día)",
    monthlyEarnedLabel: "Ingreso Mensual Estimado Respaldado por Servicios",
    macroHeading: "Capacidad Global del Ecosistema y Carga Protocolo v28",
    nodesCountLabel: "Nodos SoloHost Activos",
    merchantsCountLabel: "Comercios DropPoint Activos",
    workersCountLabel: "Pioneros KYC Aportando Tiempo",
    openSurfaceCta: "Abrir Módulo",
  },
  id: {
    back: "Kembali ke Akademi",
    eyebrow: "R&D Tri-Sumber Daya Pi · Node + Merchant + Waktu Pioneer",
    title: "Pusat Layanan Berbasis Sumber Daya Pi",
    subtitle:
      "Mengorkestrasi ~400k+ Desktop Node, toko Map-of-Pi, dan waktu 17,5 juta+ Pioneer KYC menjadi 6 layanan nyata dengan escrow 48 jam.",
    guardBadge: "0-STROOP DRIFT · PERMINTAAN NYATA · CR >= 1.0",
    tabServices: "6 Layanan & Pembagian Pi",
    tabPlanner: "Perencana Sumber Daya",
    tabMacro: "Lab Skala Makro",
    selectServiceHeading: "Pilih Layanan Tri-Sumber Daya",
    orderQuoteHeading: "Pembagian Pembayaran Presisi 10^7 Stroop",
    amountLabel: "Nilai Pesanan Layanan (Pi)",
    countryLabel: "Negara (Pajak Adaptif)",
    uptimeLabel: "Uptime Node SoloHost (%)",
    useHubLabel: "Gunakan Konter Fisik Merchant / DropPoint Hub",
    conservationBadge: "Konservasi Stroop Presisi Terverifikasi",
    pioneerTimeShare: "Waktu Kerja Pioneer",
    nodeShare: "Node SoloHost DePIN",
    merchantShare: "Hub Merchant Fisik",
    taxReserveShare: "Cadangan Pajak Non-Kustodian",
    protocolShare: "Pelindung Escrow 48j & Juri",
    plannerHeading: "Perencana Kontribusi Sumber Daya Pioneer",
    weeklyHoursLabel: "Jam Kontribusi Mingguan",
    skillTrackLabel: "Jalur Layanan Manusia",
    runsNodeLabel: "Jalankan Desktop Pi Node / SoloHost (120 GB PQC)",
    runsMerchantLabel: "Operasikan Konter Merchant DropPoint (10 paket/hari)",
    monthlyEarnedLabel: "Estimasi Pendapatan Bulanan Berbasis Layanan Nyata",
    macroHeading: "Kapasitas Ekosistem & Beban Ledger Protokol v28",
    nodesCountLabel: "Node Desktop SoloHost Aktif",
    merchantsCountLabel: "Toko DropPoint Aktif",
    workersCountLabel: "Kontributor Waktu Pioneer KYC",
    openSurfaceCta: "Buka Modul",
  },
  zh: {
    back: "返回学院",
    eyebrow: "Pi 三元资源研发 · 节点算力 + 实体商家 + 先锋时间",
    title: "Pi 资源驱动型生态服务中心",
    subtitle:
      "协同全球 40 万+ Pi 桌面节点、Map-of-Pi 线下门店与 1750 万+ KYC 先锋时间，打造 6 项由 48 小时零误差托管保障的真实生活与商业服务。",
    guardBadge: "零 STROOP 误差 · 真实服务需求支撑 · CR >= 1.0",
    tabServices: "六大服务与分账",
    tabPlanner: "个人资源收益规划",
    tabMacro: "生态规模模拟器",
    selectServiceHeading: "选择三元协同先锋服务",
    orderQuoteHeading: "10^7 Stroop 级实时多方结算拆分",
    amountLabel: "服务订单金额 (Pi)",
    countryLabel: "国家/地区税制通道",
    uptimeLabel: "SoloHost 节点在线率 (%)",
    useHubLabel: "启用线下商家自提点 / 见证中心 (DropPoint Hub)",
    conservationBadge: "单 Stroop 级守恒已验证",
    pioneerTimeShare: "先锋人力与时间报酬",
    nodeShare: "SoloHost 节点算力/存储",
    merchantShare: "线下商家驿站分成",
    taxReserveShare: "非托管法定税费预留",
    protocolShare: "48h 托管与长老仲裁盾",
    plannerHeading: "先锋个人资源贡献规划器（时间 + 节点 + 门店）",
    weeklyHoursLabel: "每周投入先锋时间 (小时)",
    skillTrackLabel: "人力服务方向",
    runsNodeLabel: "运行桌面 Pi Node / SoloHost 容器 (120 GB 抗量子分片)",
    runsMerchantLabel: "运营社区商家自提驿站 (日均 10 件包裹)",
    monthlyEarnedLabel: "基于真实服务需求的月度预计产出",
    macroHeading: "全生态三元服务产能与 Protocol v28 账本负载",
    nodesCountLabel: "活跃 SoloHost 桌面节点数",
    merchantsCountLabel: "活跃 Map-of-Pi 合作门店数",
    workersCountLabel: "活跃 KYC 先锋时间贡献者",
    openSurfaceCta: "打开功能模块",
  },
};

export default function PiResourceServicesWorkbench() {
  const { locale } = useLanguage();
  const copy = COPY[locale] ?? COPY.en;
  const uid = useId();

  const countries = useMemo(() => listSupportedCountryTaxProfiles(), []);
  const [activeTab, setActiveTab] = useState<WorkbenchTab>("services");

  // Tab 1 controls
  const [selectedServiceId, setSelectedServiceId] = useState<TriResourceServiceId>(
    "BAZAAR_DROPPOINT_LOGISTICS"
  );
  const [amountPi, setAmountPi] = useState<number>(10);
  const [countryCode, setCountryCode] = useState<string>("PH");
  const [nodeUptimePct, setNodeUptimePct] = useState<number>(96);
  const [useMerchantHub, setUseMerchantHub] = useState<boolean>(true);

  // Tab 2 controls
  const [weeklyHours, setWeeklyHours] = useState<number>(6);
  const [skillMode, setSkillMode] = useState<
    "MICROWORK_RLHF_QA" | "COURIER_AND_KYB_AUDIT" | "SKILLED_TIMEBANK"
  >("MICROWORK_RLHF_QA");
  const [runsNode, setRunsNode] = useState<boolean>(true);
  const [operatesMerchant, setOperatesMerchant] = useState<boolean>(false);

  // Tab 3 controls
  const [macroNodes, setMacroNodes] = useState<number>(15_000);
  const [macroMerchants, setMacroMerchants] = useState<number>(6_000);
  const [macroWorkers, setMacroWorkers] = useState<number>(120_000);

  const tabRefs = useRef<Record<WorkbenchTab, HTMLButtonElement | null>>({
    services: null,
    planner: null,
    macro: null,
  });

  const orderQuote = useMemo(
    () =>
      quoteTriResourceServiceOrder({
        serviceId: selectedServiceId,
        amountPi,
        countryCode,
        nodeUptimePct,
        usePhysicalMerchantHub: useMerchantHub,
      }),
    [selectedServiceId, amountPi, countryCode, nodeUptimePct, useMerchantHub]
  );

  const participation = useMemo(
    () =>
      evaluatePioneerResourceParticipation({
        countryCode,
        weeklyPioneerHours: weeklyHours,
        timeSkillMode: skillMode,
        runsDesktopNode: runsNode,
        nodeUptimePct,
        nodeAllocatedStorageGb: 120,
        operatesMerchantCounter: operatesMerchant,
        dailyDropPointPackages: 10,
      }),
    [countryCode, weeklyHours, skillMode, runsNode, nodeUptimePct, operatesMerchant]
  );

  const macroScale = useMemo(
    () =>
      simulateTriResourceEcosystemScale({
        activeSoloHostNodes: macroNodes,
        activeMerchantDropPoints: macroMerchants,
        activeTimeContributors: macroWorkers,
        avgHoursPerContributorPerWeek: 3.5,
      }),
    [macroNodes, macroMerchants, macroWorkers]
  );

  const selectTab = (next: WorkbenchTab, focus = false) => {
    setActiveTab(next);
    const btn = tabRefs.current[next];
    if (btn) {
      btn.scrollIntoView({ block: "nearest", inline: "nearest" });
      if (focus) btn.focus();
    }
  };

  const handleTabKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    current: WorkbenchTab
  ) => {
    const idx = TAB_ORDER.indexOf(current);
    const isRtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
    const nextKey = isRtl ? "ArrowLeft" : "ArrowRight";
    const prevKey = isRtl ? "ArrowRight" : "ArrowLeft";
    if (e.key === nextKey) {
      e.preventDefault();
      selectTab(TAB_ORDER[(idx + 1) % TAB_ORDER.length], true);
    } else if (e.key === prevKey) {
      e.preventDefault();
      selectTab(TAB_ORDER[(idx - 1 + TAB_ORDER.length) % TAB_ORDER.length], true);
    }
  };

  const totalStroopsNum = Math.max(1, Number(orderQuote.buyerTotalPayableStroops));
  const wPioneer =
    (Number(orderQuote.pioneerTimePayoutStroops) / totalStroopsNum) * 1000;
  const wNode =
    (Number(orderQuote.nodeOperatorPayoutStroops) / totalStroopsNum) * 1000;
  const wMerchant =
    (Number(orderQuote.merchantHubPayoutStroops) / totalStroopsNum) * 1000;
  const wTax =
    (Number(orderQuote.merchantTaxReserveStroops) / totalStroopsNum) * 1000;
  const wProto =
    (Number(orderQuote.protocolShieldFeeStroops) / totalStroopsNum) * 1000;

  return (
    <main
      style={{ colorScheme: "dark", accentColor: "#10b981" }}
      className="min-h-screen bg-slate-950 text-slate-100 px-3 sm:px-6 pt-4 pb-28 overflow-x-hidden"
    >
      <div className="max-w-5xl mx-auto space-y-5 min-w-0">
        {/* Header */}
        <header className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              href="/academy"
              className="min-h-10 inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-mono text-slate-300 hover:border-emerald-500/50 hover:text-white transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
              <span>{copy.back}</span>
            </Link>

            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-700/60 bg-emerald-950/60 px-2.5 py-1 text-[11px] font-mono text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{copy.guardBadge}</span>
            </span>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900/95 to-emerald-950/25 p-4 sm:p-5 space-y-2">
            <div className="text-[11px] font-mono uppercase tracking-wider text-emerald-300">
              {copy.eyebrow}
            </div>
            <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-white">
              {copy.title}
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              {copy.subtitle}
            </p>
          </div>
        </header>

        {/* Accessible Single-Row Scrollable Tablist */}
        <div>
          <div
            role="tablist"
            aria-label="Tri-Resource Service Network Tabs"
            className="flex overflow-x-auto whitespace-nowrap border-b border-slate-800 gap-1 no-scrollbar"
          >
            {(
              [
                { id: "services", label: copy.tabServices, icon: Layers },
                { id: "planner", label: copy.tabPlanner, icon: Clock },
                { id: "macro", label: copy.tabMacro, icon: Sliders },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const selected = activeTab === id;
              return (
                <button
                  key={id}
                  ref={(el) => {
                    tabRefs.current[id] = el;
                  }}
                  id={`${uid}-tab-${id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => selectTab(id, false)}
                  onKeyDown={(e) => handleTabKeyDown(e, id)}
                  className={`relative flex-none min-h-11 inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-mono uppercase tracking-wider transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                    selected
                      ? "text-emerald-300 after:content-[''] after:absolute after:inset-x-0 after:bottom-0 after:border-b-[3px] after:border-emerald-400"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* TAB 1: 6 Tri-Resource Services & Live Stroop Split */}
          <div
            role="tabpanel"
            aria-labelledby={`${uid}-tab-services`}
            hidden={activeTab !== "services"}
          >
            <div className="pt-4 space-y-4">
              <h2 className="text-sm font-semibold text-slate-200">
                {copy.selectServiceHeading}
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {TRI_RESOURCE_SERVICE_CATALOG.map((svc) => {
                  const active = svc.id === selectedServiceId;
                  return (
                    <button
                      key={svc.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setSelectedServiceId(svc.id);
                        setAmountPi(svc.typicalUnitPi);
                      }}
                      className={`rounded-2xl border p-3.5 text-start transition-colors cursor-pointer space-y-1.5 ${
                        active
                          ? "border-emerald-500/70 bg-emerald-950/25"
                          : "border-slate-800 bg-slate-900/75 hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs sm:text-sm font-bold text-white">
                          {svc.title}
                        </span>
                        <span className="shrink-0 rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-[11px] text-amber-300">
                          ~{svc.typicalUnitPi} Pi · {svc.estimatedMinutesOfPioneerTime}m
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        {svc.pioneerNeedSolved}
                      </p>
                      <div className="flex flex-wrap gap-1.5 pt-1 font-mono text-[10px]">
                        <span className="rounded bg-emerald-950/70 border border-emerald-800/60 px-1.5 py-0.5 text-emerald-300">
                          Time {(svc.netSplitBps.pioneerTimeBps / 100).toFixed(1)}%
                        </span>
                        <span className="rounded bg-cyan-950/70 border border-cyan-800/60 px-1.5 py-0.5 text-cyan-300">
                          Node {(svc.netSplitBps.nodeOperatorBps / 100).toFixed(1)}%
                        </span>
                        <span className="rounded bg-amber-950/70 border border-amber-800/60 px-1.5 py-0.5 text-amber-300">
                          Merchant {(svc.netSplitBps.merchantHubBps / 100).toFixed(1)}%
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Active Service Role Matrix & Live Stroop Quote */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm sm:text-base font-semibold text-white">
                    {copy.orderQuoteHeading} — {orderQuote.service.title}
                  </h3>
                  {orderQuote.stroopConservationExact && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-700/60 bg-emerald-950/60 px-2.5 py-0.5 text-[11px] font-mono text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{copy.conservationBadge}</span>
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 space-y-1">
                    <div className="flex items-center gap-1.5 font-mono text-emerald-300 font-semibold">
                      <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Pioneer Time Role</span>
                    </div>
                    <p className="text-slate-300 leading-relaxed">
                      {orderQuote.service.pioneerTimeRole}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 space-y-1">
                    <div className="flex items-center gap-1.5 font-mono text-cyan-300 font-semibold">
                      <Cpu className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Node Operator Role</span>
                    </div>
                    <p className="text-slate-300 leading-relaxed">
                      {orderQuote.service.nodeOperatorRole}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 space-y-1">
                    <div className="flex items-center gap-1.5 font-mono text-amber-300 font-semibold">
                      <Store className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Merchant Hub Role</span>
                    </div>
                    <p className="text-slate-300 leading-relaxed">
                      {orderQuote.service.merchantRole}
                    </p>
                  </div>
                </div>

                {/* Order Simulation Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label
                      htmlFor={`${uid}-amt`}
                      className="block text-xs text-slate-300 mb-1"
                    >
                      {copy.amountLabel}
                    </label>
                    <input
                      id={`${uid}-amt`}
                      type="number"
                      min={0.5}
                      max={1000}
                      step={0.5}
                      value={amountPi}
                      onChange={(e) => setAmountPi(Math.max(0.5, Number(e.target.value || 1)))}
                      className="w-full min-h-10 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={`${uid}-country`}
                      className="block text-xs text-slate-300 mb-1"
                    >
                      {copy.countryLabel}
                    </label>
                    <select
                      id={`${uid}-country`}
                      value={countryCode}
                      onChange={(e) => setCountryCode(e.target.value)}
                      className="w-full min-h-10 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white"
                    >
                      {countries.map((c) => (
                        <option key={c.countryCode} value={c.countryCode}>
                          {c.countryCode} · {c.countryName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <label htmlFor={`${uid}-uptime`} className="text-slate-300">
                        {copy.uptimeLabel}
                      </label>
                      <span className="font-mono font-bold text-cyan-300">
                        {nodeUptimePct}%
                      </span>
                    </div>
                    <input
                      id={`${uid}-uptime`}
                      type="range"
                      min={80}
                      max={100}
                      step={1}
                      value={nodeUptimePct}
                      onChange={(e) => setNodeUptimePct(Number(e.target.value))}
                      className="w-full cursor-pointer"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor={`${uid}-use-hub`}
                    className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer"
                  >
                    <input
                      id={`${uid}-use-hub`}
                      type="checkbox"
                      checked={useMerchantHub}
                      onChange={(e) => setUseMerchantHub(e.target.checked)}
                      className="h-4 w-4 rounded"
                    />
                    <span>{copy.useHubLabel}</span>
                  </label>

                  <Link
                    href={orderQuote.service.primarySurfaceRoute}
                    className="inline-flex items-center gap-1 rounded-xl border border-emerald-600/60 bg-emerald-950/50 px-3 py-1.5 text-xs font-mono text-emerald-200 hover:border-emerald-400"
                  >
                    <span>{copy.openSurfaceCta}</span>
                    <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
                  </Link>
                </div>

                {/* Accessible SVG Stacked Split Bar */}
                <figure className="space-y-2">
                  <svg
                    role="img"
                    viewBox="0 0 1000 32"
                    className="w-full h-6 rounded-lg overflow-hidden border border-slate-800"
                  >
                    <title>Multi-resource Pi stroop distribution bar</title>
                    <rect x={0} y={0} width={wPioneer} height={32} fill="#10b981" />
                    <rect x={wPioneer} y={0} width={wNode} height={32} fill="#06b6d4" />
                    <rect
                      x={wPioneer + wNode}
                      y={0}
                      width={wMerchant}
                      height={32}
                      fill="#f59e0b"
                    />
                    <rect
                      x={wPioneer + wNode + wMerchant}
                      y={0}
                      width={wTax}
                      height={32}
                      fill="#64748b"
                    />
                    <rect
                      x={wPioneer + wNode + wMerchant + wTax}
                      y={0}
                      width={wProto}
                      height={32}
                      fill="#8b5cf6"
                    />
                  </svg>

                  <figcaption className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-mono">
                    <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
                      <div className="text-[11px] text-emerald-300 truncate">
                        {copy.pioneerTimeShare}
                      </div>
                      <div className="font-bold text-white mt-0.5 tabular-nums">
                        {orderQuote.amountsPi.pioneerTimePayoutPi.toFixed(4)} Pi
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
                      <div className="text-[11px] text-cyan-300 truncate">
                        {copy.nodeShare}
                      </div>
                      <div className="font-bold text-white mt-0.5 tabular-nums">
                        {orderQuote.amountsPi.nodeOperatorPayoutPi.toFixed(4)} Pi
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
                      <div className="text-[11px] text-amber-300 truncate">
                        {copy.merchantShare}
                      </div>
                      <div className="font-bold text-white mt-0.5 tabular-nums">
                        {orderQuote.amountsPi.merchantHubPayoutPi.toFixed(4)} Pi
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
                      <div className="text-[11px] text-slate-300 truncate">
                        {copy.taxReserveShare}
                      </div>
                      <div className="font-bold text-white mt-0.5 tabular-nums">
                        {orderQuote.amountsPi.merchantTaxReservePi.toFixed(4)} Pi
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-slate-950 p-2 col-span-2 sm:col-span-1">
                      <div className="text-[11px] text-violet-300 truncate">
                        {copy.protocolShare}
                      </div>
                      <div className="font-bold text-white mt-0.5 tabular-nums">
                        {orderQuote.amountsPi.protocolShieldFeePi.toFixed(4)} Pi
                      </div>
                    </div>
                  </figcaption>
                </figure>
              </div>
            </div>
          </div>

          {/* TAB 2: Personal Pioneer Resource Planner */}
          <div
            role="tabpanel"
            aria-labelledby={`${uid}-tab-planner`}
            hidden={activeTab !== "planner"}
          >
            <div className="pt-4 space-y-4">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-4">
                <h2 className="text-sm sm:text-base font-semibold text-white">
                  {copy.plannerHeading}
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <label htmlFor={`${uid}-wk-hrs`} className="text-slate-300">
                        {copy.weeklyHoursLabel}
                      </label>
                      <span className="font-mono font-bold text-emerald-300">
                        {weeklyHours} h/wk
                      </span>
                    </div>
                    <input
                      id={`${uid}-wk-hrs`}
                      type="range"
                      min={0}
                      max={35}
                      step={1}
                      value={weeklyHours}
                      onChange={(e) => setWeeklyHours(Number(e.target.value))}
                      className="w-full cursor-pointer"
                    />
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1.5">
                    <label
                      htmlFor={`${uid}-skill-track`}
                      className="block text-xs text-slate-300"
                    >
                      {copy.skillTrackLabel}
                    </label>
                    <select
                      id={`${uid}-skill-track`}
                      value={skillMode}
                      onChange={(e) => setSkillMode(e.target.value as any)}
                      className="w-full min-h-10 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-mono text-white"
                    >
                      <option value="MICROWORK_RLHF_QA">
                        RLHF AI Labeling, Translation &amp; 384px App QA
                      </option>
                      <option value="COURIER_AND_KYB_AUDIT">
                        Neighborhood Courier Relay &amp; Storefront KYB Audits
                      </option>
                      <option value="SKILLED_TIMEBANK">
                        Skilled Milestone Time-Bank (Tutoring / Design / Repair)
                      </option>
                    </select>
                  </div>
                </div>

                <div className="space-y-2 text-xs">
                  <label
                    htmlFor={`${uid}-chk-node`}
                    className="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950 p-3 cursor-pointer"
                  >
                    <input
                      id={`${uid}-chk-node`}
                      type="checkbox"
                      checked={runsNode}
                      onChange={(e) => setRunsNode(e.target.checked)}
                      className="h-4 w-4 rounded shrink-0"
                    />
                    <span className="text-slate-200">{copy.runsNodeLabel}</span>
                  </label>

                  <label
                    htmlFor={`${uid}-chk-merch`}
                    className="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950 p-3 cursor-pointer"
                  >
                    <input
                      id={`${uid}-chk-merch`}
                      type="checkbox"
                      checked={operatesMerchant}
                      onChange={(e) => setOperatesMerchant(e.target.checked)}
                      className="h-4 w-4 rounded shrink-0"
                    />
                    <span className="text-slate-200">{copy.runsMerchantLabel}</span>
                  </label>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono">
                  <div className="rounded-xl border border-emerald-800/60 bg-emerald-950/30 p-3">
                    <div className="text-[11px] text-emerald-300">
                      {copy.monthlyEarnedLabel}
                    </div>
                    <div className="mt-1 text-lg font-bold text-white tabular-nums">
                      {
                        participation.monthlyProjectedServiceEarningsPi
                          .totalMonthlyEarnedPi
                      }{" "}
                      Pi/mo
                    </div>
                    <div className="text-[10px] text-slate-400">
                      100% real service fees
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                    <div className="text-[11px] text-slate-400">From Pioneer Time</div>
                    <div className="mt-1 text-base font-bold text-emerald-300 tabular-nums">
                      {
                        participation.monthlyProjectedServiceEarningsPi
                          .fromPioneerTimePi
                      }{" "}
                      Pi
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                    <div className="text-[11px] text-slate-400">From Desktop Node</div>
                    <div className="mt-1 text-base font-bold text-cyan-300 tabular-nums">
                      {
                        participation.monthlyProjectedServiceEarningsPi
                          .fromNodeComputeAndStoragePi
                      }{" "}
                      Pi
                    </div>
                    <div className="text-[10px] text-cyan-400">
                      {
                        participation.monthlyProjectedServiceEarningsPi
                          .merchantProSaasWaiverPct
                      }
                      % POS SaaS waiver
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                    <div className="text-[11px] text-slate-400">From DropPoint Hub</div>
                    <div className="mt-1 text-base font-bold text-amber-300 tabular-nums">
                      {
                        participation.monthlyProjectedServiceEarningsPi
                          .fromMerchantDropPointAndHubPi
                      }{" "}
                      Pi
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* TAB 3: Ecosystem Macro Scale Simulator */}
          <div
            role="tabpanel"
            aria-labelledby={`${uid}-tab-macro`}
            hidden={activeTab !== "macro"}
          >
            <div className="pt-4 space-y-4">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-4">
                <h2 className="text-sm sm:text-base font-semibold text-white">
                  {copy.macroHeading}
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1">
                    <div className="flex justify-between text-xs">
                      <label htmlFor={`${uid}-m-nodes`} className="text-slate-300">
                        {copy.nodesCountLabel}
                      </label>
                      <span className="font-mono font-bold text-cyan-300">
                        {COMPACT_FMT.format(macroNodes)}
                      </span>
                    </div>
                    <input
                      id={`${uid}-m-nodes`}
                      type="range"
                      min={1000}
                      max={150000}
                      step={1000}
                      value={macroNodes}
                      onChange={(e) => setMacroNodes(Number(e.target.value))}
                      className="w-full cursor-pointer"
                    />
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1">
                    <div className="flex justify-between text-xs">
                      <label htmlFor={`${uid}-m-merch`} className="text-slate-300">
                        {copy.merchantsCountLabel}
                      </label>
                      <span className="font-mono font-bold text-amber-300">
                        {COMPACT_FMT.format(macroMerchants)}
                      </span>
                    </div>
                    <input
                      id={`${uid}-m-merch`}
                      type="range"
                      min={500}
                      max={80000}
                      step={500}
                      value={macroMerchants}
                      onChange={(e) => setMacroMerchants(Number(e.target.value))}
                      className="w-full cursor-pointer"
                    />
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1">
                    <div className="flex justify-between text-xs">
                      <label htmlFor={`${uid}-m-work`} className="text-slate-300">
                        {copy.workersCountLabel}
                      </label>
                      <span className="font-mono font-bold text-emerald-300">
                        {COMPACT_FMT.format(macroWorkers)}
                      </span>
                    </div>
                    <input
                      id={`${uid}-m-work`}
                      type="range"
                      min={5000}
                      max={1500000}
                      step={5000}
                      value={macroWorkers}
                      onChange={(e) => setMacroWorkers(Number(e.target.value))}
                      className="w-full cursor-pointer"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 font-mono text-xs">
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                    <div className="text-slate-400">Monthly Service GMV</div>
                    <div className="mt-1 text-base font-bold text-white tabular-nums">
                      {COMPACT_FMT.format(
                        macroScale.monthlyEconomicFlowPi.grossRealServiceGmvPi
                      )}{" "}
                      Pi
                    </div>
                    <div className="text-[11px] text-emerald-300 mt-0.5">
                      {COMPACT_FMT.format(
                        macroScale.monthlyEconomicFlowPi.paidToPioneersTimePi
                      )}{" "}
                      Pi to Pioneer Time
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                    <div className="text-slate-400">PQC Encrypted Cloud</div>
                    <div className="mt-1 text-base font-bold text-cyan-300 tabular-nums">
                      {NUM_FMT.format(
                        macroScale.monthlyServiceCapacity.encryptedVaultStorageTb
                      )}{" "}
                      TB
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {
                        macroScale.monthlyServiceCapacity
                          .aiAndVisionInferenceJobsMillions
                      }
                      M AI/vision jobs/mo
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                    <div className="text-slate-400">DropPoint Parcels</div>
                    <div className="mt-1 text-base font-bold text-amber-300 tabular-nums">
                      {COMPACT_FMT.format(
                        macroScale.monthlyServiceCapacity
                          .neighborhoodDropPointParcelsCapacity
                      )}
                      /mo
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {COMPACT_FMT.format(
                        macroScale.monthlyEconomicFlowPi.paidToMerchantHubsPi
                      )}{" "}
                      Pi to Merchants
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                    <div className="text-slate-400">Protocol v28 Load</div>
                    <div className="mt-1 text-base font-bold text-violet-300 tabular-nums">
                      {
                        macroScale.monthlyEconomicFlowPi
                          .piMainnetLedgerCapacityLoadPct
                      }
                      %
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      Batched A2U + 48h Escrow
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
