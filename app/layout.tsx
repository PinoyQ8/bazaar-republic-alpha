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
  maximumScale: 1,
  userScalable: false,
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
      <body className="bg-slate-950 text-slate-100 font-sans antialiased min-h-dvh flex flex-col items-center justify-start overflow-x-hidden">
        <AuthProvider>
          <PiSdkScript />
          <ClientHydrationGuard>
            <div className="w-full max-w-[384px] min-h-dvh flex flex-col relative border-x border-slate-900 shadow-2xl bg-slate-950">
              <TestnetNoticeBanner />
              <main className="flex-1 px-3 pt-3 pb-32 transition-all duration-200">
                {children}
                <footer className="mt-8 pt-3 border-t border-slate-900/80 flex items-center justify-between text-[10px] font-mono text-slate-500">
                  <span>BAZAAR REPUBLIC ALPHA</span>
                  <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-cyan-400">
                    v{APP_RELEASE_VERSION} • P{PROTOCOL_HORIZON}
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