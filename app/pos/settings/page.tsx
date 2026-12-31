// Location: app/pos/settings/page.tsx
"use client";

import React, { useEffect, useId, useMemo, useState } from "react";
import QRCode from "qrcode";
import { Globe, QrCode, Settings, ShieldAlert, Wifi, WifiOff } from "lucide-react";
import { usePos } from "@/components/pos/PosContext";
import { useMarketplaceMode } from "@/hooks/useMarketplaceMode";
import {
  evaluateCountryAdaptiveTax,
  listSupportedCountryTaxProfiles,
} from "@/lib/fiscal/countryAdaptiveTaxEngine";
import PioneerThemeSwitcher from "@/components/theme/PioneerThemeSwitcher";

const CURRENCIES = ["PI", "USD", "PHP", "KWD", "EUR"] as const;

export default function PosSettingsPage() {
  const { staff } = usePos();
  const {
    solohostMode,
    lanIp,
    lanPort,
    lanOrigin,
    publicOrigin,
    wanReachable,
    wanAvailable,
    vaultContractId,
    refreshMode,
  } = useMarketplaceMode();

  const uid = useId();
  const countryProfiles = useMemo(() => listSupportedCountryTaxProfiles(), []);
  const [storeName, setStoreName] = useState("My Bazaar Store");
  const [fiatCurrency, setFiatCurrency] = useState("PI");
  const [countryPreset, setCountryPreset] = useState("CUSTOM");
  const [smeExempt, setSmeExempt] = useState(false);
  const [taxRateBps, setTaxRateBps] = useState("0");
  const [piFiatRate, setPiFiatRate] = useState("1");
  const [defaultSaleMode, setDefaultSaleMode] = useState<"INSTANT_POS" | "ESCROW_48H">(
    "INSTANT_POS"
  );
  const [allowOfflineCash, setAllowOfflineCash] = useState(true);
  const [allowOfflineTab, setAllowOfflineTab] = useState(false);
  const [receiptHeader, setReceiptHeader] = useState("");
  const [receiptFooter, setReceiptFooter] = useState(
    "Thank you for supporting local SoloHost commerce!"
  );
  const [u2uWalletAddress, setU2uWalletAddress] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{
    tone: "ok" | "err";
    text: string;
  } | null>(null);
  const [menuQrDataUrl, setMenuQrDataUrl] = useState<string>("");

  const isAdmin =
    staff?.staffRole === "OWNER" || staff?.staffRole === "MANAGER";

  const guestMenuUrl =
    solohostMode === "remote" && publicOrigin
      ? `${publicOrigin}/store`
      : lanOrigin
      ? `${lanOrigin}/store`
      : typeof window !== "undefined"
      ? `${window.location.origin}/store`
      : "/store";

  useEffect(() => {
    void fetch("/api/pos/settings", {
      cache: "no-store",
      credentials: "include",
    })
      .then((r) => r.json())
      .then((data) => {
        const c = data?.config;
        if (!c) return;
        setStoreName(c.storeName || "My Bazaar Store");
        setFiatCurrency(c.fiatCurrency || "PI");
        const loadedCountry =
          typeof c.storeCountryCode === "string" &&
          c.storeCountryCode !== "UNSPECIFIED" &&
          c.merchantTaxStatus !== "CUSTOM_OVERRIDE"
            ? c.storeCountryCode
            : "CUSTOM";
        setCountryPreset(loadedCountry);
        setSmeExempt(c.merchantTaxStatus === "SME_EXEMPT");
        setTaxRateBps(String(c.taxRateBps ?? 0));
        setPiFiatRate(String(c.piFiatRate ?? 1));
        setDefaultSaleMode(
          c.defaultSaleMode === "ESCROW_48H" ? "ESCROW_48H" : "INSTANT_POS"
        );
        setAllowOfflineCash(c.allowOfflineCash !== false);
        setAllowOfflineTab(Boolean(c.allowOfflineTab));
        setReceiptHeader(c.receiptHeader || "");
        setReceiptFooter(c.receiptFooter || "");
        setU2uWalletAddress(c.u2uWalletAddress || "");
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!guestMenuUrl || !guestMenuUrl.startsWith("http")) return;
    void QRCode.toDataURL(guestMenuUrl, { width: 200, margin: 2 })
      .then(setMenuQrDataUrl)
      .catch(() => {});
  }, [guestMenuUrl]);

  const activeTaxPreview = useMemo(() => {
    if (countryPreset === "CUSTOM") return null;
    return evaluateCountryAdaptiveTax({
      amountPi: 10,
      merchantCountry: countryPreset,
      supplyChannel: "COUNTER_POS",
      merchantTaxStatus: smeExempt ? "SME_EXEMPT" : "REGISTERED",
      trustScore: 85,
    });
  }, [countryPreset, smeExempt]);

  const handleCountryPresetChange = (nextCode: string) => {
    setCountryPreset(nextCode);
    if (nextCode === "CUSTOM") return;
    const q = evaluateCountryAdaptiveTax({
      amountPi: 10,
      merchantCountry: nextCode,
      supplyChannel: "COUNTER_POS",
      merchantTaxStatus: smeExempt ? "SME_EXEMPT" : "REGISTERED",
      trustScore: 85,
    });
    setTaxRateBps(String(q.effectiveCountryTaxBps));
  };

  const handleSmeToggle = (checked: boolean) => {
    setSmeExempt(checked);
    if (countryPreset === "CUSTOM") return;
    const q = evaluateCountryAdaptiveTax({
      amountPi: 10,
      merchantCountry: countryPreset,
      supplyChannel: "COUNTER_POS",
      merchantTaxStatus: checked ? "SME_EXEMPT" : "REGISTERED",
      trustScore: 85,
    });
    setTaxRateBps(String(q.effectiveCountryTaxBps));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch("/api/pos/settings", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeName,
          fiatCurrency,
          storeCountryCode: countryPreset === "CUSTOM" ? "UNSPECIFIED" : countryPreset,
          merchantTaxStatus:
            countryPreset === "CUSTOM"
              ? "CUSTOM_OVERRIDE"
              : smeExempt
              ? "SME_EXEMPT"
              : "REGISTERED",
          taxRateBps: Number.parseInt(taxRateBps, 10) || 0,
          piFiatRate: Number.parseFloat(piFiatRate) || 1,
          defaultSaleMode,
          allowOfflineCash,
          allowOfflineTab,
          receiptHeader,
          receiptFooter,
          u2uWalletAddress: u2uWalletAddress.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setNotice({
          tone: "err",
          text: data?.error || "Failed to save store settings.",
        });
        return;
      }
      setNotice({ tone: "ok", text: "Store configuration saved to local MongoDB." });
      refreshMode();
    } finally {
      setSaving(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="max-w-lg rounded-2xl border border-rose-800/70 bg-rose-950/25 p-5 flex items-start gap-3 text-xs text-rose-200">
        <ShieldAlert className="h-5 w-5 text-rose-400 shrink-0" />
        <div>
          <div className="font-semibold">Manager or Owner Access Required</div>
          <p className="text-slate-300 mt-1">
            Only Owners and Managers can update store tax, currency, and receipt settings.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-5 items-start">
      <form
        onSubmit={handleSave}
        className="rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4"
      >
        <h1 className="font-mono text-xs font-semibold uppercase tracking-wider text-emerald-300 flex items-center gap-2">
          <Settings className="h-4 w-4" />
          <span>Store Configuration</span>
        </h1>

        {notice && (
          <div
            role="status"
            className={`rounded-xl border p-3 text-xs ${
              notice.tone === "ok"
                ? "border-emerald-800/70 bg-emerald-950/40 text-emerald-200"
                : "border-rose-800/70 bg-rose-950/40 text-rose-200"
            }`}
          >
            {notice.text}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <label className="space-y-1 sm:col-span-2">
            <span className="font-mono text-[10px] uppercase text-slate-400">
              Store Name
            </span>
            <input
              type="text"
              required
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100"
            />
          </label>

          <label className="space-y-1 sm:col-span-2">
            <span className="font-mono text-[10px] uppercase text-emerald-300">
              Direct U2U Receiving Pi Wallet Address (Public Key G...)
            </span>
            <input
              type="text"
              value={u2uWalletAddress}
              onChange={(e) => setU2uWalletAddress(e.target.value)}
              placeholder="G... (56-char Pi Wallet public key for instant in-store U2U QR)"
              className="w-full min-h-[42px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            <span className="block text-[11px] text-slate-400">
              Public address only — never enter a passphrase or secret seed. Used by Counter POS Horizon watcher on Mainnet &amp; Testnet.
            </span>
          </label>

          <label className="space-y-1">
            <span className="font-mono text-[10px] uppercase text-slate-400">
              Display Currency
            </span>
            <select
              value={fiatCurrency}
              onChange={(e) => setFiatCurrency(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>

          <div className="space-y-1">
            <label
              htmlFor={`${uid}-country-tax`}
              className="block font-mono text-[10px] uppercase text-emerald-300"
            >
              Adaptive Country Tax Preset
            </label>
            <select
              id={`${uid}-country-tax`}
              name="countryTaxPreset"
              value={countryPreset}
              onChange={(e) => handleCountryPresetChange(e.target.value)}
              className="w-full min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
            >
              <option value="CUSTOM">Manual / Custom Store Rate</option>
              {countryProfiles.map((p) => (
                <option key={p.countryCode} value={p.countryCode}>
                  {p.countryCode} · {p.countryName} ({(p.standardRateBps / 100).toFixed(1)}% {p.regime})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor={`${uid}-tax-bps`}
              className="block font-mono text-[10px] uppercase text-slate-400"
            >
              Tax / VAT (Basis Points, 500 = 5%)
            </label>
            <input
              id={`${uid}-tax-bps`}
              name="taxRateBps"
              type="number"
              min="0"
              max="5000"
              aria-describedby={activeTaxPreview ? `${uid}-tax-preview` : undefined}
              value={taxRateBps}
              onChange={(e) => {
                setCountryPreset("CUSTOM");
                setTaxRateBps(e.target.value);
              }}
              className="w-full min-h-11 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs tabular-nums text-slate-100"
            />
          </div>

          {countryPreset !== "CUSTOM" && activeTaxPreview && (
            <div
              id={`${uid}-tax-preview`}
              className="sm:col-span-2 rounded-xl border border-emerald-800/60 bg-slate-950 p-3 space-y-2 text-[11px]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                <span className="text-emerald-300 font-semibold">
                  {activeTaxPreview.profile.taxAuthorityLabel} ·{" "}
                  {(activeTaxPreview.effectiveCountryTaxBps / 100).toFixed(2)}% (
                  {activeTaxPreview.nexusRule})
                </span>
                <span className="text-cyan-300">
                  Protocol Levy Cushion: -
                  {(
                    activeTaxPreview.protocolLevy.countryTaxCushionRebateBps / 100
                  ).toFixed(2)}
                  % → Net Levy{" "}
                  {(
                    activeTaxPreview.protocolLevy.effectiveProtocolLevyBps / 100
                  ).toFixed(2)}
                  %
                </span>
              </div>
              {activeTaxPreview.profile.smeAnnualThresholdMajor > 0 && (
                <div className="flex items-center gap-2">
                  <input
                    id={`${uid}-sme-exempt`}
                    name="smeExempt"
                    type="checkbox"
                    checked={smeExempt}
                    onChange={(e) => handleSmeToggle(e.target.checked)}
                    className="accent-emerald-500 h-4 w-4 shrink-0"
                  />
                  <label
                    htmlFor={`${uid}-sme-exempt`}
                    className="text-slate-300 cursor-pointer"
                  >
                    Small Merchant below statutory{" "}
                    {activeTaxPreview.profile.localCurrency}{" "}
                    {activeTaxPreview.profile.smeAnnualThresholdMajor.toLocaleString()}{" "}
                    threshold (0% SME VAT/GST exempt)
                  </label>
                </div>
              )}
              <p className="text-[10px] text-slate-400">
                Non-custodial statutory reserve: 100% of collected country tax remains with your store settlement wallet for local remittance.
              </p>
            </div>
          )}

          <label className="space-y-1">
            <span className="font-mono text-[10px] uppercase text-slate-400">
              Reference Pi → Fiat Rate
            </span>
            <input
              type="number"
              step="0.01"
              min="0.0001"
              value={piFiatRate}
              onChange={(e) => setPiFiatRate(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs tabular-nums text-slate-100"
            />
          </label>

          <label className="space-y-1">
            <span className="font-mono text-[10px] uppercase text-slate-400">
              Default Sale Mode
            </span>
            <select
              value={defaultSaleMode}
              onChange={(e) =>
                setDefaultSaleMode(
                  e.target.value as "INSTANT_POS" | "ESCROW_48H"
                )
              }
              className="w-full min-h-[42px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
            >
              <option value="INSTANT_POS">Instant Counter POS</option>
              <option value="ESCROW_48H">48-Hour Protected Escrow</option>
            </select>
          </label>

          <label className="space-y-1 sm:col-span-2">
            <span className="font-mono text-[10px] uppercase text-slate-400">
              Receipt Header (Address / Phone)
            </span>
            <input
              type="text"
              value={receiptHeader}
              onChange={(e) => setReceiptHeader(e.target.value)}
              placeholder="123 Main St · Store Wi-Fi Counter"
              className="w-full min-h-[42px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100"
            />
          </label>

          <label className="space-y-1 sm:col-span-2">
            <span className="font-mono text-[10px] uppercase text-slate-400">
              Receipt Footer Message
            </span>
            <input
              type="text"
              value={receiptFooter}
              onChange={(e) => setReceiptFooter(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100"
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-4 text-xs pt-1">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={allowOfflineCash}
              onChange={(e) => setAllowOfflineCash(e.target.checked)}
              className="accent-emerald-500"
            />
            <span>Allow Offline Cash Checkout</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={allowOfflineTab}
              onChange={(e) => setAllowOfflineTab(e.target.checked)}
              className="accent-emerald-500"
            />
            <span>Allow Offline House Tab</span>
          </label>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="min-h-[46px] px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm cursor-pointer disabled:opacity-50"
        >
          {saving ? "Saving..." : "Save Store Configuration"}
        </button>
      </form>

      {/* Runtime Network & Guest Menu QR Card */}
      <aside className="space-y-4">
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
              {wanAvailable ? (
                <Globe className="h-3.5 w-3.5" />
              ) : (
                <WifiOff className="h-3.5 w-3.5 text-amber-400" />
              )}
              <span>SoloHost Runtime Mode</span>
            </span>
            <span className="rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-[10px] uppercase text-emerald-300">
              {solohostMode}
            </span>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1.5 font-mono text-[11px] text-slate-300">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">WAN Probe</span>
              <span className={wanReachable ? "text-emerald-300" : "text-amber-300"}>
                {wanReachable ? "ONLINE" : "OFFLINE"}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">LAN IP:Port</span>
              <span>{lanIp ? `${lanIp}:${lanPort}` : "Unset"}</span>
            </div>
            <div className="pt-1 border-t border-slate-800/80 break-all">
              <span className="text-slate-500 block">LAN Origin</span>
              <span className="text-emerald-300">{lanOrigin || "—"}</span>
            </div>
            <div className="break-all">
              <span className="text-slate-500 block">Public HTTPS Origin</span>
              <span className="text-cyan-300">{publicOrigin || "—"}</span>
            </div>
            <div className="break-all">
              <span className="text-slate-500 block">Buyer Vault Contract</span>
              <span className="text-slate-400 text-[10px]">
                {vaultContractId || "—"}
              </span>
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3 text-center">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-emerald-300 flex items-center justify-center gap-1.5">
            <QrCode className="h-3.5 w-3.5" />
            <span>Guest LAN Menu QR (/store)</span>
          </div>
          {menuQrDataUrl ? (
            <div className="inline-block rounded-xl bg-white p-3">
              <img
                src={menuQrDataUrl}
                alt="Guest Store Menu QR"
                className="w-40 h-40 object-contain"
              />
            </div>
          ) : (
            <div className="py-6 font-mono text-xs text-slate-500">
              Generating menu QR...
            </div>
          )}
          <div className="font-mono text-[10px] text-slate-400 break-all flex items-center justify-center gap-1">
            <Wifi className="h-3 w-3 text-emerald-400 shrink-0" />
            <span>{guestMenuUrl}</span>
          </div>
        </section>

        <PioneerThemeSwitcher variant="studio" />
      </aside>
    </div>
  );
}
