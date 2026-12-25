// Location: components/MarketplaceConsole.tsx
"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Camera,
  ChevronDown,
  Filter,
  Globe,
  Lock,
  Package,
  Plus,
  Search,
  Server,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Store,
  Wifi,
  X,
} from "lucide-react";
import {
  getActiveListings,
  createMarketListing,
  toggleListingStatus,
  seedVirtualMarket,
} from "@/actions/marketActions";
import LivePiCheckout from "@/components/vault/LivePiCheckout";
import { useAuth } from "@/context/AuthContext";
import {
  canAccessSubSection,
  GOVERNANCE_TIER_META,
  GovernanceTierLevel,
  normalizeTierLevel,
} from "@/app/lib/governance/tierRbac";
import { getLaymanTierMeta } from "@/lib/governance/academyCurriculum";
import {
  useMarketplaceMode,
  type MarketplaceMode,
} from "@/hooks/useMarketplaceMode";
import PiShareButton from "@/components/pi/PiShareButton";
import NotificationBellDrawer from "@/components/notifications/NotificationBellDrawer";
import { compressImageFileToDataUri } from "@/lib/marketplace/clientImageCompress";
import { useLanguage } from "@/context/LanguageContext";
import {
  MARKETPLACE_CATEGORIES,
  MARKETPLACE_CATEGORY_GROUPS,
  formatMarketplaceCategoryFallback,
  getMarketplaceCategoryMeta,
  type MarketplaceCategory,
} from "@/lib/marketplace/categories";

export interface MarketplaceConsoleProps {
  governanceTier?: GovernanceTierLevel | string;
  hasRole?: boolean;
  hasPassport?: boolean;
  isFrozen?: boolean;
}

type CatalogSortOption = "DEFAULT" | "PRICE_ASC" | "PRICE_DESC";

interface SelectedCheckoutListing {
  listingId: string;
  providerId: string;
  title: string;
  pricePi: number;
}

