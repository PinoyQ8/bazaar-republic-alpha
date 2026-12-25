"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { useIsMainnet } from "@/context/RealmContext";
import { useLanguage } from "@/context/LanguageContext";

export default function WelcomeBanner() {
  const router = useRouter();
  const [showWelcome, setShowWelcome] = useState<boolean>(false);
  const isMainnet = useIsMainnet();
  const { t } = useLanguage();

  useEffect(() => {
    // Check if the Pioneer has visited before
    const hasVisited = localStorage.getItem("mesh_welcomed");
    if (!hasVisited) {
      setShowWelcome(true);
    }
  }, []);

  const handleAcknowledge = () => {
    localStorage.setItem("mesh_welcomed", "true");
    setShowWelcome(false);
    router.push("/academy");
  };

  if (!showWelcome) return null;

  return (
    <div className="fixed inset-0 z-100 bg-black/95 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto font-mono">
      <div className="max-w-xl w-full max-h-[85vh] flex flex-col justify-between border border-green-800/80 bg-slate-950 p-5 sm:p-6 rounded-xl shadow-[0_0_30px_rgba(16,185,129,0.15)] space-y-4 my-auto overflow-y-auto">
        
        {/* Header Indicator */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <span className="text-[11px] text-green-500 tracking-widest uppercase">{t("welcome.badge")}</span>
          <span className="w-2 h-2 rounded-full bg-green-500 animate-ping" />
        </div>

        {/* Body Copy */}
        <div className="space-y-3">
          <h1 className="text-lg sm:text-xl font-bold text-white">{t("welcome.title")}</h1>
          <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
            {t("welcome.body")}
          </p>
        </div>

        {/* System Matrix Card */}
        <div className="bg-black/80 border border-slate-900 p-3 sm:p-4 rounded-lg text-xs text-slate-400 space-y-1.5">
          <p>
            🔒 {t("welcome.nodeSecurity")}:{" "}
            <span className="text-emerald-400 font-bold">{t("welcome.active")}</span>
          </p>
          <p>
            🌐 {t("welcome.networkLayer")}:{" "}
            <span className="text-emerald-400 font-bold">
              {isMainnet ? t("banner.mainnet.title") : t("banner.testnet.title")}
            </span>
          </p>
          <p>
            ⚡ {t("welcome.actionRequired")}:{" "}
            <span className="text-yellow-500 font-medium">
              {isMainnet ? t("welcome.actionMainnet") : t("welcome.actionTestnet")}
            </span>
          </p>
        </div>

        {/* Action Button */}
        <div className="pt-2">
          <button
            type="button"
            onClick={handleAcknowledge}
            className="w-full py-3 bg-green-900/40 border border-green-700 text-green-400 hover:bg-green-900/60 active:scale-[0.98] text-xs sm:text-sm rounded-lg transition-all font-bold tracking-wide shadow-lg flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>{t("welcome.cta")}</span>
            <ArrowRight className="w-4 h-4 shrink-0 rtl:rotate-180" strokeWidth={2} />
          </button>
        </div>

      </div>
    </div>
  );
}