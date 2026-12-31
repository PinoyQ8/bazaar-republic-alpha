// Location: components/academy/PalmHandshakeLabWorkbench.tsx
// Phase 1 Prototype Workbench: Zero-Custody Contactless Palm-Handshake Lab
//   - Tab 1: ISO/IEC 24745 Cancelable 512-Bit BioHash, Dual-Palm Enrollment & Salt Revocation
//   - Tab 2: Physical Escrow Handover Proof-of-Delivery (`EscrowLock` & DropPoint / Courier)
//   - Tab 3: Capped Map-of-Pi POS "Wave-to-Pay" (<= 15 Pi/tx, <= 25 Pi/day) & 2-of-3 Vault Step-Up

"use client";

import React, { useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Hand,
  Lock,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Store,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import type { LocaleCode } from "@/lib/i18n/translations";
import { listSupportedCountryTaxProfiles } from "@/lib/fiscal/countryAdaptiveTaxEngine";
import {
  BIOHASH_TOTAL_BITS,
  RM14_MAX_GLOBAL_HAMMING_BITS,
  assertNoSecretOrPassphraseLeak,
  authorizePalmPosAllowanceSpend,
  computeBitwiseHammingDistance,
  computeCancelableBioHash512,
  createPalmEscrowDeliveryReceipt,
  enrollCancelablePalmCommitment,
  extractEphemeralPalmarFeatures,
  evaluatePalmVaultStepUpCosign,
  piToStroopsExact,
  reconstructPalmWitnessFromLiveScan,
  synthesizeFlexionCaptureFrames,
  verifyPalmEscrowDeliveryReceiptStateless,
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
  PHASE3_MAX_LOCAL_STORE_COHORT_SIZE,
  enrollPhase3DualModalMember,
  executePhase3DualModalPosCheckout,
  issueSimulatedPiVerifyZeroPiiClaim,
  registerMerchantUsbPalmPuck,
  synthesizeUsbPuckVascularTelemetry,
  verifyPiVerifyZeroPiiClaim,
  type DualModalSpoofScenario,
  type PiVerifyUseCaseScope,
  type UsbPalmPuckModel,
} from "@/lib/biometrics/phase3DualModalPiVerifyEngine";

type LabTab =
  | "enrollment"
  | "escrow"
  | "pos_vault"
  | "phase2_soroban"
  | "phase3_nir_piverify";
const TAB_ORDER: readonly LabTab[] = [
  "enrollment",
  "escrow",
  "pos_vault",
  "phase2_soroban",
  "phase3_nir_piverify",
];

interface LabCopy {
  back: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  zeroCustodyBadge: string;
  antiPhishingNotice: string;
  tabEnrollment: string;
  tabEscrow: string;
  tabPosVault: string;
  tabPhase2Soroban: string;
  tabPhase3NirPiVerify: string;
  handleLabel: string;
  handleHint: string;
  handSideLabel: string;
  leftPalm: string;
  rightPalm: string;
  rotateSaltBtn: string;
  testPhishingBtn: string;
  clearPhishingBtn: string;
  noiseLabel: string;
  scenarioLabel: string;
  impostorLabel: string;
  escrowHeading: string;
  posHeading: string;
  vaultHeading: string;
  amountLabel: string;
  priorSpentLabel: string;
  countryLabel: string;
  mitmToggleLabel: string;
  wideTimeboundsLabel: string;
  qrFallbackBadge: string;
}

const COPY: Record<LocaleCode, LabCopy> = {
  en: {
    back: "Back to Academy",
    eyebrow: "Phase 1 Biometric R&D · Zero Raw Biometric Custody",
    title: "Contactless Palm-Handshake Lab",
    subtitle:
      "Client-side ISO/IEC 24745 Cancelable 512-bit BioHash & RM(1,4) [16,5,8] Fuzzy Extractor for face-free Pi Escrow physical handover receipts, capped POS Wave-to-Pay, and 2-of-3 Sovereign Vault step-up.",
    zeroCustodyBadge: "0 RAW IMAGES UPLOADED · ISO 24745 REVOCABLE · RM(1,4) ECC",
    antiPhishingNotice:
      "Anti-Phishing Rule: Never enter your 24-word wallet passphrase on any palm or biometric screen. Enrollment binds strictly to your public @username or G... address in RAM.",
    tabEnrollment: "1. Cancelable BioHash & Revocation",
    tabEscrow: "2. Escrow Proof-of-Delivery",
    tabPosVault: "3. Capped POS & 2-of-3 Vault",
    tabPhase2Soroban: "4. Phase 2 Soroban POS + 4-Digit PIN",
    tabPhase3NirPiVerify: "5. Phase 3 USB NIR+RGB & PiVerify",
    handleLabel: "Public Pioneer Handle or G... Address",
    handleHint: "Public identifier only. 12/24-word mnemonics and S... seeds are automatically blocked.",
    handSideLabel: "Active Scanning Hand (Dual-Palm Enrolled)",
    leftPalm: "Left Palm",
    rightPalm: "Right Palm",
    rotateSaltBtn: "Rotate Revocation Salt Epoch",
    testPhishingBtn: "Test 24-Word Passphrase Block",
    clearPhishingBtn: "Restore Safe @username",
    noiseLabel: "Environmental Glare / Callus Noise (%)",
    scenarioLabel: "Camera Liveness & Spoof Scenario",
    impostorLabel: "Simulate Different Person's Palm (Impostor)",
    escrowHeading: "Physical Courier / DropPoint Handover Receipt",
    posHeading: "Map-of-Pi POS Wave-to-Pay (<= 15 Pi/tx, <= 25 Pi/day RGB Cap)",
    vaultHeading: "2-of-3 Sovereign Pi Wallet Vault Co-Signer Guard",
    amountLabel: "Transaction Subtotal (Pi)",
    priorSpentLabel: "Prior RGB POS Spend Today (Pi)",
    countryLabel: "Merchant Tax Jurisdiction",
    mitmToggleLabel: "Simulate Phishing MitM Destination Wallet Swap",
    wideTimeboundsLabel: "Simulate Wide Blank-Check XDR TimeBounds (600s > 180s)",
    qrFallbackBadge: "1-Tap Standard QR Pi.createPayment Fallback Ready",
  },
  tl: {
    back: "Bumalik sa Academy",
    eyebrow: "Phase 1 Biometric R&D · Walang Raw Biometric sa Server",
    title: "Contactless Palm-Handshake Lab",
    subtitle:
      "Client-side ISO/IEC 24745 Cancelable 512-bit BioHash at RM(1,4) Fuzzy Extractor para sa pisikal na Escrow handover, capped POS Wave-to-Pay, at 2-of-3 Vault.",
    zeroCustodyBadge: "0 RAW IMAGE UPLOAD · ISO 24745 REVOCABLE · RM(1,4) ECC",
    antiPhishingNotice:
      "Anti-Phishing Babala: Huwag kailanman ilagay ang 24-word passphrase sa anumang palm screen. Public @username o G... address lang ang ginagamit.",
    tabEnrollment: "1. Cancelable BioHash & Revocation",
    tabEscrow: "2. Escrow Proof-of-Delivery",
    tabPosVault: "3. Capped POS at 2-of-3 Vault",
    tabPhase2Soroban: "4. Phase 2 Soroban POS + 4-Digit PIN",
    tabPhase3NirPiVerify: "5. Phase 3 USB NIR+RGB & PiVerify",
    handleLabel: "Public Pioneer Handle o G... Address",
    handleHint: "Public identifier lamang. Awtomatikong hinaharang ang 24-word passphrase at S... seed.",
    handSideLabel: "Aktibong Palad (Parehong Kaliwa at Kanan Naka-enroll)",
    leftPalm: "Kaliwang Palad",
    rightPalm: "Kanang Palad",
    rotateSaltBtn: "I-rotate ang Revocation Salt Epoch",
    testPhishingBtn: "Subukan ang 24-Word Phishing Block",
    clearPhishingBtn: "Ibalik ang Ligtas na @username",
    noiseLabel: "Ingay sa Ilaw / Kalyo sa Palad (%)",
    scenarioLabel: "Liveness at Anti-Spoof Scenario",
    impostorLabel: "I-simulate ang Ibang Tao (Impostor Palm)",
    escrowHeading: "Resibo ng Pisikal na Courier / DropPoint Handover",
    posHeading: "Map-of-Pi POS Wave-to-Pay (<= 15 Pi/tx, <= 25 Pi/araw RGB Cap)",
    vaultHeading: "2-of-3 Sovereign Pi Wallet Vault Co-Signer Guard",
    amountLabel: "Halaga ng Order (Pi)",
    priorSpentLabel: "Nagastos Ngayong Araw sa RGB POS (Pi)",
    countryLabel: "Bansa ng Buwis ng Merchant",
    mitmToggleLabel: "I-simulate ang MitM Pagpapalit ng Destination Wallet",
    wideTimeboundsLabel: "I-simulate ang Malawak na XDR TimeBounds (600s > 180s)",
    qrFallbackBadge: "Handa ang 1-Tap QR Pi.createPayment Fallback",
  },
  ar: {
    back: "العودة إلى الأكاديمية",
    eyebrow: "المرحلة 1 للقياسات الحيوية · صفر تخزين لصور الكف الخام",
    title: "مختبر مصافحة بصمة الكف اللاتلامسية",
    subtitle:
      "بصمة كف قابلة للإلغاء بمعيار ISO/IEC 24745 (512 بت) ومستخرج RM(1,4) محلي بالكامل لإثبات التسليم الفعلي للضمان، والدفع الموجز في نقاط البيع، وحماية خزنة 2 من 3 بدون كشف الوجه.",
    zeroCustodyBadge: "صفر رفع للصور الخام · قابل للإلغاء ISO 24745 · تصحيح RM(1,4)",
    antiPhishingNotice:
      "قاعدة مكافحة التصيد: لا تُدخل عبارة استرداد المحفظة (24 كلمة) في أي شاشة بصمة كف إطلاقاً. يتم الربط حصرياً بالمعرف العام @username أو عنوان G... داخل ذاكرة الجهاز.",
    tabEnrollment: "1. البصمة القابلة للإلغاء والتدوير",
    tabEscrow: "2. إثبات التسليم الفعلي للضمان",
    tabPosVault: "3. نقطة البيع المحددة وخزنة 2 من 3",
    tabPhase2Soroban: "4. المرحلة 2 تفويض Soroban + رمز PIN",
    tabPhase3NirPiVerify: "5. المرحلة 3 ماسح NIR+RGB و PiVerify",
    handleLabel: "معرف الرائد العام أو عنوان G...",
    handleHint: "معرف عام فقط. يتم حظر عبارات 12/24 كلمة ومفاتيح S... السرية تلقائياً.",
    handSideLabel: "الكف النشطة للمسح (تسجيل الكفين معاً)",
    leftPalm: "الكف اليسرى",
    rightPalm: "الكف اليمنى",
    rotateSaltBtn: "تدوير حقبة ملح الإلغاء (Revocation)",
    testPhishingBtn: "اختبار حظر عبارة 24 كلمة",
    clearPhishingBtn: "استعادة المعرف الآمن @username",
    noiseLabel: "تشويش الإضاءة / خشونة الكف (%)",
    scenarioLabel: "سيناريو الحيوية وكشف التزييف",
    impostorLabel: "محاكاة كف شخص آخر (انتحال)",
    escrowHeading: "إيصال الاستلام الفعلي من المندوب / نقطة DropPoint",
    posHeading: "الدفع بلوحة الكف في نقاط البيع (حد 15 Pi للعملية و25 Pi يومياً)",
    vaultHeading: "حارس التوقيع المشترك لخزنة محفظة Pi السيادية (2 من 3)",
    amountLabel: "قيمة المعاملة (Pi)",
    priorSpentLabel: "الإنفاق السابق اليوم عبر كاميرا RGB (Pi)",
    countryLabel: "الدولة والنظام الضريبي للتاجر",
    mitmToggleLabel: "محاكاة هجوم تبديل عنوان المستلم (MitM)",
    wideTimeboundsLabel: "محاكاة نافذة صلاحية XDR واسعة (600 ثانية > 180)",
    qrFallbackBadge: "بديل الدفع الفوري برمز QR جاهز بضغطة واحدة",
  },
  es: {
    back: "Volver a la Academia",
    eyebrow: "I+D Biométrico Fase 1 · Cero Custodia Biométrica Cruda",
    title: "Laboratorio Palm-Handshake Sin Contacto",
    subtitle:
      "BioHash cancelable ISO/IEC 24745 de 512 bits y extractor difuso RM(1,4) en el cliente para prueba física de entrega en Escrow, pago POS con límite y bóveda 2-de-3.",
    zeroCustodyBadge: "0 IMÁGENES SUBIDAS · ISO 24745 REVOCABLE · RM(1,4) ECC",
    antiPhishingNotice:
      "Regla Anti-Phishing: Nunca ingrese su frase semilla de 24 palabras en pantallas biométricas. El registro usa solo su @usuario o clave pública G... en RAM.",
    tabEnrollment: "1. BioHash Cancelable y Revocación",
    tabEscrow: "2. Prueba Física de Entrega Escrow",
    tabPosVault: "3. POS con Límite y Bóveda 2-de-3",
    tabPhase2Soroban: "4. Fase 2 Soroban POS + PIN 4 Dígitos",
    tabPhase3NirPiVerify: "5. Fase 3 USB NIR+RGB y PiVerify",
    handleLabel: "Usuario Público Pioneer o Dirección G...",
    handleHint: "Solo identificador público. Frases de 12/24 palabras y semillas S... se bloquean.",
    handSideLabel: "Palma Activa (Ambas Palmas Registradas)",
    leftPalm: "Palma Izquierda",
    rightPalm: "Palma Derecha",
    rotateSaltBtn: "Rotar Época de Sal de Revocación",
    testPhishingBtn: "Probar Bloqueo de Semilla 24 Palabras",
    clearPhishingBtn: "Restaurar @usuario Seguro",
    noiseLabel: "Ruido Ambiental / Brillo / Callos (%)",
    scenarioLabel: "Escenario de Vida y Anti-Spoofing",
    impostorLabel: "Simular Palma de Impostor",
    escrowHeading: "Recibo de Entrega Física en Mensajería / DropPoint",
    posHeading: "Pago con Palma en POS Map-of-Pi (<= 15 Pi/tx, <= 25 Pi/día RGB)",
    vaultHeading: "Co-Firmante de Bóveda Soberana Pi 2-de-3",
    amountLabel: "Subtotal de Orden (Pi)",
    priorSpentLabel: "Gasto Previo Hoy en POS RGB (Pi)",
    countryLabel: "Jurisdicción Fiscal del Comercio",
    mitmToggleLabel: "Simular Cambio MitM de Billetera Destino",
    wideTimeboundsLabel: "Simular TimeBounds XDR Amplio (600s > 180s)",
    qrFallbackBadge: "Respaldo QR Pi.createPayment Listo en 1 Toque",
  },
  id: {
    back: "Kembali ke Akademi",
    eyebrow: "R&D Biometrik Fase 1 · Tanpa Penyimpanan Gambar Telapak Mentah",
    title: "Lab Palm-Handshake Nirsentuh",
    subtitle:
      "BioHash 512-bit ISO/IEC 24745 yang dapat dicabut & Fuzzy Extractor RM(1,4) di sisi klien untuk bukti serah-terima fisik Escrow, POS Wave-to-Pay berbatas, dan Vault 2-dari-3.",
    zeroCustodyBadge: "0 UPLOAD GAMBAR · ISO 24745 REVOCABLE · RM(1,4) ECC",
    antiPhishingNotice:
      "Aturan Anti-Phishing: Jangan pernah memasukkan frasa sandi 24 kata di layar biometrik mana pun. Pendaftaran hanya memakai @username atau alamat publik G... di RAM.",
    tabEnrollment: "1. BioHash & Rotasi pencabutan",
    tabEscrow: "2. Bukti Serah-Terima Escrow",
    tabPosVault: "3. POS Berbatas & Vault 2-dari-3",
    tabPhase2Soroban: "4. Fase 2 Soroban POS + PIN 4-Digit",
    tabPhase3NirPiVerify: "5. Fase 3 USB NIR+RGB & PiVerify",
    handleLabel: "Handle Publik Pioneer atau Alamat G...",
    handleHint: "Hanya identitas publik. Frasa 12/24 kata dan seed S... otomatis diblokir.",
    handSideLabel: "Telapak Aktif (Kiri & Kanan Terdaftar)",
    leftPalm: "Telapak Kiri",
    rightPalm: "Telapak Kanan",
    rotateSaltBtn: "Putar Epoch Salt Pencabutan",
    testPhishingBtn: "Uji Blokir Frasa 24 Kata",
    clearPhishingBtn: "Pulihkan @username Aman",
    noiseLabel: "Gangguan Cahaya / Kapalan (%)",
    scenarioLabel: "Skenario Liveness & Anti-Spoof",
    impostorLabel: "Simulasikan Telapak Orang Lain (Impostor)",
    escrowHeading: "Bukti Serah-Terima Fisik Kurir / DropPoint",
    posHeading: "POS Wave-to-Pay Map-of-Pi (Batas RGB <= 15 Pi/tx, <= 25 Pi/hari)",
    vaultHeading: "Penjaga Co-Signer Vault Dompet Pi 2-dari-3",
    amountLabel: "Subtotal Transaksi (Pi)",
    priorSpentLabel: "Pemakaian POS RGB Hari Ini (Pi)",
    countryLabel: "Yurisdiksi Pajak Merchant",
    mitmToggleLabel: "Simulasikan Serangan MitM Tukar Dompet Tujuan",
    wideTimeboundsLabel: "Simulasikan TimeBounds XDR Lebar (600d > 180d)",
    qrFallbackBadge: "Cadangan QR Pi.createPayment Siap 1-Ketuk",
  },
  zh: {
    back: "返回学院",
    eyebrow: "第一阶段生物识别研发 · 零原始掌纹图像托管",
    title: "无接触掌纹握手实验室",
    subtitle:
      "纯客户端 ISO/IEC 24745 可撤销 512 位 BioHash 与 RM(1,4) 模糊提取器：用于无需露脸的 Pi 托管实物交接凭证、限额 POS 挥手支付及 2-of-3 金库协同签名。",
    zeroCustodyBadge: "0 原始图像上传 · ISO 24745 可撤销 · RM(1,4) 纠错",
    antiPhishingNotice:
      "反钓鱼铁律：切勿在任何掌纹或生物识别页面输入 24 词助记词！掌纹承诺仅在设备内存中绑定公开 @用户名 或 G... 公钥地址。",
    tabEnrollment: "1. 可撤销 BioHash 与盐值轮换",
    tabEscrow: "2. 托管实物交接证明",
    tabPosVault: "3. 限额 POS 与 2-of-3 金库",
    tabPhase2Soroban: "4. 第二阶段 Soroban 授权与 4 位 PIN",
    tabPhase3NirPiVerify: "5. 第三阶段 USB 近红外静脉与 PiVerify",
    handleLabel: "先锋公开用户名或 G... 公钥地址",
    handleHint: "仅限公开标识。系统会自动拦截 12/24 词助记词及 S... 私钥。",
    handSideLabel: "当前扫描手掌（左右双掌均已注册）",
    leftPalm: "左手掌",
    rightPalm: "右手掌",
    rotateSaltBtn: "轮换撤销盐值纪元 (Epoch)",
    testPhishingBtn: "测试 24 词助记词钓鱼拦截",
    clearPhishingBtn: "恢复安全 @用户名",
    noiseLabel: "环境眩光 / 手掌老茧噪声 (%)",
    scenarioLabel: "活体微屈曲与防伪攻击场景",
    impostorLabel: "模拟冒充者手掌 (Impostor)",
    escrowHeading: "先锋快递 / DropPoint 实物当面交接回执",
    posHeading: "Map-of-Pi 商户挥手支付（RGB 限额 <= 15 Pi/笔，<= 25 Pi/日）",
    vaultHeading: "2-of-3 主权 Pi 钱包金库协同签名守卫",
    amountLabel: "交易金额 (Pi)",
    priorSpentLabel: "今日已用 RGB 挥手支付额度 (Pi)",
    countryLabel: "商户所在税务国家/地区",
    mitmToggleLabel: "模拟中间人篡改收款地址攻击 (MitM)",
    wideTimeboundsLabel: "模拟超宽 XDR 有效期空白支票 (600s > 180s)",
    qrFallbackBadge: "一键切换标准二维码 Pi.createPayment 备用通道就绪",
  },
};

const SAMPLE_FAKE_24_WORD_TEST =
  "alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa quebec romeo sierra tango uniform victor whiskey xray";

export default function PalmHandshakeLabWorkbench() {
  const { locale } = useLanguage();
  const copy = COPY[locale] || COPY.en;
  const uid = useId();
  const tabRefs = useRef<Record<LabTab, HTMLButtonElement | null>>({
    enrollment: null,
    escrow: null,
    pos_vault: null,
    phase2_soroban: null,
    phase3_nir_piverify: null,
  });

  const [activeTab, setActiveTab] = useState<LabTab>("enrollment");
  const [rawHandleInput, setRawHandleInput] = useState<string>("@pioneer_amina");
  const [handSide, setHandSide] = useState<PalmHandSide>("LEFT_PALM");
  const [revocationEpoch, setRevocationEpoch] = useState<number>(1);
  const [noisePct, setNoisePct] = useState<number>(6);
  const [scenario, setScenario] = useState<PresentationAttackScenario>(
    "LIVE_FLEXION_GESTURE"
  );
  const [impostorAttempt, setImpostorAttempt] = useState<boolean>(false);

  // POS & Vault controls
  const [amountPi, setAmountPi] = useState<number>(9.5);
  const [priorSpentPi, setPriorSpentPi] = useState<number>(4.0);
  const [countryCode, setCountryCode] = useState<string>("PH");
  const [simulateMitmSwap, setSimulateMitmSwap] = useState<boolean>(false);
  const [simulateWideTimebounds, setSimulateWideTimebounds] =
    useState<boolean>(false);

  // Phase 2 Stateful Soroban POS Allowance + 4-Digit PIN Simulator
  const initialPhase2Allowance = useMemo(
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
  const [p2Allowance, setP2Allowance] = useState<SorobanPalmAllowanceRecord>(
    initialPhase2Allowance
  );
  const [p2LookupToken, setP2LookupToken] = useState<string>("@pioneer_amina");
  const [p2Pin4, setP2Pin4] = useState<string>("7394");
  const [p2WalletBalPi, setP2WalletBalPi] = useState<number>(28);
  const [p2LastVerdict, setP2LastVerdict] = useState<{
    authorized: boolean;
    rejectionCode: string;
    nonceUsed: number | null;
    totalPi: string;
    remainingCapPi: string;
    minWalletPi: string;
    envelopeDigestHex: string | null;
  } | null>(null);

  // Phase 3 Dual-Modal (`850nm/940nm NIR` Vein + Polarized `RGB`) & `PiVerify` Oracle Controls
  const [p3PuckModel, setP3PuckModel] = useState<UsbPalmPuckModel>(
    "BAZAAR_PUCK_NIR850_V1"
  );
  const [p3Scenario, setP3Scenario] = useState<DualModalSpoofScenario>(
    "LIVE_PERFUSED_PALM_WAVE"
  );
  const [p3AmountPi, setP3AmountPi] = useState<number>(18.0);
  const [p3CohortSize, setP3CohortSize] = useState<number>(45);
  const [p3Pin4, setP3Pin4] = useState<string>("7394");
  const [p3PiVerifyBadge, setP3PiVerifyBadge] = useState<boolean>(true);
  const [p3PiVerifyScope, setP3PiVerifyScope] = useState<PiVerifyUseCaseScope>(
    "ELDER_5_VRF_ARBITRATION_SEAT"
  );

  const countryProfiles = useMemo(() => listSupportedCountryTaxProfiles(), []);

  // Anti-phishing input check
  const phishingCheck = useMemo(() => {
    try {
      assertNoSecretOrPassphraseLeak(rawHandleInput);
      return { blocked: false, safeHandle: rawHandleInput.trim() || "@pioneer_amina", error: null };
    } catch (err) {
      return {
        blocked: true,
        safeHandle: "@pioneer_amina",
        error:
          err instanceof Error
            ? err.message
            : "PHISHING_SECRET_INPUT_BLOCKED",
      };
    }
  }, [rawHandleInput]);

  const phase3Eval = useMemo(() => {
    const walletPub =
      "GB7HLN74IIY6PENSHHBBJJXWV6IZQDELTBZNXXORDGTL75O4KC5CUXEV";
    const puck = registerMerchantUsbPalmPuck({
      puckSerialId:
        p3PuckModel === "MAP_OF_PI_PRO_DUAL940"
          ? "PUCK-PRO940-HUB-09"
          : "PUCK-NIR850-HUB-01",
      merchantId: "merchant_flagship_supermarket_01",
      model: p3PuckModel,
    });
    const nonce = `p3_lab_${revocationEpoch}`;
    const telemetry = synthesizeUsbPuckVascularTelemetry({
      puck,
      scenario: p3Scenario,
      challengeNonce: nonce,
    });

    const primaryMember = enrollPhase3DualModalMember({
      pioneerHandle: phishingCheck.safeHandle,
      pioneerWalletPublicKey: walletPub,
      anatomicalIdentityTag: `anatomy:${phishingCheck.safeHandle}`,
      pin4: "7394",
      handSide,
      revocationEpoch,
      piVerifyBadgeActive: p3PiVerifyBadge,
    });

    // Keep live UI responsive by building exact target Member #0 + lightweight cohort stub markers up to p3CohortSize
    const cohort = Array.from({ length: p3CohortSize }, (_, idx) =>
      idx === 0
        ? primaryMember
        : {
            ...primaryMember,
            memberId: `nir_stub_${idx}`,
            pioneerHandle: `@store_regular_${idx}`,
          }
    );

    const pos = executePhase3DualModalPosCheckout({
      puck,
      vascularTelemetry: telemetry,
      expectedChallengeNonce: nonce,
      localStoreCohort: cohort,
      liveAnatomicalIdentityTag: impostorAttempt
        ? `impostor:${phishingCheck.safeHandle}`
        : `anatomy:${phishingCheck.safeHandle}`,
      handSide,
      environmentalNoiseRatio: noisePct / 100,
      presentedPin4: p3Pin4,
      countryCode,
      orderSubtotalStroops: piToStroopsExact(p3AmountPi),
      pioneerWalletBalanceStroops: piToStroopsExact(180),
      pioneerWalletSubentryCount: 2,
      network: "testnet",
    });

    const demoSecret = "bazaar-academy-piverify-demo-secret-key-v3";
    const nowSec = 1_767_180_000;
    const claim = issueSimulatedPiVerifyZeroPiiClaim({
      pioneerWalletPublicKey: walletPub,
      scope: p3PiVerifyScope,
      oracleSigningSecret: demoSecret,
      issuedAtSec: nowSec - 12,
      palmLivenessVerified: p3PiVerifyBadge,
    });
    const oracleVerdict = verifyPiVerifyZeroPiiClaim({
      claim,
      expectedPioneerWalletPublicKey: walletPub,
      requiredScope: p3PiVerifyScope,
      nowSec,
      oracleSigningSecret: demoSecret,
      network: "testnet",
    });

    return { puck, telemetry, primaryMember, pos, claim, oracleVerdict };
  }, [
    p3PuckModel,
    p3Scenario,
    revocationEpoch,
    phishingCheck.safeHandle,
    handSide,
    p3PiVerifyBadge,
    p3CohortSize,
    impostorAttempt,
    noisePct,
    p3Pin4,
    countryCode,
    p3AmountPi,
    p3PiVerifyScope,
  ]);

  // Dual-palm client-side enrollment records
  const enrolledRecords = useMemo(() => {
    const h = phishingCheck.safeHandle;
    return [
      enrollCancelablePalmCommitment({
        pioneerHandleOrPubKey: h,
        handSide: "LEFT_PALM",
        anatomicalIdentityTag: `anatomy:${h}`,
        revocationEpoch,
      }),
      enrollCancelablePalmCommitment({
        pioneerHandleOrPubKey: h,
        handSide: "RIGHT_PALM",
        anatomicalIdentityTag: `anatomy:${h}`,
        revocationEpoch,
      }),
    ];
  }, [phishingCheck.safeHandle, revocationEpoch]);

  // Unlinkability & Revocation cross-checks for Tab 1 telemetry
  const unlinkabilityStats = useMemo(() => {
    const h = phishingCheck.safeHandle;
    const baseFeatures = extractEphemeralPalmarFeatures({
      pioneerHandleOrPubKey: h,
      handSide,
      anatomicalIdentityTag: `anatomy:${h}`,
      environmentalNoiseRatio: 0,
    });
    const bazaarBioHash = computeCancelableBioHash512({
      ephemeralFeatures: baseFeatures,
      pioneerHandleOrPubKey: h,
      appDomainSalt: "bazaar-republic:mainnet:v1",
      revocationEpoch,
      userSaltHex: enrolledRecords[0].userSaltHex,
    });
    const externalAppBioHash = computeCancelableBioHash512({
      ephemeralFeatures: baseFeatures,
      pioneerHandleOrPubKey: h,
      appDomainSalt: "other-pi-ecosystem-app:v1",
      revocationEpoch,
      userSaltHex: enrolledRecords[0].userSaltHex,
    });
    const priorEpochBioHash = computeCancelableBioHash512({
      ephemeralFeatures: baseFeatures,
      pioneerHandleOrPubKey: h,
      appDomainSalt: "bazaar-republic:mainnet:v1",
      revocationEpoch: revocationEpoch + 1,
      userSaltHex: `${enrolledRecords[0].userSaltHex.slice(0, 28)}9999`,
    });

    const crossAppHamming = computeBitwiseHammingDistance(
      bazaarBioHash,
      externalAppBioHash
    );
    const rotatedEpochHamming = computeBitwiseHammingDistance(
      bazaarBioHash,
      priorEpochBioHash
    );

    return {
      bazaarBioHash,
      crossAppHamming,
      crossAppPct: ((crossAppHamming / BIOHASH_TOTAL_BITS) * 100).toFixed(1),
      rotatedEpochHamming,
      rotatedEpochPct: (
        (rotatedEpochHamming / BIOHASH_TOTAL_BITS) *
        100
      ).toFixed(1),
    };
  }, [phishingCheck.safeHandle, handSide, revocationEpoch, enrolledRecords]);

  // Live scan reconstruction + liveness evaluation
  const liveScanInput = useMemo(
    () => ({
      pioneerHandleOrPubKey: phishingCheck.safeHandle,
      handSide,
      anatomicalIdentityTag: impostorAttempt
        ? `impostor-hand:${phishingCheck.safeHandle}`
        : `anatomy:${phishingCheck.safeHandle}`,
      environmentalNoiseRatio: noisePct / 100,
      scanNonce: `interactive-epoch-${revocationEpoch}`,
    }),
    [phishingCheck.safeHandle, handSide, impostorAttempt, noisePct, revocationEpoch]
  );

  const livenessFrames = useMemo(
    () => synthesizeFlexionCaptureFrames(scenario),
    [scenario]
  );

  const liveRecon = useMemo(
    () =>
      reconstructPalmWitnessFromLiveScan({
        enrolledRecords,
        liveScan: liveScanInput,
        livenessFrames,
      }),
    [enrolledRecords, liveScanInput, livenessFrames]
  );

  const escrowReceipt = useMemo(() => {
    const receipt = createPalmEscrowDeliveryReceipt({
      enrolledRecords,
      liveScan: liveScanInput,
      livenessFrames,
      escrowId: "esc_bazaar_drop_9042",
      courierOrDropPointId: "droppoint_hub_07",
      geohash6: "wdw4b9",
      amountStroops: piToStroopsExact(amountPi),
      timestampSec: 1_767_168_400,
    });
    const activeRecord =
      enrolledRecords.find((r) => r.handSide === handSide) || enrolledRecords[0];
    const statelessValid = verifyPalmEscrowDeliveryReceiptStateless({
      receipt,
      enrolledPublicWitnessTagHex: activeRecord.publicWitnessTagHex,
    });
    return { receipt, statelessValid };
  }, [enrolledRecords, liveScanInput, livenessFrames, amountPi, handSide]);

  const posDecision = useMemo(
    () =>
      authorizePalmPosAllowanceSpend({
        enrolledRecords,
        liveScan: liveScanInput,
        livenessFrames,
        merchantId: "merchant_map_of_pi_cafe_12",
        countryCode,
        orderSubtotalStroops: piToStroopsExact(amountPi),
        priorSpentTodayStroops: piToStroopsExact(priorSpentPi),
      }),
    [
      enrolledRecords,
      liveScanInput,
      livenessFrames,
      countryCode,
      amountPi,
      priorSpentPi,
    ]
  );

  const vaultDecision = useMemo(() => {
    const cleanDest = "GB7HLN74IIY6PENSHHBBJJXWV6IZQDELTBZNXXORDGTL75O4KC5CUXEV";
    const swappedDest = "GATTACKERROGUEWALLET777777777777777777777777777777777777";
    return evaluatePalmVaultStepUpCosign({
      enrolledRecords,
      liveScan: {
        ...liveScanInput,
        pioneerHandleOrPubKey: rawHandleInput,
      },
      livenessFrames,
      userConfirmedDestination: cleanDest,
      userConfirmedAmountStroops: piToStroopsExact(amountPi),
      parsedXdrDestination: simulateMitmSwap ? swappedDest : cleanDest,
      parsedXdrAmountStroops: piToStroopsExact(amountPi),
      xdrTimeBoundsWindowSec: simulateWideTimebounds ? 600 : 120,
      txHashHex:
        "9460df3695e246d744f6158140fe0335397a0ba7f4b73bc63066046d12c61209",
    });
  }, [
    enrolledRecords,
    liveScanInput,
    rawHandleInput,
    livenessFrames,
    amountPi,
    simulateMitmSwap,
    simulateWideTimebounds,
  ]);

  const handleTabKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    current: LabTab
  ) => {
    const isRtl = locale === "ar";
    const idx = TAB_ORDER.indexOf(current);
    let nextIdx = idx;

    if (e.key === "ArrowRight") {
      nextIdx = isRtl
        ? (idx - 1 + TAB_ORDER.length) % TAB_ORDER.length
        : (idx + 1) % TAB_ORDER.length;
    } else if (e.key === "ArrowLeft") {
      nextIdx = isRtl
        ? (idx + 1) % TAB_ORDER.length
        : (idx - 1 + TAB_ORDER.length) % TAB_ORDER.length;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = TAB_ORDER.length - 1;
    } else {
      return;
    }

    e.preventDefault();
    const nextTab = TAB_ORDER[nextIdx];
    setActiveTab(nextTab);
    const btn = tabRefs.current[nextTab];
    btn?.focus();
    btn?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  const activeEnrollment =
    enrolledRecords.find((r) => r.handSide === handSide) || enrolledRecords[0];

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-3 sm:px-6 py-5">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Top Back Link & Zero-Custody Badge */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/academy"
            className="min-h-11 inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-slate-700 transition-colors"
          >
            {locale === "ar" ? (
              <ArrowRight className="w-4 h-4 shrink-0 text-emerald-400" aria-hidden="true" />
            ) : (
              <ArrowLeft className="w-4 h-4 shrink-0 text-emerald-400" aria-hidden="true" />
            )}
            <span>{copy.back}</span>
          </Link>

          <span className="rounded-lg border border-emerald-800/80 bg-emerald-950/60 px-2.5 py-1 font-mono text-[11px] font-semibold text-emerald-300">
            {copy.zeroCustodyBadge}
          </span>
        </div>

        {/* Hero Header */}
        <header className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-5 space-y-3">
          <div className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold uppercase tracking-wider text-cyan-300">
            <Hand className="w-4 h-4 shrink-0 text-cyan-400" aria-hidden="true" />
            <span>{copy.eyebrow}</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-white leading-tight">
            {copy.title}
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            {copy.subtitle}
          </p>

          {/* Mandatory Anti-Phishing Inline Transparency Banner */}
          <div className="rounded-xl border border-amber-700/70 bg-amber-950/35 p-3 flex items-start gap-2.5 text-xs text-amber-100">
            <ShieldAlert
              className="w-4 h-4 shrink-0 text-amber-400 mt-0.5"
              aria-hidden="true"
            />
            <span className="leading-relaxed">{copy.antiPhishingNotice}</span>
          </div>
        </header>

        {/* Centralized Polite Status Announcer */}
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {phishingCheck.blocked
            ? "Phishing secret blocked."
            : liveRecon.matched
            ? `Palm matched with ${liveRecon.observedHammingBits} bit errors corrected.`
            : `Palm rejected: ${liveRecon.failureReason}.`}
        </div>

        {/* Shared Interactive Contactless Palm Capture & Telemetry Strip */}
        <section
          aria-labelledby={`${uid}-scanner-heading`}
          className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id={`${uid}-scanner-heading`}
              className="text-sm sm:text-base font-semibold text-white flex items-center gap-2"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>Client-Side Ephemeral Palm Sensor & Liveness PAD Simulator</span>
            </h2>

            <span
              className={`rounded-md border px-2.5 py-1 font-mono text-xs font-semibold ${
                phishingCheck.blocked
                  ? "border-rose-700 bg-rose-950/70 text-rose-200"
                  : liveRecon.matched
                  ? "border-emerald-700 bg-emerald-950/70 text-emerald-200"
                  : "border-amber-700 bg-amber-950/70 text-amber-200"
              }`}
            >
              {phishingCheck.blocked
                ? "SECRET / PASSPHRASE BLOCKED"
                : liveRecon.matched
                ? `VERIFIED · HD ${liveRecon.observedHammingBits}/${RM14_MAX_GLOBAL_HAMMING_BITS} BITS (${liveRecon.observedNoisePct}%)`
                : `REJECTED · ${liveRecon.liveness.detectedSpoofReason !== "NONE" ? liveRecon.liveness.detectedSpoofReason : liveRecon.failureReason}`}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left: Visual Contactless Palm ROI & Crease Flexion SVG */}
            <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-slate-950 p-3.5 space-y-3">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-slate-300">
                  {handSide === "LEFT_PALM" ? copy.leftPalm : copy.rightPalm} · Epoch #{revocationEpoch}
                </span>
                <span
                  className={
                    liveRecon.liveness.passed ? "text-emerald-300" : "text-rose-300"
                  }
                >
                  PAD {liveRecon.liveness.livenessScore}/100
                </span>
              </div>

              <div className="relative mx-auto max-w-[230px] aspect-square rounded-xl border border-cyan-900/60 bg-slate-900/90 flex items-center justify-center p-3">
                <svg
                  role="img"
                  viewBox="0 0 200 200"
                  className="w-full h-full"
                >
                  <title>
                    Contactless Palm Region of Interest and Principal Palmar Flexion Lines
                  </title>
                  {/* Contactless alignment ring */}
                  <circle
                    cx="100"
                    cy="104"
                    r="84"
                    fill="none"
                    stroke={liveRecon.matched ? "#10b981" : "#f59e0b"}
                    strokeWidth="2"
                    strokeDasharray="6 4"
                  />
                  {/* Stylised Palm Outline */}
                  <path
                    d="M62 165 C48 145, 44 112, 48 88 C50 74, 58 72, 62 86 L65 52 C66 40, 76 40, 78 52 L82 38 C84 26, 95 26, 97 38 L101 80 L105 36 C107 25, 118 26, 119 38 L121 82 L127 48 C130 37, 140 40, 139 53 L135 104 L148 86 C155 78, 164 85, 157 98 L138 142 C131 159, 116 170, 96 170 Z"
                    fill="rgba(15, 23, 42, 0.85)"
                    stroke="#38bdf8"
                    strokeWidth="2"
                  />
                  {/* Normalized ROI Box */}
                  <rect
                    x="68"
                    y="88"
                    width="64"
                    height="58"
                    rx="6"
                    fill="rgba(16, 185, 129, 0.08)"
                    stroke="#34d399"
                    strokeWidth="1.5"
                  />
                  {/* Heart, Head & Life Principal Palmar Creases */}
                  <path
                    d="M72 102 Q100 95 128 106"
                    fill="none"
                    stroke="#34d399"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                  <path
                    d="M71 114 Q98 112 125 124"
                    fill="none"
                    stroke="#22d3ee"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                  <path
                    d="M86 94 Q78 120 92 143"
                    fill="none"
                    stroke="#a78bfa"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                </svg>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setHandSide("LEFT_PALM")}
                  aria-pressed={handSide === "LEFT_PALM"}
                  className={`min-h-10 rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                    handSide === "LEFT_PALM"
                      ? "border-emerald-500 bg-emerald-950/70 text-emerald-200"
                      : "border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  {copy.leftPalm}
                </button>
                <button
                  type="button"
                  onClick={() => setHandSide("RIGHT_PALM")}
                  aria-pressed={handSide === "RIGHT_PALM"}
                  className={`min-h-10 rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                    handSide === "RIGHT_PALM"
                      ? "border-emerald-500 bg-emerald-950/70 text-emerald-200"
                      : "border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  {copy.rightPalm}
                </button>
              </div>
            </div>

            {/* Right: Sensor & Spoof Controls */}
            <div className="lg:col-span-7 space-y-3">
              <div>
                <label
                  htmlFor={`${uid}-handle`}
                  className="block text-xs font-semibold text-slate-200"
                >
                  {copy.handleLabel}
                </label>
                <p id={`${uid}-handle-hint`} className="text-[11px] text-slate-400 mt-0.5">
                  {copy.handleHint}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  <input
                    id={`${uid}-handle`}
                    type="text"
                    value={rawHandleInput}
                    aria-describedby={`${uid}-handle-hint`}
                    aria-invalid={phishingCheck.blocked}
                    onChange={(e) => setRawHandleInput(e.target.value)}
                    className="flex-1 min-w-[200px] min-h-10 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white"
                  />
                  {phishingCheck.blocked ? (
                    <button
                      type="button"
                      onClick={() => setRawHandleInput("@pioneer_amina")}
                      className="min-h-10 rounded-xl border border-emerald-700 bg-emerald-950/70 px-3 py-2 text-xs font-semibold text-emerald-200 cursor-pointer"
                    >
                      {copy.clearPhishingBtn}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setRawHandleInput(SAMPLE_FAKE_24_WORD_TEST)}
                      className="min-h-10 rounded-xl border border-rose-800/80 bg-rose-950/50 px-3 py-2 text-xs font-semibold text-rose-200 hover:border-rose-600 cursor-pointer"
                    >
                      {copy.testPhishingBtn}
                    </button>
                  )}
                </div>
                {phishingCheck.blocked && (
                  <div
                    role="alert"
                    className="mt-2 rounded-lg border border-rose-700 bg-rose-950/60 p-2.5 text-xs text-rose-200 flex items-center gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" aria-hidden="true" />
                    <span>{phishingCheck.error}</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor={`${uid}-noise`} className="font-medium text-slate-200">
                      {copy.noiseLabel}
                    </label>
                    <span className="font-mono font-bold text-cyan-300 tabular-nums">
                      {noisePct}%
                    </span>
                  </div>
                  <input
                    id={`${uid}-noise`}
                    type="range"
                    min={0}
                    max={32}
                    step={1}
                    value={noisePct}
                    onChange={(e) => setNoisePct(Number(e.target.value))}
                    className="w-full cursor-pointer"
                  />
                  <div className="text-[11px] text-slate-400 font-mono">
                    RM(1,6) [64,7,32] corrects up to {RM14_MAX_GLOBAL_HAMMING_BITS}/512 bits (17.2%)
                  </div>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1.5">
                  <label
                    htmlFor={`${uid}-scenario`}
                    className="block text-xs font-medium text-slate-200"
                  >
                    {copy.scenarioLabel}
                  </label>
                  <select
                    id={`${uid}-scenario`}
                    value={scenario}
                    onChange={(e) =>
                      setScenario(e.target.value as PresentationAttackScenario)
                    }
                    className="w-full min-h-10 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    <option value="LIVE_FLEXION_GESTURE">
                      Live Open-Palm -&gt; Half-Curl Flexion (Pass)
                    </option>
                    <option value="STATIC_PHOTO_PRINTOUT">
                      Attack: High-Res Printed Palm Photo (PAD Block)
                    </option>
                    <option value="OLED_SCREEN_REPLAY">
                      Attack: OLED Tablet Video Replay (PAD Block)
                    </option>
                    <option value="RIGID_SILICONE_MOLD">
                      Attack: Rigid 3D Silicone Hand Cast (PAD Block)
                    </option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={impostorAttempt}
                    onChange={(e) => setImpostorAttempt(e.target.checked)}
                    className="rounded border-slate-700"
                  />
                  <span>{copy.impostorLabel}</span>
                </label>

                <button
                  type="button"
                  onClick={() => setRevocationEpoch((n) => n + 1)}
                  className="min-h-10 inline-flex items-center gap-1.5 rounded-xl border border-cyan-800/80 bg-cyan-950/50 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:border-cyan-600 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {copy.rotateSaltBtn} (#{revocationEpoch})
                  </span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Single-Row Scrollable Tablist (WCAG 1.4.1 shape indicator via bottom border) */}
        <div className="space-y-4">
          <div
            role="tablist"
            aria-label="Phase 1 Palm-Handshake Prototype Modules"
            className="flex overflow-x-auto border-b border-slate-800 gap-1"
          >
            {(
              [
                ["enrollment", copy.tabEnrollment],
                ["escrow", copy.tabEscrow],
                ["pos_vault", copy.tabPosVault],
                ["phase2_soroban", copy.tabPhase2Soroban],
                ["phase3_nir_piverify", copy.tabPhase3NirPiVerify],
              ] as const
            ).map(([tabKey, label]) => {
              const selected = activeTab === tabKey;
              return (
                <button
                  key={tabKey}
                  ref={(el) => {
                    tabRefs.current[tabKey] = el;
                  }}
                  id={`${uid}-tab-${tabKey}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveTab(tabKey)}
                  onKeyDown={(e) => handleTabKeyDown(e, tabKey)}
                  className={`flex-none min-h-11 px-4 py-2.5 text-xs sm:text-sm font-mono whitespace-nowrap cursor-pointer border-b-[3px] transition-colors ${
                    selected
                      ? "border-emerald-400 text-emerald-300"
                      : "border-transparent text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* TAB 1: ISO/IEC 24745 Cancelable BioHash & Revocation */}
          <div
            role="tabpanel"
            aria-labelledby={`${uid}-tab-enrollment`}
            hidden={activeTab !== "enrollment"}
          >
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 font-mono text-xs">
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1">
                  <div className="text-slate-400">Error-Corrected Blocks</div>
                  <div className="text-base font-bold text-emerald-300 tabular-nums">
                    {liveRecon.blocksCorrected} / 8 RM(1,6)
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Observed HD: {liveRecon.observedHammingBits} / 512 bits
                  </div>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1">
                  <div className="text-slate-400">Cross-App Unlinkability</div>
                  <div className="text-base font-bold text-cyan-300 tabular-nums">
                    {unlinkabilityStats.crossAppHamming} / 512 bits (
                    {unlinkabilityStats.crossAppPct}%)
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Ideal orthogonal target ~50.0%
                  </div>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1">
                  <div className="text-slate-400">Salt Rotation Divergence</div>
                  <div className="text-base font-bold text-violet-300 tabular-nums">
                    {unlinkabilityStats.rotatedEpochHamming} / 512 bits (
                    {unlinkabilityStats.rotatedEpochPct}%)
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Old leaked commitment permanently dead
                  </div>
                </div>
              </div>

              <div className="space-y-2 font-mono text-xs">
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1">
                  <div className="text-slate-400">
                    Salted On-Chain / Escrow Commitment (`SHA-256`, Zero Raw Palm Data):
                  </div>
                  <div className="text-emerald-300 break-all">
                    {activeEnrollment.commitmentHashHex}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1">
                  <div className="text-slate-400">
                    64-Byte `RM(1,4)` Code-Offset Helper Syndrome (`P = Permute(BioHash) XOR Codeword`):
                  </div>
                  <div className="text-cyan-300 break-all">
                    {activeEnrollment.helperSyndromeHex}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* TAB 2: Escrow Physical Delivery Handshake */}
          <div
            role="tabpanel"
            aria-labelledby={`${uid}-tab-escrow`}
            hidden={activeTab !== "escrow"}
          >
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm sm:text-base font-semibold text-white">
                  {copy.escrowHeading}
                </h3>
                <span className="rounded-md border border-cyan-800/80 bg-cyan-950/50 px-2.5 py-1 font-mono text-[11px] text-cyan-200 inline-flex items-center gap-1.5">
                  <QrCode className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{copy.qrFallbackBadge}</span>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono text-xs">
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1.5">
                  <div className="text-slate-400">Escrow Lock & DropPoint Hub</div>
                  <div className="text-white font-semibold">
                    {escrowReceipt.receipt.escrowId} ·{" "}
                    {escrowReceipt.receipt.courierOrDropPointId}
                  </div>
                  <div className="text-slate-400">
                    Geohash: {escrowReceipt.receipt.geohash6} · Amount:{" "}
                    {escrowReceipt.receipt.amountPi} Pi
                  </div>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1.5">
                  <div className="text-slate-400">State Machine Transition</div>
                  <div
                    className={`text-sm font-bold ${
                      escrowReceipt.receipt.verified && escrowReceipt.statelessValid
                        ? "text-emerald-300"
                        : "text-amber-300"
                    }`}
                  >
                    FUNDED -&gt;{" "}
                    {escrowReceipt.receipt.recommendedEscrowTransition}
                  </div>
                  <div className="text-slate-400">
                    Stateless Partner Gateway Verify:{" "}
                    {escrowReceipt.statelessValid ? "PASS" : "FALLBACK TO QR"}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-xs space-y-1">
                <div className="text-slate-400">
                  HMAC-SHA256 Physical Presence Delivery Signature (Zero Buyer Login on Courier Device):
                </div>
                <div className="text-emerald-300 break-all">
                  {escrowReceipt.receipt.receiptSignatureHex ||
                    `BLOCKED (${escrowReceipt.receipt.failureReason}) — Use 1-Tap Standard QR Pi.createPayment Handshake`}
                </div>
              </div>
            </div>
          </div>

          {/* TAB 3: Capped Map-of-Pi POS Wave-to-Pay & 2-of-3 Sovereign Vault */}
          <div
            role="tabpanel"
            aria-labelledby={`${uid}-tab-pos_vault`}
            hidden={activeTab !== "pos_vault"}
          >
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-5">
              {/* POS Controls */}
              <div className="space-y-3">
                <h3 className="text-sm sm:text-base font-semibold text-white flex items-center gap-2">
                  <Store className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                  <span>{copy.posHeading}</span>
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1">
                    <div className="flex justify-between text-xs">
                      <label htmlFor={`${uid}-amt`} className="text-slate-300">
                        {copy.amountLabel}
                      </label>
                      <span className="font-mono font-bold text-emerald-300 tabular-nums">
                        {amountPi.toFixed(1)} Pi
                      </span>
                    </div>
                    <input
                      id={`${uid}-amt`}
                      type="range"
                      min={1}
                      max={22}
                      step={0.5}
                      value={amountPi}
                      onChange={(e) => setAmountPi(Number(e.target.value))}
                      className="w-full cursor-pointer"
                    />
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1">
                    <div className="flex justify-between text-xs">
                      <label htmlFor={`${uid}-prior`} className="text-slate-300">
                        {copy.priorSpentLabel}
                      </label>
                      <span className="font-mono font-bold text-amber-300 tabular-nums">
                        {priorSpentPi.toFixed(1)} Pi
                      </span>
                    </div>
                    <input
                      id={`${uid}-prior`}
                      type="range"
                      min={0}
                      max={24}
                      step={1}
                      value={priorSpentPi}
                      onChange={(e) => setPriorSpentPi(Number(e.target.value))}
                      className="w-full cursor-pointer"
                    />
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1">
                    <label
                      htmlFor={`${uid}-country`}
                      className="block text-xs text-slate-300"
                    >
                      {copy.countryLabel}
                    </label>
                    <select
                      id={`${uid}-country`}
                      value={countryCode}
                      onChange={(e) => setCountryCode(e.target.value)}
                      className="w-full min-h-9 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                    >
                      {countryProfiles.map((p) => (
                        <option key={p.countryCode} value={p.countryCode}>
                          {p.countryCode} · {p.countryName} ({p.taxAuthorityLabel})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono text-xs">
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                    <div className="text-slate-400">POS Status</div>
                    <div
                      className={`mt-1 font-bold ${
                        posDecision.authorized
                          ? "text-emerald-300"
                          : "text-amber-300"
                      }`}
                    >
                      {posDecision.authorized
                        ? "WAVE AUTHORIZED"
                        : `STEP-UP (${posDecision.stepUpReason})`}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                    <div className="text-slate-400">Buyer Total (incl. Tax)</div>
                    <div className="mt-1 font-bold text-white tabular-nums">
                      {posDecision.amountsPi.buyerTotalPayablePi} Pi
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {(posDecision.effectiveTaxBps / 100).toFixed(2)}%{" "}
                      {posDecision.taxAuthorityLabel}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                    <div className="text-slate-400">Merchant Net + Tax Reserve</div>
                    <div className="mt-1 font-bold text-cyan-300 tabular-nums">
                      {posDecision.amountsPi.merchantNetPayoutPi} +{" "}
                      {posDecision.amountsPi.merchantTaxReservePi}
                    </div>
                    <div className="text-[11px] text-emerald-300">
                      0-Stroop Exact:{" "}
                      {posDecision.stroopConservationExact ? "YES" : "NO"}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                    <div className="text-slate-400">Remaining Daily RGB Cap</div>
                    <div className="mt-1 font-bold text-violet-300 tabular-nums">
                      {posDecision.amountsPi.remainingDailyAllowancePi} Pi
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Out of 25.0000000 Pi/day
                    </div>
                  </div>
                </div>
              </div>

              {/* 2-of-3 Sovereign Vault Co-Signer Section */}
              <div className="border-t border-slate-800 pt-4 space-y-3">
                <h3 className="text-sm sm:text-base font-semibold text-white flex items-center gap-2">
                  <Lock className="w-4 h-4 text-violet-400 shrink-0" aria-hidden="true" />
                  <span>{copy.vaultHeading}</span>
                </h3>

                <div className="flex flex-wrap gap-4 text-xs text-slate-200">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={simulateMitmSwap}
                      onChange={(e) => setSimulateMitmSwap(e.target.checked)}
                    />
                    <span>{copy.mitmToggleLabel}</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={simulateWideTimebounds}
                      onChange={(e) =>
                        setSimulateWideTimebounds(e.target.checked)
                      }
                    />
                    <span>{copy.wideTimeboundsLabel}</span>
                  </label>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-xs flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="text-slate-400">
                      SEP-30 Weight-1 Co-Signer Verdict (`med_threshold = 2` on Pi Protocol 28):
                    </div>
                    <div
                      className={`font-bold ${
                        vaultDecision.cosigned
                          ? "text-emerald-300"
                          : "text-rose-300"
                      }`}
                    >
                      {vaultDecision.cosigned ? (
                        <span className="inline-flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>
                            CO-SIGNED (Weight {vaultDecision.resultingWeight}/
                            {vaultDecision.requiredMedThreshold}) ·{" "}
                            {vaultDecision.cosignerAttestationHex?.slice(0, 28)}…
                          </span>
                        </span>
                      ) : (
                        <span>
                          BLOCKED ({vaultDecision.rejectionCode}) · Weight stays{" "}
                          {vaultDecision.resultingWeight}/
                          {vaultDecision.requiredMedThreshold} (Funds Safe)
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* TAB 4: Phase 2 Stateful Soroban Capped POS Allowance + 4-Digit Salted PIN */}
          <div
            role="tabpanel"
            aria-labelledby={`${uid}-tab-phase2_soroban`}
            hidden={activeTab !== "phase2_soroban"}
          >
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm sm:text-base font-semibold text-white">
                  Phase 2: 1:1 @username / Short-Code + Palm Wave + 4-Digit PBKDF2 PIN
                </h3>
                <span className="rounded-md border border-teal-700/80 bg-teal-950/60 px-2.5 py-1 font-mono text-[11px] font-semibold text-teal-200">
                  Status: {p2Allowance.status} · Short-Code:{" "}
                  {p2Allowance.storeShortCode} · Nonce #{p2Allowance.nextSpendNonce}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor={`${uid}-p2-lookup`}
                    className="block text-xs font-semibold text-slate-200"
                  >
                    1:1 POS Lookup (@username or {p2Allowance.storeShortCode})
                  </label>
                  <input
                    id={`${uid}-p2-lookup`}
                    type="text"
                    autoComplete="off"
                    value={p2LookupToken}
                    onChange={(e) => setP2LookupToken(e.target.value)}
                    className="mt-1 w-full min-h-10 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
                  />
                </div>

                <div>
                  <label
                    htmlFor={`${uid}-p2-pin`}
                    className="block text-xs font-semibold text-slate-200"
                  >
                    4-Digit Salted PIN (Demo: 7394 · Strikes{" "}
                    {p2Allowance.consecutiveFailedPinAttempts}/
                    {POS_PIN_MAX_FAILED_ATTEMPTS})
                  </label>
                  <input
                    id={`${uid}-p2-pin`}
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    autoComplete="off"
                    value={p2Pin4}
                    onChange={(e) =>
                      setP2Pin4(e.target.value.replace(/\D/g, "").slice(0, 4))
                    }
                    className="mt-1 w-full min-h-10 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm tracking-widest text-amber-300"
                  />
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1">
                  <div className="flex justify-between text-xs">
                    <label htmlFor={`${uid}-p2-bal`} className="text-slate-300">
                      Wallet Balance (footprintGuard)
                    </label>
                    <span className="font-mono font-bold text-cyan-300 tabular-nums">
                      {p2WalletBalPi} Pi
                    </span>
                  </div>
                  <input
                    id={`${uid}-p2-bal`}
                    type="range"
                    min={1}
                    max={45}
                    step={0.5}
                    value={p2WalletBalPi}
                    onChange={(e) => setP2WalletBalPi(Number(e.target.value))}
                    className="w-full cursor-pointer"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const res = executeSorobanPalmPosSpend({
                      allowance: p2Allowance,
                      presentedLookupToken: p2LookupToken,
                      presentedPin4: p2Pin4,
                      liveScan: {
                        pioneerHandleOrPubKey: p2Allowance.pioneerHandle,
                        handSide,
                        anatomicalIdentityTag: impostorAttempt
                          ? `impostor:${p2Allowance.pioneerHandle}`
                          : `anatomy:${p2Allowance.pioneerHandle}`,
                        environmentalNoiseRatio: noisePct / 100,
                        scanNonce: `p2-nonce-${p2Allowance.nextSpendNonce}`,
                      },
                      livenessFrames,
                      merchantId: "merchant_map_of_pi_pos_01",
                      countryCode,
                      orderSubtotalStroops: piToStroopsExact(amountPi),
                      orderIdempotencyKey: `idem_p2_${p2Allowance.nextSpendNonce}_${Date.now()}`,
                      pioneerWalletBalanceStroops: piToStroopsExact(p2WalletBalPi),
                      pioneerWalletSubentryCount: 2,
                    });
                    setP2Allowance(res.updatedAllowance);
                    setP2LastVerdict({
                      authorized: res.authorized,
                      rejectionCode: res.rejectionCode,
                      nonceUsed: res.receipt?.spendNonce ?? null,
                      totalPi: res.amountsPi.buyerTotalPayablePi,
                      remainingCapPi: res.amountsPi.remainingDailyCapPi,
                      minWalletPi: res.amountsPi.minRequiredWalletBalancePi,
                      envelopeDigestHex:
                        res.receipt?.envelope.envelopeDigestHex ?? null,
                    });
                  }}
                  className="min-h-10 rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  Execute Soroban `spend_palm_allowance` ({amountPi.toFixed(1)} Pi + Tax)
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setP2Allowance((prev) => revokeSorobanPosPalmAllowance(prev));
                    setP2LastVerdict(null);
                  }}
                  className="min-h-10 rounded-xl border border-rose-800 bg-rose-950/50 px-3 py-2 text-xs font-semibold text-rose-200 cursor-pointer"
                >
                  1-Tap Revoke Allowance
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setP2Allowance(initialPhase2Allowance);
                    setP2Pin4("7394");
                    setP2LookupToken("@pioneer_amina");
                    setP2LastVerdict(null);
                  }}
                  className="min-h-10 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-200 cursor-pointer"
                >
                  Reset Allowance Ledger
                </button>
              </div>

              {p2LastVerdict && (
                <div
                  className={`rounded-xl border p-3 font-mono text-xs space-y-1 ${
                    p2LastVerdict.authorized
                      ? "border-emerald-700/80 bg-emerald-950/50 text-emerald-100"
                      : "border-rose-700/80 bg-rose-950/50 text-rose-100"
                  }`}
                >
                  <div className="font-bold">
                    {p2LastVerdict.authorized
                      ? `AUTHORIZED · Soroban Nonce #${p2LastVerdict.nonceUsed} · Charged ${p2LastVerdict.totalPi} Pi`
                      : `REJECTED (${p2LastVerdict.rejectionCode}) -> Instant QR Pi.createPayment Fallback`}
                  </div>
                  <div>
                    Remaining UTC Daily Allowance: {p2LastVerdict.remainingCapPi} Pi
                    {" · "}Protocol 28 Min Wallet Balance (footprintGuard):{" "}
                    {p2LastVerdict.minWalletPi} Pi
                  </div>
                  {p2LastVerdict.envelopeDigestHex && (
                    <div className="text-cyan-200 break-all">
                      Soroban Envelope SHA-256: {p2LastVerdict.envelopeDigestHex}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* TAB 5: Phase 3 USB Dual-Modal (`850nm/940nm NIR` + `RGB`) & `PiVerify` Zero-PII Oracle */}
          <div
            role="tabpanel"
            aria-labelledby={`${uid}-tab-phase3_nir_piverify`}
            hidden={activeTab !== "phase3_nir_piverify"}
          >
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm sm:text-base font-semibold text-white">
                  Phase 3: USB Dual-Modal ({phase3Eval.puck.nirWavelengthNm}nm NIR Vein + Polarized RGB) &amp; PiVerify Oracle
                </h3>
                <span className="rounded-md border border-violet-700/80 bg-violet-950/60 px-2.5 py-1 font-mono text-[11px] font-semibold text-violet-200">
                  ${phase3Eval.puck.estimatedHardwareCostUsd} OEM Puck ·{" "}
                  {phase3Eval.puck.typicalScanLatencyMs}ms · FAR{" "}
                  {phase3Eval.puck.targetFarCeiling}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1">
                  <label
                    htmlFor={`${uid}-p3-model`}
                    className="block font-semibold text-slate-200"
                  >
                    USB Merchant Scanner Hardware
                  </label>
                  <select
                    id={`${uid}-p3-model`}
                    value={p3PuckModel}
                    onChange={(e) =>
                      setP3PuckModel(e.target.value as UsbPalmPuckModel)
                    }
                    className="w-full min-h-9 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                  >
                    <option value="BAZAAR_PUCK_NIR850_V1">
                      Bazaar Puck NIR-850 ($39 · 265ms)
                    </option>
                    <option value="MAP_OF_PI_PRO_DUAL940">
                      Map-of-Pi Pro Dual-940 ($58 · 210ms)
                    </option>
                  </select>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1">
                  <label
                    htmlFor={`${uid}-p3-spoof`}
                    className="block font-semibold text-slate-200"
                  >
                    Sub-Dermal Hemoglobin Perfusion Test
                  </label>
                  <select
                    id={`${uid}-p3-spoof`}
                    value={p3Scenario}
                    onChange={(e) =>
                      setP3Scenario(e.target.value as DualModalSpoofScenario)
                    }
                    className="w-full min-h-9 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                  >
                    <option value="LIVE_PERFUSED_PALM_WAVE">
                      Live Perfused Vein Tree (Hb 0.84 · Pass)
                    </option>
                    <option value="MEDICAL_3D_SILICONE_MOLD">
                      Attack: 3D Medical Silicone Mold (Hb 0.21 · Block)
                    </option>
                    <option value="OLED_VIDEO_REPLAY">
                      Attack: OLED Screen Replay (Hb 0.09 · Block)
                    </option>
                    <option value="UNATTESTED_SOFTWARE_INJECTION">
                      Attack: Unattested Software JSON Frame (Block)
                    </option>
                  </select>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1">
                  <label
                    htmlFor={`${uid}-p3-pin`}
                    className="block font-semibold text-slate-200"
                  >
                    4-Digit PIN (Only Needed &gt; 25 Pi)
                  </label>
                  <input
                    id={`${uid}-p3-pin`}
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    autoComplete="off"
                    value={p3Pin4}
                    onChange={(e) =>
                      setP3Pin4(e.target.value.replace(/\D/g, "").slice(0, 4))
                    }
                    className="w-full min-h-9 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-sm tracking-widest text-amber-300"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1">
                  <div className="flex justify-between">
                    <label htmlFor={`${uid}-p3-amt`} className="text-slate-300">
                      Flagship Basket Subtotal (&le;25 Pi Hands-Only · &le;100 Pi w/ PIN)
                    </label>
                    <span className="font-mono font-bold text-emerald-300 tabular-nums">
                      {p3AmountPi.toFixed(1)} Pi
                    </span>
                  </div>
                  <input
                    id={`${uid}-p3-amt`}
                    type="range"
                    min={3}
                    max={110}
                    step={1}
                    value={p3AmountPi}
                    onChange={(e) => setP3AmountPi(Number(e.target.value))}
                    className="w-full cursor-pointer"
                  />
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1">
                  <div className="flex justify-between">
                    <label htmlFor={`${uid}-p3-coh`} className="text-slate-300">
                      Local Store Regulars Cohort (1:K Cap {PHASE3_MAX_LOCAL_STORE_COHORT_SIZE})
                    </label>
                    <span className="font-mono font-bold text-cyan-300 tabular-nums">
                      K = {p3CohortSize}
                    </span>
                  </div>
                  <input
                    id={`${uid}-p3-coh`}
                    type="range"
                    min={5}
                    max={540}
                    step={5}
                    value={p3CohortSize}
                    onChange={(e) => setP3CohortSize(Number(e.target.value))}
                    className="w-full cursor-pointer"
                  />
                </div>
              </div>

              {/* Dual-Spectrum POS Verdict */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono text-xs">
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                  <div className="text-slate-400">Dual-Modal Verdict</div>
                  <div
                    className={`mt-1 font-bold ${
                      phase3Eval.pos.authorized
                        ? "text-emerald-300"
                        : "text-rose-300"
                    }`}
                  >
                    {phase3Eval.pos.authorized
                      ? phase3Eval.pos.checkoutTierUsed ===
                        "HANDS_ONLY_FAST_WAVE_LE_25_PI"
                        ? "HANDS-ONLY WAVE PASS"
                        : "FLAGSHIP NIR+PIN PASS"
                      : phase3Eval.pos.rejectionCode}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                  <div className="text-slate-400">1024-Bit Joint HD</div>
                  <div className="mt-1 font-bold text-cyan-300 tabular-nums">
                    {phase3Eval.pos.combined1024HammingBits} / 1024 bits
                  </div>
                  <div className="text-[11px] text-slate-400">
                    RGB {phase3Eval.pos.rgbHammingBits} + NIR{" "}
                    {phase3Eval.pos.nirVascularHammingBits}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                  <div className="text-slate-400">Total Payable (incl. Tax)</div>
                  <div className="mt-1 font-bold text-white tabular-nums">
                    {phase3Eval.pos.amountsPi.buyerTotalPayablePi} Pi
                  </div>
                  <div className="text-[11px] text-emerald-300">
                    Latency: {phase3Eval.pos.scanLatencyMs}ms
                  </div>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                  <div className="text-slate-400">Remaining 250 Pi Cap</div>
                  <div className="mt-1 font-bold text-violet-300 tabular-nums">
                    {phase3Eval.pos.amountsPi.remainingDailyNirCapPi} Pi
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Hb Perfusion: {phase3Eval.telemetry.pulsatilePerfusionIndex}
                  </div>
                </div>
              </div>

              {/* Official PiVerify Zero-PII Enterprise Oracle Bridge */}
              <div className="border-t border-slate-800 pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs sm:text-sm font-semibold text-white">
                    `PiVerify` Zero-PII Enterprise Identity &amp; Face-Free Palm-Liveness Oracle (Settled in $PI)
                  </h4>
                  <label className="inline-flex items-center gap-2 text-xs text-violet-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={p3PiVerifyBadge}
                      onChange={(e) => setP3PiVerifyBadge(e.target.checked)}
                    />
                    <span>Active Official Pi App Palm-Liveness Claim</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label
                      htmlFor={`${uid}-piv-scope`}
                      className="block font-medium text-slate-300"
                    >
                      Bazaar Republic Governance / Commerce Gate
                    </label>
                    <select
                      id={`${uid}-piv-scope`}
                      value={p3PiVerifyScope}
                      onChange={(e) =>
                        setP3PiVerifyScope(e.target.value as PiVerifyUseCaseScope)
                      }
                      className="mt-1 w-full min-h-9 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-white"
                    >
                      <option value="ELDER_5_VRF_ARBITRATION_SEAT">
                        5-Elder VRF Dispute Jury Seating (Anti-Rented Account)
                      </option>
                      <option value="SOVEREIGN_GOVERNANCE_BALLOT">
                        Sovereign Constitutional Proposal Ballot (Sybil Shield)
                      </option>
                      <option value="FLAGSHIP_MERCHANT_NIR_POS_ENROLLMENT">
                        Flagship 100 Pi / 250 Pi NIR POS Tier Unlock
                      </option>
                      <option value="VAULT_2OF3_RECOVERY_COOLDOWN_GUARD">
                        2-of-3 Sovereign Vault 48h Device-Reset Guard
                      </option>
                    </select>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono space-y-1">
                    <div className="text-slate-400">
                      Zero-PII Oracle Verdict (TTL &le; 900s · Fee{" "}
                      {phase3Eval.oracleVerdict.oracleFeeQuote.feePi} Pi via{" "}
                      {phase3Eval.oracleVerdict.oracleFeeQuote.fundedBy}):
                    </div>
                    <div
                      className={`font-bold ${
                        phase3Eval.oracleVerdict.verified
                          ? "text-emerald-300"
                          : "text-rose-300"
                      }`}
                    >
                      {phase3Eval.oracleVerdict.verified
                        ? `VERIFIED · Unlocked ${phase3Eval.oracleVerdict.unlockedScope}`
                        : `BLOCKED (${phase3Eval.oracleVerdict.rejectionReason})`}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      Scoped Subject Hash: {phase3Eval.claim.subjectScopedHashHex}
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
