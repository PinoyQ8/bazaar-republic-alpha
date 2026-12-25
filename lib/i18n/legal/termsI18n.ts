// Location: lib/i18n/legal/termsI18n.ts
// Global 6 (EN / TL / AR / ES / ID / ZH) Terms of Service for Bazaar Republic.

import type { LocaleCode } from "@/lib/i18n/translations";

export interface LocalizedTermsDoc {
  backToHub: string;
  docId: string;
  title: string;
  statusLine: string;
  lastUpdated: string;
  stackLine: string;
  governingNote?: string;
  s1Title: string;
  s1Body: string;
  s2Title: string;
  s2Body: string;
  s3Title: string;
  s3Intro: string;
  s3Bullets: readonly string[];
  s4Title: string;
  s4Body: string;
  s4Finality: string;
  s5Title: string;
  s5Body: string;
  s6Title: string;
  s6Body: string;
  footerTitle: string;
  footerSubtitle: string;
  privacyLinkLabel: string;
}

export const TERMS_DOCS: Record<LocaleCode, LocalizedTermsDoc> = {
  en: {
    backToHub: "RETURN TO COMMAND HUB",
    docId: "DOC-ID: BZR-TERMS-2026-V2.5",
    title: "Terms of Service — Bazaar Republic",
    statusLine: "STATUS: MAINNET 0.1 PI & ACADEMY TESTNET (PI SDK)",
    lastUpdated: "LAST UPDATED: DECEMBER 25, 2026",
    stackLine: "STACK: PI SDK & SOROBAN PROTOCOL 30",
    s1Title: "1. Non-Custodial Declaration & Credential Ownership",
    s1Body:
      "Bazaar Republic operates on a non-custodial framework. We never request, hold, access, or recover your 24-word Pi Wallet passphrase or private signing keys. Authentication and transaction signing take place exclusively inside the official Pi environment.",
    s2Title: "2. Acceptance of Terms & Node Participation",
    s2Body:
      "By authenticating with your Pi account, verifying your app-scoped UID, or interacting with Bazaar Republic via Pi Browser or SoloHost, you agree to these Terms of Service. If you do not agree, please disconnect and refrain from using the application.",
    s3Title: "3. Native PI Settlement & Ecosystem Rules",
    s3Intro:
      "All live Mainnet commercial transactions, payments, and escrow amounts in Bazaar Republic are denominated strictly in native PI. Academy Testnet mBZR records serve solely as non-monetary internal utility and governance accounting. The following actions are prohibited:",
    s3Bullets: [
      "Exchanging PI for fiat currency or external cryptocurrencies in violation of Pi ecosystem rules.",
      "Attempting payment verification spoofing, Sybil abuse, or replay attacks against API or escrow endpoints.",
      "Interfering with node availability, smart contract operations, or dispute resolution workflows.",
    ],
    s4Title: "4. Escrow Timelocks, Disputes & Ledger Finality",
    s4Body:
      "Escrow workflows use deterministic 48-hour timelocks, release/refund actions, transparent settlement mode disclosures, and 5-Elder dispute adjudication rules defined by application and contract logic.",
    s4Finality:
      "[FINALITY NOTICE]: Confirmed on-chain transactions on the underlying ledger are irreversible once finalized. Neither the application developers nor node operators can reverse or alter confirmed on-chain ledger executions.",
    s5Title: "5. Active Alpha / Mainnet Testing & Limitation of Liability",
    s5Body:
      "Bazaar Republic runs live 0.1 Pi microtransaction testing on Pi Mainnet alongside an isolated 1 Test-Pi Academy Testnet and SoloHost environment. Availability depends on Pi Platform APIs, RPC/Horizon endpoints, network connectivity, and user hardware/wallet security. To the extent permitted by applicable law, the Bazaar Republic team is not liable for service interruptions, RPC/network delays, or client-side key mismanagement.",
    s6Title: "6. Protocol & Terms Updates",
    s6Body:
      "These terms and platform features may be updated as Bazaar Republic evolves. Continued use of the application after updates are posted constitutes acceptance of the revised terms.",
    footerTitle: "BAZAAR REPUBLIC (PROJECT BAZAAR)",
    footerSubtitle: "WORKING GROUP: PINOYQ8 & BAZAAR TECH • PI NEXT HACKATHON",
    privacyLinkLabel: "PRIVACY PROTOCOL",
  },
  tl: {
    backToHub: "BUMALIK SA COMMAND HUB",
    docId: "DOC-ID: BZR-TERMS-2026-V2.5",
    title: "Mga Tuntunin ng Serbisyo — Bazaar Republic",
    statusLine: "ESTADO: MAINNET 0.1 PI AT ACADEMY TESTNET (PI SDK)",
    lastUpdated: "HULING UPDATE: DISYEMBRE 25, 2026",
    stackLine: "STACK: PI SDK AT SOROBAN PROTOCOL 30",
    governingNote:
      "Paunawa: Ang salin na ito ay para sa kaginhawahan; ang bersyong Ingles ang opisyal na batayan sakaling may pagkakaiba sa interpretasyon.",
    s1Title: "1. Non-Custodial na Deklarasyon at Pagmamay-ari ng Kredensyal",
    s1Body:
      "Gumagana ang Bazaar Republic sa non-custodial na balangkas. Hindi kami kailanman humihingi, nagtatago, nag-a-access, o nagbabalik ng iyong 24-word Pi Wallet passphrase o private signing keys. Nagaganap ang authentication at pagpirma ng transaksyon sa loob lamang ng opisyal na Pi environment.",
    s2Title: "2. Pagtanggap sa mga Tuntunin at Pakikilahok ng Node",
    s2Body:
      "Sa pag-authenticate gamit ang iyong Pi account, pag-verify ng app-scoped UID, o paggamit ng Bazaar Republic sa Pi Browser o SoloHost, sumasang-ayon ka sa mga Tuntuning ito. Kung hindi ka sumasang-ayon, mangyaring mag-disconnect at huwag gamitin ang app.",
    s3Title: "3. Native PI Settlement at mga Alituntunin ng Ecosystem",
    s3Intro:
      "Lahat ng live Mainnet commercial transactions, bayaran, at escrow sa Bazaar Republic ay nakatakda lamang sa native PI. Ang mga tala ng mBZR sa Academy Testnet ay para lamang sa panloob na utility at pamamahala. Ipinagbabawal ang mga sumusunod:",
    s3Bullets: [
      "Pagpapalit ng PI sa fiat currency o ibang cryptocurrency nang labag sa mga patakaran ng Pi ecosystem.",
      "Pagtatangkang manloko sa payment verification, Sybil abuse, o replay attack laban sa API o escrow endpoints.",
      "Pakikialam sa uptime ng node, smart contract operations, o proseso ng dispute resolution.",
    ],
    s4Title: "4. Escrow Timelocks, Dispute at Finality ng Ledger",
    s4Body:
      "Gumagamit ang escrow workflows ng malinaw na 48-oras na timelock, release/refund actions, malinaw na settlement mode disclosure, at 5-Elder dispute adjudication rules.",
    s4Finality:
      "[PAUNAWA SA FINALITY]: Ang mga kumpirmadong on-chain na transaksyon sa ledger ay hindi na mababawi kapag naisapinal na. Hindi maaaring bawiin o baguhin ng mga developer o node operator ang kumpirmadong on-chain executions.",
    s5Title: "5. Aktibong Mainnet Testing at Limitasyon ng Pananagutan",
    s5Body:
      "Nagpapatakbo ang Bazaar Republic ng live 0.1 Pi microtransaction testing sa Pi Mainnet kasama ang hiwalay na 1 Test-Pi Academy Testnet at SoloHost environment. Nakadepende ang availability sa Pi Platform APIs, RPC/Horizon endpoints, internet, at seguridad ng iyong wallet. Hanggang sa pinahihintulutan ng batas, walang pananagutan ang Bazaar Republic team sa pagkaantala ng serbisyo, RPC delay, o maling pamamahala ng susi ng user.",
    s6Title: "6. Mga Update sa Protocol at Tuntunin",
    s6Body:
      "Maaaring i-update ang mga tuntuning ito at mga tampok ng platform habang umuunlad ang Bazaar Republic. Ang patuloy na paggamit pagkatapos ng update ay nangangahulugang tinatanggap mo ang bagong tuntunin.",
    footerTitle: "BAZAAR REPUBLIC (PROJECT BAZAAR)",
    footerSubtitle: "WORKING GROUP: PINOYQ8 & BAZAAR TECH • PI NEXT HACKATHON",
    privacyLinkLabel: "PATAKARAN SA PRIVACY",
  },
  ar: {
    backToHub: "العودة إلى مركز القيادة",
    docId: "DOC-ID: BZR-TERMS-2026-V2.5",
    title: "شروط الخدمة — Bazaar Republic",
    statusLine: "الحالة: الشبكة الرئيسية 0.1 Pi وأكاديمية Testnet (Pi SDK)",
    lastUpdated: "آخر تحديث: 25 ديسمبر 2026",
    stackLine: "البنية: PI SDK و SOROBAN PROTOCOL 30",
    governingNote:
      "ملاحظة: هذه الترجمة للتسهيل؛ وفي حال أي تعارض في التفسير يُعتدّ بالنص الإنجليزي كمرجع رسمي.",
    s1Title: "1. إقرار عدم الوصاية وملكية بيانات الاعتماد",
    s1Body:
      "تعمل Bazaar Republic ضمن إطار غير وصائي. نحن لا نطلب أو نحتفظ أو نصل إلى أو نستعيد أبداً عبارة الاسترداد المكوّنة من 24 كلمة لمحفظة Pi أو مفاتيح التوقيع الخاصة. تتم عمليات المصادقة وتوقيع المعاملات حصرياً داخل بيئة Pi الرسمية.",
    s2Title: "2. قبول الشروط ومشاركة العقدة",
    s2Body:
      "من خلال المصادقة بحساب Pi الخاص بك أو التحقق من معرّف UID أو استخدام Bazaar Republic عبر متصفح Pi أو SoloHost، فإنك توافق على شروط الخدمة هذه. إذا كنت لا توافق، يرجى قطع الاتصال والامتناع عن استخدام التطبيق.",
    s3Title: "3. التسوية بعملة PI الأصلية وقواعد المنظومة",
    s3Intro:
      "تُسعَّر جميع المعاملات التجارية والمدفوعات ومبالغ الضمان على الشبكة الرئيسية في Bazaar Republic حصراً بعملة PI الأصلية. وتقتصر سجلات mBZR في أكاديمية Testnet على المحاسبة الداخلية غير النقدية للحوكمة والمنفعة. ويُحظر ما يلي:",
    s3Bullets: [
      "مبادلة PI بعملات نقدية ورقية أو عملات رقمية خارجية بالمخالفة لقواعد منظومة Pi.",
      "محاولة تزوير التحقق من الدفع أو هجمات Sybil أو هجمات إعادة الإرسال ضد واجهات API أو الضمان.",
      "التدخل في توافر العقد أو عمليات العقود الذكية أو مسارات حل النزاعات.",
    ],
    s4Title: "4. الأقفال الزمنية للضمان والنزاعات ونهائية السجل",
    s4Body:
      "تستخدم مسارات الضمان أقفالاً زمنية محددة لمدة 48 ساعة وإجراءات تحرير/استرداد وإفصاحاً شفافاً عن وضع التسوية وقواعد تحكيم مجلس الحكماء الخمسة.",
    s4Finality:
      "[إشعار النهائية]: المعاملات المؤكدة على السلسلة غير قابلة للعكس بمجرد إتمامها. لا يملك مطورو التطبيق ولا مشغلو العقد القدرة على عكس أو تعديل التنفيذات المؤكدة على البلوكتشين.",
    s5Title: "5. اختبارات الشبكة الرئيسية النشطة وتحديد المسؤولية",
    s5Body:
      "تشغّل Bazaar Republic اختبارات معاملات صغيرة مباشرة بقيمة 0.1 Pi على شبكة Pi الرئيسية إلى جانب بيئة أكاديمية Testnet معزولة بقيمة 1 Test-Pi وبيئة SoloHost. يعتمد التوافر على واجهات Pi Platform APIs ونقاط RPC/Horizon والاتصال وأمان محفظة المستخدم. وبالقدر الذي يسمح به القانون، لا يتحمل فريق Bazaar Republic مسؤولية انقطاع الخدمة أو تأخر الشبكة أو سوء إدارة المفاتيح من طرف المستخدم.",
    s6Title: "6. تحديثات البروتوكول والشروط",
    s6Body:
      "قد يتم تحديث هذه الشروط وميزات المنصة مع تطور Bazaar Republic. ويُعدّ استمرارك في استخدام التطبيق بعد نشر التحديثات قبولاً بالشروط المعدّلة.",
    footerTitle: "BAZAAR REPUBLIC (PROJECT BAZAAR)",
    footerSubtitle: "فريق العمل: PINOYQ8 و BAZAAR TECH • PI NEXT HACKATHON",
    privacyLinkLabel: "سياسة الخصوصية",
  },
  es: {
    backToHub: "VOLVER AL CENTRO DE COMANDO",
    docId: "DOC-ID: BZR-TERMS-2026-V2.5",
    title: "Términos de Servicio — Bazaar Republic",
    statusLine: "ESTADO: MAINNET 0.1 PI Y ACADEMY TESTNET (PI SDK)",
    lastUpdated: "ÚLTIMA ACTUALIZACIÓN: 25 DE DICIEMBRE DE 2026",
    stackLine: "TECNOLOGÍA: PI SDK Y SOROBAN PROTOCOL 30",
    governingNote:
      "Nota: Esta traducción se ofrece como referencia; en caso de discrepancia, prevalece la versión oficial en inglés.",
    s1Title: "1. Declaración No Custodial y Propiedad de Credenciales",
    s1Body:
      "Bazaar Republic opera bajo un marco no custodial. Nunca solicitamos, retenemos, accedemos ni recuperamos tu frase de 24 palabras de Pi Wallet ni claves privadas. La autenticación y la firma ocurren exclusivamente en el entorno oficial de Pi.",
    s2Title: "2. Aceptación de Términos y Participación de Nodos",
    s2Body:
      "Al autenticarte con tu cuenta Pi, verificar tu UID o interactuar con Bazaar Republic mediante Pi Browser o SoloHost, aceptas estos Términos de Servicio. Si no estás de acuerdo, desconéctate y abstente de usar la aplicación.",
    s3Title: "3. Liquidación en PI Nativo y Reglas del Ecosistema",
    s3Intro:
      "Todas las transacciones comerciales, pagos y montos en escrow en Mainnet están denominados estrictamente en PI nativo. Los registros mBZR en Academy Testnet son únicamente contabilidad interna no monetaria. Queda prohibido:",
    s3Bullets: [
      "Intercambiar PI por moneda fiduciaria o criptomonedas externas infringiendo las reglas del ecosistema Pi.",
      "Intentar falsificar verificaciones de pago, abuso Sybil o ataques de repetición contra la API o el escrow.",
      "Interferir con la disponibilidad de nodos, contratos inteligentes o flujos de resolución de disputas.",
    ],
    s4Title: "4. Bloqueos de Escrow, Disputas y Finalidad del Ledger",
    s4Body:
      "Los flujos de escrow emplean bloqueos deterministas de 48 horas, acciones de liberación/reembolso, divulgación transparente del modo de liquidación y reglas de adjudicación de 5 Consejeros.",
    s4Finality:
      "[AVISO DE FINALIDAD]: Las transacciones confirmadas en cadena son irreversibles una vez finalizadas. Ni los desarrolladores ni los operadores de nodos pueden revertir o alterar ejecuciones ya confirmadas en la blockchain.",
    s5Title: "5. Pruebas Activas en Mainnet y Limitación de Responsabilidad",
    s5Body:
      "Bazaar Republic ejecuta pruebas reales de microtransacciones de 0.1 Pi en Pi Mainnet junto con una Academy Testnet aislada de 1 Test-Pi y SoloHost. La disponibilidad depende de las APIs de Pi Platform, RPC/Horizon, conectividad y seguridad del dispositivo/billetera del usuario. En la medida permitida por la ley, el equipo no es responsable por interrupciones, retrasos de red o mala gestión de claves del usuario.",
    s6Title: "6. Actualizaciones de Protocolo y Términos",
    s6Body:
      "Estos términos y funciones pueden actualizarse a medida que Bazaar Republic evoluciona. El uso continuo tras la publicación de cambios implica la aceptación de los términos revisados.",
    footerTitle: "BAZAAR REPUBLIC (PROJECT BAZAAR)",
    footerSubtitle: "GRUPO DE TRABAJO: PINOYQ8 & BAZAAR TECH • PI NEXT HACKATHON",
    privacyLinkLabel: "POLÍTICA DE PRIVACIDAD",
  },
  id: {
    backToHub: "KEMBALI KE PUSAT KOMANDO",
    docId: "DOC-ID: BZR-TERMS-2026-V2.5",
    title: "Ketentuan Layanan — Bazaar Republic",
    statusLine: "STATUS: MAINNET 0.1 PI & ACADEMY TESTNET (PI SDK)",
    lastUpdated: "TERAKHIR DIPERBARUI: 25 DESEMBER 2026",
    stackLine: "STACK: PI SDK & SOROBAN PROTOCOL 30",
    governingNote:
      "Catatan: Terjemahan ini disediakan untuk kemudahan; jika terdapat perbedaan penafsiran, versi bahasa Inggris menjadi acuan resmi.",
    s1Title: "1. Pernyataan Non-Kustodial & Kepemilikan Kredensial",
    s1Body:
      "Bazaar Republic beroperasi dengan kerangka non-kustodial. Kami tidak pernah meminta, menyimpan, mengakses, atau memulihkan frasa 24 kata Pi Wallet maupun kunci privat Anda. Autentikasi dan penandatanganan transaksi berlangsung sepenuhnya di lingkungan resmi Pi.",
    s2Title: "2. Persetujuan Ketentuan & Partisipasi Node",
    s2Body:
      "Dengan mengautentikasi akun Pi Anda, memverifikasi UID aplikasi, atau berinteraksi dengan Bazaar Republic melalui Pi Browser atau SoloHost, Anda menyetujui Ketentuan Layanan ini. Jika tidak setuju, silakan keluar dan hentikan penggunaan aplikasi.",
    s3Title: "3. Penyelesaian PI Asli & Aturan Ekosistem",
    s3Intro:
      "Seluruh transaksi komersial, pembayaran, dan dana escrow Mainnet di Bazaar Republic menggunakan denominasi PI asli secara ketat. Catatan mBZR di Academy Testnet semata-mata merupakan pencatatan utilitas/tata kelola internal non-moneter. Tindakan berikut dilarang:",
    s3Bullets: [
      "Menukar PI dengan mata uang fiat atau kripto eksternal yang melanggar aturan ekosistem Pi.",
      "Mencoba pemalsuan verifikasi pembayaran, penyalahgunaan Sybil, atau serangan replay terhadap API atau escrow.",
      "Mengganggu ketersediaan node, operasi smart contract, atau alur penyelesaian sengketa.",
    ],
    s4Title: "4. Kunci Waktu Escrow, Sengketa & Finalitas Buku Besar",
    s4Body:
      "Alur escrow menerapkan kunci waktu 48 jam yang deterministik, aksi pelepasan/pengembalian dana, pengungkapan mode penyelesaian secara transparan, serta aturan ajudikasi sengketa 5-Elder.",
    s4Finality:
      "[PEMBERITAHUAN FINALITAS]: Transaksi on-chain yang telah terkonfirmasi pada buku besar bersifat tidak dapat dibatalkan. Pengembang aplikasi maupun operator node tidak dapat membalikkan atau mengubah eksekusi on-chain yang telah final.",
    s5Title: "5. Uji Mainnet Aktif & Batasan Tanggung Jawab",
    s5Body:
      "Bazaar Republic menjalankan uji mikrotransaksi 0.1 Pi langsung di Pi Mainnet bersama lingkungan Academy Testnet 1 Test-Pi dan SoloHost yang terisolasi. Ketersediaan bergantung pada Pi Platform API, endpoint RPC/Horizon, koneksi jaringan, dan keamanan dompet pengguna. Sejauh diizinkan hukum, tim Bazaar Republic tidak bertanggung jawab atas gangguan layanan, keterlambatan jaringan, atau kelalaian pengelolaan kunci pengguna.",
    s6Title: "6. Pembaruan Protokol & Ketentuan",
    s6Body:
      "Ketentuan dan fitur platform ini dapat diperbarui seiring perkembangan Bazaar Republic. Penggunaan berkelanjutan setelah pembaruan dipublikasikan berarti Anda menyetujui ketentuan yang telah direvisi.",
    footerTitle: "BAZAAR REPUBLIC (PROJECT BAZAAR)",
    footerSubtitle: "KELOMPOK KERJA: PINOYQ8 & BAZAAR TECH • PI NEXT HACKATHON",
    privacyLinkLabel: "KEBIJAKAN PRIVASI",
  },
  zh: {
    backToHub: "返回控制中心",
    docId: "DOC-ID: BZR-TERMS-2026-V2.5",
    title: "服务条款 — Bazaar Republic",
    statusLine: "状态：主网 0.1 PI 与学院测试网 (PI SDK)",
    lastUpdated: "最后更新：2026 年 12 月 25 日",
    stackLine: "技术栈：PI SDK 与 SOROBAN PROTOCOL 30",
    governingNote:
      "说明：本译文仅供阅读参考；如存在理解歧义，以英文原版为准。",
    s1Title: "1. 非托管声明与凭证所有权",
    s1Body:
      "Bazaar Republic 在非托管框架下运行。我们绝不会索取、持有、访问或找回您的 24 位 Pi 钱包助记词或签名私钥。身份验证与交易签名均仅在官方 Pi 环境中执行。",
    s2Title: "2. 条款接受与节点参与",
    s2Body:
      "通过您的 Pi 账户进行身份验证、校验应用级 UID 或通过 Pi 浏览器 / SoloHost 使用 Bazaar Republic，即表示您同意本服务条款。如不同意，请断开连接并停止使用本应用。",
    s3Title: "3. 原生 PI 结算与生态规则",
    s3Intro:
      "Bazaar Republic 主网上的所有商业交易、支付与托管金额均严格以原生 PI 计价。学院测试网中的 mBZR 仅作为非货币内部实用与治理记账。严禁以下行为：",
    s3Bullets: [
      "违反 Pi 生态规则将 PI 兑换为法定货币或外部加密货币。",
      "对 API 或托管接口实施支付验证伪造、女巫攻击或重放攻击。",
      "干扰节点可用性、智能合约运行或争议仲裁流程。",
    ],
    s4Title: "4. 托管时间锁、争议仲裁与账本最终性",
    s4Body:
      "托管流程采用确定性 48 小时时间锁、释放/退款操作、透明结算模式披露以及五长老争议仲裁规则。",
    s4Finality:
      "[最终性声明]：底层账本上已确认的链上交易一经最终确认即不可逆转。应用开发者与节点运营者均无法撤销或修改已确认的链上账本执行结果。",
    s5Title: "5. 活跃主网测试状态与责任限制",
    s5Body:
      "Bazaar Republic 在 Pi 主网开展 0.1 Pi 实时小额交易测试，并并行提供隔离的 1 Test-Pi 学院测试网与 SoloHost 环境。服务可用性取决于 Pi Platform API、RPC/Horizon 节点、网络连接及用户设备与钱包安全。在适用法律允许的最大范围内，Bazaar Republic 团队不对服务中断、网络延迟或用户端私钥管理失误承担责任。",
    s6Title: "6. 协议与条款更新",
    s6Body:
      "随着 Bazaar Republic 演进，本条款及平台功能可能会适时更新。更新发布后继续使用本应用即视为您接受修订后的条款。",
    footerTitle: "BAZAAR REPUBLIC (PROJECT BAZAAR)",
    footerSubtitle: "工作组：PINOYQ8 & BAZAAR TECH • PI NEXT HACKATHON",
    privacyLinkLabel: "隐私政策",
  },
};

export function getLocalizedTermsDoc(locale: LocaleCode): LocalizedTermsDoc {
  return TERMS_DOCS[locale] ?? TERMS_DOCS.en;
}
