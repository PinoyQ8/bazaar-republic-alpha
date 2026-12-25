// Location: components/academy/VirtualMarketplaceLab.tsx
// Interactive Web3 Virtual Marketplace Lab for Bazaar Academy.
// Mirrors the full Mainnet Bazaar Republic trade lifecycle with 100 virtual Test-Pi,
// zero real Pi, zero DB mutations, Global 6 + RTL support, and 384px mobile-first UX.

"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  FastForward,
  Gavel,
  Lock,
  MessageSquare,
  RotateCcw,
  Scale,
  ScrollText,
  Send,
  ShieldCheck,
  ShoppingBag,
  Star,
  Store,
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
  createInitialVirtualMarketState,
  ESCROW_INSPECTION_HOURS,
  lockVirtualEscrowOrder,
  markVirtualOrderDelivered,
  openVirtualDispute,
  postVirtualOrderMessage,
  publishVirtualListing,
  releaseVirtualOrder,
  resolveVirtualDisputeByElders,
  submitVirtualVerifiedReview,
  type VirtualMarketState,
  type VirtualOrder,
  type VirtualRole,
} from "@/lib/academy/virtualMarketEngine";

type MarketTab = "browse" | "orders" | "sell" | "ledger";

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
  allCategories: string;
  buyBtn: string;
  markDeliveredBtn: string;
  confirmReleaseBtn: string;
  fastForwardBtn: string;
  openDisputeBtn: string;
  elderBuyerBtn: string;
  elderSellerBtn: string;
  chatPlaceholder: string;
  elderReadOnlyHint: string;
  reviewHeading: string;
  reviewLockedHint: string;
  submitReviewBtn: string;
  publishTitle: string;
  publishBtn: string;
  emptyOrders: string;
  emptyLedger: string;
}

