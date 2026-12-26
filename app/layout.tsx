import type { Metadata, Viewport } from 'next';
import './globals.css';
import { PwaProvider } from '@/components/PwaProvider';
import { AppShell } from '@/components/AppShell';

export const metadata: Metadata = {
  title: 'StatusPro — Private WhatsApp Status Optimizer',
  description:
    'Private, offline-first iPhone PWA for high-quality WhatsApp Status video and photo optimization. 100% on-device processing.',
  manifest: '/manifest.webmanifest',
  applicationName: 'StatusPro',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'StatusPro',
  },
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  viewportFit: 'cover',
  themeColor: '#0b0c0e',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="bg-[#0b0c0e] text-[#f3f4f6] antialiased selection:bg-[#159969]/30">
        <PwaProvider>
          <AppShell>{children}</AppShell>
        </PwaProvider>
      </body>
    </html>
  );
}
