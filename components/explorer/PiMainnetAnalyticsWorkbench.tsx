// Location: components/explorer/PiMainnetAnalyticsWorkbench.tsx
// Interactive, forensically reconciled Pi Network Mainnet Data Analysis Workbench.
// Combines live `api.mainnet.minepi.com` multi-vault supply telemetry with offline-safe
// BigInt stroop conservation, accessible single-row scrollable tabs, semantic responsive
// data tables, Global-6 + Arabic RTL parity, and 384px mobile-first layout.

"use client";

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  Coins,
  Database,
  ExternalLink,
  Gauge,
  Globe,
  Layers,
  Lock,
  RefreshCw,
  Sliders,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import type { LocaleCode } from "@/lib/i18n/translations";
import { calculateAvailableBalance } from "@/lib/pi/horizonClient";
import {
  buildVerifiedSnapshotAnalyticsReport,
  computePiMainnetSupplyAudit,
  simulatePiMainnetMacroScenario,
  type GenesisVaultRole,
  type PiMainnetAnalyticsReport,
} from "@/lib/pi/mainnetAnalyticsEngine";

type AnalyticsTab = "supply" | "vaults" | "activity" | "simulator";
type VaultFilter = "ALL" | "COLD_VAULTS" | "MIGRATION_BUFFERS" | "GENESIS_ROUTERS";

const TAB_ORDER: readonly AnalyticsTab[] = ["supply", "vaults", "activity", "simulator"];

const NUM_FMT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const COMPACT_FMT = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 2,
});

function fmtBillions(val: number): string {
  if (!Number.isFinite(val)) return "0";
  if (Math.abs(val) >= 1_000_000_000) {
    return `${(val / 1_000_000_000).toFixed(3)}B`;
  }
  if (Math.abs(val) >= 1_000_000) {
    return `${(val / 1_000_000).toFixed(2)}M`;
  }
  return NUM_FMT.format(val);
}