const LAB_COPY: Record<LocaleCode, LabCopy> = {
  en: {
    back: "Back to Academy",
    eyebrow: "Bazaar Academy · Web3 Simulation",
    title: "Virtual Marketplace Lab",
    subtitle:
      "Practice the complete Bazaar Republic trade lifecycle — 3-phase escrow lock, SoloHost delivery, 48h auto-release, 5-Elder dispute court, chat, and verified reviews.",
    sandboxPill: "100 TEST-PI · ZERO REAL PI",
    resetBtn: "Reset Lab",
    walletLabel: "Virtual Wallet",
    vaultLabel: "Escrow Vault",
    sellerLabel: "Seller Net",
    levyLabel: "1.5% Levy",
    roleLabel: "Active Perspective",
    roleBuyer: "Buyer",
    roleSeller: "Seller",
    roleElder: "5-Elder Jury",
    tabBrowse: "Browse",
    tabOrders: "Orders",
    tabSell: "Sell",
    tabLedger: "Ledger",
    allCategories: "All",
    buyBtn: "Buy · 48h Escrow",
    markDeliveredBtn: "Mark Delivered",
    confirmReleaseBtn: "Confirm & Release Pi",
    fastForwardBtn: "+48h Auto-Release",
    openDisputeBtn: "Raise Dispute",
    elderBuyerBtn: "4/5 Refund Buyer",
    elderSellerBtn: "4/5 Pay Seller",
    chatPlaceholder: "Message counterparty…",
    elderReadOnlyHint: "5-Elder Jury has read-only access to dispute evidence chat.",
    reviewHeading: "Verified Post-Escrow Review",
    reviewLockedHint: "Unlocks strictly after escrow reaches RELEASED.",
    submitReviewBtn: "Submit Verified Review",
    publishTitle: "Publish Virtual Seller Listing",
    publishBtn: "Publish to Lab",
    emptyOrders: "No virtual orders yet. Buy any item from Browse to start a 48h escrow.",
    emptyLedger: "Simulated Pi Horizon events appear here after your first action.",
  },
  tl: {
    back: "Bumalik sa Academy",
    eyebrow: "Bazaar Academy · Web3 Simulasyon",
    title: "Virtual Marketplace Lab",
    subtitle:
      "Sanayin ang buong proseso ng kalakalan — 3-phase escrow lock, delivery ng Seller, 48h auto-release, 5-Elder dispute, chat, at verified review.",
    sandboxPill: "100 TEST-PI · WALANG TOTOONG PI",
    resetBtn: "I-reset",
    walletLabel: "Virtual Wallet",
    vaultLabel: "Escrow Vault",
    sellerLabel: "Kita ng Seller",
    levyLabel: "1.5% Levy",
    roleLabel: "Aktibong Papel",
    roleBuyer: "Buyer",
    roleSeller: "Seller",
    roleElder: "5-Elder Jury",
    tabBrowse: "Hanap",
    tabOrders: "Orders",
    tabSell: "Magbenta",
    tabLedger: "Ledger",
    allCategories: "Lahat",
    buyBtn: "Bumili · 48h Escrow",
    markDeliveredBtn: "I-mark Delivered",
    confirmReleaseBtn: "Kumpirmahin & I-release",
    fastForwardBtn: "+48h Auto-Release",
    openDisputeBtn: "Mag-dispute",
    elderBuyerBtn: "4/5 Refund Buyer",
    elderSellerBtn: "4/5 Bayad Seller",
    chatPlaceholder: "Mag-message sa katransaksyon…",
    elderReadOnlyHint: "Read-only ang 5-Elder Jury sa order chat.",
    reviewHeading: "Verified Post-Escrow Review",
    reviewLockedHint: "Magbubukas lamang kapag RELEASED na ang escrow.",
    submitReviewBtn: "Ipasa ang Review",
    publishTitle: "Gumawa ng Virtual Listing",
    publishBtn: "I-publish sa Lab",
    emptyOrders: "Wala pang order. Bumili sa Hanap tab para magsimula.",
    emptyLedger: "Dito lalabas ang virtual Pi Horizon events.",
  },
  ar: {
    back: "العودة إلى الأكاديمية",
    eyebrow: "أكاديمية بازار · محاكاة Web3",
    title: "مختبر السوق الافتراضي",
    subtitle:
      "جرّب دورة التجارة الكاملة في بازار ريبابليك: قفل الضمان 48 ساعة، التسليم، الإفراج التلقائي، تحكيم الشيوخ الخمسة، المحادثة، والتقييم الموثّق.",
    sandboxPill: "100 باي تجريبي · بدون باي حقيقي",
    resetBtn: "إعادة الضبط",
    walletLabel: "المحفظة الافتراضية",
    vaultLabel: "خزنة الضمان",
    sellerLabel: "صافي البائع",
    levyLabel: "رسوم 1.5%",
    roleLabel: "الدور النشط",
    roleBuyer: "مشتري",
    roleSeller: "بائع",
    roleElder: "هيئة 5 شيوخ",
    tabBrowse: "تصفّح",
    tabOrders: "الطلبات",
    tabSell: "بيع",
    tabLedger: "السجل",
    allCategories: "الكل",
    buyBtn: "شراء · ضمان 48 س",
    markDeliveredBtn: "تأكيد التسليم",
    confirmReleaseBtn: "تأكيد وإفراج Pi",
    fastForwardBtn: "+48 س إفراج تلقائي",
    openDisputeBtn: "فتح نزاع",
    elderBuyerBtn: "4/5 استرداد للمشتري",
    elderSellerBtn: "4/5 دفع للبائع",
    chatPlaceholder: "راسل الطرف الآخر…",
    elderReadOnlyHint: "هيئة الشيوخ الخمسة تملك صلاحية القراءة فقط للمحادثة.",
    reviewHeading: "تقييم موثّق بعد الضمان",
    reviewLockedHint: "يُفتح فقط بعد اكتمال الضمان (RELEASED).",
    submitReviewBtn: "إرسال التقييم",
    publishTitle: "نشر إعلان بائع افتراضي",
    publishBtn: "نشر في المختبر",
    emptyOrders: "لا توجد طلبات بعد. اشترِ أي منتج من التصفّح للبدء.",
    emptyLedger: "تظهر أحداث سجل Pi Horizon الافتراضي هنا.",
  },
  es: {
    back: "Volver a Academia",
    eyebrow: "Academia Bazaar · Simulación Web3",
    title: "Laboratorio de Mercado Virtual",
    subtitle:
      "Practica el ciclo real de Bazaar Republic: escrow de 48h, entrega, liberación automática, disputa ante 5 Ancianos, chat y reseñas verificadas.",
    sandboxPill: "100 TEST-PI · CERO PI REAL",
    resetBtn: "Reiniciar",
    walletLabel: "Billetera Virtual",
    vaultLabel: "Bóveda Escrow",
    sellerLabel: "Neto Vendedor",
    levyLabel: "Comisión 1.5%",
    roleLabel: "Perspectiva Activa",
    roleBuyer: "Comprador",
    roleSeller: "Vendedor",
    roleElder: "Jurado 5 Anc.",
    tabBrowse: "Explorar",
    tabOrders: "Órdenes",
    tabSell: "Vender",
    tabLedger: "Registro",
    allCategories: "Todo",
    buyBtn: "Comprar · Escrow 48h",
    markDeliveredBtn: "Marcar Entregado",
    confirmReleaseBtn: "Confirmar y Liberar",
    fastForwardBtn: "+48h Auto-Liberar",
    openDisputeBtn: "Abrir Disputa",
    elderBuyerBtn: "4/5 Reembolso",
    elderSellerBtn: "4/5 Pagar Vendedor",
    chatPlaceholder: "Escribe un mensaje…",
    elderReadOnlyHint: "El jurado de 5 Ancianos tiene acceso de solo lectura.",
    reviewHeading: "Reseña Verificada Post-Escrow",
    reviewLockedHint: "Se desbloquea solo cuando el escrow está RELEASED.",
    submitReviewBtn: "Enviar Reseña",
    publishTitle: "Publicar Listado Virtual",
    publishBtn: "Publicar",
    emptyOrders: "Sin órdenes virtuales. Compra un artículo en Explorar.",
    emptyLedger: "Los eventos simulados de Pi Horizon aparecerán aquí.",
  },
  id: {
    back: "Kembali ke Akademi",
    eyebrow: "Akademi Bazaar · Simulasi Web3",
    title: "Lab Marketplace Virtual",
    subtitle:
      "Latihan alur transaksi penuh Bazaar Republic: escrow 48 jam, pengiriman SoloHost, rilis otomatis, sengketa 5 Tetua, chat, dan ulasan terverifikasi.",
    sandboxPill: "100 TEST-PI · TANPA PI ASLI",
    resetBtn: "Reset Lab",
    walletLabel: "Dompet Virtual",
    vaultLabel: "Brankas Escrow",
    sellerLabel: "Bersih Penjual",
    levyLabel: "Biaya 1.5%",
    roleLabel: "Peran Aktif",
    roleBuyer: "Pembeli",
    roleSeller: "Penjual",
    roleElder: "5 Tetua",
    tabBrowse: "Jelajah",
    tabOrders: "Pesanan",
    tabSell: "Jual",
    tabLedger: "Buku Besar",
    allCategories: "Semua",
    buyBtn: "Beli · Escrow 48j",
    markDeliveredBtn: "Tandai Terkirim",
    confirmReleaseBtn: "Konfirmasi & Rilis",
    fastForwardBtn: "+48j Rilis Otomatis",
    openDisputeBtn: "Ajukan Sengketa",
    elderBuyerBtn: "4/5 Refund Pembeli",
    elderSellerBtn: "4/5 Bayar Penjual",
    chatPlaceholder: "Kirim pesan pesanan…",
    elderReadOnlyHint: "Juri 5 Tetua hanya memiliki akses baca pada chat.",
    reviewHeading: "Ulasan Terverifikasi",
    reviewLockedHint: "Terbuka hanya setelah escrow berstatus RELEASED.",
    submitReviewBtn: "Kirim Ulasan",
    publishTitle: "Buat Daftar Jual Virtual",
    publishBtn: "Terbitkan",
    emptyOrders: "Belum ada pesanan. Beli barang dari tab Jelajah.",
    emptyLedger: "Event Pi Horizon virtual akan muncul di sini.",
  },
  zh: {
    back: "返回学院",
    eyebrow: "Bazaar 学院 · Web3 模拟",
    title: "虚拟市场实验室",
    subtitle:
      "完整演练 Bazaar Republic 真实交易流程：三阶段托管锁定、SoloHost 发货、48 小时自动放款、五长老仲裁、订单聊天与已验证评价。",
    sandboxPill: "100 测试币 · 零真实 PI",
    resetBtn: "重置实验",
    walletLabel: "虚拟钱包",
    vaultLabel: "托管金库",
    sellerLabel: "卖家实得",
    levyLabel: "1.5% 税费",
    roleLabel: "当前视角",
    roleBuyer: "买家",
    roleSeller: "卖家",
    roleElder: "五长老陪审",
    tabBrowse: "浏览",
    tabOrders: "订单",
    tabSell: "发布",
    tabLedger: "账本",
    allCategories: "全部",
    buyBtn: "购买 · 48h 托管",
    markDeliveredBtn: "标记已发货",
    confirmReleaseBtn: "确认并放款",
    fastForwardBtn: "+48h 自动放款",
    openDisputeBtn: "发起仲裁",
    elderBuyerBtn: "4/5 退回买家",
    elderSellerBtn: "4/5 付给卖家",
    chatPlaceholder: "向交易对方发送消息…",
    elderReadOnlyHint: "五长老陪审团对聊天记录仅限只读查看。",
    reviewHeading: "托管完成后已验证评价",
    reviewLockedHint: "仅在订单状态变为 RELEASED 后解锁。",
    submitReviewBtn: "提交评价",
    publishTitle: "发布虚拟卖家商品",
    publishBtn: "发布到实验室",
    emptyOrders: "暂无虚拟订单，请先在“浏览”中下单体验。",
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

  const [state, setState] = useState<VirtualMarketState>(() =>
    createInitialVirtualMarketState()
  );
  const [role, setRole] = useState<VirtualRole>("BUYER");
  const [tab, setTab] = useState<MarketTab>("browse");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [toast, setToast] = useState<string | null>(null);
  const [expandedTx, setExpandedTx] = useState<string | null>(null);

  // Per-order draft inputs
  const [chatDrafts, setChatDrafts] = useState<Record<string, string>>({});
  const [reviewDrafts, setReviewDrafts] = useState<
    Record<string, { rating: number; comment: string }>
  >({});

  // Seller listing form
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newCategory, setNewCategory] =
    useState<MarketplaceCategory>("LOCAL_RETAIL");
  const [newPrice, setNewPrice] = useState("9.5");

  const flash = (msg: string) => setToast(msg);

  const availableCategories = useMemo(() => {
    const codes = new Set(state.listings.map((l) => l.category));
    return MARKETPLACE_CATEGORIES.filter((c) => codes.has(c.code));
  }, [state.listings]);

  const visibleListings = useMemo(() => {
    if (categoryFilter === "ALL") return state.listings;
    return state.listings.filter((l) => l.category === categoryFilter);
  }, [state.listings, categoryFilter]);

  const handleBuy = (listingId: string) => {
    const res = lockVirtualEscrowOrder(state, listingId);
    setState(res.state);
    if (res.ok) {
      setTab("orders");
      flash("Phase 1–3 Complete: Test-Pi locked in 48h Escrow Vault.");
    } else {
      flash(res.error || "Could not lock escrow.");
    }
  };

  const handleDeliver = (orderId: string) => {
    const res = markVirtualOrderDelivered(state, orderId);
    setState(res.state);
    flash(
      res.ok
        ? "Marked DELIVERED — 48h Buyer inspection countdown started."
        : res.error || "Failed."
    );
  };

  const handleRelease = (orderId: string) => {
    const res = releaseVirtualOrder(state, orderId, false);
    setState(res.state);
    flash(
      res.ok
        ? "Released net Pi to Seller (1.5% levy logged). Verified review unlocked!"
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
        ? `5-Elder Jury settled 4/5 in favor of ${winner}.`
        : res.error || "Failed."
    );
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
        ? "Verified post-escrow review published & seller rating updated!"
        : res.error || "Failed."
    );
  };

  const handlePublish = (e: React.FormEvent) => {
    e.preventDefault();
    const res = publishVirtualListing(state, {
      title: newTitle,
      description: newDesc,
      category: newCategory,
      pricePi: Number(newPrice),
    });
    if (!res.ok) {
      flash("Enter a valid title, description, and positive Test-Pi price.");
      return;
    }
    setState(res.state);
    setNewTitle("");
    setNewDesc("");
    setNewPrice("9.5");
    setTab("browse");
    flash("Virtual listing published live in Browse!");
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
            className="min-h-9 inline-flex items-center gap-1.5 font-mono text-xs text-cyan-300 hover:text-cyan-200"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0 rtl:rotate-180" />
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
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5">
            <span className="text-[10px] uppercase text-slate-400 block">
              {copy.walletLabel}
            </span>
            <span className="text-sm font-bold text-emerald-300 tabular-nums">
              {state.buyerBalancePi.toFixed(2)} π
            </span>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5">
            <span className="text-[10px] uppercase text-slate-400 block">
              {copy.vaultLabel}
            </span>
            <span className="text-sm font-bold text-amber-300 tabular-nums">
              {state.escrowVaultPi.toFixed(2)} π
            </span>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5">
            <span className="text-[10px] uppercase text-slate-400 block">
              {copy.sellerLabel}
            </span>
            <span className="text-sm font-bold text-cyan-300 tabular-nums">
              {state.sellerEarnedPi.toFixed(2)} π
            </span>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-2.5">
            <span className="text-[10px] uppercase text-slate-400 block">
              {copy.levyLabel} · T+{state.virtualClockHours}h
            </span>
            <span className="text-sm font-bold text-slate-200 tabular-nums">
              {state.levyTreasuryPi.toFixed(2)} π
            </span>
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
            ).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRole(r.id)}
                className={`min-h-9 rounded-lg border px-2.5 font-mono text-[11px] font-semibold cursor-pointer ${
                  role === r.id
                    ? "border-emerald-500 bg-emerald-950/60 text-emerald-200"
                    : "border-slate-800 bg-slate-950 text-slate-400"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setState(createInitialVirtualMarketState());
              setToast("Virtual Lab reset to 100.00 Test-Pi.");
            }}
            className="min-h-9 rounded-lg border border-slate-700 bg-slate-950 px-2.5 font-mono text-[11px] text-slate-300 inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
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
          <span>{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-[10px] underline shrink-0 cursor-pointer"
          >
            OK
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <nav className="grid grid-cols-4 gap-1.5" aria-label="Virtual Marketplace Tabs">
        {(
          [
            { id: "browse", label: copy.tabBrowse, icon: ShoppingBag, count: state.listings.length },
            { id: "orders", label: copy.tabOrders, icon: Lock, count: state.orders.length },
            { id: "sell", label: copy.tabSell, icon: Store, count: null },
            { id: "ledger", label: copy.tabLedger, icon: ScrollText, count: state.ledger.length },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`min-h-11 rounded-xl border px-2 py-2 font-mono text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer ${
                active
                  ? "border-emerald-500/80 bg-emerald-950/60 text-emerald-200"
                  : "border-slate-800 bg-slate-900 text-slate-400"
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{item.label}</span>
              {item.count !== null && item.count > 0 && (
                <span className="text-[10px] opacity-80">({item.count})</span>
              )}
            </button>
          );
        })}
      </nav>

      {/* TAB 1: BROWSE */}
      {tab === "browse" && (
        <section className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setCategoryFilter("ALL")}
              className={`min-h-9 rounded-lg border px-2.5 font-mono text-[11px] cursor-pointer ${
                categoryFilter === "ALL"
                  ? "border-emerald-500 bg-emerald-950/60 text-emerald-200"
                  : "border-slate-800 bg-slate-900 text-slate-400"
              }`}
            >
              {copy.allCategories}
            </button>
            {availableCategories.map((cat) => (
              <button
                key={cat.code}
                type="button"
                onClick={() => setCategoryFilter(cat.code)}
                className={`min-h-9 rounded-lg border px-2.5 font-mono text-[11px] cursor-pointer ${
                  categoryFilter === cat.code
                    ? "border-emerald-500 bg-emerald-950/60 text-emerald-200"
                    : "border-slate-800 bg-slate-900 text-slate-400"
                }`}
              >
                {getCategoryLabel(cat.code)}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {visibleListings.map((item) => (
              <article
                key={item.id}
                className="rounded-2xl border border-slate-800 bg-slate-900 p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                    <span className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-cyan-300 truncate">
                      {getCategoryLabel(item.category)}
                    </span>
                    <span className="text-emerald-300 flex items-center gap-0.5 shrink-0">
                      <ShieldCheck className="w-3 h-3" /> TS {item.sellerTrustScore}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-100 leading-snug">
                    {item.title}
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {item.description}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-slate-400">
                    <span>{item.sellerHandle}</span>
                    <span className="flex items-center gap-0.5 text-amber-300">
                      <Star className="w-3 h-3 fill-amber-300" />
                      {item.sellerRating.toFixed(1)} ({item.sellerReviewCount})
                    </span>
                    <span className="flex items-center gap-0.5">
                      <Clock className="w-3 h-3" /> {item.slaHours}h SLA
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800">
                  <span className="font-mono text-base font-bold text-emerald-300 tabular-nums">
                    {item.pricePi.toFixed(2)} π
                  </span>
                  <button
                    type="button"
                    disabled={state.buyerBalancePi < item.pricePi}
                    onClick={() => handleBuy(item.id)}
                    className="min-h-10 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-mono text-[11px] font-bold px-3 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Wallet className="w-3.5 h-3.5 shrink-0" />
                    <span>{copy.buyBtn}</span>
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* TAB 2: ORDERS & ESCROW LIFECYCLE */}
      {tab === "orders" && (
        <section className="space-y-3">
          {state.orders.length > 0 && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleFastForward48h}
                className="min-h-10 rounded-xl border border-cyan-700/70 bg-cyan-950/40 text-cyan-200 font-mono text-xs font-semibold px-3 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FastForward className="w-3.5 h-3.5 shrink-0" />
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

              return (
                <article
                  key={order.orderId}
                  className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-mono text-[11px] text-cyan-300">
                        {order.orderId} · {order.pricePi.toFixed(2)} π
                      </div>
                      <h3 className="text-sm font-semibold text-slate-100">
                        {order.listingTitle}
                      </h3>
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
                        className="min-h-10 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-mono text-[11px] font-bold px-3 cursor-pointer"
                      >
                        {copy.markDeliveredBtn} ({copy.roleSeller})
                      </button>
                    )}

                    {order.status === "DELIVERED" && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleRelease(order.orderId)}
                          className="min-h-10 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-mono text-[11px] font-bold px-3 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{copy.confirmReleaseBtn}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDispute(order.orderId)}
                          className="min-h-10 rounded-xl border border-rose-700/70 bg-rose-950/40 text-rose-200 font-mono text-[11px] font-bold px-3 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Gavel className="w-3.5 h-3.5" />
                          <span>{copy.openDisputeBtn}</span>
                        </button>
                      </>
                    )}

                    {order.status === "DISPUTED" && (
                      <div className="w-full space-y-2 rounded-xl border border-rose-800/60 bg-rose-950/25 p-3">
                        <div className="font-mono text-[10px] text-rose-200 flex items-center gap-1.5">
                          <Scale className="w-3.5 h-3.5 shrink-0" />
                          <span>5-Elder VRF: {order.elderPanel.join(", ")}</span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => handleElderVerdict(order.orderId, "BUYER")}
                            className="min-h-10 rounded-lg bg-violet-500 text-slate-950 font-mono text-[11px] font-bold px-3 cursor-pointer"
                          >
                            {copy.elderBuyerBtn}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleElderVerdict(order.orderId, "SELLER")}
                            className="min-h-10 rounded-lg bg-emerald-500 text-slate-950 font-mono text-[11px] font-bold px-3 cursor-pointer"
                          >
                            {copy.elderSellerBtn}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Order-Scoped Chat */}
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2">
                    <div className="font-mono text-[10px] text-slate-400 uppercase flex items-center gap-1.5">
                      <MessageSquare className="w-3.5 h-3.5 text-cyan-400" />
                      <span>Order Chat ({role})</span>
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
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={chatDraft}
                          onChange={(e) =>
                            setChatDrafts((prev) => ({
                              ...prev,
                              [order.orderId]: e.target.value,
                            }))
                          }
                          placeholder={copy.chatPlaceholder}
                          className="flex-1 min-h-10 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={() => handleSendMessage(order.orderId)}
                          className="min-h-10 min-w-10 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 inline-flex items-center justify-center cursor-pointer"
                          aria-label="Send message"
                        >
                          <Send className="w-4 h-4 rtl:rotate-180" />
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
                        <Star className="w-3.5 h-3.5 fill-amber-300 text-amber-300" />
                        <span>
                          {order.review.rating}/5 · {order.review.comment || "Verified purchase"}
                        </span>
                      </div>
                    ) : order.status !== "RELEASED" ? (
                      <p className="text-[11px] text-slate-400">
                        {copy.reviewLockedHint}
                      </p>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label="Rating"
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
                          className="min-h-10 rounded-lg border border-slate-700 bg-slate-900 px-2 text-xs text-slate-100"
                        >
                          {[5, 4, 3, 2, 1].map((n) => (
                            <option key={n} value={n}>
                              {n} ★
                            </option>
                          ))}
                        </select>
                        <input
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
                          className="flex-1 min-w-[140px] min-h-10 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={() => handleReviewSubmit(order.orderId)}
                          className="min-h-10 rounded-lg bg-amber-500 text-slate-950 font-mono text-[11px] font-bold px-3 cursor-pointer"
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
        </section>
      )}

      {/* TAB 3: VIRTUAL SELLER STUDIO */}
      {tab === "sell" && (
        <form
          onSubmit={handlePublish}
          className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3"
        >
          <h2 className="font-mono text-xs font-bold uppercase text-emerald-300">
            {copy.publishTitle}
          </h2>
          <select
            aria-label="Category"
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
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Listing title (e.g. Handmade Leather Cardholder)"
            className="w-full min-h-11 rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs text-slate-100"
            required
          />
          <textarea
            rows={2}
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Short fulfillment & condition description…"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs text-slate-100"
            required
          />
          <input
            type="number"
            min="0.1"
            step="0.1"
            value={newPrice}
            onChange={(e) => setNewPrice(e.target.value)}
            className="w-full min-h-11 rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs text-slate-100 font-mono"
            required
          />
          <button
            type="submit"
            className="w-full min-h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-mono text-xs font-bold uppercase cursor-pointer"
          >
            {copy.publishBtn}
          </button>
        </form>
      )}

      {/* TAB 4: VIRTUAL PI HORIZON LEDGER */}
      {tab === "ledger" && (
        <section className="space-y-2">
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
                    onClick={() => setExpandedTx(isOpen ? null : tx.txid)}
                    className="w-full text-start flex flex-wrap items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="text-emerald-300 font-bold">{tx.kind}</span>
                    <span className="text-slate-300">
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
        </section>
      )}
    </div>
  );
}
