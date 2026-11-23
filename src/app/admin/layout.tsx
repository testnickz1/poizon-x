import Link from 'next/link';
import { requireStaff } from '@/lib/auth';
import { BRAND } from '@/lib/config';
import { ROLE_LABEL } from '@/lib/format';
import AdminNav from './AdminNav';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const u = await requireStaff();
  const items = [
    { href: '/admin', label: 'Сводка' },
    { href: '/admin/orders', label: 'Заказы' },
    { href: '/admin/parcels', label: 'Склад' },
    { href: '/admin/shipments', label: 'Отправления' },
    { href: '/admin/topups', label: 'Пополнения' },
    { href: '/admin/users', label: 'Клиенты' },
    ...(u.role === 'admin' ? [{ href: '/admin/settings', label: 'Настройки' }] : []),
  ];
  return (
    <div className="admin">
      <div className="admin-head">
        <h1>{BRAND} · админка</h1>
        <div className="small muted">
          {u.name} · {ROLE_LABEL[u.role]} ·{' '}
          <Link href="/home" style={{ color: 'var(--accent)' }}>в приложение</Link>
        </div>
      </div>
      <AdminNav items={items} />
      {children}
    </div>
  );
}