export default function MarketplaceConsole({
  governanceTier,
  hasRole,
  hasPassport,
  isFrozen,
}: MarketplaceConsoleProps) {
  const { pioneer, hasActiveRole: authHasRole, isFounder } = useAuth();
  const {
    mode,
    isLan,
    isWeb,
    isSecureContext,
    canRunOnChainEscrow,
    setMarketplaceMode,
  } = useMarketplaceMode();
  const { t } = useLanguage();

  const [listings, setListings] = useState<any[]>([]);
  const [selectedCheckout, setSelectedCheckout] =
    useState<SelectedCheckoutListing | null>(null);
  const [activeTab, setActiveTab] = useState<"MARKET" | "INVENTORY">("MARKET");
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [sortBy, setSortBy] = useState<CatalogSortOption>("DEFAULT");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [lastOrderUrl, setLastOrderUrl] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>(
    "All Buyer purchases settle in native Pi (PI) with 48-hour escrow protection."
  );

  // Seller Create Listing form state
  const [newTitle, setNewTitle] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newCategory, setNewCategory] = useState<MarketplaceCategory>("LOCAL_RETAIL");
  const [newPricePi, setNewPricePi] = useState("10");
  const [newImageUrl, setNewImageUrl] = useState("");
  const [isCreatingListing, setIsCreatingListing] = useState(false);

  const effectiveTier = normalizeTierLevel(governanceTier ?? pioneer?.tier ?? 1);
  const tierMeta = GOVERNANCE_TIER_META[effectiveTier];
  const laymanTier = getLaymanTierMeta(effectiveTier);
  const effectiveHasRole = hasRole ?? authHasRole;
  const effectiveHasPassport = hasPassport ?? Boolean(pioneer?.isAuthenticated);
  const effectiveFrozen = isFrozen ?? pioneer?.status === "FROZEN";

  const inventoryAccess = canAccessSubSection("MARKET_INVENTORY", {
    tier: effectiveTier,
    hasRole: effectiveHasRole,
    hasPassport: effectiveHasPassport,
    isFrozen: effectiveFrozen,
    isFounder,
  });

  const activeBuyerUid =
    (pioneer?.uid || "").trim() ||
    (process.env.NODE_ENV !== "production" ? "local_x570_node" : "");

  const fetchMarketData = useCallback(async () => {
    const data = await getActiveListings();
    setListings(Array.isArray(data) ? data : []);
  }, []);

  useEffect(() => {
    fetchMarketData();
  }, [fetchMarketData]);

  const handleModeSwitch = (nextMode: MarketplaceMode) => {
    setMarketplaceMode(nextMode);
    setStatusMsg(
      nextMode === "lan"
        ? "LAN Mode active: local Wi-Fi / store intranet routing."
        : "Web Mode active: HTTPS remote settlement routing."
    );
  };

  const getCategoryLabel = useCallback(
    (code: string) => {
      if (code === "ALL") return t("market.categoryAll");
      const meta = getMarketplaceCategoryMeta(code);
      return meta ? t(meta.i18nKey) : formatMarketplaceCategoryFallback(code);
    },
    [t]
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of listings) {
      const cat =
        typeof item?.serviceCategory === "string"
          ? item.serviceCategory.trim().toUpperCase()
          : "";
      if (cat) {
        counts[cat] = (counts[cat] ?? 0) + 1;
      }
    }
    return counts;
  }, [listings]);

  const extraLegacyCategories = useMemo(() => {
    const standardSet = new Set<string>(MARKETPLACE_CATEGORIES.map((c) => c.code));
    return Object.keys(categoryCounts).filter((code) => !standardSet.has(code));
  }, [categoryCounts]);

  const filteredListings = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    const filtered = listings.filter((item) => {
      const itemCat =
        typeof item?.serviceCategory === "string"
          ? item.serviceCategory.trim().toUpperCase()
          : "";
      const matchesCategory =
        selectedCategory === "ALL" || itemCat === selectedCategory;
      const categoryLabel = getCategoryLabel(itemCat).toLowerCase();
      const matchesQuery =
        !query ||
        item.title?.toLowerCase().includes(query) ||
        item.description?.toLowerCase().includes(query) ||
        item.listingId?.toLowerCase().includes(query) ||
        item.providerId?.toLowerCase().includes(query) ||
        categoryLabel.includes(query);
      return matchesCategory && matchesQuery;
    });

    if (sortBy === "PRICE_ASC") {
      return [...filtered].sort((a, b) => Number(a.pricePi) - Number(b.pricePi));
    }
    if (sortBy === "PRICE_DESC") {
      return [...filtered].sort((a, b) => Number(b.pricePi) - Number(a.pricePi));
    }

    return filtered;
  }, [listings, selectedCategory, searchQuery, sortBy, getCategoryLabel]);

  const myListings = useMemo(() => {
    if (!activeBuyerUid) return [];
    return listings.filter(
      (item) =>
        isFounder ||
        item.providerId === activeBuyerUid ||
        item.providerId === pioneer?.username
    );
  }, [listings, activeBuyerUid, isFounder, pioneer?.username]);

  const handleOpenPiCheckout = (item: SelectedCheckoutListing) => {
    if (!activeBuyerUid) {
      setStatusMsg("Sign in with Pi Browser first to buy with native Pi escrow protection.");
      return;
    }
    if (effectiveFrozen) return;
    setLastOrderUrl(null);
    setSelectedCheckout(item);
    setStatusMsg(
      `Ready to lock ${item.pricePi} Pi in 48-hour escrow for "${item.title}". Seller fulfills via SoloHost.`
    );
  };

  const handleListingPhotoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const compressed = await compressImageFileToDataUri(file);
    if (!compressed.ok) {
      setStatusMsg(compressed.error);
      return;
    }
    setNewImageUrl(compressed.dataUri);
    setStatusMsg("Listing photo compressed & ready to publish.");
  };

  const handleCreateListing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBuyerUid || !inventoryAccess.allowed) return;
    const parsedPrice = Number(newPricePi);
    if (!newTitle.trim() || !newDescription.trim() || !Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setStatusMsg("Enter a title, description, and positive Pi price.");
      return;
    }

    setIsCreatingListing(true);
    const res = await createMarketListing(
      activeBuyerUid,
      newTitle.trim(),
      newDescription.trim(),
      newCategory,
      parsedPrice,
      0,
      newImageUrl.trim()
    );
    setStatusMsg(res.message);
    if (res.success) {
      setNewTitle("");
      setNewDescription("");
      setNewPricePi("10");
      setNewImageUrl("");
      await fetchMarketData();
    }
    setIsCreatingListing(false);
  };

  const handleToggleListing = async (
    listingId: string,
    nextStatus: "PAUSED" | "DELISTED"
  ) => {
    if (!activeBuyerUid) return;
    const res = await toggleListingStatus(listingId, activeBuyerUid, nextStatus);
    setStatusMsg(res.message);
    await fetchMarketData();
  };

  return (
    <section className="w-full min-w-0 space-y-4 text-slate-100 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
      {/* Header, Level Badge & Connection Mode */}
      <header className="flex flex-col gap-3 border-b border-slate-800 pb-4">
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${tierMeta.badgeClass}`}
            >
              {laymanTier.badgeLabel}
            </span>
            <div className="flex items-center gap-2">
              <PiShareButton
                variant="compact"
                path="/dashboard/marketplace"
                title="Bazaar Republic Marketplace"
                message="Browse native Pi listings with 48-hour escrow protection on Bazaar Republic."
                label={t("share.buttonCompact")}
              />
              <NotificationBellDrawer />
            </div>
          </div>

          <div className="w-full min-w-0">
            <div className="font-mono text-[10px] tracking-wider text-emerald-400 uppercase flex items-center gap-1.5">
              <Store className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t("market.eyebrow")}</span>
            </div>
            <h1 className="text-base sm:text-lg font-semibold text-slate-50 tracking-tight mt-1">
              {t("market.title")}
            </h1>
            <p className="text-xs text-slate-400 leading-relaxed mt-0.5">
              {t("market.subtitle")}
            </p>
          </div>
        </div>

        {/* LAN Mode / Web Mode Toggle */}
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-800 bg-slate-900 p-2">
          <div className="grid grid-cols-2 gap-1.5 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => handleModeSwitch("lan")}
              aria-pressed={isLan}
              className={`min-h-11 min-w-0 flex items-center justify-center gap-1.5 rounded-xl py-1.5 px-2 font-mono text-[11px] font-semibold transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                isLan
                  ? "bg-emerald-950/70 text-emerald-200 border border-emerald-700/70"
                  : "bg-slate-950 text-slate-400 border border-slate-800 hover:text-slate-200"
              }`}
            >
              <Wifi className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t("market.lanMode")}</span>
            </button>

            <button
              type="button"
              onClick={() => handleModeSwitch("web")}
              aria-pressed={isWeb}
              className={`min-h-11 min-w-0 flex items-center justify-center gap-1.5 rounded-xl py-1.5 px-2 font-mono text-[11px] font-semibold transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                isWeb
                  ? "bg-cyan-950/70 text-cyan-200 border border-cyan-700/70"
                  : "bg-slate-950 text-slate-400 border border-slate-800 hover:text-slate-200"
              }`}
            >
              <Globe className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t("market.webMode")}</span>
            </button>
          </div>

          <span
            className={`shrink-0 whitespace-nowrap rounded-md px-2 py-1 font-mono text-[10px] font-semibold uppercase border ${
              canRunOnChainEscrow
                ? "bg-cyan-950/70 text-cyan-300 border-cyan-800/70"
                : "bg-amber-950/70 text-amber-300 border-amber-800/70"
            }`}
          >
            {isSecureContext ? "HTTPS" : "LAN HTTP"}
          </span>
        </div>

        {/* Buyer (Pi Browser) vs. Seller (SoloHost) Role Clarity */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          <div className="rounded-xl border border-emerald-800/60 bg-emerald-950/25 p-2.5 flex items-start gap-2">
            <Smartphone className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
            <div className="min-w-0">
              <div className="font-mono text-[11px] font-semibold text-emerald-300 uppercase">
                {t("market.buyerFlowTitle")}
              </div>
              <p className="text-xs text-slate-300 leading-snug mt-0.5">
                {t("market.buyerFlowDesc")}
              </p>
            </div>
          </div>

          <Link
            href="/mesh/node"
            className="rounded-xl border border-cyan-800/60 bg-cyan-950/20 hover:border-cyan-600/80 p-2.5 flex items-start gap-2 transition-colors"
          >
            <Server className="h-4 w-4 shrink-0 text-cyan-400 mt-0.5" />
            <div className="min-w-0">
              <div className="font-mono text-[11px] font-semibold text-cyan-300 uppercase">
                {t("market.sellerFlowTitle")}
              </div>
              <p className="text-xs text-slate-300 leading-snug mt-0.5">
                {t("market.sellerFlowDesc")}
              </p>
            </div>
          </Link>
        </div>

        {/* Market Catalog vs. Seller Inventory */}
        <div role="tablist" aria-label="Marketplace sections" className="grid grid-cols-2 gap-2">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "MARKET"}
            onClick={() => setActiveTab("MARKET")}
            className={`min-h-11 min-w-0 flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 font-mono text-xs font-semibold cursor-pointer transition-colors duration-150 whitespace-nowrap ${
              activeTab === "MARKET"
                ? "border-emerald-700/80 bg-emerald-950/60 text-emerald-200"
                : "border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200"
            }`}
          >
            <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{t("market.tabBuyerCatalog")}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "INVENTORY"}
            onClick={() => setActiveTab("INVENTORY")}
            className={`min-h-11 min-w-0 flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 font-mono text-xs font-semibold cursor-pointer transition-colors duration-150 whitespace-nowrap ${
              activeTab === "INVENTORY"
                ? inventoryAccess.allowed
                  ? "border-cyan-700/80 bg-cyan-950/60 text-cyan-200"
                  : "border-rose-800/80 bg-rose-950/50 text-rose-200"
                : "border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200"
            }`}
          >
            <Package className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{t("market.tabSellerListings")}</span>
            {!inventoryAccess.allowed && (
              <Lock className="h-3 w-3 shrink-0 text-amber-400" />
            )}
          </button>
        </div>
      </header>

      {/* Status Notice & Direct Escrow Link */}
      <div className="bg-slate-900 border border-slate-800 p-3 rounded-2xl text-xs text-slate-300 space-y-2.5">
        <div className="flex items-start gap-2.5">
          <span
            aria-hidden="true"
            className="w-2 h-2 mt-1.5 rounded-full bg-emerald-400 shrink-0"
          />
          <div className="min-w-0 leading-relaxed break-words">{statusMsg}</div>
        </div>
        {lastOrderUrl && (
          <div className="grid grid-cols-2 gap-2 pt-1">
            <Link
              href={lastOrderUrl}
              className="min-h-11 px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5"
            >
              <span>{t("market.openOrderReceipt")}</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0 rtl:rotate-180" />
            </Link>
            <Link
              href="/mesh/escrow"
              className="min-h-11 px-3 py-2 rounded-xl border border-slate-700 bg-slate-950 hover:border-cyan-600 text-cyan-300 font-semibold text-xs flex items-center justify-center gap-1.5"
            >
              <span>{t("market.escrowVault")}</span>
            </Link>
          </div>
        )}
      </div>

      {/* Active Native Pi Buyer Checkout Panel */}
      {selectedCheckout && (
        <div className="rounded-2xl border border-amber-700/70 bg-slate-950 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                Live Pi-Only Buyer Checkout
              </div>
              <p className="text-xs text-slate-300 truncate">
                {selectedCheckout.title} · {selectedCheckout.pricePi} Pi
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedCheckout(null)}
              aria-label="Close checkout"
              className="min-h-10 min-w-10 inline-flex items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <LivePiCheckout
            amount={selectedCheckout.pricePi}
            memo={`Bazaar Escrow: ${selectedCheckout.title}`}
            merchantUid={selectedCheckout.providerId}
            merchantLabel={selectedCheckout.providerId}
            itemTitle={selectedCheckout.title}
            onSuccess={async (_paymentId, _txid, createdEscrowId) => {
              const targetId = createdEscrowId || selectedCheckout.listingId;
              setStatusMsg(
                `Order locked in 48h native Pi escrow (${selectedCheckout.pricePi} Pi). Confirm delivery once fulfilled by Seller.`
              );
              setLastOrderUrl(
                `/checkout/success?orderId=${encodeURIComponent(targetId)}`
              );
              await fetchMarketData();
            }}
          />
        </div>
      )}

      {activeTab === "MARKET" ? (
        <div className="space-y-3.5">
          {/* Category Quick-Filter Chips & Sort Controls */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 space-y-3">
            {/* Scrollable Standard Category Pills (mobile-first, accessible aria-pressed) */}
            <div
              role="group"
              aria-label={t("market.category")}
              className="flex items-center gap-1.5 overflow-x-auto pb-1 -mx-0.5 px-0.5"
            >
              <button
                type="button"
                aria-pressed={selectedCategory === "ALL"}
                onClick={() => setSelectedCategory("ALL")}
                className={`shrink-0 whitespace-nowrap min-h-9 rounded-full border px-3 py-1 font-mono text-[11px] font-semibold transition-colors duration-150 cursor-pointer ${
                  selectedCategory === "ALL"
                    ? "border-emerald-500/80 bg-emerald-500/15 text-emerald-200"
                    : "border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700"
                }`}
              >
                {t("market.categoryAll")} ({listings.length})
              </button>
              {MARKETPLACE_CATEGORIES.map((cat) => {
                const count = categoryCounts[cat.code] ?? 0;
                const active = selectedCategory === cat.code;
                return (
                  <button
                    key={cat.code}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedCategory(cat.code)}
                    className={`shrink-0 whitespace-nowrap min-h-9 rounded-full border px-3 py-1 font-mono text-[11px] font-medium transition-colors duration-150 cursor-pointer ${
                      active
                        ? "border-emerald-500/80 bg-emerald-500/15 text-emerald-200 font-semibold"
                        : count > 0
                        ? "border-slate-700 bg-slate-950 text-slate-200 hover:border-emerald-600/60"
                        : "border-slate-800/80 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                    }`}
                  >
                    {t(cat.i18nKey)}
                    {count > 0 ? ` (${count})` : ""}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1 min-w-0">
                <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  <Filter className="h-3 w-3 shrink-0 text-emerald-400" />
                  <span className="truncate">{t("market.category")}</span>
                </span>
                <div className="relative min-w-0">
                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="w-full min-w-0 min-h-11 appearance-none rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 pr-8 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none transition-colors duration-150 cursor-pointer"
                  >
                    <option value="ALL">
                      {t("market.categoryAll")} ({listings.length})
                    </option>
                    {MARKETPLACE_CATEGORY_GROUPS.map((group) => (
                      <optgroup key={group.id} label={t(group.i18nKey)}>
                        {group.categories.map((cat) => {
                          const count = categoryCounts[cat.code] ?? 0;
                          return (
                            <option key={cat.code} value={cat.code}>
                              {t(cat.i18nKey)} ({count})
                            </option>
                          );
                        })}
                      </optgroup>
                    ))}
                    {extraLegacyCategories.length > 0 && (
                      <optgroup label={t("market.catGroup.other")}>
                        {extraLegacyCategories.map((code) => (
                          <option key={code} value={code}>
                            {getCategoryLabel(code)} ({categoryCounts[code] ?? 0})
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                </div>
              </label>

              <label className="flex flex-col gap-1 min-w-0">
                <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400 truncate">
                  {t("market.sortBy")}
                </span>
                <div className="relative min-w-0">
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as CatalogSortOption)}
                    className="w-full min-w-0 min-h-11 appearance-none rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 pr-8 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none transition-colors duration-150 cursor-pointer"
                  >
                    <option value="DEFAULT">{t("market.sortNewest")}</option>
                    <option value="PRICE_ASC">{t("market.sortPriceAsc")}</option>
                    <option value="PRICE_DESC">{t("market.sortPriceDesc")}</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                </div>
              </label>
            </div>

            <div className="flex items-center gap-2 min-w-0">
              <div className="relative flex-1 min-w-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t("market.searchPlaceholder")}
                  className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 pl-8.5 pr-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none transition-colors duration-150"
                />
              </div>

              {(selectedCategory !== "ALL" || sortBy !== "DEFAULT" || searchQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory("ALL");
                    setSortBy("DEFAULT");
                    setSearchQuery("");
                  }}
                  className="shrink-0 whitespace-nowrap min-h-11 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-[11px] font-semibold uppercase text-slate-200 hover:border-slate-600 transition-colors duration-150 cursor-pointer"
                >
                  {t("market.reset")}
                </button>
              )}
            </div>
          </div>

          {/* Active Listings */}
          <div className="grid grid-cols-1 gap-3">
            {filteredListings.length === 0 ? (
              <div className="text-center py-8 px-4 border border-dashed border-slate-800 rounded-2xl bg-slate-900/50 text-slate-300 text-xs space-y-1.5">
                <p className="font-mono font-semibold text-slate-200">
                  {listings.length === 0
                    ? t("market.noListingsYet")
                    : t("market.noMatchingListings")}
                </p>
                <p className="text-[11px] text-slate-400">
                  {listings.length === 0
                    ? inventoryAccess.allowed
                      ? t("market.noListingsSellerHint")
                      : t("market.noListingsStep1Hint")
                    : t("market.noMatchingHint")}
                </p>
              </div>
            ) : (
              filteredListings.map((item) => (
                <article
                  key={item.listingId}
                  className="bg-slate-900 border border-slate-800 p-3.5 sm:p-4 rounded-2xl flex flex-col justify-between gap-3 hover:border-slate-700 transition-colors duration-150"
                >
                  {item.imageUrl && (
                    <img
                      src={item.imageUrl}
                      alt={item.title}
                      loading="lazy"
                      className="w-full h-40 object-cover rounded-xl border border-slate-800 bg-slate-950"
                    />
                  )}
                  <div className="min-w-0 space-y-1">
                    <div
                      className="font-mono text-[10px] text-slate-400 tracking-wider uppercase truncate"
                      title={`${getCategoryLabel(item.serviceCategory)} · ${item.listingId}`}
                    >
                      <span className="text-emerald-400">
                        {getCategoryLabel(item.serviceCategory)}
                      </span>{" "}
                      · {item.listingId}
                    </div>
                    <h2 className="text-sm sm:text-base font-semibold text-slate-50 leading-snug">
                      {item.title}
                    </h2>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {item.description}
                    </p>
                  </div>

                  <div className="border-t border-slate-800 pt-3 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="font-mono text-[10px] text-slate-400 uppercase">
                        {t("market.nativePiPrice")}
                      </div>
                      <div className="font-mono text-sm font-semibold text-amber-300 tabular-nums">
                        {item.pricePi} Pi
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={effectiveFrozen}
                      onClick={() =>
                        handleOpenPiCheckout({
                          listingId: item.listingId,
                          providerId: item.providerId,
                          title: item.title,
                          pricePi: Number(item.pricePi),
                        })
                      }
                      className="shrink-0 whitespace-nowrap min-h-11 bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-4 py-2 rounded-xl text-xs font-semibold transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {t("market.buyPrefix")} {item.pricePi} {t("market.buyEscrowSuffix")}
                    </button>
                  </div>
                </article>
              ))
            )}
          </div>
        </div>
      ) : !inventoryAccess.allowed ? (
        <div className="rounded-2xl border border-rose-800/70 bg-rose-950/25 p-4 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-mono font-semibold text-rose-300 uppercase tracking-wider">
              <Lock className="h-4 w-4 shrink-0 text-rose-400" />
              <span>{t("market.inventoryLocked")}</span>
            </span>
            <span className="shrink-0 whitespace-nowrap rounded-md border border-amber-800/70 bg-amber-950/70 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
              {t("market.lvl2Required")}
            </span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            {inventoryAccess.reason ?? t("market.noListingsStep1Hint")}
          </p>
          <Link
            href="/academy/module-01"
            className="w-full min-h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center"
          >
            {t("market.completeStep1Cta")}
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Seller Fulfillment Links (SoloHost Node & Counter POS) */}
          <div className="rounded-2xl border border-cyan-800/60 bg-cyan-950/20 p-3.5 space-y-2.5 text-xs">
            <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
              {t("market.sellerToolsTitle")}
            </div>
            <p className="text-slate-300 leading-relaxed">
              {t("market.sellerToolsDesc")}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Link
                href="/mesh/node"
                className="min-h-10 px-3 py-2 rounded-xl border border-cyan-700/70 bg-slate-950 hover:border-cyan-500 text-cyan-200 font-mono text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Server className="h-3.5 w-3.5 shrink-0" />
                <span>{t("market.onlineEscrowFulfillment")}</span>
              </Link>
              <Link
                href="/pos/orders"
                className="min-h-10 px-3 py-2 rounded-xl border border-slate-700 bg-slate-950 hover:border-emerald-600 text-emerald-200 font-mono text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Store className="h-3.5 w-3.5 shrink-0" />
                <span>{t("market.counterPosOrders")}</span>
              </Link>
            </div>
          </div>

          {/* Publish New Listing Form */}
          <form
            onSubmit={handleCreateListing}
            className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold uppercase text-cyan-300 flex items-center gap-1.5">
                <Plus className="h-4 w-4 shrink-0" />
                <span>{t("market.publishHeading")}</span>
              </span>
              <span className="shrink-0 font-mono text-[11px] text-emerald-300">
                {t("market.activeCount")}: {listings.length}
              </span>
            </div>

            <div className="space-y-2.5">
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={t("market.titlePlaceholder")}
                className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <textarea
                rows={2}
                required
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder={t("market.descPlaceholder")}
                className="w-full min-w-0 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2">
                <select
                  aria-label={t("market.category")}
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as MarketplaceCategory)}
                  className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                >
                  {MARKETPLACE_CATEGORY_GROUPS.map((group) => (
                    <optgroup key={group.id} label={t(group.i18nKey)}>
                      {group.categories.map((cat) => (
                        <option key={cat.code} value={cat.code}>
                          {t(cat.i18nKey)}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <input
                  type="number"
                  min="0.1"
                  step="0.1"
                  required
                  value={newPricePi}
                  onChange={(e) => setNewPricePi(e.target.value)}
                  placeholder={t("market.pricePlaceholder")}
                  className="w-full min-w-0 min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs tabular-nums text-slate-100 focus:border-cyan-500 focus:outline-none"
                />
              </div>
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="min-h-10 px-3 rounded-xl border border-slate-700 bg-slate-950 text-slate-300 hover:border-cyan-600 text-xs font-mono inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                    <Camera className="h-3.5 w-3.5 text-cyan-400" />
                    <span>Upload Photo</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleListingPhotoPick}
                      className="hidden"
                    />
                  </label>
                  <input
                    type="url"
                    value={newImageUrl.startsWith("data:") ? "" : newImageUrl}
                    onChange={(e) => setNewImageUrl(e.target.value)}
                    placeholder="Or paste https:// product photo URL (optional)"
                    className="flex-1 min-w-[160px] min-h-10 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                  />
                </div>
                {newImageUrl && (
                  <div className="relative inline-block">
                    <img
                      src={newImageUrl}
                      alt="Listing photo preview"
                      className="h-24 w-auto rounded-xl border border-cyan-700/70 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setNewImageUrl("")}
                      aria-label="Remove listing photo"
                      className="absolute -top-2 -end-2 h-6 w-6 rounded-full bg-rose-600 text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={effectiveFrozen || isCreatingListing}
              className="w-full min-h-11 bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isCreatingListing ? t("market.publishingButton") : t("market.publishButton")}
            </button>
          </form>

          {/* Seller's Active Listings */}
          {myListings.length > 0 && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-2.5">
              <h2 className="font-mono text-xs font-semibold uppercase text-slate-300">
                {t("market.manageYourListings")} ({myListings.length})
              </h2>
              <div className="space-y-2">
                {myListings.map((item) => (
                  <div
                    key={item.listingId}
                    className="rounded-xl border border-slate-800 bg-slate-950 p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-100 truncate">
                        {item.title}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 tabular-nums truncate">
                        {item.pricePi} Pi · {getCategoryLabel(item.serviceCategory)} · {item.listingId}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleListing(item.listingId, "PAUSED")}
                      className="min-h-11 px-3 py-2 rounded-xl border border-amber-800/70 bg-amber-950/40 text-amber-300 hover:bg-amber-900/50 text-xs font-semibold shrink-0 cursor-pointer"
                    >
                      {t("market.pauseButton")}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Dev-only sandbox seeder */}
          {process.env.NODE_ENV !== "production" && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-2.5">
              <span className="font-mono text-xs font-semibold uppercase text-amber-300 flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>Local Dev Sandbox Seeder</span>
              </span>
              <button
                type="button"
                disabled={effectiveFrozen}
                onClick={async () => {
                  setStatusMsg("Seeding local development sandbox listings...");
                  const res = await seedVirtualMarket();
                  setStatusMsg(res.message);
                  await fetchMarketData();
                }}
                className="w-full min-h-11 bg-slate-950 hover:border-amber-600 border border-slate-800 text-amber-300 px-4 py-2.5 rounded-xl font-mono text-xs font-semibold transition-colors cursor-pointer"
              >
                Seed Sandbox Listings (Dev Only)
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
