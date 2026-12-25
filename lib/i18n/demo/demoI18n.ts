// Location: lib/i18n/demo/demoI18n.ts
// Global 6 (EN / TL / AR / ES / ID / ZH) copy for /demo and /demo/test-lab.

import type { LocaleCode } from "@/lib/i18n/translations";

export interface LocalizedDemoSectorCopy {
  title: string;
  subtitle: string;
}

export interface LocalizedDemoCopy {
  guidedFlowLabel: string;
  eyebrowBadge: string;
  heroTitle: string;
  heroBody: string;
  launchTestLabCta: string;
  activeStageLabel: string;
  resetBtn: string;
  prevBtn: string;
  openBtnPrefix: string;
  nextBtn: string;
  pioneerLabel: string;
  guestObserver: string;
  roleLabel: string;
  statusLabel: string;
  menuBtn: string;
  founderBtn: string;
  walkthroughHeading: string;
  academyLink: string;
  stepPrefix: string;
  goBtn: string;
  privacyLink: string;
  termsLink: string;
  sectors: readonly [
    LocalizedDemoSectorCopy,
    LocalizedDemoSectorCopy,
    LocalizedDemoSectorCopy,
    LocalizedDemoSectorCopy,
    LocalizedDemoSectorCopy,
    LocalizedDemoSectorCopy,
  ];
}

export interface LocalizedTestLabCopy {
  // Verification Result Card
  verdictHeading: string;
  gate1Title: string;
  gate2Title: string;
  gate3Title: string;
  gate4Title: string;
  mainnetBase: string;
  academyBase: string;
  requiredChambers: string;
  openBallotBtn: string;
  softVetoBtn: string;
  ratifyBtn: string;
  simLifecycle: string;
  // Tab 1: Market
  marketStep1Title: string;
  marketStep1Badge: string;
  lockEscrowPrefix: string;
  lockEscrowSuffix: string;
  sellerStep2Title: string;
  markDeliveredBtn: string;
  buyerStep3Title: string;
  confirmReleasePrefix: string;
  confirmReleaseSuffix: string;
  openDisputeBtn: string;
  disputePanelTitle: string;
  sellerRespondBtn: string;
  ruleBuyerBtn: string;
  ruleSellerBtn: string;
  auditTraceHeading: string;
  // Tab 2: Staking
  stakingHeading: string;
  feeSplitLabel: string;
  feeSplitValue: string;
  polReserveLabel: string;
  uptimeShieldLabel: string;
  uptimeLegend: string;
  simulateStakeBtn: string;
  simulateEpochPrefix: string;
  simulateEpochSuffix: string;
  accruedYieldLabel: string;
  claimedLabel: string;
  claimYieldBtn: string;
  requestUnbondBtn: string;
  // Tab 3: Node
  nodeHeading: string;
  nodeStepPrefix: string;
  nodeStepOf: string;
  nodeLabelField: string;
  nodeWalletField: string;
  nodeStep1Btn: string;
  nodeStep2Btn: string;
  rollingUptimeLabel: string;
  payoutEligibleBadge: string;
  quarantinedBadge: string;
  healthyPulseBtn: string;
  simOutageBtn: string;
  restoreShieldBtn: string;
  heartbeatLogHeading: string;
  // Tab 4: Gov Tiers
  govHeading: string;
  govIntro: string;
  govRunning: string;
  // Tab 5: Guardrails
  guardrailsHeading: string;
  guardrailsBadge: string;
  customVerifierHeading: string;
  customVerifierHint: string;
  proposerTierLabel: string;
  chamberLabel: string;
  targetParamLabel: string;
  proposedValLabel: string;
  titleLabel: string;
  descLabel: string;
  simCooldownLabel: string;
  verifyingBtn: string;
  runVerifyBtn: string;
  // Footer
  footerNote: string;
  piExplorerLink: string;
  dashboardLink: string;
}

