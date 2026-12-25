"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { getLocalizedPrivacyDoc } from "@/lib/i18n/legal/privacyI18n";
import LanguageSwitcher from "@/components/i18n/LanguageSwitcher";

export default function PrivacyPage() {
  const { locale } = useLanguage();
  const doc = getLocalizedPrivacyDoc(locale);

  return (
    <main className="relative min-h-screen bg-black text-slate-300 p-6 md:p-12 font-sans pb-24 overflow-hidden selection:bg-green-500 selection:text-black">
      {/* SUB-SURFACE SECURITY WATERMARK */}
      <div
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none select-none flex flex-col items-center justify-center overflow-hidden z-0 opacity-[0.025] space-y-32"
      >
        <div className="text-[14vw] font-black tracking-[0.25em] text-white uppercase transform -rotate-12 whitespace-nowrap">
          BAZAAR REPUBLIC
        </div>
        <div className="text-[8vw] font-mono font-bold tracking-[0.3em] text-green-500 uppercase transform -rotate-12 whitespace-nowrap">
          NON-CUSTODIAL MESH
        </div>
      </div>

      <div className="relative z-10 max-w-3xl mx-auto space-y-8">
        {/* HEADER NAVIGATION & PROTOCOL BADGE */}
        <div className="flex flex-wrap justify-between items-center gap-3 border-b border-slate-900 pb-4">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-green-500 text-xs font-mono uppercase tracking-widest hover:text-green-400 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0 rtl:rotate-180" />
            <span>{doc.backToHub}</span>
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <LanguageSwitcher variant="select" />
            <div className="flex items-center gap-2 text-[10px] font-mono text-slate-500 uppercase tracking-wider">
              <span className="w-1.5 h-1.5 rounded-full bg-green-500 inline-block" />
              <span>{doc.docId}</span>
            </div>
          </div>
        </div>

        {/* DOCUMENT HEADER */}
        <div className="border-b border-slate-800 pb-6 mb-8 space-y-3">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-[0.12em] text-slate-100 uppercase">
              {doc.title}
            </h1>
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] font-mono text-slate-500 uppercase tracking-widest">
            <span className="text-green-500/90 font-semibold">
              {doc.statusLine}
            </span>
            <span>•</span>
            <span>{doc.lastUpdated}</span>
            <span>•</span>
            <span>{doc.scopeLine}</span>
          </div>
          {doc.governingNote && (
            <p className="rounded-lg border border-slate-800 bg-slate-950/80 px-3 py-2 text-xs text-slate-400 leading-relaxed">
              {doc.governingNote}
            </p>
          )}
        </div>

        {/* 1. NON-CUSTODIAL ARCHITECTURE */}
        <section className="p-4 rounded border border-green-500/30 bg-green-950/10 space-y-2 relative overflow-hidden backdrop-blur-sm">
          <div className="flex items-center gap-2">
            <span className="inline-block w-2 h-2 rounded-full bg-green-500 shrink-0" />
            <h2 className="text-xs font-bold text-green-400 uppercase tracking-widest font-mono">
              {doc.s1Title}
            </h2>
          </div>
          <p className="text-xs leading-relaxed text-slate-300">
            {doc.s1Body}
          </p>
        </section>

        {/* 2. DATA COLLECTED */}
        <section className="space-y-4">
          <h2 className="text-sm font-bold text-green-500 uppercase tracking-widest font-mono">
            {doc.s2Title}
          </h2>
          <p className="text-sm leading-relaxed text-slate-400">
            {doc.s2Intro}
          </p>
          <ul className="list-disc ps-5 text-sm leading-relaxed text-slate-400 space-y-2 marker:text-green-500/60">
            {doc.s2Bullets.map((item) => (
              <li key={item.label}>
                <strong className="text-slate-200">{item.label}</strong>{" "}
                {item.text}
              </li>
            ))}
          </ul>
        </section>

        {/* 3. HOW DATA IS USED */}
        <section className="space-y-4">
          <h2 className="text-sm font-bold text-green-500 uppercase tracking-widest font-mono">
            {doc.s3Title}
          </h2>
          <p className="text-sm leading-relaxed text-slate-400">
            {doc.s3Body}
          </p>
        </section>

        {/* 4. THIRD PARTIES & NO DATA BROKERING */}
        <section className="space-y-4">
          <h2 className="text-sm font-bold text-green-500 uppercase tracking-widest font-mono">
            {doc.s4Title}
          </h2>
          <p className="text-sm leading-relaxed text-slate-400">
            {doc.s4Body}
          </p>
        </section>

        {/* 5. RETENTION, REMOVAL & ON-CHAIN FINALITY */}
        <section className="space-y-4 border-s-2 border-slate-700 ps-4 py-2">
          <h2 className="text-sm font-bold text-slate-300 uppercase tracking-widest font-mono">
            {doc.s5Title}
          </h2>
          <p className="text-sm leading-relaxed text-slate-400">
            {doc.s5BodyPrefix}{" "}
            <Link
              href="https://github.com/PinoyQ8/bazaar-republic-alpha"
              target="_blank"
              rel="noreferrer"
              className="text-green-400 underline underline-offset-4"
            >
              {doc.s5RepoLabel}
            </Link>
            .
          </p>
          <p className="text-xs italic text-slate-500 mt-2">
            {doc.s5FinalityNote}
          </p>
        </section>

        {/* FOOTER */}
        <footer className="pt-10 mt-12 border-t border-slate-900 space-y-4">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 text-[11px] font-mono text-slate-500">
            <div>
              <p className="text-slate-400 font-semibold tracking-wider">
                {doc.footerTitle}
              </p>
              <p className="text-[10px] text-slate-600 mt-0.5 tracking-tight">
                {doc.footerSubtitle}
              </p>
            </div>
            <div className="flex items-center gap-4">
              <Link
                href="/terms"
                className="text-green-500 hover:text-green-400 underline underline-offset-4 tracking-wider"
              >
                {doc.termsLinkLabel}
              </Link>
            </div>
          </div>
        </footer>
      </div>
    </main>
  );
}