// Location: app/layout.tsx
import './globals.css';
import type { Metadata, Viewport } from 'next';
import { AuthProvider } from '@/context/AuthContext';
import { PiSdkScript } from '@/app/components/PiSdkScript';
import { TestnetNoticeBanner } from '@/components/TestnetNoticeBanner';
import MeshMobileNav from '@/components/MeshMobileNav';
import ClientHydrationGuard from '@/components/ClientHydrationGuard';
import DemoTourPill from '@/components/DemoTourPill';
import { APP_RELEASE_VERSION, PROTOCOL_HORIZON } from '@/app/utils/meshConfig';

export const metadata: Metadata = {
  title: `Project Bazaar DAO v${APP_RELEASE_VERSION} | MESH Protocol`,
  description: 'Decentralized Autonomous Marketplace & Pioneer Verification Grid',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#020617',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark" data-scroll-behavior="smooth">
      <body className="bg-slate-950 text-slate-100 font-sans antialiased min-h-dvh w-full overflow-x-hidden flex flex-col items-center justify-start">
        <AuthProvider>
          <PiSdkScript />
          <ClientHydrationGuard>
            <div className="w-full max-w-lg min-h-dvh flex flex-col relative bg-slate-950 overflow-x-hidden sm:border-x sm:border-slate-800/80">
              <TestnetNoticeBanner />
              <main className="flex-1 w-full min-w-0 px-3 sm:px-4 pt-3 pb-[calc(5.5rem+env(safe-area-inset-bottom))]">
                {children}
                <footer className="mt-8 pt-3 border-t border-slate-800/80 flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
                  <span className="min-w-0 truncate">BAZAAR REPUBLIC ALPHA</span>
                  <span className="shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 text-cyan-300">
                    v{APP_RELEASE_VERSION} · P{PROTOCOL_HORIZON}
                  </span>
                </footer>
              </main>
              <DemoTourPill />
              <MeshMobileNav />
            </div>
          </ClientHydrationGuard>
        </AuthProvider>
      </body>
    </html>
  );
}
