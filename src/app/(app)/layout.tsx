import { requireUser } from '@/lib/auth';
import BottomNav from '@/components/BottomNav';
import StickerBackground from '@/components/StickerBackground';
import { BRAND } from '@/lib/config';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireUser();
  return (
    <>
      <StickerBackground />
      <header className="topbar">
        <div className="topbar-in">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.jpg" alt="" className="logo-sm" width={32} height={32} />
          <span className="brand">{BRAND}</span>
        </div>
      </header>
      <div className="app">{children}</div>
      <BottomNav />
    </>
  );
}