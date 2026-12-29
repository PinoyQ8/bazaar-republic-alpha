// Location: components/academy/VirtualMarketplaceLab.tsx
// Interactive Web3 Virtual Marketplace Lab for Bazaar Academy.
// Mirrors the full Mainnet Bazaar Republic trade lifecycle for BOTH Buyers and Merchants:
//   - Segmented Buyer (Retail Consumer) & Merchant (B2B Wholesale, POS Hardware & Storefront Ops) catalogs
//   - 100 virtual Test-Pi wallet, zero real Pi, zero DB mutations
//   - 3-phase 48h escrow lock, SoloHost delivery, +48h auto-release, 5-Elder dispute court, chat & verified reviews
//   - Merchant B2B wholesale-to-retail unbundling, quick-fill templates & live stock management
//   - Global 6 + Arabic RTL support, accessible ARIA tabs/forms, and 384px mobile-first UX

"use client";

import React, { useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  FastForward,
  Gavel,
  Globe,
  Lock,
  MessageSquare,
  Package,
  Plus,
  RotateCcw,
  Scale,
  ScrollText,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Store,
  Users,
  Wallet,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import type { LocaleCode } from "@/lib/i18n/translations";
import {
  MARKETPLACE_CATEGORIES,
  getMarketplaceCategoryMeta,
  type MarketplaceCategory,
} from "@/lib/marketplace/categories";
import {
  advanceVirtualClock,
  computeVirtualLevySplit,
  createInitialVirtualMarketState,
  ESCROW_INSPECTION_HOURS,
  lockVirtualEscrowOrder,
  markVirtualOrderDelivered,
  MERCHANT_STUDIO_TEMPLATES,
  openVirtualDispute,
  postVirtualOrderMessage,
  publishVirtualListing,
  releaseVirtualOrder,
  resolveVirtualDisputeByElders,
  restockMerchantListing,
  restockWholesaleOrderToStorefront,
  setVirtualTaxCorridor,
  submitVirtualVerifiedReview,
  type ListingAudience,
  type MerchantStudioTemplate,
  type VirtualMarketState,
  type VirtualOrder,
  type VirtualRole,
  type WholesaleRestockSpec,
} from "@/lib/academy/virtualMarketEngine";
import {
  evaluateCountryAdaptiveTax,
  listSupportedCountryTaxProfiles,
} from "@/lib/fiscal/countryAdaptiveTaxEngine";

type MarketTab = "browse" | "orders" | "sell" | "ledger";
type AudienceFilter = "ALL" | ListingAudience;

const TAB_ORDER: readonly MarketTab[] = ["browse", "orders", "sell", "ledger"];

interface LabCopy {
  back: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  sandboxPill: string;
  resetBtn: string;
  walletLabel: string;
  vaultLabel: string;
  sellerLabel: string;
  levyLabel: string;
  roleLabel: string;
  roleBuyer: string;
  roleSeller: string;
  roleElder: string;
  tabBrowse: string;
  tabOrders: string;
  tabSell: string;
  tabLedger: string;
  audienceAll: string;
  audienceBuyer: string;
  audienceMerchant: string;
  badgeBuyer: string;
  badgeMerchant: string;
  badgeWholesale: string;
  stockLeft: string;
  outOfStock: string;
  allCategories: string;
  buyBtn: string;
  procureBtn: string;
  markDeliveredBtn: string;
  confirmReleaseBtn: string;
  fastForwardBtn: string;
  openDisputeBtn: string;
  elderBuyerBtn: string;
  elderSellerBtn: string;
  restockHeading: string;
  restockRetailPriceLabel: string;
  restockBtn: string;
  restockedDone: string;
  chatLabel: string;
  chatPlaceholder: string;
  elderReadOnlyHint: string;
  reviewHeading: string;
  reviewRatingLabel: string;
  reviewCommentLabel: string;
  reviewLockedHint: string;
  submitReviewBtn: string;
  templatesHeading: string;
  publishTitle: string;
  fieldAudienceLegend: string;
  fieldCategoryLabel: string;
  fieldTitleLabel: string;
  fieldDescLabel: string;
  fieldPriceLabel: string;
  fieldStockLabel: string;
  fieldUnitLabel: string;
  publishBtn: string;
  inventoryHeading: string;
  inventoryEmpty: string;
  addStockBtn: string;
  emptyOrders: string;
  emptyLedger: string;
}

const LAB_COPY: Record<LocaleCode, LabCopy> = {
  en: {
    back: "Back to Academy",
    eyebrow: "Bazaar Academy · Buyer & Merchant Web3 Lab",
    title: "Virtual Marketplace Lab",
    subtitle:
      "Practice both Buyer retail shopping and Merchant B2B procurement — 48h escrow lock, SoloHost delivery, wholesale-to-retail restocking, 5-Elder dispute court, chat, and verified reviews.",
    sandboxPill: "100 TEST-PI · ZERO REAL PI",
    resetBtn: "Reset Lab",
    walletLabel: "Virtual Wallet",
    vaultLabel: "Escrow Vault",
    sellerLabel: "Merchant Net",
    levyLabel: "1.5% Levy",
    roleLabel: "Active Perspective",
    roleBuyer: "Buyer",
    roleSeller: "Merchant",
    roleElder: "5-Elder Jury",
    tabBrowse: "Browse",
    tabOrders: "Orders",
    tabSell: "Merchant",
    tabLedger: "Ledger",
    audienceAll: "All Catalog",
    audienceBuyer: "For Buyers · Retail",
    audienceMerchant: "For Merchants · B2B & POS",
    badgeBuyer: "BUYER · RETAIL",
    badgeMerchant: "MERCHANT · B2B",
    badgeWholesale: "RESTOCK LOT",
    stockLeft: "Stock",
    outOfStock: "Sold Out",
    allCategories: "All Categories",
    buyBtn: "Buy · 48h Escrow",
    procureBtn: "Procure · 48h Escrow",
    markDeliveredBtn: "Mark Delivered",
    confirmReleaseBtn: "Confirm & Release Pi",
    fastForwardBtn: "+48h Auto-Release",
    openDisputeBtn: "Raise Dispute",
    elderBuyerBtn: "4/5 Refund Buyer",
    elderSellerBtn: "4/5 Pay Merchant",
    restockHeading: "Wholesale Lot Settled — Unbundle to Retail Storefront",
    restockRetailPriceLabel: "Retail price per unit (Test-Pi)",
    restockBtn: "Restock & List Retail SKU",
    restockedDone: "Restocked live in Browse (For Buyers · Retail)",
    chatLabel: "Order Message",
    chatPlaceholder: "Message counterparty…",
    elderReadOnlyHint: "5-Elder Jury has read-only access to dispute evidence chat.",
    reviewHeading: "Verified Post-Escrow Review",
    reviewRatingLabel: "Star Rating",
    reviewCommentLabel: "Verified Feedback",
    reviewLockedHint: "Unlocks strictly after escrow reaches RELEASED.",
    submitReviewBtn: "Submit Verified Review",
    templatesHeading: "1-Tap Merchant Quick Templates",
    publishTitle: "Publish Buyer or Merchant Product",
    fieldAudienceLegend: "Target Customer Segment",
    fieldCategoryLabel: "Marketplace Category",
    fieldTitleLabel: "Product or Service Title",
    fieldDescLabel: "Fulfillment & Condition Details",
    fieldPriceLabel: "Price (Test-Pi)",
    fieldStockLabel: "Initial Stock Units",
    fieldUnitLabel: "Unit / Pack Size",
    publishBtn: "Publish Listing to Lab",
    inventoryHeading: "Your Merchant Storefront Inventory",
    inventoryEmpty:
      "No merchant SKUs yet. Publish a listing above or procure a B2B Restock Lot from Browse.",
    addStockBtn: "+5 Stock",
    emptyOrders:
      "No virtual orders yet. Buy a Buyer item or procure a Merchant B2B pack from Browse to start a 48h escrow.",
    emptyLedger: "Simulated Pi Horizon events appear here after your first action.",
  },
  tl: {
    back: "Bumalik sa Academy",
    eyebrow: "Bazaar Academy · Buyer & Merchant Web3 Lab",
    title: "Virtual Marketplace Lab",
    subtitle:
      "Sanayin ang pamimili ng Buyer at B2B wholesale/POS ng Merchant — 48h escrow lock, delivery, wholesale restock, 5-Elder dispute, chat, at verified review.",
    sandboxPill: "100 TEST-PI · WALANG TOTOONG PI",
    resetBtn: "I-reset",
    walletLabel: "Virtual Wallet",
    vaultLabel: "Escrow Vault",
    sellerLabel: "Kita ng Merchant",
    levyLabel: "1.5% Levy",
    roleLabel: "Aktibong Papel",
    roleBuyer: "Buyer",
    roleSeller: "Merchant",
    roleElder: "5-Elder Jury",
    tabBrowse: "Hanap",
    tabOrders: "Orders",
    tabSell: "Merchant",
    tabLedger: "Ledger",
    audienceAll: "Lahat",
    audienceBuyer: "Para sa Buyer · Retail",
    audienceMerchant: "Para sa Merchant · B2B & POS",
    badgeBuyer: "BUYER · RETAIL",
    badgeMerchant: "MERCHANT · B2B",
    badgeWholesale: "RESTOCK LOT",
    stockLeft: "Stok",
    outOfStock: "Ubos na",
    allCategories: "Lahat ng Kategorya",
    buyBtn: "Bumili · 48h Escrow",
    procureBtn: "Kunin B2B · 48h Escrow",
    markDeliveredBtn: "I-mark Delivered",
    confirmReleaseBtn: "Kumpirmahin & I-release",
    fastForwardBtn: "+48h Auto-Release",
    openDisputeBtn: "Mag-dispute",
    elderBuyerBtn: "4/5 Refund Buyer",
    elderSellerBtn: "4/5 Bayad Merchant",
    restockHeading: "Wholesale Lot Handa nang Ibenta nang Tingi",
    restockRetailPriceLabel: "Presyong retail bawat yunit (Test-Pi)",
    restockBtn: "I-restock & I-publish sa Store",
    restockedDone: "Nai-publish na bilang Retail SKU sa Hanap",
    chatLabel: "Mensahe sa Order",
    chatPlaceholder: "Mag-message sa katransaksyon…",
    elderReadOnlyHint: "Read-only ang 5-Elder Jury sa order chat.",
    reviewHeading: "Verified Post-Escrow Review",
    reviewRatingLabel: "Marka (Stars)",
    reviewCommentLabel: "Komento",
    reviewLockedHint: "Magbubukas lamang kapag RELEASED na ang escrow.",
    submitReviewBtn: "Ipasa ang Review",
    templatesHeading: "Mabilisang Template para sa Merchant",
    publishTitle: "Mag-publish ng Buyer o Merchant Listing",
    fieldAudienceLegend: "Target na Mamimili",
    fieldCategoryLabel: "Kategorya sa Marketplace",
    fieldTitleLabel: "Pamagat ng Produkto o Serbisyo",
    fieldDescLabel: "Detalye ng Produkto at Delivery",
    fieldPriceLabel: "Presyo (Test-Pi)",
    fieldStockLabel: "Bilang ng Stok",
    fieldUnitLabel: "Yunit / Sukat",
    publishBtn: "I-publish sa Lab",
    inventoryHeading: "Iyong Merchant Storefront Inventory",
    inventoryEmpty:
      "Wala pang sariling SKU. Mag-publish sa itaas o kumuha ng B2B Restock Lot sa Hanap.",
    addStockBtn: "+5 Stok",
    emptyOrders: "Wala pang order. Bumili ng Buyer o Merchant item sa Hanap tab.",
    emptyLedger: "Dito lalabas ang virtual Pi Horizon events.",
  },
  ar: {
    back: "العودة إلى الأكاديمية",
    eyebrow: "أكاديمية بازار · مختبر المشترين والتجار Web3",
    title: "مختبر السوق الافتراضي",
    subtitle:
      "تدرّب على تسوّق التجزئة للمشترين وتوريد الجملة وأجهزة نقاط البيع للتجار: ضمان 48 ساعة، تفكيك دفعات الجملة للبيع بالتجزئة، تحكيم الشيوخ الخمسة، والتقييم الموثّق.",
    sandboxPill: "100 باي تجريبي · بدون باي حقيقي",
    resetBtn: "إعادة الضبط",
    walletLabel: "المحفظة الافتراضية",
    vaultLabel: "خزنة الضمان",
    sellerLabel: "صافي التاجر",
    levyLabel: "رسوم 1.5%",
    roleLabel: "الدور النشط",
    roleBuyer: "مشتري",
    roleSeller: "تاجر",
    roleElder: "هيئة 5 شيوخ",
    tabBrowse: "تصفّح",
    tabOrders: "الطلبات",
    tabSell: "التاجر",
    tabLedger: "السجل",
    audienceAll: "كل المنتجات",
    audienceBuyer: "للمشترين · تجزئة",
    audienceMerchant: "للتجار · جملة و POS",
    badgeBuyer: "مشتري · تجزئة",
    badgeMerchant: "تاجر · أعمال",
    badgeWholesale: "دفعة جملة",
    stockLeft: "المخزون",
    outOfStock: "نفد المخزون",
    allCategories: "كل الفئات",
    buyBtn: "شراء · ضمان 48 س",
    procureBtn: "توريد · ضمان 48 س",
    markDeliveredBtn: "تأكيد التسليم",
    confirmReleaseBtn: "تأكيد وإفراج Pi",
    fastForwardBtn: "+48 س إفراج تلقائي",
    openDisputeBtn: "فتح نزاع",
    elderBuyerBtn: "4/5 استرداد للمشتري",
    elderSellerBtn: "4/5 دفع للتاجر",
    restockHeading: "اكتملت دفعة الجملة — تفكيك وعرض للبيع بالتجزئة",
    restockRetailPriceLabel: "سعر التجزئة للوحدة (Test-Pi)",
    restockBtn: "تخزين ونشر منتج تجزئة",
    restockedDone: "تم النشر في التصفّح ضمن منتجات المشترين",
    chatLabel: "رسالة الطلب",
    chatPlaceholder: "راسل الطرف الآخر…",
    elderReadOnlyHint: "هيئة الشيوخ الخمسة تملك صلاحية القراءة فقط للمحادثة.",
    reviewHeading: "تقييم موثّق بعد الضمان",
    reviewRatingLabel: "التقييم بالنجوم",
    reviewCommentLabel: "ملاحظات موثّقة",
    reviewLockedHint: "يُفتح فقط بعد اكتمال الضمان (RELEASED).",
    submitReviewBtn: "إرسال التقييم",
    templatesHeading: "قوالب سريعة للتاجر بنقرة واحدة",
    publishTitle: "نشر منتج للمشترين أو للتجار",
    fieldAudienceLegend: "فئة العملاء المستهدفة",
    fieldCategoryLabel: "فئة السوق",
    fieldTitleLabel: "اسم المنتج أو الخدمة",
    fieldDescLabel: "تفاصيل التسليم والحالة",
    fieldPriceLabel: "السعر (Test-Pi)",
    fieldStockLabel: "عدد وحدات المخزون",
    fieldUnitLabel: "الوحدة / حجم العبوة",
    publishBtn: "نشر في المختبر",
    inventoryHeading: "مخزون متجرك الافتراضي",
    inventoryEmpty:
      "لا توجد منتجات خاصة بعد. انشر منتجاً أعلاه أو ورّد دفعة جملة من التصفّح.",
    addStockBtn: "+5 مخزون",
    emptyOrders: "لا توجد طلبات بعد. اشترِ منتج مشتري أو تاجر من التصفّح للبدء.",
    emptyLedger: "تظهر أحداث سجل Pi Horizon الافتراضي هنا.",
  },
  es: {
    back: "Volver a Academia",
    eyebrow: "Academia Bazaar · Lab Web3 Comprador y Comerciante",
    title: "Laboratorio de Mercado Virtual",
    subtitle:
      "Practica compras retail para Compradores y abastecimiento B2B/POS para Comerciantes: escrow de 48h, reventa mayorista a minorista, jurado de 5 Ancianos, chat y reseñas.",
    sandboxPill: "100 TEST-PI · CERO PI REAL",
    resetBtn: "Reiniciar",
    walletLabel: "Billetera Virtual",
    vaultLabel: "Bóveda Escrow",
    sellerLabel: "Neto Comerciante",
    levyLabel: "Comisión 1.5%",
    roleLabel: "Perspectiva Activa",
    roleBuyer: "Comprador",
    roleSeller: "Comerciante",
    roleElder: "Jurado 5 Anc.",
    tabBrowse: "Explorar",
    tabOrders: "Órdenes",
    tabSell: "Tienda",
    tabLedger: "Registro",
    audienceAll: "Todo",
    audienceBuyer: "Compradores · Retail",
    audienceMerchant: "Comerciantes · B2B y POS",
    badgeBuyer: "COMPRADOR · RETAIL",
    badgeMerchant: "COMERCIANTE · B2B",
    badgeWholesale: "LOTE REVENTA",
    stockLeft: "Stock",
    outOfStock: "Agotado",
    allCategories: "Todas las Categorías",
    buyBtn: "Comprar · Escrow 48h",
    procureBtn: "Adquirir · Escrow 48h",
    markDeliveredBtn: "Marcar Entregado",
    confirmReleaseBtn: "Confirmar y Liberar",
    fastForwardBtn: "+48h Auto-Liberar",
    openDisputeBtn: "Abrir Disputa",
    elderBuyerBtn: "4/5 Reembolso",
    elderSellerBtn: "4/5 Pagar Comerciante",
    restockHeading: "Lote Mayorista Liquidado — Publicar en Tienda Retail",
    restockRetailPriceLabel: "Precio retail por unidad (Test-Pi)",
    restockBtn: "Reabastecer y Publicar SKU",
    restockedDone: "Publicado en Explorar (Compradores · Retail)",
    chatLabel: "Mensaje de Orden",
    chatPlaceholder: "Escribe un mensaje…",
    elderReadOnlyHint: "El jurado de 5 Ancianos tiene acceso de solo lectura.",
    reviewHeading: "Reseña Verificada Post-Escrow",
    reviewRatingLabel: "Calificación",
    reviewCommentLabel: "Comentario Verificado",
    reviewLockedHint: "Se desbloquea solo cuando el escrow está RELEASED.",
    submitReviewBtn: "Enviar Reseña",
    templatesHeading: "Plantillas Rápidas para Comerciante",
    publishTitle: "Publicar Producto para Comprador o Comerciante",
    fieldAudienceLegend: "Segmento de Cliente Objetivo",
    fieldCategoryLabel: "Categoría del Mercado",
    fieldTitleLabel: "Título del Producto o Servicio",
    fieldDescLabel: "Detalles de Entrega y Condición",
    fieldPriceLabel: "Precio (Test-Pi)",
    fieldStockLabel: "Unidades en Stock",
    fieldUnitLabel: "Unidad / Empaque",
    publishBtn: "Publicar en Lab",
    inventoryHeading: "Inventario de tu Tienda Virtual",
    inventoryEmpty:
      "Sin SKUs propios aún. Publica arriba o adquiere un Lote Mayorista B2B en Explorar.",
    addStockBtn: "+5 Stock",
    emptyOrders:
      "Sin órdenes virtuales. Compra un producto retail o lote B2B en Explorar.",
    emptyLedger: "Los eventos simulados de Pi Horizon aparecerán aquí.",
  },
  id: {
    back: "Kembali ke Akademi",
    eyebrow: "Akademi Bazaar · Lab Web3 Pembeli & Merchant",
    title: "Lab Marketplace Virtual",
    subtitle:
      "Latihan belanja ritel Pembeli & pengadaan grosir B2B/POS Merchant: escrow 48 jam, konversi stok grosir ke eceran, sengketa 5 Tetua, chat, dan ulasan terverifikasi.",
    sandboxPill: "100 TEST-PI · TANPA PI ASLI",
    resetBtn: "Reset Lab",
    walletLabel: "Dompet Virtual",
    vaultLabel: "Brankas Escrow",
    sellerLabel: "Bersih Merchant",
    levyLabel: "Biaya 1.5%",
    roleLabel: "Peran Aktif",
    roleBuyer: "Pembeli",
    roleSeller: "Merchant",
    roleElder: "5 Tetua",
    tabBrowse: "Jelajah",
    tabOrders: "Pesanan",
    tabSell: "Merchant",
    tabLedger: "Buku Besar",
    audienceAll: "Semua",
    audienceBuyer: "Pembeli · Ritel",
    audienceMerchant: "Merchant · B2B & POS",
    badgeBuyer: "PEMBELI · RITEL",
    badgeMerchant: "MERCHANT · B2B",
    badgeWholesale: "PAKET STOK",
    stockLeft: "Stok",
    outOfStock: "Habis",
    allCategories: "Semua Kategori",
    buyBtn: "Beli · Escrow 48j",
    procureBtn: "Pengadaan · Escrow 48j",
    markDeliveredBtn: "Tandai Terkirim",
    confirmReleaseBtn: "Konfirmasi & Rilis",
    fastForwardBtn: "+48j Rilis Otomatis",
    openDisputeBtn: "Ajukan Sengketa",
    elderBuyerBtn: "4/5 Refund Pembeli",
    elderSellerBtn: "4/5 Bayar Merchant",
    restockHeading: "Paket Grosir Selesai — Buka Kemasan ke Toko Ritel",
    restockRetailPriceLabel: "Harga eceran per unit (Test-Pi)",
    restockBtn: "Stok Ulang & Terbitkan SKU",
    restockedDone: "Telah tayang di Jelajah (Pembeli · Ritel)",
    chatLabel: "Pesan Pesanan",
    chatPlaceholder: "Kirim pesan pesanan…",
    elderReadOnlyHint: "Juri 5 Tetua hanya memiliki akses baca pada chat.",
    reviewHeading: "Ulasan Terverifikasi",
    reviewRatingLabel: "Rating Bintang",
    reviewCommentLabel: "Ulasan Pembeli",
    reviewLockedHint: "Terbuka hanya setelah escrow berstatus RELEASED.",
    submitReviewBtn: "Kirim Ulasan",
    templatesHeading: "Templat Cepat Produk Merchant",
    publishTitle: "Terbitkan Produk Pembeli atau Merchant",
    fieldAudienceLegend: "Segmen Pelanggan Tujuan",
    fieldCategoryLabel: "Kategori Marketplace",
    fieldTitleLabel: "Judul Produk atau Layanan",
    fieldDescLabel: "Detail Pengiriman & Kondisi",
    fieldPriceLabel: "Harga (Test-Pi)",
    fieldStockLabel: "Jumlah Stok Awal",
    fieldUnitLabel: "Satuan / Kemasan",
    publishBtn: "Terbitkan ke Lab",
    inventoryHeading: "Inventaris Toko Merchant Anda",
    inventoryEmpty:
      "Belum ada SKU merchant. Terbitkan di atas atau beli Paket Grosir B2B dari tab Jelajah.",
    addStockBtn: "+5 Stok",
    emptyOrders: "Belum ada pesanan. Beli barang ritel atau paket B2B dari Jelajah.",
    emptyLedger: "Event Pi Horizon virtual akan muncul di sini.",
  },
  zh: {
    back: "返回学院",
    eyebrow: "Bazaar 学院 · 买家与商家 Web3 实验室",
    title: "虚拟市场实验室",
    subtitle:
      "同时演练买家零售消费与商家 B2B 批发/POS 采购：48 小时托管、批发拆零补货上架、五长老仲裁、订单聊天与已验证评价。",
    sandboxPill: "100 测试币 · 零真实 PI",
    resetBtn: "重置实验",
    walletLabel: "虚拟钱包",
    vaultLabel: "托管金库",
    sellerLabel: "商家实得",
    levyLabel: "1.5% 税费",
    roleLabel: "当前视角",
    roleBuyer: "买家",
    roleSeller: "商家",
    roleElder: "五长老陪审",
    tabBrowse: "浏览",
    tabOrders: "订单",
    tabSell: "商家工作台",
    tabLedger: "账本",
    audienceAll: "全部目录",
    audienceBuyer: "面向买家 · 零售",
    audienceMerchant: "面向商家 · 批发与POS",
    badgeBuyer: "买家 · 零售",
    badgeMerchant: "商家 · B2B",
    badgeWholesale: "可拆零补货",
    stockLeft: "库存",
    outOfStock: "已售罄",
    allCategories: "全部分类",
    buyBtn: "购买 · 48h 托管",
    procureBtn: "采购 · 48h 托管",
    markDeliveredBtn: "标记已发货",
    confirmReleaseBtn: "确认并放款",
    fastForwardBtn: "+48h 自动放款",
    openDisputeBtn: "发起仲裁",
    elderBuyerBtn: "4/5 退回买家",
    elderSellerBtn: "4/5 付给商家",
    restockHeading: "批发批次已结算 — 拆零上架至零售店铺",
    restockRetailPriceLabel: "零售单价 (Test-Pi)",
    restockBtn: "补货并上架零售 SKU",
    restockedDone: "已上架至浏览页（面向买家 · 零售）",
    chatLabel: "订单消息",
    chatPlaceholder: "向交易对方发送消息…",
    elderReadOnlyHint: "五长老陪审团对聊天记录仅限只读查看。",
    reviewHeading: "托管完成后已验证评价",
    reviewRatingLabel: "星级评分",
    reviewCommentLabel: "评价内容",
    reviewLockedHint: "仅在订单状态变为 RELEASED 后解锁。",
    submitReviewBtn: "提交评价",
    templatesHeading: "一键填入商家快捷模板",
    publishTitle: "发布买家零售或商家 B2B 商品",
    fieldAudienceLegend: "目标客户群体",
    fieldCategoryLabel: "市场分类",
    fieldTitleLabel: "商品或服务标题",
    fieldDescLabel: "履约与商品详情",
    fieldPriceLabel: "价格 (Test-Pi)",
    fieldStockLabel: "初始库存数量",
    fieldUnitLabel: "计价单位 / 规格",
    publishBtn: "发布到实验室",
    inventoryHeading: "我的商家店铺库存",
    inventoryEmpty: "暂无自营商品，请在上方发布或在“浏览”中采购 B2B 批发批次。",
    addStockBtn: "+5 补货",
    emptyOrders: "暂无虚拟订单，请先在“浏览”中购买零售商品或采购商家批发包。",
    emptyLedger: "模拟的 Pi Horizon 链上事件将在此显示。",
  },
};

function statusBadgeClass(status: VirtualOrder["status"]): string {
  switch (status) {
    case "LOCKED":
      return "border-amber-700/70 bg-amber-950/50 text-amber-300";
    case "DELIVERED":
      return "border-cyan-700/70 bg-cyan-950/50 text-cyan-300";
    case "RELEASED":
    case "RESOLVED_SELLER":
      return "border-emerald-700/70 bg-emerald-950/50 text-emerald-300";
    case "DISPUTED":
      return "border-rose-700/70 bg-rose-950/50 text-rose-300";
    case "RESOLVED_BUYER":
      return "border-violet-700/70 bg-violet-950/50 text-violet-300";
  }
}

export default function VirtualMarketplaceLab() {
  const { locale, t } = useLanguage();
  const copy = LAB_COPY[locale] ?? LAB_COPY.en;
  const uid = useId();
  const tabRefs = useRef<Record<MarketTab, HTMLButtonElement | null>>({
    browse: null,
    orders: null,
    sell: null,
    ledger: null,
  });

  const countryProfiles = useMemo(() => listSupportedCountryTaxProfiles(), []);
  const [state, setState] = useState<VirtualMarketState>(() =>
    createInitialVirtualMarketState()
  );
  const [role, setRole] = useState<VirtualRole>("BUYER");
  const [tab, setTab] = useState<MarketTab>("browse");
  const [audienceFilter, setAudienceFilter] = useState<AudienceFilter>("ALL");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [toast, setToast] = useState<string | null>(null);
  const [expandedTx, setExpandedTx] = useState<string | null>(null);

  // Per-order draft inputs
  const [chatDrafts, setChatDrafts] = useState<Record<string, string>>({});
  const [reviewDrafts, setReviewDrafts] = useState<
    Record<string, { rating: number; comment: string }>
  >({});
  const [restockPrices, setRestockPrices] = useState<Record<string, string>>({});

  // Merchant Studio listing form
  const [newAudience, setNewAudience] = useState<ListingAudience>("BUYER");
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newCategory, setNewCategory] =
    useState<MarketplaceCategory>("LOCAL_RETAIL");
  const [newPrice, setNewPrice] = useState("9.5");
  const [newStock, setNewStock] = useState("10");
  const [newUnit, setNewUnit] = useState("1 unit");
  const [newWholesaleSpec, setNewWholesaleSpec] = useState<
    WholesaleRestockSpec | undefined
  >(undefined);

  const flash = (msg: string) => setToast(msg);

  const buyerCount = useMemo(
    () => state.listings.filter((l) => l.audience === "BUYER").length,
    [state.listings]
  );
  const merchantCount = useMemo(
    () => state.listings.filter((l) => l.audience === "MERCHANT").length,
    [state.listings]
  );

  const audienceScopedListings = useMemo(() => {
    if (audienceFilter === "ALL") return state.listings;
    return state.listings.filter((l) => l.audience === audienceFilter);
  }, [state.listings, audienceFilter]);

  const availableCategories = useMemo(() => {
    const codes = new Set(audienceScopedListings.map((l) => l.category));
    return MARKETPLACE_CATEGORIES.filter((c) => codes.has(c.code));
  }, [audienceScopedListings]);

  const visibleListings = useMemo(() => {
    if (categoryFilter === "ALL") return audienceScopedListings;
    return audienceScopedListings.filter((l) => l.category === categoryFilter);
  }, [audienceScopedListings, categoryFilter]);

  const merchantOwnedListings = useMemo(
    () => state.listings.filter((l) => l.isUserCreated),
    [state.listings]
  );

  const parsedNewPrice = Number(newPrice);
  const previewSplit = useMemo(
    () =>
      Number.isFinite(parsedNewPrice) && parsedNewPrice > 0
        ? computeVirtualLevySplit(parsedNewPrice)
        : { levyPi: 0, sellerNetPi: 0 },
    [parsedNewPrice]
  );

  const corridorPreview = useMemo(() => {
    if (
      state.merchantCountryCode === "UNSPECIFIED" &&
      state.buyerCountryCode === "UNSPECIFIED"
    ) {
      return null;
    }
    return evaluateCountryAdaptiveTax({
      amountPi: 10,
      merchantCountry: state.merchantCountryCode,
      buyerCountry:
        state.buyerCountryCode === "UNSPECIFIED"
          ? state.merchantCountryCode
          : state.buyerCountryCode,
      category: "LOCAL_RETAIL",
      merchantTaxStatus: state.merchantTaxStatus,
      pricingMode: "TAX_INCLUSIVE",
      protocolLevySchedule: "STANDARD_ESCROW_150",
      trustScore: state.trustScore,
    });
  }, [
    state.merchantCountryCode,
    state.buyerCountryCode,
    state.merchantTaxStatus,
    state.trustScore,
  ]);

  const handleRoleSwitch = (nextRole: VirtualRole) => {
    setRole(nextRole);
    if (nextRole === "BUYER" && audienceFilter === "MERCHANT") {
      setAudienceFilter("ALL");
    }
  };

  const handleTabKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    current: MarketTab
  ) => {
    const isRtl = locale === "ar";
    const forwardKey = isRtl ? "ArrowLeft" : "ArrowRight";
    const backwardKey = isRtl ? "ArrowRight" : "ArrowLeft";
    const idx = TAB_ORDER.indexOf(current);
    let nextIdx = -1;

    if (e.key === forwardKey) {
      nextIdx = (idx + 1) % TAB_ORDER.length;
    } else if (e.key === backwardKey) {
      nextIdx = (idx - 1 + TAB_ORDER.length) % TAB_ORDER.length;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = TAB_ORDER.length - 1;
    }

    if (nextIdx >= 0) {
      e.preventDefault();
      const targetTab = TAB_ORDER[nextIdx];
      setTab(targetTab);
      tabRefs.current[targetTab]?.focus();
    }
  };

  const handleBuy = (listingId: string) => {
    const listing = state.listings.find((l) => l.id === listingId);
    const res = lockVirtualEscrowOrder(state, listingId);
    setState(res.state);
    if (res.ok) {
      setTab("orders");
      flash(
        listing?.audience === "MERCHANT"
          ? "Merchant B2B procurement locked in 48h Escrow Vault (1 stock reserved)."
          : "Buyer retail order locked in 48h Escrow Vault (1 stock reserved)."
      );
    } else {
      flash(res.error || "Could not lock escrow.");
    }
  };

  const handleDeliver = (orderId: string) => {
    const res = markVirtualOrderDelivered(state, orderId);
    setState(res.state);
    flash(
      res.ok
        ? "Marked DELIVERED — 48h inspection countdown started."
        : res.error || "Failed."
    );
  };

  const handleRelease = (orderId: string) => {
    const order = state.orders.find((o) => o.orderId === orderId);
    const res = releaseVirtualOrder(state, orderId, false);
    setState(res.state);
    flash(
      res.ok
        ? order?.wholesaleSpec
          ? "Escrow RELEASED! Wholesale lot unlocked — restock your retail storefront below."
          : "Released net Pi to Merchant (1.5% levy logged). Verified review unlocked!"
        : res.error || "Failed."
    );
  };

  const handleFastForward48h = () => {
    const beforeReleased = state.orders.filter((o) => o.status === "RELEASED").length;
    const next = advanceVirtualClock(state, ESCROW_INSPECTION_HOURS);
    const afterReleased = next.orders.filter((o) => o.status === "RELEASED").length;
    setState(next);
    flash(
      afterReleased > beforeReleased
        ? `+48h simulated: ${afterReleased - beforeReleased} DELIVERED order(s) auto-released!`
        : `+48h simulated (Clock: ${next.virtualClockHours}h). Disputed orders stay frozen.`
    );
  };

  const handleDispute = (orderId: string) => {
    const res = openVirtualDispute(state, orderId);
    setState(res.state);
    flash(
      res.ok
        ? "Dispute opened — auto-release frozen & 5-Elder VRF jury assigned."
        : res.error || "Failed."
    );
  };

  const handleElderVerdict = (orderId: string, winner: "BUYER" | "SELLER") => {
    const res = resolveVirtualDisputeByElders(state, orderId, winner);
    setState(res.state);
    flash(
      res.ok
        ? winner === "BUYER"
          ? "5-Elder Jury settled 4/5 for BUYER (Test-Pi refunded & stock restored)."
          : "5-Elder Jury settled 4/5 for MERCHANT (net Pi settled)."
        : res.error || "Failed."
    );
  };

  const handleWholesaleRestock = (order: VirtualOrder) => {
    const raw =
      restockPrices[order.orderId] ??
      String(order.wholesaleSpec?.suggestedRetailPi ?? "");
    const res = restockWholesaleOrderToStorefront(
      state,
      order.orderId,
      Number(raw)
    );
    setState(res.state);
    if (res.ok) {
      flash(
        `Unbundled ${order.wholesaleSpec?.unitCount ?? 0} retail units into Browse!`
      );
    } else {
      flash(res.error || "Could not restock wholesale order.");
    }
  };

  const handleSendMessage = (orderId: string) => {
    const draft = chatDrafts[orderId] || "";
    const res = postVirtualOrderMessage(state, orderId, role, draft);
    if (!res.ok) {
      flash(res.error || "Cannot post message.");
      return;
    }
    setState(res.state);
    setChatDrafts((prev) => ({ ...prev, [orderId]: "" }));
  };

  const handleReviewSubmit = (orderId: string) => {
    const draft = reviewDrafts[orderId] ?? { rating: 5, comment: "" };
    const res = submitVirtualVerifiedReview(
      state,
      orderId,
      draft.rating,
      draft.comment
    );
    setState(res.state);
    flash(
      res.ok
        ? "Verified post-escrow review published & merchant rating updated!"
        : res.error || "Failed."
    );
  };

  const applyTemplate = (tpl: MerchantStudioTemplate) => {
    setNewAudience(tpl.audience);
    setNewCategory(tpl.category);
    setNewTitle(tpl.title);
    setNewDesc(tpl.description);
    setNewPrice(String(tpl.pricePi));
    setNewStock(String(tpl.stockCount));
    setNewUnit(tpl.unitLabel);
    setNewWholesaleSpec(tpl.wholesaleSpec ? { ...tpl.wholesaleSpec } : undefined);
    flash(`Loaded template: ${tpl.title}`);
  };

  const handlePublish = (e: React.FormEvent) => {
    e.preventDefault();
    const res = publishVirtualListing(state, {
      title: newTitle,
      description: newDesc,
      category: newCategory,
      pricePi: Number(newPrice),
      audience: newAudience,
      stockCount: Number(newStock),
      unitLabel: newUnit,
      wholesaleSpec: newAudience === "MERCHANT" ? newWholesaleSpec : undefined,
    });
    if (!res.ok) {
      flash("Enter a valid title, description, stock count, and positive Test-Pi price.");
      return;
    }
    setState(res.state);
    setAudienceFilter(newAudience);
    setCategoryFilter("ALL");
    setNewTitle("");
    setNewDesc("");
    setNewPrice("9.5");
    setNewStock("10");
    setNewUnit(newAudience === "MERCHANT" ? "1 B2B lot" : "1 unit");
    setNewWholesaleSpec(undefined);
    setTab("browse");
    flash("Virtual listing published live in Browse!");
  };

  const handleReplenishOwned = (listingId: string) => {
    const res = restockMerchantListing(state, listingId, 5);
    setState(res.state);
    if (res.ok) {
      flash("Added +5 units to your Merchant storefront listing.");
    }
  };

  const getCategoryLabel = (code: string) => {
    const meta = getMarketplaceCategoryMeta(code);
    return meta ? t(meta.i18nKey) : code;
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
          <span className="rounded-full border border-amber-700/70 bg-amber-950/40 px-2.5 py-0.5 font-mono text-[10px] font-bold text-amber-200">
            {copy.sandboxPill}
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

        {/* Live Virtual Balances */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono">
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <span className="text-[10px] uppercase text-slate-400 block truncate">
              {copy.walletLabel}
            </span>
            <span className="text-sm font-bold text-emerald-300 tabular-nums">
              {state.buyerBalancePi.toFixed(2)} π
            </span>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <span className="text-[10px] uppercase text-slate-400 block truncate">
              {copy.vaultLabel}
            </span>
            <span className="text-sm font-bold text-amber-300 tabular-nums">
              {state.escrowVaultPi.toFixed(2)} π
            </span>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <span className="text-[10px] uppercase text-slate-400 block truncate">
              {copy.sellerLabel}
            </span>
            <span className="text-sm font-bold text-cyan-300 tabular-nums">
              {state.sellerEarnedPi.toFixed(2)} π
            </span>
            {state.merchantTaxReservePi > 0 && (
              <span className="block text-[10px] text-amber-300 tabular-nums truncate">
                +{state.merchantTaxReservePi.toFixed(2)} π Tax Rsv
              </span>
            )}
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 min-w-0">
            <span className="text-[10px] uppercase text-slate-400 block truncate">
              {copy.levyLabel} · T+{state.virtualClockHours}h
            </span>
            <span className="text-sm font-bold text-slate-200 tabular-nums">
              {state.levyTreasuryPi.toFixed(2)} π
            </span>
          </div>
        </div>

        {/* Adaptive Country Tax Corridor Simulator */}
        <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
            <span className="uppercase text-emerald-300 font-bold inline-flex items-center gap-1">
              <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Country-Adaptive Tax Corridor (Optional Lab)</span>
            </span>
            {corridorPreview ? (
              <span className="text-cyan-300 tabular-nums">
                {corridorPreview.profile.taxAuthorityLabel}:{" "}
                {(corridorPreview.effectiveCountryTaxBps / 100).toFixed(1)}% · Levy{" "}
                {(
                  corridorPreview.protocolLevy.effectiveProtocolLevyBps / 100
                ).toFixed(2)}
                % ({corridorPreview.nexusRule})
              </span>
            ) : (
              <span className="text-slate-400">Default 0% Statutory · 1.50% Levy</span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            <div className="space-y-1">
              <label
                htmlFor={`${uid}-lab-merchant-country`}
                className="block font-mono text-[10px] text-slate-400"
              >
                Merchant Country
              </label>
              <select
                id={`${uid}-lab-merchant-country`}
                name="labMerchantCountry"
                value={state.merchantCountryCode}
                onChange={(e) =>
                  setState((prev) =>
                    setVirtualTaxCorridor(prev, {
                      merchantCountryCode: e.target.value,
                    })
                  )
                }
                className="w-full min-h-10 rounded-lg border border-slate-800 bg-slate-900 px-2 font-mono text-[11px] text-slate-100"
              >
                <option value="UNSPECIFIED">Global Default (0%)</option>
                {countryProfiles.map((p) => (
                  <option key={p.countryCode} value={p.countryCode}>
                    {p.countryCode} · {p.countryName} ({(p.standardRateBps / 100).toFixed(1)}%)
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor={`${uid}-lab-buyer-country`}
                className="block font-mono text-[10px] text-slate-400"
              >
                Buyer Country
              </label>
              <select
                id={`${uid}-lab-buyer-country`}
                name="labBuyerCountry"
                value={state.buyerCountryCode}
                onChange={(e) =>
                  setState((prev) =>
                    setVirtualTaxCorridor(prev, {
                      buyerCountryCode: e.target.value,
                    })
                  )
                }
                className="w-full min-h-10 rounded-lg border border-slate-800 bg-slate-900 px-2 font-mono text-[11px] text-slate-100"
              >
                <option value="UNSPECIFIED">Same as Merchant</option>
                {countryProfiles.map((p) => (
                  <option key={p.countryCode} value={p.countryCode}>
                    {p.countryCode} · {p.countryName} ({(p.standardRateBps / 100).toFixed(1)}%)
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end pb-1">
              <div className="flex items-center gap-2 min-h-10">
                <input
                  id={`${uid}-lab-sme`}
                  name="labSmeExempt"
                  type="checkbox"
                  checked={state.merchantTaxStatus === "SME_EXEMPT"}
                  onChange={(e) =>
                    setState((prev) =>
                      setVirtualTaxCorridor(prev, {
                        merchantTaxStatus: e.target.checked
                          ? "SME_EXEMPT"
                          : "REGISTERED",
                      })
                    )
                  }
                  className="accent-emerald-400 w-4 h-4 shrink-0"
                />
                <label
                  htmlFor={`${uid}-lab-sme`}
                  className="font-mono text-[11px] text-slate-300 cursor-pointer"
                >
                  SME Below Threshold (0%)
                </label>
              </div>
            </div>
          </div>
        </div>

        {/* Role Switcher + Reset */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[10px] text-slate-400 uppercase me-1">
              {copy.roleLabel}:
            </span>
            {(
              [
                { id: "BUYER", label: copy.roleBuyer },
                { id: "SELLER", label: copy.roleSeller },
                { id: "ELDER", label: copy.roleElder },
              ] as const
            ).map((r) => {
              const active = role === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleRoleSwitch(r.id)}
                  className={`min-h-10 rounded-lg border px-2.5 font-mono text-[11px] font-semibold cursor-pointer ${
                    active
                      ? "border-emerald-500 border-b-2 bg-emerald-950/60 text-emerald-200"
                      : "border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700"
                  }`}
                >
                  {r.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              setState(createInitialVirtualMarketState());
              setAudienceFilter("ALL");
              setCategoryFilter("ALL");
              setToast("Virtual Lab reset to 100.00 Test-Pi & full Buyer/Merchant stock.");
            }}
            className="min-h-10 rounded-lg border border-slate-700 bg-slate-950 px-2.5 font-mono text-[11px] text-slate-300 inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{copy.resetBtn}</span>
          </button>
        </div>
      </header>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-cyan-800/70 bg-cyan-950/35 px-3 py-2 text-xs font-mono text-cyan-200 flex items-center justify-between gap-2"
        >
          <span className="min-w-0">{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="min-h-8 px-2 text-[10px] underline shrink-0 cursor-pointer"
          >
            OK
          </button>
        </div>
      )}

      {/* Accessible ARIA Tablist */}
      <div
        role="tablist"
        aria-label="Virtual Marketplace Views"
        className="grid grid-cols-4 gap-1.5"
      >
        {(
          [
            {
              id: "browse",
              label: copy.tabBrowse,
              icon: ShoppingBag,
              count: state.listings.length,
            },
            {
              id: "orders",
              label: copy.tabOrders,
              icon: Lock,
              count: state.orders.length,
            },
            {
              id: "sell",
              label: copy.tabSell,
              icon: Store,
              count: merchantOwnedListings.length,
            },
            {
              id: "ledger",
              label: copy.tabLedger,
              icon: ScrollText,
              count: state.ledger.length,
            },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              ref={(el) => {
                tabRefs.current[item.id] = el;
              }}
              id={`${uid}-tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onClick={() => setTab(item.id)}
              onKeyDown={(e) => handleTabKeyDown(e, item.id)}
              className={`relative min-h-11 min-w-0 rounded-xl border px-2 py-2 font-mono text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer ${
                active
                  ? "border-emerald-500/80 bg-emerald-950/60 text-emerald-200 after:content-[''] after:absolute after:inset-x-2 after:bottom-0 after:border-b-2 after:border-emerald-400"
                  : "border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700"
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{item.label}</span>
              {item.count > 0 && (
                <span className="text-[10px] opacity-80 shrink-0 tabular-nums">
                  ({item.count})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: BROWSE (BUYER RETAIL + MERCHANT B2B/POS) */}
      <div
        role="tabpanel"
        id={`${uid}-panel-browse`}
        aria-labelledby={`${uid}-tab-browse`}
        hidden={tab !== "browse"}
      >
        {tab === "browse" && (
          <div className="space-y-3">
            <search aria-label="Marketplace Audience and Category Filters" className="space-y-2.5">
              {/* Buyer vs Merchant Audience Switcher */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                {(
                  [
                    {
                      id: "ALL" as const,
                      label: copy.audienceAll,
                      count: state.listings.length,
                      icon: ShoppingBag,
                      activeClass:
                        "border-emerald-500 bg-emerald-950/60 text-emerald-200",
                    },
                    {
                      id: "BUYER" as const,
                      label: copy.audienceBuyer,
                      count: buyerCount,
                      icon: Users,
                      activeClass:
                        "border-cyan-500 bg-cyan-950/60 text-cyan-200",
                    },
                    {
                      id: "MERCHANT" as const,
                      label: copy.audienceMerchant,
                      count: merchantCount,
                      icon: Store,
                      activeClass:
                        "border-amber-500 bg-amber-950/50 text-amber-200",
                    },
                  ]
                ).map((seg) => {
                  const SegIcon = seg.icon;
                  const isActive = audienceFilter === seg.id;
                  return (
                    <button
                      key={seg.id}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => {
                        setAudienceFilter(seg.id);
                        setCategoryFilter("ALL");
                      }}
                      className={`min-h-11 rounded-xl border px-3 py-2 font-mono text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer ${
                        isActive
                          ? `${seg.activeClass} border-b-2`
                          : "border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                        <SegIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{seg.label}</span>
                      </span>
                      <span className="rounded-md border border-slate-700/80 bg-slate-950/80 px-1.5 py-0.5 text-[10px] tabular-nums shrink-0">
                        {seg.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Category Filter Chips */}
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  aria-pressed={categoryFilter === "ALL"}
                  onClick={() => setCategoryFilter("ALL")}
                  className={`min-h-10 rounded-lg border px-2.5 font-mono text-[11px] cursor-pointer ${
                    categoryFilter === "ALL"
                      ? "border-emerald-500 border-b-2 bg-emerald-950/60 text-emerald-200"
                      : "border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700"
                  }`}
                >
                  {copy.allCategories}
                </button>
                {availableCategories.map((cat) => (
                  <button
                    key={cat.code}
                    type="button"
                    aria-pressed={categoryFilter === cat.code}
                    onClick={() => setCategoryFilter(cat.code)}
                    className={`min-h-10 rounded-lg border px-2.5 font-mono text-[11px] cursor-pointer ${
                      categoryFilter === cat.code
                        ? "border-emerald-500 border-b-2 bg-emerald-950/60 text-emerald-200"
                        : "border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700"
                    }`}
                  >
                    {getCategoryLabel(cat.code)}
                  </button>
                ))}
              </div>
            </search>

            {/* Product Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {visibleListings.map((item) => {
                const isMerchantItem = item.audience === "MERCHANT";
                const isOut = item.stockCount <= 0;
                const wholesaleUnitCost = item.wholesaleSpec
                  ? item.pricePi / Math.max(1, item.wholesaleSpec.unitCount)
                  : null;
                const projectedGross = item.wholesaleSpec
                  ? item.wholesaleSpec.suggestedRetailPi *
                    item.wholesaleSpec.unitCount
                  : null;

                return (
                  <article
                    key={item.id}
                    className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 ${
                      isMerchantItem
                        ? "border-amber-800/50 bg-slate-900"
                        : "border-slate-800 bg-slate-900"
                    }`}
                  >
                    <div className="space-y-2">
                      {/* Audience + Category + Trust Header */}
                      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] font-mono">
                        <div className="flex flex-wrap items-center gap-1 min-w-0">
                          <span
                            className={`rounded border px-1.5 py-0.5 font-bold shrink-0 ${
                              isMerchantItem
                                ? "border-amber-700/80 bg-amber-950/60 text-amber-200"
                                : "border-cyan-800/80 bg-cyan-950/60 text-cyan-200"
                            }`}
                          >
                            {isMerchantItem ? copy.badgeMerchant : copy.badgeBuyer}
                          </span>
                          {item.wholesaleSpec && (
                            <span className="rounded border border-emerald-700/70 bg-emerald-950/60 px-1.5 py-0.5 font-bold text-emerald-300 shrink-0">
                              {copy.badgeWholesale}
                            </span>
                          )}
                          <span className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-slate-300 truncate">
                            {getCategoryLabel(item.category)}
                          </span>
                        </div>
                        <span className="text-emerald-300 inline-flex items-center gap-0.5 shrink-0">
                          <ShieldCheck className="w-3 h-3" aria-hidden="true" /> TS{" "}
                          {item.sellerTrustScore}
                        </span>
                      </div>

                      <h3 className="text-sm font-semibold text-slate-100 leading-snug">
                        {item.title}
                      </h3>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        {item.description}
                      </p>

                      {/* Wholesale Margin Preview Box for Merchant Restock Bundles */}
                      {item.wholesaleSpec &&
                        wholesaleUnitCost !== null &&
                        projectedGross !== null && (
                          <div className="rounded-xl border border-amber-800/50 bg-slate-950 px-2.5 py-2 font-mono text-[10px] text-amber-200 space-y-0.5">
                            <div className="flex flex-wrap items-center justify-between gap-1">
                              <span>
                                {item.wholesaleSpec.unitCount} ×{" "}
                                {item.wholesaleSpec.unitLabel} ({wholesaleUnitCost.toFixed(2)} π/u)
                              </span>
                              <span className="text-emerald-300 font-bold">
                                Est. Retail: {projectedGross.toFixed(2)} π
                              </span>
                            </div>
                          </div>
                        )}

                      {/* Seller Metadata + Stock Count */}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-slate-400">
                        <span>{item.sellerHandle}</span>
                        <span className="inline-flex items-center gap-0.5 text-amber-300">
                          <Star className="w-3 h-3 fill-amber-300" aria-hidden="true" />
                          {item.sellerRating.toFixed(1)} ({item.sellerReviewCount})
                        </span>
                        <span className="inline-flex items-center gap-0.5">
                          <Clock className="w-3 h-3" aria-hidden="true" /> {item.slaHours}h SLA
                        </span>
                        <span
                          className={`inline-flex items-center gap-0.5 ${
                            isOut ? "text-rose-300 font-bold" : "text-cyan-300"
                          }`}
                        >
                          <Package className="w-3 h-3" aria-hidden="true" />
                          {isOut
                            ? copy.outOfStock
                            : `${copy.stockLeft}: ${item.stockCount} · ${item.unitLabel}`}
                        </span>
                      </div>
                    </div>

                    {/* Price & Buy / Procure CTA */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
                      <div className="min-w-0">
                        <span className="font-mono text-base font-bold text-emerald-300 tabular-nums block">
                          {item.pricePi.toFixed(2)} π
                        </span>
                        <span className="font-mono text-[10px] text-slate-400 block truncate">
                          {item.unitLabel}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={isOut || state.buyerBalancePi < item.pricePi}
                        onClick={() => handleBuy(item.id)}
                        className={`min-h-11 rounded-xl disabled:opacity-40 text-slate-950 font-mono text-[11px] font-bold px-3 inline-flex items-center gap-1.5 cursor-pointer ${
                          isMerchantItem
                            ? "bg-amber-400 hover:bg-amber-300"
                            : "bg-emerald-500 hover:bg-emerald-400"
                        }`}
                      >
                        <Wallet className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {isOut
                            ? copy.outOfStock
                            : isMerchantItem
                            ? copy.procureBtn
                            : copy.buyBtn}
                        </span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* TAB 2: ORDERS, ESCROW LIFECYCLE & WHOLESALE UNBUNDLING */}
      <div
        role="tabpanel"
        id={`${uid}-panel-orders`}
        aria-labelledby={`${uid}-tab-orders`}
        hidden={tab !== "orders"}
      >
        {tab === "orders" && (
          <div className="space-y-3">
            {state.orders.length > 0 && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleFastForward48h}
                  className="min-h-11 rounded-xl border border-cyan-700/70 bg-cyan-950/40 text-cyan-200 font-mono text-xs font-semibold px-3 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FastForward className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{copy.fastForwardBtn}</span>
                </button>
              </div>
            )}

            {state.orders.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center text-xs text-slate-400">
                {copy.emptyOrders}
              </div>
            ) : (
              state.orders.map((order) => {
                const chatDraft = chatDrafts[order.orderId] ?? "";
                const revDraft = reviewDrafts[order.orderId] ?? {
                  rating: 5,
                  comment: "",
                };
                const restockPriceVal =
                  restockPrices[order.orderId] ??
                  String(order.wholesaleSpec?.suggestedRetailPi ?? "5.5");
                const chatInputId = `${uid}-chat-${order.orderId}`;
                const ratingSelectId = `${uid}-rating-${order.orderId}`;
                const reviewInputId = `${uid}-review-${order.orderId}`;
                const restockInputId = `${uid}-restock-${order.orderId}`;

                return (
                  <article
                    key={order.orderId}
                    className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-cyan-300">
                          <span>
                            {order.orderId} · {order.pricePi.toFixed(2)} π
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                              order.audience === "MERCHANT"
                                ? "border-amber-700/80 bg-amber-950/60 text-amber-200"
                                : "border-cyan-800/80 bg-cyan-950/60 text-cyan-200"
                            }`}
                          >
                            {order.audience === "MERCHANT"
                              ? copy.badgeMerchant
                              : copy.badgeBuyer}
                          </span>
                        </div>
                        <h3 className="text-sm font-semibold text-slate-100 mt-0.5">
                          {order.listingTitle}
                        </h3>
                        {order.taxJurisdictionCode &&
                          order.taxJurisdictionCode !== "UNSPECIFIED" && (
                            <p className="font-mono text-[10px] text-amber-200 mt-0.5">
                              {order.taxAuthorityLabel}:{" "}
                              {(order.countryTaxPi ?? 0).toFixed(2)} π (
                              {((order.countryTaxBps ?? 0) / 100).toFixed(1)}% ·{" "}
                              {order.taxNexusRule}) · Levy:{" "}
                              {order.levyPi.toFixed(2)} π (
                              {((order.protocolLevyBps ?? 150) / 100).toFixed(2)}%)
                            </p>
                          )}
                      </div>
                      <span
                        className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold ${statusBadgeClass(
                          order.status
                        )}`}
                      >
                        {order.status}
                      </span>
                    </div>

                    {/* Lifecycle Action Buttons */}
                    <div className="flex flex-wrap gap-2">
                      {order.status === "LOCKED" && (
                        <button
                          type="button"
                          onClick={() => handleDeliver(order.orderId)}
                          className="min-h-11 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-mono text-[11px] font-bold px-3 cursor-pointer"
                        >
                          {copy.markDeliveredBtn} ({copy.roleSeller})
                        </button>
                      )}

                      {order.status === "DELIVERED" && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleRelease(order.orderId)}
                            className="min-h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-mono text-[11px] font-bold px-3 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{copy.confirmReleaseBtn}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDispute(order.orderId)}
                            className="min-h-11 rounded-xl border border-rose-700/70 bg-rose-950/40 text-rose-200 font-mono text-[11px] font-bold px-3 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Gavel className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{copy.openDisputeBtn}</span>
                          </button>
                        </>
                      )}

                      {order.status === "DISPUTED" && (
                        <div className="w-full space-y-2 rounded-xl border border-rose-800/60 bg-rose-950/25 p-3">
                          <div className="font-mono text-[10px] text-rose-200 flex items-center gap-1.5">
                            <Scale className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>5-Elder VRF: {order.elderPanel.join(", ")}</span>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => handleElderVerdict(order.orderId, "BUYER")}
                              className="min-h-11 rounded-lg bg-violet-500 text-slate-950 font-mono text-[11px] font-bold px-3 cursor-pointer"
                            >
                              {copy.elderBuyerBtn}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleElderVerdict(order.orderId, "SELLER")}
                              className="min-h-11 rounded-lg bg-emerald-500 text-slate-950 font-mono text-[11px] font-bold px-3 cursor-pointer"
                            >
                              {copy.elderSellerBtn}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Merchant B2B Wholesale -> Retail Storefront Unbundling Card */}
                    {order.wholesaleSpec && order.status === "RELEASED" && (
                      <div className="rounded-xl border border-amber-700/70 bg-amber-950/25 p-3 space-y-2">
                        <div className="font-mono text-[11px] font-bold text-amber-200 flex items-center gap-1.5">
                          <Store className="w-3.5 h-3.5 shrink-0 text-amber-300" aria-hidden="true" />
                          <span>{copy.restockHeading}</span>
                        </div>
                        <p className="text-xs text-slate-300">
                          {order.wholesaleSpec.retailTitle} ·{" "}
                          <span className="font-mono text-emerald-300">
                            {order.wholesaleSpec.unitCount} × {order.wholesaleSpec.unitLabel}
                          </span>
                        </p>
                        {order.restockedListingId ? (
                          <div className="font-mono text-xs text-emerald-300 flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              {copy.restockedDone} ({order.restockedListingId})
                            </span>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-end gap-2">
                            <div className="flex-1 min-w-[150px] space-y-1">
                              <label
                                htmlFor={restockInputId}
                                className="block font-mono text-[10px] text-slate-300"
                              >
                                {copy.restockRetailPriceLabel}
                              </label>
                              <input
                                id={restockInputId}
                                name="retailPricePi"
                                type="number"
                                min="0.1"
                                step="0.1"
                                value={restockPriceVal}
                                onChange={(e) =>
                                  setRestockPrices((prev) => ({
                                    ...prev,
                                    [order.orderId]: e.target.value,
                                  }))
                                }
                                className="w-full min-h-11 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs font-mono text-slate-100"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => handleWholesaleRestock(order)}
                              className="min-h-11 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-mono text-[11px] font-bold px-3 inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Package className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>{copy.restockBtn}</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Order-Scoped Chat */}
                    <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2">
                      <div className="font-mono text-[10px] text-slate-400 uppercase flex items-center gap-1.5">
                        <MessageSquare className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
                        <span>
                          {copy.chatLabel} ({role})
                        </span>
                      </div>
                      {order.messages.length > 0 && (
                        <div className="space-y-1.5 max-h-32 overflow-y-auto">
                          {order.messages.map((m) => (
                            <div
                              key={m.id}
                              className="rounded-lg bg-slate-900 border border-slate-800 px-2.5 py-1.5 text-xs"
                            >
                              <span className="font-mono text-[10px] text-emerald-300 me-1.5">
                                {m.senderRole}:
                              </span>
                              <span className="text-slate-200">{m.body}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {role === "ELDER" ? (
                        <p className="text-[11px] font-mono text-amber-300">
                          {copy.elderReadOnlyHint}
                        </p>
                      ) : (
                        <div className="flex items-end gap-2">
                          <div className="flex-1 min-w-0">
                            <label htmlFor={chatInputId} className="sr-only">
                              {copy.chatLabel}
                            </label>
                            <input
                              id={chatInputId}
                              name="orderMessage"
                              type="text"
                              value={chatDraft}
                              onChange={(e) =>
                                setChatDrafts((prev) => ({
                                  ...prev,
                                  [order.orderId]: e.target.value,
                                }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                                  e.preventDefault();
                                  handleSendMessage(order.orderId);
                                }
                              }}
                              placeholder={copy.chatPlaceholder}
                              className="w-full min-h-11 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs text-slate-100"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => handleSendMessage(order.orderId)}
                            className="min-h-11 min-w-11 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 inline-flex items-center justify-center cursor-pointer"
                            aria-label={copy.chatLabel}
                          >
                            <Send className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Verified Post-Escrow Review */}
                    <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2">
                      <div className="font-mono text-[10px] uppercase text-slate-400">
                        {copy.reviewHeading}
                      </div>
                      {order.review ? (
                        <div className="text-xs text-emerald-300 flex items-center gap-1.5">
                          <Star
                            className="w-3.5 h-3.5 fill-amber-300 text-amber-300"
                            aria-hidden="true"
                          />
                          <span>
                            {order.review.rating}/5 ·{" "}
                            {order.review.comment || "Verified purchase"}
                          </span>
                        </div>
                      ) : order.status !== "RELEASED" ? (
                        <p className="text-[11px] text-slate-400">
                          {copy.reviewLockedHint}
                        </p>
                      ) : (
                        <div className="flex flex-wrap items-end gap-2">
                          <div>
                            <label
                              htmlFor={ratingSelectId}
                              className="block font-mono text-[10px] text-slate-400 mb-1"
                            >
                              {copy.reviewRatingLabel}
                            </label>
                            <select
                              id={ratingSelectId}
                              name="rating"
                              value={revDraft.rating}
                              onChange={(e) =>
                                setReviewDrafts((prev) => ({
                                  ...prev,
                                  [order.orderId]: {
                                    ...revDraft,
                                    rating: Number(e.target.value),
                                  },
                                }))
                              }
                              className="min-h-11 rounded-lg border border-slate-700 bg-slate-900 px-2 text-xs text-slate-100"
                            >
                              {[5, 4, 3, 2, 1].map((n) => (
                                <option key={n} value={n}>
                                  {n} ★
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="flex-1 min-w-[140px]">
                            <label
                              htmlFor={reviewInputId}
                              className="block font-mono text-[10px] text-slate-400 mb-1"
                            >
                              {copy.reviewCommentLabel}
                            </label>
                            <input
                              id={reviewInputId}
                              name="comment"
                              type="text"
                              value={revDraft.comment}
                              onChange={(e) =>
                                setReviewDrafts((prev) => ({
                                  ...prev,
                                  [order.orderId]: {
                                    ...revDraft,
                                    comment: e.target.value,
                                  },
                                }))
                              }
                              placeholder="Verified feedback…"
                              className="w-full min-h-11 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs text-slate-100"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => handleReviewSubmit(order.orderId)}
                            className="min-h-11 rounded-lg bg-amber-500 text-slate-950 font-mono text-[11px] font-bold px-3 cursor-pointer"
                          >
                            {copy.submitReviewBtn}
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* TAB 3: MERCHANT STUDIO (QUICK TEMPLATES, LISTING FORM & INVENTORY) */}
      <div
        role="tabpanel"
        id={`${uid}-panel-sell`}
        aria-labelledby={`${uid}-tab-sell`}
        hidden={tab !== "sell"}
      >
        {tab === "sell" && (
          <div className="space-y-4">
            {/* 1-Tap Quick-Fill Merchant Templates */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-2.5">
              <div className="font-mono text-xs font-bold uppercase text-cyan-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{copy.templatesHeading}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {MERCHANT_STUDIO_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplate(tpl)}
                    className="min-h-12 rounded-xl border border-slate-800 bg-slate-950 hover:border-emerald-700 px-3 py-2 text-start flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <span
                        className={`inline-block font-mono text-[10px] font-bold ${
                          tpl.audience === "MERCHANT"
                            ? "text-amber-300"
                            : "text-cyan-300"
                        }`}
                      >
                        {tpl.label}
                      </span>
                      <span className="block text-xs font-semibold text-slate-100 truncate">
                        {tpl.title}
                      </span>
                    </div>
                    <span className="font-mono text-xs font-bold text-emerald-300 shrink-0 tabular-nums">
                      {tpl.pricePi.toFixed(1)} π
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Accessible Merchant Listing Publish Form */}
            <form
              onSubmit={handlePublish}
              aria-labelledby={`${uid}-publish-heading`}
              className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3.5"
            >
              <h2
                id={`${uid}-publish-heading`}
                className="font-mono text-xs font-bold uppercase text-emerald-300"
              >
                {copy.publishTitle}
              </h2>

              {/* Audience Radio Group (2 exclusive options -> Fieldset + Radios) */}
              <fieldset className="space-y-1.5">
                <legend className="font-mono text-[11px] font-semibold text-slate-300">
                  {copy.fieldAudienceLegend}
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  {(
                    [
                      { id: "BUYER" as const, label: copy.audienceBuyer },
                      { id: "MERCHANT" as const, label: copy.audienceMerchant },
                    ]
                  ).map((opt) => {
                    const radioId = `${uid}-aud-${opt.id}`;
                    const checked = newAudience === opt.id;
                    return (
                      <div
                        key={opt.id}
                        className={`min-h-11 rounded-xl border px-3 py-2 flex items-center gap-2 ${
                          checked
                            ? "border-emerald-500 bg-emerald-950/40 text-emerald-200"
                            : "border-slate-800 bg-slate-950 text-slate-300"
                        }`}
                      >
                        <input
                          id={radioId}
                          type="radio"
                          name="audience"
                          value={opt.id}
                          checked={checked}
                          onChange={() => {
                            setNewAudience(opt.id);
                            if (opt.id === "BUYER") {
                              setNewWholesaleSpec(undefined);
                            }
                          }}
                          className="accent-emerald-400 w-4 h-4 shrink-0"
                        />
                        <label
                          htmlFor={radioId}
                          className="font-mono text-xs font-semibold cursor-pointer flex-1"
                        >
                          {opt.label}
                        </label>
                      </div>
                    );
                  })}
                </div>
              </fieldset>

              <div className="space-y-1">
                <label
                  htmlFor={`${uid}-category`}
                  className="block font-mono text-[11px] text-slate-300"
                >
                  {copy.fieldCategoryLabel}
                </label>
                <select
                  id={`${uid}-category`}
                  name="category"
                  value={newCategory}
                  onChange={(e) =>
                    setNewCategory(e.target.value as MarketplaceCategory)
                  }
                  className="w-full min-h-11 rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs text-slate-100"
                >
                  {MARKETPLACE_CATEGORIES.map((cat) => (
                    <option key={cat.code} value={cat.code}>
                      {getCategoryLabel(cat.code)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor={`${uid}-title`}
                  className="block font-mono text-[11px] text-slate-300"
                >
                  {copy.fieldTitleLabel} *
                </label>
                <input
                  id={`${uid}-title`}
                  name="title"
                  type="text"
                  minLength={3}
                  maxLength={80}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Handmade Leather Cardholder"
                  className="w-full min-h-11 rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs text-slate-100"
                  required
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor={`${uid}-desc`}
                  className="block font-mono text-[11px] text-slate-300"
                >
                  {copy.fieldDescLabel} *
                </label>
                <textarea
                  id={`${uid}-desc`}
                  name="description"
                  rows={2}
                  minLength={6}
                  maxLength={180}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Fulfillment SLA, QR dispatch seal, and item specs…"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs text-slate-100"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label
                    htmlFor={`${uid}-price`}
                    className="block font-mono text-[11px] text-slate-300"
                  >
                    {copy.fieldPriceLabel} *
                  </label>
                  <input
                    id={`${uid}-price`}
                    name="pricePi"
                    type="number"
                    min="0.1"
                    step="0.1"
                    aria-describedby={`${uid}-price-hint`}
                    value={newPrice}
                    onChange={(e) => setNewPrice(e.target.value)}
                    className="w-full min-h-11 rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs text-slate-100 font-mono"
                    required
                  />
                  <span
                    id={`${uid}-price-hint`}
                    className="block font-mono text-[10px] text-slate-400 tabular-nums"
                  >
                    Net: {previewSplit.sellerNetPi.toFixed(2)} π · Levy:{" "}
                    {previewSplit.levyPi.toFixed(2)} π
                  </span>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor={`${uid}-stock`}
                    className="block font-mono text-[11px] text-slate-300"
                  >
                    {copy.fieldStockLabel} *
                  </label>
                  <input
                    id={`${uid}-stock`}
                    name="stockCount"
                    type="number"
                    min="1"
                    max="500"
                    step="1"
                    value={newStock}
                    onChange={(e) => setNewStock(e.target.value)}
                    className="w-full min-h-11 rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs text-slate-100 font-mono"
                    required
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor={`${uid}-unit`}
                    className="block font-mono text-[11px] text-slate-300"
                  >
                    {copy.fieldUnitLabel}
                  </label>
                  <input
                    id={`${uid}-unit`}
                    name="unitLabel"
                    type="text"
                    maxLength={32}
                    value={newUnit}
                    onChange={(e) => setNewUnit(e.target.value)}
                    placeholder="1 unit / case of 6"
                    className="w-full min-h-11 rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs text-slate-100 font-mono"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full min-h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-mono text-xs font-bold uppercase cursor-pointer"
              >
                {copy.publishBtn}
              </button>
            </form>

            {/* Merchant Storefront Inventory Panel */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-mono text-xs font-bold uppercase text-amber-300 flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{copy.inventoryHeading}</span>
                </h3>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {merchantOwnedListings.length} SKU
                </span>
              </div>

              {merchantOwnedListings.length === 0 ? (
                <p className="text-xs text-slate-400">{copy.inventoryEmpty}</p>
              ) : (
                <div className="space-y-2">
                  {merchantOwnedListings.map((sku) => (
                    <div
                      key={sku.id}
                      className="rounded-xl border border-slate-800 bg-slate-950 p-3 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                          <span className="text-emerald-300 font-bold">{sku.id}</span>
                          <span className="rounded border border-slate-700 px-1.5 py-0.5 text-slate-300">
                            {sku.audience === "MERCHANT"
                              ? copy.badgeMerchant
                              : copy.badgeBuyer}
                          </span>
                          {sku.unitCostPi !== undefined && (
                            <span className="text-amber-300">
                              Cost {sku.unitCostPi.toFixed(2)} π/u → Retail{" "}
                              {sku.pricePi.toFixed(2)} π
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-semibold text-slate-100 truncate">
                          {sku.title}
                        </div>
                        <div className="font-mono text-[11px] text-cyan-300 tabular-nums">
                          {copy.stockLeft}: {sku.stockCount} ({sku.unitLabel}) ·{" "}
                          {sku.pricePi.toFixed(2)} π
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleReplenishOwned(sku.id)}
                        className="min-h-10 rounded-lg border border-emerald-700/70 bg-emerald-950/50 hover:bg-emerald-900/50 text-emerald-200 font-mono text-[11px] font-semibold px-2.5 inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{copy.addStockBtn}</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* TAB 4: VIRTUAL PI HORIZON LEDGER */}
      <div
        role="tabpanel"
        id={`${uid}-panel-ledger`}
        aria-labelledby={`${uid}-tab-ledger`}
        hidden={tab !== "ledger"}
      >
        {tab === "ledger" && (
          <div className="space-y-2">
            {state.ledger.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center text-xs text-slate-400">
                {copy.emptyLedger}
              </div>
            ) : (
              state.ledger.map((tx) => {
                const isOpen = expandedTx === tx.txid;
                return (
                  <div
                    key={tx.txid}
                    className="rounded-xl border border-slate-800 bg-slate-900 p-3 font-mono text-[11px] space-y-1.5"
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setExpandedTx(isOpen ? null : tx.txid)}
                      className="w-full min-h-9 text-start flex flex-wrap items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="text-emerald-300 font-bold">{tx.kind}</span>
                      <span className="text-slate-300 tabular-nums">
                        #{tx.ledgerSeq} · {tx.amountPi.toFixed(2)} π
                      </span>
                    </button>
                    <div className="text-[10px] text-slate-400 break-all">
                      TX: {tx.txid.slice(0, 20)}… · MEMO: {tx.memo}
                    </div>
                    {isOpen && (
                      <pre className="rounded-lg bg-slate-950 border border-slate-800 p-2 text-[10px] text-cyan-200 overflow-x-auto">
                        {JSON.stringify(tx.payload, null, 2)}
                      </pre>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}