function shortAddr(addr: string): string {
  if (!addr || addr.length < 16) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-6)}`;
}

interface AnalyticsCopy {
  back: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  liveBadge: string;
  snapshotBadge: string;
  refreshLabel: string;
  tabSupply: string;
  tabVaults: string;
  tabActivity: string;
  tabSimulator: string;
  kpiMigrated: string;
  kpiStaging: string;
  kpiFeePool: string;
  kpiProtocol: string;
  supplyHeading: string;
  lockupSliderLabel: string;
  conservationVerified: string;
  vaultTableCaption: string;
  filterAll: string;
  filterCold: string;
  filterBuffers: string;
  filterRouters: string;
  colAccount: string;
  colRole: string;
  colInitial: string;
  colLiveBalance: string;
  colVerify: string;
  opsHeading: string;
  lockupHorizonHeading: string;
  reserveCalcHeading: string;
  simHeading: string;
  simWalletsLabel: string;
  simAvgBalLabel: string;
  simSubentriesLabel: string;
  simActiveShareLabel: string;
  simLiquidFloat: string;
  simReserveBound: string;
  simCoreTeamUnlock: string;
  simCapacityLoad: string;
}

const COPY: Record<LocaleCode, AnalyticsCopy> = {
  en: {
    back: "Back to Explorer",
    eyebrow: "Pi Mainnet On-Chain R&D · api.mainnet.minepi.com",
    title: "Pi Network Mainnet Data Analysis",
    subtitle:
      "Forensic 10^7-stroop reconciliation of Pi's 100B genesis supply, 4 migration staging buffers, Protocol v28 throughput, claimable lockups, and macro-liquidity projections.",
    liveBadge: "LIVE HORIZON TELEMETRY",
    snapshotBadge: "VERIFIED LEDGER #30,529,195 SNAPSHOT",
    refreshLabel: "Refresh live Pi Mainnet data",
    tabSupply: "100B Supply Audit",
    tabVaults: "Genesis & Vault Ledger",
    tabActivity: "Ops & Lockups",
    tabSimulator: "Macro & Reserve Lab",
    kpiMigrated: "Net Pioneer Migrated",
    kpiStaging: "Migration Buffer Queue",
    kpiFeePool: "Cumulative Fee Pool",
    kpiProtocol: "Protocol & Base Reserve",
    supplyHeading: "100,000,000,000 Pi Whitepaper vs. Live On-Chain Reconciliation",
    lockupSliderLabel: "Assumed Voluntary Mining Lockup Ratio (%)",
    conservationVerified: "0-Stroop Drift: Cold + Staging + Net Migrated = 65.000B Pi",
    vaultTableCaption: "Verified Pi Mainnet Genesis Reserve & Migration Distributor Accounts",
    filterAll: "All (10)",
    filterCold: "Cold Vaults",
    filterBuffers: "Migration Buffers",
    filterRouters: "Genesis Routers",
    colAccount: "Vault / Distributor",
    colRole: "Role",
    colInitial: "Initial Funding",
    colLiveBalance: "On-Chain Balance",
    colVerify: "Explorer",
    opsHeading: "Real-Time Horizon Operation Composition",
    lockupHorizonHeading: "Claimable Balance Lockup Maturation Buckets",
    reserveCalcHeading: "Interactive Wallet Minimum Reserve Calculator (0.49 Pi Unit)",
    simHeading: "Interactive Pi Mainnet Macro-Liquidity & Capacity Simulator",
    simWalletsLabel: "Migrated Pioneer Wallets (Millions)",
    simAvgBalLabel: "Average Migrated Balance per Wallet (Pi)",
    simSubentriesLabel: "Average Trustlines / Signers per Wallet",
    simActiveShareLabel: "Daily Active Transacting Wallets (%)",
    simLiquidFloat: "Freely Spendable Liquid Float",
    simReserveBound: "Locked in 0.49 Pi Account Reserves",
    simCoreTeamUnlock: "Proportional Core Team Unlock (20/65)",
    simCapacityLoad: "Protocol v28 Ledger Capacity Load",
  },
  tl: {
    back: "Bumalik sa Explorer",
    eyebrow: "Pi Mainnet On-Chain R&D · api.mainnet.minepi.com",
    title: "Pagsusuri ng Datos ng Pi Mainnet",
    subtitle:
      "Eksaktong stroop audit ng 100B genesis supply ng Pi, 4 na migration buffer wallets, Protocol v28 throughput, lockups, at macro-liquidity simulator.",
    liveBadge: "LIVE HORIZON TELEMETRY",
    snapshotBadge: "VERIFIED LEDGER #30,529,195 SNAPSHOT",
    refreshLabel: "I-refresh ang live na datos ng Pi Mainnet",
    tabSupply: "100B Supply Audit",
    tabVaults: "Mga Genesis Vault",
    tabActivity: "Operasyon at Lockups",
    tabSimulator: "Macro at Reserve Lab",
    kpiMigrated: "Net Na-migrate sa Pioneers",
    kpiStaging: "Migration Buffer Queue",
    kpiFeePool: "Naipong Fee Pool",
    kpiProtocol: "Protocol at Base Reserve",
    supplyHeading: "100B Pi Whitepaper vs. Live On-Chain Reconciliation",
    lockupSliderLabel: "antás ng Boluntaryong Mining Lockup (%)",
    conservationVerified: "0-Stroop Drift: Cold + Staging + Migrated = 65.000B Pi",
    vaultTableCaption: "Mga Beripikadong Pi Mainnet Genesis at Migration Distributor Accounts",
    filterAll: "Lahat (10)",
    filterCold: "Cold Vaults",
    filterBuffers: "Migration Buffers",
    filterRouters: "Genesis Routers",
    colAccount: "Vault / Account",
    colRole: "Tungkulin",
    colInitial: "Unang Pondo",
    colLiveBalance: "Balanse On-Chain",
    colVerify: "Explorer",
    opsHeading: "Komposisyon ng mga Operasyon sa Horizon",
    lockupHorizonHeading: "Iskedyul ng Pag-unlock ng Claimable Balances",
    reserveCalcHeading: "Kalkulador ng Minimum Wallet Reserve (0.49 Pi Unit)",
    simHeading: "Interactive Pi Mainnet Macro-Liquidity at Capacity Simulator",
    simWalletsLabel: "Mga Na-migrate na Wallet (Milyon)",
    simAvgBalLabel: "Karaniwang Balanse bawat Wallet (Pi)",
    simSubentriesLabel: "Karaniwang Trustlines / Signers",
    simActiveShareLabel: "Araw-araw na Aktibong Gumagamit (%)",
    simLiquidFloat: "Malayang Magagamit na Liquid Pi",
    simReserveBound: "Nakataling 0.49 Pi Account Reserves",
    simCoreTeamUnlock: "Proportional Core Team Unlock (20/65)",
    simCapacityLoad: "Paggamit ng Kapasidad ng Ledger",
  },
  ar: {
    back: "العودة إلى المستكشف",
    eyebrow: "أبحاث بيانات شبكة Pi الرئيسية · api.mainnet.minepi.com",
    title: "تحليل بيانات شبكة Pi الرئيسية (Mainnet)",
    subtitle:
      "تدقيق رقمي دقيق بوحدة الستروب لإجمالي 100 مليار Pi، ومحافظ الترحيل المرحلية، وأداء البروتوكول P28، وأقفال التعدين، ومحاكي السيولة الكلية.",
    liveBadge: "بيانات HORIZON المباشرة",
    snapshotBadge: "لقطة موثقة للسجل #30,529,195",
    refreshLabel: "تحديث بيانات شبكة Pi الرئيسية",
    tabSupply: "تدقيق معروض 100B",
    tabVaults: "خزائن التكوين والترحيل",
    tabActivity: "العمليات والأقفال",
    tabSimulator: "مختبر السيولة والاحتياطي",
    kpiMigrated: "صافي المرحّل للرواد",
    kpiStaging: "رصيد محافظ الترحيل المرحلية",
    kpiFeePool: "مجمع الرسوم التراكمي",
    kpiProtocol: "البروتوكول والاحتياطي الأساسي",
    supplyHeading: "مطابقة الورقة البيضاء (100 مليار Pi) مع السلسلة المباشرة",
    lockupSliderLabel: "نسبة قفل التعدين الطوعي المفترضة (%)",
    conservationVerified: "تطابق تام بدون انحراف: البارد + المرحلي + المرحّل = 65.000B Pi",
    vaultTableCaption: "حسابات خزائن التكوين وموزعي الترحيل الموثقة على شبكة Pi الرئيسية",
    filterAll: "الكل (10)",
    filterCold: "الخزائن الباردة",
    filterBuffers: "محافظ الترحيل",
    filterRouters: "موجّهات التكوين",
    colAccount: "الخزينة / الحساب",
    colRole: "الدور",
    colInitial: "التخصيص الأولي",
    colLiveBalance: "الرصيد الحالي",
    colVerify: "المستكشف",
    opsHeading: "توزيع عمليات Horizon الفورية",
    lockupHorizonHeading: "آفاق استحقاق الأرصدة المقفلة",
    reserveCalcHeading: "حاسبة الحد الأدنى لاحتياطي المحفظة (0.49 Pi لكل وحدة)",
    simHeading: "محاكي السيولة الكلية وسعة الشبكة الرئيسية",
    simWalletsLabel: "المحافظ المرحّلة (بالمليون)",
    simAvgBalLabel: "متوسط الرصيد المرحّل لكل محفظة (Pi)",
    simSubentriesLabel: "متوسط خطوط الثقة / الموقّعين",
    simActiveShareLabel: "نسبة المحافظ النشطة يومياً (%)",
    simLiquidFloat: "السيولة الحرة القابلة للإنفاق",
    simReserveBound: "المحجوز في احتياطي الحسابات (0.49 Pi)",
    simCoreTeamUnlock: "استحقاق الفريق الأساسي التناسبي (20/65)",
    simCapacityLoad: "نسبة إشغال سعة السجل P28",
  },
  es: {
    back: "Volver al Explorador",
    eyebrow: "I+D On-Chain de Pi Mainnet · api.mainnet.minepi.com",
    title: "Análisis de Datos de Pi Network Mainnet",
    subtitle:
      "Conciliación exacta en stroops del suministro génesis de 100B Pi, 4 bóvedas de migración, rendimiento Protocolo v28, bloqueos y simulador macro.",
    liveBadge: "TELEMETRÍA HORIZON EN VIVO",
    snapshotBadge: "INSTANTÁNEA VERIFICADA LEDGER #30,529,195",
    refreshLabel: "Actualizar datos en vivo de Pi Mainnet",
    tabSupply: "Auditoría 100B",
    tabVaults: "Bóvedas Génesis",
    tabActivity: "Operaciones y Bloqueos",
    tabSimulator: "Simulador Macro",
    kpiMigrated: "Neto Migrado a Pioneros",
    kpiStaging: "Cola en Bóvedas de Migración",
    kpiFeePool: "Fondo Acumulado de Tarifas",
    kpiProtocol: "Protocolo y Reserva Base",
    supplyHeading: "Conciliación 100B Pi Whitepaper vs. Cadena en Vivo",
    lockupSliderLabel: "Proporción Estimada de Bloqueo Voluntario (%)",
    conservationVerified: "0-Stroop Drift: Frío + Staging + Migrado = 65.000B Pi",
    vaultTableCaption: "Cuentas Verificadas de Reserva Génesis y Distribuidores de Migración",
    filterAll: "Todas (10)",
    filterCold: "Bóvedas Frías",
    filterBuffers: "Buffers Migración",
    filterRouters: "Routers Génesis",
    colAccount: "Bóveda / Cuenta",
    colRole: "Rol",
    colInitial: "Asignación Inicial",
    colLiveBalance: "Saldo On-Chain",
    colVerify: "Explorador",
    opsHeading: "Composición de Operaciones en Horizon",
    lockupHorizonHeading: "Horizontes de Desbloqueo de Saldos Reclamables",
    reserveCalcHeading: "Calculadora de Reserva Mínima de Billetera (0.49 Pi)",
    simHeading: "Simulador de Liquidez Macro y Capacidad de Red",
    simWalletsLabel: "Billeteras Migradas (Millones)",
    simAvgBalLabel: "Saldo Promedio Migrado por Billetera (Pi)",
    simSubentriesLabel: "Promedio de Trustlines / Firmantes",
    simActiveShareLabel: "Billeteras Activas Diarias (%)",
    simLiquidFloat: "Flotante Líquido Libremente Gastable",
    simReserveBound: "Bloqueado en Reservas de Cuenta (0.49 Pi)",
    simCoreTeamUnlock: "Desbloqueo Proporcional Core Team (20/65)",
    simCapacityLoad: "Carga de Capacidad de Ledger P28",
  },
  id: {
    back: "Kembali ke Explorer",
    eyebrow: "R&D On-Chain Pi Mainnet · api.mainnet.minepi.com",
    title: "Analisis Data Mainnet Pi Network",
    subtitle:
      "Rekonsiliasi presisi stroop atas pasokan genesis 100B Pi, 4 dompet buffer migrasi, throughput Protokol v28, lockup, dan simulator likuiditas makro.",
    liveBadge: "TELEMETRI HORIZON LANGSUNG",
    snapshotBadge: "SNAPSHOT TERVERIFIKASI LEDGER #30,529,195",
    refreshLabel: "Muat ulang data langsung Pi Mainnet",
    tabSupply: "Audit Pasokan 100B",
    tabVaults: "Brankas Genesis",
    tabActivity: "Operasi & Lockup",
    tabSimulator: "Lab Makro & Cadangan",
    kpiMigrated: "Neto Bermigrasi ke Pioneer",
    kpiStaging: "Antrean Buffer Migrasi",
    kpiFeePool: "Pool Biaya Kumulatif",
    kpiProtocol: "Protokol & Cadangan Dasar",
    supplyHeading: "Rekonsiliasi Whitepaper 100B Pi vs. Rantai Langsung",
    lockupSliderLabel: "Rasio Penguncian Penambangan Sukarela (%)",
    conservationVerified: "0-Stroop Drift: Dingin + Buffer + Migrasi = 65.000B Pi",
    vaultTableCaption: "Akun Cadangan Genesis & Distributor Migrasi Pi Mainnet Terverifikasi",
    filterAll: "Semua (10)",
    filterCold: "Vault Dingin",
    filterBuffers: "Buffer Migrasi",
    filterRouters: "Router Genesis",
    colAccount: "Vault / Akun",
    colRole: "Peran",
    colInitial: "Alokasi Awal",
    colLiveBalance: "Saldo On-Chain",
    colVerify: "Explorer",
    opsHeading: "Komposisi Operasi Horizon Real-Time",
    lockupHorizonHeading: "Rentang Jatuh Tempo Saldo Claimable Lockup",
    reserveCalcHeading: "Kalkulator Cadangan Minimum Dompet (Unit 0.49 Pi)",
    simHeading: "Simulator Likuiditas Makro & Kapasitas Ledger Pi Mainnet",
    simWalletsLabel: "Dompet Pioneer Bermigrasi (Juta)",
    simAvgBalLabel: "Rata-rata Saldo Bermigrasi per Dompet (Pi)",
    simSubentriesLabel: "Rata-rata Trustline / Signer per Dompet",
    simActiveShareLabel: "Dompet Transaksi Aktif Harian (%)",
    simLiquidFloat: "Pasokan Likuid Bebas Belanja",
    simReserveBound: "Terkunci di Cadangan Akun 0.49 Pi",
    simCoreTeamUnlock: "Pembukaan Proporsional Core Team (20/65)",
    simCapacityLoad: "Beban Kapasitas Ledger P28",
  },
  zh: {
    back: "返回区块浏览器",
    eyebrow: "Pi 主网链上数据研发 · api.mainnet.minepi.com",
    title: "Pi Network 主网链上数据分析",
    subtitle:
      "基于 10^7 Stroop 精度的 1000 亿创世供应量对账、4 个迁移缓冲金库追踪、Protocol v28 吞吐性能、锁仓到期分布及宏观流动性模拟器。",
    liveBadge: "HORIZON 实时链上遥测",
    snapshotBadge: "已验证账本 #30,529,195 快照",
    refreshLabel: "刷新 Pi 主网实时数据",
    tabSupply: "1000亿供应审计",
    tabVaults: "创世与迁移金库",
    tabActivity: "链上操作与锁仓",
    tabSimulator: "宏观与准备金实验室",
    kpiMigrated: "先锋净已迁移量",
    kpiStaging: "迁移分发缓冲池",
    kpiFeePool: "累计协议手续费池",
    kpiProtocol: "协议版本与基础准备金",
    supplyHeading: "1000 亿白皮书分配 vs. 主网实时链上对账",
    lockupSliderLabel: "自愿挖矿锁仓比例假设 (%)",
    conservationVerified: "零 Stroop 误差：冷金库 + 缓冲池 + 已迁移 = 650.00 亿 Pi",
    vaultTableCaption: "已验证 Pi 主网创世储备与迁移分发账户总表",
    filterAll: "全部 (10)",
    filterCold: "核心冷金库",
    filterBuffers: "迁移缓冲钱包",
    filterRouters: "创世路由账户",
    colAccount: "金库 / 账户地址",
    colRole: "职能角色",
    colInitial: "初始注资",
    colLiveBalance: "链上当前余额",
    colVerify: "区块浏览器",
    opsHeading: "Horizon 实时链上操作结构",
    lockupHorizonHeading: "待领取锁仓余额 (Claimable Balances) 解锁周期",
    reserveCalcHeading: "钱包最低准备金交互计算器 (0.49 Pi 单元)",
    simHeading: "Pi 主网宏观流动性与账本容量模拟器",
    simWalletsLabel: "已迁移先锋钱包数 (百万)",
    simAvgBalLabel: "单钱包平均迁移余额 (Pi)",
    simSubentriesLabel: "单钱包平均信任线 / 多签子项",
    simActiveShareLabel: "日活跃交易钱包占比 (%)",
    simLiquidFloat: "自由可支配流通盘",
    simReserveBound: "0.49 Pi 协议准备金锁定总量",
    simCoreTeamUnlock: "核心团队按比例同步解锁额度 (20/65)",
    simCapacityLoad: "Protocol v28 账本容量负载率",
  },
};

function matchesVaultFilter(role: GenesisVaultRole, filter: VaultFilter): boolean {
  if (filter === "ALL") return true;
  if (filter === "COLD_VAULTS") {
    return (
      role === "COMMUNITY_MINING_65B_COLD" ||
      role === "FOUNDATION_10B_COLD" ||
      role === "LIQUIDITY_5B_COLD"
    );
  }
  if (filter === "MIGRATION_BUFFERS") {
    return role === "MIGRATION_DISTRIBUTOR_HOT";
  }
  return (
    role === "GENESIS_ROOT" ||
    role === "COMMUNITY_80B_ROUTER" ||
    role === "CORE_TEAM_20B_ROOT"
  );
}

export default function PiMainnetAnalyticsWorkbench() {
  const { locale } = useLanguage();
  const copy = COPY[locale] ?? COPY.en;
  const uid = useId();

  const [report, setReport] = useState<PiMainnetAnalyticsReport>(() =>
    buildVerifiedSnapshotAnalyticsReport(54)
  );
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<AnalyticsTab>("supply");
  const [vaultFilter, setVaultFilter] = useState<VaultFilter>("ALL");

  // Interactive analytical controls
  const [lockupRatioPct, setLockupRatioPct] = useState(54);

  // Wallet reserve micro-calculator
  const [walletBalanceInput, setWalletBalanceInput] = useState(250);
  const [walletSubentriesInput, setWalletSubentriesInput] = useState(1);
  const [walletSponsoredInput, setWalletSponsoredInput] = useState(0);

  // Macro-liquidity & ledger capacity simulator controls
  const [simWalletsM, setSimWalletsM] = useState(15.8);
  const [simAvgBalPi, setSimAvgBalPi] = useState(732);
  const [simSubentries, setSimSubentries] = useState(0.4);
  const [simActiveSharePct, setSimActiveSharePct] = useState(3.5);
  const [simOpsPerDay, setSimOpsPerDay] = useState(1.8);

  const tabRefs = useRef<Record<AnalyticsTab, HTMLButtonElement | null>>({
    supply: null,
    vaults: null,
    activity: null,
    simulator: null,
  });

  const loadLiveAnalytics = useCallback(
    async (forceRefresh: boolean) => {
      setRefreshing(true);
      try {
        const res = await fetch(
          `/api/pi/mainnet-analytics?lockupRatioPct=${encodeURIComponent(
            String(lockupRatioPct)
          )}${forceRefresh ? "&refresh=1" : ""}`,
          { cache: "no-store" }
        );
        if (res.ok) {
          const json = (await res.json()) as {
            ok?: boolean;
            report?: PiMainnetAnalyticsReport;
          };
          if (json?.ok && json.report) {
            setReport(json.report);
          }
        }
      } catch {
        // Resilient fallback: retain verified Ledger #30,529,195 snapshot
      } finally {
        setRefreshing(false);
      }
    },
    [lockupRatioPct]
  );

  useEffect(() => {
    void loadLiveAnalytics(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Recompute supply audit instantaneously when user drags the lockup ratio slider
  const liveSupplyAudit = useMemo(() => {
    const distMap: Record<string, string> = {};
    let cold65 = "48648899926.9570099";
    let found10 = "9500000004.7229728";
    let liq5 = "4000000252.3741618";

    for (const v of report.genesisVaults) {
      if (v.role === "COMMUNITY_MINING_65B_COLD") cold65 = v.liveBalancePi;
      if (v.role === "FOUNDATION_10B_COLD") found10 = v.liveBalancePi;
      if (v.role === "LIQUIDITY_5B_COLD") liq5 = v.liveBalancePi;
      if (v.role === "MIGRATION_DISTRIBUTOR_HOT") distMap[v.address] = v.liveBalancePi;
    }

    return computePiMainnetSupplyAudit({
      communityMiningColdBalancePi: cold65,
      distributorBalancesPi: distMap,
      foundationColdBalancePi: found10,
      liquidityColdBalancePi: liq5,
      feePoolPi: report.supplyAudit.feePool.accumulatedFeePoolExact,
      estimatedLockedShareOfMigratedPct: lockupRatioPct,
    });
  }, [report, lockupRatioPct]);

  const filteredVaults = useMemo(
    () =>
      report.genesisVaults.filter((v) => matchesVaultFilter(v.role, vaultFilter)),
    [report.genesisVaults, vaultFilter]
  );

  const walletReserveCalc = useMemo(
    () =>
      calculateAvailableBalance({
        nativeBalancePi: walletBalanceInput,
        subentryCount: walletSubentriesInput,
        numSponsored: walletSponsoredInput,
        baseReservePi: Number(report.ledgerPerformance.baseReservePi || 0.49),
      }),
    [
      walletBalanceInput,
      walletSubentriesInput,
      walletSponsoredInput,
      report.ledgerPerformance.baseReservePi,
    ]
  );

  const macroProjection = useMemo(
    () =>
      simulatePiMainnetMacroScenario({
        migratedPioneersMillions: simWalletsM,
        avgMigratedBalancePerPioneerPi: simAvgBalPi,
        voluntaryLockupRatioPct: lockupRatioPct,
        avgSubentriesPerWallet: simSubentries,
        dailyActiveCommerceSharePct: simActiveSharePct,
        opsPerActiveWalletPerDay: simOpsPerDay,
        ledgerCloseSec: report.ledgerPerformance.avgCloseTimeSec,
        maxTxSetSize: report.ledgerPerformance.maxTxSetSize,
      }),
    [
      simWalletsM,
      simAvgBalPi,
      lockupRatioPct,
      simSubentries,
      simActiveSharePct,
      simOpsPerDay,
      report.ledgerPerformance.avgCloseTimeSec,
      report.ledgerPerformance.maxTxSetSize,
    ]
  );

  const selectTab = (next: AnalyticsTab, focus = false) => {
    setActiveTab(next);
    const btn = tabRefs.current[next];
    if (btn) {
      btn.scrollIntoView({ block: "nearest", inline: "nearest" });
      if (focus) btn.focus();
    }
  };

  const handleTabKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    current: AnalyticsTab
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
    } else if (e.key === "Home") {
      e.preventDefault();
      selectTab(TAB_ORDER[0], true);
    } else if (e.key === "End") {
      e.preventDefault();
      selectTab(TAB_ORDER[TAB_ORDER.length - 1], true);
    }
  };

  const cm = liveSupplyAudit.communityMiningPool;
  const cold65Pct = (cm.coldUnallocatedPi / 65_000_000_000) * 100;
  const staging65Pct = (cm.stagingDistributorsBufferPi / 65_000_000_000) * 100;
  const locked65Pct = (cm.estimatedLockedMiningRewardsPi / 65_000_000_000) * 100;
  const liquid65Pct = (cm.estimatedUnlockedLiquidPi / 65_000_000_000) * 100;

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-3 sm:px-6 pt-4 pb-28 overflow-x-hidden">
      <div className="max-w-5xl mx-auto space-y-5 min-w-0">
        {/* Header */}
        <header className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              href="/explorer?network=mainnet"
              className="min-h-10 inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-mono text-slate-300 hover:border-amber-500/50 hover:text-white transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
              <span>{copy.back}</span>
            </Link>

            <div className="flex items-center gap-2">
              <div
                aria-live="polite"
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-mono font-semibold ${
                  report.source === "LIVE_HORIZON"
                    ? "border-emerald-700/60 bg-emerald-950/60 text-emerald-300"
                    : "border-amber-700/60 bg-amber-950/60 text-amber-300"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    report.source === "LIVE_HORIZON"
                      ? "bg-emerald-400 animate-pulse"
                      : "bg-amber-400"
                  }`}
                />
                <span>
                  {report.source === "LIVE_HORIZON"
                    ? copy.liveBadge
                    : copy.snapshotBadge}
                </span>
              </div>

              <button
                type="button"
                onClick={() => void loadLiveAnalytics(true)}
                disabled={refreshing}
                aria-label={copy.refreshLabel}
                className="min-h-10 min-w-10 inline-flex items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-300 hover:text-white hover:border-amber-500/50 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw
                  aria-hidden="true"
                  className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
                />
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900/95 to-amber-950/20 p-4 sm:p-5 space-y-2">
            <div className="text-[11px] font-mono uppercase tracking-wider text-amber-300">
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

        {/* Top 4 Headline On-Chain KPIs */}
        <section
          aria-label="Pi Mainnet Key On-Chain Metrics"
          className="grid grid-cols-2 lg:grid-cols-4 gap-2.5"
        >
          <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
              <Coins className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
              <span className="truncate">{copy.kpiMigrated}</span>
            </div>
            <div className="mt-1 text-base sm:text-xl font-bold font-mono tabular-nums text-amber-300 truncate">
              {fmtBillions(cm.netPioneerMigratedPi)} Pi
            </div>
            <div className="text-[11px] font-mono text-slate-400 truncate">
              {cm.migratedPctOf65B.toFixed(2)}% of 65B pool
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
              <Database className="h-3.5 w-3.5 shrink-0 text-cyan-400" aria-hidden="true" />
              <span className="truncate">{copy.kpiStaging}</span>
            </div>
            <div className="mt-1 text-base sm:text-xl font-bold font-mono tabular-nums text-cyan-300 truncate">
              {fmtBillions(cm.stagingDistributorsBufferPi)} Pi
            </div>
            <div className="text-[11px] font-mono text-slate-400 truncate">
              4 distributor hot buffers
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
              <Activity className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
              <span className="truncate">{copy.kpiFeePool}</span>
            </div>
            <div className="mt-1 text-base sm:text-xl font-bold font-mono tabular-nums text-emerald-300 truncate">
              {COMPACT_FMT.format(liveSupplyAudit.feePool.accumulatedFeePoolPi)} Pi
            </div>
            <div className="text-[11px] font-mono text-slate-400 truncate">
              ~{COMPACT_FMT.format(liveSupplyAudit.feePool.impliedHistoricalBaseFeeOps)} fee ops
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
              <Layers className="h-3.5 w-3.5 shrink-0 text-violet-400" aria-hidden="true" />
              <span className="truncate">{copy.kpiProtocol}</span>
            </div>
            <div className="mt-1 text-base sm:text-xl font-bold font-mono tabular-nums text-violet-300 truncate">
              P{report.protocol.protocolVersion} · {report.ledgerPerformance.baseReservePi} Pi
            </div>
            <div className="text-[11px] font-mono text-slate-400 truncate">
              Ledger #{NUM_FMT.format(report.protocol.latestLedgerSequence)}
            </div>
          </div>
        </section>

        {/* Single-Row Scrollable Accessible Tablist (WCAG 1.4.1 non-color underline indicator) */}
        <div>
          <div
            role="tablist"
            aria-label="Pi Mainnet Data Analysis Sections"
            className="flex overflow-x-auto whitespace-nowrap border-b border-slate-800 gap-1 no-scrollbar"
          >
            {(
              [
                { id: "supply", label: copy.tabSupply, icon: Coins },
                { id: "vaults", label: copy.tabVaults, icon: Database },
                { id: "activity", label: copy.tabActivity, icon: Gauge },
                { id: "simulator", label: copy.tabSimulator, icon: Sliders },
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
                  className={`relative flex-none min-h-11 inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-mono uppercase tracking-wider transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400 ${
                    selected
                      ? "text-amber-300 after:content-[''] after:absolute after:inset-x-0 after:bottom-0 after:border-b-[3px] after:border-amber-400"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* TAB 1: 100B Supply & Migration Reconciliation */}
          <div
            role="tabpanel"
            aria-labelledby={`${uid}-tab-supply`}
            hidden={activeTab !== "supply"}
          >
            <div className="pt-4 space-y-4">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm sm:text-base font-semibold text-white">
                    {copy.supplyHeading}
                  </h2>
                  {cm.exact65BConservationVerified && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-700/60 bg-emerald-950/60 px-2.5 py-1 text-[11px] font-mono text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{copy.conservationVerified}</span>
                    </span>
                  )}
                </div>

                {/* Accessible SVG Stacked Bar Chart of the 65B Community Mining Pool */}
                <figure className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-300">
                    <span>65,000,000,000 Pi Community Mining Pool Breakdown</span>
                    <span className="text-amber-300 tabular-nums">
                      {cm.netPioneerMigratedExact} Pi Migrated
                    </span>
                  </div>
                  <svg
                    role="img"
                    viewBox="0 0 1000 44"
                    className="w-full h-8 rounded-xl overflow-hidden border border-slate-800"
                  >
                    <title>
                      65 Billion Pi Community Mining Pool split into Cold Vault, Staging Buffers, Locked Migrated, and Unlocked Liquid Pi
                    </title>
                    <rect
                      x={0}
                      y={0}
                      width={Math.max(0, cold65Pct * 10)}
                      height={44}
                      fill="#334155"
                    />
                    <rect
                      x={cold65Pct * 10}
                      y={0}
                      width={Math.max(0, staging65Pct * 10)}
                      height={44}
                      fill="#06b6d4"
                    />
                    <rect
                      x={(cold65Pct + staging65Pct) * 10}
                      y={0}
                      width={Math.max(0, locked65Pct * 10)}
                      height={44}
                      fill="#f59e0b"
                    />
                    <rect
                      x={(cold65Pct + staging65Pct + locked65Pct) * 10}
                      y={0}
                      width={Math.max(0, liquid65Pct * 10)}
                      height={44}
                      fill="#10b981"
                    />
                  </svg>
                  <figcaption className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
                      <div className="flex items-center gap-1.5 text-slate-400">
                        <span className="h-2.5 w-2.5 rounded-sm bg-slate-600 shrink-0" />
                        <span className="truncate">Cold Vault (74.8%)</span>
                      </div>
                      <div className="mt-1 font-mono font-bold text-slate-200 tabular-nums">
                        {fmtBillions(cm.coldUnallocatedPi)} Pi
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
                      <div className="flex items-center gap-1.5 text-cyan-300">
                        <span className="h-2.5 w-2.5 rounded-sm bg-cyan-500 shrink-0" />
                        <span className="truncate">Staging Queue (7.4%)</span>
                      </div>
                      <div className="mt-1 font-mono font-bold text-cyan-300 tabular-nums">
                        {fmtBillions(cm.stagingDistributorsBufferPi)} Pi
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
                      <div className="flex items-center gap-1.5 text-amber-300">
                        <span className="h-2.5 w-2.5 rounded-sm bg-amber-500 shrink-0" />
                        <span className="truncate">
                          Locked Boost ({lockupRatioPct}%)
                        </span>
                      </div>
                      <div className="mt-1 font-mono font-bold text-amber-300 tabular-nums">
                        {fmtBillions(cm.estimatedLockedMiningRewardsPi)} Pi
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
                      <div className="flex items-center gap-1.5 text-emerald-300">
                        <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500 shrink-0" />
                        <span className="truncate">
                          Unlocked Float ({100 - lockupRatioPct}%)
                        </span>
                      </div>
                      <div className="mt-1 font-mono font-bold text-emerald-300 tabular-nums">
                        {fmtBillions(cm.estimatedUnlockedLiquidPi)} Pi
                      </div>
                    </div>
                  </figcaption>
                </figure>

                {/* Lockup Ratio Slider */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <label
                      htmlFor={`${uid}-lockup-slider`}
                      className="font-medium text-slate-300"
                    >
                      {copy.lockupSliderLabel}
                    </label>
                    <span className="font-mono font-bold text-amber-300 tabular-nums">
                      {lockupRatioPct}% Locked / {100 - lockupRatioPct}% Liquid
                    </span>
                  </div>
                  <input
                    id={`${uid}-lockup-slider`}
                    type="range"
                    min={15}
                    max={85}
                    step={1}
                    value={lockupRatioPct}
                    onChange={(e) => setLockupRatioPct(Number(e.target.value))}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </div>

                {/* Remaining 35B Whitepaper Pools (20B Core Team, 10B Foundation, 5B Liquidity) */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-1">
                    <div className="text-xs font-mono text-slate-400">
                      20B Core Team (20/65 Rule)
                    </div>
                    <div className="text-base font-bold font-mono text-violet-300 tabular-nums">
                      {fmtBillions(
                        liveSupplyAudit.coreTeamAllocation.proportionalUnlockedByMigrationPi
                      )}{" "}
                      Pi
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Proportionally unlocked ({cm.migratedPctOf65B.toFixed(2)}%);{" "}
                      {fmtBillions(
                        liveSupplyAudit.coreTeamAllocation.stillVestedByMigrationRulePi
                      )}{" "}
                      Pi still migration-vested
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-1">
                    <div className="text-xs font-mono text-slate-400">
                      10B Foundation Cold Vault
                    </div>
                    <div className="text-base font-bold font-mono text-slate-100 tabular-nums">
                      {fmtBillions(liveSupplyAudit.foundationPool.coldRemainingPi)} Pi
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Remaining cold ({fmtBillions(liveSupplyAudit.foundationPool.deployedPi)}{" "}
                      Pi · {liveSupplyAudit.foundationPool.deployedPct}% mobilized)
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-1">
                    <div className="text-xs font-mono text-slate-400">
                      5B Liquidity Pool Vault
                    </div>
                    <div className="text-base font-bold font-mono text-cyan-300 tabular-nums">
                      {fmtBillions(liveSupplyAudit.liquidityPool.coldRemainingPi)} Pi
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Remaining cold ({fmtBillions(liveSupplyAudit.liquidityPool.deployedPi)}{" "}
                      Pi · {liveSupplyAudit.liquidityPool.deployedPct}% mobilized)
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* TAB 2: Verified Genesis & Migration Distributor Ledger Table */}
          <div
            role="tabpanel"
            aria-labelledby={`${uid}-tab-vaults`}
            hidden={activeTab !== "vaults"}
          >
            <div className="pt-4 space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: "ALL", label: copy.filterAll },
                    { id: "COLD_VAULTS", label: copy.filterCold },
                    { id: "MIGRATION_BUFFERS", label: copy.filterBuffers },
                    { id: "GENESIS_ROUTERS", label: copy.filterRouters },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={vaultFilter === f.id}
                    onClick={() => setVaultFilter(f.id)}
                    className={`min-h-9 rounded-xl border px-3 py-1.5 text-xs font-mono cursor-pointer transition-colors ${
                      vaultFilter === f.id
                        ? "border-amber-500/60 bg-amber-950/50 text-amber-200 font-semibold"
                        : "border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {/* Semantic Responsive Table Region (scrollable on keyboard & pointer, zero 384px overflow) */}
              <div
                tabIndex={0}
                role="region"
                aria-labelledby={`${uid}-vault-caption`}
                className="w-full overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
              >
                <table className="w-full border-collapse text-xs text-start">
                  <caption
                    id={`${uid}-vault-caption`}
                    className="px-4 py-3 text-start text-xs sm:text-sm font-semibold text-slate-200 border-b border-slate-800"
                  >
                    {copy.vaultTableCaption}
                  </caption>
                  <thead className="bg-slate-950/90 text-slate-400 font-mono uppercase text-[11px]">
                    <tr>
                      <th scope="col" className="px-3.5 py-2.5 text-start">
                        {copy.colAccount}
                      </th>
                      <th scope="col" className="px-3.5 py-2.5 text-start">
                        {copy.colRole}
                      </th>
                      <th scope="col" className="px-3.5 py-2.5 text-end">
                        {copy.colInitial}
                      </th>
                      <th scope="col" className="px-3.5 py-2.5 text-end">
                        {copy.colLiveBalance}
                      </th>
                      <th scope="col" className="px-3.5 py-2.5 text-end">
                        {copy.colVerify}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {filteredVaults.map((v) => (
                      <tr key={v.address} className="hover:bg-slate-800/35">
                        <th
                          scope="row"
                          className="px-3.5 py-3 text-start font-medium text-slate-100 whitespace-nowrap"
                        >
                          <div>{v.label}</div>
                          <div className="font-mono text-[11px] text-slate-400">
                            {shortAddr(v.address)}
                          </div>
                        </th>
                        <td className="px-3.5 py-3 font-mono text-[11px] text-slate-300 whitespace-nowrap">
                          {v.role}
                        </td>
                        <td className="px-3.5 py-3 text-end font-mono tabular-nums text-slate-300 whitespace-nowrap">
                          {fmtBillions(v.initialAllocationPi)} Pi
                        </td>
                        <td className="px-3.5 py-3 text-end font-mono font-bold tabular-nums text-amber-300 whitespace-nowrap">
                          {fmtBillions(Number(v.liveBalancePi))} Pi
                        </td>
                        <td className="px-3.5 py-3 text-end whitespace-nowrap">
                          <a
                            href={v.explorerUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Verify ${v.label} on Pi BlockExplorer`}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-[11px] text-cyan-300 hover:border-cyan-500/50"
                          >
                            <span>Verify</span>
                            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* TAB 3: Real-Time Operations, Claimable Lockups & Reserve Micro-Calculator */}
          <div
            role="tabpanel"
            aria-labelledby={`${uid}-tab-activity`}
            hidden={activeTab !== "activity"}
          >
            <div className="pt-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 space-y-3">
                <h2 className="text-sm font-semibold text-white">
                  {copy.opsHeading} (N = {report.operationsMix.sampleSize})
                </h2>
                <div className="space-y-2.5">
                  {report.operationsMix.categories.map((cat) => (
                    <div key={cat.category} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-200 truncate">{cat.label}</span>
                        <span className="font-mono tabular-nums text-amber-300 shrink-0">
                          {cat.sharePct}% ({cat.count} ops · {COMPACT_FMT.format(cat.volumePi)} Pi)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-950 overflow-hidden border border-slate-800">
                        <div
                          className="h-full bg-gradient-to-r from-amber-500 to-cyan-400"
                          style={{ width: `${Math.min(100, cat.sharePct)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="pt-2 border-t border-slate-800 grid grid-cols-3 gap-2 text-xs font-mono">
                  <div className="rounded-lg bg-slate-950 p-2 border border-slate-800">
                    <div className="text-[10px] text-slate-400">CLOSE CADENCE</div>
                    <div className="text-slate-100 font-bold mt-0.5">
                      {report.ledgerPerformance.avgCloseTimeSec}s
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-950 p-2 border border-slate-800">
                    <div className="text-[10px] text-slate-400">FLAT FEE</div>
                    <div className="text-emerald-300 font-bold mt-0.5">
                      {report.ledgerPerformance.baseFeePi} Pi
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-950 p-2 border border-slate-800">
                    <div className="text-[10px] text-slate-400">CAPACITY</div>
                    <div className="text-cyan-300 font-bold mt-0.5">
                      {report.ledgerPerformance.capacityUsagePct}%
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                {/* Claimable Lockup Horizons */}
                <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 space-y-2.5">
                  <h2 className="text-sm font-semibold text-white">
                    {copy.lockupHorizonHeading}
                  </h2>
                  <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                    <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5">
                      <div className="text-slate-400">Claimable Now</div>
                      <div className="text-emerald-300 font-bold text-sm mt-0.5">
                        {COMPACT_FMT.format(
                          report.lockupSample.horizonBuckets.claimableNowPi
                        )}{" "}
                        Pi
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5">
                      <div className="text-slate-400">&lt;= 90 Days</div>
                      <div className="text-cyan-300 font-bold text-sm mt-0.5">
                        {COMPACT_FMT.format(
                          report.lockupSample.horizonBuckets.within90DaysPi
                        )}{" "}
                        Pi
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5">
                      <div className="text-slate-400">90d – 1 Year</div>
                      <div className="text-amber-300 font-bold text-sm mt-0.5">
                        {COMPACT_FMT.format(
                          report.lockupSample.horizonBuckets.days90To365Pi
                        )}{" "}
                        Pi
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5">
                      <div className="text-slate-400">1 – 3 Years</div>
                      <div className="text-violet-300 font-bold text-sm mt-0.5">
                        {COMPACT_FMT.format(
                          report.lockupSample.horizonBuckets.years1To3Pi
                        )}{" "}
                        Pi
                      </div>
                    </div>
                  </div>
                </div>

                {/* Wallet Minimum Reserve Micro-Calculator */}
                <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
                    <Lock className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
                    <span>{copy.reserveCalcHeading}</span>
                  </h3>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label
                        htmlFor={`${uid}-w-bal`}
                        className="block text-[11px] text-slate-400 mb-1"
                      >
                        Balance (Pi)
                      </label>
                      <input
                        id={`${uid}-w-bal`}
                        type="number"
                        min={0}
                        step={1}
                        value={walletBalanceInput}
                        onChange={(e) => setWalletBalanceInput(Number(e.target.value || 0))}
                        className="w-full min-h-10 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-white"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`${uid}-w-sub`}
                        className="block text-[11px] text-slate-400 mb-1"
                      >
                        Subentries
                      </label>
                      <input
                        id={`${uid}-w-sub`}
                        type="number"
                        min={0}
                        max={50}
                        value={walletSubentriesInput}
                        onChange={(e) =>
                          setWalletSubentriesInput(Number(e.target.value || 0))
                        }
                        className="w-full min-h-10 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-white"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`${uid}-w-spon`}
                        className="block text-[11px] text-slate-400 mb-1"
                      >
                        Sponsored
                      </label>
                      <input
                        id={`${uid}-w-spon`}
                        type="number"
                        min={0}
                        max={50}
                        value={walletSponsoredInput}
                        onChange={(e) =>
                          setWalletSponsoredInput(Number(e.target.value || 0))
                        }
                        className="w-full min-h-10 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-white"
                      />
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                    <span className="text-slate-400">
                      Min Reserve: {walletReserveCalc.minimumReservePi} Pi (
                      {walletReserveCalc.reserveUnits} ×{" "}
                      {walletReserveCalc.baseReservePi} Pi)
                    </span>
                    <span className="text-emerald-300 font-bold">
                      Spendable: {walletReserveCalc.spendablePi} Pi
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* TAB 4: Interactive Macro-Liquidity & Capacity Simulator */}
          <div
            role="tabpanel"
            aria-labelledby={`${uid}-tab-simulator`}
            hidden={activeTab !== "simulator"}
          >
            <div className="pt-4 space-y-4">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 space-y-4">
                <h2 className="text-sm sm:text-base font-semibold text-white">
                  {copy.simHeading}
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 space-y-1">
                    <div className="flex justify-between text-xs">
                      <label htmlFor={`${uid}-sim-wallets`} className="text-slate-300">
                        {copy.simWalletsLabel}
                      </label>
                      <span className="font-mono font-bold text-amber-300">
                        {simWalletsM.toFixed(1)}M
                      </span>
                    </div>
                    <input
                      id={`${uid}-sim-wallets`}
                      type="range"
                      min={5}
                      max={60}
                      step={0.2}
                      value={simWalletsM}
                      onChange={(e) => setSimWalletsM(Number(e.target.value))}
                      className="w-full accent-amber-400 cursor-pointer"
                    />
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 space-y-1">
                    <div className="flex justify-between text-xs">
                      <label htmlFor={`${uid}-sim-avgbal`} className="text-slate-300">
                        {copy.simAvgBalLabel}
                      </label>
                      <span className="font-mono font-bold text-cyan-300">
                        {simAvgBalPi} Pi
                      </span>
                    </div>
                    <input
                      id={`${uid}-sim-avgbal`}
                      type="range"
                      min={100}
                      max={2000}
                      step={10}
                      value={simAvgBalPi}
                      onChange={(e) => setSimAvgBalPi(Number(e.target.value))}
                      className="w-full accent-cyan-400 cursor-pointer"
                    />
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 space-y-1">
                    <div className="flex justify-between text-xs">
                      <label htmlFor={`${uid}-sim-sub`} className="text-slate-300">
                        {copy.simSubentriesLabel}
                      </label>
                      <span className="font-mono font-bold text-violet-300">
                        {simSubentries.toFixed(1)}
                      </span>
                    </div>
                    <input
                      id={`${uid}-sim-sub`}
                      type="range"
                      min={0}
                      max={8}
                      step={0.2}
                      value={simSubentries}
                      onChange={(e) => setSimSubentries(Number(e.target.value))}
                      className="w-full accent-violet-400 cursor-pointer"
                    />
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 space-y-1">
                    <div className="flex justify-between text-xs">
                      <label htmlFor={`${uid}-sim-active`} className="text-slate-300">
                        {copy.simActiveShareLabel} ({simOpsPerDay} ops/d)
                      </label>
                      <span className="font-mono font-bold text-emerald-300">
                        {simActiveSharePct.toFixed(1)}%
                      </span>
                    </div>
                    <input
                      id={`${uid}-sim-active`}
                      type="range"
                      min={0.5}
                      max={35}
                      step={0.5}
                      value={simActiveSharePct}
                      onChange={(e) => setSimActiveSharePct(Number(e.target.value))}
                      className="w-full accent-emerald-400 cursor-pointer"
                    />
                  </div>
                </div>

                {/* Output Cards */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <div className="rounded-xl border border-emerald-800/50 bg-emerald-950/25 p-3">
                    <div className="text-[11px] font-mono text-emerald-300">
                      {copy.simLiquidFloat}
                    </div>
                    <div className="mt-1 text-base sm:text-lg font-bold font-mono text-white tabular-nums">
                      {fmtBillions(macroProjection.freelySpendableLiquidFloatPi)} Pi
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {macroProjection.effectiveLiquidShareOf100BPct}% of 100B max
                    </div>
                  </div>

                  <div className="rounded-xl border border-amber-800/50 bg-amber-950/25 p-3">
                    <div className="text-[11px] font-mono text-amber-300">
                      {copy.simReserveBound}
                    </div>
                    <div className="mt-1 text-base sm:text-lg font-bold font-mono text-white tabular-nums">
                      {fmtBillions(macroProjection.protocolReserveBoundPi)} Pi
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Non-spendable protocol floor
                    </div>
                  </div>

                  <div className="rounded-xl border border-violet-800/50 bg-violet-950/25 p-3">
                    <div className="text-[11px] font-mono text-violet-300">
                      {copy.simCoreTeamUnlock}
                    </div>
                    <div className="mt-1 text-base sm:text-lg font-bold font-mono text-white tabular-nums">
                      {fmtBillions(macroProjection.projectedCoreTeamProportionalUnlockPi)} Pi
                    </div>
                    <div className="text-[11px] text-slate-400">
                      At {macroProjection.projectedMigratedPctOf65B}% of 65B migrated
                    </div>
                  </div>

                  <div className="rounded-xl border border-cyan-800/50 bg-cyan-950/25 p-3">
                    <div className="text-[11px] font-mono text-cyan-300">
                      {copy.simCapacityLoad}
                    </div>
                    <div className="mt-1 text-base sm:text-lg font-bold font-mono text-white tabular-nums">
                      {macroProjection.ledgerCapacityUtilizationPct}% ({macroProjection.sustainedOpsPerSec} ops/s)
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {macroProjection.congestionRegime} · +
                      {COMPACT_FMT.format(macroProjection.annualizedFeePoolInflowPi)} Pi/yr fees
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
