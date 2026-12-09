// Location: components/MarketplaceConsole.tsx
"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  Filter,
  Globe,
  Lock,
  Package,
  Search,
  ShoppingBag,
  Sparkles,
  Store,
  Wifi,
} from "lucide-react";
import {
  getActiveListings,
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

export default function MarketplaceConsole({
  governanceTier,
  hasRole,
  hasPassport,
  isFrozen,
}: MarketplaceConsoleProps) {
  const { pioneer, hasActiveRole: authHasRole } = useAuth();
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
  const [statusMsg, setStatusMsg] = useState<string>(
    "MESH Connected under Protocol 26.1. Ready for zk-circuit transaction."
  );

  const effectiveTier = normalizeTierLevel(governanceTier ?? pioneer?.tier ?? 1);
  const tierMeta = GOVERNANCE_TIER_META[effectiveTier];
  const effectiveHasRole = hasRole ?? authHasRole;
  const effectiveHasPassport = hasPassport ?? Boolean(pioneer?.isAuthenticated);
  const effectiveFrozen = isFrozen ?? pioneer?.status === "FROZEN";

  const inventoryAccess = canAccessSubSection("MARKET_INVENTORY", {
    tier: effectiveTier,
    hasRole: effectiveHasRole,
    hasPassport: effectiveHasPassport,
    isFrozen: effectiveFrozen,
  });

  const activeBuyerUid = pioneer?.uid || "local_x570_node";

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
        ? "Switched to LAN Mode: local Wi-Fi / store intranet routing active."
        : "Switched to Web Mode: HTTPS / remote settlement routing active."
    );
  };

  // Dynamic category options from active listings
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

  // Filtered and sorted Market Catalog items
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

  const handlePurchase = async (merchantId: string, pricePi: number) => {
    if (!activeBuyerUid || effectiveFrozen) return;
    setIsLoading(true);
    setStatusMsg(
      `Executing Protocol 25.2.2 zk-Circuit Transaction (${mode.toUpperCase()})...`
    );

    const res = await executeMarketTransaction(activeBuyerUid, merchantId, pricePi);
    const payload = res as any;

    if (payload?.success && payload?.receipt) {
      setStatusMsg(
        `TX SECURED: ${payload.receipt.grossTotal.toFixed(2)} mBZR TOTAL. ` +
          `Breakdown: Unit ${payload.receipt.unitPrice.toFixed(2)} | ` +
          `DAO Ops ${payload.receipt.daoOperations.toFixed(2)} | ` +
          `Shield ${payload.receipt.republicShield.toFixed(2)} | ` +
          `e-VAT ${payload.receipt.eVat.toFixed(2)}`
      );
    } else {
      setStatusMsg(`TX REJECTED: ${payload?.message || "Unknown Error"}`);
    }

    setIsLoading(false);
    await fetchMarketData();
  };

  return (
    <section className="w-full min-w-0 space-y-4 text-slate-100">
      {/* Header, RBAC Tier Badge & LAN / Web Switch */}
      <header className="flex flex-col gap-3 border-b border-slate-800 pb-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="font-mono text-[10px] tracking-wider text-emerald-400 uppercase flex items-center gap-1.5">
              <Store className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">PROTOCOL 26.1 // SECURE GATEWAY</span>
            </div>
            <h1 className="text-base sm:text-lg font-semibold text-slate-50 tracking-tight mt-1">
              E-Network Marketplace
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Quad-Ledger Taxation & zk-Circuit Verification Active
            </p>
          </div>

          <span
            className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${tierMeta.badgeClass}`}
          >
            {tierMeta.shortLabel}
          </span>
        </div>

        {/* Merged LAN Mode / Web Mode Toggle */}
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-800 bg-slate-900 p-2">
          <div className="grid grid-cols-2 gap-1.5 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => handleModeSwitch("lan")}
              aria-pressed={isLan}
              className={`min-h-[40px] min-w-0 flex items-center justify-center gap-1.5 rounded-xl py-1.5 px-2 font-mono text-[11px] font-semibold transition-colors duration-150 cursor-pointer whitespace-nowrap ${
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
              className={`min-h-[40px] min-w-0 flex items-center justify-center gap-1.5 rounded-xl py-1.5 px-2 font-mono text-[11px] font-semibold transition-colors duration-150 cursor-pointer whitespace-nowrap ${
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

        {/* Market Catalog vs. Gated Inventory */}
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
            <span className="truncate">Market Catalog</span>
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
            <span className="truncate">Inventory</span>
            {!inventoryAccess.allowed && (
              <Lock className="h-3 w-3 shrink-0 text-amber-400" />
            )}
          </button>
        </div>
      </header>

      {/* Telemetry Banner */}
      <div className="bg-slate-900 border border-slate-800 p-3 rounded-2xl text-xs text-slate-300 flex items-start gap-2.5">
        <span
          aria-hidden="true"
          className="w-2 h-2 mt-1.5 rounded-full bg-emerald-400 shrink-0"
        />
        <div className="min-w-0 leading-relaxed break-words">
          <span className="font-mono font-semibold text-slate-100 uppercase tracking-wider text-[11px]">
            Telemetry Adjudicator:
          </span>{" "}
          <span>{statusMsg}</span>
        </div>
      </div>

      {activeTab === "MARKET" ? (
        <div className="space-y-3.5">
          {/* Pull-Down Category & Sort Controls */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 space-y-2.5">
            <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1 min-w-0">
                <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  <Filter className="h-3 w-3 shrink-0 text-emerald-400" />
                  <span className="truncate">Catalog Category</span>
                </span>
                <div className="relative min-w-0">
                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="w-full min-w-0 min-h-[40px] appearance-none rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 pr-8 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none transition-colors duration-150 cursor-pointer"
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
                  Sort Valuation
                </span>
                <div className="relative min-w-0">
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as CatalogSortOption)}
                    className="w-full min-w-0 min-h-[40px] appearance-none rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 pr-8 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none transition-colors duration-150 cursor-pointer"
                  >
                    <option value="DEFAULT">Newest First</option>
                    <option value="PRICE_ASC">Price: Low to High (Pi)</option>
                    <option value="PRICE_DESC">Price: High to Low (Pi)</option>
                    <option value="MBZR_DESC">Fuel: High to Low (mBZR)</option>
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
                  placeholder="Filter by title, listing ID, or node..."
                  className="w-full min-w-0 min-h-[40px] rounded-xl border border-slate-800 bg-slate-950 pl-8.5 pr-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none transition-colors duration-150"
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
                  className="shrink-0 whitespace-nowrap min-h-[40px] rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-[11px] font-semibold uppercase text-slate-200 hover:border-slate-600 transition-colors duration-150 cursor-pointer"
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
                    ? "NO ACTIVE LISTINGS FOUND ON THE MESH."
                    : "NO LISTINGS MATCH THE SELECTED FILTER."}
                </p>
                <p className="text-[11px] text-slate-400">
                  {listings.length === 0
                    ? inventoryAccess.allowed
                      ? 'Open the "Inventory" tab to seed or publish listings.'
                      : "A Tier 2+ Merchant node must publish listings to populate the catalog."
                    : "Select another category or click Reset above."}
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
                      title={`${item.serviceCategory} // ID: ${item.listingId}`}
                    >
                      <span className="text-emerald-400">{item.serviceCategory}</span>{" "}
                      // ID: {item.listingId}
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
                        Valuation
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
                      className="shrink-0 whitespace-nowrap min-h-[42px] bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-3.5 py-2 rounded-xl font-mono text-xs font-semibold transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      EXECUTE CONTRACT
                    </button>
                  </div>
                </article>
              ))
            )}
          </div>
        </div>
      ) : !inventoryAccess.allowed ? (
        <div className="rounded-2xl border border-rose-800/70 bg-rose-950/25 p-4 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-mono font-semibold text-rose-300 uppercase tracking-wider">
              <Lock className="h-4 w-4 shrink-0 text-rose-400" />
              <span>No Access to Inventory</span>
            </span>
            <span className="shrink-0 whitespace-nowrap rounded-md border border-amber-800/70 bg-amber-950/70 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
              {inventoryAccess.requiredTierLabel}
            </span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            {inventoryAccess.reason ??
              "Users with no active role or Tier 1 (Citizen) cannot access merchant inventory."}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold uppercase text-cyan-300 flex items-center gap-1.5 min-w-0">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Merchant Inventory & Seeder</span>
              </span>
              <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-emerald-300">
                Active Listings: {listings.length}
              </span>
            </div>

            <p className="text-xs text-slate-400 leading-relaxed">
              Manage storefront inventory or seed sandbox listings into the MESH ledger.
            </p>

            <button
              type="button"
              disabled={effectiveFrozen}
              onClick={async () => {
                setStatusMsg(
                  "Seeding Virtual Market & Injecting 1M mBZR into Node..."
                );
                const res = await seedVirtualMarket();
                setStatusMsg(res.message);
                await fetchMarketData();
              }}
              className="w-full min-h-[44px] bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-4 py-2.5 rounded-xl font-mono text-xs font-semibold transition-colors duration-150 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
            >
              SEED VIRTUAL MARKET (1M mBZR)
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
