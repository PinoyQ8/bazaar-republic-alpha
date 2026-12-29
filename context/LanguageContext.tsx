// Location: context/LanguageContext.tsx
"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  DEFAULT_LOCALE,
  detectBrowserLocale,
  getLocaleMeta,
  isSupportedLocale,
  translateKey,
  type LocaleCode,
  type LocaleMeta,
  type TranslationKey,
} from "@/lib/i18n/translations";

const STORAGE_KEY = "bzr_locale";
const LEGACY_STORAGE_KEY = "bazaar_locale";
const AUTO_STORAGE_KEY = "bzr_locale_auto";

interface LanguageContextValue {
  locale: LocaleCode;
  meta: LocaleMeta;
  dir: "ltr" | "rtl";
  isRtl: boolean;
  autoDetect: boolean;
  detectedLocale: LocaleCode;
  setLocale: (next: LocaleCode) => void;
  setAutoDetect: (enabled: boolean) => void;
  resetToDefault: () => void;
  t: (key: TranslationKey) => string;
}

const LanguageContext = createContext<LanguageContextValue>({
  locale: DEFAULT_LOCALE,
  meta: getLocaleMeta(DEFAULT_LOCALE),
  dir: "ltr",
  isRtl: false,
  autoDetect: false,
  detectedLocale: DEFAULT_LOCALE,
  setLocale: () => {},
  setAutoDetect: () => {},
  resetToDefault: () => {},
  t: (key) => translateKey(DEFAULT_LOCALE, key),
});

export function LanguageProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  // Always start in English for SSR & first client paint to avoid hydration mismatches.
  const [locale, setLocaleState] = useState<LocaleCode>(DEFAULT_LOCALE);
  const [autoDetect, setAutoDetectState] = useState<boolean>(false);
  const [detectedLocale, setDetectedLocale] = useState<LocaleCode>(DEFAULT_LOCALE);
  const [hydrated, setHydrated] = useState<boolean>(false);

  useEffect(() => {
    const phoneLocale = detectBrowserLocale();
    setDetectedLocale(phoneLocale);
    let initialLocale: LocaleCode = DEFAULT_LOCALE;

    try {
      const savedAuto = window.localStorage.getItem(AUTO_STORAGE_KEY) === "true";
      if (savedAuto) {
        setAutoDetectState(true);
        initialLocale = phoneLocale;
      } else {
        const saved =
          window.localStorage.getItem(STORAGE_KEY) ||
          window.localStorage.getItem(LEGACY_STORAGE_KEY);

        if (saved && isSupportedLocale(saved)) {
          initialLocale = saved;
        }
      }
    } catch {
      // Ignore storage access errors in restricted WebViews
    }

    const initialMeta = getLocaleMeta(initialLocale);
    if (typeof document !== "undefined") {
      document.documentElement.lang = initialMeta.code;
      document.documentElement.dir = initialMeta.dir;
    }
    setLocaleState(initialLocale);
    setHydrated(true);
  }, []);

  const meta = useMemo(() => getLocaleMeta(locale), [locale]);

  useEffect(() => {
    if (!hydrated || typeof document === "undefined") return;
    document.documentElement.lang = meta.code;
    document.documentElement.dir = meta.dir;
  }, [meta, hydrated]);

 const setLocale = useCallback((next: LocaleCode) => {
  if (!isSupportedLocale(next)) return;
  setAutoDetectState(false);
  setLocaleState(next);
  try {
    window.localStorage.setItem(AUTO_STORAGE_KEY, "false");
    window.localStorage.setItem(STORAGE_KEY, next);
    window.localStorage.setItem(LEGACY_STORAGE_KEY, next); // optional mirror
  } catch {
    // Ignore storage access errors
  }
}, []);

  const setAutoDetect = useCallback((enabled: boolean) => {
    setAutoDetectState(enabled);
    if (enabled) {
      const phoneLocale = detectBrowserLocale();
      setDetectedLocale(phoneLocale);
      setLocaleState(phoneLocale);
      try {
        window.localStorage.setItem(AUTO_STORAGE_KEY, "true");
        window.localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Ignore storage access errors
      }
    } else {
      try {
        window.localStorage.setItem(AUTO_STORAGE_KEY, "false");
      } catch {
        // Ignore storage access errors
      }
    }
  }, []);

  const resetToDefault = useCallback(() => {
    setAutoDetectState(false);
    setLocaleState(DEFAULT_LOCALE);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      window.localStorage.removeItem(AUTO_STORAGE_KEY);
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const t = useCallback(
    (key: TranslationKey) => translateKey(locale, key),
    [locale]
  );

  const value = useMemo<LanguageContextValue>(
    () => ({
      locale,
      meta,
      dir: meta.dir,
      isRtl: meta.dir === "rtl",
      autoDetect,
      detectedLocale,
      setLocale,
      setAutoDetect,
      resetToDefault,
      t,
    }),
    [
      locale,
      meta,
      autoDetect,
      detectedLocale,
      setLocale,
      setAutoDetect,
      resetToDefault,
      t,
    ]
  );

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}
