// Location: app/layout.tsx
import './globals.css';
import type { Metadata, Viewport } from 'next';
import { AuthProvider } from '@/context/AuthContext';
import { PiSdkScript } from '@/app/components/PiSdkScript';
import ClientHydrationGuard from '@/components/ClientHydrationGuard';
import RootAppShell from '@/components/RootAppShell';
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
            <RootAppShell
              releaseVersion={APP_RELEASE_VERSION}
              protocolHorizon={PROTOCOL_HORIZON}
            >
              {children}
            </RootAppShell>
          </ClientHydrationGuard>
        </AuthProvider>
      </body>
    </html>
  );
}
