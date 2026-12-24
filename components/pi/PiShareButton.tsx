// Location: components/pi/PiShareButton.tsx
"use client";

import React, { useCallback, useState } from "react";
import { Check, Share2 } from "lucide-react";
import {
  ensurePiSdkInitialized,
  resolveIsMainnetClient,
} from "@/lib/pi/piClientEnv";
import { useLanguage } from "@/context/LanguageContext";

export interface PiShareButtonProps {
  /** Optional relative path appended to the canonical .pinet.com URL (e.g. "/dashboard/marketplace") */
  path?: string;
  /** Custom dialog title (defaults to "Bazaar Republic · Native Pi Marketplace") */
  title?: string;
  /** Custom share message body (the canonical PiNet link is automatically appended) */
  message?: string;
  /** Visual layout: compact inline button or full-width dashboard invite card */
  variant?: "compact" | "card";
  /** Optional button label override */
  label?: string;
}

const MAINNET_PINET_ORIGIN = "https://bazaardao6650.pinet.com";
const TESTNET_PINET_ORIGIN = "https://bazaarrepublic3496.pinet.com";

function buildSharePayload(opts: {
  path?: string;
  title?: string;
  message?: string;
}) {
  const isMainnet = resolveIsMainnetClient();
  const baseOrigin = isMainnet ? MAINNET_PINET_ORIGIN : TESTNET_PINET_ORIGIN;
  const cleanPath =
    opts.path && opts.path.startsWith("/") ? opts.path : "";
  const url = `${baseOrigin}${cleanPath}`;

  const title =
    opts.title ||
    (isMainnet
      ? "Bazaar Republic · Pi Mainnet Escrow"
      : "Bazaar Republic Academy · Pi Testnet");

  const body =
    opts.message ||
    (isMainnet
      ? "Trade in native Pi with 48h escrow protection and SoloHost fulfillment on Bazaar Republic."
      : "Explore Bazaar Republic Academy & Testnet Pi escrow labs.");

  return {
    isMainnet,
    url,
    title,
    fullMessage: `${body}\n${url}`,
  };
}

export default function PiShareButton({
  path = "",
  title,
  message,
  variant = "compact",
  label,
}: PiShareButtonProps) {
  const { t } = useLanguage();
  const [feedback, setFeedback] = useState<string | null>(null);

  const flashFeedback = useCallback((text: string) => {
    setFeedback(text);
    setTimeout(() => {
      setFeedback((prev) => (prev === text ? null : prev));
    }, 2500);
  }, []);

  const handleShare = useCallback(async () => {
    const payload = buildSharePayload({ path, title, message });

    // 1. Prefer native Pi Browser SDK share dialog (supports Pi App Invite / Ecosystem sharing)
    try {
      const pi = typeof window !== "undefined" ? window.Pi : undefined;
      if (pi && typeof pi.openShareDialog === "function") {
        ensurePiSdkInitialized(pi);
        pi.openShareDialog(payload.title, payload.fullMessage);
        flashFeedback(t("share.toast.opened"));
        return;
      }
    } catch (err: unknown) {
      console.warn("[PI_SHARE_DIALOG_WARN]", err);
    }

    // 2. Fallback to standard Web Share API on mobile/desktop browsers
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({
          title: payload.title,
          text: payload.fullMessage,
          url: payload.url,
        });
        flashFeedback(t("share.toast.shared"));
        return;
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") {
        return;
      }
    }

    // 3. Fallback to clipboard copy
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(payload.url);
        flashFeedback(t("share.toast.copied"));
        return;
      }
    } catch {
      // Ignore clipboard failures in restricted frames
    }

    flashFeedback(t("share.toast.hint"));
  }, [path, title, message, flashFeedback, t]);

  if (variant === "card") {
    return (
      <section
        aria-label="Share Bazaar Republic"
        className="rounded-2xl border border-emerald-800/60 bg-slate-900 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="min-w-0 flex-1">
          <div className="font-mono text-xs font-semibold uppercase tracking-wider text-emerald-300">
            {t("share.cardTitle")}
          </div>
          <p className="text-xs text-slate-400 leading-snug mt-0.5">
            {t("share.cardDesc")}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleShare()}
          className="w-full sm:w-auto shrink-0 whitespace-nowrap min-h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-mono text-xs font-bold px-3.5 py-2 inline-flex items-center justify-center gap-1.5 transition-colors duration-150 cursor-pointer"
        >
          {feedback ? (
            <>
              <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={2.25} />
              <span>{feedback}</span>
            </>
          ) : (
            <>
              <Share2 className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
              <span>{label || t("share.buttonApp")}</span>
            </>
          )}
        </button>
      </section>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void handleShare()}
      aria-label={label || "Share on Pi Browser"}
      className="shrink-0 whitespace-nowrap min-h-9 rounded-lg border border-emerald-700/70 bg-emerald-950/50 hover:bg-emerald-900/50 text-emerald-200 font-mono text-[11px] font-semibold px-2.5 py-1 inline-flex items-center gap-1.5 transition-colors duration-150 cursor-pointer"
    >
      {feedback ? (
        <>
          <Check className="w-3.5 h-3.5 shrink-0 text-emerald-300" strokeWidth={2.25} />
          <span>{feedback}</span>
        </>
      ) : (
        <>
          <Share2 className="w-3.5 h-3.5 shrink-0 text-emerald-300" strokeWidth={2} />
          <span>{label || t("share.buttonCompact")}</span>
        </>
      )}
    </button>
  );
}
