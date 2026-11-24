import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import { Unbounded, Manrope } from 'next/font/google';
import './globals.css';
import TgInit from '@/components/TgInit';
import Fx from '@/components/Fx';
import { BRAND } from '@/lib/config';

const unbounded = Unbounded({ subsets: ['latin', 'cyrillic'], variable: '--font-unbounded', display: 'swap' });
const manrope = Manrope({ subsets: ['latin', 'cyrillic'], variable: '--font-manrope', display: 'swap' });

export const metadata: Metadata = {
  title: BRAND,
  description: `${BRAND} — выкуп и доставка товаров из Китая`,
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  viewportFit: 'cover',
  themeColor: '#061317',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" className={`${unbounded.variable} ${manrope.variable}`}>
      <body>
        <Script src="https://telegram.org/js/telegram-web-app.js" strategy="beforeInteractive" />
        <TgInit />
        <Fx />
        {children}
      </body>
    </html>
  );
}