export const DEMO_COPY: Record<LocaleCode, LocalizedDemoCopy> = {
  en: {
    guidedFlowLabel: "Guided Demo Flow",
    eyebrowBadge: "PI NETWORK + SOROBAN L2 MESH",
    heroTitle: "Non-Custodial P2P Commerce, Escrow & Sovereign DAO Governance",
    heroBody:
      "Controlled walkthrough linking marketplace commerce, 48h escrow, staking vaults, open Academy modules, DAO governance, and SoloHost telemetry.",
    launchTestLabCta: "Launch Interactive Mainnet Test-Lab (Zero Pi Risk)",
    activeStageLabel: "ACTIVE STAGE",
    resetBtn: "Reset",
    prevBtn: "Prev",
    openBtnPrefix: "Open",
    nextBtn: "Next",
    pioneerLabel: "Pioneer",
    guestObserver: "Guest Observer",
    roleLabel: "Role",
    statusLabel: "Status",
    menuBtn: "Menu",
    founderBtn: "Founder",
    walkthroughHeading: "Walkthrough Sequence",
    academyLink: "Academy",
    stepPrefix: "STEP",
    goBtn: "Go",
    privacyLink: "Privacy",
    termsLink: "Terms",
    sectors: [
      {
        title: "E-Network Market & PPP",
        subtitle: "Non-custodial P2P storefronts & native Pi checkout",
      },
      {
        title: "48h Timelocked Escrow",
        subtitle: "Soroban Protocol 30 vaults & 5-Elder VRF disputes",
      },
      {
        title: "Staking & Genesis LP Vault",
        subtitle: "1 PI : 1,000 mBZR peg & 70/30 epoch fee splits",
      },
      {
        title: "MESH Academy (Open)",
        subtitle: "Transparent community curriculum & 4-gate onboarding",
      },
      {
        title: "Genesis DAO & 5 Chambers",
        subtitle: "Multi-tier proposals, quorums & Elder adjudication",
      },
      {
        title: "SoloHost DePIN Node",
        subtitle: "Sandboxed local container & 92% Uptime Shield",
      },
    ],
  },
  tl: {
    guidedFlowLabel: "Gabay na Demo",
    eyebrowBadge: "PI NETWORK + SOROBAN L2 MESH",
    heroTitle: "Non-Custodial P2P Commerce, Escrow at Sovereign DAO Governance",
    heroBody:
      "Gabay na daloy na nag-uugnay sa merkado, 48h escrow, staking vaults, bukás na Academy modules, DAO governance, at SoloHost telemetry.",
    launchTestLabCta: "Buksan ang Mainnet Test-Lab (Walang Peligro sa Pi)",
    activeStageLabel: "AKTIBONG YUGTO",
    resetBtn: "I-reset",
    prevBtn: "Nakaraan",
    openBtnPrefix: "Buksan",
    nextBtn: "Susunod",
    pioneerLabel: "Pioneer",
    guestObserver: "Bisitang Tagamasid",
    roleLabel: "Papel",
    statusLabel: "Estado",
    menuBtn: "Menu",
    founderBtn: "Founder",
    walkthroughHeading: "Pagkakasunod ng Demo",
    academyLink: "Academy",
    stepPrefix: "HAKBANG",
    goBtn: "Buksan",
    privacyLink: "Privacy",
    termsLink: "Mga Tuntunin",
    sectors: [
      {
        title: "E-Network Market at PPP",
        subtitle: "Non-custodial P2P tindahan at native Pi checkout",
      },
      {
        title: "48h Timelocked Escrow",
        subtitle: "Soroban Protocol 30 vaults at 5-Elder VRF disputes",
      },
      {
        title: "Staking at Genesis LP Vault",
        subtitle: "1 PI : 1,000 mBZR peg at 70/30 hatian ng epoch fee",
      },
      {
        title: "MESH Academy (Bukás)",
        subtitle: "Malinaw na kurikulum ng komunidad at 4-step onboarding",
      },
      {
        title: "Genesis DAO at 5 Chamber",
        subtitle: "Multi-tier proposals, quorums at paghatol ng Elder",
      },
      {
        title: "SoloHost DePIN Node",
        subtitle: "Lokal na container at 92% Uptime Shield",
      },
    ],
  },
  ar: {
    guidedFlowLabel: "جولة العرض الإرشادية",
    eyebrowBadge: "شبكة PI + شبكة SOROBAN L2 MESH",
    heroTitle: "تجارة P2P غير وصائية، ضمان ذكي وحوكمة DAO سيادية",
    heroBody:
      "جولة منظمة تربط بين السوق المجتمعي وضمان 48 ساعة وخزائن التخزين ووحدات الأكاديمية وحوكمة DAO وقياسات SoloHost.",
    launchTestLabCta: "تشغيل مختبر الشبكة الرئيسية التفاعلي (دون مخاطرة بـ Pi)",
    activeStageLabel: "المرحلة النشطة",
    resetBtn: "إعادة تعيين",
    prevBtn: "السابق",
    openBtnPrefix: "فتح",
    nextBtn: "التالي",
    pioneerLabel: "الرائد",
    guestObserver: "ضيف مراقب",
    roleLabel: "الدور",
    statusLabel: "الحالة",
    menuBtn: "القائمة",
    founderBtn: "المؤسس",
    walkthroughHeading: "تسلسل الجولة التفاعلية",
    academyLink: "الأكاديمية",
    stepPrefix: "خطوة",
    goBtn: "انتقال",
    privacyLink: "الخصوصية",
    termsLink: "الشروط",
    sectors: [
      {
        title: "سوق E-Network والتجارة المحلية",
        subtitle: "متاجر P2P غير وصائية ودفع مباشر بعملة Pi الأصلية",
      },
      {
        title: "ضمان مقفل زمنياً لمدة 48 ساعة",
        subtitle: "خزائن Soroban Protocol 30 وتحكيم مجلس الحكماء الخمسة",
      },
      {
        title: "التخزين وخزنة سيولة Genesis LP",
        subtitle: "ربط 1 PI : 1,000 mBZR وتوزيع رسوم الحقبة 70/30",
      },
      {
        title: "أكاديمية MESH (مفتوحة)",
        subtitle: "منهج مجتمعي شفاف وتأهيل من 4 خطوات",
      },
      {
        title: "Genesis DAO والغرف الخمس",
        subtitle: "مقترحات متعددة المستويات ونصاب وتحكيم الحكماء",
      },
      {
        title: "عقدة SoloHost DePIN",
        subtitle: "حاوية محلية معزولة ودرع جهوزية 92%",
      },
    ],
  },
  es: {
    guidedFlowLabel: "Recorrido Guiado",
    eyebrowBadge: "PI NETWORK + SOROBAN L2 MESH",
    heroTitle: "Comercio P2P No Custodial, Escrow y Gobernanza DAO Soberana",
    heroBody:
      "Recorrido guiado que conecta el mercado, escrow de 48h, bóvedas de staking, módulos de Academia, gobernanza DAO y telemetría SoloHost.",
    launchTestLabCta: "Abrir Laboratorio Mainnet Interactivo (Cero Riesgo Pi)",
    activeStageLabel: "ETAPA ACTIVA",
    resetBtn: "Reiniciar",
    prevBtn: "Ant.",
    openBtnPrefix: "Abrir",
    nextBtn: "Sig.",
    pioneerLabel: "Pioneer",
    guestObserver: "Observador Invitado",
    roleLabel: "Rol",
    statusLabel: "Estado",
    menuBtn: "Menú",
    founderBtn: "Fundador",
    walkthroughHeading: "Secuencia del Recorrido",
    academyLink: "Academia",
    stepPrefix: "PASO",
    goBtn: "Ir",
    privacyLink: "Privacidad",
    termsLink: "Términos",
    sectors: [
      {
        title: "Mercado E-Network y PPP",
        subtitle: "Tiendas P2P no custodiales y pago en Pi nativo",
      },
      {
        title: "Escrow Bloqueado 48h",
        subtitle: "Bóvedas Soroban Protocol 30 y disputas de 5 Consejeros",
      },
      {
        title: "Staking y Bóveda LP Genesis",
        subtitle: "Paridad 1 PI : 1,000 mBZR y reparto de comisiones 70/30",
      },
      {
        title: "Academia MESH (Abierta)",
        subtitle: "Currículo comunitario transparente e inicio en 4 pasos",
      },
      {
        title: "Genesis DAO y 5 Cámaras",
        subtitle: "Propuestas por nivel, quórums y revisión de Consejeros",
      },
      {
        title: "Nodo DePIN SoloHost",
        subtitle: "Contenedor local aislado y Escudo de Actividad 92%",
      },
    ],
  },
  id: {
    guidedFlowLabel: "Panduan Demo",
    eyebrowBadge: "PI NETWORK + SOROBAN L2 MESH",
    heroTitle: "Perdagangan P2P Non-Kustodial, Escrow & Tata Kelola DAO Berdaulat",
    heroBody:
      "Panduan terstruktur yang menghubungkan pasar, escrow 48 jam, brankas staking, modul Akademi, tata kelola DAO, dan telemetri SoloHost.",
    launchTestLabCta: "Buka Lab Uji Mainnet Interaktif (0 Risiko Pi)",
    activeStageLabel: "TAHAP AKTIF",
    resetBtn: "Reset",
    prevBtn: "Sblm",
    openBtnPrefix: "Buka",
    nextBtn: "Lanjut",
    pioneerLabel: "Pioneer",
    guestObserver: "Pengamat Tamu",
    roleLabel: "Peran",
    statusLabel: "Status",
    menuBtn: "Menu",
    founderBtn: "Founder",
    walkthroughHeading: "Urutan Panduan",
    academyLink: "Akademi",
    stepPrefix: "LANGKAH",
    goBtn: "Buka",
    privacyLink: "Privasi",
    termsLink: "Ketentuan",
    sectors: [
      {
        title: "Pasar E-Network & PPP",
        subtitle: "Etalase P2P non-kustodial & checkout Pi asli",
      },
      {
        title: "Escrow Kunci Waktu 48 Jam",
        subtitle: "Brankas Soroban Protocol 30 & sengketa 5-Elder VRF",
      },
      {
        title: "Staking & Vault LP Genesis",
        subtitle: "Patokan 1 PI : 1,000 mBZR & bagi hasil 70/30",
      },
      {
        title: "Akademi MESH (Terbuka)",
        subtitle: "Kurikulum komunitas transparan & onboarding 4 langkah",
      },
      {
        title: "Genesis DAO & 5 Majelis",
        subtitle: "Proposal multi-tier, kuorum & ajudikasi Elder",
      },
      {
        title: "Node DePIN SoloHost",
        subtitle: "Kontainer lokal terisolasi & Perisai Uptime 92%",
      },
    ],
  },
  zh: {
    guidedFlowLabel: "引导演示流程",
    eyebrowBadge: "PI NETWORK + SOROBAN L2 MESH",
    heroTitle: "非托管点对点商业、智能托管与主权 DAO 治理",
    heroBody:
      "一站式串联社区市场、48 小时托管、质押金库、开放学院课程、DAO 治理与 SoloHost 节点遥测。",
    launchTestLabCta: "启动主网交互测试实验室（零 Pi 风险）",
    activeStageLabel: "当前阶段",
    resetBtn: "重置",
    prevBtn: "上一步",
    openBtnPrefix: "打开",
    nextBtn: "下一步",
    pioneerLabel: "先锋",
    guestObserver: "访客观察者",
    roleLabel: "角色",
    statusLabel: "状态",
    menuBtn: "菜单",
    founderBtn: "创始人",
    walkthroughHeading: "引导步骤列表",
    academyLink: "学院",
    stepPrefix: "步骤",
    goBtn: "前往",
    privacyLink: "隐私",
    termsLink: "条款",
    sectors: [
      {
        title: "E-Network 市场与本地商业",
        subtitle: "非托管 P2P 店铺与原生 Pi 结账",
      },
      {
        title: "48 小时时间锁托管",
        subtitle: "Soroban Protocol 30 金库与五长老 VRF 争议仲裁",
      },
      {
        title: "质押与创世 LP 金库",
        subtitle: "1 PI : 1,000 mBZR 锚定与 70/30 周期分润",
      },
      {
        title: "MESH 学院（免费开放）",
        subtitle: "透明社区课程与四步引导体系",
      },
      {
        title: "创世 DAO 与五议院",
        subtitle: "分级提案、法定人数与长老复核裁决",
      },
      {
        title: "SoloHost DePIN 节点",
        subtitle: "本地沙盒容器与 92% 在线护盾",
      },
    ],
  },
};

