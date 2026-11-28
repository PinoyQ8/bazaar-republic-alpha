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
    "🛡️ MESH Connected under Protocol 26.1. Ready for zk-circuit transaction."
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
        ? "📶 Switched to LAN Mode: local Wi-Fi / store intranet routing active."
        : "🌐 Switched to Web Mode: HTTPS / remote settlement routing active."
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
      `🛡️ Executing Protocol 25.2.2 zk-Circuit Transaction (${mode.toUpperCase()})...`
    );

    const res = await executeMarketTransaction(activeBuyerUid, merchantId, pricePi);
    const payload = res as any;

    if (payload?.success && payload?.receipt) {
      setStatusMsg(
        `✅ TX SECURED: ${payload.receipt.grossTotal.toFixed(2)} mBZR TOTAL. ` +
          `Breakdown ➔ [Unit Price: ${payload.receipt.unitPrice.toFixed(2)} | ` +
          `DAO Ops: ${payload.receipt.daoOperations.toFixed(2)} | ` +
          `Shield: ${payload.receipt.republicShield.toFixed(2)} | ` +
          `e-VAT: ${payload.receipt.eVat.toFixed(2)}]`
      );
    } else {
      setStatusMsg(`🚨 TX REJECTED: ${payload?.message || "Unknown Error"}`);
    }

    setIsLoading(false);
    await fetchMarketData();
  };

  return (
    <section className="min-h-screen bg-black text-emerald-400 p-4 pb-24 font-mono selection:bg-emerald-500 selection:text-black">
      {/* Header, RBAC Tier Badge & LAN / Web Switch */}
      <div className="flex flex-col gap-3 mb-5 border-b border-emerald-900 pb-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[10px] tracking-widest text-emerald-500 uppercase flex items-center gap-1.5">
              <Store className="h-3.5 w-3.5" />
              PROTOCOL 26.1 // SECURE GATEWAY
            </div>
            <h1 className="text-lg font-bold text-white tracking-wider mt-1">
              E-NETWORK MARKETPLACE
            </h1>
            <p className="text-[11px] text-emerald-600 mt-0.5">
              Quad-Ledger Taxation & zk-Circuit Verification Active
            </p>
          </div>

          <span
            className={`shrink-0 rounded border px-2 py-0.5 text-[9px] font-bold ${tierMeta.badgeClass}`}
          >
            {tierMeta.shortLabel}
          </span>
        </div>

        {/* Merged LAN Mode / Web Mode Toggle */}
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-900/70 bg-emerald-950/15 p-2">
          <div className="grid grid-cols-2 gap-1.5 flex-1">
            <button
              type="button"
              onClick={() => handleModeSwitch("lan")}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2 text-[11px] font-bold transition-colors cursor-pointer ${
                isLan
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/50"
                  : "bg-black/60 text-emerald-700 border border-emerald-950 hover:text-emerald-400"
              }`}
            >
              <Wifi className="h-3.5 w-3.5" />
              <span>LAN Mode</span>
            </button>

            <button
              type="button"
              onClick={() => handleModeSwitch("web")}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2 text-[11px] font-bold transition-colors cursor-pointer ${
                isWeb
                  ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/50"
                  : "bg-black/60 text-emerald-700 border border-emerald-950 hover:text-cyan-300"
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              <span>Web Mode</span>
            </button>
          </div>

          <span
            className={`shrink-0 rounded px-2 py-1 text-[9px] font-bold uppercase ${
              canRunOnChainEscrow
                ? "bg-cyan-950/80 text-cyan-300 border border-cyan-800/70"
                : "bg-amber-950/80 text-amber-300 border border-amber-800/70"
            }`}
          >
            {isSecureContext ? "HTTPS" : "LAN HTTP"}
          </span>
        </div>

        {/* Market Catalog vs. Gated Inventory */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("MARKET")}
            className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-bold cursor-pointer transition-colors ${
              activeTab === "MARKET"
                ? "border-emerald-500 bg-emerald-950/70 text-emerald-300"
                : "border-emerald-900/60 bg-black text-emerald-600 hover:border-emerald-700"
            }`}
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            Market Catalog
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("INVENTORY")}
            className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-bold cursor-pointer transition-colors ${
              activeTab === "INVENTORY"
                ? inventoryAccess.allowed
                  ? "border-cyan-500 bg-cyan-950/60 text-cyan-300"
                  : "border-rose-700 bg-rose-950/40 text-rose-300"
                : "border-emerald-900/60 bg-black text-emerald-600 hover:border-emerald-700"
            }`}
          >
            <Package className="h-3.5 w-3.5" />
            Inventory
            {!inventoryAccess.allowed && <Lock className="h-3 w-3 text-amber-400" />}
          </button>
        </div>
      </div>

      {/* Telemetry Banner */}
      <div className="bg-emerald-950/20 border border-emerald-800/80 p-3.5 rounded-lg mb-5 text-xs text-emerald-300 flex items-start gap-2.5">
        <span className="w-2 h-2 mt-1 rounded-full bg-emerald-400 animate-pulse shrink-0" />
        <div className="leading-relaxed">
          <span className="font-bold text-white uppercase tracking-wider">
            Telemetry Adjudicator:
          </span>{" "}
          {statusMsg}
        </div>
      </div>

      {activeTab === "MARKET" ? (
        <div className="space-y-4">
          {/* Pull-Down Category & Sort Controls */}
          <div className="rounded-xl border border-emerald-900/70 bg-emerald-950/15 p-3 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-[10px] uppercase tracking-wider text-emerald-500 flex items-center gap-1">
                  <Filter className="h-3 w-3" />
                  Catalog Category
                </span>
                <div className="relative">
                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="w-full appearance-none rounded-lg border border-emerald-800/80 bg-black px-3 py-2 pr-8 text-xs text-emerald-200 focus:border-emerald-400 focus:outline-none cursor-pointer"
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
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-emerald-400" />
                </div>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[10px] uppercase tracking-wider text-cyan-400">
                  Sort Valuation
                </span>
                <div className="relative">
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as CatalogSortOption)}
                    className="w-full appearance-none rounded-lg border border-emerald-900/80 bg-black px-3 py-2 pr-8 text-xs text-emerald-200 focus:border-cyan-400 focus:outline-none cursor-pointer"
                  >
                    <option value="DEFAULT">Newest First</option>
                    <option value="PRICE_ASC">Price: Low → High (Pi)</option>
                    <option value="PRICE_DESC">Price: High → Low (Pi)</option>
                    <option value="MBZR_DESC">Fuel Value: High → Low (mBZR)</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-emerald-400" />
                </div>
              </label>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-emerald-600" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter by title, listing ID, or node..."
                  className="w-full rounded-lg border border-emerald-900/80 bg-black pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-emerald-700 focus:border-emerald-500 focus:outline-none"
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
                  className="shrink-0 rounded-lg border border-emerald-800 px-2.5 py-1.5 text-[10px] font-bold uppercase text-emerald-300 hover:bg-emerald-950/60 cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          {/* Active Listings */}
          <div className="grid grid-cols-1 gap-4">
            {filteredListings.length === 0 ? (
              <div className="text-center py-10 px-4 border border-dashed border-emerald-900/60 rounded-lg text-emerald-600 text-xs space-y-2">
                <p>
                  {listings.length === 0
                    ? "NO ACTIVE LISTINGS FOUND ON THE MESH."
                    : "NO LISTINGS MATCH THE SELECTED FILTER."}
                </p>
                <p className="text-[10px] text-emerald-700">
                  {listings.length === 0
                    ? inventoryAccess.allowed
                      ? 'Open the "Inventory" tab to seed or publish listings.'
                      : "A Tier 2+ Merchant node must publish listings to populate the catalog."
                    : "Select another category or click Reset above."}
                </p>
              </div>
            ) : (
              filteredListings.map((item) => (
                <div
                  key={item.listingId}
                  className="bg-emerald-950/10 border border-emerald-900/60 p-4 rounded-lg flex flex-col justify-between hover:border-emerald-700/60 transition-all"
                >
                  <div>
                    <div className="text-[10px] text-emerald-500 tracking-wider uppercase mb-1">
                      {item.serviceCategory} // ID: {item.listingId}
                    </div>
                    <h3 className="text-base font-bold text-white mb-1.5">{item.title}</h3>
                    <p className="text-xs text-emerald-300/70 mb-4 leading-relaxed">
                      {item.description}
                    </p>
                  </div>

                  <div className="border-t border-emerald-900/50 pt-3 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[9px] text-emerald-500 uppercase">Valuation</div>
                      <div className="text-sm font-bold text-white">
                        {item.pricePi} Pi{" "}
                        <span className="text-[10px] text-emerald-400 font-normal">
                          ({(item.pricePi * 1000).toLocaleString()} mBZR)
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isLoading || effectiveFrozen}
                      onClick={() => handlePurchase(item.providerId, item.pricePi)}
                      className="bg-emerald-500 hover:bg-emerald-400 text-black px-3.5 py-2 rounded text-xs font-bold transition-all disabled:opacity-50 cursor-pointer shadow-md shadow-emerald-500/10 shrink-0"
                    >
                      ⚡ EXECUTE CONTRACT
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : !inventoryAccess.allowed ? (
        <div className="rounded-xl border border-rose-900/60 bg-rose-950/20 p-5 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-bold text-rose-400 uppercase tracking-wider">
              <Lock className="h-4 w-4 shrink-0" />
              No Access to Inventory
            </span>
            <span className="rounded border border-amber-700/70 bg-amber-950/70 px-2 py-0.5 text-[9px] font-bold text-amber-300">
              {inventoryAccess.requiredTierLabel}
            </span>
          </div>
          <p className="text-[11px] text-slate-300 leading-relaxed">
            {inventoryAccess.reason ??
              "Users with no active role or Tier 1 (Citizen) cannot access merchant inventory."}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-xl border border-cyan-900/60 bg-cyan-950/20 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase text-cyan-300 flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5" />
                Merchant Inventory & Seeder
              </span>
              <span className="text-[10px] text-emerald-400">
                Active Listings: {listings.length}
              </span>
            </div>

            <p className="text-[11px] text-zinc-300 leading-relaxed">
              Manage storefront inventory or seed sandbox listings into the MESH ledger.
            </p>

            <button
              type="button"
              disabled={effectiveFrozen}
              onClick={async () => {
                setStatusMsg(
                  "🌱 Seeding Virtual Market & Injecting 1M mBZR into Node..."
                );
                const res = await seedVirtualMarket();
                setStatusMsg(res.message);
                await fetchMarketData();
              }}
              className="w-full bg-emerald-950/80 border border-emerald-500 text-emerald-400 hover:bg-emerald-400 hover:text-black px-4 py-2.5 rounded text-xs font-bold transition-all shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              ⚡ SEED VIRTUAL MARKET (1M mBZR)
            </button>
          </div>
        </div>
      )}
    </section>
  );
}