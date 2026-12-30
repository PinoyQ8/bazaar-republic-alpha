// Location: app/layout.tsx
import './globals.css';
import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { AuthProvider } from '@/context/AuthContext';
import { RealmProvider } from '@/context/RealmContext';
import { LanguageProvider } from '@/context/LanguageContext';
import { PiSdkScript } from '@/app/components/PiSdkScript';
import ClientHydrationGuard from '@/components/ClientHydrationGuard';
import RootAppShell from '@/components/RootAppShell';
import { APP_RELEASE_VERSION, PROTOCOL_HORIZON } from '@/app/utils/meshConfig';
import { isMainnetHost, isTestnetHost, resolveIsMainnetClient } from '@/lib/pi/piClientEnv';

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

function resolveInitialMainnetFromHeaders(reqHeaders: Headers): boolean {
  const candidates = [
    reqHeaders.get('x-forwarded-host'),
    reqHeaders.get('host'),
    reqHeaders.get('origin'),
  ].filter((v): v is string => Boolean(v && v.trim()));

  for (const raw of candidates) {
    for (const part of raw.split(',')) {
      if (isMainnetHost(part)) return true;
    }
  }
  for (const raw of candidates) {
    for (const part of raw.split(',')) {
      if (isTestnetHost(part)) return false;
    }
  }

  return resolveIsMainnetClient(candidates[0] ?? '');
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const reqHeaders = await headers();
  const initialIsMainnet = resolveInitialMainnetFromHeaders(reqHeaders);

  const localeBootstrapScript = `try{var l=localStorage.getItem("bzr_locale")||localStorage.getItem("bazaar_locale");if(l==="en"||l==="tl"||l==="ar"||l==="es"||l==="id"||l==="zh"){document.documentElement.lang=l;document.documentElement.dir=l==="ar"?"rtl":"ltr";}else{document.documentElement.dir="ltr";}}catch(e){}`;

  return (
    <html
      lang="en"
      dir="ltr"
      suppressHydrationWarning
      className="dark"
      data-scroll-behavior="smooth"
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: localeBootstrapScript }} />
      </head>
      <body className="bg-slate-950 text-slate-100 font-sans antialiased min-h-dvh w-full overflow-x-hidden flex flex-col items-center justify-start">
        <RealmProvider initialIsMainnet={initialIsMainnet}>
          <LanguageProvider>
            <AuthProvider>
              <PiSdkScript />
              <ClientHydrationGuard>
                <RootAppShell
                  releaseVersion={APP_RELEASE_VERSION}
                  protocolHorizon={PROTOCOL_HORIZON}
                  initialIsMainnet={initialIsMainnet}
                >
                  {children}
                </RootAppShell>
              </ClientHydrationGuard>
            </AuthProvider>
          </LanguageProvider>
        </RealmProvider>
      </body>
    </html>
  );
}