export const TEST_LAB_COPY: Record<LocaleCode, LocalizedTestLabCopy> = {
  en: {
    verdictHeading: "MESH 4-Gate Verification Result",
    gate1Title: "Gate 1 · Dual-Layer Cooldown",
    gate2Title: "Gate 2 · Layer 1 Semantic Firewall",
    gate3Title: "Gate 3 · Articles I–V Constitutional Adjudicator",
    gate4Title: "Gate 4 · Cryptographic Seal & Routing",
    mainnetBase: "Mainnet Base",
    academyBase: "Academy Base",
    requiredChambers: "Required Chambers",
    openBallotBtn: "1. Open Ballot",
    softVetoBtn: "2. Founder 72h Soft Veto",
    ratifyBtn: "3. Ratify & Execute",
    simLifecycle: "Simulated Lifecycle",
    marketStep1Title: "1. Buyer (Pi Browser) · Select Mainnet Demo Listing",
    marketStep1Badge: "Simulated 48h Native Pi Escrow",
    lockEscrowPrefix: "Lock",
    lockEscrowSuffix: "Pi Escrow",
    sellerStep2Title: "2. SoloHost Seller Fulfillment",
    markDeliveredBtn: "Mark Delivered / Fulfilled",
    buyerStep3Title: "3. Buyer Confirmation or Dispute Escalation",
    confirmReleasePrefix: "Confirm Delivery & Release",
    confirmReleaseSuffix: "Pi to Seller",
    openDisputeBtn: "Or Open 5-Elder Dispute",
    disputePanelTitle: "5-Elder VRF Dispute Resolution (Native Pi Only)",
    sellerRespondBtn: "Seller: Submit Dispute Response",
    ruleBuyerBtn: "Rule 4–1 Buyer (Refund Pi)",
    ruleSellerBtn: "Rule 4–1 Seller (Release Pi)",
    auditTraceHeading: "Escrow Audit Trace",
    stakingHeading: "Genesis LP Vault · 1,000 Pi Cap Simulator",
    feeSplitLabel: "Fee Split",
    feeSplitValue: "70% Stakers / 30% POL",
    polReserveLabel: "POL Reserve",
    uptimeShieldLabel: "Node Uptime Shield",
    uptimeLegend: "< 90% = 0x Suspended · 90–91.9% = Linear Ramp · ≥ 92% = Full 1.00x Weight",
    simulateStakeBtn: "Simulate Stake",
    simulateEpochPrefix: "Simulate Epoch",
    simulateEpochSuffix: "Settlement (+1.00 Pi Fee Pool)",
    accruedYieldLabel: "Accrued Real Yield",
    claimedLabel: "Claimed",
    claimYieldBtn: "Claim Yield",
    requestUnbondBtn: "Request 7d Unbond",
    nodeHeading: "SoloHost DePIN Node Registration & SLA Shield",
    nodeStepPrefix: "Step",
    nodeStepOf: "of 3",
    nodeLabelField: "Hardware Node Label",
    nodeWalletField: "Operator Pi Public Wallet (G…)",
    nodeStep1Btn: "Step 1: Register Operator Identity (BZR-USR-*)",
    nodeStep2Btn: "Step 2: Verify Hardware Binding & Activate Uptime Shield",
    rollingUptimeLabel: "Rolling 30d Uptime",
    payoutEligibleBadge: "PAYOUT ELIGIBLE",
    quarantinedBadge: "QUARANTINED · 0x",
    healthyPulseBtn: "Healthy Pulse (96.8%)",
    simOutageBtn: "Simulate Outage (87.2%)",
    restoreShieldBtn: "Restore Shield (92.4%)",
    heartbeatLogHeading: "Telemetry Heartbeat Log",
    govHeading: "Tier Proposal Presets (T1–T5 + Founder)",
    govIntro:
      "Tap any tier preset below to execute the real production MESH Adjudicator (read-only, zero DB writes) and inspect its constitutional clearance, cooldown schedule, and SHA-256 seal.",
    govRunning: "Executing live MESH Constitutional Adjudicator…",
    guardrailsHeading: "Unconstitutional Attack & Escalation Presets",
    guardrailsBadge: "Live MESH Firewall Test",
    customVerifierHeading: "Custom Proposal Live Verifier",
    customVerifierHint: "Try breaking MESH",
    proposerTierLabel: "Proposer Tier",
    chamberLabel: "Chamber",
    targetParamLabel: "Target Parameter",
    proposedValLabel: "Proposed Value",
    titleLabel: "Proposal Title",
    descLabel: "Proposal Description",
    simCooldownLabel: "Simulate active cooldown (submitted another proposal 30s ago)",
    verifyingBtn: "Verifying via MESH...",
    runVerifyBtn: "Run Live MESH Verification",
    footerNote: "Test-Lab runs live MESH rules in memory with zero DB or Mainnet wallet impact.",
    piExplorerLink: "Pi Explorer",
    dashboardLink: "Dashboard",
  },
  tl: {
    verdictHeading: "Resulta ng MESH 4-Gate Verification",
    gate1Title: "Gate 1 · Dual-Layer Cooldown",
    gate2Title: "Gate 2 · Layer 1 Semantic Firewall",
    gate3Title: "Gate 3 · Articles I–V Constitutional Adjudicator",
    gate4Title: "Gate 4 · Cryptographic Seal at Routing",
    mainnetBase: "Base sa Mainnet",
    academyBase: "Base sa Academy",
    requiredChambers: "Kailangang Chamber",
    openBallotBtn: "1. Buksan ang Balota",
    softVetoBtn: "2. Founder 72h Soft Veto",
    ratifyBtn: "3. Aprubahan at Ipatupad",
    simLifecycle: "Simuladong Siklo",
    marketStep1Title: "1. Buyer (Pi Browser) · Pumili ng Demo Listing",
    marketStep1Badge: "Simuladong 48h Native Pi Escrow",
    lockEscrowPrefix: "I-lock ang",
    lockEscrowSuffix: "Pi Escrow",
    sellerStep2Title: "2. Pagpapadala ng SoloHost Seller",
    markDeliveredBtn: "Markahang Naihatid / Natapos",
    buyerStep3Title: "3. Kumpirmasyon ng Buyer o Dispute",
    confirmReleasePrefix: "Kumpirmahin at Ilabas ang",
    confirmReleaseSuffix: "Pi sa Seller",
    openDisputeBtn: "O Magbukas ng 5-Elder Dispute",
    disputePanelTitle: "5-Elder VRF Dispute Resolution (Native Pi Lamang)",
    sellerRespondBtn: "Seller: Isumite ang Sagot sa Dispute",
    ruleBuyerBtn: "Hatol 4–1 Buyer (I-refund ang Pi)",
    ruleSellerBtn: "Hatol 4–1 Seller (Ilabas ang Pi)",
    auditTraceHeading: "Tala ng Escrow Audit",
    stakingHeading: "Genesis LP Vault · 1,000 Pi Cap Simulator",
    feeSplitLabel: "Hatian ng Bayarin",
    feeSplitValue: "70% Stakers / 30% POL",
    polReserveLabel: "Reserba ng POL",
    uptimeShieldLabel: "Uptime Shield ng Node",
    uptimeLegend: "< 90% = 0x Suspendido · 90–91.9% = Linear Ramp · ≥ 92% = Buong 1.00x Timbang",
    simulateStakeBtn: "Subukan ang Stake",
    simulateEpochPrefix: "Subukan ang Epoch",
    simulateEpochSuffix: "Settlement (+1.00 Pi Fee Pool)",
    accruedYieldLabel: "Naipong Kita",
    claimedLabel: "Nakuha na",
    claimYieldBtn: "Kunin ang Kita",
    requestUnbondBtn: "Humiling ng 7d Unbond",
    nodeHeading: "Pagrehistro ng SoloHost DePIN Node at SLA Shield",
    nodeStepPrefix: "Hakbang",
    nodeStepOf: "ng 3",
    nodeLabelField: "Pangalan ng Hardware Node",
    nodeWalletField: "Pi Public Wallet ng Operator (G…)",
    nodeStep1Btn: "Hakbang 1: Irehistro ang Operator ID (BZR-USR-*)",
    nodeStep2Btn: "Hakbang 2: I-verify ang Hardware at I-activate ang Shield",
    rollingUptimeLabel: "30-Araw na Uptime",
    payoutEligibleBadge: "KWALIPIKADO SA PAYOUT",
    quarantinedBadge: "QUARANTINED · 0x",
    healthyPulseBtn: "Malusog na Pulse (96.8%)",
    simOutageBtn: "Subukan ang Outage (87.2%)",
    restoreShieldBtn: "Ibalik ang Shield (92.4%)",
    heartbeatLogHeading: "Tala ng Heartbeat Telemetry",
    govHeading: "Mga Preset ng Panukala (T1–T5 + Founder)",
    govIntro:
      "Pindutin ang alinmang preset sa ibaba upang patakbuhin ang totoong MESH Adjudicator (read-only, 0 DB write) at suriin ang constitutional clearance, cooldown, at SHA-256 seal.",
    govRunning: "Pinapatakbo ang live MESH Constitutional Adjudicator…",
    guardrailsHeading: "Mga Preset ng Paglabag sa Konstitusyon at Escalation",
    guardrailsBadge: "Live MESH Firewall Test",
    customVerifierHeading: "Custom Proposal Live Verifier",
    customVerifierHint: "Subukang basagin ang MESH",
    proposerTierLabel: "Antas ng Nagmungkahi",
    chamberLabel: "Chamber",
    targetParamLabel: "Target na Parameter",
    proposedValLabel: "Iminungkahing Halaga",
    titleLabel: "Pamagat ng Panukala",
    descLabel: "Paglalarawan ng Panukala",
    simCooldownLabel: "Subukan ang aktibong cooldown (nagsumite 30 segundo ang nakalipas)",
    verifyingBtn: "Sinusuri sa MESH...",
    runVerifyBtn: "Patakbuhin ang Live MESH Verification",
    footerNote: "Pinapatakbo ng Test-Lab ang totoong tuntunin ng MESH sa memorya nang walang epekto sa DB o Mainnet wallet.",
    piExplorerLink: "Pi Explorer",
    dashboardLink: "Dashboard",
  },
  ar: {
    verdictHeading: "نتيجة التحقق رباعي البوابات في MESH",
    gate1Title: "البوابة 1 · التهدئة مزدوجة الطبقة",
    gate2Title: "البوابة 2 · جدار الحماية الدلالي (الطبقة 1)",
    gate3Title: "البوابة 3 · محكّم المواد الدستورية I–V",
    gate4Title: "البوابة 4 · الختم التشفيري والتوجيه",
    mainnetBase: "أساس الشبكة الرئيسية",
    academyBase: "أساس الأكاديمية",
    requiredChambers: "الغرف المطلوبة",
    openBallotBtn: "1. فتح التصويت",
    softVetoBtn: "2. تعليق المؤسس 72 ساعة",
    ratifyBtn: "3. التصديق والتنفيذ",
    simLifecycle: "دورة الحياة المحاكاة",
    marketStep1Title: "1. المشتري (متصفح Pi) · اختر عرضاً تجريبياً",
    marketStep1Badge: "ضمان Pi أصلي محاكى لمدة 48 ساعة",
    lockEscrowPrefix: "قفل ضمان",
    lockEscrowSuffix: "Pi",
    sellerStep2Title: "2. تنفيذ بائع SoloHost",
    markDeliveredBtn: "تأكيد التسليم / التنفيذ",
    buyerStep3Title: "3. تأكيد المشتري أو تصعيد النزاع",
    confirmReleasePrefix: "تأكيد الاستلام وتحرير",
    confirmReleaseSuffix: "Pi للبائع",
    openDisputeBtn: "أو فتح نزاع لدى الحكماء الخمسة",
    disputePanelTitle: "تحكيم نزاع الحكماء الخمسة (Pi الأصلي فقط)",
    sellerRespondBtn: "البائع: إرسال رد على النزاع",
    ruleBuyerBtn: "حكم 4–1 للمشتري (استرداد Pi)",
    ruleSellerBtn: "حكم 4–1 للبائع (تحرير Pi)",
    auditTraceHeading: "سجل تدقيق الضمان",
    stakingHeading: "خزنة Genesis LP · محاكي سقف 1,000 Pi",
    feeSplitLabel: "توزيع الرسوم",
    feeSplitValue: "70% للمخزّنين / 30% POL",
    polReserveLabel: "احتياطي POL",
    uptimeShieldLabel: "درع جهوزية العقدة",
    uptimeLegend: "أقل من 90% = 0x موقوف · 90–91.9% = تدريجي · ≥ 92% = وزن كامل 1.00x",
    simulateStakeBtn: "محاكاة التخزين",
    simulateEpochPrefix: "محاكاة تسوية الحقبة",
    simulateEpochSuffix: "(+1.00 Pi رسوم)",
    accruedYieldLabel: "العائد المستحق",
    claimedLabel: "المستلم",
    claimYieldBtn: "استلام العائد",
    requestUnbondBtn: "طلب فك الربط (7 أيام)",
    nodeHeading: "تسجيل عقدة SoloHost DePIN ودرع SLA",
    nodeStepPrefix: "الخطوة",
    nodeStepOf: "من 3",
    nodeLabelField: "اسم العقدة المادية",
    nodeWalletField: "عنوان محفظة Pi العام للمشغّل (G…)",
    nodeStep1Btn: "الخطوة 1: تسجيل هوية المشغّل (BZR-USR-*)",
    nodeStep2Btn: "الخطوة 2: تأكيد ربط العتاد وتفعيل درع الجهوزية",
    rollingUptimeLabel: "جهوزية آخر 30 يوماً",
    payoutEligibleBadge: "مؤهل للمكافأة",
    quarantinedBadge: "معزول · 0x",
    healthyPulseBtn: "نبضة سليمة (96.8%)",
    simOutageBtn: "محاكاة انقطاع (87.2%)",
    restoreShieldBtn: "استعادة الدرع (92.4%)",
    heartbeatLogHeading: "سجل نبضات القياس",
    govHeading: "قوالب مقترحات المستويات (T1–T5 + المؤسس)",
    govIntro:
      "اضغط على أي قالب أدناه لتشغيل محكّم MESH الفعلي (للقراءة فقط، 0 تعديل قاعدة بيانات) وفحص الاعتماد الدستوري وفترة التهدئة وختم SHA-256.",
    govRunning: "جاري تشغيل محكّم MESH الدستوري المباشر…",
    guardrailsHeading: "اختبارات المقترحات المخالفة للدستور والتصعيد",
    guardrailsBadge: "اختبار جدار MESH المباشر",
    customVerifierHeading: "مدقّق المقترح المخصص المباشر",
    customVerifierHint: "جرّب اختبار حواجز MESH",
    proposerTierLabel: "مستوى مقدّم المقترح",
    chamberLabel: "الغرفة",
    targetParamLabel: "المعامل المستهدف",
    proposedValLabel: "القيمة المقترحة",
    titleLabel: "عنوان المقترح",
    descLabel: "وصف المقترح",
    simCooldownLabel: "محاكاة تهدئة نشطة (تم إرسال مقترح آخر قبل 30 ثانية)",
    verifyingBtn: "جاري التحقق عبر MESH...",
    runVerifyBtn: "تشغيل التحقق المباشر عبر MESH",
    footerNote: "يشغّل المختبر قواعد MESH الحقيقية في الذاكرة دون أي تعديل على قاعدة البيانات أو محفظة الشبكة الرئيسية.",
    piExplorerLink: "مستكشف Pi",
    dashboardLink: "لوحة التحكم",
  },
  es: {
    verdictHeading: "Resultado de Verificación MESH (4 Puertas)",
    gate1Title: "Puerta 1 · Enfriamiento de Doble Capa",
    gate2Title: "Puerta 2 · Firewall Semántico Capa 1",
    gate3Title: "Puerta 3 · Adjudicador Constitucional (Art. I–V)",
    gate4Title: "Puerta 4 · Sello Criptográfico y Enrutamiento",
    mainnetBase: "Base Mainnet",
    academyBase: "Base Academia",
    requiredChambers: "Cámaras Requeridas",
    openBallotBtn: "1. Abrir Votación",
    softVetoBtn: "2. Veto Suave Fundador 72h",
    ratifyBtn: "3. Ratificar y Ejecutar",
    simLifecycle: "Ciclo Simulado",
    marketStep1Title: "1. Comprador (Pi Browser) · Selecciona Anuncio Demo",
    marketStep1Badge: "Escrow Pi Nativo Simulado 48h",
    lockEscrowPrefix: "Bloquear Escrow de",
    lockEscrowSuffix: "Pi",
    sellerStep2Title: "2. Entrega del Vendedor SoloHost",
    markDeliveredBtn: "Marcar Entregado / Completado",
    buyerStep3Title: "3. Confirmación del Comprador o Disputa",
    confirmReleasePrefix: "Confirmar Entrega y Liberar",
    confirmReleaseSuffix: "Pi al Vendedor",
    openDisputeBtn: "O Abrir Disputa (5 Consejeros)",
    disputePanelTitle: "Resolución de Disputa por 5 Consejeros VRF (Solo Pi)",
    sellerRespondBtn: "Vendedor: Enviar Respuesta a Disputa",
    ruleBuyerBtn: "Fallo 4–1 Comprador (Reembolsar Pi)",
    ruleSellerBtn: "Fallo 4–1 Vendedor (Liberar Pi)",
    auditTraceHeading: "Traza de Auditoría Escrow",
    stakingHeading: "Bóveda LP Genesis · Simulador Límite 1,000 Pi",
    feeSplitLabel: "Reparto Comisiones",
    feeSplitValue: "70% Stakers / 30% POL",
    polReserveLabel: "Reserva POL",
    uptimeShieldLabel: "Escudo de Actividad del Nodo",
    uptimeLegend: "< 90% = 0x Suspendido · 90–91.9% = Rampa Lineal · ≥ 92% = Peso 1.00x",
    simulateStakeBtn: "Simular Stake",
    simulateEpochPrefix: "Simular Cierre Época",
    simulateEpochSuffix: "(+1.00 Pi Comisiones)",
    accruedYieldLabel: "Rendimiento Acumulado",
    claimedLabel: "Reclamado",
    claimYieldBtn: "Reclamar",
    requestUnbondBtn: "Solicitar Desvinculación 7d",
    nodeHeading: "Registro de Nodo DePIN SoloHost y Escudo SLA",
    nodeStepPrefix: "Paso",
    nodeStepOf: "de 3",
    nodeLabelField: "Nombre del Nodo Físico",
    nodeWalletField: "Billetera Pública Pi del Operador (G…)",
    nodeStep1Btn: "Paso 1: Registrar Identidad Operador (BZR-USR-*)",
    nodeStep2Btn: "Paso 2: Verificar Hardware y Activar Escudo",
    rollingUptimeLabel: "Actividad 30 Días",
    payoutEligibleBadge: "APTO PARA PAGOS",
    quarantinedBadge: "EN CUARENTENA · 0x",
    healthyPulseBtn: "Pulso Sano (96.8%)",
    simOutageBtn: "Simular Caída (87.2%)",
    restoreShieldBtn: "Restaurar Escudo (92.4%)",
    heartbeatLogHeading: "Registro de Latidos Telemetría",
    govHeading: "Propuestas Predefinidas por Nivel (T1–T5 + Fundador)",
    govIntro:
      "Pulsa cualquier nivel para ejecutar el Adjudicador MESH real (solo lectura, 0 escrituras BD) e inspeccionar su aprobación, tiempos de espera y sello SHA-256.",
    govRunning: "Ejecutando Adjudicador Constitucional MESH…",
    guardrailsHeading: "Ataques Inconstitucionales y Escalaciones",
    guardrailsBadge: "Prueba Firewall MESH",
    customVerifierHeading: "Verificador de Propuesta Personalizada",
    customVerifierHint: "Intenta romper MESH",
    proposerTierLabel: "Nivel del Proponente",
    chamberLabel: "Cámara",
    targetParamLabel: "Parámetro Objetivo",
    proposedValLabel: "Valor Propuesto",
    titleLabel: "Título de Propuesta",
    descLabel: "Descripción de Propuesta",
    simCooldownLabel: "Simular espera activa (otra propuesta enviada hace 30s)",
    verifyingBtn: "Verificando en MESH...",
    runVerifyBtn: "Ejecutar Verificación MESH",
    footerNote: "El Laboratorio ejecuta reglas MESH en memoria sin tocar la BD ni billeteras Mainnet.",
    piExplorerLink: "Explorador Pi",
    dashboardLink: "Panel",
  },
  id: {
    verdictHeading: "Hasil Verifikasi 4-Gerbang MESH",
    gate1Title: "Gerbang 1 · Cooldown Lapis Ganda",
    gate2Title: "Gerbang 2 · Firewall Semantik Lapis 1",
    gate3Title: "Gerbang 3 · Ajudikator Konstitusi Pasal I–V",
    gate4Title: "Gerbang 4 · Segel Kriptografi & Rute",
    mainnetBase: "Basis Mainnet",
    academyBase: "Basis Akademi",
    requiredChambers: "Majelis Diperlukan",
    openBallotBtn: "1. Buka Pemungutan Suara",
    softVetoBtn: "2. Soft Veto Founder 72 Jam",
    ratifyBtn: "3. Sahkan & Eksekusi",
    simLifecycle: "Siklus Simulasi",
    marketStep1Title: "1. Pembeli (Pi Browser) · Pilih Produk Demo Mainnet",
    marketStep1Badge: "Simulasi Escrow Pi Asli 48 Jam",
    lockEscrowPrefix: "Kunci Escrow",
    lockEscrowSuffix: "Pi",
    sellerStep2Title: "2. Pemenuhan Penjual SoloHost",
    markDeliveredBtn: "Tandai Terkirim / Selesai",
    buyerStep3Title: "3. Konfirmasi Pembeli atau Eskalasi Sengketa",
    confirmReleasePrefix: "Konfirmasi & Lepas",
    confirmReleaseSuffix: "Pi ke Penjual",
    openDisputeBtn: "Atau Buka Sengketa 5-Elder",
    disputePanelTitle: "Penyelesaian Sengketa 5-Elder VRF (Khusus Pi Asli)",
    sellerRespondBtn: "Penjual: Kirim Tanggapan Sengketa",
    ruleBuyerBtn: "Putusan 4–1 Pembeli (Refund Pi)",
    ruleSellerBtn: "Putusan 4–1 Penjual (Lepas Pi)",
    auditTraceHeading: "Jejak Audit Escrow",
    stakingHeading: "Vault LP Genesis · Simulator Batas 1,000 Pi",
    feeSplitLabel: "Bagi Hasil Biaya",
    feeSplitValue: "70% Staker / 30% POL",
    polReserveLabel: "Cadangan POL",
    uptimeShieldLabel: "Perisai Uptime Node",
    uptimeLegend: "< 90% = 0x Ditangguhkan · 90–91.9% = Ramp Linear · ≥ 92% = Bobot Penuh 1.00x",
    simulateStakeBtn: "Simulasi Stake",
    simulateEpochPrefix: "Simulasi Penyelesaian Epoch",
    simulateEpochSuffix: "(+1.00 Pi Pool Biaya)",
    accruedYieldLabel: "Imbal Hasil Terkumpul",
    claimedLabel: "Diklaim",
    claimYieldBtn: "Klaim Hasil",
    requestUnbondBtn: "Ajukan Unbond 7 Hari",
    nodeHeading: "Registrasi Node DePIN SoloHost & Perisai SLA",
    nodeStepPrefix: "Langkah",
    nodeStepOf: "dari 3",
    nodeLabelField: "Label Node Perangkat Keras",
    nodeWalletField: "Dompet Publik Pi Operator (G…)",
    nodeStep1Btn: "Langkah 1: Daftarkan Identitas Operator (BZR-USR-*)",
    nodeStep2Btn: "Langkah 2: Verifikasi Perangkat & Aktifkan Perisai",
    rollingUptimeLabel: "Uptime 30 Hari",
    payoutEligibleBadge: "LAYAK PEMBAYARAN",
    quarantinedBadge: "KARANTINA · 0x",
    healthyPulseBtn: "Sinyal Sehat (96.8%)",
    simOutageBtn: "Simulasi Gangguan (87.2%)",
    restoreShieldBtn: "Pulihkan Perisai (92.4%)",
    heartbeatLogHeading: "Log Detak Jantung Telemetri",
    govHeading: "Preset Proposal Tier (T1–T5 + Founder)",
    govIntro:
      "Ketuk preset tier mana saja untuk menjalankan Ajudikator MESH produksi (hanya-baca, 0 tulis DB) dan periksa izin konstitusi, jadwal cooldown, serta segel SHA-256.",
    govRunning: "Menjalankan Ajudikator Konstitusi MESH…",
    guardrailsHeading: "Preset Serangan Inkonstitusional & Eskalasi",
    guardrailsBadge: "Uji Firewall MESH",
    customVerifierHeading: "Verifikator Proposal Kustom Langsung",
    customVerifierHint: "Coba uji batas MESH",
    proposerTierLabel: "Tier Pengusul",
    chamberLabel: "Majelis",
    targetParamLabel: "Parameter Target",
    proposedValLabel: "Nilai Usulan",
    titleLabel: "Judul Proposal",
    descLabel: "Deskripsi Proposal",
    simCooldownLabel: "Simulasi cooldown aktif (mengajukan proposal lain 30 dtk lalu)",
    verifyingBtn: "Memverifikasi di MESH...",
    runVerifyBtn: "Jalankan Verifikasi MESH",
    footerNote: "Lab Uji menjalankan aturan MESH di memori tanpa dampak pada DB atau dompet Mainnet.",
    piExplorerLink: "Penjelajah Pi",
    dashboardLink: "Dasbor",
  },
  zh: {
    verdictHeading: "MESH 四重门禁验证结果",
    gate1Title: "门禁 1 · 双层冷却校验",
    gate2Title: "门禁 2 · 第一层语义防火墙",
    gate3Title: "门禁 3 · 宪法第 I–V 条裁决引擎",
    gate4Title: "门禁 4 · 加密印章与路由",
    mainnetBase: "主网基准",
    academyBase: "学院基准",
    requiredChambers: "需表决议院",
    openBallotBtn: "1. 开启投票",
    softVetoBtn: "2. 创始人 72h 软否决",
    ratifyBtn: "3. 批准并执行",
    simLifecycle: "模拟生命周期",
    marketStep1Title: "1. 买家（Pi 浏览器）· 选择主网演示商品",
    marketStep1Badge: "模拟 48 小时原生 Pi 托管",
    lockEscrowPrefix: "锁定",
    lockEscrowSuffix: "Pi 托管",
    sellerStep2Title: "2. SoloHost 卖家履约",
    markDeliveredBtn: "标记已发货 / 已履约",
    buyerStep3Title: "3. 买家确认收货或发起争议",
    confirmReleasePrefix: "确认收货并释放",
    confirmReleaseSuffix: "Pi 给卖家",
    openDisputeBtn: "或发起五长老争议仲裁",
    disputePanelTitle: "五长老 VRF 争议裁决（仅限原生 Pi）",
    sellerRespondBtn: "卖家：提交争议回应",
    ruleBuyerBtn: "4–1 判买家胜（退还 Pi）",
    ruleSellerBtn: "4–1 判卖家胜（释放 Pi）",
    auditTraceHeading: "托管审计轨迹",
    stakingHeading: "创世 LP 金库 · 1,000 Pi 上限模拟器",
    feeSplitLabel: "费用分成",
    feeSplitValue: "70% 质押者 / 30% POL",
    polReserveLabel: "POL 储备",
    uptimeShieldLabel: "节点在线护盾",
    uptimeLegend: "< 90% = 0x 暂停 · 90–91.9% = 线性爬坡 · ≥ 92% = 满额 1.00x 权重",
    simulateStakeBtn: "模拟质押",
    simulateEpochPrefix: "模拟周期",
    simulateEpochSuffix: "结算（+1.00 Pi 费用池）",
    accruedYieldLabel: "累计真实收益",
    claimedLabel: "已领取",
    claimYieldBtn: "领取收益",
    requestUnbondBtn: "申请 7 天解押",
    nodeHeading: "SoloHost DePIN 节点注册与 SLA 护盾",
    nodeStepPrefix: "步骤",
    nodeStepOf: "/ 3",
    nodeLabelField: "硬件节点名称",
    nodeWalletField: "运营者 Pi 公钥钱包 (G…)",
    nodeStep1Btn: "第 1 步：注册运营者身份 (BZR-USR-*)",
    nodeStep2Btn: "第 2 步：校验硬件绑定并激活在线护盾",
    rollingUptimeLabel: "30 天滚动在线率",
    payoutEligibleBadge: "具备收益资格",
    quarantinedBadge: "已隔离 · 0x",
    healthyPulseBtn: "健康心跳 (96.8%)",
    simOutageBtn: "模拟离线 (87.2%)",
    restoreShieldBtn: "恢复护盾 (92.4%)",
    heartbeatLogHeading: "遥测心跳日志",
    govHeading: "全等级提案预设（T1–T5 + 创始人）",
    govIntro:
      "点击下方任意等级预设，即可运行真实的生产级 MESH 裁决引擎（只读、零数据库写入），查看宪法放行结果、冷却周期与 SHA-256 印章。",
    govRunning: "正在运行实时 MESH 宪法裁决引擎…",
    guardrailsHeading: "违宪攻击与边界升级预设",
    guardrailsBadge: "实时 MESH 防火墙测试",
    customVerifierHeading: "自定义提案实时验证器",
    customVerifierHint: "挑战 MESH 护栏",
    proposerTierLabel: "提案人等级",
    chamberLabel: "议院",
    targetParamLabel: "目标参数",
    proposedValLabel: "建议数值",
    titleLabel: "提案标题",
    descLabel: "提案说明",
    simCooldownLabel: "模拟冷却期生效（30 秒前刚提交过另一项提案）",
    verifyingBtn: "正在通过 MESH 验证...",
    runVerifyBtn: "运行实时 MESH 验证",
    footerNote: "测试实验室仅在内存中运行真实 MESH 规则，对数据库与主网钱包零影响。",
    piExplorerLink: "Pi 浏览器",
    dashboardLink: "仪表盘",
  },
};

export function getLocalizedDemoCopy(locale: LocaleCode): LocalizedDemoCopy {
  return DEMO_COPY[locale] ?? DEMO_COPY.en;
}

export function getLocalizedTestLabCopy(locale: LocaleCode): LocalizedTestLabCopy {
  return TEST_LAB_COPY[locale] ?? TEST_LAB_COPY.en;
}
