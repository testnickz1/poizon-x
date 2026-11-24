import { requireUser } from '@/lib/auth';
import BottomNav from '@/components/BottomNav';
import StickerBackground from '@/components/StickerBackground';
import Link from 'next/link';
import { Wallet } from 'lucide-react';
import { BRAND } from '@/lib/config';
import { money } from '@/lib/format';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
    <>
      <StickerBackground />
      <header className="topbar">
        <div className="topbar-in">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.jpg" alt="" className="logo-sm" width={32} height={32} />
          <span className="brand">{BRAND}</span>
          <Link href="/more/balance" className="chip" aria-label="Баланс">
            <Wallet size={14} />
            {money(user.balance)}
          </Link>
        </div>
      </header>
      <div className="app">{children}</div>
      <BottomNav />
    </>
  );
}