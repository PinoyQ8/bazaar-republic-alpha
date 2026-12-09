// Location: components/MarketplaceConsole.tsx
"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ChevronDown,
  Filter,
  Globe,
  Lock,
  Package,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  Store,
  Wifi,
} from "lucide-react";
import {
  getActiveListings,
  createMarketListing,
  toggleListingStatus,
  executeMarketTransaction,
  seedVirtualMarket,
} from "@/actions/marketActions";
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

export interface MarketplaceConsoleProps {
  governanceTier?: GovernanceTierLevel | string;
  hasRole?: boolean;
  hasPassport?: boolean;
  isFrozen?: boolean;
}

type CatalogSortOption = "DEFAULT" | "PRICE_ASC" | "PRICE_DESC" | "MBZR_DESC";
type ServiceCategory = "COMPUTE" | "DIGITAL_ASSET" | "NODE_HOSTING" | "CONSULTING";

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

  const [listings, setListings] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<"MARKET" | "INVENTORY">("MARKET");
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [sortBy, setSortBy] = useState<CatalogSortOption>("DEFAULT");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [lastOrderUrl, setLastOrderUrl] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>(
    "All marketplace purchases are protected by a 48-hour escrow hold."
  );

  // Seller Create Listing form state
  const [newTitle, setNewTitle] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newCategory, setNewCategory] = useState<ServiceCategory>("DIGITAL_ASSET");
  const [newPricePi, setNewPricePi] = useState("10");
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

  const categoryOptions = useMemo(() => {
    const unique = Array.from(
      new Set(
        listings
          .map((item) => item?.serviceCategory)
          .filter(
            (cat): cat is string => typeof cat === "string" && cat.trim().length > 0
          )
      )
    );
    return ["ALL", ...unique];
  }, [listings]);

  const filteredListings = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    const filtered = listings.filter((item) => {
      const matchesCategory =
        selectedCategory === "ALL" || item.serviceCategory === selectedCategory;
      const matchesQuery =
        !query ||
        item.title?.toLowerCase().includes(query) ||
        item.description?.toLowerCase().includes(query) ||
        item.listingId?.toLowerCase().includes(query) ||
        item.providerId?.toLowerCase().includes(query);
      return matchesCategory && matchesQuery;
    });

    if (sortBy === "PRICE_ASC") {
      return [...filtered].sort((a, b) => Number(a.pricePi) - Number(b.pricePi));
    }
    if (sortBy === "PRICE_DESC") {
      return [...filtered].sort((a, b) => Number(b.pricePi) - Number(a.pricePi));
    }
    if (sortBy === "MBZR_DESC") {
      return [...filtered].sort(
        (a, b) => Number(b.pricePi) * 1000 - Number(a.pricePi) * 1000
      );
    }

    return filtered;
  }, [listings, selectedCategory, searchQuery, sortBy]);

  const myListings = useMemo(() => {
    if (!activeBuyerUid) return [];
    return listings.filter(
      (item) =>
        isFounder ||
        item.providerId === activeBuyerUid ||
        item.providerId === pioneer?.username
    );
  }, [listings, activeBuyerUid, isFounder, pioneer?.username]);

  const handlePurchase = async (merchantId: string, pricePi: number) => {
    if (!activeBuyerUid) {
      setStatusMsg("Sign in with Pi Browser first to buy with escrow protection.");
      return;
    }
    if (effectiveFrozen) return;
    setIsLoading(true);
    setLastOrderUrl(null);
    setStatusMsg(`Securing 48-hour escrow lock (${mode.toUpperCase()})...`);

    const res = await executeMarketTransaction(activeBuyerUid, merchantId, pricePi);
    const payload = res as any;

    if (payload?.success && payload?.receipt) {
      setStatusMsg(
        `Order locked in 48h escrow (${payload.receipt.grossTotal.toFixed(2)} mBZR). ` +
          `Merchant share ${payload.receipt.unitPrice.toFixed(2)} mBZR releases after delivery confirmation.`
      );
      if (payload?.redirectUrl) {
        setLastOrderUrl(String(payload.redirectUrl));
      }
    } else {
      setStatusMsg(`Order declined: ${payload?.message || "Unknown error"}`);
    }

    setIsLoading(false);
    await fetchMarketData();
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
      0
    );
    setStatusMsg(res.message);
    if (res.success) {
      setNewTitle("");
      setNewDescription("");
      setNewPricePi("10");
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
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="font-mono text-[10px] tracking-wider text-emerald-400 uppercase flex items-center gap-1.5">
              <Store className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">48-Hour Escrow Protected</span>
            </div>
            <h1 className="text-base sm:text-lg font-semibold text-slate-50 tracking-tight mt-1">
              Community Marketplace
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Browse community services &amp; goods settled safely through escrow
            </p>
          </div>

          <span
            className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${tierMeta.badgeClass}`}
          >
            {laymanTier.badgeLabel}
          </span>
        </div>

        {/* LAN Mode / Web Mode Toggle */}
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-800 bg-slate-900 p-2">
          <div className="grid grid-cols-2 gap-1.5 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => handleModeSwitch("lan")}
              aria-pressed={isLan}
              className={`min-h-[44px] min-w-0 flex items-center justify-center gap-1.5 rounded-xl py-1.5 px-2 font-mono text-[11px] font-semibold transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                isLan
                  ? "bg-emerald-950/70 text-emerald-200 border border-emerald-700/70"
                  : "bg-slate-950 text-slate-400 border border-slate-800 hover:text-slate-200"
              }`}
            >
              <Wifi className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">LAN Mode</span>
            </button>

            <button
              type="button"
              onClick={() => handleModeSwitch("web")}
              aria-pressed={isWeb}
              className={`min-h-[44px] min-w-0 flex items-center justify-center gap-1.5 rounded-xl py-1.5 px-2 font-mono text-[11px] font-semibold transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                isWeb
                  ? "bg-cyan-950/70 text-cyan-200 border border-cyan-700/70"
                  : "bg-slate-950 text-slate-400 border border-slate-800 hover:text-slate-200"
              }`}
            >
              <Globe className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Web Mode</span>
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

        {/* Market Catalog vs. Seller Inventory */}
        <div role="tablist" aria-label="Marketplace sections" className="grid grid-cols-2 gap-2">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "MARKET"}
            onClick={() => setActiveTab("MARKET")}
            className={`min-h-[44px] min-w-0 flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 font-mono text-xs font-semibold cursor-pointer transition-colors duration-150 whitespace-nowrap ${
              activeTab === "MARKET"
                ? "border-emerald-700/80 bg-emerald-950/60 text-emerald-200"
                : "border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200"
            }`}
          >
            <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Browse Catalog</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "INVENTORY"}
            onClick={() => setActiveTab("INVENTORY")}
            className={`min-h-[44px] min-w-0 flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 font-mono text-xs font-semibold cursor-pointer transition-colors duration-150 whitespace-nowrap ${
              activeTab === "INVENTORY"
                ? inventoryAccess.allowed
                  ? "border-cyan-700/80 bg-cyan-950/60 text-cyan-200"
                  : "border-rose-800/80 bg-rose-950/50 text-rose-200"
                : "border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200"
            }`}
          >
            <Package className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Seller Inventory</span>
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
              className="min-h-[44px] px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5"
            >
              <span>Open Order Receipt</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </Link>
            <Link
              href="/mesh/escrow"
              className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-700 bg-slate-950 hover:border-cyan-600 text-cyan-300 font-semibold text-xs flex items-center justify-center gap-1.5"
            >
              <span>Escrow Vault</span>
            </Link>
          </div>
        )}
      </div>

      {activeTab === "MARKET" ? (
        <div className="space-y-3.5">
          {/* Category & Sort Controls */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 space-y-2.5">
            <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1 min-w-0">
                <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  <Filter className="h-3 w-3 shrink-0 text-emerald-400" />
                  <span className="truncate">Category</span>
                </span>
                <div className="relative min-w-0">
                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="w-full min-w-0 min-h-[44px] appearance-none rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 pr-8 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none transition-colors duration-150 cursor-pointer"
                  >
                    {categoryOptions.map((category) => (
                      <option key={category} value={category}>
                        {category === "ALL"
                          ? `All Categories (${listings.length})`
                          : `${category} (${
                              listings.filter((l) => l.serviceCategory === category).length
                            })`}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                </div>
              </label>

              <label className="flex flex-col gap-1 min-w-0">
                <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400 truncate">
                  Sort By
                </span>
                <div className="relative min-w-0">
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as CatalogSortOption)}
                    className="w-full min-w-0 min-h-[44px] appearance-none rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 pr-8 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none transition-colors duration-150 cursor-pointer"
                  >
                    <option value="DEFAULT">Newest First</option>
                    <option value="PRICE_ASC">Price: Low to High (Pi)</option>
                    <option value="PRICE_DESC">Price: High to Low (Pi)</option>
                    <option value="MBZR_DESC">Value: High to Low (mBZR)</option>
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
                  placeholder="Search listings by title, ID, or seller..."
                  className="w-full min-w-0 min-h-[44px] rounded-xl border border-slate-800 bg-slate-950 pl-8.5 pr-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none transition-colors duration-150"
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
                  className="shrink-0 whitespace-nowrap min-h-[44px] rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-[11px] font-semibold uppercase text-slate-200 hover:border-slate-600 transition-colors duration-150 cursor-pointer"
                >
                  Reset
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
                    ? "No active marketplace listings yet."
                    : "No listings match your current filter."}
                </p>
                <p className="text-[11px] text-slate-400">
                  {listings.length === 0
                    ? inventoryAccess.allowed
                      ? 'Open "Seller Inventory" to publish your first listing.'
                      : "Complete Academy Step 1 (Member level) to publish listings."
                    : "Select another category or tap Reset above."}
                </p>
              </div>
            ) : (
              filteredListings.map((item) => (
                <article
                  key={item.listingId}
                  className="bg-slate-900 border border-slate-800 p-3.5 sm:p-4 rounded-2xl flex flex-col justify-between gap-3 hover:border-slate-700 transition-colors duration-150"
                >
                  <div className="min-w-0 space-y-1">
                    <div
                      className="font-mono text-[10px] text-slate-400 tracking-wider uppercase truncate"
                      title={`${item.serviceCategory} · ${item.listingId}`}
                    >
                      <span className="text-emerald-400">{item.serviceCategory}</span>{" "}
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
                        Price
                      </div>
                      <div className="font-mono text-sm font-semibold text-slate-50 tabular-nums">
                        {item.pricePi} Pi{" "}
                        <span className="text-[11px] text-emerald-300 font-normal">
                          ({(item.pricePi * 1000).toLocaleString()} mBZR)
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isLoading || effectiveFrozen}
                      onClick={() => handlePurchase(item.providerId, item.pricePi)}
                      className="shrink-0 whitespace-nowrap min-h-[44px] bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-4 py-2 rounded-xl text-xs font-semibold transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      Buy with Escrow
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
              <span>Seller Inventory Locked</span>
            </span>
            <span className="shrink-0 whitespace-nowrap rounded-md border border-amber-800/70 bg-amber-950/70 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
              Lvl 2 · Member Required
            </span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            {inventoryAccess.reason ??
              "Complete Academy Step 1 to unlock Member status and publish marketplace listings."}
          </p>
          <Link
            href="/academy/module-01"
            className="w-full min-h-[44px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center"
          >
            Complete Step 1 in Academy
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Publish New Listing Form */}
          <form
            onSubmit={handleCreateListing}
            className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold uppercase text-cyan-300 flex items-center gap-1.5">
                <Plus className="h-4 w-4 shrink-0" />
                <span>Publish New Listing</span>
              </span>
              <span className="shrink-0 font-mono text-[11px] text-emerald-300">
                Active: {listings.length}
              </span>
            </div>

            <div className="space-y-2.5">
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Listing title (e.g. SoloHost Setup Help)"
                className="w-full min-w-0 min-h-[44px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <textarea
                rows={2}
                required
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder="Describe what the buyer receives and delivery timeframe..."
                className="w-full min-w-0 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as ServiceCategory)}
                  className="w-full min-w-0 min-h-[44px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                >
                  <option value="DIGITAL_ASSET">Digital Asset</option>
                  <option value="COMPUTE">Compute</option>
                  <option value="NODE_HOSTING">Node Hosting</option>
                  <option value="CONSULTING">Consulting</option>
                </select>
                <input
                  type="number"
                  min="0.1"
                  step="0.1"
                  required
                  value={newPricePi}
                  onChange={(e) => setNewPricePi(e.target.value)}
                  placeholder="Price in Pi"
                  className="w-full min-w-0 min-h-[44px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs tabular-nums text-slate-100 focus:border-cyan-500 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={effectiveFrozen || isCreatingListing}
              className="w-full min-h-[44px] bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isCreatingListing ? "Publishing Listing..." : "Publish Listing"}
            </button>
          </form>

          {/* Seller's Active Listings */}
          {myListings.length > 0 && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-2.5">
              <h2 className="font-mono text-xs font-semibold uppercase text-slate-300">
                Manage Your Listings ({myListings.length})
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
                      <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                        {item.pricePi} Pi · {item.listingId}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleListing(item.listingId, "PAUSED")}
                      className="min-h-[44px] px-3 py-2 rounded-xl border border-amber-800/70 bg-amber-950/40 text-amber-300 hover:bg-amber-900/50 text-xs font-semibold shrink-0 cursor-pointer"
                    >
                      Pause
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
                className="w-full min-h-[44px] bg-slate-950 hover:border-amber-600 border border-slate-800 text-amber-300 px-4 py-2.5 rounded-xl font-mono text-xs font-semibold transition-colors cursor-pointer"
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
