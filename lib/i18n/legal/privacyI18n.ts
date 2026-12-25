// Location: lib/i18n/legal/privacyI18n.ts
// Global 6 (EN / TL / AR / ES / ID / ZH) Privacy Policy for Bazaar Republic.

import type { LocaleCode } from "@/lib/i18n/translations";

export interface LocalizedPrivacyDoc {
  backToHub: string;
  docId: string;
  title: string;
  statusLine: string;
  lastUpdated: string;
  scopeLine: string;
  governingNote?: string;
  s1Title: string;
  s1Body: string;
  s2Title: string;
  s2Intro: string;
  s2Bullets: ReadonlyArray<{ label: string; text: string }>;
  s3Title: string;
  s3Body: string;
  s4Title: string;
  s4Body: string;
  s5Title: string;
  s5BodyPrefix: string;
  s5RepoLabel: string;
  s5FinalityNote: string;
  footerTitle: string;
  footerSubtitle: string;
  termsLinkLabel: string;
}

export const PRIVACY_DOCS: Record<LocaleCode, LocalizedPrivacyDoc> = {
  en: {
    backToHub: "RETURN TO COMMAND HUB",
    docId: "DOC-ID: BZR-PRIV-2026-V2.5",
    title: "Privacy Policy — Bazaar Republic",
    statusLine: "STATUS: MAINNET 0.1 PI & ACADEMY TESTNET (PI SDK)",
    lastUpdated: "LAST UPDATED: DECEMBER 25, 2026",
    scopeLine: "SCOPE: PI BROWSER & SOLOHOST",
    s1Title: "1. Non-Custodial Architecture & Passphrase Shield",
    s1Body:
      "Bazaar Republic operates on a non-custodial model. We never request, collect, log, or store your 24-word Pi Wallet passphrase or private signing keys. Wallet signatures and authentication take place exclusively inside the official Pi environment.",
    s2Title: "2. Minimal Data & Ledger Records",
    s2Intro:
      "We collect only the minimum information required to authenticate Pioneers, route Pi payments and escrow states, and maintain node reliability:",
    s2Bullets: [
      {
        label: "App-Scoped Pioneer UID:",
        text: "Scoped identifier returned by Pi authentication to link your session to your application profile.",
      },
      {
        label: "Pi Username:",
        text: "Public display handle used for marketplace, node, and governance activity.",
      },
      {
        label: "Wallet Public Key / Address:",
        text: "Used to verify escrow deposits, releases, refunds, or payouts without exposing private secrets.",
      },
      {
        label: "Pi Payment & Transaction Identifiers:",
        text: "Payment IDs, transaction hashes (TXIDs), timestamps, and native PI settlement records verified via server-side Pi Platform API calls. Testnet Academy mBZR entries represent non-monetary internal utility/governance accounting only.",
      },
    ],
    s3Title: "3. Operational Use & Storage",
    s3Body:
      "Data is used strictly to operate Bazaar Republic features—such as Pioneer sign-in, native PI payment approval/completion, non-custodial escrow tracking, and SoloHost node telemetry—stored in our application database or local SoloHost node environment.",
    s4Title: "4. Zero Ad Tracking or Data Sales",
    s4Body:
      "We do not sell, rent, or broker Pioneer data to third-party ad networks. Payment verification communicates only with official Pi Platform API endpoints (api.minepi.com) and configured Pi RPC/Horizon endpoints.",
    s5Title: "5. Off-Chain Data Removal & On-Chain Finality",
    s5BodyPrefix:
      "Pioneers may sign out, clear local browser storage, or request removal of off-chain profile/session records by contacting the Bazaar Republic team via the",
    s5RepoLabel: "GitHub repository (PinoyQ8/bazaar-republic-alpha)",
    s5FinalityNote:
      "Note: Transactions settled on-chain are immutable on the underlying ledger and cannot be altered or erased once confirmed.",
    footerTitle: "BAZAAR REPUBLIC (PROJECT BAZAAR)",
    footerSubtitle: "WORKING GROUP: PINOYQ8 & BAZAAR TECH • PI NEXT HACKATHON",
    termsLinkLabel: "TERMS OF SERVICE",
  },
  tl: {
    backToHub: "BUMALIK SA COMMAND HUB",
    docId: "DOC-ID: BZR-PRIV-2026-V2.5",
    title: "Patakaran sa Privacy — Bazaar Republic",
    statusLine: "ESTADO: MAINNET 0.1 PI AT ACADEMY TESTNET (PI SDK)",
    lastUpdated: "HULING UPDATE: DISYEMBRE 25, 2026",
    scopeLine: "SAKLAW: PI BROWSER AT SOLOHOST",
    governingNote:
      "Paunawa: Ang salin na ito ay para sa kaginhawahan; ang bersyong Ingles ang opisyal na batayan sakaling may pagkakaiba sa interpretasyon.",
    s1Title: "1. Non-Custodial na Arkitektura at Proteksyon ng Passphrase",
    s1Body:
      "Gumagana ang Bazaar Republic sa non-custodial na modelo. Hindi kami kailanman humihingi, nangongolekta, nagtatala, o nagtatago ng iyong 24-word Pi Wallet passphrase o private signing keys. Nagaganap ang wallet signing at authentication sa loob lamang ng opisyal na Pi environment.",
    s2Title: "2. Minimal na Datos at Tala ng Ledger",
    s2Intro:
      "Kinokolekta lamang namin ang pinakamaliit na impormasyong kailangan upang i-authenticate ang mga Pioneer, i-proseso ang Pi payments at escrow, at panatilihing maaasahan ang node:",
    s2Bullets: [
      {
        label: "App-Scoped Pioneer UID:",
        text: "Natatanging identifier mula sa Pi authentication upang iugnay ang iyong session sa profile mo.",
      },
      {
        label: "Pi Username:",
        text: "Pampublikong pangalan na ginagamit sa merkado, node, at aktibidad sa pamamahala.",
      },
      {
        label: "Wallet Public Key / Address:",
        text: "Ginagamit upang i-verify ang deposito, release, refund, o payout ng escrow nang hindi ibinubunyag ang pribadong susi.",
      },
      {
        label: "Mga Identifier ng Pi Payment at Transaksyon:",
        text: "Payment IDs, transaction hashes (TXIDs), timestamps, at native PI settlement records na bini-verify sa Pi Platform API. Ang mga tala ng mBZR sa Testnet Academy ay para lamang sa panloob na utility at pamamahala.",
      },
    ],
    s3Title: "3. Operasyonal na Paggamit at Imbakan",
    s3Body:
      "Ginagamit lamang ang datos upang patakbuhin ang mga tampok ng Bazaar Republic—tulad ng Pioneer sign-in, pag-apruba at pagkumpleto ng native PI payment, pagsubaybay sa escrow, at SoloHost node telemetry—na nakaimbak sa database ng app o lokal na SoloHost node.",
    s4Title: "4. Walang Ad Tracking o Pagbebenta ng Datos",
    s4Body:
      "Hindi kami nagbebenta, nagpapaupa, o nagpapasa ng datos ng Pioneer sa third-party ad networks. Nakikipag-ugnayan lamang ang payment verification sa opisyal na Pi Platform API (api.minepi.com) at mga Pi RPC/Horizon endpoint.",
    s5Title: "5. Pagbura ng Off-Chain na Datos at On-Chain Finality",
    s5BodyPrefix:
      "Maaaring mag-sign out ang mga Pioneer, magbura ng local browser storage, o humiling ng pagbura ng off-chain profile/session records sa pamamagitan ng pakikipag-ugnayan sa Bazaar Republic team sa",
    s5RepoLabel: "GitHub repository (PinoyQ8/bazaar-republic-alpha)",
    s5FinalityNote:
      "Paalala: Ang mga transaksyong naitala on-chain ay permanente sa ledger at hindi maaaring baguhin o burahin kapag nakumpirma na.",
    footerTitle: "BAZAAR REPUBLIC (PROJECT BAZAAR)",
    footerSubtitle: "WORKING GROUP: PINOYQ8 & BAZAAR TECH • PI NEXT HACKATHON",
    termsLinkLabel: "MGA TUNTUNIN NG SERBISYO",
  },
  ar: {
    backToHub: "العودة إلى مركز القيادة",
    docId: "DOC-ID: BZR-PRIV-2026-V2.5",
    title: "سياسة الخصوصية — Bazaar Republic",
    statusLine: "الحالة: الشبكة الرئيسية 0.1 Pi وأكاديمية Testnet (Pi SDK)",
    lastUpdated: "آخر تحديث: 25 ديسمبر 2026",
    scopeLine: "النطاق: متصفح Pi و SoloHost",
    governingNote:
      "ملاحظة: هذه الترجمة للتسهيل؛ وفي حال أي تعارض في التفسير يُعتدّ بالنص الإنجليزي كمرجع رسمي.",
    s1Title: "1. البنية غير الوصائية وحماية عبارة الاسترداد",
    s1Body:
      "تعمل Bazaar Republic وفق نموذج غير وصائي. نحن لا نطلب أو نجمع أو نسجّل أو نخزّن أبداً عبارة الاسترداد المكوّنة من 24 كلمة لمحفظة Pi أو مفاتيح التوقيع الخاصة. تتم جميع عمليات المصادقة وتوقيع المعاملات حصرياً داخل بيئة Pi الرسمية.",
    s2Title: "2. الحد الأدنى من البيانات وسجلات الدفتر",
    s2Intro:
      "نجمع فقط الحد الأدنى من المعلومات اللازمة لمصادقة الرواد، وتوجيه مدفوعات Pi وحالات الضمان، والحفاظ على موثوقية العقد:",
    s2Bullets: [
      {
        label: "معرّف الرائد الخاص بالتطبيق (UID):",
        text: "معرّف مخصص يُرجعه نظام مصادقة Pi لربط جلستك بملفك داخل التطبيق.",
      },
      {
        label: "اسم مستخدم Pi:",
        text: "الاسم العلني المستخدم في السوق والعقد وأنشطة الحوكمة.",
      },
      {
        label: "المفتاح العام / عنوان المحفظة:",
        text: "يُستخدم للتحقق من إيداعات الضمان أو التحرير أو الاسترداد أو المدفوعات دون كشف أي أسرار خاصة.",
      },
      {
        label: "معرّفات مدفوعات ومعاملات Pi:",
        text: "معرّفات الدفع وتجزئات المعاملات (TXID) والطوابع الزمنية وسجلات تسوية PI الأصلية الموثّقة عبر واجهة Pi Platform API. تمثل قيود mBZR في أكاديمية Testnet محاسبة داخلية غير نقدية فقط.",
      },
    ],
    s3Title: "3. الاستخدام التشغيلي والتخزين",
    s3Body:
      "تُستخدم البيانات حصراً لتشغيل ميزات Bazaar Republic—مثل تسجيل دخول الرواد، واعتماد وإتمام مدفوعات PI الأصلية، وتتبع الضمان غير الوصائي، وقياسات عقدة SoloHost—وتُحفظ في قاعدة بيانات التطبيق أو بيئة عقدة SoloHost المحلية.",
    s4Title: "4. لا تتبع إعلاني ولا بيع للبيانات",
    s4Body:
      "لا نبيع أو نؤجّر أو نتاجر ببيانات الرواد مع أي شبكات إعلانية خارجية. يتواصل التحقق من المدفوعات فقط مع واجهات Pi Platform API الرسمية (api.minepi.com) ونقاط Pi RPC/Horizon المكوّنة.",
    s5Title: "5. حذف البيانات خارج السلسلة ونهائية البلوكتشين",
    s5BodyPrefix:
      "يمكن للرواد تسجيل الخروج أو مسح تخزين المتصفح المحلي أو طلب حذف سجلات الملف الشخصي/الجلسة خارج السلسلة عبر التواصل مع فريق Bazaar Republic من خلال",
    s5RepoLabel: "مستودع GitHub (PinoyQ8/bazaar-republic-alpha)",
    s5FinalityNote:
      "ملاحظة: المعاملات المؤكدة على السلسلة غير قابلة للتغيير في السجل الأساسي ولا يمكن تعديلها أو محوها بعد تأكيدها.",
    footerTitle: "BAZAAR REPUBLIC (PROJECT BAZAAR)",
    footerSubtitle: "فريق العمل: PINOYQ8 و BAZAAR TECH • PI NEXT HACKATHON",
    termsLinkLabel: "شروط الخدمة",
  },
  es: {
    backToHub: "VOLVER AL CENTRO DE COMANDO",
    docId: "DOC-ID: BZR-PRIV-2026-V2.5",
    title: "Política de Privacidad — Bazaar Republic",
    statusLine: "ESTADO: MAINNET 0.1 PI Y ACADEMY TESTNET (PI SDK)",
    lastUpdated: "ÚLTIMA ACTUALIZACIÓN: 25 DE DICIEMBRE DE 2026",
    scopeLine: "ALCANCE: PI BROWSER Y SOLOHOST",
    governingNote:
      "Nota: Esta traducción se ofrece como referencia; en caso de discrepancia, prevalece la versión oficial en inglés.",
    s1Title: "1. Arquitectura No Custodial y Escudo de Frase Secreta",
    s1Body:
      "Bazaar Republic opera bajo un modelo no custodial. Nunca solicitamos, recopilamos, registramos ni almacenamos tu frase de 24 palabras de Pi Wallet ni tus claves privadas. La autenticación y firma de transacciones ocurren exclusivamente dentro del entorno oficial de Pi.",
    s2Title: "2. Datos Mínimos y Registros de Libro Mayor",
    s2Intro:
      "Recopilamos solo la información mínima necesaria para autenticar Pioneers, enrutar pagos Pi y estados de escrow, y mantener la fiabilidad de los nodos:",
    s2Bullets: [
      {
        label: "UID de Pioneer por Aplicación:",
        text: "Identificador devuelto por la autenticación Pi para vincular tu sesión con tu perfil.",
      },
      {
        label: "Nombre de Usuario Pi:",
        text: "Identificador público utilizado en el mercado, nodos y gobernanza.",
      },
      {
        label: "Clave Pública / Dirección de Billetera:",
        text: "Se utiliza para verificar depósitos, liberaciones, reembolsos o pagos de escrow sin exponer secretos privados.",
      },
      {
        label: "Identificadores de Pago y Transacción Pi:",
        text: "IDs de pago, hashes de transacción (TXID), marcas de tiempo y registros de liquidación en PI nativo verificados mediante la API oficial de Pi Platform. Los registros mBZR en Academy Testnet son solo contabilidad interna no monetaria.",
      },
    ],
    s3Title: "3. Uso Operativo y Almacenamiento",
    s3Body:
      "Los datos se utilizan estrictamente para operar las funciones de Bazaar Republic—como inicio de sesión Pioneer, aprobación/finalización de pagos en PI nativo, seguimiento de escrow y telemetría de SoloHost—almacenados en la base de datos de la aplicación o en tu nodo local SoloHost.",
    s4Title: "4. Cero Rastreo Publicitario ni Venta de Datos",
    s4Body:
      "No vendemos, alquilamos ni intermediamos datos de Pioneers con redes publicitarias de terceros. La verificación de pagos se comunica únicamente con los endpoints oficiales de Pi Platform API (api.minepi.com) y Pi RPC/Horizon configurados.",
    s5Title: "5. Eliminación de Datos Fuera de Cadena y Finalidad On-Chain",
    s5BodyPrefix:
      "Los Pioneers pueden cerrar sesión, limpiar el almacenamiento local del navegador o solicitar la eliminación de registros de perfil/sesión fuera de cadena contactando al equipo de Bazaar Republic mediante el",
    s5RepoLabel: "repositorio GitHub (PinoyQ8/bazaar-republic-alpha)",
    s5FinalityNote:
      "Nota: Las transacciones liquidadas en cadena son inmutables en el libro mayor subyacente y no pueden alterarse ni borrarse una vez confirmadas.",
    footerTitle: "BAZAAR REPUBLIC (PROJECT BAZAAR)",
    footerSubtitle: "GRUPO DE TRABAJO: PINOYQ8 & BAZAAR TECH • PI NEXT HACKATHON",
    termsLinkLabel: "TÉRMINOS DE SERVICIO",
  },
  id: {
    backToHub: "KEMBALI KE PUSAT KOMANDO",
    docId: "DOC-ID: BZR-PRIV-2026-V2.5",
    title: "Kebijakan Privasi — Bazaar Republic",
    statusLine: "STATUS: MAINNET 0.1 PI & ACADEMY TESTNET (PI SDK)",
    lastUpdated: "TERAKHIR DIPERBARUI: 25 DESEMBER 2026",
    scopeLine: "CAKUPAN: PI BROWSER & SOLOHOST",
    governingNote:
      "Catatan: Terjemahan ini disediakan untuk kemudahan; jika terdapat perbedaan penafsiran, versi bahasa Inggris menjadi acuan resmi.",
    s1Title: "1. Arsitektur Non-Kustodial & Perlindungan Frasa Sandi",
    s1Body:
      "Bazaar Republic beroperasi dengan model non-kustodial. Kami tidak pernah meminta, mengumpulkan, mencatat, atau menyimpan frasa 24 kata Pi Wallet maupun kunci privat Anda. Tanda tangan dompet dan autentikasi berlangsung sepenuhnya di dalam lingkungan resmi Pi.",
    s2Title: "2. Data Minimal & Catatan Buku Besar",
    s2Intro:
      "Kami hanya mengumpulkan informasi minimal yang diperlukan untuk mengautentikasi Pioneer, memproses pembayaran Pi dan status escrow, serta menjaga keandalan node:",
    s2Bullets: [
      {
        label: "UID Pioneer Khusus Aplikasi:",
        text: "Pengenal dari autentikasi Pi untuk menautkan sesi Anda ke profil aplikasi.",
      },
      {
        label: "Nama Pengguna Pi:",
        text: "Nama tampilan publik yang digunakan untuk aktivitas marketplace, node, dan tata kelola.",
      },
      {
        label: "Kunci Publik / Alamat Dompet:",
        text: "Digunakan untuk memverifikasi setoran escrow, pelepasan, pengembalian dana, atau pembayaran tanpa mengungkap rahasia pribadi.",
      },
      {
        label: "Pengenal Pembayaran & Transaksi Pi:",
        text: "ID pembayaran, hash transaksi (TXID), stempel waktu, dan catatan penyelesaian PI asli yang diverifikasi melalui API Pi Platform. Entri mBZR di Academy Testnet hanya merupakan pencatatan utilitas/tata kelola internal non-moneter.",
      },
    ],
    s3Title: "3. Penggunaan Operasional & Penyimpanan",
    s3Body:
      "Data digunakan semata-mata untuk mengoperasikan fitur Bazaar Republic—seperti masuk Pioneer, persetujuan/penyelesaian pembayaran PI asli, pelacakan escrow non-kustodial, dan telemetri node SoloHost—yang disimpan di basis data aplikasi atau node SoloHost lokal Anda.",
    s4Title: "4. Tanpa Pelacakan Iklan atau Penjualan Data",
    s4Body:
      "Kami tidak menjual, menyewakan, atau memperdagangkan data Pioneer kepada jaringan iklan pihak ketiga. Verifikasi pembayaran hanya berkomunikasi dengan endpoint resmi Pi Platform API (api.minepi.com) dan endpoint Pi RPC/Horizon yang dikonfigurasi.",
    s5Title: "5. Penghapusan Data Off-Chain & Finalitas On-Chain",
    s5BodyPrefix:
      "Pioneer dapat keluar, membersihkan penyimpanan lokal browser, atau meminta penghapusan catatan profil/sesi off-chain dengan menghubungi tim Bazaar Republic melalui",
    s5RepoLabel: "repositori GitHub (PinoyQ8/bazaar-republic-alpha)",
    s5FinalityNote:
      "Catatan: Transaksi yang diselesaikan secara on-chain bersifat permanen pada buku besar dan tidak dapat diubah atau dihapus setelah terkonfirmasi.",
    footerTitle: "BAZAAR REPUBLIC (PROJECT BAZAAR)",
    footerSubtitle: "KELOMPOK KERJA: PINOYQ8 & BAZAAR TECH • PI NEXT HACKATHON",
    termsLinkLabel: "KETENTUAN LAYANAN",
  },
  zh: {
    backToHub: "返回控制中心",
    docId: "DOC-ID: BZR-PRIV-2026-V2.5",
    title: "隐私政策 — Bazaar Republic",
    statusLine: "状态：主网 0.1 PI 与学院测试网 (PI SDK)",
    lastUpdated: "最后更新：2026 年 12 月 25 日",
    scopeLine: "适用范围：PI 浏览器与 SOLOHOST",
    governingNote:
      "说明：本译文仅供阅读参考；如存在理解歧义，以英文原版为准。",
    s1Title: "1. 非托管架构与助记词保护",
    s1Body:
      "Bazaar Republic 采用非托管模式运行。我们绝不会索取、收集、记录或存储您的 24 位 Pi 钱包助记词或签名私钥。钱包签名与身份认证完全在官方 Pi 环境中完成。",
    s2Title: "2. 最小化数据与账本记录",
    s2Intro:
      "我们仅收集用于先锋身份认证、路由 Pi 支付与托管状态及维护节点可靠性所需的最少信息：",
    s2Bullets: [
      {
        label: "应用级先锋 UID：",
        text: "Pi 认证返回的应用限定标识符，用于将您的会话关联至应用资料。",
      },
      {
        label: "Pi 用户名：",
        text: "用于市场交易、节点运营与治理活动的公开显示名称。",
      },
      {
        label: "钱包公钥 / 地址：",
        text: "用于核验托管入金、释放、退款或结算记录，不会暴露任何私钥信息。",
      },
      {
        label: "Pi 支付与交易标识符：",
        text: "通过服务端 Pi Platform API 核验的支付 ID、交易哈希 (TXID)、时间戳与原生 PI 结算记录。学院测试网中的 mBZR 仅用于非货币内部实用与治理记账。",
      },
    ],
    s3Title: "3. 运营用途与存储",
    s3Body:
      "数据严格用于运行 Bazaar Republic 核心功能——包括先锋登录、原生 PI 支付审批与完成、非托管托管追踪及 SoloHost 节点遥测——存储于应用数据库或您的本地 SoloHost 节点环境中。",
    s4Title: "4. 零广告追踪与零数据出售",
    s4Body:
      "我们绝不向第三方广告网络出售、出租或倒卖先锋数据。支付核验仅与官方 Pi Platform API（api.minepi.com）及已配置的 Pi RPC/Horizon 节点通信。",
    s5Title: "5. 链下数据删除与链上最终性",
    s5BodyPrefix:
      "先锋可随时退出登录、清除本地浏览器存储，或通过以下渠道联系 Bazaar Republic 团队请求删除链下资料与会话记录：",
    s5RepoLabel: "GitHub 仓库 (PinoyQ8/bazaar-republic-alpha)",
    s5FinalityNote:
      "提示：链上已确认的交易在底层账本上具有不可篡改性，一旦确认即无法更改或删除。",
    footerTitle: "BAZAAR REPUBLIC (PROJECT BAZAAR)",
    footerSubtitle: "工作组：PINOYQ8 & BAZAAR TECH • PI NEXT HACKATHON",
    termsLinkLabel: "服务条款",
  },
};

export function getLocalizedPrivacyDoc(locale: LocaleCode): LocalizedPrivacyDoc {
  return PRIVACY_DOCS[locale] ?? PRIVACY_DOCS.en;
}
