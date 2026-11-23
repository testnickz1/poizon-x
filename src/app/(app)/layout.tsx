import { requireUser } from '@/lib/auth';
import BottomNav from '@/components/BottomNav';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireUser();
  return (
    <>
      <div className="app">{children}</div>
      <BottomNav />
    </>
  );
}